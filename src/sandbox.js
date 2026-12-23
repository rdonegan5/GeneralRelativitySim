// Many-body sandbox: place stars, black holes and test particles; they move under 1PN
// (Einstein–Infeld–Hoffmann) gravity with 2.5PN radiation reaction between pairs, integrated in
// float64 by an adaptive Dormand–Prince 5(4) in a worker (core/nbody.ts, tested against the
// perihelion advance and the Peters inspiral rate). Approximate by construction, and labelled so.
import * as C from './core/index.js?v=202612230448';
import { firstRun, startTour } from './tour.js?v=202612230448';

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
    title: '600 stars round Sgr A*',
    text: 'Six hundred stars of 0.5 to 20 suns on random tilted ellipses round the Milky Way\'s central black hole, 1000 to 20 000 AU out, as in the real nuclear star cluster. Each orbit turns (most slowly; the inner, eccentric ones fastest) and the stars tug at each other. With this many masses the sums go through a Barnes–Hut tree: far-off groups of stars pull as one, which is labelled Approximate. The readings follow the star closest in.',
    bodies: () => {
      const M = 4.261e6 * M_SUN;
      let seed = 11;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      const list = [{ id: 1, m: M, x: [0, 0, 0], v: [0, 0, 0], kind: 'bh', name: 'Sgr A*' }];
      let inner = null;
      for (let i = 0; i < 600; i++) {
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
    text: 'A black hole of 10 suns and nothing else. Use Mass, Particle and Ring to build your own system.',
    bodies: () => [{ id: 1, m: 10 * M_SUN, x: [0, 0, 0], v: [0, 0, 0], kind: 'bh', name: 'BH' }],
    track: [], ghost: false, speed: 0.01, span: 400 * 29.5e3, rtol: 1e-10,
  },
];

// ---------------------------------------------------------------- state
const state = {
  mode: 'real',
  cf: 1, // c / c_CODATA
  pn1: true,
  rr: true,
  ghost: false,
  trails: true,
  tool: 'pan',
  newM: 1, // M☉
  kind: 'bh',
  neg: false,
  playing: true,
  speedLog: 6,
  scenario: SCENARIOS[0],
  view: { cx: 0, cy: 0, mpp: 1e9 }, // metres per CSS pixel
  frame: null, // last snapshot
  lastAdded: [],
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
async function startEngine() {
  try {
    worker = new Worker('src/nbody-worker.js?v=202612230448', { type: 'module' });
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
  const { createEngine } = await import('./nbody-engine.js?v=202612230448');
  local = createEngine();
  if (!engineNote) engineNote = 'Integrating on the page (workers unavailable): float64, adaptive Dormand–Prince 5(4).';
  // replay what the worker never answered
  const q = pending;
  pending = [];
  busy = false;
  for (const m of q) send(m);
}
function send(msg) {
  msg.seq = ++seq;
  if (msg.cmd === 'run') busy = true;
  if (worker) { pending.push(msg); worker.postMessage(msg); }
  else if (local) {
    const reply = local(msg);
    reply.seq = msg.seq;
    // as a worker would: answer after this turn
    setTimeout(() => receive(reply), 0);
  } else pending.push(msg);
}
let lagRatio = 1;
let loadSeq = 0;
function receive(r) {
  pending = pending.filter((m) => m.seq !== r.seq);
  if (r.type === 'error') { console.error(r.text); busy = false; return; }
  if (r.seq < loadSeq) { if (r.seq === runSeq) busy = false; return; } // from before a reload
  const prev = state.frame;
  state.frame = r;
  if (r.seq === runSeq) {
    busy = false;
    lagRatio = r.reached ? 1 : Math.max(0, (r.t - (runFrom ?? r.t)) / Math.max(runWant - (runFrom ?? 0), 1e-300));
  }
  for (const ev of r.events) logEvent(ev);
  pushTrails(r, prev);
  dirty = true;
}

// ---------------------------------------------------------------- loading and editing
function load(sc, keepView = false) {
  state.scenario = sc;
  state.mode = sc.whatIf ? 'whatif' : 'real';
  state.cf = sc.cf ?? 1;
  state.ghost = !!sc.ghost;
  state.speedLog = Math.log10(typeof sc.speed === 'function' ? sc.speed() : sc.speed);
  state.lastAdded = [];
  lastMeas = [];
  trails.clear();
  ghostTrails.clear();
  $('events').innerHTML = '';
  const bodies = sc.bodies();
  const track = (sc.track || []).map(([a, b]) => [a, b === 'inner' ? bodies.innerId : b]);
  send({ cmd: 'load', bodies, opts: opts(), track, ghost: state.ghost });
  loadSeq = seq;
  if (!keepView) fit(bodies, sc.span);
  simTarget = 0;
  syncAll();
  writeHash();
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
  return f.ids.map((id, i) => ({ id, m: f.m[i], kind: f.kind[i], name: f.names[i], x: [f.x[3 * i], f.x[3 * i + 1], f.x[3 * i + 2]] }));
}

/** The mass with the strongest pull at p (metres), or null. */
function dominant(p) {
  let best = null, g = 0;
  for (const b of bodiesNow()) {
    if (b.m <= 0) continue;
    const r = Math.hypot(p[0] - b.x[0], p[1] - b.x[1]);
    const a = b.m / Math.max(r * r, 1e-30);
    if (a > g) { g = a; best = { ...b, r }; }
  }
  return best;
}
/** That body's velocity, from the last snapshot pair (velocities are not sent; differences are good enough to place an orbit). */
function velocityOf(id) {
  const v = lastVel.get(id);
  return v || [0, 0];
}
const lastVel = new Map();

function circularAt(p) {
  const d = dominant(p);
  if (!d) return null;
  const vc = C.circularSpeedPN(G0 * d.m, d.r, 0, cNow());
  const ux = (p[0] - d.x[0]) / d.r, uy = (p[1] - d.x[1]) / d.r;
  const vd = velocityOf(d.id);
  return { d, vc, v: [vd[0] - uy * vc, vd[1] + ux * vc] };
}

function addBody(p, vel, test) {
  const mKg = (state.neg && state.mode === 'whatif' ? -1 : 1) * state.newM * M_SUN;
  const body = test
    ? { m: 0, kind: 'test', x: [p[0], p[1], 0], v: [vel[0], vel[1], 0] }
    : { m: mKg, kind: state.kind, R: state.kind === 'star' ? 6.957e8 * Math.max(0.1, state.newM) ** 0.8 : 0, x: [p[0], p[1], 0], v: [vel[0], vel[1], 0] };
  const d = dominant(p);
  send({ cmd: 'add', body, trackWith: !test && d && bodiesNow().filter((b) => b.m !== 0).length === 1 ? d.id : 0 });
}

function addRing(p) {
  const c = circularAt(p);
  if (!c) return;
  const { d } = c;
  const vd = velocityOf(d.id);
  for (let j = 0; j < 48; j++) {
    const a = (2 * Math.PI * j) / 48;
    const x = [d.x[0] + d.r * Math.cos(a), d.x[1] + d.r * Math.sin(a)];
    send({ cmd: 'add', body: { m: 0, kind: 'test', x: [x[0], x[1], 0], v: [vd[0] - c.vc * Math.sin(a), vd[1] + c.vc * Math.cos(a), 0] } });
  }
}

// ---------------------------------------------------------------- trails
const trails = new Map(); // id -> [x, y, x, y, ...]
const ghostTrails = new Map();
let lastTrailT = -Infinity;
function pushTrails(r, prev) {
  if (prev && r.t > prev.t) {
    const dt = r.t - prev.t;
    for (let i = 0; i < r.ids.length; i++) {
      const j = prev.ids.indexOf(r.ids[i]);
      if (j >= 0) lastVel.set(r.ids[i], [(r.x[3 * i] - prev.x[3 * j]) / dt, (r.x[3 * i + 1] - prev.x[3 * j + 1]) / dt]);
    }
  }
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
  const c = cNow();
  for (let i = 0; i < f.ids.length; i++) {
    const [px, py] = toPx(f.x[3 * i], f.x[3 * i + 1]);
    if (f.kind[i] === 'test') {
      ctx.fillStyle = '#cfd5e3';
      ctx.fillRect(px - 1, py - 1, 2, 2);
      continue;
    }
    const m = f.m[i];
    const Rphys = f.kind[i] === 'bh' ? (2 * G0 * Math.abs(m)) / (c * c) : 0;
    const rpx = Math.max(f.kind[i] === 'bh' ? 4 : 3.5, Rphys / state.view.mpp);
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
  if (state.cf !== 1) reasons.push(`c is ${fmt(state.cf)} of its real value`);
  if (state.frame && state.frame.m.some((m) => m < 0)) reasons.push('negative mass');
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
  b.className = `badge${v.mode === 'real' ? '' : ' whatif'}`;
  $('validity').textContent = `${v.mode === 'real' ? 'Real inputs: measured constants and positive masses.' : `What-if: ${v.reasons.join('; ')}.`} Approximate method: post-Newtonian gravity (1PN Einstein–Infeld–Hoffmann${state.rr ? ' + 2.5PN radiation reaction' : ''}), an expansion that holds while the PN parameter is small. Every body sees the others' fields; test particles do not pull.`;
  const T = f.tree;
  $('approx').textContent = T ? 'Approximate: 1PN + 2.5PN, tree' : 'Approximate: 1PN + 2.5PN';
  $('engineInfo').textContent = engineNote + (T
    ? ` Many masses (${T.n}): a Barnes–Hut tree (θ = ${T.theta}, cells pull with their monopole and quadrupole, about 0.05% error in the pull). Each body gets Newton pairwise from about ${fmt(T.pairs, 2)} near masses and from cells beyond; PN terms only from near masses that pull at least 0.1% of its total (${fmt(T.pnPairs, 2)} per body).`
    : ' Every pair of masses is summed exactly.');
  $('simT').textContent = secs(f.t);
  $('lag').textContent = lagRatio < 0.97 && state.playing ? `running at ${fmt(100 * lagRatio, 2)}% of the asked speed` : '';
}

function syncControls() {
  for (const b of document.querySelectorAll('#mode button')) b.setAttribute('aria-checked', String(b.dataset.mode === state.mode));
  for (const b of document.querySelectorAll('#tool button')) b.setAttribute('aria-checked', String(b.dataset.t === state.tool));
  for (const b of document.querySelectorAll('#kind button')) b.setAttribute('aria-checked', String(b.dataset.k === state.kind));
  canvas.classList.toggle('pan', state.tool === 'pan');
  $('newMLbl').textContent = `${state.neg && state.mode === 'whatif' ? '−' : ''}${fmt(state.newM)} M☉`;
  $('newM').value = Math.log10(state.newM);
  $('negWrap').hidden = state.mode !== 'whatif';
  $('pn1').checked = state.pn1;
  $('rr').checked = state.rr;
  $('ghostOn').checked = state.ghost;
  $('trails').checked = state.trails;
  $('cIn').value = Math.log10(state.cf);
  $('cIn').disabled = state.mode === 'real';
  $('cWrap').classList.toggle('locked', state.mode === 'real');
  $('cLbl').textContent = `${fmt(cNow())} m/s (×${fmt(state.cf)})`;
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
  dirty = true;
}

function setMode(mode) {
  if (mode === 'real') {
    const notes = [];
    if (state.cf !== 1) { state.cf = 1; send({ cmd: 'opts', opts: opts() }); notes.push('c back to its measured value'); }
    const neg = bodiesNow().filter((b) => b.m < 0);
    for (const b of neg) send({ cmd: 'remove', id: b.id });
    if (neg.length) notes.push(`${neg.length} negative mass${neg.length > 1 ? 'es' : ''} removed`);
    state.neg = false;
    if (notes.length) logEvent({ t: state.frame?.t ?? 0, text: `Back to Real: ${notes.join(', ')}.` });
  }
  state.mode = mode;
  syncAll();
}

// ---------------------------------------------------------------- input
const REF_PX = 70; // a drag this long = the circular speed
const pointers = new Map();
let drag = null;
let pinch = null;
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 2) {
    drag = null;
    const [a, b] = [...pointers.values()];
    pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), mpp: state.view.mpp };
    return;
  }
  const place = state.tool !== 'pan';
  const start = [e.offsetX, e.offsetY];
  drag = { place, tool: state.tool, start, now: start, moved: false, circ: place ? circularAt(toWorld(...start)) : null };
  dirty = true;
});
canvas.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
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
  if (Math.hypot(drag.now[0] - drag.start[0], drag.now[1] - drag.start[1]) > 6) drag.moved = true;
  if (!drag.place) {
    state.view.cx -= dx * state.view.mpp;
    state.view.cy += dy * state.view.mpp;
    syncScale();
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
$('mode').addEventListener('click', (e) => { const m = e.target.dataset.mode; if (m && m !== state.mode) setMode(m); });
$('tool').addEventListener('click', (e) => { const t = e.target.dataset.t; if (t) { state.tool = t; syncControls(); } });
$('kind').addEventListener('click', (e) => { const k = e.target.dataset.k; if (k) { state.kind = k; syncControls(); } });
$('newM').addEventListener('input', (e) => { state.newM = 10 ** parseFloat(e.target.value); syncControls(); });
$('neg').addEventListener('change', (e) => { state.neg = e.target.checked; syncControls(); });
$('pn1').addEventListener('change', (e) => { state.pn1 = e.target.checked; send({ cmd: 'opts', opts: opts() }); syncAll(); });
$('rr').addEventListener('change', (e) => { state.rr = e.target.checked; send({ cmd: 'opts', opts: opts() }); syncAll(); });
$('ghostOn').addEventListener('change', (e) => { state.ghost = e.target.checked; ghostTrails.clear(); send({ cmd: 'ghost', on: state.ghost }); syncAll(); });
$('trails').addEventListener('change', (e) => { state.trails = e.target.checked; dirty = true; });
$('cIn').addEventListener('input', (e) => {
  let v = parseFloat(e.target.value);
  if (Math.abs(v) < 0.01) v = 0;
  state.cf = 10 ** v;
  send({ cmd: 'opts', opts: opts() });
  syncAll();
});
$('speed').addEventListener('input', (e) => {
  let v = parseFloat(e.target.value);
  if (Math.abs(v - Math.round(v)) < 0.08) v = Math.round(v);
  state.speedLog = v;
  syncControls();
});
$('playBtn').addEventListener('click', () => { state.playing = !state.playing; syncControls(); });
$('restartBtn').addEventListener('click', () => load(state.scenario, true));
$('clearBtn').addEventListener('click', () => { send({ cmd: 'load', bodies: [], opts: opts(), track: [], ghost: false }); trails.clear(); ghostTrails.clear(); state.scenario = { ...state.scenario, id: 'custom', text: '' }; syncAll(); });
$('undoBtn').addEventListener('click', () => {
  const f = state.frame;
  if (!f || !f.ids.length) return;
  send({ cmd: 'remove', id: Math.max(...f.ids) });
});
$('fitBtn').addEventListener('click', () => { fit(null, 0); syncScale(); });
$('shelfBtn').addEventListener('click', () => { $('shelf').classList.toggle('open'); $('inspector').classList.remove('open'); });
$('inspBtn').addEventListener('click', () => { $('inspector').classList.toggle('open'); $('shelf').classList.remove('open'); });
window.addEventListener('resize', () => { dirty = true; syncScale(); });

// URL: the scenario and, for What-if, the speed of light
function writeHash() {
  const p = new URLSearchParams({ s: state.scenario.id });
  history.replaceState(null, '', `#${p}`);
}
function readHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  return SCENARIOS.find((s) => s.id === p.get('s')) || SCENARIOS[0];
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
  if (state.playing && f && !busy) {
    // ask for the next stretch from where the engine is (it never runs ahead of the clock)
    const want = f.t + 10 ** state.speedLog * Math.max(dt, 1 / 60);
    runFrom = f.t;
    runWant = want;
    send({ cmd: 'run', until: want, budget: 14 });
    runSeq = seq;
  }
  if (now - readAt > 200) { readAt = now; syncReadings(); }
  if (dirty) { draw(); dirty = false; }
  requestAnimationFrame(frame);
}

await startEngine();
load(readHash());
requestAnimationFrame(frame);

// ---------------------------------------------------------------- first-run tour
const SB_TOUR = [
  { title: 'Many bodies', text: 'Stars and black holes moving under gravity, with Einstein\'s first corrections to Newton (post-Newtonian). That makes orbits swing round and close pairs spiral in as they give off gravitational waves. It is an approximation, and it is labelled as one.' },
  { at: ['#scenarios', '#shelfBtn'], title: 'Start from a scenario', text: 'Mercury and the Sun, the star S2 round our galaxy\'s black hole, two neutron stars spiralling in, three suns on a figure eight, and some What-if ones. Each has a short explanation underneath.' },
  { at: ['#tool', '#shelfBtn'], title: 'Place your own', text: 'Pick Mass or Particle, then click for a circular orbit or drag to throw. Ring places 48 test particles at once.' },
  { at: ['#pairs', '#inspBtn'], title: 'Measured vs predicted', text: 'The simulation\'s own measurements (precession, how fast an orbit shrinks) next to the textbook formulas.' },
  { at: ['#pnBadge'], title: 'Is the approximation still good?', text: 'This badge watches how relativistic the system is. When bodies get very close and fast it turns orange, then red: the post-Newtonian expansion is breaking down there.' },
  { at: ['#timebar'], title: 'Time', text: 'Speed it up or slow it down. The heavy sums run in a background worker, so the page stays smooth with many bodies.' },
];
$('tourBtn').addEventListener('click', () => startTour(SB_TOUR, { key: 'sandbox' }));
firstRun('sandbox', SB_TOUR, { delay: 900 });

window.__sandbox = { state, load, send, SCENARIOS, bodiesNow, measurements: () => state.frame?.meas, setMode };
