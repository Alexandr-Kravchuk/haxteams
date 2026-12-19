// HaxTeams server — optional. The game is fully playable from static hosting
// (GitHub Pages) over WebRTC; this server adds two things:
//   1. serves the game files for local / LAN play (`npm start`);
//   2. a WebSocket RELAY (`/relay`) — the fallback transport for networks
//      where WebRTC cannot connect (strict NAT, VPN, no TURN). The relay only
//      forwards packets between a room's host and its guests; the host's
//      browser still runs the game, exactly as in the peer-to-peer mode.
"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");
const { WebSocketServer } = require("ws");

const PORT = process.env.PORT || 8788;

// a fixed whitelist: no directory listing, no path traversal, no symlink escapes
const FILES = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/index.html": ["index.html", "text/html; charset=utf-8"],
  "/lib/peerjs.min.js": ["lib/peerjs.min.js", "text/javascript; charset=utf-8"],
};

const server = http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(req.url.split("?")[0]); }
  catch { res.writeHead(400); res.end("400 bad url"); return; }
  if (p === "/relay-info") {
    // the client probes this to learn that a relay lives next to the page
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify({ relay: true, rooms: rooms.size }));
    return;
  }
  if (p === "/favicon.ico") { res.writeHead(204); res.end(); return; }
  const f = FILES[p];
  if (!f) { res.writeHead(404); res.end("404 not found"); return; }
  fs.readFile(path.join(__dirname, f[0]), (err, data) => {
    if (err) { res.writeHead(404); res.end("404 not found"); return; }
    res.writeHead(200, { "content-type": f[1], "cache-control": "no-cache" });
    res.end(data);
  });
});

// ---------------------------------------------------------------- relay
// Protocol (JSON text frames):
//   host  → {t:"host", room}            ← {t:"open"} | {t:"err", type:"unavailable-id"}
//   guest → {t:"join", room}            ← {t:"open"} | {t:"err", type:"peer-unavailable"}
//   host  ← {t:"conn", cid}             a guest arrived
//   guest → {t:"d", m}                  host ← {t:"d", cid, m}
//   host  → {t:"d", cid, m}             guest ← {t:"d", m}
//   host  ← {t:"close", cid}            a guest left
//   host socket closes → every guest socket of the room is closed
const ROOM_RE = /^hax[A-Z0-9]{3,12}$/;
const MAX_GUESTS = 16;
const rooms = new Map();   // room id -> { host: ws, guests: Map<cid, ws>, nextCid }

const wss = new WebSocketServer({ noServer: true, maxPayload: 32 * 1024 });
server.on("upgrade", (req, socket, head) => {
  if (req.url.split("?")[0] !== "/relay") { socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, ws => wss.emit("connection", ws));
});

function tx(ws, obj) { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); }

wss.on("connection", ws => {
  ws.alive = true;
  ws.on("pong", () => { ws.alive = true; });
  ws.on("error", () => {});
  ws.on("message", raw => {
    let m;
    try { m = JSON.parse(raw.toString()); } catch { return; }
    if (!m || typeof m.t !== "string") return;
    if (m.t === "host" && !ws.room) {
      if (typeof m.room !== "string" || !ROOM_RE.test(m.room)) { tx(ws, { t: "err", type: "invalid-id" }); return; }
      if (rooms.has(m.room)) { tx(ws, { t: "err", type: "unavailable-id" }); return; }
      ws.room = m.room; ws.role = "host";
      rooms.set(m.room, { host: ws, guests: new Map(), nextCid: 1 });
      tx(ws, { t: "open" });
    } else if (m.t === "join" && !ws.room) {
      const room = typeof m.room === "string" ? rooms.get(m.room) : null;
      if (!room) { tx(ws, { t: "err", type: "peer-unavailable" }); return; }
      if (room.guests.size >= MAX_GUESTS) { tx(ws, { t: "err", type: "room-full" }); return; }
      ws.room = m.room; ws.role = "guest"; ws.cid = room.nextCid++;
      room.guests.set(ws.cid, ws);
      tx(ws, { t: "open" });
      tx(room.host, { t: "conn", cid: ws.cid });
    } else if (m.t === "d" && ws.room) {
      const room = rooms.get(ws.room);
      if (!room) return;
      if (ws.role === "guest") tx(room.host, { t: "d", cid: ws.cid, m: m.m });
      else {
        const g = room.guests.get(m.cid);
        // a slow guest must not make the server buffer snapshots without bound
        if (g && g.bufferedAmount < 256 * 1024) tx(g, { t: "d", m: m.m });
      }
    }
  });
  ws.on("close", () => {
    const room = ws.room && rooms.get(ws.room);
    if (!room) return;
    if (ws.role === "host") {
      if (room.host !== ws) return;
      rooms.delete(ws.room);
      for (const g of room.guests.values()) g.close();
    } else if (room.guests.get(ws.cid) === ws) {
      room.guests.delete(ws.cid);
      tx(room.host, { t: "close", cid: ws.cid });
    }
  });
});

// drop sockets that died without a close frame (sleeping laptops, lost Wi-Fi)
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) { ws.terminate(); continue; }
    ws.alive = false;
    ws.ping();
  }
}, 15000).unref();

server.listen(PORT, () => console.log(`HaxTeams server on http://localhost:${PORT}  (relay: ws://localhost:${PORT}/relay)`));
