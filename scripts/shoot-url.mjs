// Screenshots of any page through headless Edge/Chrome, with optional steps before each shot.
// Usage: node scripts/shoot-url.mjs <plan.json>
// plan: { "gpu": false, "shots": [{ "url", "out", "width", "height", "mobile", "wait", "js", "fullPage", "result" }] }
// "js" runs before the shot (awaited); "result": print the value of that expression after waiting.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';

const plan = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const pf = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
const browser = pf.flatMap((p) => [join(p, 'Microsoft', 'Edge', 'Application', 'msedge.exe'), join(p, 'Google', 'Chrome', 'Application', 'chrome.exe')]).find(existsSync);
if (!browser) throw new Error('no Edge or Chrome found');
const port = 9334;
const flags = plan.gpu ? ['--headless=new', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu'] : ['--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const proc = spawn(browser, [...flags, `--remote-debugging-port=${port}`, '--hide-scrollbars', `--user-data-dir=${mkdtempSync(join(tmpdir(), 'grs-'))}`, 'about:blank'], { stdio: 'ignore' });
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
  if (m.method === 'Page.javascriptDialogOpening') {
    console.log(`dialog: ${m.params.message} (accepted)`);
    ws.send(JSON.stringify({ id: 99999 + Math.floor(Math.random() * 1e6), method: 'Page.handleJavaScriptDialog', params: { accept: true } }));
  }
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
});
const send = (method, params = {}) => new Promise((r) => { const i = ++id; waiting.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const evalJs = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
await send('Runtime.enable');
await send('Page.enable');
let lastUrl = null;
for (const s of plan.shots) {
  await send('Emulation.setDeviceMetricsOverride', { width: s.width ?? 1400, height: s.height ?? 1000, deviceScaleFactor: s.mobile ? 2 : 1, mobile: !!s.mobile });
  if (s.url && (s.url !== lastUrl || s.reload)) {
    await send('Page.navigate', { url: s.url });
    lastUrl = s.url;
    await sleep(s.load ?? 2500);
  }
  if (s.js) await evalJs(`(async () => { ${s.js} })()`);
  await sleep(s.wait ?? 800);
  if (s.result) console.log(`${s.out ?? 'result'}: ${JSON.stringify(await evalJs(s.result))}`);
  if (s.out) {
    let clip;
    if (s.fullPage) {
      const h = await evalJs('document.documentElement.scrollHeight');
      await send('Emulation.setDeviceMetricsOverride', { width: s.width ?? 1400, height: Math.min(h, 6000), deviceScaleFactor: s.mobile ? 2 : 1, mobile: !!s.mobile });
      await sleep(400);
    }
    const jpg = /\.jpe?g$/.test(s.out);
    const shot = await send('Page.captureScreenshot', { format: jpg ? 'jpeg' : 'png', ...(jpg ? { quality: s.quality ?? 85 } : {}), ...(clip ? { clip } : {}) });
    mkdirSync(dirname(s.out), { recursive: true });
    writeFileSync(s.out, Buffer.from(shot.result.data, 'base64'));
  }
}
console.log(errors.length ? `Console errors:\n${errors.join('\n')}` : 'No console errors.');
ws.close();
proc.kill();
process.exit(0);
