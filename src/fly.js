// Free-flying camera over the many-body sandbox (Stage B, fly.html). The camera flies through the
// scene at a chosen fraction of c (WASD + Q/E, drag to look, wheel for speed); the bodies move under
// the 1PN + 2.5PN engine (core/nbody.ts) in f64; the view is traced per pixel in src/fly-shader.js.
// What it shows: aberration and Doppler from the camera's own velocity (exact special relativity);
// lensing of all bodies summed (Approximate); each body's clock from the weak-field potential
// (Approximate). The physics runs on the page; the GPU only draws.
import * as C from './core/index.js?v=202612232349';
import { vertexSource, fragmentSource, MAX_BODIES } from './fly-shader.js?v=202612232349';

const $ = (id) => document.getElementById(id);
const G = C.CODATA.G, c = C.CODATA.c;
const V = {
  add: (a, b) => a.map((q, k) => q + b[k]),
  sub: (a, b) => a.map((q, k) => q - b[k]),
  mul: (a, s) => a.map((q) => q * s),
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  unit: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return a.map((q) => q / l); },
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
};
const KINDS = {
  rock: { m: 1e12, R: 500, kind: 'star', name: 'Rock', col: [0.6, 0.55, 0.5] },
  moon: { m: C.MOON.m, R: C.MOON.R, kind: 'star', name: 'Moon', col: [0.75, 0.75, 0.78] },
  planet: { m: C.M_EARTH, R: C.R_EARTH, kind: 'star', name: 'Planet', col: [0.3, 0.55, 0.9] },
  star: { m: C.M_SUN, R: 6.957e8, kind: 'star', name: 'Star', col: [1.0, 0.85, 0.5] },
  bh: { m: 10 * C.M_SUN, R: 0, kind: 'bh', name: 'Black hole', col: [0, 0, 0] },
  test: { m: 0, R: 0, kind: 'test', name: 'Test particle', col: [0.9, 0.9, 1] },
};
const SCENES = {
  'binary-bh': { title: 'Two black holes', build: () => C.binaryBH(G, c), cam: [0, -4.5e7, 1.6e7], look: [0, 0, 0] },
  'sun-earth': { title: 'Sun and Earth', build: () => C.sunEarth(G, c), cam: [0, -6e11, 2e11], look: [0, 0, 0] },
  'earth-moon': { title: 'Earth and Moon', build: () => C.earthMoon(G, c), cam: [0, -1.2e9, 4e8], look: [0, 0, 0] },
};

const canvas = $('view');
const gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true });
const sim = new C.PNSim({ G, c, pn1: true, rr: true, rtol: 1e-8 });
const cam = { x: [0, 0, 0], yaw: 0, pitch: 0, v: [0, 0, 0], frac: 0.02 };
const keys = new Set();
let timeScale = 2e6; // seconds of simulated time per second of wall time
let paused = false;
let sceneId = 'binary-bh';
let last = performance.now();

// ---------------------------------------------------------------- WebGL
function compile(type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  return s;
}
let program = null;
let uni = {};
if (gl) {
  program = gl.createProgram();
  gl.attachShader(program, compile(gl.VERTEX_SHADER, vertexSource));
  gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragmentSource));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(program, 'aPos');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  for (const n of ['uRes', 'uFwd', 'uRight', 'uUp', 'uFocal', 'uBeta', 'uNB', 'uBPos', 'uBM', 'uBR', 'uBCol']) uni[n] = gl.getUniformLocation(program, n);
}

// ---------------------------------------------------------------- scene
function loadScene(id) {
  sceneId = id;
  const s = SCENES[id];
  sim.setBodies(s.build());
  sim.trackers = [];
  sim.track(1, 2);
  sim.t = 0;
  cam.x = s.cam.slice();
  const f = V.unit(V.sub(s.look, s.cam));
  cam.yaw = Math.atan2(f[0], f[1]);
  cam.pitch = Math.asin(Math.max(-1, Math.min(1, f[2])));
  cam.v = [0, 0, 0];
  for (const b of document.querySelectorAll('#scenes button')) b.setAttribute('aria-current', String(b.dataset.id === id));
}

function bodiesNow() {
  return sim.bodies();
}

/** The distance from the camera to the nearest body (the scale L of the view) and the nearest body. */
function nearest(list) {
  let best = Infinity, b = null;
  for (const q of list) {
    const d = V.len(V.sub(q.x, cam.x));
    if (d < best) { best = d; b = q; }
  }
  return { d: best, body: b };
}

function forward() {
  return [Math.sin(cam.yaw) * Math.cos(cam.pitch), Math.cos(cam.yaw) * Math.cos(cam.pitch), Math.sin(cam.pitch)];
}
function right() {
  return [Math.cos(cam.yaw), -Math.sin(cam.yaw), 0];
}

// ---------------------------------------------------------------- the camera
function moveCamera(dt) {
  const f = forward(), r = right(), up = V.cross(r, f);
  let w = [0, 0, 0];
  if (keys.has('KeyW')) w = V.add(w, f);
  if (keys.has('KeyS')) w = V.sub(w, f);
  if (keys.has('KeyD')) w = V.add(w, r);
  if (keys.has('KeyA')) w = V.sub(w, r);
  if (keys.has('KeyE')) w = V.add(w, up);
  if (keys.has('KeyQ')) w = V.sub(w, up);
  const wish = V.len(w) > 0 ? V.mul(V.unit(w), cam.frac * c) : [0, 0, 0];
  const s = C.flyStep({ x: cam.x, v: cam.v }, wish, dt, 4 * c, c);
  cam.x = s.x;
  cam.v = s.v;
}

// ---------------------------------------------------------------- readouts
function clocks(list, nb) {
  const cl = C.clockRate(list.map((b) => ({ m: b.m, x: b.x })), cam.x, cam.v, G, c);
  const rows = [['Your clock', cl]];
  for (const b of nb.slice(0, 4)) {
    const others = list.filter((o) => o.id !== b.id).map((o) => ({ m: o.m, x: o.x }));
    rows.push([b.name || `Body ${b.id}`, C.clockRate(others, b.x, b.v, G, c)]);
  }
  return rows;
}

function fmtSecs(s) {
  if (!isFinite(s)) return '–';
  const a = Math.abs(s);
  if (a >= C.YEAR) return `${(s / C.YEAR).toFixed(2)} yr`;
  if (a >= C.DAY) return `${(s / C.DAY).toFixed(2)} d`;
  if (a >= 60) return `${(s / 60).toFixed(1)} min`;
  return `${s.toFixed(2)} s`;
}

function updateHud(list, n) {
  const near = nearest(list);
  $('hudSpeed').textContent = `${(cam.frac).toFixed(3)} c`;
  $('hudTime').textContent = fmtSecs(sim.t);
  $('hudScale').textContent = `${timeScale >= 1e6 ? (timeScale / 1e6).toFixed(1) + ' M' : timeScale.toFixed(0)} s per s`;
  $('hudNear').textContent = near.body ? `${near.body.name || 'body ' + near.body.id}, ${near.d < 1e4 ? near.d.toFixed(0) + ' m' : (near.d / 1000).toExponential(2) + ' km'}` : '–';
  $('hudBodies').textContent = `${n} bodies`;
  const pn = sim.pnParameter();
  $('hudPN').textContent = `GM/rc² ${pn.potential.toExponential(1)}, v²/c² ${pn.speed.toExponential(1)}`;
  const ccl = clocks(list, list.filter((b) => b.m !== 0).sort((a, b) => b.m - a.m));
  $('hudClocks').innerHTML = ccl.map(([name, r]) => `<div class="row"><span>${name}</span><b>${r.toFixed(9)}</b></div>`).join('');
  $('hudSpeedRead').textContent = `camera speed ${(V.len(cam.v) / c).toFixed(3)} c`;
}

// ---------------------------------------------------------------- drawing
function draw(list) {
  if (!gl) return;
  const scale = Number($('res').value) || 1;
  const w = Math.max(160, Math.round(canvas.clientWidth * scale));
  const h = Math.max(120, Math.round(canvas.clientHeight * scale));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  gl.viewport(0, 0, w, h);
  const near = nearest(list);
  const L = Math.max(near.d, 1);
  const f = forward(), r = right(), up = V.cross(r, f);
  const nb = list.slice().sort((a, b) => b.m - a.m).slice(0, MAX_BODIES);
  const pos = new Float32Array(3 * MAX_BODIES), mass = new Float32Array(MAX_BODIES), rad = new Float32Array(MAX_BODIES), col = new Float32Array(3 * MAX_BODIES);
  nb.forEach((b, i) => {
    const rel = V.mul(V.sub(b.x, cam.x), 1 / L);
    pos.set(rel, 3 * i);
    mass.set([b.m === 0 ? 0 : (G * b.m) / (c * c * L)], i);
    rad.set([b.kind === 'bh' ? 0 : (b.R || 0) / L], i);
    col.set(b.kind === 'bh' ? [0, 0, 0] : b.m > 0.5 * C.M_SUN ? [1, 0.85, 0.5] : [0.45, 0.6, 0.9], 3 * i);
  });
  gl.uniform2f(uni.uRes, w, h);
  gl.uniform3fv(uni.uFwd, f);
  gl.uniform3fv(uni.uRight, r);
  gl.uniform3fv(uni.uUp, up);
  gl.uniform1f(uni.uFocal, 1.6);
  gl.uniform3f(uni.uBeta, cam.v[0] / c, cam.v[1] / c, cam.v[2] / c);
  gl.uniform1i(uni.uNB, nb.length);
  gl.uniform3fv(uni.uBPos, pos);
  gl.uniform1fv(uni.uBM, mass);
  gl.uniform1fv(uni.uBR, rad);
  gl.uniform3fv(uni.uBCol, col);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  return nb;
}

// ---------------------------------------------------------------- the loop
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  moveCamera(dt);
  if (!paused) {
    sim.advanceTo(sim.t + dt * timeScale, 2e5, 30);
  }
  const list = bodiesNow();
  draw(list);
  updateHud(list, list.length);
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- controls
function spawn(key) {
  const k = KINDS[key];
  if (sim.n >= C.MAX_BODIES_V1) {
    $('palNote').textContent = `The sandbox holds ${C.MAX_BODIES_V1} bodies in v1 (a worker version is planned).`;
    return;
  }
  $('palNote').textContent = '';
  const list = bodiesNow();
  const near = nearest(list);
  const heavy = list.filter((b) => b.m > 0).sort((a, b) => b.m - a.m)[0];
  const f = forward();
  const L = Math.max(near.d, 1);
  const x = V.add(cam.x, V.mul(f, 0.5 * L));
  // circular speed about the heaviest body at that distance, perpendicular to the radius in the orbit plane
  let v = [0, 0, 0];
  if (heavy) {
    const rel = V.sub(x, heavy.x);
    const d = V.len(rel);
    const vc = Math.sqrt((G * heavy.m) / d);
    v = V.mul(V.unit(V.cross([0, 0, 1], rel)), vc);
    v = V.add(v, heavy.v);
  }
  sim.add({ m: k.m, kind: k.kind, R: k.R, name: k.name, x, v });
}

function setupPanel() {
  const scenes = $('scenes');
  for (const [id, s] of Object.entries(SCENES)) {
    const b = document.createElement('button');
    b.textContent = s.title;
    b.dataset.id = id;
    b.onclick = () => loadScene(id);
    scenes.append(b);
  }
  const pal = $('palette');
  for (const key of Object.keys(KINDS)) {
    const b = document.createElement('button');
    b.textContent = KINDS[key].name;
    b.onclick = () => spawn(key);
    pal.append(b);
  }
  $('pauseBtn').onclick = () => { paused = !paused; $('pauseBtn').textContent = paused ? 'Play' : 'Pause'; };
  $('resetBtn').onclick = () => loadScene(sceneId);
  $('scale').oninput = (e) => { timeScale = 10 ** Number(e.target.value); };
  $('scale').value = Math.log10(timeScale);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    cam.frac = Math.min(0.95, Math.max(1e-4, cam.frac * (e.deltaY < 0 ? 1.25 : 0.8)));
  }, { passive: false });
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    cam.yaw -= (e.clientX - drag.x) * 0.005;
    cam.pitch = Math.max(-1.5, Math.min(1.5, cam.pitch + (e.clientY - drag.y) * 0.005));
    drag = { x: e.clientX, y: e.clientY };
  });
  canvas.addEventListener('pointerup', () => { drag = null; });
  window.addEventListener('keydown', (e) => { if (e.target.tagName !== 'INPUT') { keys.add(e.code); if (e.code.startsWith('Key') || e.code === 'Space') e.preventDefault(); } if (e.code === 'Space') { paused = !paused; $('pauseBtn').textContent = paused ? 'Play' : 'Pause'; } });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => keys.clear());
}

setupPanel();
loadScene(new URLSearchParams(location.search).get('scene') || 'binary-bh');
requestAnimationFrame(frame);
