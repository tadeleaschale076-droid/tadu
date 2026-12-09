import "dotenv/config";
import { createHmac, createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { dirname, resolve } from "node:path";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import nodemailer from "nodemailer";
import mysql from "mysql2/promise";

const scryptAsync = promisify(scrypt);
const root = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || "0.0.0.0";
const sessionLifetimeMs = 8 * 60 * 60 * 1000;
const expectedAdminUsername = process.env.ADMIN_USERNAME || "admin";

for (const key of ["DATABASE_URL", "ADMIN_PASSWORD", "SESSION_SECRET"]) {
  if (!process.env[key]) {
    console.error(`${key} is required. Copy .env.example to .env and configure it.`);
    process.exit(1);
  }
}
if (process.env.ADMIN_PASSWORD.length < 6) {
  console.error("ADMIN_PASSWORD must contain at least 6 characters.");
  process.exit(1);
}
if (process.env.SESSION_SECRET.length < 32) {
  console.error("SESSION_SECRET must contain at least 32 characters.");
  process.exit(1);
}

let databaseUrl;
try {
  databaseUrl = new URL(process.env.DATABASE_URL);
  if (!["mysql:", "mariadb:"].includes(databaseUrl.protocol)) throw new Error("Unsupported protocol.");
} catch {
  console.error("DATABASE_URL must be a valid mysql:// or mariadb:// URL.");
  process.exit(1);
}

const pool = mysql.createPool({
  host: databaseUrl.hostname,
  port: Number(databaseUrl.port || 3306),
  user: decodeURIComponent(databaseUrl.username),
  password: decodeURIComponent(databaseUrl.password),
  database: decodeURIComponent(databaseUrl.pathname.slice(1)),
  ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: true } : undefined,
  waitForConnections: true,
  connectionLimit: 10
});
pool.on("error", error => console.error("Unexpected MySQL pool error:", error.message));

async function runQuery(connection, sql, params = []) {
  const [result] = await connection.execute(sql, params);
  return Array.isArray(result) ? { rows: result } : { ...result, rows: [] };
}

const app = express();
app.disable("x-powered-by");
if (process.env.NODE_ENV === "production") app.set("trust proxy", 1);
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      baseUri: ["'self'"],
      connectSrc: ["'self'"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
      imgSrc: ["'self'", "https:", "data:"],
      objectSrc: ["'none'"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"]
    }
  }
}));
const allowedOrigins = (process.env.ALLOWED_ORIGIN || "")
  .split(",")
  .map(origin => origin.trim())
  .filter(Boolean);

app.use((req, res, next) => {
  const origin = req.get("origin");
  if (origin && allowedOrigins.includes(origin)) {
    res.set("Access-Control-Allow-Origin", origin);
    res.set("Vary", "Origin");
    res.set("Access-Control-Allow-Credentials", "true");
    res.set("Access-Control-Allow-Headers", "Content-Type, Accept");
    res.set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
  }
  if (req.method === "OPTIONS" && origin && allowedOrigins.includes(origin)) {
    return res.sendStatus(204);
  }
  return next();
});
app.use(express.json({ limit: "32kb" }));

const asyncRoute = handler => (req, res, next) => {
  Promise.resolve(handler(req, res, next)).catch(next);
};

function apiError(message, status = 400) {
  return Object.assign(new Error(message), { status, expose: true });
}

function hashValue(value) {
  return createHash("sha256").update(value).digest();
}

function constantTimeEqual(left, right) {
  return timingSafeEqual(hashValue(left), hashValue(right));
}

async function hashPassword(password) {
  const salt = randomBytes(16);
  const derived = await scryptAsync(password, salt, 64);
  return `scrypt$${salt.toString("hex")}$${Buffer.from(derived).toString("hex")}`;
}

async function verifyPassword(password, encodedHash) {
  const [algorithm, saltHex, hashHex, extra] = encodedHash.split("$");
  if (algorithm !== "scrypt" || !saltHex || !hashHex || extra) return false;
  const salt = Buffer.from(saltHex, "hex");
  const expected = Buffer.from(hashHex, "hex");
  if (salt.length !== 16 || expected.length !== 64) return false;
  const actual = Buffer.from(await scryptAsync(password, salt, expected.length));
  return timingSafeEqual(actual, expected);
}

function getCookie(req, name) {
  const prefix = `${name}=`;
  const entry = (req.headers.cookie || "").split(";").map(value => value.trim()).find(value => value.startsWith(prefix));
  return entry ? entry.slice(prefix.length) : "";
}

function signSession(username, sessionVersion) {
  const payload = Buffer.from(JSON.stringify({
    username,
    sessionVersion,
    expiresAt: Date.now() + sessionLifetimeMs
  })).toString("base64url");
  const signature = createHmac("sha256", process.env.SESSION_SECRET).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

async function hasAdminSession(req) {
  const [payload, signature, extra] = getCookie(req, "portfolio_admin").split(".");
  if (!payload || !signature || extra) return false;
  const expected = createHmac("sha256", process.env.SESSION_SECRET).update(payload).digest("base64url");
  if (signature.length !== expected.length || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return false;
  let session;
  try {
    session = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return false;
  }
  if (session.username !== expectedAdminUsername || session.expiresAt <= Date.now()) return false;
  const result = await runQuery(pool,
    "SELECT session_version FROM admin_credentials WHERE username = ?",
    [expectedAdminUsername]
  );
  return session.sessionVersion === (result.rows[0]?.session_version || 0);
}

function cookieOptions(maxAge) {
  const parts = [
    `Path=/`,
    `Max-Age=${maxAge}`,
    "HttpOnly"
  ];
  if (process.env.ALLOWED_ORIGIN) parts.push("SameSite=None");
  else parts.push("SameSite=Strict");
  if (process.env.NODE_ENV === "production") parts.push("Secure");
  return parts.join("; ");
}

function requireSameOrigin(req, res, next) {
  const origin = req.get("origin");
  if (origin && (process.env.ALLOWED_ORIGIN || "").split(",").map(value => value.trim()).includes(origin)) {
    return next();
  }
  if (req.get("sec-fetch-site") === "cross-site") {
    return res.status(403).json({ error: "Cross-site requests are not allowed." });
  }
  const origin = req.get("origin");
  try {
    if (!origin || new URL(origin).host !== req.get("host")) {
      return res.status(403).json({ error: "A same-origin request is required." });
    }
  } catch {
    return res.status(403).json({ error: "Invalid request origin." });
  }
  return next();
}

function requireAdmin(req, res, next) {
  hasAdminSession(req).then(authenticated => {
    if (!authenticated) return res.status(401).json({ error: "Admin sign-in is required." });
    return next();
  }).catch(next);
}

function validateString(value, field, { required = false, max = 5000 } = {}) {
  if (typeof value !== "string") {
    if (!required && (value === undefined || value === null)) return "";
    throw apiError(`${field} must be text.`);
  }
  const result = value.trim();
  if (required && !result) throw apiError(`${field} is required.`);
  if (result.length > max) throw apiError(`${field} must be no more than ${max} characters.`);
  return result;
}

function validateArray(value, field) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > 50) throw apiError(`${field} must be a list of up to 50 items.`);
  return value.map((item, index) => validateString(item, `${field} item ${index + 1}`, { required: true, max: 300 }));
}

function validateSkills(value) {
  if (!Array.isArray(value) || value.length > 30) throw apiError("Skills must be a list of up to 30 categories.");
  return value.map((skill, index) => {
    if (!skill || typeof skill !== "object" || Array.isArray(skill)) throw apiError(`Skill category ${index + 1} is invalid.`);
    return {
      category: validateString(skill.category, "Skill category", { required: true, max: 100 }),
      description: validateString(skill.description, "Skill description", { max: 500 }),
      items: validateArray(skill.items, "Skill items")
    };
  });
}

function validateWebUrl(value, field, { allowRelative = false } = {}) {
  const result = validateString(value, field, { max: 2000 });
  if (!result) return null;
  try {
    const parsed = new URL(result);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") return parsed.href;
  } catch {
    if (allowRelative && /^[a-zA-Z0-9._/-]+$/.test(result) && !result.includes("..") && !result.startsWith("//")) {
      return result;
    }
  }
  throw apiError(`${field} must be an http(s) URL${allowRelative ? " or a relative image path" : ""}.`);
}

function validateProject(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw apiError("Project data is required.");
  const order = Number(body.display_order ?? 0);
  if (!Number.isInteger(order) || order < 0 || order > 100000) throw apiError("Display order must be a whole number from 0 to 100000.");
  if (body.is_published !== undefined && typeof body.is_published !== "boolean") {
    throw apiError("Published status must be true or false.");
  }
  return {
    title: validateString(body.title, "Title", { required: true, max: 200 }),
    organization: validateString(body.organization, "Organization", { max: 200 }) || null,
    description: validateString(body.description, "Description", { required: true, max: 12000 }),
    image_url: validateWebUrl(body.image_url, "Image URL", { allowRelative: true }),
    tech_stack: validateArray(body.tech_stack, "Tech stack"),
    features: validateArray(body.features, "Features"),
    live_url: validateWebUrl(body.live_url, "Live URL"),
    github_url: validateWebUrl(body.github_url, "GitHub URL"),
    display_order: order,
    is_published: body.is_published ?? true
  };
}

function mapProject(row) {
  return {
    id: row.id,
    title: row.title,
    organization: row.organization || "",
    description: row.description,
    image: row.image_url || "",
    techStack: row.tech_stack || [],
    features: row.features || [],
    liveUrl: row.live_url || "",
    githubUrl: row.github_url || "",
    displayOrder: row.display_order,
    isPublished: row.is_published
  };
}

function validId(value) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) throw apiError("A valid record ID is required.");
  return id;
}

const contactLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many messages. Please try again later." }
});
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many sign-in attempts. Please try again later." }
});
const passwordResetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many password reset attempts. Please try again later." }
});

app.get("/api/health", asyncRoute(async (_req, res) => {
  await runQuery(pool, "SELECT 1");
  res.json({ status: "ok" });
}));

app.get("/api/portfolio", asyncRoute(async (_req, res) => {
  const [settingsResult, projectsResult] = await Promise.all([
    runQuery(pool, "SELECT * FROM site_settings ORDER BY id ASC LIMIT 1"),
    runQuery(pool, "SELECT * FROM projects WHERE is_published = TRUE ORDER BY display_order ASC, id ASC")
  ]);
  const settings = settingsResult.rows[0];
  if (!settings) throw apiError("Portfolio settings have not been initialized.", 503);
  res.set("Cache-Control", "no-store");
  res.json({
    personal: {
      name: settings.full_name,
      title: settings.title,
      location: settings.location || "",
      introduction: settings.about_bio || "",
      about: settings.about_bio ? [settings.about_bio] : [],
      focus: []
    },
    contact: {
      phone: settings.phone,
      email: settings.email,
      githubUrl: settings.github_url || "",
      linkedinUrl: settings.linkedin_url || "",
      telegramUrl: settings.telegram_url || ""
    },
    skills: Array.isArray(settings.skills) ? settings.skills : [],
    projects: projectsResult.rows.map(mapProject)
  });
}));

app.post("/api/contact", contactLimiter, requireSameOrigin, asyncRoute(async (req, res) => {
  const name = validateString(req.body?.name, "Name", { required: true, max: 150 });
  const email = validateString(req.body?.email, "Email", { required: true, max: 200 });
  const phone = validateString(req.body?.phone, "Phone", { max: 50 }) || null;
  const message = validateString(req.body?.message, "Message", { required: true, max: 10000 });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw apiError("Enter a valid email address.");
  const result = await runQuery(pool,
    "INSERT INTO contacts (name, email, phone, message) VALUES (?, ?, ?, ?)",
    [name, email, phone, message]
  );
  res.status(201).json({ message: "Thanks for your message. I'll be in touch soon.", id: result.insertId });
}));

const adminRouter = express.Router();
adminRouter.use((_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

adminRouter.post("/login", loginLimiter, requireSameOrigin, asyncRoute(async (req, res) => {
  const username = typeof req.body?.username === "string" ? req.body.username.trim() : "";
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  const credentials = await runQuery(pool,
    "SELECT password_hash, session_version FROM admin_credentials WHERE username = ?",
    [expectedAdminUsername]
  );
  const usernameMatches = constantTimeEqual(username, expectedAdminUsername);
  const storedPasswordHash = credentials.rows[0]?.password_hash;
  const passwordMatches = storedPasswordHash
    ? await verifyPassword(password, storedPasswordHash)
    : constantTimeEqual(password, process.env.ADMIN_PASSWORD);
  if (!usernameMatches || !passwordMatches) {
    return res.status(401).json({ error: "Username or password is incorrect." });
  }
  const sessionVersion = credentials.rows[0]?.session_version || 0;
  const session = signSession(expectedAdminUsername, sessionVersion);
  res.set("Set-Cookie", `portfolio_admin=${session}; ${cookieOptions(sessionLifetimeMs / 1000)}`);
  return res.json({ authenticated: true });
}));

adminRouter.post("/forgot-password", passwordResetLimiter, requireSameOrigin, asyncRoute(async (req, res) => {
  const email = validateString(req.body?.email, "Email", { required: true, max: 200 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw apiError("Enter a valid email address.");
  const genericMessage = "If the admin account exists, a reset link has been sent to the configured admin email.";
  const emailConfigured = process.env.EMAIL_USER && process.env.EMAIL_PASS && process.env.MY_RECEIVER_EMAIL;
  if (!emailConfigured || (process.env.NODE_ENV === "production" && !process.env.PUBLIC_URL)) {
    throw apiError("Password recovery email is not configured. Set EMAIL_USER, EMAIL_PASS, MY_RECEIVER_EMAIL, and PUBLIC_URL.", 503);
  }

  if (constantTimeEqual(email, process.env.MY_RECEIVER_EMAIL.trim().toLowerCase())) {
    const token = randomBytes(32).toString("hex");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const client = await pool.getConnection();
    try {
      await client.beginTransaction();
      await runQuery(client, "DELETE FROM admin_password_resets WHERE username = ?", [expectedAdminUsername]);
      await runQuery(client, "DELETE FROM admin_password_resets WHERE expires_at <= CURRENT_TIMESTAMP");
      await runQuery(client,
        `INSERT INTO admin_password_resets (username, token_hash, expires_at)
         VALUES (?, ?, DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 30 MINUTE))`,
        [expectedAdminUsername, tokenHash]
      );
      await client.commit();
    } catch (error) {
      await client.rollback();
      throw error;
    } finally {
      client.release();
    }

    const resetUrl = new URL("/reset-password", process.env.PUBLIC_URL || `http://localhost:${port}`);
    resetUrl.searchParams.set("token", token);
    const mailer = nodemailer.createTransport({
      service: "gmail",
      auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS }
    });
    try {
      await mailer.sendMail({
        from: process.env.EMAIL_USER,
        to: process.env.MY_RECEIVER_EMAIL,
        subject: "Reset your portfolio admin password",
        text: `A password reset was requested for your portfolio admin account.\n\nUse this one-time link within 30 minutes:\n${resetUrl.href}\n\nIf you did not request this, you can ignore this message.`
      });
    } catch (error) {
      await runQuery(pool, "DELETE FROM admin_password_resets WHERE token_hash = ?", [tokenHash]);
      console.error("Admin password reset email could not be sent:", error.message);
      throw apiError("Could not send the reset email. Check the email configuration and try again.", 503);
    }
  }

  return res.json({ message: genericMessage });
}));

adminRouter.post("/reset-password", passwordResetLimiter, requireSameOrigin, asyncRoute(async (req, res) => {
  const token = validateString(req.body?.token, "Reset token", { required: true, max: 64 });
  const password = req.body?.password;
  if (typeof password !== "string" || !password) throw apiError("Password is required.", 400);
  if (password.length > 256) throw apiError("Password must be no more than 256 characters.", 400);
  if (!/^[a-f0-9]{64}$/.test(token)) throw apiError("This reset link is invalid or expired.", 400);
  if (password.length < 12) throw apiError("Password must contain at least 12 characters.", 400);
  const passwordHash = await hashPassword(password);
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const client = await pool.getConnection();
  try {
    await client.beginTransaction();
    const resetOwner = await runQuery(client,
      "SELECT username FROM admin_password_resets WHERE token_hash = ? AND expires_at > CURRENT_TIMESTAMP FOR UPDATE",
      [tokenHash]
    );
    if (!resetOwner.rows[0] || resetOwner.rows[0].username !== expectedAdminUsername) {
      throw apiError("This reset link is invalid or expired.", 400);
    }
    await runQuery(client, "DELETE FROM admin_password_resets WHERE token_hash = ?", [tokenHash]);
    await runQuery(client,
      `INSERT INTO admin_credentials (username, password_hash, session_version)
       VALUES (?, ?, 1)
       ON DUPLICATE KEY UPDATE
           password_hash = ?,
           session_version = session_version + 1,
           updated_at = CURRENT_TIMESTAMP`,
      [expectedAdminUsername, passwordHash, passwordHash]
    );
    await runQuery(client, "DELETE FROM admin_password_resets WHERE username = ?", [expectedAdminUsername]);
    await client.commit();
  } catch (error) {
    await client.rollback();
    throw error;
  } finally {
    client.release();
  }
  return res.json({ message: "Your password was updated. Sign in with your new password." });
}));

adminRouter.get("/session", asyncRoute(async (req, res) => {
  res.json({ authenticated: await hasAdminSession(req) });
}));

adminRouter.post("/logout", requireSameOrigin, (req, res) => {
  res.set("Set-Cookie", `portfolio_admin=; ${cookieOptions(0)}`);
  res.json({ authenticated: false });
});

adminRouter.use(requireAdmin);
adminRouter.use((req, res, next) => {
  if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) return requireSameOrigin(req, res, next);
  return next();
});

adminRouter.get("/settings", asyncRoute(async (_req, res) => {
  const result = await runQuery(pool, "SELECT * FROM site_settings ORDER BY id ASC LIMIT 1");
  if (!result.rows[0]) throw apiError("Portfolio settings have not been initialized.", 503);
  res.json(result.rows[0]);
}));

adminRouter.get("/skills", asyncRoute(async (_req, res) => {
  const result = await runQuery(pool, "SELECT skills FROM site_settings ORDER BY id ASC LIMIT 1");
  if (!result.rows[0]) throw apiError("Portfolio settings have not been initialized.", 503);
  res.json({ skills: result.rows[0].skills || [] });
}));

adminRouter.put("/skills", asyncRoute(async (req, res) => {
  const skills = validateSkills(req.body?.skills);
  await runQuery(pool,
    `UPDATE site_settings SET skills = ?
     WHERE id = (SELECT id FROM (SELECT id FROM site_settings ORDER BY id ASC LIMIT 1) settings)`,
    [JSON.stringify(skills)]
  );
  const result = await runQuery(pool, "SELECT skills FROM site_settings ORDER BY id ASC LIMIT 1");
  if (!result.rows[0]) throw apiError("Portfolio settings have not been initialized.", 503);
  res.json({ skills: result.rows[0].skills || [] });
}));

adminRouter.put("/settings", asyncRoute(async (req, res) => {
  const body = req.body || {};
  const fullName = validateString(body.full_name, "Full name", { required: true, max: 150 });
  const title = validateString(body.title, "Title", { required: true, max: 200 });
  const phone = validateString(body.phone, "Phone", { required: true, max: 50 });
  const email = validateString(body.email, "Email", { required: true, max: 200 });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw apiError("Enter a valid email address.");
  const location = validateString(body.location, "Location", { max: 150 });
  const githubUrl = validateWebUrl(body.github_url, "GitHub URL");
  const linkedinUrl = validateWebUrl(body.linkedin_url, "LinkedIn URL");
  const telegramUrl = validateWebUrl(body.telegram_url, "Telegram URL");
  const aboutBio = validateString(body.about_bio, "About bio", { max: 12000 });
  const values = [fullName, title, phone, email, location, githubUrl, linkedinUrl, telegramUrl, aboutBio];
  let update = `UPDATE site_settings SET full_name = ?, title = ?, phone = ?, email = ?,
       location = ?, github_url = ?, linkedin_url = ?, telegram_url = ?, about_bio = ?`;
  if (body.skills !== undefined) {
    update += ", skills = ?";
    values.push(JSON.stringify(validateSkills(body.skills)));
  }
  update += " WHERE id = (SELECT id FROM (SELECT id FROM site_settings ORDER BY id ASC LIMIT 1) settings)";
  await runQuery(pool,
    update,
    values
  );
  const result = await runQuery(pool, "SELECT * FROM site_settings ORDER BY id ASC LIMIT 1");
  if (!result.rows[0]) throw apiError("Portfolio settings have not been initialized.", 503);
  res.json(result.rows[0]);
}));

adminRouter.get("/projects", asyncRoute(async (_req, res) => {
  const result = await runQuery(pool, "SELECT * FROM projects ORDER BY display_order ASC, id ASC");
  res.json(result.rows);
}));

adminRouter.post("/projects", asyncRoute(async (req, res) => {
  const project = validateProject(req.body);
  const result = await runQuery(pool,
    `INSERT INTO projects
       (title, organization, description, image_url, tech_stack, features, live_url, github_url, display_order, is_published)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [project.title, project.organization, project.description, project.image_url, JSON.stringify(project.tech_stack), JSON.stringify(project.features),
      project.live_url, project.github_url, project.display_order, project.is_published]
  );
  const created = await runQuery(pool, "SELECT * FROM projects WHERE id = ?", [result.insertId]);
  res.status(201).json(created.rows[0]);
}));

adminRouter.put("/projects/:id", asyncRoute(async (req, res) => {
  const id = validId(req.params.id);
  const project = validateProject(req.body);
  await runQuery(pool,
    `UPDATE projects SET title = ?, organization = ?, description = ?, image_url = ?,
       tech_stack = ?, features = ?, live_url = ?, github_url = ?,
       display_order = ?, is_published = ?
     WHERE id = ?`,
    [project.title, project.organization, project.description, project.image_url, JSON.stringify(project.tech_stack), JSON.stringify(project.features),
      project.live_url, project.github_url, project.display_order, project.is_published, id]
  );
  const result = await runQuery(pool, "SELECT * FROM projects WHERE id = ?", [id]);
  if (!result.rows[0]) throw apiError("Project not found.", 404);
  res.json(result.rows[0]);
}));

adminRouter.delete("/projects/:id", asyncRoute(async (req, res) => {
  const result = await runQuery(pool, "DELETE FROM projects WHERE id = ?", [validId(req.params.id)]);
  if (!result.affectedRows) throw apiError("Project not found.", 404);
  res.json({ deleted: true });
}));

adminRouter.get("/contacts", asyncRoute(async (_req, res) => {
  const result = await runQuery(pool,
    "SELECT id, name, email, phone, message, is_read, created_at FROM contacts ORDER BY created_at DESC LIMIT 500"
  );
  res.json(result.rows);
}));

adminRouter.patch("/contacts/:id", asyncRoute(async (req, res) => {
  const id = validId(req.params.id);
  if (typeof req.body?.is_read !== "boolean") throw apiError("Read status must be true or false.");
  await runQuery(pool,
    "UPDATE contacts SET is_read = ? WHERE id = ?",
    [req.body.is_read, id]
  );
  const result = await runQuery(pool, "SELECT id, is_read FROM contacts WHERE id = ?", [id]);
  if (!result.rows[0]) throw apiError("Message not found.", 404);
  res.json(result.rows[0]);
}));

adminRouter.delete("/contacts/:id", asyncRoute(async (req, res) => {
  const result = await runQuery(pool, "DELETE FROM contacts WHERE id = ?", [validId(req.params.id)]);
  if (!result.affectedRows) throw apiError("Message not found.", 404);
  res.json({ deleted: true });
}));

app.use("/api/admin", adminRouter);

app.get("/", (_req, res) => res.sendFile(resolve(root, "index.html")));
app.get(["/login", "/forgot-password", "/reset-password"], (_req, res) => res.sendFile(resolve(root, "admin.html")));
app.get("/admin", (req, res, next) => {
  hasAdminSession(req).then(authenticated => {
    if (!authenticated) return res.redirect(302, "/login");
    return res.sendFile(resolve(root, "admin.html"));
  }).catch(next);
});
app.get("/admin.js", (_req, res) => res.sendFile(resolve(root, "admin.js")));
for (const imageName of ["ipes-screenshot.png", "enesse-screenshot.png"]) {
  app.get(`/${imageName}`, (_req, res) => res.sendFile(resolve(root, imageName)));
}
app.use(express.static(resolve(root, "public")));

app.use((req, res) => {
  if (req.path.startsWith("/api/")) return res.status(404).json({ error: "API route not found." });
  return res.status(404).type("text").send("Page not found.");
});

app.use((error, _req, res, next) => {
  if (res.headersSent) return next(error);
  const status = Number.isInteger(error.status) ? error.status : 500;
  if (status >= 500) console.error("Request failed:", error.message);
  return res.status(status).json({
    error: error.expose ? error.message : "The request could not be completed. Check the server logs."
  });
});

app.listen(port, host, () => {
  console.log(`Portfolio server listening on ${host}:${port}.`);
});
