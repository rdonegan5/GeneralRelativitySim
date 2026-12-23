// Play view: the UI shell (four edges that hide when idle, home with scenarios and sandbox, a
// three-clock time bar, constants preview-then-apply, Real/What-if) around an exact
// Kerr–Newman–de Sitter ray tracer (play-shader.js, the float32 twin of core/kerr.ts).
import * as C from './core/index.js?v=202612232301';
import { VERT, FRAG } from './play-shader.js?v=202612232301';
import { FRAG2 } from './play-binary-shader.js?v=202612232301';
import { POST } from './play-post.js?v=202612232301';
import { firstRun, startTour } from './tour.js?v=202612232301';
import { field, History, bindHistoryKeys, historyButtons } from './editor.js?v=202612232301';
import { createMap } from './scene-map.js?v=202612232301';
import { makeSph, sphGlsl, sphSpec, SPH_CATALOGUE } from './sph-metric.js?v=202612232301';
import { sphFrag, SPH_UNIFORMS } from './play-sph-shader.js?v=202612232301';
import { mountEquations } from './play-equations.js?v=202612232301';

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
  // camera: 'hover' (a ZAMO), 'orbit' (a circular geodesic) or 'fall' (a free-fall geodesic, see fallStep)
  camMode: 'hover',
  fallFrom: { r: 30, th: 1.45, ph: 0 }, // where the last fall started
  fallEnded: false, // reached the stopping radius just outside the horizon (or flew off)
  fallEnd: '', // why it ended: 'horizon' | 'core' | 'escaped' | 'singular'
  fallStart: 'rest', // 'rest' (let go here), 'far' (dropped from rest far away), 'launch' (speed and direction)
  fallV: 0.3, // launch speed relative to the hovering observer (c)
  fallAng: Math.PI / 2, // launch direction: 0 straight out, π/2 east (with the spin), π straight in
  camGd: null, // the camera's geodesic while it falls
  camHeld: false, // held still while its arrow is dragged on the map
  tough: 1e4, // the tidal pull (in g) across the 1 m camera that it survives; past it the tides tear it apart
  torn: null, // where it was torn apart: { r, tau } (M)
  frag: null, // its pieces since then: spread along r (x, v) and across it (y, w), relative to the camera's size
  beam: true, // starlight blueshift and beaming
  lookYaw: 0, // free look, away from the hole (rad)
  lookPitch: 0,
  lookMode: false, // one-finger drag looks around instead of moving the camera
  // sky
  band: true, // the Milky Way band
  starDensity: 1,
  starBright: 1,
  fovDeg: 60,
  // things in the scene, all in the equatorial plane (θ = π/2)
  observers: [], // { id, type: 'hover' | 'orbit', r, ph }
  objs: [], // test particles and light: { id, kind: 'particle' | 'photon', r0, ph0, v, ang, gd, trail, dead }
  selected: null, // an object's id, or 'cam'
  tool: 'move',
  mapOn: true,
  inspTab: 'readings',
  // the spacetime: 'kerr' (the exact Kerr–Newman–de Sitter family) or 'typed' (Add a metric:
  // ds² = −A dt² + B dr² + C dΩ², typed by the user; Q and Λ come from the sliders, k is its own)
  space: 'kerr',
  typed: { id: 'schw', A: SPH_CATALOGUE[0].A, B: SPH_CATALOGUE[0].B, C: SPH_CATALOGUE[0].C }, // passes Real, so the box opens in either mode
  kT: 0,
};
let nextId = 1;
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
let derivedPrev = null; // the physics before the last change (to carry a falling camera across it)
let mapDirty = true; // the map needs drawing
const typedOn = () => state.space === 'typed' && !state.two;
let sphCache = { key: '', S: null };
/** the typed spacetime for the current expressions, Q, Λ and k (throws on a bad expression) */
function typedSpace() {
  const h = hole();
  const key = JSON.stringify([state.typed.A, state.typed.B, state.typed.C, h.Q, h.Lambda, state.kT]);
  if (sphCache.key !== key) sphCache = { key, S: makeSph(state.typed, { Q: h.Q, Lambda: h.Lambda, k: state.kT }) };
  return sphCache.S;
}
function physics() {
  if (typedOn()) {
    const S = typedSpace();
    const key = `T|${sphCache.key}`;
    if (key !== derivedKey) {
      const old = derived;
      derived = { h: S, G: S, H: S.H, isco: S.iscoR, photon: S.orbitStart, gas: S.iscoR ? S.circular(S, S.iscoR) : null, photonRetro: null, iscoRetro: null, ergo: null };
      derivedKey = key;
      if (old) { carryObjects(old, derived); derivedPrev = old; }
    }
    return derived;
  }
  const h = hole();
  const key = `${h.a}|${h.Q}|${h.Lambda}`;
  if (key !== derivedKey) {
    const old = derived;
    const H = K.horizons(h);
    const iscoR = K.isco(h);
    const photon = K.photonOrbit(h);
    const mirror = { ...h, a: -h.a };
    derived = {
      h, G: K, H, isco: iscoR, photon, gas: iscoR ? K.circular(h, iscoR) : null,
      photonRetro: h.a !== 0 ? K.photonOrbit(mirror) : null,
      iscoRetro: h.a !== 0 ? K.isco(mirror) : null,
      ergo: ergoRadius(h, H),
    };
    derivedKey = key;
    if (old) { carryObjects(old, derived); derivedPrev = old; }
  }
  derived.h = h;
  return derived;
}
/** the calls for the current spacetime (core/kerr.ts or the typed one), with its h */
const GR = () => physics().G;

/** The ergosphere's edge in the equatorial plane: g_tt = 0 there, i.e. Δr = a² (Δθ = 1). */
function ergoRadius(h, H) {
  if (h.a === 0 || H.outer === null) return null;
  const f = (r) => K.funcs(h, r, Math.PI / 2).Dr - h.a * h.a;
  let lo = H.outer * (1 + 1e-9), hi = lo;
  for (let i = 0; i < 200 && f(hi) < 0; i++) hi *= 1.05;
  if (f(hi) < 0) return null;
  for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (f(m) < 0) lo = m; else hi = m; }
  return hi;
}

/** Keep the camera where a ZAMO can be: outside the horizon, inside the cosmological horizon. */
function clampCamera() {
  if (falling() && state.camGd.in) return; // the geodesic places it (inside the horizon too)
  if (state.two) {
    const reach = state.d2 / (1 + state.q2); // the lighter hole's distance from the centre of mass
    state.rM = Math.min(2000, Math.max(reach + 4, state.rM));
    state.th = Math.min(Math.PI - 0.02, Math.max(0.02, state.th));
    return;
  }
  const { H } = physics();
  const lo = H.outer !== null ? Math.max(H.outer * 1.02, H.outer + 0.02) : typedOn() ? physics().h.rMin * 1.02 : 0.3;
  const hi = H.cosmo !== null ? H.cosmo * 0.97 : 2e5;
  // a wormhole's camera may be on either side of the throat (r < 0 is the far side)
  if (typedOn() && physics().h.twoSided) state.rM = (state.rM < 0 ? -1 : 1) * Math.min(hi, Math.max(lo, Math.abs(state.rM)));
  else state.rM = Math.min(hi, Math.max(lo, state.rM));
  state.th = Math.min(Math.PI - 0.02, Math.max(0.02, state.th));
  if (state.camMode === 'orbit') {
    // a circular orbit in the equatorial plane, outside the photon orbit
    state.th = Math.PI / 2;
    const P = physics();
    if (P.photon !== null && state.rM < P.photon * 1.002) state.rM = P.photon * 1.002;
  }
  let tries = 0;
  while (!GR().zamo(physics().h, state.rM, state.th) && tries++ < 60) state.rM *= 1.05;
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
let linkProgram = null; // set by initGL
const sphProgs = new Map(); // GLSL source → program, for typed metrics
let sphError = '';
/** the tracer for the current typed metric (built once per metric; null if the GPU refuses it) */
function sphProgram() {
  const src = sphFrag(sphGlsl(state.typed));
  let p = sphProgs.get(src);
  if (p === undefined) {
    try {
      p = linkProgram(src, SPH_UNIFORMS);
      sphError = '';
    } catch (e) {
      p = null;
      sphError = `The graphics card could not build a tracer for this metric: ${String(e.message || e).slice(0, 200)}`;
    }
    sphProgs.set(src, p);
    if (sphProgs.size > 12) sphProgs.delete(sphProgs.keys().next().value);
  }
  return p;
}
function initGL() {
  glReady = false;
  sphProgs.clear();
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
    linkProgram = link;
    progs.kerr = link(FRAG, ['uRes', 'uTanFov', 'uPix', 'uSky', 'uHole', 'uHor', 'uCam', 'uU', 'uE1', 'uE2', 'uE3', 'uPhiEsc', 'uBeam', 'uDebug', 'uEta', 'uMaxSteps', 'uDisk', 'uDiskR', 'uTime', 'uLook', 'uStars']);
    progs.post = link(POST, ['uTex', 'uRes', 'uStretch', 'uSqueeze', 'uCrack', 'uPieces', 'uEnd', 'uFlash', 'uSeed']);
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
canvas.addEventListener('webglcontextrestored', () => { targets.full = targets.preview = null; initGL(); dirty = true; });
initGL();

let tanFov = Math.tan((60 * Math.PI) / 360); // from state.fovDeg (syncAll)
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

// Frames are drawn off screen and only shown once complete, so the view never shows half of one
// frame over half of another. While things move (dragging, zooming, falling) each frame is first
// drawn small (a preview that takes a few milliseconds, scaled up), and the full-resolution frame
// follows as soon as nothing changes.
const targets = { full: null, preview: null };
let lastFullMs = 200; // wall time of the last full-resolution frame
let needFull = false; // a preview is on screen: draw the full frame next
function target(name, w, h) {
  let t = targets[name];
  if (t && t.w === w && t.h === h) return t;
  if (t) { gl.deleteFramebuffer(t.fb); gl.deleteTexture(t.tex); }
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
  // sampled by the end-of-fall pass (play-post.js)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  t = targets[name] = { fb, tex, w, h };
  return t;
}
/** The torn camera and the end of its fall, for the pass over the frame (null: nothing to show). */
function fallFx() {
  if (!falling() || !state.camGd.in) return null;
  const end = state.fallEnded && (state.fallEnd === 'singular' || state.fallEnd === 'cauchy') ? state.fallEnd : '';
  if (!state.torn && !end) return null;
  const now = performance.now();
  const f = state.frag || { x: 1, y: 1 };
  return {
    // shown on a log scale: the real spread runs to hundreds and the squeeze to ten-thousandths
    stretch: 1 + 0.35 * Math.log(Math.max(1, Math.abs(f.x))) + (state.torn ? 0.015 : 0),
    squeeze: 1 / (1 + 0.3 * Math.log(1 / Math.min(1, Math.max(Math.abs(f.y), 1e-12)))),
    crack: state.torn ? Math.max(0, 1 - (now - state.torn.at) / 2500) : 0,
    pieces: state.torn ? 9 : 1,
    end: end ? Math.min(1, (now - state.endAt) / (end === 'cauchy' ? 2600 : 2200)) : 0,
    flash: end === 'cauchy' ? 1 : 0,
  };
}
let shown = null;
let fxDone = false; // the end has been drawn to black // the frame on screen (redrawn while the end plays out)
/** put a finished frame on screen (scaled up if it is a preview), through the end-of-fall pass if it applies */
function present(t) {
  shown = t;
  const fx = progs.post ? fallFx() : null;
  if (fx) {
    const prev = gl.getParameter(gl.CURRENT_PROGRAM);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(progs.post.prog);
    const u = progs.post.u;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    gl.uniform1i(u.uTex, 0);
    gl.uniform2f(u.uRes, canvas.width, canvas.height);
    gl.uniform1f(u.uStretch, fx.stretch);
    gl.uniform1f(u.uSqueeze, fx.squeeze);
    gl.uniform1f(u.uCrack, fx.crack);
    gl.uniform1f(u.uPieces, fx.pieces);
    gl.uniform1f(u.uEnd, fx.end);
    gl.uniform1f(u.uFlash, fx.flash);
    gl.uniform1f(u.uSeed, (state.fallFrom?.r ?? 1) % 7);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.useProgram(prev);
    return;
  }
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, t.fb);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
  gl.blitFramebuffer(0, 0, t.w, t.h, 0, 0, canvas.width, canvas.height, gl.COLOR_BUFFER_BIT, gl.LINEAR);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
}

/** Set the uniforms for a new frame and start drawing it from the bottom strip (preview: small, for motion). */
function startFrame(preview = false) {
  if (!glReady || gl.isContextLost()) return;
  const q = QUALITY[state.quality];
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = Math.max(1, Math.round(canvas.clientWidth * dpr * q.scale));
  const Hc = Math.max(1, Math.round(canvas.clientHeight * dpr * q.scale));
  if (canvas.width !== W || canvas.height !== Hc) { canvas.width = W; canvas.height = Hc; }
  // a preview costs about 20 ms: its share of the pixels follows the last full frame's time
  const ps = preview ? Math.min(1, Math.max(0.3, Math.sqrt(30 / Math.max(lastFullMs, 1)))) : 1;
  const small = ps < 0.95;
  const w = small ? Math.max(1, Math.round(W * ps)) : W;
  const hpx = small ? Math.max(1, Math.round(Hc * ps)) : Hc;
  const t = target(small ? 'preview' : 'full', w, hpx);
  gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
  gl.viewport(0, 0, w, hpx);
  job = null;
  if (state.two) startFrameTwo(w, hpx, q);
  else if (typedOn()) startFrameSph(w, hpx, q);
  else startFrameKerr(w, hpx, q);
  if (job) Object.assign(job, { target: t, preview: small });
}
function startFrameKerr(w, hpx, q) {
  gl.useProgram(progs.kerr.prog);
  U = progs.kerr.u;
  const P = physics();
  const { h, H } = P;
  // the camera: where it is (ingoing azimuth φ̃) and its 4-velocity; its frame works inside the horizon too
  let pos, u;
  if (falling() && state.camGd.in) {
    const g = state.camGd;
    pos = [g.y[1], g.y[2], g.y[3]];
    u = K.velocityIn(h, g);
  } else {
    const z = K.zamo(h, state.rM, state.th);
    if (!z) return;
    pos = [state.rM, state.th, state.ph + K.phiShift(h, state.rM)];
    const orb = orbiting() ? K.orbiter(h, state.rM) : null;
    u = orb ? [orb.circ.ut, 0, 0, orb.circ.ut * orb.circ.Omega] : z.u;
  }
  const F = K.cameraFrameIn(h, pos[0], pos[1], u);
  const Xi = 1 + (h.Lambda * h.a * h.a) / 3;
  const rEsc = Math.min(Math.max(1.5 * Math.abs(pos[0]), 60), H.cosmo !== null ? 0.9 * H.cosmo : Infinity);
  const rCap = H.outer !== null ? H.outer * (1 + 1e-3) + 1e-4 : 0;
  gl.uniform2f(U.uRes, w, hpx);
  gl.uniform1f(U.uTanFov, tanFov);
  gl.uniform1f(U.uPix, (2 * tanFov) / Math.min(w, hpx));
  gl.uniform1i(U.uSky, state.grid ? 1 : 0);
  gl.uniform4f(U.uHole, h.a, h.Q, h.Lambda, Xi);
  gl.uniform4f(U.uHor, H.outer ?? 0, H.cosmo ?? 0, rEsc, rCap);
  gl.uniform3f(U.uCam, pos[0], pos[1], pos[2]);
  gl.uniform4f(U.uU, F.u[0], F.u[1], F.u[2], F.u[3]);
  gl.uniform4f(U.uE1, F.e1[0], F.e1[1], F.e1[2], F.e1[3]);
  gl.uniform4f(U.uE2, F.e2[0], F.e2[1], F.e2[2], F.e2[3]);
  gl.uniform4f(U.uE3, F.e3[0], F.e3[1], F.e3[2], F.e3[3]);
  gl.uniform1f(U.uPhiEsc, K.phiShift(h, rEsc));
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
  gl.uniform1f(U.uBeam, state.beam && h.Lambda === 0 ? 1 : 0);
  gl.uniform3f(U.uStars, state.starDensity, state.starBright, state.band ? 1 : 0);
  job = { y: 0, w, h: hpx, started: performance.now() };
}

// ---------------------------------------------------------------- the free-fall camera
// "Fall" puts the camera on a geodesic of the current spacetime (Kerr–Newman–de Sitter or a typed
// metric): let go at rest here, dropped from rest far away (E = 1, L = 0: a raindrop), or launched
// with any speed and direction relative to the hovering observer there (the arrow on the map).
// It is the same launchGeodesic / advanceGeodesic as the test particles, so the camera is a test
// particle; its view is boosted by its velocity relative to the hovering observer it passes.
/** Why the camera can't fall here (null: it can). */
function fallBlocked() {
  if (state.two) return 'Falling is for one hole (turn the second mass off).';
  return null;
}
const falling = () => state.camMode === 'fall' && !fallBlocked() && !!state.camGd;
/** the falling camera is inside the event horizon, where no observer can hover and far-away time does not reach */
const camInside = () => { if (!falling() || !state.camGd.in) return false; const o = physics().H.outer; return o !== null && state.camGd.y[1] < o; };
/** a black-hole (Kerr–Newman–de Sitter) geodesic in ingoing coordinates, for the camera: it falls through the horizon */
function ingoing(P, g) {
  const gi = K.toIngoing(P.h, g);
  gi.in = true;
  state.fallPh0 = K.phiShift(P.h, g.y[1]); // the map shows φ̃ − this: φ at the start, and no endless winding near the horizon
  return gi;
}
/** Why the camera can't orbit here (null: it can). */
function orbitBlocked() {
  if (state.two) return 'Orbiting is for one hole (turn the second mass off).';
  if (physics().photon === null) return 'There are no circular orbits round this object.';
  return null;
}
const orbiting = () => state.camMode === 'orbit' && !orbitBlocked() && !!GR().orbiter(physics().h, state.rM);
function setCamMode(mode) {
  if (mode === 'fall') { startFall(); commit('camMode'); return; }
  if (state.lookAuto) { state.lookAuto = false; state.lookAim = null; state.lookYaw = state.lookPitch = 0; syncLook(); }
  if (mode === 'orbit') {
    if (orbitBlocked()) { syncAll(); return; }
    state.camMode = 'orbit';
    const P = physics();
    // start on a stable orbit if the camera is inside the ISCO
    if (P.isco !== null && state.rM < P.isco) state.rM = P.isco * 1.2;
    clampCamera();
  } else state.camMode = 'hover';
  state.camGd = null;
  syncAll();
  commit('camMode');
}
/** Where a fall in a typed metric stops: just outside the horizon (where its tracer's coordinates
 * still hold), or near a naked singularity's core. null: nowhere (a wormhole). A black hole's camera
 * falls through the horizon instead (ingoing coordinates; see fallStep). */
function fallStop() {
  const P = physics();
  const o = P.H.outer;
  if (o !== null) return Math.max(o * 1.02, o + 0.02);
  if (typedOn()) return P.h.twoSided ? null : P.h.rMin * 1.02;
  return 0.3;
}
/** The fall's velocity at launch, relative to the hovering observer: [speed, direction] or a reason. */
function launchVelocity(P) {
  const r = state.rM;
  const z = P.G.zamo(P.h, r, state.th);
  if (!z) return 'no observer can be at rest here';
  const sideIn = r < 0 ? 1 : -1; // inward: towards the centre, or the throat from its far side
  if (state.fallStart === 'far') {
    const Afar = typedOn() ? P.h.Afar : P.h.Lambda === 0 ? 1 : null;
    if (!Afar) return 'Dropping "from rest far away" needs a spacetime that is still far away (no Λ, no cosmological horizon). Let go at rest here instead.';
    const v2 = 1 - (z.alpha * z.alpha) / Afar;
    if (v2 < 0) return 'Nothing dropped from far away gets here: gravity pushes outward. Let go at rest here instead.';
    return [Math.sqrt(v2), [sideIn, 0, 0]];
  }
  if (state.fallStart === 'launch') return [Math.min(Math.max(state.fallV, 0), 0.999), [Math.cos(state.fallAng) * -sideIn, 0, Math.sin(state.fallAng)]];
  return [0, [sideIn, 0, 0]];
}
/** Put the camera on its geodesic from where it is now ('' or why not). */
function launchCamera() {
  const P = physics();
  if (typedOn()) state.th = HALF_PI; // typed metrics: geodesics in the equatorial plane
  const lv = launchVelocity(P);
  if (typeof lv === 'string') return lv;
  const gd = P.G.launchGeodesic(P.h, state.rM, state.th, state.ph, lv[1], lv[0]);
  if (!gd) return 'the camera cannot start here';
  state.camGd = typedOn() ? gd : ingoing(P, gd);
  state.fallFrom = { r: state.rM, th: state.th, ph: state.ph };
  state.fallEnded = false;
  state.fallEnd = '';
  state.torn = null;
  state.frag = null;
  return '';
}
/** The fall's plan: its proper time (M) to the end (or a few times its starting distance away, or
 * a few orbits), the proper time at which it crosses the horizon (null: it doesn't) and how it ends. */
function fallDuration() {
  const P = physics();
  const c = { ...state.camGd, y: state.camGd.y.slice() };
  if (c.in) {
    const r0 = Math.abs(c.y[1]), far = Math.max(4 * r0, 60), tMax = Math.max(200, 6 * r0 ** 1.5);
    const o = P.H.outer;
    const step = Math.max(0.02, Math.min(5, r0 / 60));
    let tauH = null;
    for (let i = 0; i < 6000 && c.end === 'free' && c.tau < tMax && Math.abs(c.y[1]) < far; i++) {
      K.advanceProper(P.h, c, step, { rEscape: 2e5, sigmaStop: SING_STOP ** 2 });
      if (tauH === null && o !== null && c.y[1] < o) tauH = c.tau;
    }
    return { tau: c.tau, tauH, end: c.end };
  }
  const stop = fallStop();
  // a camera flying off (or through a throat) is timed to a few times its starting distance
  const far = Math.max(4 * Math.abs(c.y[1]), 60);
  for (let t = 0, i = 0; i < 240 && c.end === 'free' && t < 3000; i++, t += 12.5) {
    P.G.advanceGeodesic(P.h, c, 12.5, { maxSteps: 4000, rEscape: 2e5 });
    if ((stop !== null && c.y[1] < stop) || Math.abs(c.y[1]) > far) break;
  }
  return { tau: c.tau, tauH: null, end: c.end };
}
const SING_STOP = 1e-3; // the fall ends this close (in M) to a central singularity: r = 0, the end of its time
function startFall() {
  beginFall();
  syncAll();
}
/** a fall setting changed: start the fall again from where it started, with the new setting */
function relaunchFall() {
  if (state.camMode === 'fall' && state.fallFrom) Object.assign(state, { rM: state.fallFrom.r, th: state.fallFrom.th, ph: state.fallFrom.ph });
  beginFall();
  syncAll();
  return fallMsg;
}
let fallMsg = '';
function beginFall() {
  if (fallBlocked()) { state.camMode = 'hover'; return; }
  const why = launchCamera();
  fallMsg = why;
  if (why) { state.camMode = 'hover'; state.camGd = null; return; }
  state.camMode = 'fall';
  // a fall again starts looking at the hole, if the last one turned the view by itself
  if (state.lookAuto) { state.lookAuto = false; state.lookAim = null; state.lookYaw = state.lookPitch = 0; syncLook(); }
  // an untouched view follows the dark round the hole as it grows (see trackDark)
  state.lookAuto = !!(state.camGd && state.camGd.in) && Math.hypot(state.lookYaw, state.lookPitch) < 1e-3;
  darkT = 0;
  // run on the camera's own clock: about eight seconds to the horizon (ten if it never gets
  // there), then slowed so the last stretch inside takes about six (see fallStep)
  const plan = fallDuration();
  state.fallPlan = plan;
  state.fallAuto = true;
  const tauS = ((plan.tauH ?? plan.tau) * Mm()) / consts().c;
  state.driver = 'camera';
  state.speedLog = speedFor(tauS, plan.tauH !== null ? 8 : 10);
  state.playing = true;
}
const speedFor = (tauS, secs) => Math.min(3, Math.max(-9, Math.log10(Math.max(tauS, 1e-15) / secs)));
/** Let the camera fall on by dTauM of its own time (a black hole: ingoing coordinates, through the
 * horizon), or by dtM of far-away time (a typed metric, which stops outside the horizon). In M. */
function fallStep(dtM, dTauM) {
  const P = physics();
  const gd = state.camGd;
  if (gd && gd.in) {
    if (state.fallEnded || state.camHeld || !(dTauM > 0)) return;
    const o = P.H.outer;
    const wasOut = o === null || gd.y[1] >= o;
    // in steps short against the tidal time 1/√(tide), so the pieces of a torn camera follow
    const opts = { rEscape: 2e5, sigmaStop: SING_STOP ** 2 };
    let left = dTauM;
    for (let n = 0; n < 400 && left > 0 && gd.end === 'free'; n++) {
      const t = K.tides(P.h, gd.y[1], gd.y[2]);
      const dt = Math.min(left, 0.03 / Math.sqrt(Math.abs(t.stretch) + Math.abs(t.squeeze) + 1e-12));
      K.advanceProper(P.h, gd, dt, opts);
      left -= dt;
      tideStep(t, dt, gd);
    }
    if (left > 0 && gd.end === 'free') K.advanceProper(P.h, gd, left, opts);
    if (gd.end !== 'free') { state.fallEnd = gd.end; state.fallEnded = true; state.endAt = performance.now(); syncCamera(); }
    if (wasOut && o !== null && gd.y[1] < o) {
      // across the horizon: far-away time stops meaning anything for the camera; slow down for the inside
      state.driver = 'camera';
      const plan = state.fallPlan;
      if (state.fallAuto && plan && plan.tau > gd.tau) state.speedLog = speedFor(((plan.tau - gd.tau) * Mm()) / consts().c, 6);
      syncClocks();
      syncCamera();
    }
    placeFallingCamera(gd.y[1], gd.y[2], gd.y[3] - (state.fallPh0 ?? 0));
    return;
  }
  if (!gd || state.fallEnded || state.camHeld || !(dtM > 0)) return;
  const stop = fallStop();
  const below = (g) => stop !== null && g.y[1] < stop;
  const before = { ...gd, y: gd.y.slice() };
  P.G.advanceGeodesic(P.h, gd, dtM, { maxSteps: 6000, rEscape: 2e5 });
  if (below(gd) || gd.end !== 'free') {
    // land on the stopping radius: bisect the time step
    let lo = 0, hi = dtM, best = before;
    for (let i = 0; i < 36; i++) {
      const m = (lo + hi) / 2;
      const c = { ...before, y: before.y.slice() };
      P.G.advanceGeodesic(P.h, c, m, { maxSteps: 20000, rEscape: 2e5 });
      if (below(c) || c.end !== 'free') hi = m; else { lo = m; best = c; }
    }
    state.fallEnd = below(gd) || gd.end === 'horizon' ? (P.H.outer !== null ? 'horizon' : 'core') : gd.end;
    state.camGd = best;
    state.fallEnded = true;
  }
  const y = state.camGd.y;
  placeFallingCamera(y[1], y[2], y[3]);
}
/**
 * The tides on the camera over dτ (M) of its fall. Whole, it holds while the tidal pull across its
 * 1 m stays below its toughness; past that it is torn apart, and from then on its pieces fall
 * freely: their spacing along r follows d²ξ/dτ² = stretch·ξ and across it d²η/dτ² = −squeeze·η
 * (geodesic deviation), starting from the camera's size at rest relative to each other.
 */
function tideStep(t, dt, gd) {
  if (!state.torn) {
    const pull = (consts().c ** 2 * Math.abs(t.stretch)) / Mm() ** 2; // m/s² across 1 m
    if (pull > state.tough * 9.80665) {
      state.torn = { r: gd.y[1], tau: gd.tau, at: performance.now() };
      state.frag = { x: 1, v: 0, y: 1, w: 0 };
      syncCamera();
    }
    return;
  }
  const f = state.frag;
  f.v += t.stretch * f.x * dt;
  f.x += f.v * dt;
  f.w -= t.squeeze * f.y * dt;
  f.y += f.w * dt;
}
/** where a camera this tough is torn apart, falling straight in (Schwarzschild tides, 2M/r³): r in M */
function tearRadius() {
  return Math.cbrt((2 * consts().c ** 2) / (Mm() ** 2 * state.tough * 9.80665));
}
function placeFallingCamera(r, th, ph) {
  // past a pole: (−θ, φ) is (θ, φ + π)
  th = ((th % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  if (th > Math.PI) { th = 2 * Math.PI - th; ph += Math.PI; }
  state.rM = r;
  state.th = Math.min(Math.PI - 1e-3, Math.max(1e-3, th));
  state.ph = ph;
  // not dirty: the frame being drawn finishes first, then the next one starts from here
  fallMoved = true;
  mapDirty = true;
}
/**
 * How far from straight down (rad, towards the top of the view) the dark round the hole reaches,
 * as the falling camera sees it now: the shadow's edge outside the horizon, the edge of the dark
 * below inside it (light from there would have had to come out of the hole). Traced with the
 * shader's twin, so it holds for any spin, charge and Λ. null: not a black-hole fall.
 */
function darkEdge() {
  const g = state.camGd;
  if (!g || !g.in) return null;
  const { h, H } = physics();
  const pos = [g.y[0], g.y[1], g.y[2], g.y[3]];
  const F = K.cameraFrameIn(h, pos[1], pos[2], K.velocityIn(h, g));
  const rEsc = Math.min(Math.max(1.5 * Math.abs(pos[1]), 60), H.cosmo !== null ? 0.9 * H.cosmo : Infinity);
  const dark = (b) => {
    const end = K.traceRayIn(h, K.pixelMomentum(F, [-Math.cos(b), -Math.sin(b), 0]), pos, { rEscape: rEsc, eta: 0.05, maxSteps: 4000 }).end;
    return end !== 'sky' && end !== 'disk';
  };
  if (!dark(0)) return 0;
  let lo = 0, hi = 0.98 * Math.PI;
  if (dark(hi)) return hi;
  for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (dark(m)) lo = m; else hi = m; }
  return hi;
}
let darkT = 0; // seconds until the dark's edge is measured again
/**
 * An untouched view during a black-hole fall keeps looking at the hole, tilting up only as far as
 * it takes to keep the edge of the dark in sight (four tenths of the way up the view): the dark
 * grows until it fills most of the sky, smoothly, all the way to the end. (A sudden turn to the
 * horizontal at the horizon looked like being flung past the centre.) Dragging the view stops it.
 */
function trackDark(dtReal) {
  if (!state.lookAuto || !falling() || !state.camGd.in) return;
  darkT -= dtReal;
  if (darkT <= 0 && !state.fallEnded) {
    darkT = 0.15;
    const b = darkEdge();
    if (b !== null) state.lookAim = -Math.min(1.5, Math.max(0, b - Math.atan(0.4 * tanFov)));
  }
  if (state.lookAim === null || state.lookAim === undefined) return;
  const step = (state.lookAim - state.lookPitch) * Math.min(1, dtReal * 3);
  if (Math.abs(step) < 1e-5) return;
  state.lookPitch += step;
  syncLook();
  fallMoved = true;
}
/** the falling camera as a Boyer–Lindquist geodesic (outside the horizon), for velocities and clock rates; null inside */
function camGdBL(P = physics()) {
  const g = state.camGd;
  if (!g || !g.in) return g;
  // anywhere inside the event horizon counts as inside: below the inner horizon Boyer–Lindquist
  // coordinates formally work again, but no observer out there is any use for the camera's readings
  if (P.H.outer !== null && g.y[1] < P.H.outer) return null;
  return K.fromIngoing(P.h, g);
}
/** The falling camera's velocity relative to the hovering observer: { v, dir [r, θ, φ] } (dir[0] away from the centre or throat). */
function camVelocity() {
  if (!falling()) return null;
  const P = physics();
  const g = camGdBL(P);
  const zv = g ? P.G.zamoVelocity(P.h, g) : null;
  if (!zv) return null;
  return state.rM < 0 ? { v: zv.v, dir: [-zv.dir[0], zv.dir[1], zv.dir[2]], E: zv.E } : zv;
}
/** the camera's arrow on the map: its velocity while it falls, else the launch velocity (when selected) */
function camArrow() {
  if (state.two) return null;
  if (state.camHeld || (!falling() && state.selected === 'cam')) return { v: state.fallStart === 'launch' ? state.fallV : 0.2, ang: state.fallStart === 'launch' ? state.fallAng : Math.PI / 2, launch: true };
  const cv = camVelocity();
  if (!cv) return null;
  return { v: cv.v, ang: Math.atan2(cv.dir[2], cv.dir[0]) };
}
/** dτ/dt of the falling camera (NaN inside the horizon, where t does not reach) */
function camFallRate() {
  const d = new Float64Array(6);
  const P = physics();
  const g = camGdBL(P);
  if (!g) return NaN;
  P.G.rayDerivs(P.h, g.pt, g.pp, g.y, d);
  return 1 / d[0];
}

function syncCamera() {
  const why = fallBlocked();
  const fall = falling();
  const orb = orbiting();
  const mode = fall ? 'fall' : orb ? 'orbit' : 'hover';
  for (const b of document.querySelectorAll('#camMode button')) {
    b.setAttribute('aria-checked', String(b.dataset.c === mode));
    if (b.dataset.c === 'fall') b.disabled = !!why;
    if (b.dataset.c === 'orbit') b.disabled = !!orbitBlocked();
  }
  for (const b of document.querySelectorAll('#fallStart button')) b.setAttribute('aria-checked', String(b.dataset.f === state.fallStart));
  $('fallParams').hidden = state.fallStart !== 'launch';
  $('fallAgain').hidden = !fall;
  $('fallAgain').textContent = state.fallEnded ? `Fall again from ${fmt(state.fallFrom.r)} M` : 'Start again';
  const P = physics();
  let hint;
  if (orb) {
    const o = GR().orbiter(P.h, state.rM);
    const T = ((2 * Math.PI) / o.circ.Omega) * (Mm() / consts().c);
    hint = `Orbiting: a circular orbit in the equatorial plane, free fall with no rockets, at ${fmt(o.v, 3)} c past the hovering observers; one lap takes ${secs(T)} far away, ${secs(T / o.circ.ut)} on the camera's clock. ${P.isco !== null && state.rM < P.isco ? 'Inside the innermost stable orbit: this orbit exists but is unstable (the smallest nudge and it spirals in or flies out).' : 'A stable orbit.'} The view ahead is aberrated by the speed.`;
  } else if (why) hint = why;
  else if (!fall) hint = (fallMsg ? `${fallMsg} ` : '') + (typedOn() ? 'Hovering: the camera holds still at this distance (a static observer), firing its rockets against the pull.' : 'Hovering: the camera holds still at this distance (a zero-angular-momentum observer), so it feels a strong pull and its rockets push it outward.');
  else if (state.fallEnded) {
    const tau = secs((state.camGd.tau * Mm()) / consts().c);
    hint = {
      horizon: `Stopped just outside the horizon, at ${fmt(state.rM)} M, after ${tau} on the camera's own clock. A typed metric's view is traced in coordinates that end at its horizon, so the view stops here (the camera itself would cross without noticing anything; a black hole's camera does fall through).`,
      core: `Stopped at ${fmt(state.rM)} M, near the singular core, after ${tau} on the camera's own clock.`,
      escaped: `Flew off: past 200 000 M after ${tau} on its own clock, so the view stops.`,
      singular: P.H.outer !== null
        ? `Reached the singularity after ${tau} of the camera's own time; the view stops ${fmt(SING_STOP)} M from the centre. Inside the horizon r is a time, not a place, and r = 0 is a moment every path inside reaches, as surely as tomorrow comes. Long before it, the tides stretch anything along r and squeeze it sideways without limit (spaghettification).`
        : `Reached the singularity after ${tau} on its own clock; the view stops just before it.`,
      cauchy: `Reached the inner horizon (r₋ = ${fmt(P.H.inner)} M) after ${tau} of the camera's own time. The exact solution carries on past it (towards a ring singularity and another universe), but light falling in behind the camera piles up there infinitely blueshifted, and in any real hole that turns the inner horizon into a wall of curvature (mass inflation). Nothing past it is trusted, so the view stops.`,
      edited: 'The hole was changed while the camera was inside it: there is no hovering observer in there to carry its velocity over by. Fall again.',
    }[state.fallEnd] ?? `Stopped after ${tau}.`;
  } else if (camInside()) {
    const plan = state.fallPlan;
    const left = plan && plan.tau > state.camGd.tau ? secs(((plan.tau - state.camGd.tau) * Mm()) / consts().c) : null;
    hint = `Inside the event horizon. The camera crossed it without feeling anything, but now no rocket could hold it still: r is a time here and it can only shrink${left ? `, so it reaches ${plan.end === 'cauchy' ? 'the inner horizon' : 'the singularity'} in ${left} of its own time` : ''}. Light from outside keeps falling in after it, so the sky is still there above, squeezed and shifted, bluer towards the horizontal; straight down is dark (that light would have had to come out of the hole), and the dark grows as it falls. The view tilts up just enough to keep the dark's edge in sight; drag to look round yourself. Slowed down: the speed slider runs on the camera's own clock.`;
  } else {
    const from = { rest: 'let go at rest here', far: 'dropped from rest far away (E = 1, L = 0)', launch: `launched at ${fmt(state.fallV, 3)} c, ${fmt((state.fallAng * 180) / Math.PI, 3)}° from straight out` }[state.fallStart];
    hint = `Falling freely: ${from}, on an exact geodesic of this spacetime (the camera is a test particle; drag its arrow on the map to launch it another way). Fast past the hovering observers, the view ahead crowds forward and turns bluer and the sky behind reddens. The speed slider runs on the camera's own clock.${state.rM < 0 ? ' It is on the far side of the throat.' : ''}${!typedOn() && state.fallPlan && state.fallPlan.tauH !== null ? ' It will fall through the horizon and on inside.' : ''}`;
  }
  if (fall && state.torn && !state.fallEnded) hint = `The tides tore the camera apart at ${fmt(state.torn.r, 3)} M, where their pull across it passed ${fmt(state.tough, 3)} g (raise the toughness, or use a bigger hole, to fall further in one piece). Its pieces fall on freely, pulled apart along r and squeezed together across it; the view is cut to show them (the cut is drawn, the stretch and squeeze are computed). ${hint}`;
  $('camHint').textContent = hint;
  $('beam').checked = state.beam;
  syncFallBanner(fall);
}
/** The end of a fall, said quietly under the view once it has played out (the view itself shows it). */
function syncFallBanner(fall) {
  const end = fall && state.fallEnded ? state.fallEnd : '';
  const tau = end ? secs((state.camGd.tau * Mm()) / consts().c) : '';
  const P = physics();
  const say = {
    singular: `The end of time for the camera, ${tau} after it let go. Inside the horizon r = 0 is not a place ahead but a moment ahead, as sure as tomorrow: nothing passes through it.`,
    cauchy: `${tau} after letting go, at the inner horizon (r₋ = ${fmt(P.H.inner ?? 0)} M): everything that will ever fall into the hole arrives at once, infinitely blueshifted. Nothing past here is trusted.`,
    horizon: `Stopped just outside the horizon after ${tau}: a typed metric's view ends at its horizon.`,
    core: `Stopped near the singular core after ${tau}.`,
    escaped: `Flew off: past 200 000 M after ${tau} of its own time.`,
  }[end];
  const el = $('fallBanner');
  el.hidden = !say;
  el.classList.toggle('after', end === 'singular' || end === 'cauchy');
  if (say) $('fallBannerText').textContent = say;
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

/** A typed static spherical metric: a static camera, the ray traced in its plane (play-sph-shader.js). */
function startFrameSph(w, hpx, q) {
  const prog = sphProgram();
  if (!prog) { syncTypedBox(); return; }
  gl.useProgram(prog.prog);
  U = prog.u;
  const P = physics();
  const S = P.h, H = P.H;
  const rEsc = Math.min(Math.max(1.5 * Math.abs(state.rM), 60), H.cosmo !== null ? 0.9 * H.cosmo : Infinity);
  const rCap = H.outer !== null ? H.outer * (1 + 1e-3) + 1e-4 : 0;
  gl.uniform2f(U.uRes, w, hpx);
  gl.uniform1f(U.uTanFov, tanFov);
  gl.uniform1f(U.uPix, (2 * tanFov) / Math.min(w, hpx));
  gl.uniform1i(U.uSky, state.grid ? 1 : 0);
  gl.uniform3f(U.uCam, state.rM, state.th, state.ph);
  gl.uniform4f(U.uP, 1, S.params.Q, S.params.Lambda, S.params.k);
  gl.uniform4f(U.uHor, H.outer ?? 0, H.cosmo ?? 0, rEsc, rCap);
  gl.uniform1f(U.uEta, q.eta);
  gl.uniform1i(U.uMaxSteps, q.maxSteps);
  gl.uniform2f(U.uLook, state.lookYaw, state.lookPitch);
  gl.uniform1i(U.uDebug, state.debug ? 1 : 0);
  // starlight shift for a static camera: √(A far away / A here), on each side
  const Ac = S.f(state.rM).A;
  const sh = (Af) => (Af ? Math.sqrt(Af / Ac) : 1);
  gl.uniform3f(U.uShift, sh(S.Afar), sh(S.AfarOther), state.beam && S.Afar ? 1 : 0);
  gl.uniform3f(U.uStars, state.starDensity, state.starBright, state.band ? 1 : 0);
  const diskOn = state.disk && P.isco !== null;
  gl.uniform1i(U.uDisk, diskOn ? 1 : 0);
  gl.uniform2f(U.uDiskR, P.isco ?? 0, P.isco !== null ? Math.min(P.isco + 14, H.cosmo !== null ? 0.8 * H.cosmo : Infinity) : 0);
  gl.uniform1f(U.uTime, ((state.t * consts().c) / Mm()) % 1e5);
  const orb = orbiting() ? S.orbiter(S, state.rM) : null;
  const cv = camVelocity();
  if (cv && cv.v > 0) gl.uniform4f(U.uVel, cv.v * cv.dir[0], cv.v * cv.dir[1], cv.v * cv.dir[2], 1 / Math.sqrt(1 - cv.v * cv.v));
  else if (orb && orb.v !== 0) gl.uniform4f(U.uVel, 0, 0, orb.v, orb.gamma);
  else gl.uniform4f(U.uVel, 0, 0, 0, 1);
  job = { y: 0, w, h: hpx, started: performance.now() };
}

/** Draw strips of the current frame for up to budgetMs (each strip waits for the GPU). */
function workFrame(budgetMs) {
  if (!job || !glReady || gl.isContextLost()) return;
  const t0 = performance.now();
  gl.bindFramebuffer(gl.FRAMEBUFFER, job.target.fb);
  gl.viewport(0, 0, job.w, job.h);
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
      const done = job;
      job = null;
      gl.disable(gl.SCISSOR_TEST);
      present(done.target);
      gl.enable(gl.SCISSOR_TEST);
      if (done.preview) needFull = true;
      else {
        lastFrameMs = lastFullMs = performance.now() - done.started;
        // a full frame slower than ~1.5 s at med/high: step down once (the user can step back up)
        if (lastFrameMs > 1500 && state.quality !== 'low' && !qualityChosen) stepDownQuality(`a frame took ${Math.round(lastFrameMs)} ms`);
        syncGpuInfo();
      }
    }
  }
  gl.disable(gl.SCISSOR_TEST);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
}
let qualityChosen = false;

function syncGpuInfo() {
  const el = $('gpuInfo');
  if (!el) return;
  el.textContent = `GPU: ${renderer || 'unknown'} · last frame ${Math.round(lastFrameMs)} ms at ${state.quality} quality${lostCount ? ` · view dropped ${lostCount}×` : ''}${gpuNote ? ` · ${gpuNote}` : ''}`;
}

/** For tests: draw a whole frame now. */
function draw() {
  startFrame(false);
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

// ---------------------------------------------------------------- shelf: every value as a slider and a typed box
const F = {};
const LOG = { toSlider: (v) => Math.log10(v), fromSlider: (x) => 10 ** x };
const DEG = 180 / Math.PI;
/** a field whose changes go through the Real guard (returned message refuses) and the undo history */
function addField(box, spec) {
  const f = field({ ...spec, done: () => commit(spec.id) });
  $(box).appendChild(f.el);
  F[spec.id] = f;
  return f;
}
/** set black-hole values, undone (with the reason) if Real mode forbids the result */
/** Change the hole. scale: distances in M are multiplied by it (a new mass keeps everything at the same distance in metres). */
function setHole(patch, scale = 1) {
  const before = snapshot();
  Object.assign(state, patch);
  return changed(before, scale !== 1 && scale > 0 && Number.isFinite(scale) ? () => rescaleScene(scale) : null);
}
/**
 * The mass changed: keep the camera and everything in the scene at the same distance in metres,
 * so a heavier hole really is bigger in the view and bends the stars more (distances are kept in
 * units of M, which grow with the mass). Moving things keep their velocity relative to the
 * hovering observer at their new place; things the horizon now swallows are lost.
 */
function rescaleScene(f) {
  const P = physics();
  state.rM *= f;
  if (state.fallFrom) state.fallFrom = { ...state.fallFrom, r: state.fallFrom.r * f };
  const lo = P.H.outer !== null ? P.H.outer * 1.01 : 0;
  state.observers = state.observers.filter((o) => {
    o.r *= f;
    return o.r > lo && (o.type !== 'orbit' || !!GR().orbiter(P.h, o.r));
  });
  for (const o of state.objs) {
    o.r0 *= f;
    if (o.trail) o.trail = o.trail.map(([r, ph]) => [r * f, ph]);
    if (!o.gd || o.gd.end !== 'free') continue;
    const zv = P.G.zamoVelocity(P.h, o.gd);
    const y = o.gd.y;
    const g = zv ? P.G.launchGeodesic(P.h, y[1] * f, y[2], y[3], zv.dir, o.kind === 'photon' ? 1 : Math.min(zv.v, 0.999)) : null;
    if (g) { g.tau = o.gd.tau; o.gd = g; } else { o.gd.end = 'horizon'; o.dead = 'the horizon grew past it'; }
  }
  if (state.two) state.d2 = Math.min(200, Math.max(state.d2 * f, D_MERGE)); // the pair keeps its separation in metres too, within the slider's range
  mapDirty = true;
}

// ---------------------------------------------------------------- Add a metric
/** a catalogue metric by id: its expressions and its k */
function pickMetric(id) {
  const c = SPH_CATALOGUE.find((x) => x.id === id);
  if (!c) return;
  state.typed = { id: c.id, A: c.A, B: c.B, C: c.C };
  state.kT = c.k;
  state.space = 'typed';
}
function setSpace(space) {
  if (space === state.space && !(space === 'typed' && state.two)) return;
  const before = snapshot();
  const wasTwo = state.two;
  if (space === 'typed') state.two = false;
  state.space = space;
  const msg = changed(before);
  if (msg) state.two = wasTwo;
  sceneMap.fit();
  commit('space');
}
function syncTypedBox() {
  const on = state.space === 'typed';
  for (const b of document.querySelectorAll('#spaceMode button')) b.setAttribute('aria-checked', String(b.dataset.s === (on && !state.two ? 'typed' : 'kerr')));
  $('typedBox').hidden = !on || state.two;
  $('holeSub').textContent = on && !state.two ? 'scale, charge and Λ for the typed metric' : 'Kerr–Newman–de Sitter';
  if (!on) return;
  $('metricSel').value = SPH_CATALOGUE.some((c) => c.id === state.typed.id) ? state.typed.id : 'custom';
  const c = SPH_CATALOGUE.find((x) => x.id === state.typed.id);
  const edited = !c || c.A !== state.typed.A || c.B !== state.typed.B || c.C !== state.typed.C;
  $('metricAbout').textContent = edited ? 'Your own metric. Lengths are in units of M; Q is the charge slider (Q/M), Lambda is ΛM².' : c.about;
  for (const k of ['A', 'B', 'C']) { const i = $(`m${k}`); if (document.activeElement !== i && !i.dataset.dirty) i.value = state.typed[k]; }
  $('metricErr').textContent = typedMsg || sphError;
}
let typedMsg = ''; // why the last typed metric was refused ('' if it was used)
/** read the A, B, C boxes; '' if applied, else why not */
function applyTypedInputs() {
  const t = { id: 'custom', A: $('mA').value.trim(), B: $('mB').value.trim(), C: $('mC').value.trim() };
  const c = SPH_CATALOGUE.find((x) => x.A === t.A && x.B === t.B && x.C === t.C);
  if (c) t.id = c.id;
  try {
    sphGlsl(t);
    const S = makeSph(t, { Q: state.q, Lambda: hole().Lambda, k: state.kT });
    if (!S.H.outer && !S.twoSided && !(S.rMin < 1e4)) return 'No region where A, B and C are all positive: nowhere to put the camera.';
  } catch (e) {
    return e.message;
  }
  for (const k of ['A', 'B', 'C']) delete $(`m${k}`).dataset.dirty;
  const before = snapshot();
  state.typed = t;
  state.space = 'typed';
  state.two = false;
  const msg = changed(before);
  if (!msg) { sceneMap.fit(); commit('metric'); }
  return msg;
}

function buildFields() {
  addField('params', {
    id: 'massSun', label: 'Mass', unit: 'M☉', min: 0, max: 10, step: 0.01, ...LOG, lo: 1e-3, hi: 1e12,
    // the camera and the scene keep their distance in metres, so the hole grows in the view
    get: () => state.massSun, set: (v) => setHole({ massSun: v }, state.massSun / v),
    show: () => `M = ${km(Mm())}`,
    help: 'From one sun (a stellar black hole) to ten billion (the biggest quasars). Type any value.',
  });
  addField('params', {
    id: 'chi', label: 'Spin χ = a/M', min: -1.2, max: 1.2, step: 0.001, lo: -3, hi: 3,
    get: () => state.chi, set: (v) => setHole({ chi: v }),
    help: 'Negative spins the hole against the disk. |χ| > 1 with no charge has no horizon.',
  });
  addField('params', {
    id: 'q', label: 'Charge Q/M', min: 0, max: 1.5, step: 0.001, lo: 0, hi: 3,
    get: () => state.q, set: (v) => setHole({ q: v }),
    help: 'Geometric (Gaussian) charge. a² + Q² > M² has no horizon.',
  });
  addField('params', {
    id: 'lamM2', label: 'Cosmological constant ΛM²', min: 0, max: 1, step: 0.001, lo: 0, hi: 0.2,
    toSlider: (v) => (v > 0 ? Math.max(0, 1 + Math.log10(v / 0.12) / 8) : 0),
    fromSlider: (x) => (x <= 0.001 ? 0 : 0.12 * 10 ** (-8 * (1 - x))),
    get: () => (state.lamMode === 'custom' ? state.lamM2 : state.lamMode === 'observed' ? lambdaSI() * Mm() ** 2 : 0),
    set: (v) => setHole(v === 0 ? { lamMode: 'none' } : { lamMode: 'custom', lamM2: v }),
    show: () => (state.lamMode === 'none' ? 'none' : `Λ = ${fmt(lambdaSI())} m⁻²`),
    help: 'Real: none or the observed value (tick below). What-if: exaggerate it until the cosmological horizon closes in.',
  });
  addField('typedParams', {
    id: 'kT', label: 'Parameter k', min: -5, max: 10, step: 0.001, lo: -1e3, hi: 1e3,
    get: () => state.kT, set: (v) => setHole({ kT: v }),
    help: 'The metric\'s own parameter (what it means is in the note above; lengths are in M).',
  });
  // constants: live in What-if (the field equation at the top still offers preview-then-apply)
  addField('constParams', {
    id: 'cF', label: 'Speed of light c', unit: '× real', min: -3, max: 3, step: 0.01, ...LOG, lo: 1e-3, hi: 1e3,
    get: () => state.constants.c / C.CODATA.c, set: (v) => setConstants({ ...state.constants, c: C.CODATA.c * v }),
    show: () => `${fmt(state.constants.c)} m/s`,
  });
  addField('constParams', {
    id: 'gF', label: 'Gravitational constant G', unit: '× real', min: -3, max: 3, step: 0.01, ...LOG, lo: 1e-3, hi: 1e3,
    get: () => state.constants.G / C.CODATA.G, set: (v) => setConstants({ ...state.constants, G: C.CODATA.G * v }),
    show: () => fmt(state.constants.G),
    help: 'The camera keeps its distance in metres, so the hole (M = GM/c²) grows or shrinks round it.',
  });
  addField('twoParams', {
    id: 'q2', label: 'Mass ratio M₂/M₁', min: 0.05, max: 1, step: 0.01, lo: 0.05, hi: 1,
    get: () => state.q2, set: (v) => { state.q2 = v; clampCamera(); syncAll(); },
    show: () => `${fmt(state.massSun / (1 + state.q2))} + ${fmt((state.massSun * state.q2) / (1 + state.q2))} M☉`,
    help: 'The mass above is the total. Both holes are non-spinning and uncharged.',
  });
  addField('twoParams', {
    id: 'd2', label: 'Separation', unit: 'M', min: Math.log10(D_MERGE), max: 2.3, step: 0.001, ...LOG, lo: D_MERGE, hi: 200,
    get: () => state.d2, set: (v) => { state.d2 = Math.max(D_MERGE, v); state.merged = false; clampCamera(); syncAll(); },
    show: () => `${km(state.d2 * Mm())}${state.merged ? ' · stopped: merger' : ''}`,
    help: 'Centre to centre, in units of the total mass M. Or drag the small hole on the map.',
  });
  addField('camParams', {
    id: 'rM', label: 'Distance r', unit: 'M', min: Math.log10(0.3), max: Math.log10(2e5), step: 0.001, ...LOG, lo: 0.1, hi: 2e5,
    get: () => Math.abs(state.rM),
    set: (v) => { state.rM = state.rM < 0 ? -v : v; clampCamera(); if (state.camMode === 'fall') launchCamera(); syncAll(); },
    show: () => km(state.rM * Mm()),
    help: 'Boyer–Lindquist r from the centre. Or scroll on the view, or drag the camera on the map.',
  });
  addField('camParams', {
    id: 'tough', label: 'Camera toughness', unit: 'g', min: 0, max: 18, step: 0.01, ...LOG, lo: 1, hi: 1e18,
    get: () => state.tough, set: (v) => { state.tough = v; if (state.camMode === 'fall' && !state.fallEnded) relaunchFall(); else syncAll(); },
    show: () => {
      const rb = tearRadius(), o = physics().H.outer;
      return `torn apart about ${fmt(rb, 3)} M (${km(rb * Mm())}) from the centre${o !== null ? (rb > o ? ', outside the horizon' : ', inside the horizon') : ''}`;
    },
    help: 'The tidal pull across its 1 m it survives, in g (Earth gravities): about 10 000 for a sturdy instrument, 50 000 for a solid steel bar. Tides grow as 1/r³, so a small hole tears it apart long before the horizon and a giant one (Sgr A*, M87*) lets it fall in whole.',
  });
  addField('fallParams', {
    id: 'fallV', label: 'Launch speed', unit: 'c', min: 0, max: 0.999, step: 0.001, lo: 0, hi: 0.999,
    get: () => state.fallV, set: (v) => { state.fallV = v; state.fallStart = 'launch'; relaunchFall(); },
    help: 'Relative to the observer hovering where the fall starts.',
  });
  addField('fallParams', {
    id: 'fallAng', label: 'Launch direction', unit: '°', min: 0, max: 180, step: 0.5, lo: -180, hi: 180,
    get: () => (state.fallAng * 180) / Math.PI, set: (v) => { state.fallAng = (v * Math.PI) / 180; state.fallStart = 'launch'; relaunchFall(); },
    help: '0 straight out, 90 sideways with the spin (east), 180 straight in; negative goes against the spin. Or drag the camera\'s arrow on the map.',
  });
  addField('camParams', {
    id: 'lat', label: 'Latitude', unit: '°', min: -88.8, max: 88.8, step: 0.1,
    get: () => 90 - state.th * DEG,
    set: (v) => { if (state.camMode === 'orbit') return 'An orbiting camera stays in the equatorial plane (latitude 0).'; if (typedOn() && state.camMode === 'fall') return 'With a typed metric the falling camera stays in the equatorial plane.'; state.th = (90 - v) / DEG; clampCamera(); if (state.camMode === 'fall') launchCamera(); syncAll(); },
    help: '0 is the equatorial plane (edge-on to the disk), ±90 the spin axis.',
  });
  addField('camParams', {
    id: 'lon', label: 'Longitude φ', unit: '°', min: 0, max: 360, step: 0.1,
    get: () => (((state.ph * DEG) % 360) + 360) % 360,
    set: (v) => { state.ph = v / DEG; if (state.camMode === 'fall') launchCamera(); syncAll(); },
  });
  addField('camParams', {
    id: 'fov', label: 'Field of view', unit: '°', min: 20, max: 140, step: 1,
    get: () => state.fovDeg, set: (v) => { state.fovDeg = v; syncAll(); },
    help: 'Across the shorter side of the screen.',
  });
  addField('camParams', {
    id: 'yaw', label: 'Look left / right', unit: '°', min: -180, max: 180, step: 0.5,
    get: () => state.lookYaw * DEG, set: (v) => { state.lookYaw = v / DEG; state.lookAuto = false; state.lookAim = null; syncAll(); },
  });
  addField('camParams', {
    id: 'pitch', label: 'Look up / down', unit: '°', min: -86, max: 86, step: 0.5,
    get: () => -state.lookPitch * DEG, set: (v) => { state.lookPitch = -v / DEG; state.lookAuto = false; state.lookAim = null; syncAll(); },
    help: 'Turning the camera without moving it; 0, 0 looks at the hole.',
  });
  addField('skyParams', {
    id: 'stars', label: 'Star density', unit: '×', min: 0, max: 4, step: 0.05, lo: 0, hi: 4,
    get: () => state.starDensity, set: (v) => { state.starDensity = v; syncAll(); },
  });
  addField('skyParams', {
    id: 'bright', label: 'Star brightness', unit: '×', min: -1.5, max: 1.5, step: 0.01, ...LOG, lo: 0.03, hi: 30,
    get: () => state.starBright, set: (v) => { state.starBright = v; syncAll(); },
    help: 'Only how they are drawn: lensing and the blueshift still multiply it.',
  });
  addField('timeParams', {
    id: 'speed', label: 'Speed', unit: 's per s', min: -6, max: 3, step: 0.01, ...LOG, lo: 1e-9, hi: 1e6,
    get: () => 10 ** state.speedLog, set: (v) => { state.speedLog = Math.log10(v); syncClocks(); },
    show: () => `on the ${state.driver === 'global' ? 'far-away' : state.driver === 'camera' ? "camera's" : "gas's"} clock`,
    help: 'Seconds of the chosen clock per real second (pick the clock in the time bar). Space pauses.',
  });
}

function setConstants(next) {
  if (state.mode === 'real' && !C.isCodata(next)) return 'Real mode keeps the measured constants: switch to What-if to change them.';
  const rNow = state.rM * Mm(state.constants);
  state.constants = { c: next.c, G: next.G, Lambda: 0 };
  state.rM = rNow / Mm(state.constants);
  clampCamera();
  syncAll();
  return '';
}

function syncParams() {
  for (const f of Object.values(F)) f.sync();
  const real = state.mode === 'real';
  F.lamM2.setLocked(real || state.two, real ? 'Real mode: no Λ or the observed one (tick below). What-if allows any.' : 'Off with two holes');
  F.cF.setLocked(real, 'What-if only');
  F.gF.setLocked(real, 'What-if only');
  $('constNote').textContent = real ? 'What-if only: switch at the top' : 'live: the camera keeps its distance in metres';
  for (const id of ['chi', 'q']) F[id].setLocked(state.two, 'Off with two holes: both are Schwarzschild');
  if (typedOn()) F.chi.setLocked(true, 'A typed metric here is static and round: no spin');
  syncTypedBox();
  F.lat.setLocked(state.camMode === 'orbit' && orbiting(), 'An orbiting camera stays in the equatorial plane');
  $('lamObs').checked = state.lamMode === 'observed';
  $('lamObs').disabled = state.two;
  $('disk').disabled = state.two;
  $('twoOn').checked = state.two;
  $('twoParams').hidden = !state.two;
  $('inspRow').hidden = !state.two;
  $('twoNote').hidden = !state.two;
  $('inspiral').checked = state.inspiral;
  $('disk').checked = state.disk;
  $('grid').checked = state.grid;
  $('band').checked = state.band;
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
  if (typedOn()) return typedValidity(k);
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

const sphMetrics = new Map();
/** the typed metric for the curvature pipeline (core/metric.ts), M = 1 */
function typedCompiled() {
  const spec = sphSpec(state.typed);
  const key = JSON.stringify(spec);
  let m = sphMetrics.get(key);
  if (!m) {
    m = C.compileMetric(spec);
    sphMetrics.set(key, m);
    if (sphMetrics.size > 20) sphMetrics.delete(sphMetrics.keys().next().value);
  }
  return m;
}
const typedParams = () => ({ M: 1, Q: state.q, Lambda: hole().Lambda, k: state.kT });
/** Real or What-if for a typed metric: the energy conditions at sample points outside any horizon */
function typedValidity(k) {
  const key = JSON.stringify(['T', state.typed, typedParams(), k, state.lamMode]);
  if (validityCache.key === key) return validityCache.v;
  const S = physics().h;
  const H = S.H;
  const r0 = H.outer ?? Math.max(S.rMin, S.twoSided ? 0.5 : 1);
  const pts = [];
  for (const f of S.twoSided ? [0.02, 0.3, 1, 3, 8] : [1.6, 2.5, 5, 12]) for (const th of [0.5, 1.1]) {
    const r = S.twoSided ? f * Math.max(S.params.k, 1) : f * r0;
    if (H.cosmo === null || r < 0.9 * H.cosmo) pts.push([0, r, th, 0.3]);
  }
  if (S.twoSided) pts.push([0, S.throat, 1.1, 0.3]);
  const p = typedParams();
  const reasons = [];
  if (H.outer === null && !S.twoSided) reasons.push('no horizon: a naked singularity');
  // Λ is judged from the slider (the pipeline runs in units of M, where no value is "the observed one")
  if (state.lamMode === 'custom') reasons.push('Λ is not 0 or the observed value');
  let v;
  try {
    v = C.validity(typedCompiled(), pts, p, k, p.Lambda, 'static', reasons);
    v.reasons = v.reasons.filter((x) => !x.startsWith('Λ is not 0') || state.lamMode === 'custom');
    v.reasons = [...new Set(v.reasons)];
    v.mode = v.reasons.length ? 'whatif' : 'real';
  } catch (e) {
    v = { mode: 'whatif', reasons: [`the metric cannot be checked: ${e.message}`], sampled: 0 };
  }
  validityCache = { key, v };
  return v;
}

const snapshot = () => ({ massSun: state.massSun, chi: state.chi, q: state.q, lamMode: state.lamMode, lamM2: state.lamM2, space: state.space, typed: { ...state.typed }, kT: state.kT });

function guardMsg(text) {
  const el = $('guardMsg');
  el.textContent = text || '';
  el.hidden = !text;
}

/** After a change: in Real mode undo anything that leaves Real, and say why. */
function changed(before, then = null) {
  if (state.mode === 'real' && before) {
    // judged against the applied constants (a preview is not a change yet)
    const v = validityNow(state.constants);
    if (v.mode !== 'real') {
      Object.assign(state, before);
      const msg = `Real mode: that would break ${v.reasons.join('; ')}. Switch to What-if to go there.`;
      guardMsg(msg);
      syncAll();
      return msg;
    }
  }
  guardMsg('');
  if (then) then();
  clampCamera();
  if (state.camMode === 'fall') carryCamera();
  syncAll();
  return '';
}
/** The spacetime changed under a falling camera: go on from where it is with the same velocity
 * relative to the hovering observer there (as the test particles do). */
function carryCamera() {
  const old = derivedPrev;
  const P = physics();
  derivedPrev = P;
  const prev = state.camGd;
  if (!prev) return;
  // the old path as Boyer–Lindquist (a black hole's camera is kept in ingoing coordinates)
  if (prev.in && old && old.H.outer !== null && prev.y[1] < old.H.outer) {
    // inside the horizon there is no hovering observer to carry the velocity over by: the fall ends
    state.fallEnded = true;
    state.fallEnd = 'edited';
    return;
  }
  const bl = prev.in ? (old && old.G === K ? K.fromIngoing(old.h, prev) : null) : prev;
  const cv = bl && old ? old.G.zamoVelocity(old.h, bl) : null;
  if (typedOn()) state.th = HALF_PI;
  const g = cv ? P.G.launchGeodesic(P.h, state.rM, state.th, state.ph, cv.dir, Math.min(cv.v, 0.999)) : null;
  if (g) {
    g.tau = prev.tau;
    state.camGd = typedOn() ? g : ingoing(P, g);
    state.fallEnded = false;
    state.fallEnd = '';
  } else if (launchCamera()) { state.camMode = 'hover'; state.camGd = null; }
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
  commit('mode');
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
  else if (typedOn()) syncTypedReadings(k);
  else syncKerrReadings(k);
  syncBadges(k);
}

/** the typed metric's name (catalogue entry, or "your metric" once edited) */
function typedName() {
  const c = SPH_CATALOGUE.find((x) => x.id === state.typed.id);
  return c && c.A === state.typed.A && c.B === state.typed.B && c.C === state.typed.C ? c.name.replace(/ \(What-if\)| \(naked, What-if\)/, '') : 'Your metric';
}
function syncTypedReadings(k) {
  const P = physics();
  const S = P.h, H = P.H;
  const M = Mm(k);
  const tM = M / k.c;
  const L = (x) => (x === null || x === undefined ? '—' : `${fmt(x)} M · ${km(x * M)}`);
  const rows = [
    ['Metric', `${typedName()}: ds² = −A dt² + B dr² + C dΩ²`],
    ['Mass scale', `${sun(state.massSun)} · M = ${km(M)} · M/c = ${secs(tM)}`],
  ];
  const hs = S.horizonList;
  if (H.outer !== null) rows.push(['Event horizon (A = 0)', L(H.outer)]);
  if (H.inner !== null) rows.push(['Inner horizon', L(H.inner)]);
  if (H.cosmo !== null) rows.push(['Cosmological horizon', L(H.cosmo)]);
  if (!hs.length) rows.push(['Horizon', S.twoSided ? 'none: a wormhole' : 'none (naked)']);
  if (S.twoSided) rows.push(['Throat (smallest sphere)', `r = ${fmt(S.throat)}, area radius √C = ${fmt(Math.sqrt(S.f(S.throat).C))} M · ${km(Math.sqrt(S.f(S.throat).C) * M)}`]);
  for (const ps of S.photonSpheres) rows.push([ps.stable ? 'Stable light ring (C/A max)' : 'Photon sphere (C/A min)', `${S.twoSided && ps.r === S.throat ? 'at the throat' : L(ps.r)}, critical b = ${fmt(ps.b, 5)} M`]);
  if (!S.photonSpheres.length) rows.push(['Photon sphere', 'none']);
  rows.push(['ISCO (disk inner edge)', L(P.isco)]);
  if (P.gas) rows.push(['Orbit period at ISCO', secs(((2 * Math.PI) / P.gas.Omega) * tM)]);
  $('readings').innerHTML = rows.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('');

  const z = S.zamo(S, state.rM, state.th);
  const cam = [['Distance r', L(state.rM)], ['Latitude', `${fmt(90 - (state.th * 180) / Math.PI)}°`]];
  let note = '';
  if (z) {
    const q = S.f(state.rM);
    cam.push(['Area radius √C', L(Math.sqrt(q.C))]);
    if (state.rM < 0) cam.push(['Side', 'the far side of the throat (another universe)']);
    if (falling()) cam.push(...fallRows(tM));
    else if (orbiting()) {
      const o = S.orbiter(S, state.rM);
      cam.push(['Orbiting at', `${fmt(o.v, 4)} c past a static observer`]);
      cam.push(['Clock rate dτ/dt', fmt(1 / o.circ.ut, 6)]);
      cam.push(['One lap', secs(((2 * Math.PI) / o.circ.Omega) * tM)]);
    } else {
      cam.push(['Clock rate dτ/dt', fmt(z.alpha, 6)]);
      if (S.Afar) cam.push(['Its light seen far away', `×${fmt(z.alpha / Math.sqrt(S.Afar), 5)} in frequency`]);
      cam.push(['Pull felt hovering here', `${fmt((q.dA / (2 * q.A * Math.sqrt(q.B))) * (k.c * k.c) / M)} m/s²`]);
      const c = S.circular(S, state.rM);
      if (c && c.Omega > 0 && Math.abs(state.th - HALF_PI) < 0.3) cam.push(['A circular orbit here', `period ${secs(((2 * Math.PI) / c.Omega) * tM)}${P.isco !== null && state.rM < P.isco ? ' (unstable)' : ''}`]);
    }
    try {
      const r = C.analyse(typedCompiled(), [0, state.rM, state.th, state.ph], typedParams(), hole().Lambda, 'static');
      const Kr = r.curv.Kretschmann / M ** 4; // 1/M⁴ → 1/m⁴
      cam.push(['Curvature √K', `${fmt(Math.sqrt(Math.abs(Kr)))} m⁻²`]);
      cam.push(['Tidal scale, 2 m body', `${fmt(k.c * k.c * 2 * Math.sqrt(Math.abs(Kr) / 12))} m/s²`]);
      const reading = C.describe(r, (geo) => `${fmt(C.geometricToEnergyDensity(geo / (M * M), k))} J/m³`);
      note = `Matter here (from the Einstein equations, as a static observer measures it): ${reading.text} The camera is a static observer: it holds still at fixed r and θ. Tidal scale is c²·2 m·√(K/12).`;
    } catch (e) {
      note = String(e.message || e);
    }
  } else note = 'The camera is where no observer can hold still (A ≤ 0 or the metric is not regular here).';
  $('atCam').innerHTML = cam.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('');
  $('camNote').textContent = note;
  $('summary').textContent = `${typedName()} at the ${sun(state.massSun)} scale${state.q ? `, Q = ${fmt(state.q)} M` : ''}${hole().Lambda ? `, ΛM² = ${fmt(hole().Lambda)}` : ''}${/\bk\b/.test(state.typed.A + state.typed.B + state.typed.C) ? `, k = ${fmt(state.kT)}` : ''}, seen from ${km(state.rM * M)}.`;
}

/** readings rows for the falling camera */
function fallRows(tM) {
  const cv = camVelocity();
  const gd = state.camGd;
  const rows = [];
  if (cv) {
    const dirTxt = cv.v < 1e-9 ? 'at rest' : cv.dir[0] < -0.98 ? 'straight in' : cv.dir[0] > 0.98 ? 'straight out' : `${fmt((Math.atan2(Math.hypot(cv.dir[1], cv.dir[2]), cv.dir[0]) * 180) / Math.PI, 3)}° from straight out`;
    rows.push(['Falling at', `${fmt(cv.v, 4)} c past a hovering observer (${dirTxt})`]);
  }
  const rate = camFallRate();
  if (camInside()) rows.push(['Inside the horizon', 'r is a time here, not a place: it can only shrink, and no rocket could hold the camera still']);
  rows.push(['Clock rate dτ/dt', Number.isFinite(rate) ? fmt(rate, 6) : 'none: far-away time t does not reach inside the horizon']);
  rows.push(['Energy E, angular momentum L', `${fmt(-(gd.in ? gd.pv : gd.pt), 6)}, ${fmt(gd.pp, 5)} M (per unit mass, conserved)`]);
  rows.push(['Its own time since letting go', secs(gd.tau * tM)]);
  if (gd.in) {
    const t = K.tides(physics().h, gd.y[1], gd.y[2]);
    const pull = (consts().c ** 2 * Math.abs(t.stretch)) / Mm() ** 2;
    rows.push(['Tides across the camera (1 m)', `${fmt(pull / 9.80665, 3)} g (it survives ${fmt(state.tough, 3)} g)`]);
    if (state.torn) {
      const f = state.frag;
      rows.push(['Camera', `torn apart at ${fmt(state.torn.r, 4)} M (${km(state.torn.r * Mm())}), ${secs(state.torn.tau * tM)} after letting go; its pieces now ${fmt(Math.abs(f.x), 3)} m apart along r and squeezed to ${fmt(Math.abs(f.y), 3)} m across`]);
    } else rows.push(['Camera', 'whole']);
  }
  const plan = state.fallPlan;
  if (gd.in && plan && !state.fallEnded && (plan.end === 'singular' || plan.end === 'cauchy') && plan.tau > gd.tau) rows.push([plan.end === 'singular' ? 'Time left to the singularity' : 'Time left to the inner horizon', secs((plan.tau - gd.tau) * tM)]);
  return rows;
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
  if (P.ergo) rows.push(['Ergosphere (equator)', L(P.ergo)]);
  rows.push([h.a ? 'Photon orbit, with the spin' : 'Photon orbit', L(P.photon)]);
  if (P.photonRetro) rows.push(['Photon orbit, against it', L(P.photonRetro)]);
  rows.push([h.a ? 'ISCO, with the spin (disk edge)' : 'ISCO (disk inner edge)', L(P.isco)]);
  if (P.iscoRetro) rows.push(['ISCO, against it', L(P.iscoRetro)]);
  if (P.gas) rows.push(['Orbit period at ISCO', secs(((2 * Math.PI) / P.gas.Omega) * tM)]);
  if (h.Lambda === 0 && H.outer !== null) {
    // surface gravity → Hawking temperature T = ħκ/(2πck), κ = (r₊ − r₋)/(2(r₊² + a²)) in 1/M
    const kap = (H.outer - (H.inner ?? 0)) / (2 * (H.outer ** 2 + h.a ** 2));
    const T = (1.054571817e-34 * kap * k.c * k.c) / (2 * Math.PI * k.c * 1.380649e-23 * M) ;
    rows.push(['Hawking temperature', `${fmt(T)} K`]);
  }
  $('readings').innerHTML = rows.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('');

  const z = GR().zamo(h, state.rM, state.th);
  const cam = [['Distance r', L(state.rM)], ['Latitude', `${fmt(90 - (state.th * 180) / Math.PI)}°`]];
  let note = '';
  const cv = camVelocity();
  const drop = cv && cv.dir[0] < 0 && Math.hypot(cv.dir[1], cv.dir[2]) < 1e-6 ? cv : null; // straight in
  if (z) {
    // the sky straight behind the camera (looking out): g = 1/(E p_t), E = γ(1 + v), p_t = α for a radial ray
    const gBehind = drop ? Math.sqrt(1 - drop.v * drop.v) / ((1 + drop.v) * z.alpha) : 1 / z.alpha;
    if (falling()) cam.push(...fallRows(tM));
    else if (orbiting()) {
      const o = GR().orbiter(h, state.rM);
      cam.push(['Orbiting at', `${fmt(o.v, 4)} c past a hovering observer`]);
      cam.push(['Clock rate dτ/dt', fmt(1 / o.circ.ut, 6)]);
      cam.push(['One lap', secs(((2 * Math.PI) / o.circ.Omega) * tM)]);
    } else {
      cam.push(['Clock rate dτ/dt', fmt(z.alpha, 6)]);
      if (h.Lambda === 0) cam.push(['Its light seen far away', `×${fmt(z.alpha, 5)} in frequency (redshift z = ${fmt(1 / z.alpha - 1, 4)})`]);
      const c = GR().circular(h, state.rM);
      if (c && Math.abs(state.th - HALF_PI) < 0.3) cam.push(['A circular orbit here', `period ${secs(((2 * Math.PI) / c.Omega) * tM)}${P.isco !== null && state.rM < P.isco ? ' (unstable)' : ''}`]);
    }
    if (h.Lambda === 0 && !orbiting() && (!falling() || drop || !cv || cv.v === 0)) cam.push(['Sky behind you', `light ×${fmt(gBehind, 4)} in frequency (${gBehind >= 1 ? 'bluer' : 'redder'}), ×${fmt(gBehind ** 4, 3)} brighter`]);
    cam.push(['Frame dragging ω', `${fmt(z.omega / tM)} rad/s`]);
    try {
      const r = C.analyse(metric, [0, state.rM * M, state.th, state.ph], geoParams(k), lambdaSI(k), 'eulerian');
      const Kr = r.curv.Kretschmann;
      cam.push(['Curvature √K', `${fmt(Math.sqrt(Math.abs(Kr)))} m⁻²`]);
      cam.push(['Tidal scale, 2 m body', `${fmt(k.c * k.c * 2 * Math.sqrt(Math.abs(Kr) / 12))} m/s²`]);
      const reading = C.describe(r, (geo) => `${fmt(C.geometricToEnergyDensity(geo, k))} J/m³`);
      note = `Matter here: ${reading.text} ${falling() ? 'The camera is falling freely: an exact geodesic of this spacetime, the same as a test particle, with the view boosted by its velocity past the hovering observer here.' : 'The camera is a zero-angular-momentum observer (ZAMO): it hovers at fixed r and θ but is carried round by the spin at ω.'} Tidal scale is c²·2 m·√(K/12), exact for a non-spinning, uncharged hole.`;
    } catch (e) {
      note = String(e.message || e);
    }
  } else if (falling()) {
    cam.push(...fallRows(tM));
    note = state.fallEnded ? '' : 'The camera is inside the event horizon, falling freely on an exact geodesic (traced in ingoing coordinates, which go smoothly through the horizon). Its view is traced the same way: light from outside keeps falling in after it, so the sky stays visible above.';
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
    : typedOn()
    ? (v.mode === 'real' ? `Real (checked): the null, weak and dominant energy conditions hold at ${v.sampled} sampled points outside the horizon and the constants are the measured ones. A typed metric is only as real as its source: this check says its matter would be ordinary.` : `What-if: ${v.reasons.join('; ')}.`)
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
  const dist = Math.abs(state.rM) * M; // r < 0: the far side of a throat, as far from it as |r|
  $('distance').textContent = `Distance ${km(dist)} · ${fmt(Math.abs(state.rM))} M${state.rM < 0 ? ' (far side)' : ''}`;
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
  const z = GR().zamo(P.h, state.rM, state.th);
  const orb = orbiting() ? GR().orbiter(P.h, state.rM) : null;
  return { global: 1, camera: falling() ? camFallRate() : orb ? 1 / orb.circ.ut : z ? z.alpha : NaN, object: P.gas ? 1 / P.gas.ut : NaN };
};

function syncClocks() {
  const r = rates();
  $('clGlobal').textContent = secs(state.t);
  $('clCamera').textContent = secs(state.tauCam);
  $('clObject').textContent = Number.isFinite(r.object) ? secs(state.tauObj) : '—';
  $('objName').textContent = state.two ? 'Second hole (τ, approx.)' : physics().gas ? 'Gas at ISCO (τ)' : 'Gas (no stable orbit)';
  $('rtGlobal').textContent = '×1';
  $('rtCamera').textContent = Number.isFinite(r.camera) ? `×${fmt(r.camera, 4)}` : camInside() ? 'inside' : '';
  $('rtObject').textContent = Number.isFinite(r.object) ? `×${fmt(r.object, 4)}` : '';
  for (const el of document.querySelectorAll('.clock')) el.classList.toggle('driver', el.dataset.c === state.driver);
  for (const b of document.querySelectorAll('#driver button')) b.setAttribute('aria-checked', String(b.dataset.d === state.driver));
  $('playBtn').textContent = state.playing ? '❚❚' : '▶';
  const per = 10 ** state.speedLog;
  $('speedLbl').textContent = `${secs(per)} per s (${state.driver === 'global' ? 'far' : state.driver === 'camera' ? 'camera' : 'gas'})`;
  $('speed').value = state.speedLog;
}

function advance(dtReal) {
  if (camInside()) {
    // inside the hole only the camera's own time runs on: far-away time has stopped meaning anything for it
    let dTau = 10 ** state.speedLog * dtReal;
    // the last moments in slow motion: each second shows a fixed share of the time that is left
    const plan = state.fallPlan, g = state.camGd;
    if (plan && (plan.end === 'singular' || plan.end === 'cauchy') && !state.fallEnded && plan.tau > g.tau) {
      const leftS = ((plan.tau - g.tau) * Mm()) / consts().c;
      const floor = (2 * dtReal * SING_STOP ** 1.5 * Mm()) / consts().c;
      dTau = Math.min(dTau, Math.max(leftS * (1 - Math.exp(-dtReal / 0.45)), floor));
    }
    state.tauCam += dTau;
    fallStep(0, (dTau * consts().c) / Mm());
    trackDark(dtReal);
    syncFallThrottled();
    return;
  }
  const r = rates();
  const rate = r[state.driver];
  if (!Number.isFinite(rate) || rate <= 0) return;
  const dTau = 10 ** state.speedLog * dtReal;
  const dt = dTau / rate;
  state.t += dt;
  if (state.two) advanceBinary((dt * consts().c) / Mm());
  if (Number.isFinite(r.camera)) state.tauCam += dt * r.camera;
  if (Number.isFinite(r.object)) state.tauObj += dt * r.object;
  const dtM = (dt * consts().c) / Mm();
  if (falling()) {
    fallStep(dtM, dtM * r.camera);
    trackDark(dtReal);
    syncFallThrottled();
  }
  if (orbiting()) {
    state.ph += GR().orbiter(physics().h, state.rM).circ.Omega * dtM;
    fallMoved = true;
    mapDirty = true;
    syncFallThrottled();
  }
  advanceObjects(dtM);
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

// ---------------------------------------------------------------- the scene: observers, test particles, light
const COLORS = { particle: 'rgb(125,224,160)', photon: 'rgb(255,214,102)', hover: 'rgb(111,183,255)', orbit: 'rgb(200,150,255)' };
const HALF_PI = Math.PI / 2;
const objNames = { particle: 'Particle', photon: 'Light', hover: 'Hovering observer', orbit: 'Orbiting observer' };
const byId = (id) => state.observers.find((o) => o.id === id) || state.objs.find((o) => o.id === id) || null;

/** (Re)start a particle or light ray from its starting point, speed and direction (all relative to the hovering observer there). */
function launchObj(o) {
  const h = physics().h;
  o.gd = GR().launchGeodesic(h, o.r0, HALF_PI, o.ph0, [Math.cos(o.ang), 0, Math.sin(o.ang)], o.kind === 'photon' ? 1 : o.v);
  o.trail = [[o.r0, o.ph0]];
  o.dead = o.gd ? null : 'it starts inside a horizon';
  return o;
}
/** After the hole changed: carry every particle on from where it is, with the same velocity relative to the hovering observer there. */
function carryObjects(oldP, newP) {
  for (const o of state.objs) {
    if (!o.gd || o.gd.end !== 'free') continue;
    const zv = oldP.G.zamoVelocity(oldP.h, o.gd);
    if (!zv) continue;
    const ang = Math.atan2(zv.dir[2], zv.dir[0]);
    const g = newP.G.launchGeodesic(newP.h, o.gd.y[1], HALF_PI, o.gd.y[3], [Math.cos(ang), 0, Math.sin(ang)], o.kind === 'photon' ? 1 : Math.min(zv.v, 0.999));
    if (g) { g.tau = o.gd.tau; o.gd = g; } else { o.gd.end = 'horizon'; o.dead = 'the horizon grew past it'; }
  }
}
function addThing(kind, r, ph) {
  const P = physics();
  const { h, H } = P;
  if (state.two) return 'Objects need the exact one-hole spacetime: turn the second mass off.';
  if (H.outer !== null && r <= H.outer * 1.01) return 'Inside the horizon: nothing can be placed there.';
  if (H.cosmo !== null && r >= H.cosmo * 0.99) return 'Beyond the cosmological horizon.';
  const id = nextId++;
  if (kind === 'hover' || kind === 'orbit') {
    if (kind === 'orbit' && !GR().orbiter(h, r)) return `No circular orbit at ${fmt(r)} M (inside the photon orbit at ${fmt(P.photon)} M).`;
    state.observers.push({ id, type: kind, r, ph });
  } else {
    const o = GR().orbiter(h, r);
    // a particle starts on the circular orbit there if there is one, else at rest; light goes round with the spin
    const obj = { id, kind, r0: r, ph0: ph, v: kind === 'particle' ? (o ? o.v : 0) : 1, ang: HALF_PI };
    state.objs.push(launchObj(obj));
  }
  state.selected = id;
  return '';
}
function removeThing(id) {
  state.observers = state.observers.filter((o) => o.id !== id);
  state.objs = state.objs.filter((o) => o.id !== id);
  if (state.selected === id) state.selected = null;
}

function advanceObjects(dtM) {
  if (state.two || !(dtM > 0)) return;
  const h = physics().h;
  for (const o of state.observers) {
    if (o.type !== 'orbit') continue;
    const c = GR().circular(h, o.r);
    if (c) o.ph += c.Omega * dtM;
  }
  let moved = false;
  for (const o of state.objs) {
    if (!o.gd || o.gd.end !== 'free' || o.held) continue;
    GR().advanceGeodesic(h, o.gd, dtM, { maxSteps: 2500, rEscape: Math.max(3 * state.rM, 200) });
    const [r, ph] = [o.gd.y[1], o.gd.y[3]];
    const last = o.trail[o.trail.length - 1];
    if (Math.hypot(r * Math.cos(ph) - last[0] * Math.cos(last[1]), r * Math.sin(ph) - last[0] * Math.sin(last[1])) > 0.004 * Math.max(r, 1) || o.gd.end !== 'free') {
      o.trail.push([r, ph]);
      if (o.trail.length > 2400) o.trail.splice(0, o.trail.length - 2000);
    }
    if (o.gd.end !== 'free') o.dead = { horizon: 'fell through the horizon', escaped: 'flew off', singular: typedOn() ? 'hit the singularity' : 'hit the ring singularity' }[o.gd.end];
    moved = true;
  }
  if (moved || state.observers.length) mapDirty = true;
}

/** What a thing is doing now, in one line (for the list) and in rows (for the selected box). */
function thingReadings(t) {
  const P = physics();
  const { h } = P;
  const k = consts();
  const tM = Mm(k) / k.c;
  const camRate = rates().camera;
  const rows = [];
  let line = '';
  if (t.type) {
    const z = GR().zamo(h, t.r, HALF_PI);
    const c = t.type === 'orbit' ? GR().circular(h, t.r) : null;
    const rate = t.type === 'orbit' ? (c ? 1 / c.ut : NaN) : z ? z.alpha : NaN;
    line = `${fmt(t.r, 3)} M · clock ×${fmt(rate, 4)}`;
    rows.push(['Distance', `${fmt(t.r)} M · ${km(t.r * Mm(k))}`]);
    rows.push(['Clock rate dτ/dt', fmt(rate, 6)]);
    if (Number.isFinite(camRate)) rows.push(['Seen from the camera', `its clock runs ×${fmt(rate / camRate, 5)} (${rate < camRate ? 'slower' : 'faster'}); light from it arrives ${rate < camRate ? 'redder' : 'bluer'} by that factor`]);
    if (c) {
      const o = GR().orbiter(h, t.r);
      rows.push(['Speed past hovering observers', `${fmt(o.v, 4)} c`]);
      rows.push(['One lap', `${secs(((2 * Math.PI) / c.Omega) * tM)} far away, ${secs(((2 * Math.PI) / c.Omega / c.ut) * tM)} on its clock`]);
      if (P.isco !== null && t.r < P.isco) rows.push(['Stability', 'unstable: inside the innermost stable orbit']);
    }
    if (z && t.type === 'hover' && !typedOn()) rows.push(['Frame dragging', `carried round at ω = ${fmt(z.omega / tM)} rad/s`]);
    try {
      const Kr = typedOn()
        ? C.analyse(typedCompiled(), [0, t.r, HALF_PI, t.ph], typedParams(), hole().Lambda, 'static').curv.Kretschmann / Mm(k) ** 4
        : C.analyse(metric, [0, t.r * Mm(k), HALF_PI, t.ph], geoParams(k), lambdaSI(k), 'eulerian').curv.Kretschmann;
      rows.push(['Tidal stretch, 2 m body', `${fmt(k.c * k.c * 2 * Math.sqrt(Math.abs(Kr) / 12))} m/s²`]);
    } catch { /* inside a horizon */ }
    return { line, rows };
  }
  const gd = t.gd;
  if (!gd) return { line: t.dead || '—', rows: [['Status', t.dead || '—']] };
  const r = gd.y[1];
  const zv = gd.end === 'free' ? GR().zamoVelocity(h, gd) : null;
  const status = gd.end === 'free' ? 'moving' : t.dead;
  line = gd.end === 'free' ? `${fmt(r, 3)} M · ${zv ? fmt(zv.v, 3) + ' c' : ''}` : t.dead;
  rows.push(['Now at', `r = ${fmt(r)} M · ${km(r * Mm(k))}`]);
  if (zv) rows.push(['Speed past hovering observers', `${fmt(zv.v, 5)} c`]);
  rows.push(['Status', status]);
  if (t.kind === 'particle') {
    const E = -gd.pt, L = gd.pp;
    rows.push(['Energy E (per unit mass)', `${fmt(E, 6)} ${h.Lambda === 0 ? (E < 1 ? '(bound: cannot escape)' : '(unbound)') : ''}`]);
    rows.push(['Angular momentum L', `${fmt(L, 5)} M`]);
    rows.push(['Its own time τ', secs(gd.tau * tM)]);
    const d = new Float64Array(6);
    if (gd.end === 'free') { GR().rayDerivs(h, gd.pt, gd.pp, gd.y, d); rows.push(['Its clock rate dτ/dt', fmt(1 / d[0], 6)]); }
  } else {
    const b = gd.pp / -gd.pt;
    rows.push(['Impact parameter b = L/E', `${fmt(b, 5)} M`]);
    if (typedOn()) { const ps = h.photonSpheres.find((x) => !x.stable); if (ps) rows.push(['Captured if |b| below', `${fmt(ps.b, 5)} M (the photon sphere's b)`]); }
    else if (h.Lambda === 0 && h.Q === 0) rows.push(['Captured if |b| below', `${fmt(K.kerrClosed.criticalB(1, h.a), 4)} M (with the spin), ${fmt(K.kerrClosed.criticalB(1, -h.a), 4)} M (against)`]);
  }
  return { line, rows };
}

// ---------------------------------------------------------------- the map
const sceneMap = createMap($('map'), {
  scene() {
    const P = physics();
    const { h, H } = P;
    const rings = [];
    if (!state.two) {
      if (H.outer !== null) rings.push({ r: H.outer, color: '#ffb547', fill: '#000', label: 'horizon', labelAngle: 0.5 });
      if (H.inner !== null) rings.push({ r: H.inner, color: 'rgba(255,181,71,0.5)', dash: [2, 3] });
      if (P.ergo) rings.push({ r: P.ergo, color: 'rgba(255,140,90,0.7)', dash: [4, 3], label: 'ergosphere', labelAngle: 2.6 });
      if (typedOn()) {
        for (const ps of h.photonSpheres) if (ps.r > 0) rings.push({ r: ps.r, color: ps.stable ? 'rgba(255,214,102,0.45)' : 'rgba(255,214,102,0.8)', dash: ps.stable ? [3, 3] : null, label: ps.stable ? 'stable light ring' : 'photon sphere', labelAngle: -0.35 });
        if (h.twoSided) rings.push({ r: Math.max(Math.sqrt(h.f(h.throat).C) * 0.05, 0.05), color: 'rgba(255,150,90,0.9)', fill: 'rgba(255,150,90,0.25)', label: 'throat (r < 0: the far side)', labelAngle: 0.5 });
        else if (H.outer === null && h.rMin > 0.06) rings.push({ r: h.rMin, color: 'rgba(255,90,90,0.8)', fill: 'rgba(80,0,0,0.6)', label: 'singular', labelAngle: 0.5 });
      } else if (P.photon !== null) rings.push({ r: P.photon, color: 'rgba(255,214,102,0.8)', label: 'photon orbit', labelAngle: -0.35 });
      if (P.photonRetro) rings.push({ r: P.photonRetro, color: 'rgba(255,214,102,0.45)', dash: [3, 3] });
      if (P.isco !== null) rings.push({ r: P.isco, color: 'rgba(125,224,160,0.8)', label: 'ISCO', labelAngle: -1.1 });
      if (P.iscoRetro) rings.push({ r: P.iscoRetro, color: 'rgba(125,224,160,0.45)', dash: [3, 3] });
      if (H.cosmo !== null) rings.push({ r: H.cosmo, color: 'rgba(180,150,255,0.8)', label: 'cosmological horizon', labelAngle: -0.8 });
    }
    const mode = falling() ? 'fall' : orbiting() ? 'orbit' : 'hover';
    const items = [];
    if (!state.two) {
      for (const o of state.observers) items.push({ id: o.id, kind: 'observer', r: o.r, ph: o.ph, color: COLORS[o.type], label: objNames[o.type], arrow: null });
      for (const o of state.objs) {
        let r = o.r0, ph = o.ph0, arrow = { v: o.kind === 'photon' ? 1 : o.v, ang: o.ang };
        if (o.gd) {
          r = o.gd.y[1]; ph = o.gd.y[3];
          const zv = o.gd.end === 'free' ? GR().zamoVelocity(h, o.gd) : null;
          if (zv) arrow = { v: zv.v, ang: Math.atan2(zv.dir[2], zv.dir[0]) };
          else arrow = null;
        }
        // a wormhole's far side (r < 0) is drawn at |r|, marked
        const far = r < 0;
        const trail = typedOn() && h.twoSided ? o.trail.map(([tr, tp]) => [Math.abs(tr), tp]) : o.trail;
        items.push({ id: o.id, kind: o.kind, r: Math.abs(r), ph, color: COLORS[o.kind], label: objNames[o.kind] + (far ? ' (far side)' : ''), trail, arrow, dead: !!o.dead });
      }
    }
    return {
      H, rings, spin: state.two ? 0 : h.a,
      cam: { r: Math.abs(state.rM) * Math.sin(state.th), ph: state.ph, type: mode, yaw: state.lookYaw, arrow: camArrow() },
      holes: state.two ? binary().map((b) => ({ x: b.x[0], y: b.x[1], r: 2 * b.M })) : null,
      items, selected: state.selected, tool: state.tool,
      note: state.two ? 'two holes (objects need one hole)' : '',
    };
  },
  moveCam(r, ph, phase) {
    if (phase === 'start') state.selected = 'cam';
    // drag the camera: a falling camera is held, then let go from where it is dropped
    state.rM = (state.rM < 0 ? -1 : 1) * (r / Math.max(Math.sin(state.th), 0.05));
    state.ph = ph;
    clampCamera();
    if (state.camMode === 'fall') { state.camHeld = phase !== 'end'; launchCamera(); }
    syncAll();
    if (phase === 'end') commit('cam');
  },
  move(id, r, ph, phase) {
    const t = byId(id);
    if (!t) return;
    const H = physics().H;
    if (H.outer !== null) r = Math.max(r, H.outer * 1.02);
    if (H.cosmo !== null) r = Math.min(r, H.cosmo * 0.98);
    if (t.type) {
      if (t.type === 'orbit' && !GR().orbiter(physics().h, r)) r = Math.max(r, physics().photon * 1.01);
      t.r = r; t.ph = ph;
    } else {
      // pick it up with the velocity it has now (relative to the hovering observer there)
      if (phase === 'start' && t.gd && t.gd.end === 'free') {
        const zv = GR().zamoVelocity(physics().h, t.gd);
        if (zv) { t.v = t.kind === 'photon' ? 1 : Math.min(zv.v, 0.999); t.ang = Math.atan2(zv.dir[2], zv.dir[0]); }
      }
      t.held = phase !== 'end';
      t.r0 = r; t.ph0 = ph;
      launchObj(t);
    }
    mapDirty = true;
    syncObjects();
    if (phase === 'end') { commit('move'); writeHash(); }
  },
  aim(id, v, ang, phase) {
    if (id === 'cam') {
      // drag the camera's arrow: launch it from where it is with that speed and direction
      state.selected = 'cam';
      state.fallStart = 'launch';
      state.fallV = Math.min(v, 0.999);
      state.fallAng = ang;
      state.camMode = 'fall';
      state.camHeld = phase !== 'end';
      if (phase === 'end') beginFall(); else launchCamera();
      mapDirty = true;
      syncAll();
      if (phase === 'end') commit('launch');
      return;
    }
    const t = byId(id);
    if (!t || t.type) return;
    if (phase === 'start' && t.gd && t.gd.end === 'free') { t.r0 = t.gd.y[1]; t.ph0 = t.gd.y[3]; }
    t.held = phase !== 'end';
    t.ang = ang;
    if (t.kind === 'particle') t.v = Math.min(v, 0.995);
    launchObj(t);
    mapDirty = true;
    syncObjects();
    if (phase === 'end') { commit('aim'); writeHash(); }
  },
  add(tool, r, ph) {
    const msg = addThing(tool, r, ph);
    $('objMsg') && ($('objMsg').textContent = msg);
    if (!msg) { showTab('objects'); commit('add'); }
    mapDirty = true;
    syncObjects();
    writeHash();
  },
  select(id) {
    state.selected = id;
    if (id && id !== 'cam') showTab('objects');
    mapDirty = true;
    syncObjects();
  },
  moveHole(x, y, phase) {
    const M1 = 1 / (1 + state.q2);
    state.d2 = Math.min(200, Math.max(D_MERGE, Math.hypot(x, y) / M1));
    state.phase = Math.atan2(y, x);
    state.merged = false;
    clampCamera();
    syncAll();
    if (phase === 'end') commit('hole');
  },
});

// ---------------------------------------------------------------- the Objects tab
let selBuilt = null;
const selFields = [];
function syncObjects() {
  const n = state.observers.length + state.objs.length;
  $('objCount').textContent = n ? `(${n})` : '';
  for (const b of document.querySelectorAll('#tool button')) b.setAttribute('aria-checked', String(b.dataset.t === state.tool));
  const list = $('objList');
  const things = [...state.observers, ...state.objs];
  list.innerHTML = things.length ? '' : '<li class="empty">Nothing yet: pick + Particle, + Light or an observer, then click on the map.</li>';
  for (const t of things) {
    const kind = t.type || t.kind;
    const li = document.createElement('li');
    li.className = state.selected === t.id ? 'sel' : '';
    li.innerHTML = `<span class="dot${t.type ? ' sq' : ''}" style="background:${COLORS[kind]}"></span><span>${objNames[kind]} ${t.id}</span><span class="what"></span><button class="x" title="Remove">✕</button>`;
    li.querySelector('.what').textContent = thingReadings(t).line;
    li.addEventListener('click', (e) => {
      if (e.target.closest('.x')) { removeThing(t.id); commit('remove'); syncObjects(); mapDirty = true; writeHash(); return; }
      state.selected = t.id; mapDirty = true; syncObjects();
    });
    list.appendChild(li);
  }
  const sel = byId(state.selected);
  if (!sel) { $('selBox').innerHTML = ''; selBuilt = null; return; }
  if (selBuilt !== sel.id) buildSelBox(sel);
  for (const f of selFields) f.sync();
  const rd = thingReadings(sel);
  $('selRows').innerHTML = rd.rows.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('');
}
function buildSelBox(t) {
  selBuilt = t.id;
  selFields.length = 0;
  const box = $('selBox');
  const kind = t.type || t.kind;
  box.innerHTML = `<h4><span style="color:${COLORS[kind]}">■</span> ${objNames[kind]} ${t.id}</h4><div class="params" id="selParams"></div><dl class="kv" id="selRows"></dl><div class="row" id="selBtns"></div><p class="hint-sm" id="selNote"></p>`;
  const mk = (spec) => { const f = field({ ...spec, done: () => { commit(`sel-${spec.id}`); writeHash(); } }); $('selParams').appendChild(f.el); selFields.push(f); };
  const H = physics().H;
  const rLo = H.outer !== null ? H.outer * 1.02 : 0.1;
  const rHi = H.cosmo !== null ? H.cosmo * 0.98 : 1e5;
  const relaunch = () => { launchObj(t); mapDirty = true; syncObjects(); return ''; };
  if (t.type) {
    const seg = document.createElement('div');
    seg.className = 'seg small';
    seg.innerHTML = '<button data-o="hover">Hovering</button><button data-o="orbit">Orbiting</button>';
    for (const b of seg.querySelectorAll('button')) {
      b.setAttribute('aria-checked', String(b.dataset.o === t.type));
      b.addEventListener('click', () => {
        if (b.dataset.o === 'orbit' && !GR().orbiter(physics().h, t.r)) { $('selNote').textContent = `No circular orbit at ${fmt(t.r)} M.`; return; }
        t.type = b.dataset.o; selBuilt = null; mapDirty = true; syncObjects(); commit('obs-type'); writeHash();
      });
    }
    $('selParams').appendChild(seg);
    mk({ id: 'r', label: 'Distance r', unit: 'M', min: Math.log10(rLo), max: Math.log10(Math.min(rHi, 1e4)), step: 0.001, ...LOG, lo: rLo, hi: rHi,
      get: () => t.r, set: (v) => { if (t.type === 'orbit' && !GR().orbiter(physics().h, v)) return `No circular orbit at ${fmt(v)} M.`; t.r = v; mapDirty = true; return ''; } });
    mk({ id: 'ph', label: 'Longitude φ', unit: '°', min: 0, max: 360, step: 0.5, get: () => (((t.ph * DEG) % 360) + 360) % 360, set: (v) => { t.ph = v / DEG; mapDirty = true; } });
    $('selBtns').innerHTML = '<button class="btn" data-b="view">View from here</button><button class="btn" data-b="del">Remove</button>';
    $('selNote').textContent = t.type === 'hover'
      ? 'Hovers at fixed r with rockets (a zero-angular-momentum observer). Its clock rate and the shift of its light are exact for this spacetime.'
      : 'Goes round on the circular geodesic (free fall). Its clock rate and the shift of its light, averaged over a lap, are exact.';
  } else {
    mk({ id: 'r0', label: 'Start r', unit: 'M', min: Math.log10(rLo), max: Math.log10(Math.min(rHi, 1e4)), step: 0.001, ...LOG, lo: rLo, hi: rHi,
      get: () => t.r0, set: (v) => { t.r0 = v; return relaunch(); } });
    mk({ id: 'ph0', label: 'Start φ', unit: '°', min: 0, max: 360, step: 0.5, get: () => (((t.ph0 * DEG) % 360) + 360) % 360, set: (v) => { t.ph0 = v / DEG; return relaunch(); } });
    if (t.kind === 'particle') {
      mk({ id: 'v', label: 'Speed', unit: 'c', min: 0, max: 0.995, step: 0.001, lo: 0, hi: 0.9999,
        get: () => t.v, set: (v) => { t.v = v; return relaunch(); },
        help: 'Relative to the hovering observer at the start. Light speed is the limit, in What-if too.' });
    }
    mk({ id: 'ang', label: 'Direction', unit: '°', min: -180, max: 180, step: 0.5,
      get: () => t.ang * DEG, set: (v) => { t.ang = v / DEG; return relaunch(); },
      help: '0 straight out, 90 round with the spin (+φ), 180 straight in, −90 against the spin. Or drag the arrow on the map.' });
    $('selBtns').innerHTML = `<button class="btn" data-b="again">Launch again</button>${t.kind === 'particle' ? '<button class="btn" data-b="circ">Circular orbit here</button>' : ''}<button class="btn" data-b="del">Remove</button>`;
    $('selNote').textContent = t.kind === 'particle'
      ? 'A test particle: an exact geodesic of this spacetime (RK4 on Carter\'s Hamiltonian). It has no gravity of its own and gives off no waves. Changing the hole carries it on from where it is.'
      : 'A ray of light: an exact null geodesic in the equatorial plane. Rays passing inside the photon orbit\'s reach spiral in.';
  }
  $('selBtns').addEventListener('click', (e) => {
    const b = e.target.closest('[data-b]')?.dataset.b;
    if (!b) return;
    if (b === 'del') { removeThing(t.id); }
    if (b === 'again') launchObj(t);
    if (b === 'circ') {
      const r = t.gd && t.gd.end === 'free' ? t.gd.y[1] : t.r0;
      const o = GR().orbiter(physics().h, r);
      if (!o) { $('selNote').textContent = `No circular orbit at ${fmt(r)} M.`; return; }
      t.r0 = r; t.ph0 = t.gd ? t.gd.y[3] : t.ph0; t.v = o.v; t.ang = HALF_PI; launchObj(t); selBuilt = null;
    }
    if (b === 'view') {
      state.rM = t.r; state.ph = t.ph; state.th = HALF_PI; state.camMode = t.type === 'orbit' ? 'orbit' : 'hover';
      clampCamera(); syncAll();
    }
    mapDirty = true; syncObjects(); commit(`btn-${b}`); writeHash();
  });
}

function showTab(t) {
  state.inspTab = t;
  for (const b of document.querySelectorAll('#inspTabs button')) b.setAttribute('aria-selected', String(b.dataset.t === t));
  for (const sec of document.querySelectorAll('#inspector [data-pane]')) sec.hidden = sec.dataset.pane !== t;
  if (t === 'equations' && syncEquations) syncEquations();
  // on a phone the panel is a drawer: open it
  if (matchMedia('(max-width: 860px)').matches && t !== 'readings') { $('inspector').classList.add('open'); $('shelf').classList.remove('open'); }
}

// ---------------------------------------------------------------- undo / redo / reset, and presets
const SCENE_KEYS = ['tough', 'massSun', 'chi', 'q', 'lamMode', 'lamM2', 'rM', 'th', 'ph', 'disk', 'grid', 'band', 'starDensity', 'starBright', 'fovDeg', 'mode',
  'two', 'q2', 'd2', 'phase', 'inspiral', 'camMode', 'beam', 'lookYaw', 'lookPitch', 'speedLog', 'driver', 'quality', 'space', 'typed', 'kT', 'fallStart', 'fallV', 'fallAng'];
const objInit = (o) => ({ id: o.id, kind: o.kind, r0: o.r0, ph0: o.ph0, v: o.v, ang: o.ang });
function captureScene() {
  const s = {};
  for (const k of SCENE_KEYS) s[k] = state[k];
  // a falling camera is recorded where its fall began (it may be inside the horizon by now)
  if (falling() && state.fallFrom) Object.assign(s, { rM: state.fallFrom.r, th: state.fallFrom.th, ph: state.fallFrom.ph });
  s.constants = { ...state.constants };
  s.observers = state.observers.map((o) => ({ ...o }));
  s.objs = state.objs.map(objInit);
  return s;
}
function restoreScene(s) {
  const { observers, objs, constants, ...rest } = s;
  Object.assign(state, rest);
  state.constants = { ...constants };
  state.pending = null;
  state.fallEnded = false;
  state.merged = false;
  state.observers = observers.map((o) => ({ ...o }));
  physics();
  state.objs = objs.map((o) => launchObj({ ...o }));
  nextId = Math.max(nextId, ...state.observers.map((o) => o.id + 1), ...state.objs.map((o) => o.id + 1));
  if (!byId(state.selected) && state.selected !== 'cam') state.selected = null;
  selBuilt = null;
  state.camHeld = false;
  state.camGd = null;
  clampCamera();
  if (state.camMode === 'fall') { if (fallBlocked() || launchCamera()) { state.camMode = 'hover'; state.camGd = null; } }
  mapDirty = true;
  syncAll();
}
let syncHistButtons = () => {};
const hist = new History(captureScene, restoreScene, { onChange: () => syncHistButtons() });
function commit(label) { hist.commit(label); }
let syncEquations = null; // the Equations tab (equations.js) sets this

const PRESETS = [
  { id: 'stellar', name: 'A stellar black hole (10 M☉, χ = 0.6)', set: { massSun: 10, chi: 0.6, q: 0, lamMode: 'none', rM: 30, th: 1.45, ph: 0, disk: true, grid: false } },
  { id: 'playground', name: 'Particles and light round a spinning hole', set: { massSun: 10, chi: 0.9, q: 0, lamMode: 'none', rM: 45, th: 1.2, ph: -0.6, disk: false, grid: false, speedLog: -3, driver: 'global', playing: true },
    things: [['particle', 9, 0, 'circ'], ['particle', 14, 2.1, 0.32, 1.35], ['particle', 18, 4, 0, 0], ['photon', 12, 1, 1, 1.75], ['photon', 20, 3, 1, 2.6], ['orbit', 6, 5.2], ['hover', 4, 3.4]] },
  { id: 'schw', name: 'No spin, no charge (Schwarzschild)', set: { massSun: 10, chi: 0, q: 0, lamMode: 'none', rM: 30, th: 1.45, ph: 0, disk: true, grid: false } },
  { id: 'sgra', name: 'Sgr A*, the Milky Way\'s centre (4.3 million M☉)', set: { massSun: 4.3e6, chi: 0.9, q: 0, lamMode: 'none', rM: 30, th: 1.35, ph: 0, disk: true, grid: false, speedLog: 0 } },
  { id: 'm87', name: 'M87* (6.5 billion M☉)', set: { massSun: 6.5e9, chi: 0.9, q: 0, lamMode: 'none', rM: 40, th: 2.97, ph: 0, disk: true, grid: false, speedLog: 3 } },
  { id: 'extreme', name: 'Spinning near the limit (χ = 0.998)', set: { massSun: 10, chi: 0.998, q: 0, lamMode: 'none', rM: 20, th: 1.5, ph: 0, disk: true, grid: false } },
  { id: 'charged', name: 'A charged hole (Q = 0.8 M)', set: { massSun: 10, chi: 0, q: 0.8, lamMode: 'none', rM: 20, th: 1.46, ph: 0, disk: true, grid: false } },
  { id: 'binary', name: 'Two black holes (approximate)', set: { two: true, massSun: 20, q2: 1, d2: 30, phase: 0, merged: false, inspiral: false, rM: 90, th: 1.25, ph: 0, grid: true, disk: false, speedLog: -3, driver: 'global', playing: true } },
  { id: 'naked', name: 'What-if: a naked singularity (χ = 1.1)', set: { mode: 'whatif', massSun: 10, chi: 1.1, q: 0, lamMode: 'none', rM: 20, th: 1.5, ph: 0, disk: false, grid: true } },
  { id: 'desitter', name: 'What-if: a huge cosmological constant (ΛM² = 0.03)', set: { mode: 'whatif', massSun: 10, chi: 0.5, q: 0, lamMode: 'custom', lamM2: 0.03, rM: 7, th: 1.45, ph: 0, disk: false, grid: true } },
  { id: 'wormhole', name: 'Add a metric: a wormhole (Ellis, What-if)', set: { mode: 'whatif', space: 'typed', metric: 'ellis', massSun: 10, q: 0, lamMode: 'none', rM: 12, th: 1.45, ph: 0, disk: false, grid: false },
    things: [['photon', 10, 0.4, 1, Math.PI + 0.12], ['particle', 9, 2.5, 0.3, Math.PI - 0.05]] },
  { id: 'bardeen', name: 'Add a metric: a black hole with no singularity (Bardeen, What-if)', set: { mode: 'whatif', space: 'typed', metric: 'bardeen', massSun: 10, q: 0, lamMode: 'none', rM: 25, th: 1.45, ph: 0, disk: true, grid: false } },
  { id: 'slowlight', name: 'What-if: light 100 times slower', set: { mode: 'whatif', massSun: 10, chi: 0.6, q: 0, lamMode: 'none', rM: 30, th: 1.45, ph: 0, disk: true, grid: false }, consts: { c: C.CODATA.c / 100, G: C.CODATA.G } },
];
function applyPreset(id) {
  const pr = PRESETS.find((x) => x.id === id);
  if (!pr) return;
  state.scenario = null;
  state.camMode = 'hover';
  state.two = false;
  state.space = 'kerr';
  state.mode = 'real';
  state.constants = { ...C.CODATA };
  state.lookYaw = state.lookPitch = 0;
  state.observers = [];
  state.objs = [];
  state.selected = null;
  state.t = state.tauCam = state.tauObj = 0;
  applySet(pr.set);
  if (pr.consts) { state.constants = { ...pr.consts, Lambda: 0 }; state.mode = 'whatif'; }
  physics();
  for (const [kind, r, ph, v, ang] of pr.things || []) {
    addThing(kind, r, ph);
    const o = state.objs[state.objs.length - 1];
    if (o && o.id === nextId - 1 && kind === 'particle' && v !== 'circ') { o.v = v; o.ang = ang; launchObj(o); }
    if (o && o.id === nextId - 1 && kind === 'photon') { o.ang = ang; launchObj(o); }
  }
  state.selected = null;
  showHome(false);
  clampCamera();
  syncAll();
  hist.start();
  sceneMap.fit();
  if (pr.things) showTab('objects');
}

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
      { set: {}, text: () => 'Scroll or pinch to zoom; the scale bar gives lengths at the hole\'s distance. Drag to fly round; from above the pole the disk is a ring and the shadow round.' },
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
    blurb: 'Hover, look at the blueshifted sky, then let go: through the horizon and on to the singularity.',
    acc: ['exact', 'The camera\'s path (a free-fall geodesic), its view, aberration and the starlight\'s shift are exact, outside the horizon and inside it: both are traced in ingoing coordinates, which go smoothly through the horizon. The tides on the camera are exact here (no spin, no charge), and so is where they tear it apart and how far its pieces part; the way the torn view is cut up on screen is drawn, not traced. The fall ends 0.001 M from the singularity.'],
    steps: [
      { set: { two: false, tough: 1e4, massSun: 10, chi: 0, q: 0, lamMode: 'none', rM: 20, th: 1.45, ph: 0, disk: false, grid: false, beam: true, lookYaw: 0, lookPitch: 0, camMode: 'hover', speedLog: -3, driver: 'global', playing: true }, text: () => `Hovering 20 M (${km(20 * Mm())}) from a hole of 10 suns. To hold still here the camera has to fire its rockets. Its clock runs at √(1 − 2M/r) = ${fmt(Math.sqrt(1 - 2 / 20), 3)} of a far one, so the starlight it catches is ${fmt(1 / Math.sqrt(1 - 2 / 20), 3)} times bluer and ${fmt((1 / (1 - 2 / 20)) ** 2, 3)} times brighter. Stars stay points; near the shadow the lens squeezes many of them together.` },
      { set: { rM: 3 }, text: () => 'At 3 M the shadow fills half the sky for a hovering camera: any light aimed less than 90° from the hole falls in. The starlight is now 1.73 times bluer and 9 times brighter.' },
      { set: { lookYaw: 3.14159 }, text: () => 'Look away from the hole: the whole outside sky is squeezed into a cone of about 90° across and blueshifted. To look round yourself, right-drag (or Shift-drag) the view; a double-click turns you back to the hole.' },
      { set: { lookYaw: 0, rM: 20, fallStart: 'far', tough: 1e9, camMode: 'fall' }, text: () => 'Now let go at 20 M. This camera is made a billion g tough, far beyond any material, so that it reaches the horizon in one piece (the last step shows a real one). It falls freely, moving as if it had dropped from rest far away. The speed slider now runs on the camera\'s own clock. Watch the shadow: while falling it looks smaller than a hovering camera at the same place would see it, because the camera\'s own speed bends the view forward (aberration).' },
      { set: {}, text: () => `The camera crosses the horizon after about ${secs(((2 / 3) * (20 ** 1.5 - 2 ** 1.5) / Math.sqrt(2)) * Mm() / consts().c)} of its own time and feels nothing special there; seen from far away it never gets there at all. Inside, the view slows down: r is now a time, so the singularity is ${secs((((2 / 3) * 2 ** 1.5) / Math.sqrt(2)) * Mm() / consts().c)} ahead whatever it does. The outside sky stays visible above (its light falls in after the camera), shrinking and shifting, and looking down is dark. Tides grow as 1/r³: at ${fmt(tearRadius(), 2)} M they pass even this camera's toughness and tear it apart. Its pieces part along r and are squeezed together across it, faster and faster, until r = 0 ends their time: the last moments run in slow motion.` },
      { set: { tough: 1e4, rM: 20, camMode: 'fall' }, text: () => `A real instrument survives about 10 000 g. Here the tides pass that ${fmt(tearRadius(), 3)} M out, before the horizon: it is torn apart before it gets in. At the horizon the tides go as 1/M², so a heavier hole is gentler there. Set the mass to 4.3 million suns (Sgr A*) and fall again: the camera crosses the horizon whole and lasts until ${fmt(20.3 * (10 / 4.3e6) ** (2 / 3), 2)} M from the end.` },
    ],
  },
  {
    id: 'wormhole',
    title: 'Through a wormhole',
    blurb: 'Look into another universe through the Ellis throat, then launch the camera through it.',
    whatIf: true,
    acc: ['exact', 'The Ellis metric is an exact solution of Einstein\'s equations if exotic matter (negative energy density) is allowed, which is why it is What-if. The camera\'s path is an exact geodesic and the light through the throat is traced exactly.'],
    steps: [
      { set: { two: false, mode: 'whatif', metric: 'ellis', massSun: 10, q: 0, lamMode: 'none', rM: 15, th: Math.PI / 2, ph: 0, disk: false, grid: false, beam: true, lookYaw: 0, lookPitch: 0, camMode: 'hover', speedLog: -3, driver: 'global', playing: true }, text: () => `An Ellis wormhole whose throat has a radius of ${fmt(state.kT)} M (${km(state.kT * Mm())}), seen from 15 M. ds² = −dt² + dr² + (r² + k²) dΩ²: there is no pull at all (g_tt = −1, clocks everywhere tick at the far rate), only space shaped like the neck of an hourglass. The warmer sky in the middle is another universe, seen through the throat; round it, our own sky is lensed into rings.` },
      { set: { rM: 6 }, text: () => 'Closer, at 6 M. The other universe fills more of the view: light from it comes through the throat and spreads out. Light passing closer than the throat radius goes through; light passing further out is only bent.' },
      { set: { rM: 10, fallStart: 'launch', fallV: 0.5, fallAng: Math.PI, camMode: 'fall', speedLog: -3.7, driver: 'camera' }, text: () => 'Launch the camera at 0.5 c straight at the throat. With no pull it keeps exactly 0.5 c past the static observers all the way. Ahead, the other universe grows and turns bluer (the camera is moving towards it); the speed slider runs on the camera\'s own clock. On the map you can drag the camera\'s arrow to launch it another way.' },
      { set: { lookYaw: Math.PI }, text: () => 'Turn round to face where the camera is going. Once it is through the throat ("At the camera" shows r < 0, the far universe) the warm sky of the other universe is ahead, bluer and brighter because the camera flies into it at 0.5 c. The universe it came from is behind, seen through the throat and dimmed (moving away, its light is redshifted by √((1 − v)/(1 + v)) ≈ 0.58 and its brightness by that to the fourth power, ≈ 0.11). Double-click to face the throat again.' },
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
  for (const [k, v] of Object.entries(set)) if (k !== 'mode' && k !== 'camMode' && k !== 'metric') state[k] = v;
  if (set.metric) pickMetric(set.metric);
  if (state.mode === 'real') state.constants = { ...C.CODATA };
  clampCamera();
  if (set.camMode === 'fall') {
    beginFall();
    if (set.speedLog !== undefined) state.speedLog = set.speedLog; // a scenario may pace the fall itself
  } else if (set.camMode === 'hover' || set.camMode === 'orbit') { state.camMode = set.camMode; clampCamera(); }
}

function startScenario(id) {
  state.scenario = SCENARIOS.find((s) => s.id === id) || null;
  state.step = 0;
  state.camMode = 'hover';
  state.lookYaw = state.lookPitch = 0;
  showHome(false);
  if (state.scenario) {
    state.t = state.tauCam = state.tauObj = 0;
    state.two = false;
    state.space = 'kerr';
    state.observers = [];
    state.objs = [];
    state.selected = null;
    applySet(state.scenario.steps[0].set);
  }
  syncAll();
  hist.start();
  sceneMap.fit();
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
  { at: ['#shelf', '#shelfBtn'], title: 'Edit the scene', text: 'Every value here is live: drag a slider or type a number (1e6, 4.3×10⁶) and press Enter. Mass, spin, charge, Λ, c and G, the camera, the sky, time. "Start from" loads a preset; Undo, Redo and Reset are at the top (Ctrl+Z). When you keep the mouse still the edges fade away; move it to bring them back.' },
  { at: ['#spaceMode'], optional: true, title: 'Add a metric', text: 'Swap the black hole for another spacetime: pick a wormhole, a regular black hole or a naked singularity, or type your own A(r), B(r), C(r). The view, orbits, particles and the Real/What-if check all follow it.' },
  { at: ['#mapPanel'], optional: true, title: 'The map', text: 'The equatorial plane from above. Drag the camera, or a particle and its arrow (the arrow\'s length is its speed; the circle is light speed). Pick + Particle, + Light or an observer in the Objects tab, then click here to place it.' },
  { at: ['#inspector', '#inspBtn'], title: 'Readings, objects, equations', text: 'Readings: the horizons, photon orbit and ISCO, the camera\'s clock and the curvature here, updating as you edit. Objects: everything you placed, with its own numbers and fields. Equations: the metric being traced and the field equations, with the matter they imply at the camera.' },
  { at: ['#mode'], title: 'Real or What-if', text: 'Real only allows what nature allows. What-if lets you break the rules (spin past the limit, a huge Λ), and the badge next to it says which rule you broke.' },
  { at: ['#eqBtn'], title: 'The constants of nature', text: 'Click the field equation to change c and G. You see a preview first, then choose Apply or Cancel.' },
  { at: ['#timebar'], title: 'Time and three clocks', text: 'A clock far away, the camera\'s own clock and the gas\'s clock near the hole. They run at different rates, and the speed slider is for whichever clock you pick.' },
  { at: ['#homeBtn'], title: 'More scenarios', text: '☰ lists every scenario and opens the sandbox. The ? button runs this tour again. The links at the top go to Learn and Many bodies.' },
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
  if (how === 'apply') commit('constants');
}

// ---------------------------------------------------------------- camera controls
const pointers = new Map();
let pinch0 = null;
/** Zoom: the distance changes smoothly by the factor f, between the horizon and the far limit
 * (no snapping: the scale bar shows the lengths). A falling camera goes where its path takes it. */
function zoomBy(f) {
  if (falling()) return;
  state.rM *= f;
  clampCamera();
  syncAll();
}
canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoomBy(Math.exp(e.deltaY * 0.0012)); commit('zoom'); }, { passive: false });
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
  // a falling camera goes where its path takes it: dragging turns it to look round instead
  if (pointers.size === 1 && (p.look || falling()) && !state.two) {
    const k = (2 * tanFov) / Math.max(1, Math.min(canvas.clientWidth, canvas.clientHeight)); // rad per px
    state.lookAim = null;
    state.lookAuto = false;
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
canvas.addEventListener('dblclick', () => { state.lookAim = null; state.lookAuto = false; state.lookYaw = state.lookPitch = 0; syncLook(); dirty = true; writeHash(); });
function syncLook() {
  mapDirty = true; // the map turns with the view
  const off = Math.hypot(state.lookYaw, state.lookPitch) > 1e-3;
  $('lookReset').hidden = !off;
  $('lookMode').checked = state.lookMode;
}
const up = (e) => { if (pointers.has(e.pointerId)) commit('view-drag'); pointers.delete(e.pointerId); if (pointers.size < 2) pinch0 = null; };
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
  if (p.get('sp') === 't') {
    state.space = 'typed';
    const t = { id: p.get('mid') || 'custom', A: p.get('mA') || '', B: p.get('mB') || '', C: p.get('mC') || '' };
    try { sphGlsl(t); makeSph(t, {}); state.typed = t; } catch { state.space = 'kerr'; }
    state.kT = num('mk', -1e3, 1e3, state.kT);
  }
  if (p.get('two') === '1') {
    state.two = true;
    state.q2 = num('q2', 0.05, 1, state.q2);
    state.d2 = num('d2', D_MERGE, 200, state.d2);
    state.phase = num('phase', -10, 10, 0);
    state.inspiral = p.get('insp') === '1';
  }
  if (state.mode === 'real' && validityNow().mode !== 'real') state.mode = 'whatif';
  if (['rest', 'far', 'launch'].includes(p.get('fs'))) state.fallStart = p.get('fs');
  state.fallV = num('fv', 0, 0.999, state.fallV);
  state.fallAng = num('fa', -Math.PI, Math.PI, state.fallAng);
  if (p.get('cam') === 'fall') { clampCamera(); beginFall(); }
  if (p.get('cam') === 'orbit') { state.camMode = 'orbit'; clampCamera(); }
  state.fovDeg = num('fov', 20, 140, 60);
  state.starDensity = num('sd', 0, 4, 1);
  state.starBright = num('sb', 0.03, 30, 1);
  if (p.get('mw') === '0') state.band = false;
  // things: kind:r:φ[:v:direction] joined by ','
  physics();
  for (const item of (p.get('ob') || '').split(',').filter(Boolean)) {
    const [kind, r, ph, v, ang] = item.split(':');
    const k = { h: 'hover', o: 'orbit', p: 'particle', l: 'photon' }[kind];
    if (!k || !Number.isFinite(+r) || !Number.isFinite(+ph)) continue;
    if (addThing(k, +r, +ph)) continue;
    const o = state.objs.find((x) => x.id === nextId - 1);
    if (o && Number.isFinite(+ang)) { if (k === 'particle' && Number.isFinite(+v)) o.v = Math.min(Math.max(+v, 0), 0.9999); o.ang = +ang; launchObj(o); }
  }
  state.selected = null;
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
      ...(() => { const at = falling() && state.fallFrom ? state.fallFrom : { r: state.rM, th: state.th, ph: state.ph }; return { r: at.r.toPrecision(6), th: at.th.toFixed(4), ph: at.ph.toFixed(4) }; })(), disk: state.disk ? '1' : '0', grid: state.grid ? '1' : '0', ql: state.quality,
    });
    if (state.lamMode === 'custom') p.set('lm2', state.lamM2.toPrecision(4));
    if (state.space === 'typed') { p.set('sp', 't'); p.set('mid', state.typed.id); p.set('mA', state.typed.A); p.set('mB', state.typed.B); p.set('mC', state.typed.C); p.set('mk', String(+state.kT.toPrecision(6))); }
    if (!C.isCodata(state.constants)) { p.set('cf', (state.constants.c / C.CODATA.c).toPrecision(6)); p.set('gf', (state.constants.G / C.CODATA.G).toPrecision(6)); }
    if (state.two) { p.set('two', '1'); p.set('q2', state.q2.toFixed(3)); p.set('d2', state.d2.toPrecision(5)); p.set('phase', state.phase.toFixed(3)); if (state.inspiral) p.set('insp', '1'); }
    if (state.scenario) { p.set('s', state.scenario.id); p.set('step', String(state.step)); }
    if (falling()) p.set('cam', 'fall');
    if (state.fallStart !== 'rest') p.set('fs', state.fallStart);
    if (state.fallStart === 'launch') { p.set('fv', state.fallV.toPrecision(4)); p.set('fa', state.fallAng.toFixed(3)); }
    if (!state.beam) p.set('beam', '0');
    if (state.lookYaw || state.lookPitch) { p.set('ly', state.lookYaw.toFixed(3)); p.set('lp', state.lookPitch.toFixed(3)); }
    if (state.camMode === 'orbit') p.set('cam', 'orbit');
    if (state.fovDeg !== 60) p.set('fov', String(state.fovDeg));
    if (state.starDensity !== 1) p.set('sd', state.starDensity.toPrecision(3));
    if (state.starBright !== 1) p.set('sb', state.starBright.toPrecision(3));
    if (!state.band) p.set('mw', '0');
    const things = [
      ...state.observers.map((o) => `${o.type[0]}:${+o.r.toPrecision(5)}:${+o.ph.toFixed(3)}`),
      ...state.objs.map((o) => `${o.kind === 'photon' ? 'l' : 'p'}:${+o.r0.toPrecision(5)}:${+o.ph0.toFixed(3)}:${+o.v.toPrecision(4)}:${+o.ang.toFixed(3)}`),
    ];
    if (things.length) p.set('ob', things.join(','));
    window.history.replaceState(null, '', `#${p}`);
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
  tanFov = Math.tan((state.fovDeg * Math.PI) / 360);
  syncParams();
  syncInspector();
  syncObjects();
  mapDirty = true;
  syncClocks();
  syncScale();
  syncCard();
  syncCamera();
  syncLook();
  if (state.inspTab === 'equations' && syncEquations) syncEquations();
  dirty = true;
  if (!previewOnly) writeHash();
}

buildFields();
syncHistButtons = historyButtons($('hist'), hist);
bindHistoryKeys(hist);
for (const pr of PRESETS) {
  const o = document.createElement('option');
  o.value = pr.id;
  o.textContent = pr.name;
  $('presetSel').appendChild(o);
}
$('presetSel').insertAdjacentHTML('afterbegin', '<option value="" selected>Choose a starting point…</option>');
$('presetSel').addEventListener('change', (e) => { if (e.target.value) applyPreset(e.target.value); e.target.value = ''; });
// Add a metric
for (const c of SPH_CATALOGUE) $('metricSel').appendChild(Object.assign(document.createElement('option'), { value: c.id, textContent: c.name }));
$('metricSel').appendChild(Object.assign(document.createElement('option'), { value: 'custom', textContent: 'Your own (type it below)' }));
$('spaceMode').addEventListener('click', (e) => { const b = e.target.closest('[data-s]'); if (b) setSpace(b.dataset.s); });
$('metricSel').addEventListener('change', (e) => {
  if (e.target.value === 'custom') { $('mA').focus(); return; }
  const before = snapshot();
  pickMetric(e.target.value);
  state.two = false;
  for (const k of ['A', 'B', 'C']) delete $(`m${k}`).dataset.dirty;
  const msg = changed(before);
  typedMsg = msg;
  syncTypedBox();
  if (!msg) { sceneMap.fit(); commit('metric'); }
});
for (const k of ['A', 'B', 'C']) {
  const i = $(`m${k}`);
  i.addEventListener('input', () => { i.dataset.dirty = '1'; });
  i.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); { typedMsg = applyTypedInputs(); syncTypedBox(); } } e.stopPropagation(); });
}
$('metricApply').addEventListener('click', () => { { typedMsg = applyTypedInputs(); syncTypedBox(); } });
syncEquations = mountEquations($('eqPane'), {
  C,
  state: () => ({ typed: typedOn(), two: state.two, def: state.typed, name: typedOn() ? typedName() : null, h: hole(), rM: state.rM, th: state.th, ph: state.ph, lamMode: state.lamMode, kT: state.kT, q: state.q, chi: state.chi }),
  kerrMetric: () => ({ metric, params: { M: 1, chi: state.chi, q: state.q, Lambda: hole().Lambda } }),
  typedMetric: () => ({ metric: typedCompiled(), params: typedParams() }),
  Mm: () => Mm(),
  consts: () => consts(),
  validity: () => validityNow(),
  fmt,
});
$('lamObs').addEventListener('change', (e) => { const msg = setHole({ lamMode: e.target.checked ? 'observed' : 'none' }); if (!msg) commit('lamObs'); });
$('band').addEventListener('change', (e) => { state.band = e.target.checked; syncAll(); commit('band'); });
$('mapOn').addEventListener('change', (e) => setMapOn(e.target.checked));
$('mapIn').addEventListener('click', () => sceneMap.zoom(0.7));
$('mapOut').addEventListener('click', () => sceneMap.zoom(1 / 0.7));
$('mapFit').addEventListener('click', () => sceneMap.fit());
// the map: close it, turn it with the camera or not, move it by its header (remembered)
function setMapOn(on) {
  state.mapOn = on;
  $('mapOn').checked = on;
  $('mapPanel').hidden = !on;
  if (on) sceneMap.fit();
}
$('mapClose').addEventListener('click', () => setMapOn(false));
function syncMapTurn() {
  const on = sceneMap.turning();
  $('mapTurn').classList.toggle('on', on);
  $('mapTurn').setAttribute('aria-pressed', String(on));
  $('mapSub').textContent = on ? 'turns with view' : 'from above';
}
$('mapTurn').addEventListener('click', () => {
  sceneMap.setTurn(!sceneMap.turning());
  try { localStorage.setItem('grsim.map.turn', sceneMap.turning() ? '1' : '0'); } catch {}
  syncMapTurn();
});
try { if (localStorage.getItem('grsim.map.turn') === '0') sceneMap.setTurn(false); } catch {}
syncMapTurn();
{
  const panel = $('mapPanel');
  const place = (x, y) => {
    const w = panel.offsetWidth, h = panel.offsetHeight;
    x = Math.min(window.innerWidth - Math.min(w, 80), Math.max(Math.min(0, 80 - w), x));
    y = Math.min(window.innerHeight - 30, Math.max(0, y));
    panel.classList.add('moved');
    panel.style.left = `${x}px`;
    panel.style.top = `${y}px`;
  };
  let grab = null;
  $('mapHead').addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    const b = panel.getBoundingClientRect();
    grab = { dx: e.clientX - b.left, dy: e.clientY - b.top };
    $('mapHead').setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  $('mapHead').addEventListener('pointermove', (e) => { if (grab) place(e.clientX - grab.dx, e.clientY - grab.dy); });
  const drop = () => {
    if (!grab) return;
    grab = null;
    try { localStorage.setItem('grsim.map.pos', JSON.stringify({ x: panel.offsetLeft, y: panel.offsetTop, w: panel.offsetWidth, h: panel.offsetHeight })); } catch {}
  };
  $('mapHead').addEventListener('pointerup', drop);
  $('mapHead').addEventListener('pointercancel', drop);
  // a double-click on the header puts it back in its corner
  $('mapHead').addEventListener('dblclick', (e) => {
    if (e.target.closest('button')) return;
    panel.classList.remove('moved');
    panel.style.left = panel.style.top = panel.style.width = panel.style.height = '';
    try { localStorage.removeItem('grsim.map.pos'); } catch {}
  });
  // its size (the corner handle) is remembered too
  new ResizeObserver(() => {
    if (!panel.style.width && !panel.style.height) return;
    try { localStorage.setItem('grsim.map.pos', JSON.stringify({ x: panel.offsetLeft, y: panel.offsetTop, w: panel.offsetWidth, h: panel.offsetHeight, moved: panel.classList.contains('moved') })); } catch {}
  }).observe(panel);
  try {
    const p = JSON.parse(localStorage.getItem('grsim.map.pos') || 'null');
    if (p && p.w && p.h && window.innerWidth > 700) { panel.style.width = `${p.w}px`; panel.style.height = `${p.h}px`; }
    if (p && Number.isFinite(p.x) && p.moved !== false) place(p.x, p.y);
  } catch {}
  window.addEventListener('resize', () => { if (panel.classList.contains('moved')) place(panel.offsetLeft, panel.offsetTop); });
}
$('inspTabs').addEventListener('click', (e) => { const t = e.target.closest('[data-t]')?.dataset.t; if (t) showTab(t); });
$('tool').addEventListener('click', (e) => { const t = e.target.closest('[data-t]')?.dataset.t; if (t) { state.tool = t; syncObjects(); } });
$('clearObjs').addEventListener('click', () => { state.observers = []; state.objs = []; state.selected = null; mapDirty = true; syncObjects(); commit('clear'); writeHash(); });
$('relaunchAll').addEventListener('click', () => { for (const o of state.objs) launchObj(o); mapDirty = true; syncObjects(); });
$('goPlayground').addEventListener('click', () => applyPreset('playground'));
window.addEventListener('keydown', (e) => {
  if (e.target.closest && e.target.closest('input, select, textarea')) return;
  if ((e.key === 'Delete' || e.key === 'Backspace') && byId(state.selected)) { removeThing(state.selected); mapDirty = true; syncObjects(); commit('remove'); writeHash(); }
  if (e.key === 'Escape') { state.tool = 'move'; syncObjects(); }
  if (e.key === ' ' && !e.ctrlKey) { e.preventDefault(); state.playing = !state.playing; syncClocks(); }
});
scenarioList($('homeScenarios'), false);
scenarioList($('shelfScenarios'), true);
$('disk').addEventListener('change', (e) => { state.disk = e.target.checked; syncAll(); commit('disk'); });
$('twoOn').addEventListener('change', (e) => { state.two = e.target.checked; state.merged = false; if (state.two) { state.rM = Math.max(state.rM, 3 * state.d2); if (state.camMode !== 'hover') state.camMode = 'hover'; } clampCamera(); syncAll(); sceneMap.fit(); commit('two'); });
$('inspiral').addEventListener('change', (e) => { state.inspiral = e.target.checked; if (state.inspiral) state.merged = false; syncAll(); commit('inspiral'); });
$('grid').addEventListener('change', (e) => { state.grid = e.target.checked; syncAll(); commit('grid'); });
$('beam').addEventListener('change', (e) => { state.beam = e.target.checked; syncAll(); commit('beam'); });
$('lookMode').addEventListener('change', (e) => { state.lookMode = e.target.checked; });
$('lookReset').addEventListener('click', () => { state.lookAim = null; state.lookAuto = false; state.lookYaw = state.lookPitch = 0; syncLook(); dirty = true; writeHash(); });
for (const b of document.querySelectorAll('#camMode button')) b.addEventListener('click', () => setCamMode(b.dataset.c));
$('fallAgain').addEventListener('click', () => { relaunchFall(); commit('fall'); });
$('fallBannerAgain').addEventListener('click', () => { relaunchFall(); commit('fall'); });
$('fallStart').addEventListener('click', (e) => {
  const b = e.target.closest('[data-f]');
  if (!b) return;
  state.fallStart = b.dataset.f;
  if (state.camMode === 'fall') relaunchFall(); else syncAll();
  commit('fallStart');
});
$('autohide').addEventListener('change', (e) => { state.autohide = e.target.checked; wake(); });
$('quality').addEventListener('click', (e) => { const q = e.target.dataset.q; if (q) { state.quality = q; qualityChosen = true; gpuNote = ''; syncAll(); } });
$('mode').addEventListener('click', (e) => { const m = e.target.dataset.mode; if (m && m !== state.mode) setMode(m); });
$('driver').addEventListener('click', (e) => { const d = e.target.dataset.d; if (d) { state.driver = d; syncClocks(); } });
for (const el of document.querySelectorAll('.clock')) el.addEventListener('click', () => { state.driver = el.dataset.c; syncClocks(); });
$('speed').addEventListener('input', (e) => {
  let v = parseFloat(e.target.value);
  if (Math.abs(v - Math.round(v)) < 0.08) v = Math.round(v); // snap to powers of ten
  state.speedLog = v;
  state.fallAuto = false;
  syncClocks();
});
$('playBtn').addEventListener('click', () => { state.playing = !state.playing; syncClocks(); });
$('speed').addEventListener('change', () => commit('speed'));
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
window.addEventListener('resize', () => { dirty = true; syncScale(); });

const fromHash = readHash();
clampCamera();
syncAll();
showHome(!fromHash);
wake();
hist.start();
sceneMap.fit();

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (state.playing) {
    advance(dt);
    syncClocksThrottled(now);
  }
  // a change restarts the frame as a quick preview; motion (the falling or orbiting camera, the
  // turning disk) asks for the next frame once this one is done, small if full ones are slow; once
  // nothing changes the full-resolution frame follows
  if (dirty) {
    startFrame(true);
    dirty = false;
  } else if (!job && fallMoved) { startFrame(lastFullMs > 90); fallMoved = false; }
  else if (!job && needFull) { needFull = false; startFrame(false); }
  else if (!job && state.playing && (state.two || (state.disk && physics().isco !== null))) startFrame(false);
  if (binaryChanged && state.playing) { binaryChanged = false; syncParamsThrottled(now); }
  workFrame(12);
  // the cracks and the end play out in real time, over the last finished frame
  if (shown && glReady && !gl.isContextLost()) {
    const fx = fallFx();
    if (fx && (fx.crack > 0 || (fx.end > 0 && fx.end < 1) || (fx.end === 1 && !fxDone))) { present(shown); fxDone = fx.end === 1; }
    else if (!fx) fxDone = false;
  }
  if (mapDirty && state.mapOn) { mapDirty = false; sceneMap.draw(); syncObjectsThrottled(now); }
  requestAnimationFrame(frame);
}
let objAt = 0;
function syncObjectsThrottled(now) {
  if (now - objAt < 200) return;
  objAt = now;
  if (state.inspTab === 'objects') syncObjects();
  if (state.inspTab === 'equations' && syncEquations) syncEquations();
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
window.__play = { state, physics, binary, draw, startScenario, applyPreset, hist, addThing, showTab, sceneMap, setMode, openConstants, closeConstants, previewConstants, validityNow, frameMs: () => lastFrameMs, syncAll, gpu: () => ({ renderer, ready: glReady, lost: lostCount, quality: state.quality, note: gpuNote, frameMs: lastFrameMs }) };
