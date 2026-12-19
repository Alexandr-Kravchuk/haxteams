// HaxTeams server — optional static file server for local/LAN play.
// Online multiplayer is peer-to-peer (WebRTC via the PeerJS cloud broker),
// so no WebSocket relay is needed anymore.
"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = process.env.PORT || 8788;
const DIR = __dirname;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".md": "text/markdown; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
};

const server = http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(req.url.split("?")[0]); }
  catch { res.writeHead(400); res.end("400 bad url"); return; }
  if (p === "/" || p === "") p = "/index.html";
  const file = path.normalize(path.join(DIR, p));
  // public list only: no .git, no photos, no symlink escapes
  const rel = path.relative(DIR, file).split(path.sep).join("/");
  const ok = rel === "index.html" ||
    [".png", ".jpg", ".jpeg", ".svg", ".ico"].includes(path.extname(rel));
  if (rel.includes("/") || !ok) { res.writeHead(403); res.end("403"); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end("404 not found"); return; }
    res.writeHead(200, { "content-type": MIME[path.extname(file)] || "application/octet-stream" });
    res.end(data);
  });
});

server.listen(PORT, () => console.log(`HaxTeams server on http://localhost:${PORT}`));