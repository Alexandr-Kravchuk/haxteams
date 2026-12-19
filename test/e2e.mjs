// End-to-end smoke test: real Chrome, real server, real transports.
//   npm test                 (needs Google Chrome installed)
//   OFFLINE=1 npm test       skips the checks that need the internet
//                            (PeerJS cloud broker, Teams SDK CDN)
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 8791;
// BASE_URL=http://host/sub/path/ tests a copy served by somebody else (a static
// host, like GitHub Pages): no server.js, no relay — peer-to-peer only
const EXTERNAL = process.env.BASE_URL || "";
const BASE = EXTERNAL || `http://localhost:${PORT}/`;
const OFFLINE = !!process.env.OFFLINE;

let failed = 0;
function check(name, ok, extra = "") {
  console.log(`${ok ? "  ✅" : "  ❌"} ${name}${extra ? "  — " + extra : ""}`);
  if (!ok) failed++;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

const server = EXTERNAL ? { kill() {} } : spawn(process.execPath, ["server.js"], { cwd: ROOT, env: { ...process.env, PORT: String(PORT) }, stdio: "pipe" });
if (!EXTERNAL) await new Promise((res, rej) => { server.stdout.once("data", res); server.once("exit", () => rej(new Error("server died"))); });
const browser = await chromium.launch({ channel: "chrome", headless: !process.env.HEADED });

async function open(url, { init, width = 1100, height = 700 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  const p = await ctx.newPage();
  p.errors = [];
  p.on("pageerror", e => p.errors.push(e.message));
  if (init) await p.addInitScript(init);
  await p.goto(url);
  return p;
}
const snap = p => p.evaluate(() => ({
  state, mode, isHost, mt: matchTime, relayUrl, sharedRoom,
  roster: roster.map(r => r.name + ":" + r.team + (r.host ? ":host" : "")),
  ball: [ball.pos.x, ball.pos.y],
  players: players.map(q => ({ id: q.id, name: q.name, team: q.team, x: q.pos.x, y: q.pos.y })),
  status: document.getElementById("lobbyStatus").textContent,
  visible: ["menu", "lobby", "join", "hostleft", "sidepanel", "teamsConfig", "stage", "fulltime"].filter(id => !document.getElementById(id).classList.contains("hidden")),
}));
const waitFor = (p, fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout }).then(() => true, () => false);

try {
  // ------------------------------------------------------------ offline
  console.log("vs Bot");
  {
    const p = await open(BASE);
    await p.click("#btnBot");
    const before = await snap(p);
    await p.keyboard.down("d");
    await sleep(1500);
    await p.keyboard.up("d");
    const after = await snap(p);
    check("match starts", after.state === "play" && after.players.length === 2);
    check("WASD moves the blue player", after.players[0].x > before.players[0].x + 40, `x ${before.players[0].x} → ${after.players[0].x.toFixed(0)}`);
    check("clock runs", after.mt < 300 && after.mt > 290);
    // a tap far from the ball must not turn into a shot later (TAP_TTL_MS)
    await p.evaluate(() => { players[1].bot = false; players[1].pos.x = 300; players[0].pos.x = -300; players[0].pos.y = 100; players[0].vel = { x: 0, y: 0 }; ball.pos = { x: 0, y: 0 }; ball.vel = { x: 0, y: 0 }; });
    await p.keyboard.press(" ");
    await sleep(600);
    const stale = await p.evaluate(() => players[0].evQueue.length);
    check("a tap out of reach expires", stale === 0, `queued events: ${stale}`);
    // a tap next to the ball shoots it
    await p.evaluate(() => { players[0].pos = { x: -30, y: 0 }; players[0].facing = { x: 1, y: 0 }; ball.pos = { x: 0, y: 0 }; ball.vel = { x: 0, y: 0 }; });
    await p.keyboard.press(" ");
    await sleep(300);
    const shot = await snap(p);
    check("a tap next to the ball kicks it", shot.ball[0] > 40, `ball x ${shot.ball[0].toFixed(0)}`);
    check("no page errors", p.errors.length === 0, p.errors.join("; "));
    await p.context().close();
  }

  // ------------------------------------------------------------ online
  async function onlineMatch(label, query) {
    console.log(label);
    const h = await open(BASE + query), g = await open(BASE + query);
    await h.fill("#nameInput", "Hosty");
    await h.click("#btnCreate");
    check("host opens a room", await waitFor(h, () => roomMeta.length === 1), (await snap(h)).status);
    const hs = await snap(h);
    const p2p = query.includes("off") || !!EXTERNAL;
    check(p2p ? "transport: WebRTC" : "transport: relay", p2p ? hs.relayUrl === null : /^ws:\/\/localhost/.test(hs.relayUrl || ""), String(hs.relayUrl));
    const code = await h.evaluate(() => roomCode);
    // the guest follows the invite link (hash) → name screen → join
    await g.goto(BASE + query + "#room=" + code);
    await g.reload();
    await g.fill("#joinName", "Guesty");
    await g.click("#btnJoin");
    check("guest joins", await waitFor(h, () => roomMeta.length === 2, null, 25000), (await snap(g)).status);
    await waitFor(g, () => roster.length === 2);
    const gs = await snap(g);
    check("guest sees both teams", gs.roster.join() === "Hosty:blue:host,Guesty:red", gs.roster.join());
    await g.click("#btnSwitch");
    check("switch team", await waitFor(g, () => roster.length === 2 && roster.every(r => r.team === "blue")));
    await g.click("#btnSwitch");
    await waitFor(g, () => roster.some(r => r.team === "red"));
    await h.click("#btnStart");
    check("guest enters the match", await waitFor(g, () => state === "play" && players.length === 2));
    const g0 = await snap(g);
    await g.keyboard.down("ArrowUp");
    await sleep(1200);
    await g.keyboard.up("ArrowUp");
    await sleep(200);
    const h1 = await snap(h), g1 = await snap(g);
    const hostView = h1.players.find(q => q.name === "Guesty"), guestView = g1.players.find(q => q.name === "Guesty");
    check("guest input moves the guest on the host", hostView.y < -30, `y ${hostView.y.toFixed(0)}`);
    check("guest renders the host's state", Math.abs(hostView.y - guestView.y) < 12 && g1.mt < g0.mt, `host y ${hostView.y.toFixed(0)}, guest y ${guestView.y.toFixed(0)}`);
    // the host stops getting animation frames (background tab, offscreen
    // iframe — which still reports "visible"): the worker tick must carry the match
    await h.evaluate(() => { window.requestAnimationFrame = () => 0; });
    await sleep(300);
    const t0 = (await snap(g)).mt;
    await sleep(1500);
    const t1 = (await snap(g)).mt;
    check("hidden host keeps the match running", t0 - t1 > 1.2, `clock ${t0.toFixed(2)} → ${t1.toFixed(2)}`);
    check("no 'connection lost' on the guest", !(await snap(g)).visible.includes("hostleft"));
    // goal: put the ball in the red goal on the host
    await h.evaluate(() => { ball.pos = { x: FW / 2 - 5, y: 0 }; ball.vel = { x: 6, y: 0 }; ball.owner = null; });
    check("goal reaches the guest", await waitFor(g, () => score.left === 1, null, 5000));
    check("kickoff after the goal", await waitFor(g, () => state === "play" && Math.abs(ball.pos.x) < 1, null, 6000));
    // a ninth player gets a final "full", not a reconnect loop
    await h.evaluate(() => { for (let i = 0; i < 6; i++) roomMeta.push({ id: 100 + i, name: "pad" + i, team: i % 2 ? "red" : "blue", conn: null }); });
    const x = await open(BASE + query + "#room=" + code);
    await x.fill("#joinName", "Ninth");
    await x.click("#btnJoin");
    const gotFull = await waitFor(x, () => /full/i.test(document.getElementById("lobbyStatus").textContent));
    await sleep(8000);   // longer than the liveness silence
    const xs = await snap(x);
    check("full room: the latecomer is told so, and it sticks", gotFull && /full/i.test(xs.status) && xs.visible.join() === "lobby", xs.status + " / " + xs.visible.join());
    await x.context().close();
    await h.evaluate(() => { roomMeta = roomMeta.filter(p => p.id < 100); });
    // guest leaves → the host's roster shrinks
    await g.context().close();
    check("guest leaving updates the room", await waitFor(h, () => roomMeta.length === 1 && players.length === 1, null, 15000));
    check("no page errors", h.errors.length + g.errors.length === 0, [...h.errors, ...g.errors].join("; "));
    await h.context().close();
  }
  if (!EXTERNAL) await onlineMatch("Online via the WebSocket relay (served by server.js)", "");
  if (!OFFLINE) await onlineMatch("Online peer-to-peer (WebRTC + PeerJS broker)", EXTERNAL ? "" : "?relay=off");

  // ------------------------------------------------------------ shared room
  async function sharedRoomTest(label, extra) {
    console.log(label);
    const key = "chat-" + Math.random().toString(36).slice(2, 8);
    const a = await open(BASE + "?sharedroom=" + key + "&name=Ann" + extra);
    check("first one in hosts", await waitFor(a, () => isHost && roomMeta.length === 1));
    const b = await open(BASE + "?sharedroom=" + key + "&name=Bob" + extra);
    const c = await open(BASE + "?sharedroom=" + key + "&name=Cid" + extra);
    check("the others join the same room", await waitFor(a, () => roomMeta.length === 3));
    const other = await open(BASE + "?sharedroom=" + key + "-other&name=Zed" + extra);
    check("another chat gets another room", await waitFor(other, () => isHost && roomMeta.length === 1) && (await snap(a)).roster.length === 3);
    await other.context().close();
    await a.click("#btnStart");
    check("match runs for everybody", await waitFor(c, () => state === "play" && players.length === 3));
    await a.context().close();   // the host walks away
    const took = await waitFor(b, () => roster.length === 2, null, 30000) && await waitFor(c, () => roster.length === 2, null, 30000);
    const sb = await snap(b), sc = await snap(c);
    check("host left → the room re-forms with a new host", took && (sb.isHost !== sc.isHost), `B host=${sb.isHost} C host=${sc.isHost} roster=${sb.roster.join()} | ${sc.roster.join()} | ${sb.status} | ${sc.status}`);
    check("no page errors", b.errors.length + c.errors.length === 0, [...b.errors, ...c.errors].join("; "));
    await b.context().close(); await c.context().close();
  }
  if (!EXTERNAL) await sharedRoomTest("Shared room (what a Teams chat tab uses) + host takeover — relay", "");
  if (!OFFLINE) await sharedRoomTest("Shared room + host takeover — peer-to-peer", EXTERNAL ? "" : "&relay=off");

  // ------------------------------------------------------------ Teams (mock SDK)
  console.log("MS Teams integration (mocked TeamsJS host)");
  const mock = (ctx) => `
    window.__calls = [];
    window.microsoftTeams = {
      app: { initialize: async () => {}, getContext: async () => (${JSON.stringify(ctx)}), notifySuccess() { __calls.push(["notifySuccess"]); } },
      pages: { config: {
        registerOnSaveHandler(fn) { window.__save = fn; },
        setValidityState(v) { __calls.push(["validity", v]); },
        setConfig: async (c) => { __calls.push(["setConfig", c]); },
      } },
      meeting: { shareAppContentToStage(cb, url) { __calls.push(["stage", url]); cb(null, true); } },
    };`;
  {
    const p = await open(BASE + "?teams=1", { init: mock({ user: { displayName: "Olena Teams" }, chat: { id: "19:meeting_abc@thread.v2" }, page: { frameContext: "content" } }) });
    check("chat tab: lands in the chat's room, no menu", await waitFor(p, () => isHost && roomMeta.length === 1 && sharedRoom));
    const s = await snap(p);
    check("chat tab: name comes from Teams", s.roster[0] === "Olena Teams:blue:host", s.roster.join());
    check("chat tab: lobby shown", s.visible.join() === "lobby", s.visible.join());
    const q = await open(BASE + "?teams=1", { init: mock({ user: { userPrincipalName: "taras@contoso.com" }, chat: { id: "19:meeting_abc@thread.v2" }, page: { frameContext: "content" } }) });
    check("chat tab: a colleague joins the same room", await waitFor(p, () => roomMeta.length === 2) && (await waitFor(q, () => roster.length === 2)), (await snap(q)).roster.join());
    await q.context().close(); await p.context().close();
  }
  {
    const p = await open(BASE + "?teams=1", { width: 320, height: 640, init: mock({ user: { displayName: "Olena" }, meeting: { id: "MCMxOTptZWV0aW5n" }, page: { frameContext: "sidePanel" } }) });
    check("meeting side panel: offers the stage", await waitFor(p, () => !document.getElementById("sidepanel").classList.contains("hidden")));
    await p.click("#btnStage");
    const calls = await p.evaluate(() => __calls);
    const stage = calls.find(c => c[0] === "stage");
    check("meeting side panel: shares the tab URL to the stage", !!stage && stage[1] === BASE + "?teams=1", stage && stage[1]);
    await p.screenshot({ path: path.join(ROOT, "test", "out-sidepanel.png") });
    await p.context().close();
  }
  {
    const p = await open(BASE + "?teams=1", { init: mock({ user: { displayName: "Olena" }, meeting: { id: "MCMxOTptZWV0aW5n" }, page: { frameContext: "meetingStage" } }) });
    check("meeting stage: nobody is drafted — a Join button", await waitFor(p, () => !document.getElementById("stage").classList.contains("hidden")) && !(await snap(p)).sharedRoom);
    await p.click("#btnStageJoin");
    check("meeting stage: Join enters the meeting's room", await waitFor(p, () => isHost && roomMeta.length === 1 && !!sharedRoom));
    await p.context().close();
  }
  {
    const p = await open(BASE + "?teams=1", { init: mock({ user: { displayName: "Olena" }, page: { frameContext: "content", subPageId: "ABCDE" } }) });
    check("deep link: opens the join screen for that room", await waitFor(p, () => pendingRoom === "ABCDE" && !document.getElementById("join").classList.contains("hidden")));
    await p.context().close();
  }
  {
    const p = await open(BASE + "?teams=1", { init: mock({ user: { displayName: "Olena" }, page: { frameContext: "content" } }) });
    await sleep(800);
    const s = await snap(p);
    check("personal tab: ordinary menu, Teams name prefilled", s.visible.join() === "menu" && (await p.inputValue("#nameInput")) === "Olena", s.visible.join());
    await p.context().close();
  }
  {
    const p = await open(BASE + "?config=1", { init: mock({ user: {}, page: { frameContext: "settings" } }) });
    await waitFor(p, () => typeof __save === "function");
    const ok = await p.evaluate(() => new Promise(res => __save({ notifySuccess: () => res(true), notifyFailure: () => res(false) })));
    const calls = await p.evaluate(() => __calls);
    const cfg = (calls.find(c => c[0] === "setConfig") || [])[1];
    check("config page: Save stores the tab URL", ok && cfg && cfg.contentUrl === BASE + "?teams=1" && calls.some(c => c[0] === "validity" && c[1] === true), JSON.stringify(cfg));
    await p.context().close();
  }
  if (!OFFLINE) {
    const p = await open(BASE + "?teams=1");   // the REAL SDK, outside Teams
    const ok = await waitFor(p, () => !!window.microsoftTeams, null, 15000);
    check("real Teams SDK loads from the CDN (SRI matches)", ok);
    await sleep(6000);
    const s = await snap(p);
    check("outside Teams the page falls back to the web menu", s.visible.join() === "menu" && p.errors.length === 0, s.visible.join() + " " + p.errors.join("; "));
    await p.click("#btnBot");
    check("…and is playable", await waitFor(p, () => state === "play"));
    await p.context().close();
  }

  // ------------------------------------------------------------ layout
  console.log("Layout");
  for (const [w, h] of [[320, 640], [1100, 700]]) {
    const p = await open(BASE, { width: w, height: h });
    const overflow = await p.evaluate(() => [...document.querySelectorAll("#menu > *")].filter(el => { const r = el.getBoundingClientRect(); return r.left < -1 || r.right > innerWidth + 1; }).map(el => el.id || el.className || el.tagName));
    check(`menu fits ${w}px`, overflow.length === 0, overflow.join());
    await p.screenshot({ path: path.join(ROOT, "test", `out-menu-${w}.png`) });
    await p.context().close();
  }
} catch (e) {
  console.error(e);
  failed++;
} finally {
  await browser.close();
  server.kill();
}
console.log(failed ? `\n${failed} check(s) FAILED` : "\nAll checks passed");
process.exit(failed ? 1 : 0);
