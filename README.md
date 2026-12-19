# HaxTeams ⚽

Haxball-like top-down football for **MS Teams** — add it as a tab to a chat, a
channel or a meeting and play in teams on a call. It is also a plain web page:
create a room, share the link, play in the browser. One HTML client, zero
frameworks.

Live: <https://alexandr-kravchuk.github.io/haxteams/>

## Run locally

```bash
npm install
npm start          # http://localhost:8788
npm test           # end-to-end checks in real Chrome (OFFLINE=1 skips the internet ones)
```

## Modes

| Mode | Controls |
|---|---|
| 🌐 **Create game** | Host creates a room → share the `#room=XXXXX` link or the code → joiners are auto-assigned to the smaller team (4 v 4 max) → host starts the match |
| 👥 1 vs 1 | One keyboard: Blue = WASD + Space, Red = arrows + Enter |
| 🤖 vs Bot | Blue = WASD + Space, the red bot plays against you |
| 💬 **Teams room** | In a Teams chat / channel / meeting tab there is nothing to create or share: everyone who opens the tab is in the same room |

**Kick** = tap the kick key when the white ring appears around your player.
Holding it dribbles the ball in front of you, releasing shoots. **Esc** — back
to the menu. Touch screens get a floating joystick (left) and a kick zone (right).

## MS Teams

The game runs in Teams as a **tab app**. Teams only needs an HTTPS URL of
`index.html` and a small app package (manifest + two icons).

### 1. Build the app package

```bash
npm run teams                                  # for the GitHub Pages URL above
npm run teams -- https://your.host/haxteams/   # or wherever you host the game
```

This writes `dist/haxteams-teams.zip` (and `dist/manifest.json` to look at).
The package is built from `teams/manifest.json`; the app id in it must match
`TEAMS_APP_ID` in `index.html`.

### 2. Install it in Teams

*Apps → Manage your apps → Upload an app → Upload a custom app* → pick the zip.
(Custom app upload has to be allowed by the tenant admin; alternatively the
admin uploads the same zip in *Teams admin center → Manage apps* for everybody.)

### 3. Play

| Where | What you get |
|---|---|
| **Personal app** (left rail) | The ordinary menu: vs Bot, 1 vs 1, rooms by link. *Copy Teams link* in the lobby gives a link that opens the room inside Teams. |
| **Chat or channel tab** (`+` → HaxTeams → Save) | One shared room per chat/channel. The player names come from Teams. First one in hosts and presses *Start match*; latecomers drop onto the pitch mid-match. |
| **Meeting** (`+ Apps` → HaxTeams) | The side panel offers **Share to stage** — the pitch then opens on the meeting stage for everyone; whoever wants to play presses *Join the match* there and lands in the meeting's room. Only presenters/organisers can share to stage (a Teams rule). |

How it works inside: the manifest points the tabs at `index.html?teams=1`. With
that flag the page loads the TeamsJS SDK, reads the context, and derives the
room code from the chat / channel / meeting id — so every member computes the
same room. `index.html?config=1` is the tab configuration page. In a plain
browser neither flag is set and the SDK is never loaded.

Click the pitch once so the tab has keyboard focus.

## Architecture

**Host-authoritative, like haxball.** The first player in a room becomes the
host (👑): their browser runs the physics at 60 Hz, the others send inputs and
render the host's snapshots. There is no game server.

Two transports carry the same protocol:

1. **WebRTC, peer-to-peer** (default, works from static hosting / GitHub
   Pages). Signalling goes through the free PeerJS cloud broker.
2. **WebSocket relay** (`server.js`, `/relay`) — the fallback for networks
   where WebRTC cannot connect (strict NAT, VPN: free public TURN servers are
   not something to rely on). The relay only forwards packets between the
   host and the guests. It is used automatically when the page is served by
   `server.js`; a statically hosted page can point at a deployed server with
   `RELAY_URL` in `index.html` or `?relay=wss://host/relay` (`?relay=off`
   forces peer-to-peer). Host and guests must use the same transport — invite
   links carry the choice.

Files:

- `index.html` — the whole game: canvas renderer, physics (heavy players, light
  ball, elastic circle collisions, goal posts, kick + carry-dribble), menu and
  lobby UI, both transports, the Teams integration.
- `lib/peerjs.min.js` — PeerJS 1.5.5 (MIT), vendored so no CDN sits between the
  players and the match.
- `server.js` — optional Node server: serves the game for local/LAN play and
  hosts the relay. Deploy it anywhere Node runs (`npm start`, port from `PORT`)
  behind HTTPS if WebRTC does not work for your players.
- `teams/` — Teams app manifest template, icons, package builder.
- `test/e2e.mjs` — the end-to-end test (bot, relay, WebRTC, shared rooms and
  host takeover, the Teams flows against a mocked TeamsJS host, layout).

Robustness notes:

- A hidden host tab keeps simulating (worker timer instead of
  `requestAnimationFrame`), so switching to another Teams tab does not freeze
  the match for everybody.
- Both sides ping once a second and say "bye" on page close; 6 s of silence
  counts as a departure, so a closed tab does not leave a ghost on the pitch.
- In a shared (Teams) room, when the host leaves the remaining players re-form
  the room by themselves: one of them becomes the new host and the lobby
  reopens (the running match and its score are lost).

## Known limits

- In a room created by link, if the host leaves the room dies (create a new one).
- No reconnection after a refresh — you rejoin as a new player.
- Spectators: none (join = play).
- Peer-to-peer mode needs the PeerJS cloud broker to open a room; when it is
  down or blocked, use the relay.
- Not verified inside a real Teams client yet: the automated test runs the
  Teams flows against a mocked TeamsJS host. Still to try for real: uploading
  the package, consenting to the stage permission, sharing to stage, and the
  *Copy Teams link* deep link (a custom-uploaded app may get another app id).
- `BASE_URL=https://… npm test` runs the checks against a deployed static copy.

## Rules

- Match timer: **5:00** countdown; at 0:00 — FULL TIME overlay with the result and a
  "Play again" button (host). Haxball classic stadium: 740×340 pitch with straight
  walls, goal mouth 128 wide with physical goal posts, goal net that barely bounces
  the ball (bCoef 0.1), kickoff spawns at distance 170.
- Goal → kickoff reset after a 1.5 s celebration.
- No offside, no throw-ins: the ball bounces off the walls (restitution 0.5).

## Turbo exploit for haxball.com/play

`exploit-turbo.js` is a console snippet for the ORIGINAL haxball site: paste it
into DevTools on <https://www.haxball.com/play>, press **Z** in the game and
your disc gets turbo mode (acceleration 0.1 → 0.3), press Z again to switch it
off. Haxball hides everything inside one IIFE, so the exploit fetches the
game's own `game-min.js`, injects a one-line capture of every physics struct
into the per-tick physics, re-boots the game with it (and drives the nick →
join flow back itself), then flips `struct.Qe` live — the physics reads it
every tick, so speed changes mid-match.

## Privacy

HaxTeams has no backend of its own and stores nothing about you on a server.
Your display name is kept in your browser's `localStorage` and sent to the other
players in your room. In Teams the name is prefilled from your Teams profile;
the chat / channel / meeting id is used only inside your browser to compute the
room code. Game traffic goes directly between players (WebRTC) or through the
relay you deploy; signalling uses the public PeerJS broker.

## Terms of use

A hobby project, provided as is, without warranty of any kind. ISC license.
