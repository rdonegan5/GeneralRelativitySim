// General Relativity Simulator: wiring. The physics is in physics.js (tested), the black hole
// view in lens.js + shader.js, and one module per side panel.
import { createLens, QUALITY } from './lens.js?v=202612220455';
import { createOrbit } from './orbit.js?v=202612220455';
import { createClocks } from './clock.js?v=202612220455';
import { createSheet } from './sheet.js?v=202612220455';
import { createWaves } from './waves.js?v=202612220455';
import { fmt } from './ui.js?v=202612220455';
import { M_SUN_S, M_SUN_KM, staticClockRate, shadowAngle } from './physics.js?v=202612220455';

const $ = (id) => document.getElementById(id);
const DEG = 180 / Math.PI;

// ---------------------------------------------------------------- state
const view = {
  massSun: 10,
  camKm: 450, // camera distance from the centre, km
  yaw: 0.35,
  pitch: 0.1,
  fovDeg: 60,
  quality: 'med',
  disk: true,
  grid: false,
};
const rsKm = () => 2 * M_SUN_KM * view.massSun;
const rCam = () => view.camKm / rsKm();
let tab = 'orbit';

// Mass slider: 1 to 100 suns, logarithmic.
const massFromSlider = (v) => Math.pow(10, (2 * v) / 1000);
const sliderFromMass = (m) => (1000 * Math.log10(m)) / 2;

// ---------------------------------------------------------------- URL (shareable state)
function readHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  const num = (k, lo, hi) => { const v = parseFloat(p.get(k)); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null; };
  view.massSun = num('m', 1, 100) ?? view.massSun;
  view.camKm = num('d', 5, 1e5) ?? view.camKm;
  view.yaw = num('yaw', -100, 100) ?? view.yaw;
  view.pitch = num('pitch', -1.45, 1.45) ?? view.pitch;
  if (p.has('disk')) view.disk = p.get('disk') !== '0';
  if (p.has('grid')) view.grid = p.get('grid') === '1';
  if (QUALITY[p.get('q')]) view.quality = p.get('q');
  if (['orbit', 'clock', 'sheet', 'waves'].includes(p.get('tab'))) tab = p.get('tab');
}
let hashTimer = 0;
function writeHash() {
  clearTimeout(hashTimer);
  hashTimer = setTimeout(() => {
    const p = new URLSearchParams({
      m: view.massSun.toFixed(2), d: view.camKm.toFixed(0), yaw: view.yaw.toFixed(3), pitch: view.pitch.toFixed(3),
      disk: view.disk ? '1' : '0', grid: view.grid ? '1' : '0', q: view.quality, tab,
    });
    history.replaceState(null, '', `#${p}`);
  }, 300);
}
readHash();

// ---------------------------------------------------------------- black hole view
const canvas = $('sky');
let lens = null;
try {
  lens = createLens(canvas);
} catch (e) {
  console.error(e);
}
if (!lens) $('nogl').hidden = false;

let dirty = true;
const redraw = () => { dirty = true; };

function clampCamera() {
  const minKm = rsKm() * 1.05;
  if (view.camKm < minKm) view.camKm = minKm;
  view.camKm = Math.min(view.camKm, rsKm() * 2000);
}

// drag to look around, pinch / wheel to zoom
const pointers = new Map();
let pinch0 = null;
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, [e.clientX, e.clientY]);
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    pinch0 = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), km: view.camKm };
  }
  $('hint').style.opacity = 0;
});
canvas.addEventListener('pointermove', (e) => {
  if (!pointers.has(e.pointerId)) return;
  const prev = pointers.get(e.pointerId);
  pointers.set(e.pointerId, [e.clientX, e.clientY]);
  if (pointers.size === 2 && pinch0) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    view.camKm = pinch0.km * (pinch0.d / Math.max(d, 1));
  } else if (pointers.size === 1) {
    const k = 3 / Math.max(canvas.clientHeight, 1);
    view.yaw -= (e.clientX - prev[0]) * k;
    view.pitch = Math.max(-1.45, Math.min(1.45, view.pitch + (e.clientY - prev[1]) * k));
  }
  clampCamera();
  redraw();
  writeHash();
});
const up = (e) => { pointers.delete(e.pointerId); if (pointers.size < 2) pinch0 = null; };
canvas.addEventListener('pointerup', up);
canvas.addEventListener('pointercancel', up);
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  view.camKm *= Math.exp(e.deltaY * 0.0012);
  clampCamera();
  redraw();
  writeHash();
}, { passive: false });

// controls
const massIn = $('mass');
massIn.value = sliderFromMass(view.massSun);
massIn.addEventListener('input', () => {
  view.massSun = massFromSlider(+massIn.value);
  clampCamera();
  redraw();
  writeHash();
});
$('disk').checked = view.disk;
$('grid').checked = view.grid;
$('quality').value = view.quality;
$('disk').addEventListener('change', (e) => { view.disk = e.target.checked; redraw(); writeHash(); });
$('grid').addEventListener('change', (e) => { view.grid = e.target.checked; redraw(); writeHash(); });
$('quality').addEventListener('change', (e) => { view.quality = e.target.value; redraw(); writeHash(); });
new ResizeObserver(redraw).observe(canvas);

function hudText() {
  const r = rCam();
  const rate = staticClockRate(r, 1);
  return `M = ${fmt(view.massSun)} M☉   rs = ${fmt(rsKm())} km\n` +
    `camera hovering at r = ${fmt(r)} rs (${fmt(view.camKm)} km)\n` +
    `its clock runs at ${fmt(rate, 4)}× · shadow ${fmt(2 * shadowAngle(r) * DEG)}° across`;
}

// ---------------------------------------------------------------- panels
const orbit = createOrbit($('orbitCanvas'));
const clocks = createClocks($('clockCanvas'));
const sheet = createSheet($('sheetCanvas'));
const waves = createWaves($('wavesCanvas'));

orbit.preset('rosette');
orbit.S.onLaunch = () => { clocks.reset(); $('preset').value = ''; };
$('preset').addEventListener('change', (e) => { if (e.target.value) { orbit.preset(e.target.value); clocks.reset(); } });
$('relaunch').addEventListener('click', () => { orbit.preset($('preset').value || 'rosette'); if (!$('preset').value) $('preset').value = 'rosette'; clocks.reset(); });

const clockRIn = $('clockR');
const clockRFromSlider = (v) => 1 + Math.pow(10, -2 + (4 * v) / 1000);
clockRIn.value = 500;
$('clockFollow').addEventListener('change', (e) => { clockRIn.disabled = e.target.checked; });

const qIn = $('q');
qIn.addEventListener('input', () => {
  const q = +qIn.value / 100;
  $('qOut').textContent = `1 : ${fmt(q, 2)}`;
  waves.restart(q);
});
$('wavesRestart').addEventListener('click', () => waves.restart(+qIn.value / 100));

function setTab(name) {
  tab = name;
  document.querySelectorAll('.tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === name)));
  document.querySelectorAll('.panel').forEach((p) => { p.hidden = p.dataset.panel !== name; });
  writeHash();
}
document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));
setTab(tab);

// ---------------------------------------------------------------- loop
const orbitSpeed = () => Math.pow(10, 1 + (3 * +$('orbitSpeed').value) / 100); // rs/c per second
const wavesSpeed = () => Math.pow(10, 1.5 + (2.5 * +$('wavesSpeed').value) / 100); // M per second
let last = performance.now();
let textTimer = 0;

function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  const visible = document.visibilityState === 'visible';

  // the particle always runs (the clocks and the sheet use it too)
  const p = orbit.S.particle;
  const proper = $('properTime').checked;
  const before = p ? { t: p.t, tau: p.tau } : null;
  orbit.update(orbitSpeed() * dt, proper);
  const dtFar = p && !p.fell ? p.t - before.t : orbitSpeed() * dt;
  const dTau = p ? p.tau - before.tau : null;
  const follow = $('clockFollow').checked;
  const rHover = follow && p ? Math.max(p.r, 1.0001) : clockRFromSlider(+clockRIn.value);
  clocks.update(dtFar, rHover, dTau, p && !p.fell ? p.clockRate() : p ? 0 : null);
  clocks.S.rev = orbitSpeed();
  if (tab === 'waves') waves.update(wavesSpeed() * dt);

  if (visible) {
    if (lens && dirty) {
      lens.draw({ ...view, rCam: rCam() });
      dirty = false;
      $('hud').textContent = hudText();
      $('massOut').textContent = `${fmt(view.massSun)} M☉`;
    }
    if (tab === 'orbit') orbit.draw();
    if (tab === 'clock') clocks.draw();
    if (tab === 'sheet') sheet.draw({ particle: orbit.S.particle, trail: orbit.S.trail, rCam: rCam() });
    if (tab === 'waves') waves.draw(view.massSun);
    textTimer -= dt;
    if (textTimer <= 0) {
      textTimer = 0.2;
      updateText(rHover);
    }
  }
  requestAnimationFrame(frame);
}

function updateText(rHover) {
  const msPerRs = 2 * view.massSun * M_SUN_S * 1000; // ms per rs/c
  if (tab === 'orbit') $('orbitOut').textContent = orbit.readout(view.massSun, msPerRs);
  if (tab === 'clock') {
    $('clockOut').textContent = clocks.readout();
    $('clockROut').textContent = `${fmt(rHover)} rs`;
  }
  if (tab === 'sheet') $('sheetOut').textContent = sheet.readout(orbit.S.particle);
  if (tab === 'waves') $('wavesOut').textContent = waves.readout(view.massSun);
  if ($('numbers').open) {
    const r = rCam();
    const q = QUALITY[view.quality];
    $('live').textContent = [
      `Black hole   M = ${fmt(view.massSun)} M☉   rs = ${fmt(rsKm())} km   photon sphere ${fmt(1.5 * rsKm())} km   ISCO ${fmt(3 * rsKm())} km`,
      `Camera       r = ${fmt(r)} rs   clock rate √(1 − rs/r) = ${fmt(staticClockRate(r, 1), 5)}   shadow radius ${fmt(shadowAngle(r) * DEG)}° (far away: ${fmt((2.598 / r) * DEG)}°)`,
      `Ray tracer   step = ${q.eta} · r, up to ${q.maxSteps} steps, traced sphere 60 rs, ${canvas.width}×${canvas.height} px`,
      `Time unit    rs/c = ${fmt(msPerRs * 1000)} µs for this mass`,
      '',
      orbit.readout(view.massSun, msPerRs),
      '',
      waves.readout(view.massSun),
    ].join('\n');
  }
}

requestAnimationFrame(frame);

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
