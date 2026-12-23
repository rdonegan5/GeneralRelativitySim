// Play view: the UI shell (four edges that hide when idle, home with scenarios and sandbox, a
// three-clock time bar, constants preview-then-apply, Real/What-if) around an exact
// Kerr–Newman–de Sitter ray tracer (play-shader.js, the float32 twin of core/kerr.ts).
import * as C from './core/index.js?v=202612230448';
import { VERT, FRAG } from './play-shader.js?v=202612230448';
import { FRAG2 } from './play-binary-shader.js?v=202612230448';
import { firstRun, startTour } from './tour.js?v=202612230448';

const K = C.kerr;
const $ = (id) => document.getElementById(id);
const fmt = C.fmt;
const M_SUN = C.M_SUN;

// ---------------------------------------------------------------- state
const QUALITY = {
  low: { eta: 0.08, maxSteps: 400, scale: 0.5 },
  med: { eta: 0.05, maxSteps: 700, scale: 0.75 },
  high: { eta: 0.03, maxSteps: 1400, scale: 1 },
};
const state = {
  massSun: 10,
  chi: 0.6,
  q: 0,
  lamMode: 'none', // 'none' | 'observed' | 'custom' (What-if: ΛM² from the slider)
  lamM2: 1e-3,
  rM: 30, // camera radius (Boyer–Lindquist r, in M)
  th: 1.45,
  ph: 0,
  disk: true,
  grid: false,
  quality: 'med',
  mode: 'real',
  constants: { ...C.CODATA },
  pending: null, // constants being previewed
  constBase: 30, // camera r (in M) when the constants dialog opened
  autohide: true,
  playing: true,
  speedLog: -3, // seconds of the driving clock per real second
  driver: 'global',
  t: 0, // far-away clock (s)
  tauCam: 0,
  tauObj: 0,
  scenario: null,
  step: 0,
  // a second black hole (approximate: two Schwarzschild holes, bends added)
  two: false,
  q2: 1, // M₂/M₁
  d2: 30, // separation (total M)
  phase: 0, // orbital phase (rad)
  inspiral: false,
  merged: false, // the inspiral reached D_MERGE and stopped
  // camera: 'hover' (a ZAMO) or 'fall' (free fall from rest far away, E = 1, L = 0: a raindrop)
  camMode: 'hover',
  fallFrom: 30, // where the last fall started (M)
  fallEnded: false, // reached the stopping radius just outside the horizon
  beam: true, // starlight blueshift and beaming
  lookYaw: 0, // free look, away from the hole (rad)
  lookPitch: 0,
  lookMode: false, // one-finger drag looks around instead of moving the camera
};
const D_MERGE = 6; // PN and this light model are meaningless much closer: stop there

const consts = () => state.pending || state.constants;
/** M in metres under the given constants */
const Mm = (k = consts()) => C.massToLength(state.massSun * M_SUN, k);
const lambdaSI = (k = consts()) => (state.lamMode === 'observed' ? C.LAMBDA_OBSERVED : state.lamMode === 'custom' ? state.lamM2 / Mm(k) ** 2 : 0);
/** the hole in units of M */
const hole = (k = consts()) => ({ M: 1, a: state.chi, Q: state.q, Lambda: lambdaSI(k) * Mm(k) ** 2 });

// ---------------------------------------------------------------- derived physics (cached per hole)
let derivedKey = '';
let derived = null;
function physics() {
  const h = hole();
  const key = `${h.a}|${h.Q}|${h.Lambda}`;
  if (key !== derivedKey) {
    const H = K.horizons(h);
    const iscoR = K.isco(h);
    const photon = K.photonOrbit(h);
    derived = { h, H, isco: iscoR, photon, gas: iscoR ? K.circular(h, iscoR) : null };
    derivedKey = key;
  }
  derived.h = h;
  return derived;
}

/** Keep the camera where a ZAMO can be: outside the horizon, inside the cosmological horizon. */
function clampCamera() {
  if (state.two) {
    const reach = state.d2 / (1 + state.q2); // the lighter hole's distance from the centre of mass
    state.rM = Math.min(2000, Math.max(reach + 4, state.rM));
    state.th = Math.min(Math.PI - 0.02, Math.max(0.02, state.th));
    return;
  }
  const { H } = physics();
  const lo = H.outer !== null ? Math.max(H.outer * 1.02, H.outer + 0.02) : 0.3;
  const hi = H.cosmo !== null ? H.cosmo * 0.97 : 2e5;
  state.rM = Math.min(hi, Math.max(lo, state.rM));
  state.th = Math.min(Math.PI - 0.02, Math.max(0.02, state.th));
  let tries = 0;
  while (!K.zamo(physics().h, state.rM, state.th) && tries++ < 60) state.rM *= 1.05;
}

// ---------------------------------------------------------------- renderer
// Robust on weak GPUs: a frame is drawn in horizontal strips spread over several animation frames
// (each strip short, so no browser/OS GPU watchdog kills the context), a lost context is restored
// at a lower quality, and slow frames lower the quality by themselves. A status line says what
// the GPU is and how long a frame takes, so "it's black" can be diagnosed.
const canvas = $('view');
let gl = null;
let glReady = false;
let renderer = '';
const progs = {};
let U = {};
const px = new Uint8Array(4);
function showProblem(text) {
  const el = $('nogl');
  el.textContent = text;
  el.hidden = !text;
}
function compile(type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) || 'shader did not compile');
  return s;
}
function initGL() {
  glReady = false;
  try {
    gl = gl || canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    if (!gl) { showProblem('This view needs WebGL2, which this browser does not offer (or has turned off). The readings still work.'); return; }
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    renderer = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    const link = (fragSrc, names) => {
      const prog = gl.createProgram();
      gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
      gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fragSrc));
      gl.bindAttribLocation(prog, 0, 'aPos');
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || 'shader program did not link');
      const u = {};
      for (const n of names) u[n] = gl.getUniformLocation(prog, n);
      return { prog, u };
    };
    progs.kerr = link(FRAG, ['uRes', 'uTanFov', 'uPix', 'uSky', 'uHole', 'uHor', 'uCam', 'uCamG', 'uCamG2', 'uDebug', 'uEta', 'uMaxSteps', 'uDisk', 'uDiskR', 'uTime', 'uLook', 'uBoost']);
    progs.two = link(FRAG2, ['uRes', 'uTanFov', 'uPix', 'uSky', 'uCam', 'uBasis', 'uH1', 'uH2', 'uEta', 'uMaxSteps', 'uEsc', 'uDebug']);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    glReady = true;
    showProblem('');
  } catch (e) {
    console.error(e);
    showProblem(`The graphics card could not build the ray tracer (${renderer || 'unknown GPU'}): ${String(e.message || e).slice(0, 300)}`);
  }
}
let lostCount = 0;
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault(); // ask for it back
  glReady = false;
  job = null;
  lostCount++;
  stepDownQuality('the graphics card dropped the view (a frame took too long)');
  showProblem('The graphics card dropped the view; restoring it at a lower quality…');
});
canvas.addEventListener('webglcontextrestored', () => { initGL(); dirty = true; });
initGL();

const FOV_DEG = 60;
const tanFov = Math.tan((FOV_DEG * Math.PI) / 360);
let lastFrameMs = 0; // wall time of the last complete frame
let gpuNote = '';
let stripRows = 32; // adapted so one strip takes ~8 ms of GPU time
let job = null; // the frame being drawn: { y, w, h, started }

function stepDownQuality(why) {
  const order = ['high', 'med', 'low'];
  const i = order.indexOf(state.quality);
  if (i < order.length - 1) {
    state.quality = order[i + 1];
    gpuNote = `Quality lowered to ${state.quality}: ${why}.`;
  } else if (QUALITY.low.scale > 0.3) {
    QUALITY.low.scale *= 0.7;
    QUALITY.low.maxSteps = Math.max(200, Math.round(QUALITY.low.maxSteps * 0.7));
    gpuNote = `Resolution lowered further: ${why}.`;
  }
  dirty = true;
}

/** Set the uniforms for a new frame and start drawing it from the bottom strip. */
function startFrame() {
  if (!glReady || gl.isContextLost()) return;
  const q = QUALITY[state.quality];
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(1, Math.round(canvas.clientWidth * dpr * q.scale));
  const hpx = Math.max(1, Math.round(canvas.clientHeight * dpr * q.scale));
  if (canvas.width !== w || canvas.height !== hpx) { canvas.width = w; canvas.height = hpx; }
  gl.viewport(0, 0, w, hpx);
  if (state.two) return startFrameTwo(w, hpx, q);
  gl.useProgram(progs.kerr.prog);
  U = progs.kerr.u;
  const P = physics();
  const { h, H } = P;
  const z = K.zamo(h, state.rM, state.th);
  if (!z) return;
  const Xi = 1 + (h.Lambda * h.a * h.a) / 3;
  const rEsc = Math.min(Math.max(1.5 * state.rM, 60), H.cosmo !== null ? 0.9 * H.cosmo : Infinity);
  const rCap = H.outer !== null ? H.outer * (1 + 1e-3) + 1e-4 : 0;
  gl.uniform2f(U.uRes, w, hpx);
  gl.uniform1f(U.uTanFov, tanFov);
  gl.uniform1f(U.uPix, (2 * tanFov) / Math.min(w, hpx));
  gl.uniform1i(U.uSky, state.grid ? 1 : 0);
  gl.uniform4f(U.uHole, h.a, h.Q, h.Lambda, Xi);
  gl.uniform4f(U.uHor, H.outer ?? 0, H.cosmo ?? 0, rEsc, rCap);
  gl.uniform3f(U.uCam, state.rM, state.th, state.ph);
  gl.uniform4f(U.uCamG, z.g[0][0], z.g[0][3], z.g[3][3], z.alpha);
  gl.uniform2f(U.uCamG2, z.g[1][1], z.g[2][2]);
  gl.uniform1f(U.uEta, q.eta);
  gl.uniform1i(U.uMaxSteps, q.maxSteps);
  const diskOn = state.disk && P.isco !== null;
  gl.uniform1i(U.uDisk, diskOn ? 1 : 0);
  if (diskOn) gl.uniform2f(U.uDiskR, P.isco, Math.min(P.isco + 14, H.cosmo !== null ? 0.8 * H.cosmo : Infinity));
  const tM = (state.t * consts().c) / Mm();
  gl.uniform1f(U.uTime, tM % 1e5);
  gl.uniform2f(U.uLook, state.lookYaw, state.lookPitch);
  gl.uniform1i(U.uDebug, state.debug ? 1 : 0);
  // starlight shift: only meaningful against "far away" (not with Λ, where nothing is at rest there)
  const beamOn = state.beam && h.Lambda === 0 ? 1 : 0;
  const drop = falling() ? K.rainDrop(h, state.rM, state.th) : null;
  if (drop) gl.uniform4f(U.uBoost, drop.v, drop.gamma, drop.oneMinusV, beamOn);
  else gl.uniform4f(U.uBoost, 0, 1, 1, beamOn);
  job = { y: 0, w, h: hpx, started: performance.now() };
}

// ---------------------------------------------------------------- the falling camera
/** Why the camera can't fall here (null: it can). */
function fallBlocked() {
  if (state.two) return 'Falling in is for one hole (turn the second mass off).';
  const { h, H } = physics();
  if (h.Lambda !== 0) return 'Falling in needs Λ = 0: with a cosmological constant nothing is at rest far away to fall from.';
  if (H.outer === null) return 'Falling in needs a horizon to fall towards (this is a naked singularity).';
  return null;
}
const falling = () => state.camMode === 'fall' && !fallBlocked();
/** where the fall stops: just outside the horizon, where the tracer's coordinates still hold */
const fallStop = () => { const o = physics().H.outer; return Math.max(o * 1.02, o + 0.02); };

/** Fall on by dTauM of the camera's own time (in M): RK4 on (r, φ); θ stays fixed. */
function fallStep(dTauM) {
  const h = physics().h;
  const stop = fallStop();
  if (state.fallEnded && state.rM > stop * 1.001) state.fallEnded = false; // moved back out: fall on
  if (state.fallEnded) return;
  let left = dTauM;
  const f = (r) => { const d = K.rainDrop(h, r, state.th); return d ? [d.u[1], d.u[3]] : [0, 0]; };
  for (let i = 0; i < 5000 && left > 0 && !state.fallEnded; i++) {
    const r = state.rM;
    const [dr] = f(r);
    const hs = Math.min(left, (0.02 * Math.max(r - physics().H.outer, 1e-3)) / Math.max(Math.abs(dr), 1e-9) + 1e-6);
    const k1 = f(r), k2 = f(r + 0.5 * hs * k1[0]), k3 = f(r + 0.5 * hs * k2[0]), k4 = f(r + hs * k3[0]);
    let rn = r + (hs / 6) * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]);
    state.ph += (hs / 6) * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]);
    left -= hs;
    if (rn <= stop) { rn = stop; state.fallEnded = true; }
    state.rM = rn;
  }
  // not dirty: restarting every frame would leave a slow GPU with only the bottom strips drawn
  fallMoved = true;
}

/** Proper time (M) to fall from r0 to r1 for a raindrop (Schwarzschild closed form when a = Q = 0). */
function fallTime(r0, r1) {
  const h = physics().h;
  if (h.a === 0 && h.Q === 0) return ((2 / 3) * (r0 ** 1.5 - r1 ** 1.5)) / Math.SQRT2;
  let tau = 0;
  const n = 400;
  for (let i = 0; i < n; i++) {
    const r = r0 + ((r1 - r0) * (i + 0.5)) / n;
    const d = K.rainDrop(h, r, state.th);
    if (d) tau += (r0 - r1) / n / Math.abs(d.u[1]);
  }
  return tau;
}

function startFall() {
  beginFall();
  syncAll();
}
function beginFall() {
  if (fallBlocked()) { state.camMode = 'hover'; return; }
  state.camMode = 'fall';
  state.fallFrom = state.rM;
  state.fallEnded = false;
  // run on the camera's own clock, so the dive takes about ten seconds whatever the distance
  const tauS = (fallTime(state.rM, fallStop()) * Mm()) / consts().c;
  state.driver = 'camera';
  state.speedLog = Math.min(3, Math.max(-6, Math.log10(Math.max(tauS, 1e-12) / 10)));
  state.playing = true;
}

function syncCamera() {
  const why = fallBlocked();
  const fall = state.camMode === 'fall' && !why;
  for (const b of document.querySelectorAll('#camMode button')) {
    b.setAttribute('aria-checked', String(b.dataset.c === (fall ? 'fall' : 'hover')));
    if (b.dataset.c === 'fall') b.disabled = !!why;
  }
  $('fallAgain').hidden = !(fall && state.fallEnded);
  $('fallAgain').textContent = `Fall again from ${fmt(state.fallFrom)} M`;
  let hint;
  if (why) hint = why;
  else if (!fall) hint = 'Hovering: the camera holds still at this distance (a zero-angular-momentum observer), so it feels a strong pull and its rockets push it outward.';
  else if (state.fallEnded) hint = `Stopped just outside the horizon, at ${fmt(state.rM)} M, after ${secs((fallTime(state.fallFrom, state.rM) * Mm()) / consts().c)} on the camera's own clock. Seen from far away the fall never finishes: its far-away clock time grows without limit. Past here the coordinates this view traces light in break down, so the view stops (the camera itself would cross the horizon without noticing anything).`;
  else hint = 'Falling freely from rest far away, with no angular momentum (exact geodesic, θ fixed). Near the hole its speed relative to a hovering observer approaches light speed: the shadow ahead looks smaller than a hovering observer would see it, the sky crowds forward and turns bluer there, and the sky behind you reddens. The speed slider runs on the camera\'s own clock.';
  $('camHint').textContent = hint;
  $('beam').checked = state.beam;
}

/** The binary: camera on a sphere round the centre of mass, z the orbit axis. */
function cameraBasis() {
  const st = Math.sin(state.th), ct = Math.cos(state.th), sp = Math.sin(state.ph), cp = Math.cos(state.ph);
  const rh = [st * cp, st * sp, ct], th = [ct * cp, ct * sp, -st], ph = [-sp, cp, 0];
  return { pos: rh.map((x) => x * state.rM), rh, th, ph };
}
const binary = () => C.binaryHoles({ q: state.q2, d: state.d2, phase: state.phase });

function startFrameTwo(w, hpx, q) {
  gl.useProgram(progs.two.prog);
  U = progs.two.u;
  const B = cameraBasis();
  const [h1, h2] = binary();
  gl.uniform2f(U.uRes, w, hpx);
  gl.uniform1f(U.uTanFov, tanFov);
  gl.uniform1f(U.uPix, (2 * tanFov) / Math.min(w, hpx));
  gl.uniform1i(U.uSky, state.grid ? 1 : 0);
  gl.uniform3f(U.uCam, ...B.pos);
  gl.uniformMatrix3fv(U.uBasis, false, [...B.rh, ...B.th, ...B.ph]);
  gl.uniform4f(U.uH1, ...h1.x, h1.M);
  gl.uniform4f(U.uH2, ...h2.x, h2.M);
  gl.uniform1f(U.uEta, q.eta * 0.6);
  gl.uniform1i(U.uMaxSteps, Math.round(q.maxSteps * 1.2));
  gl.uniform1f(U.uEsc, Math.max(1.02 * state.rM, 60, 3 * state.d2));
  gl.uniform1i(U.uDebug, state.debug ? 1 : 0);
  job = { y: 0, w, h: hpx, started: performance.now() };
}

/** Draw strips of the current frame for up to budgetMs (each strip waits for the GPU). */
function workFrame(budgetMs) {
  if (!job || !glReady || gl.isContextLost()) return;
  const t0 = performance.now();
  gl.enable(gl.SCISSOR_TEST);
  while (job && performance.now() - t0 < budgetMs) {
    const rows = Math.min(stripRows, job.h - job.y);
    gl.scissor(0, job.y, job.w, rows);
    const s = performance.now();
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.readPixels(0, job.y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); // wait for this strip
    const ms = performance.now() - s;
    stripRows = Math.max(4, Math.min(job.h, Math.round(rows * Math.min(2, Math.max(0.5, 8 / Math.max(ms, 0.25))))));
    job.y += rows;
    if (job.y >= job.h) {
      lastFrameMs = performance.now() - job.started;
      job = null;
      // a full frame slower than ~1.5 s at med/high: step down once (the user can step back up)
      if (lastFrameMs > 1500 && state.quality !== 'low' && !qualityChosen) stepDownQuality(`a frame took ${Math.round(lastFrameMs)} ms`);
      syncGpuInfo();
    }
  }
  gl.disable(gl.SCISSOR_TEST);
}
let qualityChosen = false;

function syncGpuInfo() {
  const el = $('gpuInfo');
  if (!el) return;
  el.textContent = `GPU: ${renderer || 'unknown'} · last frame ${Math.round(lastFrameMs)} ms at ${state.quality} quality${lostCount ? ` · view dropped ${lostCount}×` : ''}${gpuNote ? ` · ${gpuNote}` : ''}`;
}

/** For tests: draw a whole frame now. */
function draw() {
  startFrame();
  workFrame(1e9);
}

// ---------------------------------------------------------------- formatting
const km = (m) => {
  const a = Math.abs(m);
  if (a >= 0.1 * C.LIGHT_YEAR) return `${fmt(m / C.LIGHT_YEAR)} ly`;
  if (a >= 0.1 * C.AU) return `${fmt(m / C.AU)} AU`;
  if (a >= 1000) return `${fmt(m / 1000)} km`;
  if (a >= 1) return `${fmt(m)} m`;
  return `${fmt(m * 100)} cm`;
};
function secs(s) {
  const a = Math.abs(s);
  if (a === 0) return '0 s';
  if (a >= C.YEAR) return `${fmt(s / C.YEAR)} yr`;
  if (a >= C.DAY) return `${fmt(s / C.DAY)} d`;
  if (a >= 3600) return `${fmt(s / 3600)} h`;
  if (a >= 1) return `${fmt(s)} s`;
  if (a >= 1e-3) return `${fmt(s * 1e3)} ms`;
  if (a >= 1e-6) return `${fmt(s * 1e6)} µs`;
  return `${fmt(s * 1e9)} ns`;
}
const sun = (m) => `${fmt(m)} M☉`;
const powTen = (x) => {
  const e = Math.round(x);
  return Math.abs(x - e) < 1e-9 ? `10${String(e).replace('-', '⁻').replace(/\d/g, (d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[d])}` : fmt(10 ** x);
};

// ---------------------------------------------------------------- shelf: parameters
const PARAMS = [
  {
    id: 'massSun', label: 'Mass', min: 0, max: 10, step: 0.01,
    toSlider: () => Math.log10(state.massSun), fromSlider: (v) => 10 ** v,
    show: () => `${sun(state.massSun)} · M = ${km(Mm())}`,
    help: 'From one sun (a stellar black hole) to ten billion (the biggest quasars).',
  },
  {
    id: 'chi', label: 'Spin χ = a/M', min: -1.2, max: 1.2, step: 0.001,
    toSlider: () => state.chi, fromSlider: (v) => v,
    show: () => fmt(state.chi), help: 'Negative spins the hole against the disk. |χ| > 1 with no charge has no horizon.',
  },
  {
    id: 'q', label: 'Charge Q/M', min: 0, max: 1.5, step: 0.001,
    toSlider: () => state.q, fromSlider: (v) => v,
    show: () => fmt(state.q), help: 'Geometric (Gaussian) charge. a² + Q² > M² has no horizon.',
  },
  {
    id: 'lamM2', label: 'Cosmological constant ΛM²', min: 0, max: 1, step: 0.001,
    toSlider: () => (state.lamMode === 'custom' ? 1 + Math.log10(state.lamM2 / 0.12) / 8 : 0),
    fromSlider: (v) => (v <= 0.001 ? 0 : 0.12 * 10 ** (-8 * (1 - v))),
    show: () => (state.lamMode === 'custom' ? `${fmt(state.lamM2)} (Λ = ${fmt(lambdaSI())} m⁻²)` : state.lamMode === 'observed' ? `observed (${fmt(C.LAMBDA_OBSERVED)} m⁻²)` : 'none'),
    help: 'Real: none or the observed value. What-if: exaggerate it until the cosmological horizon closes in.',
  },
];

function buildParams() {
  const box = $('params');
  box.innerHTML = '';
  for (const p of PARAMS) {
    const el = document.createElement('label');
    el.className = 'param';
    el.innerHTML = `<span class="top">${p.label} <b data-v="${p.id}"></b></span>
      <input type="range" min="${p.min}" max="${p.max}" step="${p.step}" data-p="${p.id}" />
      <span class="help">${p.help}</span>`;
    box.appendChild(el);
    if (p.id === 'lamM2') {
      const row = document.createElement('div');
      row.className = 'row';
      row.innerHTML = '<label><input type="checkbox" id="lamObs" /> Observed Λ (1.1×10⁻⁵² m⁻²)</label>';
      box.appendChild(row);
    }
  }
  box.addEventListener('input', (e) => {
    const id = e.target.dataset.p;
    if (!id) return;
    const p = PARAMS.find((x) => x.id === id);
    const before = snapshot();
    const v = p.fromSlider(parseFloat(e.target.value));
    if (id === 'lamM2') {
      if (v === 0) state.lamMode = 'none';
      else { state.lamMode = 'custom'; state.lamM2 = v; }
    } else state[id] = v;
    changed(before);
  });
  $('lamObs').addEventListener('change', (e) => {
    const before = snapshot();
    state.lamMode = e.target.checked ? 'observed' : 'none';
    changed(before);
  });
}

function syncParams() {
  for (const p of PARAMS) {
    const input = document.querySelector(`[data-p="${p.id}"]`);
    if (document.activeElement !== input) input.value = p.toSlider();
    document.querySelector(`[data-v="${p.id}"]`).textContent = p.show();
  }
  const lamInput = document.querySelector('[data-p="lamM2"]');
  lamInput.disabled = state.mode === 'real';
  lamInput.closest('.param').classList.toggle('locked', state.mode === 'real');
  $('lamObs').checked = state.lamMode === 'observed';
  // the binary is two Schwarzschild holes: spin, charge, Λ and the disk wait until it is switched off
  for (const id of ['chi', 'q', 'lamM2']) {
    const inp = document.querySelector(`[data-p="${id}"]`);
    if (state.two) { inp.disabled = true; inp.closest('.param').classList.add('locked'); }
    else if (id !== 'lamM2') { inp.disabled = false; inp.closest('.param').classList.remove('locked'); }
  }
  $('lamObs').disabled = state.two;
  $('disk').disabled = state.two;
  $('twoOn').checked = state.two;
  $('twoParams').hidden = !state.two;
  $('twoNote').hidden = !state.two;
  if (document.activeElement !== $('q2In')) $('q2In').value = state.q2;
  if (document.activeElement !== $('d2In')) $('d2In').value = Math.log10(state.d2);
  $('q2Lbl').textContent = `${fmt(state.q2, 3)} (${fmt(state.massSun / (1 + state.q2))} + ${fmt((state.massSun * state.q2) / (1 + state.q2))} M☉)`;
  $('d2Lbl').textContent = `${fmt(state.d2)} M · ${km(state.d2 * Mm())}${state.merged ? ' · stopped: merger' : ''}`;
  $('inspiral').checked = state.inspiral;
  $('disk').checked = state.disk;
  $('grid').checked = state.grid;
  for (const b of document.querySelectorAll('#quality button')) b.setAttribute('aria-checked', String(b.dataset.q === state.quality));
}

// ---------------------------------------------------------------- Real / What-if
const preset = C.presetById('kerr-newman-de-sitter');
const metric = C.compileMetric(preset.spec(C.defaults(preset)));
const geoParams = (k = consts()) => ({ M: Mm(k), chi: state.chi, q: state.q, Lambda: lambdaSI(k) });

let validityCache = { key: '', v: null };
function validityNow(k = consts()) {
  if (state.two) {
    // two Schwarzschild holes of positive mass: Real unless the constants were changed
    const reasons = C.isCodata(k) ? [] : ['c or G changed from the measured values'];
    return { mode: reasons.length ? 'whatif' : 'real', reasons, sampled: 0 };
  }
  const p = geoParams(k);
  const key = JSON.stringify([p, k]);
  if (validityCache.key === key) return validityCache.v;
  const { H } = physics();
  const reasons = preset.whatIf(p);
  const pts = [];
  const r0 = H.outer ?? 1;
  for (const f of [1.6, 2.5, 5, 12]) for (const th of [0.5, 1.1]) {
    const r = f * r0;
    if (H.cosmo === null || r < 0.9 * H.cosmo) pts.push([0, r * p.M, th, 0.3]);
  }
  const v = C.validity(metric, pts, p, k, p.Lambda, 'eulerian', reasons);
  validityCache = { key, v };
  return v;
}

const snapshot = () => ({ massSun: state.massSun, chi: state.chi, q: state.q, lamMode: state.lamMode, lamM2: state.lamM2 });

function guardMsg(text) {
  const el = $('guardMsg');
  el.textContent = text || '';
  el.hidden = !text;
}

/** After a change: in Real mode undo anything that leaves Real, and say why. */
function changed(before) {
  if (state.mode === 'real' && before) {
    // judged against the applied constants (a preview is not a change yet)
    const v = validityNow(state.constants);
    if (v.mode !== 'real') {
      Object.assign(state, before);
      guardMsg(`Real mode: that would break ${v.reasons.join('; ')}. Switch to What-if to go there.`);
      syncAll();
      return;
    }
  }
  guardMsg('');
  clampCamera();
  syncAll();
}

function setMode(mode) {
  state.mode = mode;
  if (mode === 'real') {
    const notes = [];
    if (!C.isCodata(state.constants)) { state.constants = { ...C.CODATA }; notes.push('constants reset'); }
    if (state.lamMode === 'custom') { state.lamMode = 'none'; notes.push('Λ removed'); }
    if (validityNow().mode !== 'real') {
      state.chi = Math.max(-0.95, Math.min(0.95, state.chi));
      state.q = Math.min(state.q, Math.sqrt(Math.max(0, 1 - state.chi ** 2)) * 0.95);
      notes.push('spin and charge brought back inside the horizon limit');
    }
    guardMsg(notes.length ? `Back to Real: ${notes.join(', ')}.` : '');
  } else guardMsg('');
  clampCamera();
  syncAll();
}

// ---------------------------------------------------------------- inspector
function binaryReadings(k) {
  const M = Mm(k);
  const tM = M / k.c;
  const M1 = 1 / (1 + state.q2), M2 = state.q2 / (1 + state.q2);
  const om = C.binaryOmega(state.d2, state.q2);
  const period = ((2 * Math.PI) / om) * tM;
  const rows = [
    ['Masses', `${sun(state.massSun * M1)} + ${sun(state.massSun * M2)}`],
    ['Separation', `${fmt(state.d2)} M · ${km(state.d2 * M)}`],
    ['Each horizon (Schwarzschild)', `${km(2 * M1 * M)} and ${km(2 * M2 * M)}`],
    ['Orbital period', secs(period)],
    ['Gravitational waves', `${fmt(2 / (period))} Hz (twice the orbital frequency)`],
    ['Merger in (Peters)', secs(C.binaryMergeTime(state.q2, state.d2) * tM)],
    ['PN parameter M/d', `${fmt(1 / state.d2, 3)} ${1 / state.d2 < 0.05 ? '(fine)' : 1 / state.d2 < 0.12 ? '(stretching)' : '(breaking down)'}`],
  ];
  $('readings').innerHTML = rows.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('');
  const B = cameraBasis();
  const fr = C.staticFrame(B.pos, binary());
  const cam = [['Distance from centre of mass', `${fmt(state.rM)} M · ${km(state.rM * M)}`], ['Clock rate dτ/dt (weak field)', fmt(Math.sqrt(Math.max(fr.f, 0)), 6)]];
  $('atCam').innerHTML = cam.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('');
  $('camNote').textContent = 'Approximate: there is no exact solution of Einstein\'s equations for two black holes. Light: each hole bends it by its own exact Schwarzschild law and the bends are added (exact with one hole, right in the weak field, a model between the holes, where the shared photon rings form). The holes are frozen while light crosses. Orbit: circular at 1PN (ω² = (M/d³)[1 − (3 − η)M/d]), shrinking by the Peters (2.5PN) rate when Inspiral is on. The merger itself needs numerical relativity and is not shown.';
  $('summary').textContent = `Two black holes, ${sun(state.massSun * M1)} and ${sun(state.massSun * M2)}, ${km(state.d2 * M)} apart, seen from ${km(state.rM * M)}.`;
}

function syncInspector() {
  const k = consts();
  $('approxBadge').hidden = !state.two;
  if (state.two) binaryReadings(k);
  else syncKerrReadings(k);
  syncBadges(k);
}

function syncKerrReadings(k) {
  const P = physics();
  const { h, H } = P;
  const M = Mm(k);
  const tM = M / k.c; // seconds per M
  const L = (x) => (x === null || x === undefined ? '—' : `${fmt(x)} M · ${km(x * M)}`);
  const rows = [
    ['Mass', `${sun(state.massSun)} · M = ${km(M)} · M/c = ${secs(tM)}`],
    ['Event horizon r₊', H.outer !== null ? L(H.outer) : 'none (naked)'],
  ];
  if (H.inner !== null) rows.push(['Inner horizon r₋', L(H.inner)]);
  if (H.cosmo !== null) rows.push(['Cosmological horizon', L(H.cosmo)]);
  rows.push(['Photon orbit (with disk)', L(P.photon)]);
  rows.push(['Disk inner edge (ISCO)', L(P.isco)]);
  if (P.gas) rows.push(['Orbit period at ISCO', secs(((2 * Math.PI) / P.gas.Omega) * tM)]);
  $('readings').innerHTML = rows.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('');

  const z = K.zamo(h, state.rM, state.th);
  const cam = [['Distance r', L(state.rM)], ['Latitude', `${fmt(90 - (state.th * 180) / Math.PI)}°`]];
  let note = '';
  const drop = falling() ? K.rainDrop(h, state.rM, state.th) : null;
  if (z) {
    // the sky straight behind the camera (looking out): g = 1/(E p_t), E = γ(1 + v), p_t = α for a radial ray
    const gBehind = drop ? 1 / (drop.gamma * (1 + drop.v) * z.alpha) : 1 / z.alpha;
    if (drop) {
      cam.push(['Falling at', `${fmt(drop.v, 4)} c past a hovering observer`]);
      cam.push(['Clock rate dτ/dt', fmt(1 / drop.u[0], 6)]);
    } else cam.push(['Clock rate dτ/dt', fmt(z.alpha, 6)]);
    if (h.Lambda === 0) cam.push(['Sky behind you', `light ×${fmt(gBehind, 4)} in frequency (${gBehind >= 1 ? 'bluer' : 'redder'}), ×${fmt(gBehind ** 4, 3)} brighter`]);
    cam.push(['Frame dragging ω', `${fmt(z.omega / tM)} rad/s`]);
    try {
      const r = C.analyse(metric, [0, state.rM * M, state.th, state.ph], geoParams(k), lambdaSI(k), 'eulerian');
      const Kr = r.curv.Kretschmann;
      cam.push(['Curvature √K', `${fmt(Math.sqrt(Math.abs(Kr)))} m⁻²`]);
      cam.push(['Tidal scale, 2 m body', `${fmt(k.c * k.c * 2 * Math.sqrt(Math.abs(Kr) / 12))} m/s²`]);
      const reading = C.describe(r, (geo) => `${fmt(C.geometricToEnergyDensity(geo, k))} J/m³`);
      note = `Matter here: ${reading.text} ${drop ? 'The camera is falling freely from rest far away with no angular momentum (E = 1, L = 0): an exact geodesic, carried round by the spin at ω like the hovering observers it passes.' : 'The camera is a zero-angular-momentum observer (ZAMO): it hovers at fixed r and θ but is carried round by the spin at ω.'} Tidal scale is c²·2 m·√(K/12), exact for a non-spinning, uncharged hole.`;
    } catch (e) {
      note = String(e.message || e);
    }
  }
  $('atCam').innerHTML = cam.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('');
  $('camNote').textContent = note;

  const parts = [];
  parts.push(`A ${sun(state.massSun)} ${H.outer !== null ? 'black hole' : 'naked singularity'}`);
  const extras = [];
  if (state.chi) extras.push(`spinning at χ = ${fmt(state.chi)}`);
  if (state.q) extras.push(`charged to Q = ${fmt(state.q)} M`);
  if (state.lamMode !== 'none') extras.push(`in a universe with Λ = ${fmt(lambdaSI(k))} m⁻²`);
  $('summary').textContent = `${parts[0]}${extras.length ? ', ' + extras.join(', ') : ''}, seen from ${km(state.rM * M)}.`;
}

function syncBadges(k) {
  const v = validityNow(k);
  $('validity').textContent = state.two
    ? (v.mode === 'real' ? 'Real inputs (two black holes of positive mass, measured constants), Approximate method: see the note above.' : `What-if: ${v.reasons.join('; ')}.`)
    : v.mode === 'real'
    ? `Real: a horizon hides the singularity, constants are the measured ones, and the electromagnetic stress (if any) passes NEC, WEC, SEC and DEC at ${v.sampled} sampled points.`
    : `What-if: ${v.reasons.join('; ')}.`;
  const badge = $('badge');
  if (state.pending) { badge.textContent = 'Previewing constants'; badge.className = 'badge preview'; }
  else if (v.mode === 'real') { badge.textContent = 'Real'; badge.className = 'badge'; }
  else { badge.textContent = `What-if: ${v.reasons[0]}`; badge.className = 'badge whatif'; badge.title = v.reasons.join('\n'); }
  for (const b of document.querySelectorAll('#mode button')) b.setAttribute('aria-checked', String(b.dataset.mode === state.mode));

  const cs = state.constants;
  $('eqConsts').textContent = `c = ${fmt(k.c)} m/s · G = ${fmt(k.G)} m³/kg·s²${state.pending ? ' (preview)' : ''}`;
  $('eqBtn').classList.toggle('changed', !C.isCodata(cs) || !!state.pending);
}

// ---------------------------------------------------------------- scale bar and distance
function syncScale() {
  const M = Mm();
  const dist = state.rM * M;
  $('distance').textContent = `Distance ${km(dist)} · ${fmt(state.rM)} M`;
  const H = Math.min(canvas.clientWidth, canvas.clientHeight) || 1;
  const pxPerRad = H / (2 * tanFov);
  const target = 110 / pxPerRad * dist; // metres that span ~110 px at the hole's distance
  const e = Math.floor(Math.log10(target));
  let best = 10 ** e;
  for (const m of [1, 2, 5, 10]) if (m * 10 ** e <= target * 1.45) best = m * 10 ** e;
  const px = (best / dist) * pxPerRad;
  $('sbBar').style.width = `${px.toFixed(1)}px`;
  $('sbLbl').textContent = `${km(best)} at the hole's distance`;
}

// ---------------------------------------------------------------- clocks
const rates = () => {
  if (state.two) {
    // weak field: the camera's lapse in the summed potential; hole 2's clock ≈ √(1 − 2M₁/d − v₂²)
    const fr = C.staticFrame(cameraBasis().pos, binary());
    const M1 = 1 / (1 + state.q2);
    const v2 = M1 * state.d2 * C.binaryOmega(state.d2, state.q2);
    const o = 1 - (2 * M1) / state.d2 - v2 * v2;
    return { global: 1, camera: Math.sqrt(Math.max(fr.f, 0)), object: o > 0 ? Math.sqrt(o) : NaN };
  }
  // dτ/dt for the camera (ZAMO lapse) and the gas at the ISCO
  const P = physics();
  const z = K.zamo(P.h, state.rM, state.th);
  const drop = falling() ? K.rainDrop(P.h, state.rM, state.th) : null;
  return { global: 1, camera: drop ? 1 / drop.u[0] : z ? z.alpha : NaN, object: P.gas ? 1 / P.gas.ut : NaN };
};

function syncClocks() {
  const r = rates();
  $('clGlobal').textContent = secs(state.t);
  $('clCamera').textContent = secs(state.tauCam);
  $('clObject').textContent = Number.isFinite(r.object) ? secs(state.tauObj) : '—';
  $('objName').textContent = state.two ? 'Second hole (τ, approx.)' : physics().gas ? 'Gas at ISCO (τ)' : 'Gas (no stable orbit)';
  $('rtGlobal').textContent = '×1';
  $('rtCamera').textContent = `×${fmt(r.camera, 4)}`;
  $('rtObject').textContent = Number.isFinite(r.object) ? `×${fmt(r.object, 4)}` : '';
  for (const el of document.querySelectorAll('.clock')) el.classList.toggle('driver', el.dataset.c === state.driver);
  for (const b of document.querySelectorAll('#driver button')) b.setAttribute('aria-checked', String(b.dataset.d === state.driver));
  $('playBtn').textContent = state.playing ? '❚❚' : '▶';
  const per = 10 ** state.speedLog;
  $('speedLbl').textContent = `${secs(per)} per s (${state.driver === 'global' ? 'far' : state.driver === 'camera' ? 'camera' : 'gas'})`;
  $('speed').value = state.speedLog;
}

function advance(dtReal) {
  const r = rates();
  const rate = r[state.driver];
  if (!Number.isFinite(rate) || rate <= 0) return;
  const dTau = 10 ** state.speedLog * dtReal;
  const dt = dTau / rate;
  state.t += dt;
  if (state.two) advanceBinary((dt * consts().c) / Mm());
  if (Number.isFinite(r.camera)) state.tauCam += dt * r.camera;
  if (Number.isFinite(r.object)) state.tauObj += dt * r.object;
  if (falling() && Number.isFinite(r.camera)) {
    fallStep((dt * r.camera * consts().c) / Mm());
    syncFallThrottled();
  }
}
let fallSyncAt = 0;
function syncFallThrottled() {
  const now = performance.now();
  if (now - fallSyncAt < 150 && !state.fallEnded) return;
  fallSyncAt = now;
  syncScale();
  syncInspector();
  syncCamera();
  writeHash();
}

/** Move the binary on by dtM (far-away time in M): 1PN phase, Peters shrinking when on. */
function advanceBinary(dtM) {
  if (!(dtM > 0)) return;
  let left = dtM;
  // substeps so the phase and the shrinking stay accurate when the speed is high
  for (let i = 0; i < 2000 && left > 0; i++) {
    const om = C.binaryOmega(state.d2, state.q2);
    let h = Math.min(left, 0.05 / om);
    if (state.inspiral && !state.merged) {
      const dd = C.binaryDadt(state.q2, state.d2);
      h = Math.min(h, (0.01 * state.d2) / Math.abs(dd));
      state.d2 += dd * h;
      if (state.d2 <= D_MERGE) { state.d2 = D_MERGE; state.merged = true; state.inspiral = false; }
    }
    state.phase = (state.phase + om * h) % (2 * Math.PI);
    left -= h;
  }
  if (state.inspiral || state.merged) binaryChanged = true;
  dirty = true;
}
let binaryChanged = false;

// ---------------------------------------------------------------- scenarios
const P0 = (h) => K.horizons(h).outer;
const SCENARIOS = [
  {
    id: 'shadow',
    title: 'The shadow',
    blurb: 'How a black hole bends light, and why the dark disc is bigger than the hole.',
    steps: [
      { set: { two: false, massSun: 10, chi: 0, q: 0, lamMode: 'none', rM: 40, th: 1.48, ph: 0, disk: false, grid: true }, text: () => `A black hole of 10 suns: no spin, no charge, seen from 40 M (${km(40 * Mm())}). The sky is a coloured grid so you can see the bending: every line near the hole is dragged into rings around it.` },
      { set: { rM: 12 }, text: () => 'Closer. The dark disc is the shadow: light aimed inside it falls in. From far away its radius is √27 M ≈ 5.2 M, 2.6 times the horizon, because light passing closer than that spirals in.' },
      { set: { disk: true, grid: false, rM: 30, th: 1.42 }, text: () => 'Add a thin disk of hot gas from the innermost stable orbit (6 M) outwards. Its far side appears lifted over the shadow: that light went over the top of the hole. One side is brighter and bluer: the gas there moves towards you.' },
      { set: {}, text: () => 'Scroll or pinch to zoom: the distance snaps at powers of ten and the scale bar gives lengths at the hole\'s distance. Drag to fly round; from above the pole the disk is a ring and the shadow round.' },
    ],
  },
  {
    id: 'spin',
    title: 'A spinning hole',
    blurb: 'Frame dragging, the D-shaped shadow and a disk that reaches further in.',
    steps: [
      { set: { two: false, massSun: 10, chi: 0, q: 0, lamMode: 'none', rM: 25, th: 1.5, ph: 0, disk: false, grid: true }, text: () => 'Start without spin, seen from the side; the spin axis will point up the screen.' },
      { set: { chi: 0.99 }, text: () => `Spin it to χ = 0.99. The shadow slides sideways and one edge flattens into a D: light going round with the spin can skim past at ${fmt(K.kerrClosed.criticalB(1, 0.99))} M, light going against it only at ${fmt(K.kerrClosed.criticalB(1, -0.99))} M.` },
      { set: { disk: true, grid: false }, text: () => `The disk's inner edge moves in: gas going with the spin has its innermost stable orbit at ${fmt(K.kerrClosed.isco(1, 0.99))} M instead of 6 M, so it gets hotter and faster.` },
      { set: { rM: 3, th: 1.35 }, text: () => 'Come in to 3 M. "At the camera" shows frame dragging: just to have no angular momentum the camera is carried round at ω. Inside the ergosphere (r < 2M at the equator) nothing can stay still.' },
    ],
  },
  {
    id: 'charge',
    title: 'A charged hole',
    blurb: 'An electric field is real matter: it curves space and shrinks the horizon.',
    steps: [
      { set: { two: false, massSun: 10, chi: 0, q: 0, lamMode: 'none', rM: 15, th: 1.46, ph: 0, disk: true, grid: false }, text: () => 'An uncharged hole for reference: horizon at 2 M, photon orbit at 3 M.' },
      { set: { q: 0.95 }, text: () => `Charge it to Q = 0.95 M. The horizon shrinks to r₊ = M + √(M² − Q²) = ${fmt(1 + Math.sqrt(1 - 0.95 ** 2))} M and the shadow with it. The readings show the field's energy, ρ = Q²/(8πΣ²): ordinary matter that passes every energy condition, so this is still Real.` },
      { set: {}, text: () => 'Try to push the charge past Q = M: Real mode stops you, because the horizon would vanish. Real holes are almost neutral anyway: a charged hole pulls in the opposite charge from its surroundings.' },
    ],
  },
  {
    id: 'clocks',
    title: 'Clocks near the hole',
    blurb: 'Three clocks, three rates: far away, the hovering camera and the orbiting gas.',
    steps: [
      { set: { two: false, massSun: 10, chi: 0.7, q: 0, lamMode: 'none', rM: 4, th: 1.45, ph: 0, disk: true, grid: false, driver: 'global', speedLog: -3, playing: true }, text: () => 'The bar at the bottom has three clocks. "Far away" is the time t of someone far off; the camera hovering at 4 M runs slow by its lapse α; the gas at the disk\'s inner edge runs slower still, from gravity and its speed together.' },
      { set: { driver: 'object' }, text: () => 'Now the speed is in the gas\'s own time. One millisecond of gas time per second: the far-away clock runs ahead of it. The disk\'s pattern turns at the gas\'s real angular speed, seen with the light travel time included.' },
      { set: { rM: 1.9, driver: 'camera' }, text: () => 'Hover just outside the horizon and watch the camera\'s clock fall behind the far one. The closer you hover, the slower it runs; at the horizon itself it would stop.' },
    ],
  },
  {
    id: 'lambda',
    title: 'A hole in an expanding universe',
    blurb: 'Exaggerate Λ until a second, cosmological horizon closes in.',
    whatIf: true,
    steps: [
      { set: { two: false, mode: 'whatif', massSun: 10, chi: 0.5, q: 0, lamMode: 'custom', lamM2: 1e-4, rM: 30, th: 1.45, ph: 0, disk: true, grid: true }, text: () => `What-if: Λ is ${fmt(1e-4 / Mm() ** 2 / C.LAMBDA_OBSERVED)} times ours. There is now a cosmological horizon at ${fmt(K.horizons(hole()).cosmo)} M: light from beyond it never reaches you.` },
      { set: { lamM2: 0.03, rM: 7 }, text: () => `Λ M² = 0.03: the cosmological horizon is down to ${fmt(K.horizons(hole()).cosmo)} M and the camera can only hover between the two horizons. Λ makes the shadow bigger, not smaller: from 4 M it would fill the whole view. The disk has gone: once ΛM² passes 36/15⁴ ≈ 7×10⁻⁴, Λ's outward push wins before any circular orbit becomes stable.` },
      { set: { lamM2: 0.1 }, text: () => 'Near ΛM² = 1/9 the two horizons meet and the black hole has nowhere left to exist (the Nariai limit). Past it there is no black hole at all.' },
    ],
  },
  {
    id: 'binary',
    title: 'Two black holes',
    blurb: 'A second mass: two holes in orbit, their shadows and rings, and the inspiral. Approximate.',
    steps: [
      { set: { two: true, massSun: 20, q2: 1, d2: 30, phase: 0, merged: false, inspiral: false, rM: 90, th: 1.25, ph: 0, grid: true, disk: false, speedLog: -3, driver: 'global', playing: true }, text: () => `Two black holes of 10 suns each, ${km(30 * Mm())} apart, seen from ${km(90 * Mm())}. There is no exact metric for this, so the view is labelled Approximate: each hole bends light by its own exact Schwarzschild law and the two bends are added.` },
      { set: { rM: 45, th: 1.5 }, text: () => 'From the orbital plane. When one hole passes in front of the other, the far one\'s shadow is lensed into a crescent and a bright ring of background sky wraps both: a double Einstein ring. Between the holes, where both bend light strongly at once, this sum is a model rather than a solution.' },
      { set: { q2: 0.2, d2: 25 }, text: () => `A light companion: ${sun(state.massSun * 0.2 / 1.2)} round ${sun(state.massSun / 1.2)}. The small hole swings round the large one and its own little shadow and ring ride on the big hole\'s lensed sky.` },
      { set: { q2: 1, d2: 16, inspiral: true, speedLog: -2, th: 1.2, rM: 60 }, text: () => `Inspiral on: the orbit shrinks at the Peters rate, da/dt = −(64/5) G³m₁m₂(m₁+m₂)/(c⁵a³), the leading (2.5PN) effect of gravitational waves. From 16 M this pair merges in ${secs(C.binaryMergeTime(1, 16) * Mm() / C.CODATA.c)}. The view stops at 6 M: the merger itself needs numerical relativity.` },
    ],
  },
  {
    id: 'fall',
    title: 'Falling in',
    blurb: 'Hover, look at the blueshifted sky, then let go and fall towards the horizon.',
    acc: ['exact', 'The camera\'s path (a free-fall geodesic), its view, aberration and the starlight\'s shift are exact. The view stops just outside the horizon, where the coordinates the light is traced in end.'],
    steps: [
      { set: { two: false, massSun: 10, chi: 0, q: 0, lamMode: 'none', rM: 20, th: 1.45, ph: 0, disk: false, grid: false, beam: true, lookYaw: 0, lookPitch: 0, camMode: 'hover', speedLog: -3, driver: 'global', playing: true }, text: () => `Hovering 20 M (${km(20 * Mm())}) from a hole of 10 suns. To hold still here the camera has to fire its rockets. Its clock runs at √(1 − 2M/r) = ${fmt(Math.sqrt(1 - 2 / 20), 3)} of a far one, so the starlight it catches is ${fmt(1 / Math.sqrt(1 - 2 / 20), 3)} times bluer and ${fmt((1 / (1 - 2 / 20)) ** 2, 3)} times brighter. Stars stay points; near the shadow the lens squeezes many of them together.` },
      { set: { rM: 3 }, text: () => 'At 3 M the shadow fills half the sky for a hovering camera: any light aimed less than 90° from the hole falls in. The starlight is now 1.73 times bluer and 9 times brighter.' },
      { set: { lookYaw: 3.14159 }, text: () => 'Look away from the hole: the whole outside sky is squeezed into a cone of about 90° across and blueshifted. To look round yourself, right-drag (or Shift-drag) the view; a double-click turns you back to the hole.' },
      { set: { lookYaw: 0, rM: 20, camMode: 'fall' }, text: () => 'Now let go at 20 M. The camera falls freely, moving as if it had dropped from rest far away. The speed slider now runs on the camera\'s own clock. Watch the shadow: while falling it looks smaller than a hovering camera at the same place would see it, because the camera\'s own speed bends the view forward (aberration).' },
      { set: {}, text: () => 'The fall ends just outside the horizon after a few milliseconds of the camera\'s own time. Seen from far away it never gets there. "At the camera" shows how fast it is passing the hovering observers (close to light speed) and that the sky behind it has turned redder.' },
    ],
  },
  {
    id: 'naked',
    title: 'Beyond the rules',
    blurb: 'Spin past χ = 1: no horizon, a naked singularity.',
    whatIf: true,
    steps: [
      { set: { two: false, mode: 'whatif', massSun: 10, chi: 0.99, q: 0, lamMode: 'none', rM: 20, th: 1.5, ph: 0, disk: false, grid: true }, text: () => 'A hole spinning at χ = 0.99, close to the limit.' },
      { set: { chi: 1.02 }, text: () => 'χ = 1.02: the horizon is gone. Cosmic censorship (a conjecture, and nothing like it has been seen) says nature forbids this, so it is What-if only. Rays that reach the ring singularity are drawn black here: carrying them through the ring into negative r is not modelled.' },
    ],
  },
];

function applySet(set) {
  if (set.mode && set.mode !== state.mode) state.mode = set.mode;
  for (const [k, v] of Object.entries(set)) if (k !== 'mode' && k !== 'camMode') state[k] = v;
  if (state.mode === 'real') state.constants = { ...C.CODATA };
  clampCamera();
  if (set.camMode === 'fall') beginFall();
  else if (set.camMode === 'hover') state.camMode = 'hover';
}

function startScenario(id) {
  state.scenario = SCENARIOS.find((s) => s.id === id) || null;
  state.step = 0;
  state.camMode = 'hover';
  state.lookYaw = state.lookPitch = 0;
  showHome(false);
  if (state.scenario) {
    state.t = state.tauCam = state.tauObj = 0;
    applySet(state.scenario.steps[0].set);
  }
  syncAll();
}

function syncCard() {
  const sc = state.scenario;
  $('card').hidden = !sc;
  if (!sc) return;
  const step = sc.steps[state.step];
  $('scTitle').textContent = sc.title;
  $('scStep').textContent = `${state.step + 1} / ${sc.steps.length}`;
  $('scText').textContent = step.text();
  // how far to trust what this step shows
  const acc = step.acc || sc.acc || (state.two
    ? ['approx', 'Two holes have no exact metric: each bends light by its own exact law and the bends are added.']
    : ['exact', 'Light paths, the shadow, the camera\'s view and the clocks are exact for this spacetime (Kerr–Newman–de Sitter); the disk\'s brightness pattern is a sketch.']);
  const label = { exact: 'Exact', approx: 'Approximate', picture: 'A picture' }[acc[0]];
  $('scAcc').innerHTML = `<span class="tag ${acc[0]}">${label}</span>`;
  $('scAcc').append(acc[1]);
  $('scPrev').disabled = state.step === 0;
  const last = state.step === sc.steps.length - 1;
  $('scNext').hidden = last;
  $('scSandbox').hidden = !last;
}

function scenarioList(box, compact) {
  box.innerHTML = '';
  for (const s of SCENARIOS) {
    const b = document.createElement('button');
    b.className = compact ? '' : `sc-item${s.whatIf ? ' whatif' : ''}`;
    b.innerHTML = compact ? s.title : `<b>${s.title}</b><span>${s.blurb}</span>`;
    b.addEventListener('click', () => startScenario(s.id));
    box.appendChild(b);
  }
}

function showHome(on) {
  $('home').hidden = !on;
  if (!on) maybeTour();
}

// ---------------------------------------------------------------- first-run tour
const PLAY_TOUR = [
  { title: 'Welcome to Play', text: 'This is a black hole, and every pixel is a ray of light traced backwards through Einstein\'s equations, so the bending you see is the real one. Drag to fly round it; scroll or pinch to move closer.' },
  { at: ['#card'], optional: true, title: 'A guided scenario', text: 'This card walks you through, one step at a time: press Next. On the last step, "Continue in sandbox" leaves everything as it is so you can carry on by yourself.' },
  { at: ['#shelf', '#shelfBtn'], title: 'The black hole', text: 'Mass, spin, charge and the cosmological constant, a second black hole, and the view. When you keep the mouse still the edges fade away; move it to bring them back.' },
  { at: ['#inspector', '#inspBtn'], title: 'Readings', text: 'Where the horizons, the photon orbit and the innermost stable orbit are, how fast the camera\'s clock runs, how much space is curved here, and which parts are exact.' },
  { at: ['#mode'], title: 'Real or What-if', text: 'Real only allows what nature allows. What-if lets you break the rules (spin past the limit, a huge Λ), and the badge next to it says which rule you broke.' },
  { at: ['#eqBtn'], title: 'The constants of nature', text: 'Click the field equation to change c and G. You see a preview first, then choose Apply or Cancel.' },
  { at: ['#timebar'], title: 'Time and three clocks', text: 'A clock far away, the camera\'s own clock and the gas\'s clock near the hole. They run at different rates, and the speed slider is for whichever clock you pick.' },
  { at: ['#homeBtn'], title: 'More scenarios', text: '☰ lists every scenario and opens the sandbox. The ? button runs this tour again. The links at the top go to Learn, the workbench and Many bodies.' },
];
let tourChecked = false;
function maybeTour() {
  if (tourChecked) return;
  tourChecked = true;
  firstRun('play', PLAY_TOUR, { onEnd: wake });
}

// ---------------------------------------------------------------- constants: preview, then apply
const factor = (v) => 10 ** parseFloat(v);
function openConstants() {
  $('cIn').value = Math.log10(state.constants.c / C.CODATA.c);
  $('gIn').value = Math.log10(state.constants.G / C.CODATA.G);
  state.constBase = state.rM;
  previewConstants();
  $('constDlg').show();
}
function previewConstants() {
  const next = { c: C.CODATA.c * factor($('cIn').value), G: C.CODATA.G * factor($('gIn').value), Lambda: 0 };
  // round factors close to 1 back to the exact value
  if (Math.abs(parseFloat($('cIn').value)) < 0.005) next.c = C.CODATA.c;
  if (Math.abs(parseFloat($('gIn').value)) < 0.005) next.G = C.CODATA.G;
  $('cLbl').textContent = `${fmt(next.c)} m/s (×${fmt(next.c / C.CODATA.c)})`;
  $('gLbl').textContent = `${fmt(next.G)} (×${fmt(next.G / C.CODATA.G)})`;
  const now = state.constants;
  // the camera stays at the same physical distance; the hole's size changes
  const rNow = state.constBase * Mm(now);
  const rows = [
    ['Horizon scale M = GM/c²', km(Mm(now)), km(Mm(next))],
    ['Camera distance', `${fmt(state.rM)} M`, `${fmt(rNow / Mm(next))} M`],
    ['Time unit M/c', secs(Mm(now) / now.c), secs(Mm(next) / next.c)],
  ];
  const gasNow = physics().gas;
  if (gasNow) rows.push(['ISCO orbit period', secs(((2 * Math.PI) / gasNow.Omega) * (Mm(now) / now.c)), secs(((2 * Math.PI) / gasNow.Omega) * (Mm(next) / next.c))]);
  const realBlock = state.mode === 'real' && !C.isCodata(next);
  $('constPreview').innerHTML = `<table><tr><td></td><td>now</td><td>preview</td></tr>${rows
    .map(([a, b, c]) => `<tr><td>${a}</td><td>${b}</td><td class="${b !== c ? 'chg' : ''}">${c}</td></tr>`)
    .join('')}</table>${realBlock ? '<p class="hint-sm">Applying switches to What-if: these are not the measured constants.</p>' : ''}`;
  state.pending = next.c === now.c && next.G === now.G ? null : next;
  state.rM = state.constBase;
  syncAll(true);
}
function closeConstants(how) {
  const next = state.pending;
  const rNow = state.constBase * Mm(state.constants);
  state.pending = null;
  if (how === 'apply' && next) {
    state.constants = { ...next };
    state.rM = rNow / Mm(state.constants);
    if (!C.isCodata(next)) state.mode = 'whatif';
  } else state.rM = state.constBase;
  clampCamera();
  syncAll();
}

// ---------------------------------------------------------------- camera controls
const pointers = new Map();
let pinch0 = null;
let holdUntil = 0;
let snapped = false;
function zoomBy(f) {
  if (performance.now() < holdUntil) return;
  const M = Mm();
  const before = Math.log10(state.rM * M);
  state.rM *= f;
  clampCamera();
  const after = Math.log10(state.rM * M);
  // detent at every power of ten of the distance (in metres)
  const crossed = Math.floor(before) !== Math.floor(after) ? Math.max(Math.floor(before), Math.floor(after)) : null;
  snapped = false;
  if (crossed !== null) {
    const r = 10 ** crossed / M;
    const prev = state.rM;
    state.rM = r;
    clampCamera();
    if (Math.abs(state.rM - r) < 1e-9 * r) { snapped = true; holdUntil = performance.now() + 280; } else state.rM = prev;
  }
  syncAll();
}
canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoomBy(Math.exp(e.deltaY * 0.0012)); }, { passive: false });
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  // right button, Shift, or the "drag looks around" box: turn the camera instead of moving it
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, look: e.button === 2 || e.shiftKey || state.lookMode });
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    pinch0 = { d: Math.hypot(a.x - b.x, a.y - b.y), r: state.rM };
  }
});
canvas.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX;
  p.y = e.clientY;
  if (pointers.size === 1 && p.look && !state.two) {
    const k = (2 * tanFov) / Math.max(1, Math.min(canvas.clientWidth, canvas.clientHeight)); // rad per px
    state.lookYaw = ((state.lookYaw - dx * k + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
    state.lookPitch = Math.min(1.5, Math.max(-1.5, state.lookPitch + dy * k));
    syncLook();
    dirty = true;
    writeHash();
  } else if (pointers.size === 1) {
    state.ph -= dx * 0.005;
    state.th = Math.min(Math.PI - 0.02, Math.max(0.02, state.th - dy * 0.005));
    syncAll();
  } else if (pointers.size === 2 && pinch0) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    zoomBy((pinch0.r * pinch0.d) / Math.max(d, 1) / state.rM);
  }
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('dblclick', () => { state.lookYaw = state.lookPitch = 0; syncLook(); dirty = true; writeHash(); });
function syncLook() {
  const off = Math.hypot(state.lookYaw, state.lookPitch) > 1e-3;
  $('lookReset').hidden = !off;
  $('lookMode').checked = state.lookMode;
}
const up = (e) => { pointers.delete(e.pointerId); if (pointers.size < 2) pinch0 = null; };
canvas.addEventListener('pointerup', up);
canvas.addEventListener('pointercancel', up);

// ---------------------------------------------------------------- idle edges
let idleTimer = 0;
function wake() {
  document.body.classList.remove('idle');
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    const busy = !$('home').hidden || $('constDlg').open || !state.autohide || pointers.size > 0 || document.body.classList.contains('touring');
    if (!busy) document.body.classList.add('idle');
  }, 3500);
}
for (const ev of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart']) window.addEventListener(ev, wake, { passive: true });

// ---------------------------------------------------------------- URL
function readHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  if (![...p.keys()].length) return false;
  const num = (k, lo, hi, d) => { const v = parseFloat(p.get(k)); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
  state.mode = p.get('mode') === 'whatif' ? 'whatif' : 'real';
  state.massSun = num('m', 1, 1e10, state.massSun);
  state.chi = num('chi', -1.2, 1.2, state.chi);
  state.q = num('q', 0, 1.5, state.q);
  if (['none', 'observed', 'custom'].includes(p.get('lam'))) state.lamMode = p.get('lam');
  state.lamM2 = num('lm2', 1e-12, 0.2, state.lamM2);
  state.rM = num('r', 0.1, 2e5, state.rM);
  state.th = num('th', 0.02, Math.PI - 0.02, state.th);
  state.ph = num('ph', -1e3, 1e3, state.ph);
  if (p.has('disk')) state.disk = p.get('disk') !== '0';
  if (p.has('grid')) state.grid = p.get('grid') === '1';
  if (QUALITY[p.get('ql')]) state.quality = p.get('ql');
  if (p.has('cf') || p.has('gf')) state.constants = { c: C.CODATA.c * num('cf', 1e-3, 1e3, 1), G: C.CODATA.G * num('gf', 1e-3, 1e3, 1), Lambda: 0 };
  if (p.get('play') === '0') state.playing = false;
  if (p.get('ah') === '0') state.autohide = false;
  state.debug = p.get('debug') === '1';
  if (p.get('beam') === '0') state.beam = false;
  state.lookYaw = num('ly', -Math.PI, Math.PI, 0);
  state.lookPitch = num('lp', -1.5, 1.5, 0);
  if (p.has('t')) state.t = num('t', 0, 1e30, 0);
  if (p.get('two') === '1') {
    state.two = true;
    state.q2 = num('q2', 0.05, 1, state.q2);
    state.d2 = num('d2', D_MERGE, 200, state.d2);
    state.phase = num('phase', -10, 10, 0);
    state.inspiral = p.get('insp') === '1';
  }
  if (state.mode === 'real' && validityNow().mode !== 'real') state.mode = 'whatif';
  if (p.get('cam') === 'fall') { clampCamera(); beginFall(); }
  if (p.get('s')) {
    const sc = SCENARIOS.find((s) => s.id === p.get('s'));
    if (sc) {
      state.scenario = sc;
      state.step = Math.min(sc.steps.length - 1, Math.max(0, Math.round(num('step', 0, 99, 0))));
      for (let i = 0; i <= state.step; i++) applySet(sc.steps[i].set);
    }
  }
  return true;
}
let hashTimer = 0;
function writeHash() {
  clearTimeout(hashTimer);
  hashTimer = setTimeout(() => {
    const p = new URLSearchParams({
      mode: state.mode, m: fmt(state.massSun, 6), chi: state.chi.toFixed(4), q: state.q.toFixed(4), lam: state.lamMode,
      r: state.rM.toPrecision(6), th: state.th.toFixed(4), ph: state.ph.toFixed(4), disk: state.disk ? '1' : '0', grid: state.grid ? '1' : '0', ql: state.quality,
    });
    if (state.lamMode === 'custom') p.set('lm2', state.lamM2.toPrecision(4));
    if (!C.isCodata(state.constants)) { p.set('cf', (state.constants.c / C.CODATA.c).toPrecision(6)); p.set('gf', (state.constants.G / C.CODATA.G).toPrecision(6)); }
    if (state.two) { p.set('two', '1'); p.set('q2', state.q2.toFixed(3)); p.set('d2', state.d2.toPrecision(5)); p.set('phase', state.phase.toFixed(3)); if (state.inspiral) p.set('insp', '1'); }
    if (state.scenario) { p.set('s', state.scenario.id); p.set('step', String(state.step)); }
    if (falling()) p.set('cam', 'fall');
    if (!state.beam) p.set('beam', '0');
    if (state.lookYaw || state.lookPitch) { p.set('ly', state.lookYaw.toFixed(3)); p.set('lp', state.lookPitch.toFixed(3)); }
    history.replaceState(null, '', `#${p}`);
  }, 300);
}

// ---------------------------------------------------------------- wiring
let dirty = true;
let fallMoved = false; // the falling camera moved: draw a new frame once this one is finished
function syncAll(previewOnly) {
  if (state.pending) {
    // during a preview the camera keeps its physical distance
    state.rM = (state.constBase * Mm(state.constants)) / Mm(state.pending);
    clampCamera();
  }
  syncParams();
  syncInspector();
  syncClocks();
  syncScale();
  syncCard();
  syncCamera();
  syncLook();
  $('distance').classList.toggle('snap', snapped);
  dirty = true;
  if (!previewOnly) writeHash();
}

buildParams();
scenarioList($('homeScenarios'), false);
scenarioList($('shelfScenarios'), true);
$('disk').addEventListener('change', (e) => { state.disk = e.target.checked; syncAll(); });
$('twoOn').addEventListener('change', (e) => { state.two = e.target.checked; state.merged = false; if (state.two) state.rM = Math.max(state.rM, 3 * state.d2); clampCamera(); syncAll(); });
$('q2In').addEventListener('input', (e) => { state.q2 = parseFloat(e.target.value); clampCamera(); syncAll(); });
$('d2In').addEventListener('input', (e) => { state.d2 = Math.max(D_MERGE, 10 ** parseFloat(e.target.value)); state.merged = false; clampCamera(); syncAll(); });
$('inspiral').addEventListener('change', (e) => { state.inspiral = e.target.checked; if (state.inspiral) state.merged = false; syncAll(); });
$('grid').addEventListener('change', (e) => { state.grid = e.target.checked; syncAll(); });
$('beam').addEventListener('change', (e) => { state.beam = e.target.checked; syncAll(); });
$('lookMode').addEventListener('change', (e) => { state.lookMode = e.target.checked; });
$('lookReset').addEventListener('click', () => { state.lookYaw = state.lookPitch = 0; syncLook(); dirty = true; writeHash(); });
for (const b of document.querySelectorAll('#camMode button')) {
  b.addEventListener('click', () => { if (b.dataset.c === 'fall') startFall(); else { state.camMode = 'hover'; syncAll(); } });
}
$('fallAgain').addEventListener('click', () => { state.rM = state.fallFrom; clampCamera(); startFall(); });
$('autohide').addEventListener('change', (e) => { state.autohide = e.target.checked; wake(); });
$('quality').addEventListener('click', (e) => { const q = e.target.dataset.q; if (q) { state.quality = q; qualityChosen = true; gpuNote = ''; syncAll(); } });
$('mode').addEventListener('click', (e) => { const m = e.target.dataset.mode; if (m && m !== state.mode) setMode(m); });
$('driver').addEventListener('click', (e) => { const d = e.target.dataset.d; if (d) { state.driver = d; syncClocks(); } });
for (const el of document.querySelectorAll('.clock')) el.addEventListener('click', () => { state.driver = el.dataset.c; syncClocks(); });
$('speed').addEventListener('input', (e) => {
  let v = parseFloat(e.target.value);
  if (Math.abs(v - Math.round(v)) < 0.08) v = Math.round(v); // snap to powers of ten
  state.speedLog = v;
  syncClocks();
});
$('playBtn').addEventListener('click', () => { state.playing = !state.playing; syncClocks(); });
$('resetClocks').addEventListener('click', () => { state.t = state.tauCam = state.tauObj = 0; syncClocks(); dirty = true; });
$('homeBtn').addEventListener('click', () => showHome(true));
$('tourBtn').addEventListener('click', () => { showHome(false); startTour(PLAY_TOUR, { key: 'play', onEnd: wake }); });
$('goSandbox').addEventListener('click', () => { state.scenario = null; showHome(false); syncAll(); });
$('scNext').addEventListener('click', () => { state.step++; applySet(state.scenario.steps[state.step].set); syncAll(); });
$('scPrev').addEventListener('click', () => {
  state.step--;
  for (let i = 0; i <= state.step; i++) applySet(state.scenario.steps[i].set);
  syncAll();
});
$('scSandbox').addEventListener('click', () => { state.scenario = null; syncAll(); });
$('scClose').addEventListener('click', () => { state.scenario = null; syncAll(); });
$('eqBtn').addEventListener('click', openConstants);
$('cIn').addEventListener('input', previewConstants);
$('gIn').addEventListener('input', previewConstants);
$('constDlg').addEventListener('close', () => closeConstants($('constDlg').returnValue));
$('cReset').addEventListener('click', (e) => { e.preventDefault(); $('cIn').value = 0; $('gIn').value = 0; previewConstants(); });
$('shelfBtn').addEventListener('click', () => { $('shelf').classList.toggle('open'); $('inspector').classList.remove('open'); });
$('inspBtn').addEventListener('click', () => { $('inspector').classList.toggle('open'); $('shelf').classList.remove('open'); });
$('wbOpen').href = 'workbench.html#preset=kerr-newman-de-sitter';
window.addEventListener('resize', () => { dirty = true; syncScale(); });

const fromHash = readHash();
clampCamera();
syncAll();
showHome(!fromHash);
wake();

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (state.playing) {
    advance(dt);
    syncClocksThrottled(now);
  }
  // a change restarts the frame; the turning disk only asks for the next one once this one is done
  if (dirty) {
    startFrame();
    dirty = false;
  } else if (!job && (fallMoved || (state.playing && (state.two || (state.disk && physics().isco !== null))))) { startFrame(); fallMoved = false; }
  if (binaryChanged && state.playing) { binaryChanged = false; syncParamsThrottled(now); }
  workFrame(12);
  requestAnimationFrame(frame);
}
let paramsAt = 0;
function syncParamsThrottled(now) {
  if (now - paramsAt < 250) return;
  paramsAt = now;
  syncParams();
  syncInspector();
}
let clockAt = 0;
function syncClocksThrottled(now) {
  if (now - clockAt < 100) return;
  clockAt = now;
  syncClocks();
}
requestAnimationFrame(frame);

// for tests and screenshots
window.__play = { state, physics, binary, draw, startScenario, setMode, openConstants, closeConstants, previewConstants, validityNow, frameMs: () => lastFrameMs, syncAll, gpu: () => ({ renderer, ready: glReady, lost: lostCount, quality: state.quality, note: gpuNote, frameMs: lastFrameMs }) };
