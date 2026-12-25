// Many-body sandbox: place, select and edit stars, black holes and test particles; they move under 1PN
// (Einstein–Infeld–Hoffmann) gravity with 2.5PN radiation reaction between pairs, integrated in
// float64 by an adaptive Dormand–Prince 5(4) in a worker (core/nbody.ts, tested against the
// perihelion advance and the Peters inspiral rate). Approximate by construction, and labelled so.
// It is a scene editor too: click a body to select it, drag it or its velocity arrow, or type its
// mass, kind, position and velocity in the inspector; every edit is an undoable step (editor.js
// History) and an edited scene is written into the address, so a link reproduces it.
import * as C from './core/index.js?v=202612232349';
import { firstRun, startTour } from './tour.js?v=202612232349';
import { field, History, bindHistoryKeys, historyButtons } from './editor.js?v=202612232349';

const $ = (id) => document.getElementById(id);
const fmt = C.fmt;
const { AU, YEAR, DAY, M_SUN } = C;
const G0 = C.CODATA.G, c0 = C.CODATA.c;
const ARCSEC = Math.PI / 648000;

// ---------------------------------------------------------------- formatting
const len = (m) => {
  const a = Math.abs(m);
  if (a >= 0.1 * C.LIGHT_YEAR) return `${fmt(m / C.LIGHT_YEAR)} ly`;
  if (a >= 0.05 * AU) return `${fmt(m / AU)} AU`;
  if (a >= 1000) return `${fmt(m / 1000)} km`;
  return `${fmt(m)} m`;
};
const secs = (s) => {
  const a = Math.abs(s);
  if (a === 0) return '0 s';
  if (a >= 1e6 * YEAR) return `${fmt(s / (1e6 * YEAR))} Myr`;
  if (a >= YEAR) return `${fmt(s / YEAR)} yr`;
  if (a >= DAY) return `${fmt(s / DAY)} d`;
  if (a >= 3600) return `${fmt(s / 3600)} h`;
  if (a >= 1) return `${fmt(s)} s`;
  if (a >= 1e-3) return `${fmt(s * 1e3)} ms`;
  return `${fmt(s * 1e6)} µs`;
};
const angle = (rad) => {
  const a = Math.abs(rad);
  if (a >= Math.PI / 180) return `${fmt((rad * 180) / Math.PI, 4)}°`;
  if (a >= ARCSEC * 60) return `${fmt(rad / (ARCSEC * 60), 4)}′`;
  if (a >= ARCSEC * 1e-3) return `${fmt(rad / ARCSEC, 4)}″`;
  return `${fmt(rad, 3)} rad`;
};
const speedStr = (v) => {
  const a = Math.abs(v);
  if (a >= 1000) return `${fmt(v / 1000, 4)} km/s`;
  if (a >= 1) return `${fmt(v, 4)} m/s`;
  if (a >= 1e-3) return `${fmt(v * 1e3, 4)} mm/s`;
  return `${fmt(v * 1e3 * YEAR, 4)} mm/yr`;
};
let lastMeas = [];
let lastMeasNames = {};

// ---------------------------------------------------------------- scenarios (SI units)
/** Two bodies on a relative orbit (a, e) starting at periapsis, centre of mass at rest at the origin. */
function pair(m1, m2, a, e, G, extra1 = {}, extra2 = {}, c = c0, pn = false) {
  const Gm = G * (m1 + m2);
  let { r, v } = C.periapsisState(Gm, a, e);
  if (pn && e === 0) v = [0, C.circularSpeedPN(Gm, a, (m1 * m2) / (m1 + m2) ** 2, c), 0];
  const f1 = m2 / (m1 + m2), f2 = m1 / (m1 + m2);
  return [
    { id: 1, m: m1, x: r.map((q) => q * f1), v: v.map((q) => q * f1), ...extra1 },
    { id: 2, m: m2, x: r.map((q) => -q * f2), v: v.map((q) => -q * f2), ...extra2 },
  ];
}
const MERCURY = { a: 0.387098 * AU, e: 0.20563, m: 3.3011e23 };
const SUN = { m: M_SUN, kind: 'star', R: 6.957e8, name: 'Sun' };
// S2 round Sgr A*: GRAVITY Collaboration 2020 (A&A 636, L5): a = 125.058 mas, e = 0.884649, R₀ = 8248.6 pc, M = 4.261e6 M☉
const S2 = { a: 0.125058 * 8248.6 * AU, e: 0.884649, M: 4.261e6 * M_SUN };

const SCENARIOS = [
  {
    id: 'mercury',
    title: 'Mercury and the Sun',
    text: 'Mercury on its real orbit, the Sun\'s only planet here. General relativity turns its orbit by 0.1035″ each lap (43″ a century): far too little to see, but the readings measure it to a few parts in a thousand and compare with 6πGM/(c²a(1 − e²)). The other planets, which add 532″ a century, are left out.',
    bodies: () => pair(SUN.m, MERCURY.m, MERCURY.a, MERCURY.e, G0, SUN, { kind: 'star', R: 2.4397e6, name: 'Mercury' }),
    track: [[1, 2]], ghost: true, speed: 2e6, span: 1.1 * AU, rtol: 1e-12,
  },
  {
    id: 'slowlight',
    title: 'Mercury with slow light',
    whatIf: true,
    cf: 1 / 300,
    text: 'What-if: light 300 times slower. Relativity grows by 300² = 90 000, so Mercury\'s orbit now turns by about 2.6° a lap: a rosette. The faint Newtonian ghost keeps its ellipse fixed. Radiation is still negligible.',
    bodies: () => pair(SUN.m, MERCURY.m, MERCURY.a, MERCURY.e, G0, SUN, { kind: 'star', R: 2.4397e6, name: 'Mercury' }),
    track: [[1, 2]], ghost: true, speed: 4e6, span: 1.1 * AU, rtol: 1e-11,
  },
  {
    id: 's2',
    title: 'S2 round Sagittarius A*',
    text: 'The star S2 on its 16-year orbit round the Milky Way\'s central black hole (4.26 million suns), as measured by the GRAVITY collaboration. Its orbit turns by 12.1′ a lap; in 2020 they measured that Schwarzschild precession at 1.10 ± 0.19 times the GR value. Closest approach: 120 AU at 2.5% of the speed of light.',
    bodies: () => pair(S2.M, 15 * M_SUN, S2.a, S2.e, G0, { kind: 'bh', name: 'Sgr A*' }, { kind: 'star', R: 6e9, name: 'S2' }),
    track: [[1, 2]], ghost: true, speed: 4e7, span: 2.2 * S2.a, rtol: 1e-12,
  },
  {
    id: 'bns',
    title: 'Two neutron stars spiral in',
    text: 'Two neutron stars of 1.4 suns, 150 km apart, as GW170817 was two seconds before it merged. Gravitational waves carry off energy and the orbit shrinks; the readings compare the measured rate with Peters\' formula. They merge when the 12 km stars touch (what happens then is not modelled).',
    bodies: () => pair(1.4 * M_SUN, 1.4 * M_SUN, 1.5e5, 0, G0, { kind: 'star', R: 1.2e4, name: 'NS 1' }, { kind: 'star', R: 1.2e4, name: 'NS 2' }, c0, true),
    track: [[1, 2]], ghost: false, speed: () => C.petersTime(G0, c0, 1.4 * M_SUN, 1.4 * M_SUN, 1.5e5) / 60, span: 2.2e5, rtol: 1e-10,
  },
  {
    id: 'earthmoon',
    title: 'Earth and Moon',
    text: 'The Earth and its Moon, real masses and orbit: the Moon goes round once in about 27 days. Relativity turns its orbit by only about 0.00005″ a month, so the readings show Newton\'s orbit. Energy is kept to a few parts in ten million over a century. Drag either body to change its velocity.',
    bodies: () => C.earthMoon(G0, c0).map((b) => ({ ...b })),
    track: [[1, 2]], ghost: false, speed: 2e6, span: 2.6 * C.MOON.a, rtol: 1e-10,
  },
  {
    id: 'sunearth',
    title: 'Sun and Earth',
    text: 'The Sun and the Earth on Earth\'s real orbit: one year is about 365.26 days. The Earth\'s orbit turns by about 3.8″ a century from general relativity, too small to see here. The Sun wobbles round the pair\'s centre of mass by about 450 km.',
    bodies: () => C.sunEarth(G0, c0).map((b) => ({ ...b })),
    track: [[1, 2]], ghost: false, speed: 2e6, span: 1.2 * AU, rtol: 1e-10,
  },
  {
    id: 'binarybh',
    title: 'Two black holes spiral together',
    text: 'Two black holes of 10 suns each, 10 000 km apart, on a circular orbit. They lose energy to gravitational waves, so the orbit shrinks; the readings compare the shrink rate with Peters\' formula. About 28 hours of simulated time pass before they touch, which takes about a minute here. The 1PN and 2.5PN terms are good to about 1 % at this separation, so the view is labelled Approximate. What happens at the merger is not modelled.',
    bodies: () => C.binaryBH(G0, c0).map((b) => ({ ...b })),
    track: [[1, 2]], ghost: false, speed: () => C.petersTime(G0, c0, 10 * M_SUN, 10 * M_SUN, 1e7) / 60, span: 2.4e7, rtol: 1e-9,
  },
  {
    id: 'flyby',
    title: 'A black hole through a disk',
    text: 'A black hole of 10 suns with a disk of test particles (they feel gravity but have none), and a second hole of 4 suns passing by at 12% of the speed of light, just outside the disk. Its tides tear the outer rings into arms; some particles are captured by the passing hole. Particles that come within 4GM/c² of a hole are swallowed.',
    bodies: () => {
      const M = 10 * M_SUN, rs = (2 * G0 * M) / (c0 * c0);
      const list = [{ id: 1, m: M, x: [0, 0, 0], v: [0, 0, 0], kind: 'bh', name: 'BH 10' }];
      let id = 10;
      for (let k = 0; k < 6; k++) {
        const r = rs * (25 + k * 14);
        const v = C.circularSpeedPN(G0 * M, r, 0, c0);
        for (let j = 0; j < 40; j++) {
          const a = (2 * Math.PI * j) / 40 + k * 0.3;
          list.push({ id: id++, m: 0, kind: 'test', x: [r * Math.cos(a), r * Math.sin(a), 0], v: [-v * Math.sin(a), v * Math.cos(a), 0] });
        }
      }
      list.push({ id: 2, m: 4 * M_SUN, kind: 'bh', name: 'BH 4', x: [-700 * rs, 150 * rs, 0], v: [0.12 * c0, 0, 0] });
      return list;
    },
    track: [], ghost: false, speed: 0.03, span: 400 * 29.5e3, rtol: 1e-9,
  },
  {
    id: 'cluster',
    title: '300 stars round Sgr A*',
    text: 'Two hundred and ninety-nine stars of 0.5 to 20 suns on random tilted ellipses round the Milky Way\'s central black hole, 1000 to 20 000 AU out, as in the real nuclear star cluster. Each orbit turns (most slowly; the inner, eccentric ones fastest) and the stars tug at each other. The sandbox holds 300 bodies in v1, so this is the full cluster that fits; every pull is summed exactly (the tree starts at 512 masses). The readings follow the star closest in.',
    bodies: () => {
      const M = 4.261e6 * M_SUN;
      let seed = 11;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      const list = [{ id: 1, m: M, x: [0, 0, 0], v: [0, 0, 0], kind: 'bh', name: 'Sgr A*' }];
      let inner = null;
      for (let i = 0; i < 299; i++) {
        const a = AU * 1000 * Math.exp(Math.log(20) * rnd());
        const e = 0.9 * Math.sqrt(rnd());
        const inc = Math.acos(2 * rnd() - 1) * 0.35, Om = 2 * Math.PI * rnd(), w = 2 * Math.PI * rnd(), Mn = 2 * Math.PI * rnd();
        let E = Mn;
        for (let k = 0; k < 40; k++) E -= (E - e * Math.sin(E) - Mn) / (1 - e * Math.cos(E));
        const nn = Math.sqrt((G0 * M) / a ** 3), q = 1 - e * Math.cos(E);
        const px = a * (Math.cos(E) - e), py = a * Math.sqrt(1 - e * e) * Math.sin(E);
        const vx = (-a * nn * Math.sin(E)) / q, vy = (a * nn * Math.sqrt(1 - e * e) * Math.cos(E)) / q;
        const rot = (X, Y) => {
          const cw = Math.cos(w), sw = Math.sin(w), cO = Math.cos(Om), sO = Math.sin(Om), ci = Math.cos(inc), si = Math.sin(inc);
          const x1 = cw * X - sw * Y, y1 = sw * X + cw * Y;
          return [cO * x1 - sO * ci * y1, sO * x1 + cO * ci * y1, si * y1];
        };
        const star = { id: i + 2, m: M_SUN * (0.5 + 19.5 * rnd() ** 4), kind: 'star', R: 7e9, x: rot(px, py), v: rot(vx, vy) };
        if (!inner || a * (1 - e) < inner.peri) inner = { id: star.id, peri: a * (1 - e) };
        list.push(star);
      }
      list.innerId = inner.id;
      return list;
    },
    track: [[1, 'inner']], ghost: false, speed: 3e7, span: 30000 * AU, rtol: 1e-9,
  },
  {
    id: 'figure8',
    title: 'Three suns on a figure eight',
    text: 'Three equal stars chasing each other round one figure-eight orbit (Chenciner & Montgomery 2000), here with one solar mass each, 1 AU across. At this scale relativity is tiny (v²/c² ≈ 10⁻⁸), so the dance is almost Newtonian; it is also unstable, so it drifts apart after many laps.',
    bodies: () => {
      const L = AU, M = M_SUN;
      const V = Math.sqrt((G0 * M) / L);
      const x1 = [0.97000436, -0.24308753], v3 = [-0.93240737, -0.86473146];
      return [
        { id: 1, m: M, kind: 'star', R: 7e8, x: [x1[0] * L, x1[1] * L, 0], v: [(-v3[0] / 2) * V, (-v3[1] / 2) * V, 0] },
        { id: 2, m: M, kind: 'star', R: 7e8, x: [-x1[0] * L, -x1[1] * L, 0], v: [(-v3[0] / 2) * V, (-v3[1] / 2) * V, 0] },
        { id: 3, m: M, kind: 'star', R: 7e8, x: [0, 0, 0], v: [v3[0] * V, v3[1] * V, 0] },
      ];
    },
    track: [], ghost: false, speed: 1.5e6, span: 2.4 * AU, rtol: 1e-11,
  },
  {
    id: 'negative',
    title: 'Negative mass runaway',
    whatIf: true,
    text: 'What-if: a sun and a negative sun, at rest 1 AU apart. The positive mass pushes the negative one away; the negative mass pulls the positive one towards it. So both accelerate the same way, forever (Bondi 1957), and energy and momentum stay conserved because the negative mass carries negative amounts of both. No such matter has ever been seen.',
    bodies: () => [
      { id: 1, m: M_SUN, kind: 'star', R: 7e8, x: [0, 0, 0], v: [0, 0, 0], name: '+M' },
      { id: 2, m: -M_SUN, kind: 'star', R: 7e8, x: [-AU, 0, 0], v: [0, 0, 0], name: '−M' },
    ],
    track: [], ghost: true, speed: 1e6, span: 3 * AU, rtol: 1e-11,
  },
  {
    id: 'empty',
    title: 'Empty: one black hole',
    text: 'A black hole of 10 suns and nothing else. Use Mass, Particle and Ring to build your own system, and Select to move and edit what you placed.',
    bodies: () => [{ id: 1, m: 10 * M_SUN, x: [0, 0, 0], v: [0, 0, 0], kind: 'bh', name: 'BH' }],
    track: [], ghost: false, speed: 0.01, span: 400 * 29.5e3, rtol: 1e-10,
  },
];
/** A scene that came from a link (or Clear all), with no scenario of its own. */
const CUSTOM = {
  id: 'custom',
  title: 'Custom',
  text: 'Your own scene (edited, or opened from a link). Reset brings back how it started.',
  bodies: () => [],
  track: [], ghost: false, speed: 1e6, span: 0, rtol: 1e-10,
};
const scenarioById = (id) => SCENARIOS.find((s) => s.id === id) || (id === 'custom' ? CUSTOM : null);

// ---------------------------------------------------------------- state
const state = {
  mode: 'real',
  cf: 1, // c / c_CODATA
  pn1: true,
  rr: true,
  ghost: false,
  trails: true,
  tool: 'select',
  newM: 1, // M☉
  kind: 'bh',
  neg: false,
  playing: true,
  speedLog: 6,
  scenario: SCENARIOS[0],
  view: { cx: 0, cy: 0, mpp: 1e9 }, // metres per CSS pixel
  frame: null, // last snapshot
  sel: null, // id of the selected body
  fromLink: false, // the scene came from an edited link: the address always carries its bodies
  len: { name: 'AU', s: AU }, // the length unit of the inspector's boxes
};
const cNow = () => c0 * state.cf;
const opts = () => ({ G: G0, c: cNow(), pn1: state.pn1, rr: state.rr, rtol: state.scenario.rtol ?? 1e-10 });

// ---------------------------------------------------------------- engine (worker, or the page)
let worker = null;
let local = null;
let busy = false;
let seq = 0;
let pending = [];
let engineNote = '';
const after = new Map(); // seq -> what to do with that answer
async function startEngine() {
  try {
    worker = new Worker('src/nbody-worker.js?v=202612232349', { type: 'module' });
    worker.onmessage = (e) => receive(e.data);
    worker.onerror = (e) => {
      console.error(e);
      worker = null;
      engineNote = 'The worker failed; running on the page instead.';
      startLocal();
    };
    engineNote = 'Integrating in a worker thread (float64, adaptive Dormand–Prince 5(4)).';
  } catch (e) {
    await startLocal();
  }
}
async function startLocal() {
  const { createEngine } = await import('./nbody-engine.js?v=202612232349');
  local = createEngine();
  if (!engineNote) engineNote = 'Integrating on the page (workers unavailable): float64, adaptive Dormand–Prince 5(4).';
  // replay what the worker never answered (same seq numbers, so their callbacks still fire)
  const q = pending;
  pending = [];
  busy = false;
  for (const m of q) send(m);
}
function send(msg) {
  if (!msg.seq) msg.seq = ++seq;
  if (msg.cmd === 'run') busy = true;
  if (worker) { pending.push(msg); worker.postMessage(msg); }
  else if (local) {
    const reply = local(msg);
    reply.seq = msg.seq;
    // as a worker would: answer after this turn
    setTimeout(() => receive(reply), 0);
  } else pending.push(msg);
  return msg.seq;
}
/** send, then run fn(answer) once the engine has answered (the frame is the new state by then) */
function sendThen(msg, fn) {
  send(msg);
  if (fn) after.set(msg.seq, fn);
  return msg.seq;
}
let lagRatio = 1;
let loadSeq = 0;
function receive(r) {
  pending = pending.filter((m) => m.seq !== r.seq);
  const fn = after.get(r.seq);
  after.delete(r.seq);
  if (r.type === 'error') { console.error(r.text); busy = false; return; }
  if (r.seq < loadSeq) { if (r.seq === runSeq) busy = false; return; } // from before a reload
  const prev = state.frame;
  state.frame = r;
  if (r.seq === runSeq) {
    busy = false;
    lagRatio = r.reached ? 1 : Math.max(0, (r.t - (runFrom ?? r.t)) / Math.max(runWant - (runFrom ?? 0), 1e-300));
  }
  for (const ev of r.events) {
    logEvent(ev);
    // the selection follows a merger, and goes when its body is swallowed
    if (state.sel && ev.ids.includes(state.sel)) state.sel = ev.kind === 'merge' ? ev.into : null;
  }
  if (drag && drag.preview) applyPreview(r, drag.id, drag.preview);
  pushTrails(r, prev);
  if (drag && drag.mode === 'move' && drag.moved) trails.delete(drag.id);
  if (r.ghostReset) ghostTrails.clear();
  if (state.sel && !r.ids.includes(state.sel)) state.sel = null;
  if (fn) { fn(r); selDirty = true; }
  dirty = true;
}

// ---------------------------------------------------------------- loading
/** Load a scenario, or (scene) the bodies and settings a link carried, on top of that scenario. */
function load(sc, keepView = false, scene = null) {
  state.scenario = sc;
  state.mode = scene ? scene.mode : sc.whatIf ? 'whatif' : 'real';
  state.cf = scene ? scene.cf : sc.cf ?? 1;
  state.ghost = scene ? scene.ghost : !!sc.ghost;
  if (scene) { state.pn1 = scene.pn1; state.rr = scene.rr; }
  state.speedLog = scene?.sp ?? Math.log10(typeof sc.speed === 'function' ? sc.speed() : sc.speed);
  state.sel = null;
  state.fromLink = !!scene;
  lastMeas = [];
  trails.clear();
  ghostTrails.clear();
  $('events').innerHTML = '';
  const bodies = scene ? scene.bodies : sc.bodies();
  const track = scene ? scene.track : (sc.track || []).map(([a, b]) => [a, b === 'inner' ? bodies.innerId : b]);
  const span = sc.span || 0;
  state.len = (span || extent(bodies)) >= 0.05 * AU ? { name: 'AU', s: AU } : { name: 'km', s: 1000 };
  restoring = null;
  sendThen({ cmd: 'load', bodies, opts: opts(), track, ghost: state.ghost, t: scene?.t ?? 0 }, () => hist.start());
  loadSeq = seq;
  if (!keepView) fit(bodies, span);
  simTarget = 0;
  syncAll();
}

function extent(list) {
  let e = 0;
  for (const a of list) for (const b of list) e = Math.max(e, Math.hypot(a.x[0] - b.x[0], a.x[1] - b.x[1]));
  return e;
}

function fit(bodies, span) {
  const list = bodies || bodiesNow();
  let lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
  for (const b of list) {
    const x = b.x;
    lo = [Math.min(lo[0], x[0]), Math.min(lo[1], x[1])];
    hi = [Math.max(hi[0], x[0]), Math.max(hi[1], x[1])];
  }
  const w = canvas.clientWidth || 800, h = canvas.clientHeight || 600;
  const ext = Math.max(span || 0, hi[0] - lo[0], hi[1] - lo[1], 1);
  state.view.mpp = (ext * 1.15) / Math.max(120, Math.min(w - 640 > 300 ? w - 640 : w, h - 160));
  state.view.cx = Number.isFinite(lo[0]) ? (lo[0] + hi[0]) / 2 : 0;
  state.view.cy = Number.isFinite(lo[1]) ? (lo[1] + hi[1]) / 2 : 0;
  if (span) { state.view.cx = 0; state.view.cy = 0; }
  dirty = true;
}

function bodiesNow() {
  const f = state.frame;
  if (!f) return [];
  return f.ids.map((id, i) => ({
    id, m: f.m[i], kind: f.kind[i], name: f.names[i], R: f.R ? f.R[i] : 0,
    x: [f.x[3 * i], f.x[3 * i + 1], f.x[3 * i + 2]],
    v: f.v ? [f.v[3 * i], f.v[3 * i + 1], f.v[3 * i + 2]] : [0, 0, 0],
  }));
}
function bodyById(id) {
  const f = state.frame;
  const i = f ? f.ids.indexOf(id) : -1;
  if (i < 0) return null;
  return { id, m: f.m[i], kind: f.kind[i], name: f.names[i], R: f.R ? f.R[i] : 0, x: [f.x[3 * i], f.x[3 * i + 1], f.x[3 * i + 2]], v: [f.v[3 * i], f.v[3 * i + 1], f.v[3 * i + 2]] };
}
const nameOf = (b) => b.name || (b.kind === 'test' ? `particle ${b.id}` : b.kind === 'bh' ? `black hole ${b.id}` : `star ${b.id}`);

/** The mass with the strongest pull at p (metres), leaving out body `skip`, or null. */
function dominant(p, skip = 0) {
  let best = null, g = 0;
  for (const b of bodiesNow()) {
    if (b.m <= 0 || b.id === skip) continue;
    const r = Math.hypot(p[0] - b.x[0], p[1] - b.x[1], (p[2] ?? 0) - b.x[2]);
    const a = b.m / Math.max(r * r, 1e-30);
    if (a > g) { g = a; best = { ...b, r }; }
  }
  return best;
}
function velocityOf(id) {
  const b = bodyById(id);
  return b ? b.v : [0, 0, 0];
}

function circularAt(p) {
  const d = dominant(p);
  if (!d) return null;
  const vc = C.circularSpeedPN(G0 * d.m, d.r, 0, cNow());
  const ux = (p[0] - d.x[0]) / d.r, uy = (p[1] - d.x[1]) / d.r;
  const vd = velocityOf(d.id);
  return { d, vc, v: [vd[0] - uy * vc, vd[1] + ux * vc] };
}

const starRadius = (mSun) => 6.957e8 * Math.max(0.1, Math.abs(mSun)) ** 0.8;

// ---------------------------------------------------------------- history: undo / redo / reset
// A step is the whole scene: bodies (with velocities), what is tracked, the physics and the mode.
// While a reload is on its way to the engine, the scene is the one being loaded.
let restoring = null;
function capture() {
  if (restoring) return structuredClone(restoring);
  const f = state.frame;
  return {
    sc: state.scenario.id,
    t: f?.t ?? 0,
    bodies: bodiesNow().map((b) => ({ id: b.id, m: b.m, kind: b.kind, R: b.R, name: b.name || '', x: b.x, v: b.v })),
    track: f?.track ?? [],
    o: { cf: state.cf, pn1: state.pn1, rr: state.rr, ghost: state.ghost },
    mode: state.mode,
  };
}
function restore(s) {
  restoring = s;
  state.scenario = scenarioById(s.sc) || state.scenario;
  Object.assign(state, { cf: s.o.cf, pn1: s.o.pn1, rr: s.o.rr, ghost: s.o.ghost, mode: s.mode });
  trails.clear();
  ghostTrails.clear();
  lastMeas = [];
  if (state.sel && !s.bodies.some((b) => b.id === state.sel)) state.sel = null;
  sendThen({ cmd: 'load', bodies: s.bodies, opts: opts(), track: s.track, ghost: s.o.ghost, t: s.t }, () => { restoring = null; });
  loadSeq = seq;
  syncAll();
}
// the address follows the history, a moment later (a slider drag commits every frame)
let hashTimer = 0;
const hist = new History(capture, restore, { onChange: () => { updHist?.(); clearTimeout(hashTimer); hashTimer = setTimeout(writeHash, 250); } });
let updHist = null;

/**
 * Before an edit: if the scene has run on since the last step, keep where it is now as a step, so
 * Undo takes back just this edit. A slider drag (same label, in quick succession) is one step.
 */
function beginEdit(label = '') {
  const L = hist.last;
  if (label && L.label === label && performance.now() - L.at < hist.mergeMs) return;
  hist.commit('');
}
const endEdit = (label = '') => () => hist.commit(label);

// ---------------------------------------------------------------- editing
/** Why Real mode refuses this change to body b, or ''. */
function refusal(b, patch) {
  if (state.mode !== 'real') return '';
  const m = patch.m ?? b.m;
  if (m < 0) return 'Negative mass is What-if only (switch at the top).';
  const v = patch.v ?? b.v;
  if (Math.hypot(v[0], v[1], v[2]) >= cNow()) return `At or past the speed of light (${fmt(c0 / 1000, 6)} km/s): What-if only.`;
  return '';
}

/** Put a patch into a snapshot straight away (the engine's answer follows), so edits show at once. */
function applyPreview(f, id, patch) {
  const i = f.ids.indexOf(id);
  if (i < 0) return;
  for (let d = 0; d < 3; d++) {
    if (patch.x) f.x[3 * i + d] = patch.x[d];
    if (patch.v && f.v) f.v[3 * i + d] = patch.v[d];
  }
  if (patch.m !== undefined) f.m[i] = patch.m;
  if (patch.kind) f.kind[i] = patch.kind;
}

/** Change one body. label: '' for a step of its own, a name for a slider drag (merged). Returns a refusal or ''. */
function editBody(id, patch, label = '') {
  const b = bodyById(id);
  if (!b) return 'That body is gone.';
  const why = refusal(b, patch);
  if (why) return why;
  beginEdit(label);
  applyPreview(state.frame, id, patch);
  lastMeas = [];
  sendThen({ cmd: 'set', id, body: patch }, (r) => { if (patch.x) trails.delete(id); hist.commit(label); });
  dirty = true;
  selDirty = true;
  return '';
}

/** Bodies still allowed in v1 (MAX_BODIES_V1); a message says so when a placement is refused. */
const roomLeft = () => Math.max(0, C.MAX_BODIES_V1 - bodiesNow().length);
const refuse = (what) => say(`The sandbox holds ${C.MAX_BODIES_V1} bodies in v1 (a worker version is planned). Delete one to add ${what}.`);

function addBody(p, vel, test) {
  if (roomLeft() < 1) { refuse('another body'); return; }
  const mKg = (state.neg && state.mode === 'whatif' ? -1 : 1) * state.newM * M_SUN;
  const body = test
    ? { m: 0, kind: 'test', x: [p[0], p[1], 0], v: [vel[0], vel[1], 0] }
    : { m: mKg, kind: state.kind, R: state.kind === 'star' ? starRadius(state.newM) : 0, x: [p[0], p[1], 0], v: [vel[0], vel[1], 0] };
  if (Math.hypot(vel[0], vel[1]) >= cNow() && state.mode === 'real') {
    const k = (0.99 * cNow()) / Math.hypot(vel[0], vel[1]);
    body.v = [vel[0] * k, vel[1] * k, 0];
    say('Thrown faster than light: kept to 0.99 c (Real mode).');
  }
  const d = dominant(p);
  beginEdit();
  sendThen({ cmd: 'add', body, trackWith: !test && d && bodiesNow().filter((b) => b.m !== 0).length === 1 ? d.id : 0 }, (r) => {
    if (r.added) state.sel = r.added;
    hist.commit();
  });
}

function addRing(p) {
  const c = circularAt(p);
  if (!c) return;
  const room = roomLeft();
  if (room < 1) { refuse('a ring'); return; }
  const N = Math.min(48, room);
  if (N < 48) say(`Only ${N} particles fit: the sandbox holds ${C.MAX_BODIES_V1} bodies in v1.`);
  const { d } = c;
  const vd = velocityOf(d.id);
  const bodies = [];
  for (let j = 0; j < N; j++) {
    const a = (2 * Math.PI * j) / N;
    const x = [d.x[0] + d.r * Math.cos(a), d.x[1] + d.r * Math.sin(a)];
    bodies.push({ m: 0, kind: 'test', x: [x[0], x[1], 0], v: [vd[0] - c.vc * Math.sin(a), vd[1] + c.vc * Math.cos(a), 0] });
  }
  beginEdit();
  sendThen({ cmd: 'add', bodies }, endEdit());
}

function deleteBody(id) {
  if (!bodyById(id)) return;
  beginEdit();
  if (state.sel === id) state.sel = null;
  sendThen({ cmd: 'remove', id }, endEdit());
}

/** A copy of the body on the same orbit 40° further round its attractor (or a little to the side). */
function duplicateBody(id) {
  const b = bodyById(id);
  if (!b) return;
  if (roomLeft() < 1) { refuse('a copy'); return; }
  const att = dominant(b.x, b.id);
  let x, v;
  if (att && Math.abs(att.m) >= Math.abs(b.m)) {
    const q = (40 * Math.PI) / 180, cq = Math.cos(q), sq = Math.sin(q);
    const rx = b.x[0] - att.x[0], ry = b.x[1] - att.x[1], wx = b.v[0] - att.v[0], wy = b.v[1] - att.v[1];
    x = [att.x[0] + cq * rx - sq * ry, att.x[1] + sq * rx + cq * ry, b.x[2]];
    v = [att.v[0] + cq * wx - sq * wy, att.v[1] + sq * wx + cq * wy, b.v[2]];
  } else {
    x = [b.x[0] + 24 * state.view.mpp, b.x[1], b.x[2]];
    v = b.v.slice();
  }
  beginEdit();
  sendThen({ cmd: 'add', body: { m: b.m, kind: b.kind, R: b.R, name: b.name ? `${b.name} copy` : '', x, v } }, (r) => {
    if (r.added) state.sel = r.added;
    hist.commit();
  });
}

/** The velocity for a circular orbit (1PN, harmonic coordinates) about the body's strongest attractor, same sense as now. */
function circularVelocity(b) {
  const att = dominant(b.x, b.id);
  if (!att) return null;
  const mt = att.m + b.m;
  const dx = b.x[0] - att.x[0], dy = b.x[1] - att.x[1];
  const rho = Math.hypot(dx, dy);
  if (!(rho > 0)) return null;
  const eta = b.m > 0 ? (att.m * b.m) / (mt * mt) : 0;
  const vc = state.pn1 ? C.circularSpeedPN(G0 * mt, att.r, eta, cNow()) : Math.sqrt((G0 * mt) / att.r);
  const o = C.osculatingOrbit(G0, cNow(), att.m, b.m, [dx, dy, b.x[2] - att.x[2]], [b.v[0] - att.v[0], b.v[1] - att.v[1], b.v[2] - att.v[2]]);
  const s = o.sense;
  return { att, v: [att.v[0] - (s * vc * dy) / rho, att.v[1] + (s * vc * dx) / rho, att.v[2]] };
}

let noteTimer = 0;
function say(text) {
  const el = $('selNote');
  el.textContent = text;
  el.hidden = !text;
  clearTimeout(noteTimer);
  if (text) noteTimer = setTimeout(() => { el.hidden = true; }, 6000);
}

// ---------------------------------------------------------------- trails
const trails = new Map(); // id -> [x, y, x, y, ...]
const ghostTrails = new Map();
let lastTrailT = -Infinity;
function pushTrails(r, prev) {
  const add = (map, f, cap) => {
    const keep = new Set(f.ids);
    for (const id of map.keys()) if (!keep.has(id)) map.delete(id);
    for (let i = 0; i < f.ids.length; i++) {
      const id = f.ids[i];
      const max = f.kind[i] === 'test' ? 40 : cap;
      let tr = map.get(id);
      if (!tr) map.set(id, (tr = []));
      const n = tr.length;
      const x = f.x[3 * i], y = f.x[3 * i + 1];
      if (n >= 2 && Math.hypot(x - tr[n - 2], y - tr[n - 1]) < 1.5 * state.view.mpp) continue;
      tr.push(x, y);
      if (tr.length > 2 * max) tr.splice(0, tr.length - 2 * max);
    }
  };
  // points the worker recorded between frames (masses only)
  for (const s of r.samples || []) {
    for (let k = 0; k < s.ids.length; k++) {
      const tr = trails.get(s.ids[k]);
      if (!tr) continue;
      const n = tr.length, x = s.xy[2 * k], y = s.xy[2 * k + 1];
      if (n >= 2 && Math.hypot(x - tr[n - 2], y - tr[n - 1]) < 1.5 * state.view.mpp) continue;
      tr.push(x, y);
      if (tr.length > 4800) tr.splice(0, tr.length - 4800);
    }
  }
  add(trails, r, 2400);
  if (r.ghost) add(ghostTrails, r.ghost, 2400);
  lastTrailT = r.t;
}

// ---------------------------------------------------------------- drawing
const canvas = $('view');
const ctx = canvas.getContext('2d');
let dirty = true;
const toPx = (x, y) => [canvas.clientWidth / 2 + (x - state.view.cx) / state.view.mpp, canvas.clientHeight / 2 - (y - state.view.cy) / state.view.mpp];
const toWorld = (px, py) => [state.view.cx + (px - canvas.clientWidth / 2) * state.view.mpp, state.view.cy - (py - canvas.clientHeight / 2) * state.view.mpp];
const COLORS = ['#ffb547', '#6fb7ff', '#ff7aa8', '#8be28b', '#c59bff', '#ffd966', '#66e0d0', '#ff9966'];
const colorOf = (id) => COLORS[(id - 1) % COLORS.length];
const bodyPx = (kind, m) => {
  const Rphys = kind === 'bh' ? (2 * G0 * Math.abs(m)) / (cNow() * cNow()) : 0;
  return Math.max(kind === 'bh' ? 4 : 3.5, Rphys / state.view.mpp);
};

const REF_PX = 70; // a velocity arrow (or a throw) this long = the circular speed there

/**
 * The selected body's velocity arrow: drawn relative to its attractor when that is at least as heavy
 * (so an orbit reads the same wherever the attractor drifts), else in the frame of the page; its
 * length is REF_PX × speed / circular speed, so the tip on the faint ring is a circular orbit.
 */
function arrowOf(b) {
  const att = dominant(b.x, b.id);
  const ref = att && Math.abs(att.m) >= Math.abs(b.m) ? att : null;
  const vref = ref ? ref.v : [0, 0, 0];
  const vc = att ? Math.sqrt((G0 * Math.abs(att.m + b.m)) / att.r) : 0.01 * cNow();
  const k = REF_PX / (vc || 1); // px per m/s
  const [px, py] = toPx(b.x[0], b.x[1]);
  const rel = [b.v[0] - vref[0], b.v[1] - vref[1]];
  const tip = [px + rel[0] * k, py - rel[1] * k];
  // a handle always a little away from the body, so a slow body can still be grabbed by it
  const L = Math.hypot(tip[0] - px, tip[1] - py);
  const dir = L > 1e-9 ? [(tip[0] - px) / L, (tip[1] - py) / L] : [0, -1];
  const handle = L >= 16 ? tip : [px + 16 * dir[0], py + 16 * dir[1]];
  return { att, ref, vref, vc, k, px, py, tip, handle, rel: Math.hypot(rel[0], rel[1]) };
}

function draw() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#04050a';
  ctx.fillRect(0, 0, w, h);
  const f = state.frame;
  if (!f) return;
  // trails
  if (state.trails) {
    const line = (tr, color, alpha, width) => {
      if (tr.length < 4) return;
      ctx.strokeStyle = color;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = width;
      ctx.beginPath();
      for (let k = 0; k < tr.length; k += 2) {
        const [px, py] = toPx(tr[k], tr[k + 1]);
        if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
    };
    for (const [id, tr] of ghostTrails) line(tr, '#9aa3b8', 0.35, 1);
    for (let i = 0; i < f.ids.length; i++) {
      const tr = trails.get(f.ids[i]);
      if (tr) line(tr, f.kind[i] === 'test' ? '#7f8aa3' : colorOf(f.ids[i]), f.kind[i] === 'test' ? 0.35 : 0.75, f.kind[i] === 'test' ? 0.8 : 1.4);
    }
    ctx.globalAlpha = 1;
  }
  // ghost bodies
  if (f.ghost) {
    for (let i = 0; i < f.ghost.ids.length; i++) {
      if (f.ghost.kind[i] === 'test') continue;
      const [px, py] = toPx(f.ghost.x[3 * i], f.ghost.x[3 * i + 1]);
      ctx.strokeStyle = '#9aa3b8';
      ctx.globalAlpha = 0.6;
      ctx.beginPath();
      ctx.arc(px, py, 4, 0, 2 * Math.PI);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  // bodies
  for (let i = 0; i < f.ids.length; i++) {
    const [px, py] = toPx(f.x[3 * i], f.x[3 * i + 1]);
    if (f.kind[i] === 'test') {
      ctx.fillStyle = '#cfd5e3';
      ctx.fillRect(px - 1, py - 1, 2, 2);
      continue;
    }
    const m = f.m[i];
    const rpx = bodyPx(f.kind[i], m);
    if (f.kind[i] === 'bh') {
      ctx.fillStyle = '#000';
      ctx.strokeStyle = m < 0 ? '#ff7a7a' : colorOf(f.ids[i]);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(px, py, rpx, 0, 2 * Math.PI);
      ctx.fill();
      ctx.stroke();
    } else {
      const g = ctx.createRadialGradient(px, py, 0, px, py, rpx * 2.2);
      g.addColorStop(0, m < 0 ? '#ffd0d0' : '#fff6dc');
      g.addColorStop(0.45, m < 0 ? '#ff7a7a' : colorOf(f.ids[i]));
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, rpx * 2.2, 0, 2 * Math.PI);
      ctx.fill();
    }
    if (f.names[i]) {
      ctx.fillStyle = '#cfd5e3';
      ctx.font = '12px system-ui, sans-serif';
      ctx.fillText(f.names[i], px + rpx + 4, py - rpx - 2);
    }
  }
  drawSelection();
  // placing preview
  if (drag && drag.place) {
    const [ax, ay] = drag.start;
    ctx.strokeStyle = '#ffb547';
    ctx.fillStyle = '#ffb547';
    ctx.lineWidth = 1.5;
    if (drag.circ) {
      ctx.globalAlpha = 0.4;
      ctx.beginPath();
      ctx.arc(ax, ay, REF_PX, 0, 2 * Math.PI);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    if (drag.tool === 'ring' && drag.circ) {
      const [dx, dy] = toPx(drag.circ.d.x[0], drag.circ.d.x[1]);
      ctx.globalAlpha = 0.6;
      ctx.beginPath();
      ctx.arc(dx, dy, Math.hypot(ax - dx, ay - dy), 0, 2 * Math.PI);
      ctx.stroke();
      ctx.globalAlpha = 1;
    } else if (drag.moved) {
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(drag.now[0], drag.now[1]);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(ax, ay, 4, 0, 2 * Math.PI);
    ctx.fill();
  }
}

/** The selected body: a ring round it, a faint line to its attractor, the circular-speed ring and the velocity arrow. */
function drawSelection() {
  const b = state.sel ? bodyById(state.sel) : null;
  if (!b) return;
  const A = arrowOf(b);
  const { px, py } = A;
  const rpx = b.kind === 'test' ? 2 : bodyPx(b.kind, b.m) * (b.kind === 'star' ? 1.6 : 1);
  const active = drag && drag.id === b.id;
  ctx.save();
  ctx.strokeStyle = '#ffd79a';
  ctx.lineWidth = 1.6;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.arc(px, py, rpx + 7, 0, 2 * Math.PI);
  ctx.stroke();
  if (A.att) {
    const [ax, ay] = toPx(A.att.x[0], A.att.x[1]);
    ctx.globalAlpha = 0.3;
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 5]);
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(ax, ay);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  // the ring: an arrow reaching it is the circular speed
  ctx.globalAlpha = active && drag.mode === 'vel' ? 0.55 : 0.22;
  ctx.strokeStyle = '#ffb547';
  ctx.beginPath();
  ctx.arc(px, py, REF_PX, 0, 2 * Math.PI);
  ctx.stroke();
  // the arrow
  ctx.globalAlpha = 1;
  ctx.strokeStyle = ctx.fillStyle = '#ffb547';
  ctx.lineWidth = 2;
  const [tx, ty] = A.tip;
  const L = Math.hypot(tx - px, ty - py);
  if (L > 3) {
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(tx, ty);
    ctx.stroke();
    const ux = (tx - px) / L, uy = (ty - py) / L;
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(tx - 9 * ux + 4.5 * uy, ty - 9 * uy - 4.5 * ux);
    ctx.lineTo(tx - 9 * ux - 4.5 * uy, ty - 9 * uy + 4.5 * ux);
    ctx.closePath();
    ctx.fill();
  }
  // the handle to drag
  ctx.beginPath();
  ctx.arc(A.handle[0], A.handle[1], 5.5, 0, 2 * Math.PI);
  ctx.fillStyle = '#04050a';
  ctx.fill();
  ctx.stroke();
  if (active || hoverHandle) {
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillStyle = '#ffd79a';
    const txt = drag?.mode === 'move' && active
      ? `${len(Math.hypot(b.x[0] - (A.att?.x[0] ?? 0), b.x[1] - (A.att?.x[1] ?? 0)))} from ${A.att ? nameOf(A.att) : 'the origin'}`
      : `${speedStr(A.rel)}${A.ref ? ` relative to ${nameOf(A.ref)}` : ''} · ${fmt(A.rel / A.vc, 3)} × circular`;
    // kept clear of the inspector on a wide screen
    const ins = innerWidth > 860 ? $('inspector').getBoundingClientRect().left : canvas.clientWidth;
    const tw = ctx.measureText(txt).width;
    const lx = Math.max(8, Math.min(A.handle[0] + 10, Math.min(canvas.clientWidth, ins) - tw - 10));
    ctx.fillText(txt, lx, A.handle[1] - 10);
  }
  ctx.restore();
}

function syncScale() {
  const target = 110 * state.view.mpp;
  const e = Math.floor(Math.log10(target));
  let best = 10 ** e;
  for (const m of [1, 2, 5, 10]) if (m * 10 ** e <= target * 1.45) best = m * 10 ** e;
  // round AU-scale bars to AU when that reads better
  let label = len(best);
  if (best > 0.05 * AU && best < 1e4 * AU) {
    const au = target / AU;
    const ea = Math.floor(Math.log10(au));
    let ba = 10 ** ea;
    for (const m of [1, 2, 5, 10]) if (m * 10 ** ea <= au * 1.45) ba = m * 10 ** ea;
    best = ba * AU;
    label = `${fmt(ba)} AU`;
  }
  $('sbBar').style.width = `${(best / state.view.mpp).toFixed(1)}px`;
  $('sbLbl').textContent = label;
}

// ---------------------------------------------------------------- readings
const evLog = [];
function logEvent(ev) {
  evLog.push(ev);
  const li = document.createElement('li');
  li.textContent = `${secs(ev.t)}: ${ev.text}`;
  const box = $('events');
  box.appendChild(li);
  while (box.children.length > 40) box.removeChild(box.firstChild);
  box.scrollTop = box.scrollHeight;
}

function validity() {
  const reasons = [];
  const f = state.frame;
  if (state.cf !== 1) reasons.push(`c is ${fmt(state.cf)} of its real value`);
  if (f && f.m.some((m) => m < 0)) reasons.push('negative mass');
  if (f && f.v) {
    const c2 = cNow() ** 2;
    for (let i = 0; i < f.ids.length; i++) {
      if (f.v[3 * i] ** 2 + f.v[3 * i + 1] ** 2 + f.v[3 * i + 2] ** 2 >= c2) { reasons.push('a body at or past the speed of light'); break; }
    }
  }
  return { mode: reasons.length ? 'whatif' : 'real', reasons };
}

function syncReadings() {
  const f = state.frame;
  if (!f) return;
  const nMass = f.m.filter((m) => m !== 0).length;
  const nTest = f.ids.length - nMass;
  const pn = f.pn;
  const rows = [
    ['Time', secs(f.t)],
    ['Bodies', `${nMass} mass${nMass === 1 ? '' : 'es'}${nTest ? `, ${nTest} test particle${nTest === 1 ? '' : 's'}` : ''}`],
    ['PN parameter', `${fmt(pn.max, 3)} (GM/rc² ${fmt(pn.potential, 2)}, v²/c² ${fmt(pn.speed, 2)})`],
    ['Speed of light', `${fmt(cNow())} m/s${state.cf !== 1 ? ` (×${fmt(state.cf)})` : ''}`],
    ['Integrator steps', String(f.steps)],
  ];
  $('readings').innerHTML = rows.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('');
  const badge = $('pnBadge');
  badge.textContent = pn.max < 0.01 ? 'PN: fine' : pn.max < 0.1 ? 'PN: stretching' : 'PN: breaking down';
  badge.className = `badge ${pn.max < 0.01 ? '' : pn.max < 0.1 ? 'mid' : 'warn'}`;
  badge.title = `The largest GM/(rc²) or v²/c² is ${fmt(pn.max, 3)}. 1PN errors are of order its square; past ~0.1 the expansion is no longer trustworthy.`;

  const name = (id) => { const i = f.ids.indexOf(id); return i >= 0 ? f.names[i] || `body ${id}` : lastMeasNames[id] || `body ${id}`; };
  // remembered while PN still holds, so a merger leaves the last trustworthy numbers on show
  if (f.meas.length && f.pn.max < 0.05) { lastMeas = f.meas; lastMeasNames = Object.fromEntries(f.ids.map((id, i) => [id, f.names[i]])); }
  const meas = f.meas.length ? f.meas : lastMeas;
  const gone = !f.meas.length && lastMeas.length;
  $('pairs').innerHTML = meas.length ? (gone ? '<p class="hint-sm">The pair merged. Last readings while post-Newtonian gravity still held (PN parameter below 0.05):</p>' : '') + meas.map((q) => {
    const lines = [];
    if (q.semiMajor) lines.push(['a, e', `${len(q.semiMajor)}, ${fmt(q.ecc, 4)}`]);
    if (q.period) lines.push(['Period', secs(q.period)]);
    if (q.semiMajor > 0) {
      const i1 = f.ids.indexOf(q.a), i2 = f.ids.indexOf(q.b);
      const mm = i1 >= 0 && i2 >= 0 ? f.m[i1] + f.m[i2] : NaN;
      if (Number.isFinite(mm)) lines.push(['GM/(ac²)', fmt((G0 * mm) / (q.semiMajor * cNow() ** 2), 3)]);
    }
    lines.push(['Orbits seen', String(q.orbits)]);
    if (q.advance !== null) {
      const ok = q.predictedAdvance ? Math.abs(q.advance / q.predictedAdvance - 1) : null;
      lines.push(['Periapsis advance / orbit', `${angle(q.advance)}`]);
      lines.push(['1PN prediction 6πGm/c²a(1−e²)', `${angle(q.predictedAdvance)}${ok !== null ? ` <span class="ok">(${ok < 1e-3 ? '< 0.1%' : fmt(100 * ok, 2) + '%'} off)</span>` : ''}`]);
    } else lines.push(['Periapsis advance', q.ecc !== null && q.ecc < 0.3 && q.orbits >= 2 ? 'none to measure: the orbit is (nearly) circular' : 'after two periapsis passages']);
    if (state.rr && q.predictedDadt) {
      // a measurable rate only: the shrink per orbit must beat the 1PN wobble of the osculating a (~ GM/c² ≈ ε a)
      const eps = q.period ? (4 * Math.PI ** 2 * q.semiMajor ** 2) / (q.period ** 2 * cNow() ** 2) : 1;
      const shrink = Math.abs(q.predictedDadt) * q.period;
      if (shrink > 3e-3 * eps * q.semiMajor) {
        lines.push(['da/dt measured', q.dadt !== null ? speedStr(q.dadt) : 'after two orbits']);
        lines.push(['Peters (leading order)', speedStr(q.predictedDadt)]);
        lines.push(['', '<span class="hint-sm">Peters is the leading term: the gap grows to a few × GM/(ac²) as 1PN changes the orbit\'s energy and shape.</span>']);
      } else lines.push(['Orbit shrinking (Peters)', `${speedStr(q.predictedDadt)}: too slow to measure here`]);
      const i1 = f.ids.indexOf(q.a), i2 = f.ids.indexOf(q.b);
      if (q.ecc < 0.1 && i1 >= 0 && i2 >= 0 && f.m[i1] > 0 && f.m[i2] > 0) lines.push(['Merger in (Peters, circular)', secs(C.petersTime(G0, cNow(), f.m[i1], f.m[i2], q.semiMajor))]);
    }
    return `<div class="pair"><h4>${name(q.a)} – ${name(q.b)}</h4><dl class="kv">${lines.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('')}</dl></div>`;
  }).join('') : '<p class="hint-sm">Two-body scenarios measure the precession and the inspiral rate here. Placing a single mass round another one starts it.</p>';

  const v = validity();
  const b = $('badge');
  b.textContent = v.mode === 'real' ? 'Real' : `What-if: ${v.reasons[0]}`;
  b.title = v.mode === 'real' ? 'Measured constants, positive masses, slower than light' : `What-if: ${v.reasons.join('; ')}`;
  b.className = `badge${v.mode === 'real' ? '' : ' whatif'}`;
  $('validity').textContent = `${v.mode === 'real' ? 'Real inputs: measured constants, positive masses, everything slower than light.' : `What-if: ${v.reasons.join('; ')}.`} Approximate method: post-Newtonian gravity (1PN Einstein–Infeld–Hoffmann${state.rr ? ' + 2.5PN radiation reaction' : ''}), an expansion that holds while the PN parameter is small. Every body sees the others' fields; test particles do not pull.`;
  const T = f.tree;
  $('approx').textContent = T ? 'Approximate: 1PN + 2.5PN, tree' : 'Approximate: 1PN + 2.5PN';
  $('engineInfo').textContent = engineNote + (T
    ? ` Many masses (${T.n}): a Barnes–Hut tree (θ = ${T.theta}, cells pull with their monopole and quadrupole, about 0.05% error in the pull). Each body gets Newton pairwise from about ${fmt(T.pairs, 2)} near masses and from cells beyond; PN terms only from near masses that pull at least 0.1% of its total (${fmt(T.pnPairs, 2)} per body).`
    : ' Every pair of masses is summed exactly.');
  $('simT').textContent = secs(f.t);
  $('lag').textContent = drag && drag.edit ? 'paused while you drag' : lagRatio < 0.97 && state.playing ? `running at ${fmt(100 * lagRatio, 2)}% of the asked speed` : '';
}

// ---------------------------------------------------------------- the inspector's "Selected body"
const selFields = {};
let selDirty = true;
const selB = () => (state.sel ? bodyById(state.sel) : null);
/** the scene has depth (the cluster's tilted orbits): show z and v_z too */
const is3D = () => { const f = state.frame; if (!f) return false; for (let i = 0; i < f.ids.length; i++) if (f.x[3 * i + 2] !== 0 || f.v[3 * i + 2] !== 0) return true; return false; };
/** slider scale of a velocity component: ±2.5 × the circular speed there, about the arrow's reference */
const vScale = (b) => { const A = arrowOf(b); return { vref: A.vref, S: 2.5 * A.vc }; };

function buildSelFields() {
  const box = $('selFields');
  const mk = (spec) => { const f = field(spec); selFields[spec.id] = f; box.appendChild(f.el); return f; };
  mk({
    id: 'mass', label: 'Mass', unit: 'M☉', min: -6, max: 10, step: 0.01, lo: -1e12, hi: 1e12, digits: 5,
    toSlider: (v) => Math.log10(Math.max(Math.abs(v), 1e-6)),
    fromSlider: (s) => ((selB()?.m ?? 1) < 0 ? -1 : 1) * 10 ** s,
    get: () => (selB()?.m ?? 0) / M_SUN,
    show: () => { const b = selB(); return b && b.kind === 'bh' ? `horizon ${len((2 * G0 * Math.abs(b.m)) / cNow() ** 2)}` : ''; },
    set: (v, how) => {
      const b = selB();
      if (!b) return 'Nothing selected.';
      if (b.kind === 'test') return 'A test particle has no mass: make it a star or a black hole first.';
      if (v === 0) return 'Zero mass is a test particle: pick that kind above.';
      return editBody(b.id, { m: v * M_SUN }, how === 'slide' ? 'mass' : '') || undefined;
    },
  });
  const halfW = () => (canvas.clientWidth / 2) * state.view.mpp, halfH = () => (canvas.clientHeight / 2) * state.view.mpp;
  const axes = [['x', 0, () => state.view.cx, halfW], ['y', 1, () => state.view.cy, halfH], ['z', 2, () => 0, halfW]];
  for (const [ax, d, centre, half] of axes) {
    mk({
      id: ax, label: `Position ${ax}`, unit: state.len.name, min: -1, max: 1, step: 0.001, lo: -Infinity, hi: Infinity, digits: 6,
      help: d === 0 ? 'The sliders span the view; type any value.' : '',
      toSlider: (u) => (u * state.len.s - centre()) / half(),
      fromSlider: (s) => (centre() + s * half()) / state.len.s,
      get: () => (selB()?.x[d] ?? 0) / state.len.s,
      set: (u, how) => {
        const b = selB();
        if (!b) return 'Nothing selected.';
        const x = b.x.slice();
        x[d] = u * state.len.s;
        return editBody(b.id, { x }, how === 'slide' ? `x${d}` : '') || undefined;
      },
    });
  }
  for (const [ax, d] of [['vx', 0], ['vy', 1], ['vz', 2]]) {
    mk({
      id: ax, label: `Velocity ${ax.replace('v', 'v<sub>')}</sub>`, unit: 'km/s', min: -1, max: 1, step: 0.001, lo: -Infinity, hi: Infinity, digits: 5,
      help: d === 0 ? 'Sliders: ±2.5 × the circular speed, about the attractor.' : '',
      toSlider: (vk) => { const b = selB(); if (!b) return 0; const { vref, S } = vScale(b); return (vk * 1000 - vref[d]) / S; },
      fromSlider: (s) => { const b = selB(); if (!b) return 0; const { vref, S } = vScale(b); return (vref[d] + s * S) / 1000; },
      get: () => (selB()?.v[d] ?? 0) / 1000,
      set: (vk, how) => {
        const b = selB();
        if (!b) return 'Nothing selected.';
        const v = b.v.slice();
        v[d] = vk * 1000;
        return editBody(b.id, { v }, how === 'slide' ? `v${d}` : '') || undefined;
      },
    });
  }
}

function setKind(k) {
  const b = selB();
  if (!b || b.kind === k) return;
  const patch = { kind: k };
  if (k === 'test') { massMemory.set(b.id, b.m); patch.m = 0; }
  else {
    if (b.kind === 'test') {
      let m = massMemory.get(b.id) ?? state.newM * M_SUN;
      if (state.mode === 'real') m = Math.abs(m);
      patch.m = m;
    }
    if (k === 'star' && !(b.R > 0)) patch.R = starRadius((patch.m ?? b.m) / M_SUN);
  }
  const why = editBody(b.id, patch);
  if (why) say(why);
}
const massMemory = new Map();

function syncSelected() {
  selDirty = false;
  const b = selB();
  $('selBox').hidden = !b;
  $('selHint').hidden = !!b;
  $('inspBtn').classList.toggle('has-sel', !!b);
  if (!b) return;
  $('selName').textContent = `${nameOf(b)}${b.m < 0 ? ' (negative mass)' : ''}`;
  for (const btn of document.querySelectorAll('#selKind button')) btn.setAttribute('aria-checked', String(btn.dataset.k === b.kind));
  const deep = is3D();
  selFields.z.el.hidden = selFields.vz.el.hidden = !deep;
  for (const id of ['x', 'y', 'z']) selFields[id].el.querySelector('.unit').textContent = state.len.name;
  selFields.mass.setLocked(b.kind === 'test', 'A test particle has no mass: make it a star or a black hole first.');
  for (const f of Object.values(selFields)) f.sync();

  // readings about the strongest attractor
  const att = dominant(b.x, b.id);
  const rows = [];
  if (!att) {
    $('selAbout').textContent = 'Orbit';
    rows.push(['', 'No other mass pulls on it.']);
    rows.push(['Speed', speedStr(Math.hypot(...b.v))]);
  } else {
    $('selAbout').textContent = `Orbit about ${nameOf(att)}`;
    const r = [0, 1, 2].map((d) => b.x[d] - att.x[d]);
    const v = [0, 1, 2].map((d) => b.v[d] - att.v[d]);
    const o = C.osculatingOrbit(G0, cNow(), att.m, b.m, r, v);
    rows.push(['Distance', len(o.r)]);
    rows.push(['Relative speed', speedStr(o.speed)]);
    rows.push(['… / circular speed', fmt(o.speed / o.vCirc, 3)]);
    rows.push(['… / c', fmt(o.speed / cNow(), 3)]);
    rows.push(['GM/(rc²)', fmt((G0 * Math.abs(att.m + b.m)) / (o.r * cNow() ** 2), 3)]);
    if (o.bound) {
      rows.push(['a, e <small>(Newtonian two-body)</small>', `${len(o.a)}, ${fmt(o.e, 4)}`]);
      rows.push(['Period', secs(o.period)]);
      rows.push(['Periapsis – apoapsis', `${len(o.periapsis)} – ${len(o.apoapsis)}`]);
      rows.push(['1PN periapsis advance / orbit', `${angle(o.advance)}${state.pn1 ? '' : ' (1PN is off)'}`]);
      rows.push(['', '<span class="hint-sm">6πG(M + m)/(c²a(1 − e²)) from the osculating orbit; Newtonian elements, which wobble slightly at 1PN</span>']);
    } else rows.push(['Orbit', `unbound (e = ${fmt(o.e, 3)})`]);
  }
  $('selRead').innerHTML = rows.map(([a, c]) => (a ? `<dt>${a}</dt><dd>${c}</dd>` : `<dd class="wide">${c}</dd>`)).join('');
}

// ---------------------------------------------------------------- controls
let cField = null;
function syncControls() {
  for (const b of document.querySelectorAll('#mode button')) b.setAttribute('aria-checked', String(b.dataset.mode === state.mode));
  for (const b of document.querySelectorAll('#tool button')) b.setAttribute('aria-checked', String(b.dataset.t === state.tool));
  for (const b of document.querySelectorAll('#kind button')) b.setAttribute('aria-checked', String(b.dataset.k === state.kind));
  canvas.classList.toggle('pan', state.tool === 'select');
  $('newMLbl').textContent = `${state.neg && state.mode === 'whatif' ? '−' : ''}${fmt(state.newM)} M☉`;
  $('newM').value = Math.log10(state.newM);
  $('negWrap').hidden = state.mode !== 'whatif';
  $('pn1').checked = state.pn1;
  $('rr').checked = state.rr;
  $('ghostOn').checked = state.ghost;
  $('trails').checked = state.trails;
  cField.setLocked(state.mode === 'real', 'Real mode: c is its measured value. Switch to What-if to change it.');
  cField.sync();
  $('playBtn').textContent = state.playing ? '❚❚' : '▶';
  $('speed').value = state.speedLog;
  $('speedLbl').textContent = `${secs(10 ** state.speedLog)} per s`;
  for (const b of document.querySelectorAll('#scenarios button')) b.setAttribute('aria-current', String(b.dataset.id === state.scenario?.id));
  $('scText').textContent = state.scenario?.text || '';
}

function syncAll() {
  syncControls();
  syncReadings();
  syncScale();
  syncSelected();
  dirty = true;
}

/** Real: c back to its measured value, negative masses removed, anything at c or faster slowed to 0.99 c. One undoable step. */
function setMode(mode) {
  beginEdit();
  const msgs = [];
  if (mode === 'real') {
    const notes = [];
    if (state.cf !== 1) { state.cf = 1; msgs.push({ cmd: 'opts', opts: opts() }); notes.push('c back to its measured value'); }
    const neg = bodiesNow().filter((b) => b.m < 0);
    for (const b of neg) msgs.push({ cmd: 'remove', id: b.id });
    if (neg.length) notes.push(`${neg.length} negative mass${neg.length > 1 ? 'es' : ''} removed`);
    const fast = bodiesNow().filter((b) => b.m >= 0 && Math.hypot(...b.v) >= cNow());
    for (const b of fast) { const k = (0.99 * cNow()) / Math.hypot(...b.v); msgs.push({ cmd: 'set', id: b.id, body: { v: b.v.map((q) => q * k) } }); }
    if (fast.length) notes.push(`${fast.length} bod${fast.length > 1 ? 'ies' : 'y'} slowed to 0.99 c`);
    state.neg = false;
    if (notes.length) logEvent({ t: state.frame?.t ?? 0, text: `Back to Real: ${notes.join(', ')}.` });
  }
  state.mode = mode;
  if (msgs.length) msgs.forEach((m, i) => (i === msgs.length - 1 ? sendThen(m, endEdit()) : send(m)));
  else hist.commit();
  syncAll();
}

/** Physics options (1PN, radiation, ghost, c) as an undoable step. */
function setPhysics(change, label = '') {
  beginEdit(label);
  change();
  sendThen({ cmd: 'opts', opts: opts() }, endEdit(label));
  syncAll();
}

// ---------------------------------------------------------------- input
const pointers = new Map();
let drag = null;
let pinch = null;
let hoverHandle = false;

/** What is under the pointer: the selected body's arrow handle, a body (masses first), or nothing. */
function hitTest(px, py, touch) {
  const f = state.frame;
  if (!f) return null;
  const tol = touch ? 22 : 12;
  const sb = selB();
  if (sb) {
    const A = arrowOf(sb);
    if (Math.hypot(px - A.handle[0], py - A.handle[1]) <= tol) return { handle: true, id: sb.id };
  }
  let best = null, bd = Infinity;
  for (let i = 0; i < f.ids.length; i++) {
    const [bx, by] = toPx(f.x[3 * i], f.x[3 * i + 1]);
    const d = Math.hypot(px - bx, py - by);
    const test = f.kind[i] === 'test';
    const reach = test ? (touch ? 14 : 7) : Math.max(tol, bodyPx(f.kind[i], f.m[i]) * (f.kind[i] === 'star' ? 2.2 : 1) + 4);
    if (d > reach) continue;
    const score = d + (test ? 1e6 : 0); // a mass wins over a particle nearby
    if (score < bd) { bd = score; best = { id: f.ids[i] }; }
  }
  return best;
}

function finishDrag(d) {
  if (!d.edit) return;
  // the last position or velocity, then one undo step for the whole drag
  sendThen({ cmd: 'set', id: d.id, body: d.preview || {} }, (r) => {
    if (d.mode === 'move') trails.delete(d.id);
    hist.commit();
  });
}

canvas.addEventListener('pointerdown', (e) => {
  try { canvas.setPointerCapture(e.pointerId); } catch {}
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 2) {
    if (drag) finishDrag(drag);
    drag = null;
    const [a, b] = [...pointers.values()];
    pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), mpp: state.view.mpp };
    return;
  }
  const start = [e.offsetX, e.offsetY];
  const touch = e.pointerType === 'touch';
  if (state.tool === 'select') {
    const hit = hitTest(start[0], start[1], touch);
    if (hit && hit.handle) {
      const b = selB();
      const A = arrowOf(b);
      drag = { mode: 'vel', id: b.id, start, now: start, moved: false, v0: b.v.slice(), perPx: 1 / A.k };
    } else if (hit) {
      const b = bodyById(hit.id);
      state.sel = hit.id;
      selDirty = true;
      const w = toWorld(...start);
      drag = { mode: 'move', id: hit.id, start, now: start, moved: false, off: [b.x[0] - w[0], b.x[1] - w[1]], z: b.x[2] };
    } else drag = { mode: 'pan', start, now: start, moved: false };
  } else {
    drag = { place: true, tool: state.tool, start, now: start, moved: false, circ: circularAt(toWorld(...start)) };
  }
  dirty = true;
});
canvas.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId);
  if (!p) {
    // hover: show what a press would grab
    if (state.tool !== 'select' || e.pointerType === 'touch') return;
    const hit = hitTest(e.offsetX, e.offsetY, false);
    const h = !!(hit && hit.handle);
    canvas.style.cursor = h ? 'crosshair' : hit ? 'pointer' : '';
    if (h !== hoverHandle) { hoverHandle = h; dirty = true; }
    return;
  }
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX;
  p.y = e.clientY;
  if (pinch && pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    state.view.mpp = (pinch.mpp * pinch.d) / Math.max(10, Math.hypot(a.x - b.x, a.y - b.y));
    syncScale();
    dirty = true;
    return;
  }
  if (!drag) return;
  drag.now = [e.offsetX, e.offsetY];
  if (Math.hypot(drag.now[0] - drag.start[0], drag.now[1] - drag.start[1]) > (e.pointerType === 'touch' ? 8 : 4)) drag.moved = true;
  if (drag.mode === 'pan' || (!drag.mode && !drag.place)) {
    state.view.cx -= dx * state.view.mpp;
    state.view.cy += dy * state.view.mpp;
    syncScale();
  } else if ((drag.mode === 'move' || drag.mode === 'vel') && drag.moved) {
    const b = bodyById(drag.id);
    if (!b) { drag = null; return; }
    if (!drag.edit) { beginEdit(); drag.edit = true; } // the integration waits while a body is dragged
    if (drag.mode === 'move') {
      const w = toWorld(...drag.now);
      drag.preview = { x: [w[0] + drag.off[0], w[1] + drag.off[1], drag.z] };
    } else {
      let v = [drag.v0[0] + (drag.now[0] - drag.start[0]) * drag.perPx, drag.v0[1] - (drag.now[1] - drag.start[1]) * drag.perPx, drag.v0[2]];
      const s = Math.hypot(...v);
      if (s >= cNow() && state.mode === 'real') { v = v.map((q) => (q * 0.999 * cNow()) / s); say('Real mode keeps it below the speed of light (What-if lets it go faster).'); }
      drag.preview = { v };
    }
    applyPreview(state.frame, drag.id, drag.preview);
    if (drag.mode === 'move') trails.delete(drag.id);
    // one 'set' in flight at a time; the newest position goes next
    if (!drag.inFlight) {
      const d = drag;
      d.inFlight = true;
      sendThen({ cmd: 'set', id: d.id, body: d.preview }, () => { d.inFlight = false; });
    }
    lastMeas = [];
    selDirty = true;
  }
  dirty = true;
});
const up = (e) => {
  pointers.delete(e.pointerId);
  if (pointers.size < 2) pinch = null;
  if (!drag || pointers.size) { if (!pointers.size) drag = null; return; }
  const d = drag;
  drag = null;
  dirty = true;
  selDirty = true;
  if (d.mode === 'pan') { if (!d.moved && state.sel) state.sel = null; return; }
  if (d.mode === 'move' || d.mode === 'vel') { finishDrag(d); return; }
  if (!d.place) return;
  const p = toWorld(...d.start);
  if (d.tool === 'ring') { addRing(p); return; }
  let vel;
  if (!d.moved) vel = d.circ ? d.circ.v : [0, 0];
  else {
    const scale = (d.circ ? d.circ.vc : 0.01 * cNow()) / REF_PX;
    const base = d.circ ? velocityOf(d.circ.d.id) : [0, 0];
    vel = [base[0] + (d.now[0] - d.start[0]) * scale, base[1] - (d.now[1] - d.start[1]) * scale];
  }
  addBody(p, vel, d.tool === 'test');
};
canvas.addEventListener('pointerup', up);
canvas.addEventListener('pointercancel', up);
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const before = toWorld(e.offsetX, e.offsetY);
  state.view.mpp *= Math.exp(e.deltaY * 0.0015);
  const after = toWorld(e.offsetX, e.offsetY);
  state.view.cx += before[0] - after[0];
  state.view.cy += before[1] - after[1];
  syncScale();
  dirty = true;
}, { passive: false });
window.addEventListener('keydown', (e) => {
  const t = e.target;
  if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.tagName === 'SELECT')) return;
  if ((e.key === 'Delete' || e.key === 'Backspace') && state.sel) { e.preventDefault(); deleteBody(state.sel); }
  else if (e.key === 'Escape' && state.sel) { state.sel = null; syncSelected(); dirty = true; }
});

// ---------------------------------------------------------------- wiring
const box = $('scenarios');
for (const sc of SCENARIOS) {
  const b = document.createElement('button');
  b.textContent = sc.title;
  b.dataset.id = sc.id;
  if (sc.whatIf) b.className = 'whatif';
  b.addEventListener('click', () => load(sc));
  box.appendChild(b);
}
cField = field({
  id: 'c', label: 'Speed of light', unit: '× c', min: -3, max: 0, step: 0.01, lo: 1e-3, hi: 1e3, digits: 4,
  help: 'What-if only: a slower c makes everything more relativistic (precession grows as 1/c², radiation as 1/c⁵).',
  toSlider: (v) => Math.log10(v),
  fromSlider: (s) => (Math.abs(s) < 0.01 ? 1 : 10 ** s),
  get: () => state.cf,
  show: () => `${fmt(cNow())} m/s`,
  set: (v, how) => {
    if (state.mode === 'real' && v !== 1) return 'Real mode: c is its measured value. Switch to What-if to change it.';
    if (v === state.cf) return undefined;
    setPhysics(() => { state.cf = v; }, how === 'slide' ? 'c' : '');
    return undefined;
  },
});
$('cBox').appendChild(cField.el);
buildSelFields();
updHist = historyButtons($('histRow'), hist, { resetTitle: 'Back to how this scenario started (undoable)' });
bindHistoryKeys(hist);

$('mode').addEventListener('click', (e) => { const m = e.target.dataset.mode; if (m && m !== state.mode) setMode(m); });
$('tool').addEventListener('click', (e) => { const t = e.target.dataset.t; if (t) { state.tool = t; canvas.style.cursor = ''; syncControls(); } });
$('kind').addEventListener('click', (e) => { const k = e.target.dataset.k; if (k) { state.kind = k; syncControls(); } });
$('selKind').addEventListener('click', (e) => { const k = e.target.closest('[data-k]')?.dataset.k; if (k) setKind(k); });
$('newM').addEventListener('input', (e) => { state.newM = 10 ** parseFloat(e.target.value); syncControls(); });
$('neg').addEventListener('change', (e) => { state.neg = e.target.checked; syncControls(); });
$('pn1').addEventListener('change', (e) => setPhysics(() => { state.pn1 = e.target.checked; }));
$('rr').addEventListener('change', (e) => setPhysics(() => { state.rr = e.target.checked; }));
$('ghostOn').addEventListener('change', (e) => {
  beginEdit();
  state.ghost = e.target.checked;
  ghostTrails.clear();
  sendThen({ cmd: 'ghost', on: state.ghost }, endEdit());
  syncAll();
});
$('trails').addEventListener('change', (e) => { state.trails = e.target.checked; dirty = true; });
$('speed').addEventListener('input', (e) => {
  let v = parseFloat(e.target.value);
  if (Math.abs(v - Math.round(v)) < 0.08) v = Math.round(v);
  state.speedLog = v;
  syncControls();
});
$('playBtn').addEventListener('click', () => { state.playing = !state.playing; syncControls(); });
$('restartBtn').addEventListener('click', () => hist.reset());
$('clearBtn').addEventListener('click', () => {
  beginEdit();
  state.scenario = CUSTOM;
  state.sel = null;
  trails.clear();
  ghostTrails.clear();
  sendThen({ cmd: 'load', bodies: [], opts: opts(), track: [], ghost: state.ghost, t: state.frame?.t ?? 0 }, endEdit());
  loadSeq = seq;
  syncAll();
});
$('selDel').addEventListener('click', () => { if (state.sel) deleteBody(state.sel); });
$('selDup').addEventListener('click', () => { if (state.sel) duplicateBody(state.sel); });
$('selCirc').addEventListener('click', () => {
  const b = selB();
  if (!b) return;
  const c = circularVelocity(b);
  if (!c) { say('No other mass to orbit.'); return; }
  const why = editBody(b.id, { v: c.v });
  say(why || `Circular about ${nameOf(c.att)}.`);
});
$('fitBtn').addEventListener('click', () => { fit(null, 0); syncScale(); });
$('shelfBtn').addEventListener('click', () => { $('shelf').classList.toggle('open'); $('inspector').classList.remove('open'); });
$('inspBtn').addEventListener('click', () => { $('inspector').classList.toggle('open'); $('shelf').classList.remove('open'); });
window.addEventListener('resize', () => { dirty = true; syncScale(); });

// ---------------------------------------------------------------- the address
// A plain scenario: #s=mercury. An edited scene also carries its bodies, so a link reproduces it:
//   b=id,kind,m,x,y,vx,vy[,z,vz[,R[,name]]];…  (kind b/s/t; m in M☉; SI metres and m/s; 6 digits)
// plus t (s), sp (log10 of the playback speed), c (× c), pn=0, rr=0, g=1 (ghost), w=1 (What-if), tr=1-2_…
const g6 = (v) => (v === 0 ? '0' : String(+v.toPrecision(6)).replace('e+', 'e'));
const KCODE = { bh: 'b', star: 's', test: 't' }, KNAME = { b: 'bh', s: 'star', t: 'test' };
function encodeBodies(list) {
  return list.map((b) => {
    const f = [b.id, KCODE[b.kind] || 's', g6(b.m / M_SUN), g6(b.x[0]), g6(b.x[1]), g6(b.v[0]), g6(b.v[1])];
    const name = (b.name || '').replace(/[,;&=#%+]/g, ' ').trim();
    const R = b.kind === 'star' ? b.R || 0 : 0;
    if (b.x[2] || b.v[2] || R || name) f.push(g6(b.x[2]), g6(b.v[2]));
    if (R || name) f.push(g6(R));
    if (name) f.push(encodeURIComponent(name));
    return f.join(',');
  }).join(';');
}
function decodeBodies(text) {
  const out = [];
  for (const part of text.split(';')) {
    const f = part.split(',');
    if (f.length < 7) continue;
    const n = (k) => { const v = parseFloat(f[k]); return Number.isFinite(v) ? v : 0; };
    const kind = KNAME[f[1]] || 'star';
    out.push({ id: Math.max(1, Math.round(n(0))), kind, m: kind === 'test' ? 0 : n(2) * M_SUN, x: [n(3), n(4), n(7)], v: [n(5), n(6), n(8)], R: n(9), name: f[10] || '' });
  }
  return out;
}
const sceneKey = (s) => JSON.stringify({ ...s, t: 0 });
function writeHash() {
  const cur = hist.stack[hist.i];
  const edited = cur && hist.baseline && (state.fromLink || sceneKey(cur) !== sceneKey(hist.baseline));
  let h;
  if (!edited) h = `s=${state.scenario.id}`;
  else {
    const p = [`s=${cur.sc}`, `t=${g6(cur.t)}`, `sp=${state.speedLog.toFixed(2)}`];
    if (cur.o.cf !== 1) p.push(`c=${g6(cur.o.cf)}`);
    if (!cur.o.pn1) p.push('pn=0');
    if (!cur.o.rr) p.push('rr=0');
    if (cur.o.ghost) p.push('g=1');
    if (cur.mode === 'whatif') p.push('w=1');
    if (cur.track.length) p.push(`tr=${cur.track.map(([a, b]) => `${a}-${b}`).join('_')}`);
    p.push(`b=${cur.bodies.length <= 1000 ? encodeBodies(cur.bodies) : ''}`);
    h = p.join('&');
  }
  if (location.hash.slice(1) !== h) history.replaceState(null, '', `#${h}`);
}
function readHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  const sc = scenarioById(p.get('s')) || SCENARIOS[0];
  if (!p.has('b')) return { sc: sc.id === 'custom' ? SCENARIOS[SCENARIOS.length - 1] : sc, scene: null };
  const num = (k, d) => { const v = parseFloat(p.get(k)); return Number.isFinite(v) ? v : d; };
  const scene = {
    bodies: decodeBodies(p.get('b')),
    t: num('t', 0),
    sp: p.has('sp') ? num('sp', 6) : undefined,
    cf: Math.min(1e3, Math.max(1e-3, num('c', 1))),
    pn1: p.get('pn') !== '0',
    rr: p.get('rr') !== '0',
    ghost: p.get('g') === '1',
    mode: p.get('w') === '1' ? 'whatif' : 'real',
    track: (p.get('tr') || '').split('_').filter(Boolean).map((q) => q.split('-').map(Number)).filter((q) => q.length === 2 && q.every(Number.isFinite)),
  };
  // a link can't smuggle What-if physics into Real mode
  if (scene.mode === 'real' && (scene.cf !== 1 || scene.bodies.some((b) => b.m < 0 || Math.hypot(...b.v) >= c0 * scene.cf))) scene.mode = 'whatif';
  return { sc, scene };
}

// ---------------------------------------------------------------- loop
let simTarget = 0;
let runSeq = 0, runFrom = 0, runWant = 0;
let last = performance.now();
let readAt = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const f = state.frame;
  // the integration waits while a body is being dragged (and while a reload is on its way)
  if (state.playing && f && !busy && !(drag && drag.edit) && !restoring) {
    // ask for the next stretch from where the engine is (it never runs ahead of the clock)
    const want = f.t + 10 ** state.speedLog * Math.max(dt, 1 / 60);
    runFrom = f.t;
    runWant = want;
    send({ cmd: 'run', until: want, budget: 14 });
    runSeq = seq;
  }
  if (now - readAt > 200) { readAt = now; syncReadings(); selDirty = true; }
  if (selDirty) syncSelected();
  if (dirty) { draw(); dirty = false; }
  requestAnimationFrame(frame);
}

await startEngine();
{
  const { sc, scene } = readHash();
  load(sc, false, scene);
}
requestAnimationFrame(frame);

// ---------------------------------------------------------------- first-run tour
const SB_TOUR = [
  { title: 'Many bodies', text: 'Stars and black holes moving under gravity, with Einstein\'s first corrections to Newton (post-Newtonian). That makes orbits swing round and close pairs spiral in as they give off gravitational waves. It is an approximation, and it is labelled as one.' },
  { at: ['#scenarios', '#shelfBtn'], title: 'Start from a scenario', text: 'Mercury and the Sun, the star S2 round our galaxy\'s black hole, two neutron stars spiralling in, three suns on a figure eight, and some What-if ones. Each has a short explanation underneath.' },
  { at: ['#tool', '#shelfBtn'], title: 'Select, move, throw', text: 'With Select, click a body: drag it to move it, or drag the round handle on its arrow to change its velocity (the faint ring is the circular speed). The simulation waits while you drag. Mass, Particle and Ring add new ones: click for a circular orbit, drag to throw.' },
  { at: ['#selHint', '#selBox', '#inspBtn'], title: 'Edit the selected body', text: 'Its mass, kind, position and velocity, as sliders or typed values, and its orbit about the strongest pull: period, eccentricity and the 1PN precession per orbit. Delete, Duplicate, or make its orbit circular.' },
  { at: ['#histRow', '#shelfBtn'], title: 'Undo anything', text: 'Every edit can be undone (Ctrl+Z) and redone; Reset goes back to how the scenario started. The address keeps your edited scene, so a link shares it. In Real mode edits stay physical (positive masses, slower than light); What-if lets them go.' },
  { at: ['#pairs', '#inspBtn'], title: 'Measured vs predicted', text: 'The simulation\'s own measurements (precession, how fast an orbit shrinks) next to the textbook formulas.' },
  { at: ['#pnBadge'], title: 'Is the approximation still good?', text: 'This badge watches how relativistic the system is. When bodies get very close and fast it turns orange, then red: the post-Newtonian expansion is breaking down there.' },
  { at: ['#timebar'], title: 'Time', text: 'Speed it up or slow it down. The heavy sums run in a background worker, so the page stays smooth with many bodies.' },
];
$('tourBtn').addEventListener('click', () => startTour(SB_TOUR, { key: 'sandbox' }));
firstRun('sandbox', SB_TOUR, { delay: 900 });

window.__sandbox = { state, load, send, SCENARIOS, bodiesNow, bodyById, measurements: () => state.frame?.meas, setMode, hist, editBody, select: (id) => { state.sel = id; selDirty = true; dirty = true; }, toPx, arrowOf };
