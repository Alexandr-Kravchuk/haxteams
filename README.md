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

**Peer-to-peer, no server of our own.** The first player who creates a game
becomes the orchestrator (👑 host) and runs the physics at 60 Hz, exactly
like haxball. Players connect to the host over **WebRTC** (signalling via the
free PeerJS cloud broker, STUN/TURN included), send inputs, and receive the
host's state. Everyone else renders it.

- `index.html` — the whole game: canvas renderer, physics (heavy players,
  light ball, elastic circle collisions, stadium walls with corner arcs,
  kick impulse + carry-dribble), menu/lobby UI, PeerJS networking.
- `server.js` — optional: serves the same files locally (`npm start`) when
  you want to play on a LAN without GitHub Pages.
- Room = the URL hash: `…/#room=ABCDE`. No accounts, no database, no hosting
  cost — the GitHub Pages build is fully playable online.

## Known limits (by design, for now)

- If the host leaves, the room dies (someone must create a new game).
- The PeerJS cloud broker does signalling only; if it's down, rooms can't be
  created/joined until it recovers.
- No reconnection after a refresh — you rejoin as a new player.
- Spectators: none (join = play).
## Rules

- Match timer: **5:00** countdown; at 0:00 — FULL TIME overlay with the result and a
  "Play again" button (host). Haxball classic stadium: 740×340 pitch with straight
  walls, goal mouth 128 wide with physical goal posts, goal net that barely bounces
  the ball (bCoef 0.1), kickoff spawns at distance 170.
- Goal → kickoff reset after a 1.5 s celebration.
- No offside, no throw-ins: the ball bounces off the walls (restitution 0.5).
