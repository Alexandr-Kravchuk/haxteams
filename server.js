// HaxTeams server — optional static file server for local/LAN play.
// Online multiplayer is peer-to-peer (WebRTC via the PeerJS cloud broker),
// so no WebSocket relay is needed anymore.
//
// The game is ONE self-contained file, so there is nothing to serve but
// index.html: no MIME table, no path traversal, no symlink escapes.
"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = process.env.PORT || 8788;
const INDEX = path.join(__dirname, "index.html");

const server = http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(req.url.split("?")[0]); }
  catch { res.writeHead(400); res.end("400 bad url"); return; }
  if (p !== "/" && p !== "/index.html") { res.writeHead(404); res.end("404 not found"); return; }
  fs.readFile(INDEX, (err, data) => {
    if (err) { res.writeHead(404); res.end("404 not found"); return; }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(data);
  });
});

server.listen(PORT, () => console.log(`HaxTeams server on http://localhost:${PORT}`));