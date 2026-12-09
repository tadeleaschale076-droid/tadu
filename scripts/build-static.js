import "dotenv/config";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dist = resolve(root, "dist");
const apiBase = (process.env.PUBLIC_API_URL || "").replace(/\/$/, "");

await rm(dist, { recursive: true, force: true });
await mkdir(resolve(dist, "images"), { recursive: true });
await cp(resolve(root, "public"), dist, { recursive: true });

for (const file of ["index.html", "admin.html", "admin.js", "ipes-screenshot.png"]) {
  await cp(resolve(root, file), resolve(dist, file));
}

async function injectApiBase(path) {
  const source = await readFile(path, "utf8");
  const meta = `<meta name="api-base" content="${apiBase.replaceAll("&", "&amp;").replaceAll('"', "&quot;")}">`;
  const updated = source.includes('name="api-base"')
    ? source
    : source.replace("<head>", `<head>\n  ${meta}`);
  await writeFile(path, updated);
}

await injectApiBase(resolve(dist, "index.html"));
await injectApiBase(resolve(dist, "admin.html"));

for (const route of ["login", "admin", "forgot-password", "reset-password"]) {
  const routeDirectory = resolve(dist, route);
  await mkdir(routeDirectory, { recursive: true });
  await cp(resolve(dist, "admin.html"), resolve(routeDirectory, "index.html"));
  await injectApiBase(resolve(routeDirectory, "index.html"));
}

for (const route of ["about", "skills", "projects", "services", "contact"]) {
  const routeDirectory = resolve(dist, route);
  await mkdir(routeDirectory, { recursive: true });
  await cp(resolve(dist, "index.html"), resolve(routeDirectory, "index.html"));
}

await writeFile(resolve(dist, "_redirects"), "/* /index.html 200\n");
await cp(resolve(dist, "index.html"), resolve(dist, "404.html"));

console.log(`Static production build created in dist/${apiBase ? " using configured API origin" : " (same-origin API)"}`);
