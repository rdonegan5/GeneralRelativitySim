// Screenshots of the running page through headless Edge/Chrome (DevTools protocol), for checking
// the look at phone and PC sizes. Needs the local server running (npm run serve) and Node 22+.
// Usage: node scripts/shoot.mjs <outDir> [url]
// Writes pc-<tab>.png and phone-<tab>.png and prints any console errors.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const out = process.argv[2] || 'shots';
const url = process.argv[3] || 'http://localhost:5191/learn.html';
mkdirSync(out, { recursive: true });
const pf = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
const browser = pf.flatMap((p) => [join(p, 'Microsoft', 'Edge', 'Application', 'msedge.exe'), join(p, 'Google', 'Chrome', 'Application', 'chrome.exe')]).find(existsSync);
if (!browser) throw new Error('no Edge or Chrome found');
const port = 9333;
const proc = spawn(browser, [
  '--headless=new', `--remote-debugging-port=${port}`, '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
  '--hide-scrollbars', `--user-data-dir=${mkdtempSync(join(tmpdir(), 'grs-'))}`, 'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let target;
for (let i = 0; i < 50 && !target; i++) {
  await sleep(200);
  try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page'); } catch {}
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0;
const waiting = new Map();
const errors = [];
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); }
  if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) errors.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const evalJs = (expression) => send('Runtime.evaluate', { expression, awaitPromise: true });

await send('Runtime.enable');
await send('Page.enable');
const sizes = { pc: { width: 1400, height: 1000, deviceScaleFactor: 1, mobile: false }, phone: { width: 390, height: 844, deviceScaleFactor: 2, mobile: true } };
const tabs = (process.env.TABS || 'orbit,clock,sheet,waves').split(',');
for (const [name, size] of Object.entries(sizes)) {
  await send('Emulation.setDeviceMetricsOverride', size);
  await send('Page.navigate', { url: url + (url.includes('#') ? '' : `#tab=${tabs[0]}`) });
  await sleep(4000);
  for (const tab of tabs) {
    await evalJs(`document.querySelector('[data-tab="${tab}"]').click()`);
    await sleep(tab === 'waves' ? 6000 : 2500);
    if (name === 'phone') await evalJs(`document.querySelector('[data-panel="${tab}"]').scrollIntoView({block:'start'})`);
    else await evalJs('window.scrollTo(0,0)');
    await sleep(300);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(out, `${name}-${tab}.png`), Buffer.from(shot.result.data, 'base64'));
  }
  if (name === 'phone') {
    await evalJs('window.scrollTo(0,0)');
    await sleep(300);
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(out, 'phone-top.png'), Buffer.from(shot.result.data, 'base64'));
  }
}
console.log(errors.length ? `Console errors:\n${errors.join('\n')}` : 'No console errors.');
ws.close();
proc.kill();
process.exit(0);
