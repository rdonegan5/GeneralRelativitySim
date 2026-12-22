// GR Simulator's local server (ES modules don't load from file://).
//   npm start                      → http://localhost:5191
//   node scripts/serve.mjs --open  → also opens GR Simulator in its own app window (Start GR Simulator.bat)
//   --lan                          → also reachable from a phone on the same Wi-Fi
//
// The port is fixed so "Start GR Simulator.bat" can find an earlier start. Change it with PORT=...
import { createServer, get } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const port = Number(process.env.PORT) || 5191;
const open = process.argv.includes('--open');
const lan = process.argv.includes('--lan');
const url = `http://localhost:${port}/`;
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

// Is GR Simulator already being served on this port (an earlier start still running)?
function alreadyRunning() {
  return new Promise((done) => {
    const req = get(`${url}manifest.webmanifest`, { timeout: 1500 }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => done(body.includes('"General Relativity Simulator"')));
    });
    req.on('error', () => done(false));
    req.on('timeout', () => {
      req.destroy();
      done(false);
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

server.on('error', async (e) => {
  if (e.code === 'EADDRINUSE') {
    if (await alreadyRunning()) {
      console.log(`GR Simulator is already running at ${url}`);
      if (open) openWindow();
      process.exit(0);
    }
    console.error(`Port ${port} is used by another program, so GR Simulator can't start.`);
    console.error('Close that program, or start with another port (set PORT=5192).');
    process.exit(1);
  }
  throw e;
});

server.listen(port, lan ? '0.0.0.0' : '127.0.0.1', () => {
  console.log(`GR Simulator is running at ${url}`);
  if (lan) for (const a of lanAddresses()) console.log(`  on your phone (same Wi-Fi): ${a}`);
  if (open) openWindow();
});
