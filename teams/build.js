// Builds the MS Teams app package: dist/haxteams-teams.zip
//   node teams/build.js [https://where.the/game/is/hosted/]
// The URL is where index.html is served over HTTPS (default: GitHub Pages).
// No dependencies: the zip is written by hand (deflate + CRC from node:zlib).
"use strict";
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const DEFAULT_URL = "https://alexandr-kravchuk.github.io/haxteams/";
let base = process.argv[2] || process.env.HAXTEAMS_URL || DEFAULT_URL;
let url;
try { url = new URL(base); } catch { fail(`not a URL: ${base}`); }
if (url.protocol !== "https:") fail("Teams only loads tabs over https://");
url.search = ""; url.hash = "";
if (!url.pathname.endsWith("/") && !url.pathname.endsWith(".html")) url.pathname += "/";
base = url.href;

const manifest = fs.readFileSync(path.join(__dirname, "manifest.json"), "utf8")
  .replaceAll("{{BASE_URL}}", base)
  .replaceAll("{{DOMAIN}}", url.host);
JSON.parse(manifest);   // a broken template must fail here, not in Teams

const files = [
  ["manifest.json", Buffer.from(manifest, "utf8")],
  ["color.png", fs.readFileSync(path.join(__dirname, "color.png"))],
  ["outline.png", fs.readFileSync(path.join(__dirname, "outline.png"))],
];

const out = path.join(__dirname, "..", "dist");
fs.mkdirSync(out, { recursive: true });
const zipPath = path.join(out, "haxteams-teams.zip");
fs.writeFileSync(zipPath, zip(files));
fs.writeFileSync(path.join(out, "manifest.json"), manifest);
console.log(`Teams app package: ${path.relative(process.cwd(), zipPath)}\n  tab URL: ${base}?teams=1\n  upload it in Teams: Apps → Manage your apps → Upload an app → Upload a custom app`);

function fail(msg) { console.error("teams/build.js: " + msg); process.exit(1); }

function crc32(buf) {
  if (zlib.crc32) return zlib.crc32(buf);
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function zip(entries) {
  const local = [], central = [];
  let offset = 0;
  for (const [name, data] of entries) {
    const nameBuf = Buffer.from(name, "utf8");
    const body = zlib.deflateRawSync(data, { level: 9 });
    const crc = crc32(data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);            // version needed
    head.writeUInt16LE(0x0800, 6);        // UTF-8 names
    head.writeUInt16LE(8, 8);             // deflate
    head.writeUInt16LE(0, 10);            // time
    head.writeUInt16LE(0x21, 12);         // date: 1980-01-01 (reproducible builds)
    head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(body.length, 18);
    head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(nameBuf.length, 26);
    head.writeUInt16LE(0, 28);
    local.push(head, nameBuf, body);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(0x0800, 8);
    cen.writeUInt16LE(8, 10);
    cen.writeUInt16LE(0, 12);
    cen.writeUInt16LE(0x21, 14);
    cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(body.length, 20);
    cen.writeUInt32LE(data.length, 24);
    cen.writeUInt16LE(nameBuf.length, 28);
    cen.writeUInt32LE(offset, 42);
    central.push(cen, nameBuf);
    offset += head.length + nameBuf.length + body.length;
  }
  const cenBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cenBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, cenBuf, end]);
}
