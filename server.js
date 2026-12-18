// HaxTeams server — static files + WebSocket room relay.
// Rooms are host-authoritative: the first player in a room (host) runs the
// physics and broadcasts state; everyone else sends inputs and receives state.
"use strict";
const http = require("http");
const fs = require("fs");
const path = require("path");
const { WebSocketServer } = require("ws");

const PORT = process.env.PORT || 8787;
const DIR = __dirname;
const MAX_PLAYERS = 8;          // 4 vs 4
const TEAM_SIZE = 4;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".md": "text/markdown; charset=utf-8",
};

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split("?")[0]);
  if (p === "/" || p === "") p = "/index.html";
  const file = path.normalize(path.join(DIR, p));
  if (!file.startsWith(DIR)) { res.writeHead(403); res.end("403"); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end("404 not found"); return; }
    res.writeHead(200, { "content-type": MIME[path.extname(file)] || "application/octet-stream" });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server });
const rooms = new Map(); // roomId -> { players: [{socket, name, team}] }

function genId() {
  const abc = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let s = "";
  for (let i = 0; i < 5; i++) s += abc[Math.floor(Math.random() * abc.length)];
  return s;
}

function send(ws, obj) {
  if (ws.readyState === 1) ws.send(JSON.stringify(obj));
}

function broadcastRoster(room) {
  const roster = room.players.map((p, i) => ({
    id: i, name: p.name, team: p.team, host: i === 0,
  }));
  for (const p of room.players) send(p.socket, { t: "roster", players: roster });
}

wss.on("connection", ws => {
  ws.roomId = null;

  ws.on("message", raw => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }

    if (m.t === "join") {
      const id = (m.room || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8) || genId();
      let room = rooms.get(id);
      if (!room) { room = { players: [] }; rooms.set(id, room); }
      if (room.players.length >= MAX_PLAYERS) { send(ws, { t: "full", room: id }); return; }
      // auto-assign to the smaller team
      const counts = { blue: 0, red: 0 };
      for (const p of room.players) counts[p.team]++;
      const team = counts.blue <= counts.red ? "blue" : "red";
      const me = { socket: ws, name: String(m.name || "Player").slice(0, 16), team };
      room.players.push(me);
      ws.roomId = id;
      send(ws, { t: "joined", room: id, id: room.players.indexOf(me), team });
      broadcastRoster(room);

    } else if (m.t === "name") {
      const room = rooms.get(ws.roomId);
      if (!room) return;
      wsEntry(room, ws).name = String(m.name || "Player").slice(0, 16);
      broadcastRoster(room);

    } else if (m.t === "switch") {
      const room = rooms.get(ws.roomId);
      if (!room) return;
      const other = wsTeam(ws) === "blue" ? "red" : "blue";
      if (room.players.filter(p => p.team === other).length < TEAM_SIZE) {
        ws.team = other;
        broadcastRoster(room);
      }

    } else if (m.t === "in") {
      // player input -> forward to everyone else (host consumes it)
      const room = rooms.get(ws.roomId);
      if (!room) return;
      for (const p of room.players) if (p.socket !== ws) send(p.socket, { t: "in", from: idxOf(room, ws), d: m.d, kp: m.kp, kh: m.kh });

    } else if (m.t === "st") {
      // host state -> relay to everyone else
      const room = rooms.get(ws.roomId);
      if (!room) return;
      for (const p of room.players) if (p.socket !== ws) send(p.socket, m);
    }
  });

  ws.on("close", () => {
    const room = rooms.get(ws.roomId);
    if (!room) return;
    const i = room.players.findIndex(p => p.socket === ws);
    if (i >= 0) room.players.splice(i, 1);
    if (!room.players.length) rooms.delete(ws.roomId);
    else broadcastRoster(room);
  });
});

function idxOf(room, ws) { return room.players.findIndex(p => p.socket === ws); }
function wsEntry(room, ws) { return room.players[idxOf(room, ws)]; }
function wsTeam(ws) {
  const room = rooms.get(ws.roomId);
  return room ? room.players[idxOf(room, ws)].team : "blue";
}

server.listen(PORT, () => console.log(`HaxTeams server on http://localhost:${PORT}`));