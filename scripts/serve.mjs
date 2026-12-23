// GR Simulator's local server (ES modules don't load from file://).
//   npm start                      → http://localhost:5191
//   node scripts/serve.mjs --open  → also opens GR Simulator in its own app window (Start GR Simulator.bat)
//   --lan                          → also reachable from a phone on the same Wi-Fi
//
// Ports: 5191 first, then 5192 … 5199 if another program has it (PORT=... picks the first one to
// try). A second start finds the GR Simulator already running on any of them and just opens it.
import { createServer, get } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const firstPort = Number(process.env.PORT) || 5191;
const ports = Array.from({ length: 9 }, (_, i) => firstPort + i);
const open = process.argv.includes('--open');
const lan = process.argv.includes('--lan');
let port = firstPort;
let url = `http://localhost:${port}/`;
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.py': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
};

// Opens the app in its own window (Edge or Chrome "app" mode), or the default browser.
function openWindow() {
  const pf = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
  const candidates = process.platform === 'win32'
    ? pf.flatMap((p) => [join(p, 'Microsoft', 'Edge', 'Application', 'msedge.exe'), join(p, 'Google', 'Chrome', 'Application', 'chrome.exe')])
    : [];
  const browser = candidates.find((p) => existsSync(p));
  const detached = { detached: true, stdio: 'ignore' };
  if (browser) spawn(browser, [`--app=${url}`, '--window-size=1400,900'], detached).unref();
  else if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url], detached).unref();
  else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], detached).unref();
}

function lanAddresses() {
  return Object.values(networkInterfaces())
    .flat()
    .filter((a) => a && a.family === 'IPv4' && !a.internal)
    .map((a) => `http://${a.address}:${port}/`);
}

// What is on this port: 'gr' (GR Simulator, an earlier start still running), 'other' (another
// program) or 'free'. Both 127.0.0.1 and ::1 are asked, since "localhost" can mean either.
function askHost(host, p) {
  return new Promise((done) => {
    const req = get({ host, port: p, path: '/manifest.webmanifest', timeout: 1500 }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => done(body.includes('"General Relativity Simulator"') ? 'gr' : 'other'));
    });
    req.on('error', (e) => done(['ECONNREFUSED', 'EADDRNOTAVAIL', 'EAFNOSUPPORT', 'ENETUNREACH'].includes(e.code) ? 'free' : 'other'));
    req.on('timeout', () => {
      req.destroy();
      done('other');
    });
  });
}
async function whatIsOn(p) {
  const seen = await Promise.all(['127.0.0.1', '::1'].map((h) => askHost(h, p)));
  return seen.includes('gr') ? 'gr' : seen.includes('other') ? 'other' : 'free';
}

function listen(server, p) {
  return new Promise((ok, fail) => {
    const onError = (e) => fail(e);
    server.once('error', onError);
    server.listen(p, lan ? '0.0.0.0' : '127.0.0.1', () => {
      server.off('error', onError);
      ok();
    });
  });
}

const server = createServer(async (req, res) => {
  let path;
  try {
    path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  const file = normalize(join(root, path.endsWith('/') ? path + 'index.html' : path));
  if (file !== root && !file.startsWith(root + sep)) {
    res.writeHead(403).end();
    return;
  }
  try {
    const body = await readFile(file);
    res
      .writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' })
      .end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
});

let started = false;
for (const p of ports) {
  const on = await whatIsOn(p);
  if (on === 'gr') {
    url = `http://localhost:${p}/`;
    console.log(`GR Simulator is already running at ${url}`);
    if (open) openWindow();
    process.exit(0);
  }
  if (on === 'other') {
    console.log(`Port ${p} is used by another program; trying ${p + 1}.`);
    continue;
  }
  try {
    await listen(server, p);
    port = p;
    url = `http://localhost:${p}/`;
    started = true;
    break;
  } catch (e) {
    if (e.code !== 'EADDRINUSE' && e.code !== 'EACCES') throw e;
    console.log(`Port ${p} can't be used (${e.code}); trying ${p + 1}.`);
  }
}
if (!started) {
  console.error(`Ports ${ports[0]} to ${ports.at(-1)} are all used by other programs, so GR Simulator can't start.`);
  console.error('Close one of them, or start with another port: set PORT=6191 and start again.');
  process.exit(1);
}
console.log(`GR Simulator is running at ${url}`);
if (lan) for (const a of lanAddresses()) console.log(`  on your phone (same Wi-Fi): ${a}`);
if (open) openWindow();
