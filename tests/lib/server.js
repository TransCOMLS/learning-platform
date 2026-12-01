/* Static file server for the e2e tests (no dependencies). Serves the repo root.
   server.override(path, fn(text) => text) lets a test change a file on the fly (e.g. a new sw.js version). */
"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "../..");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2", ".txt": "text/plain; charset=utf-8", ".xml": "application/xml" };

function start(port) {
  const overrides = {};
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (p.endsWith("/")) p += "index.html";
    const file = path.join(ROOT, p);
    if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404, { "Content-Type": "text/plain" }); return res.end("not found"); }
      if (overrides[p]) buf = Buffer.from(overrides[p](buf.toString("utf8")));
      res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream", "Cache-Control": "max-age=600" });
      res.end(buf);
    });
  });
  return new Promise(resolve => srv.listen(port, "127.0.0.1", () => resolve({
    url: `http://localhost:${port}/`,
    override(p, fn) { overrides[p] = fn; },
    clear() { Object.keys(overrides).forEach(k => delete overrides[k]); },
    close() { return new Promise(r => srv.close(r)); }
  })));
}
module.exports = { start, ROOT };
