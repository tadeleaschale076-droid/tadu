import "dotenv/config";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import mysql from "mysql2/promise";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is required. Copy .env.example to .env and configure it.");
  process.exitCode = 1;
} else {
  let pool;
  try {
    const databaseUrl = new URL(process.env.DATABASE_URL);
    if (!["mysql:", "mariadb:"].includes(databaseUrl.protocol)) {
      throw new Error("DATABASE_URL must use mysql:// or mariadb://.");
    }
    pool = mysql.createPool({
      host: databaseUrl.hostname,
      port: Number(databaseUrl.port || 3306),
      user: decodeURIComponent(databaseUrl.username),
      password: decodeURIComponent(databaseUrl.password),
      database: decodeURIComponent(databaseUrl.pathname.slice(1)),
      ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: true } : undefined,
      multipleStatements: true
    });
    const schema = await readFile(resolve(root, "db", "schema.sql"), "utf8");
    await pool.query(schema);
    console.log("Database schema and default portfolio data are ready.");
  } catch (error) {
    console.error("Database initialization failed:", error.message);
    process.exitCode = 1;
  } finally {
    if (pool) await pool.end();
  }
}
