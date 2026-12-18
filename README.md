# HaxTeams ⚽

Haxball-like top-down football for **MS Teams** — create a room, share the link,
play in teams on a call. One Node server, one HTML client, zero frameworks.

## Run

```bash
npm install
npm start          # http://localhost:8788
```

## Modes

| Mode | Controls |
|---|---|
| 🌐 **Create game** | Host creates a room → share the `#room=XXXX` link → joiners pick a team (auto-assigned to the smaller one, 4v4 max) → host starts the match |
| 👥 1 vs 1 | One keyboard: Blue = WASD + Space, Red = arrows + Enter |
| 🤖 vs Bot | Blue = WASD + Space, red bot plays against you |

**Kick** = tap the kick key when the white ring appears around your player.
Holding it dribbles the ball in front of you. **Esc** — back to menu.

## Architecture

- `server.js` — static files + WebSocket rooms (`ws`). Host-authoritative:
  the first player in a room (👑 host) runs the physics at 60 Hz and broadcasts
  state; everyone else sends inputs and renders the host's state — the same
  model haxball uses.
- `index.html` — the whole game: canvas renderer, physics (heavy players,
  light ball, elastic circle collisions, stadium walls with corner arcs,
  kick impulse + carry-dribble), menu/lobby UI.
- Room = the URL hash: `https://host/#room=ABCDE`. No accounts, no database.

## Hosting

Any Node host works (Fly.io, Railway, a VPS, or even a Mac on the LAN).
The GitHub Pages copy stays available for the offline modes — online rooms
need the Node server (WebSockets).

## Known limits (by design, for now)

- If the host leaves, the room dies (next joiner becomes host only on reload).
- No reconnection after a refresh — you rejoin as a new player.
- Spectators: none (join = play).