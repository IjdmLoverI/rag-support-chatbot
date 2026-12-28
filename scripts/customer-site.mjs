// Serves demo-site/ as a separate "customer website" origin (default http://localhost:3211) so the
// widget can be tested cross-origin. {{APP_URL}} in HTML files is replaced with the assistant URL.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "demo-site");
const port = Number(process.env.CUSTOMER_SITE_PORT ?? 3211);
const appUrl = (process.env.APP_URL ?? "http://localhost:3201").replace(/\/$/, "");

const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".js": "text/javascript; charset=utf-8",
  ".ico": "image/x-icon",
};

const server = createServer(async (req, res) => {
  try {
    // Both of these throw on a malformed address ("/%", "//"), which is a 404, not a crash.
    const { pathname } = new URL(req.url ?? "/", `http://localhost:${port}`);
    const file = path.resolve(root, `.${decodeURIComponent(pathname === "/" ? "/index.html" : pathname)}`);
    if (!file.startsWith(root + path.sep)) {
      res.writeHead(403).end("Forbidden");
      return;
    }
    let body = await readFile(file);
    const ext = path.extname(file);
    if (ext === ".html") body = Buffer.from(body.toString("utf8").replaceAll("{{APP_URL}}", appUrl));
    res.writeHead(200, { "content-type": types[ext] ?? "application/octet-stream", "cache-control": "no-store" });
    res.end(body);
  } catch {
    res.writeHead(404, { "content-type": "text/plain" }).end("Not found");
  }
});

server.listen(port, () => {
  console.log(`Customer demo site on http://localhost:${port} (assistant: ${appUrl})`);
});
