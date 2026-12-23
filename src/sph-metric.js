// A typed static, spherically symmetric spacetime for the Play view ("Add a metric"):
//
//   ds² = −A(r) dt² + B(r) dr² + C(r) (dθ² + sin²θ dφ²)
//
// A, B and C are expressions in r and the parameters M, Q, Lambda, k, parsed by the workbench's
// whitelisted expression language (core/expr.ts: no eval). Units: M = 1. This module gives the
// Play view the same calls it makes on the Kerr family (core/kerr.ts): horizons, circular orbits,
// static observers, geodesics for particles and light. It also turns A, B, C into GLSL for the
// ray tracer (play-sph-shader.js). The metric is diagonal, so the zero-angular-momentum observer
// is the static one.
//
// r may run negative when C stays positive there (C = r² + k² is the Ellis wormhole: r is the
// proper distance through the throat and r < 0 is the far side).
import { parse, compile, symbols, toLatex, ParseError } from './core/expr.js?v=202612232301';
import { Jet } from './core/taylor.js?v=202612232301';

export const SPH_PARAMS = ['M', 'Q', 'Lambda', 'k'];
const KNOWN = new Set(['r', ...SPH_PARAMS]);

/** Starting points: name, A, B, C, k, and a line on what it is. */
export const SPH_CATALOGUE = [
  { id: 'schw', name: 'Schwarzschild', A: '1 - 2*M/r', B: '1/(1 - 2*M/r)', C: 'r^2', k: 0, about: 'The plain black hole, typed out: the same as the built-in one with spin, charge and Λ at 0.' },
  { id: 'rn', name: 'Reissner–Nordström (charge Q)', A: '1 - 2*M/r + Q^2/r^2', B: '1/(1 - 2*M/r + Q^2/r^2)', C: 'r^2', k: 0, about: 'A charged black hole. Q is the charge slider (Q/M).' },
  { id: 'sds', name: 'Schwarzschild–de Sitter (Λ)', A: '1 - 2*M/r - Lambda*r^2/3', B: '1/(1 - 2*M/r - Lambda*r^2/3)', C: 'r^2', k: 0, about: 'A black hole in an expanding universe: a second, cosmological horizon far out. Λ is the ΛM² slider.' },
  { id: 'neg', name: 'Negative mass (What-if)', A: '1 + 2*M/r', B: '1/(1 + 2*M/r)', C: 'r^2', k: 0, about: 'Schwarzschild with M → −M: gravity pushes. No horizon, a naked singularity at r = 0, and light bends away.' },
  { id: 'ellis', name: 'Ellis wormhole (What-if)', A: '1', B: '1', C: 'r^2 + k^2', k: 3, about: 'A traversable wormhole with throat radius k (in M). Here r is the distance through the throat: r < 0 is another universe, drawn with a warmer sky. Needs exotic matter (the null energy condition fails).' },
  { id: 'bardeen', name: 'Bardeen regular black hole', A: '1 - 2*M*r^2/(r^2 + k^2)^(3/2)', B: '1/(1 - 2*M*r^2/(r^2 + k^2)^(3/2))', C: 'r^2', k: 0.5, about: 'A black hole with no singularity: the centre is smoothed out over a core of size k (in M). k above about 0.77 M leaves no horizon.' },
  { id: 'hayward', name: 'Hayward regular black hole', A: '1 - 2*M*r^2/(r^3 + 2*M*k^2)', B: '1/(1 - 2*M*r^2/(r^3 + 2*M*k^2))', C: 'r^2', k: 0.7, about: 'Another singularity-free black hole: de Sitter inside a core of size k (in M). k above about 1.05 M leaves no horizon.' },
  { id: 'jnw', name: 'Janis–Newman–Winicour (naked, What-if)', A: '(1 - 2*M/(k*r))^k', B: '(1 - 2*M/(k*r))^(-k)', C: 'r^2*(1 - 2*M/(k*r))^(1 - k)', k: 0.6, about: 'A massless scalar field round a mass M: k = 1 is Schwarzschild, k < 1 a naked singularity at r = 2M/k. Below k = 0.5 there is no photon sphere at all.' },
];

export class SphError extends Error {
  constructor(where, message) {
    super(message);
    this.where = where;
  }
}

/** Parse A, B, C. Throws SphError naming the box that is wrong. */
export function parseSph(def) {
  const out = {};
  for (const key of ['A', 'B', 'C']) {
    const src = String(def[key] ?? '').trim();
    if (!src) throw new SphError(key, `${key}(r) is empty`);
    let node;
    try {
      node = parse(src);
    } catch (e) {
      if (e instanceof ParseError) throw new SphError(key, `${key}(r): ${e.message} (at character ${e.pos + 1})`);
      throw e;
    }
    for (const s of symbols(node)) if (!KNOWN.has(s)) throw new SphError(key, `${key}(r): unknown name '${s}'. Use r, M, Q, Lambda or k.`);
    out[key] = { src, node, fn: compile(node, KNOWN) };
  }
  return out;
}

const val = (j) => (typeof j === 'number' ? j : j.c[0]);
const der = (j) => (typeof j === 'number' ? 0 : j.c[1]);

/**
 * The spacetime for these expressions and parameter values (M = 1, so Q is Q/M, Lambda is ΛM²
 * and k is in units of M where it is a length). Returns an object with the same calls as
 * core/kerr.ts (horizons, circular, photonOrbit, isco, zamo, orbiter, launchGeodesic,
 * advanceGeodesic, zamoVelocity, rayDerivs) plus metric facts (f, photonSphere, twoSided, …).
 */
export function makeSph(def, params) {
  const P = parseSph(def);
  const p = { M: 1, Q: 0, Lambda: 0, k: 0, ...params };
  const env = Object.create(null);
  for (const n of SPH_PARAMS) env[n] = p[n];
  /** A, B, C and their r-derivatives at r */
  const f = (r) => {
    env.r = Jet.variable(1, 1, 0, r);
    const a = P.A.fn(env), b = P.B.fn(env), c = P.C.fn(env);
    return { A: val(a), dA: der(a), B: val(b), dB: der(b), C: val(c), dC: der(c) };
  };
  const ok = (q) => Number.isFinite(q.A) && Number.isFinite(q.B) && Number.isFinite(q.C);
  const S = { kind: 'sph', def: { A: P.A.src, B: P.B.src, C: P.C.src }, params: p, f, parsed: P };

  // ---- horizons: where A changes sign on r > 0 (scanned on a log grid, then bisected)
  const roots = [];
  const Aof = (r) => f(r).A;
  let r0 = 1e-3, a0 = Aof(r0);
  for (let i = 1; i <= 2400; i++) {
    const r1 = 1e-3 * 10 ** (i / 300); // up to 1e5
    const a1 = Aof(r1);
    if (Number.isFinite(a0) && Number.isFinite(a1) && a0 * a1 < 0) {
      let lo = r0, hi = r1, flo = a0;
      for (let k = 0; k < 100; k++) {
        const m = (lo + hi) / 2, fm = Aof(m);
        if (fm * flo > 0) { lo = m; flo = fm; } else hi = m;
      }
      roots.push({ r: (lo + hi) / 2, up: a1 > 0 }); // up: A turns positive going outward
    }
    r0 = r1;
    a0 = a1;
  }
  const far = Aof(1e5);
  let outer = null, cosmo = null, inner = null;
  const list = roots.slice();
  if (list.length && !list[list.length - 1].up && !(far > 0)) cosmo = list.pop().r;
  for (let i = list.length - 1; i >= 0; i--) if (list[i].up) { outer = list[i].r; inner = i > 0 ? list[i - 1].r : null; break; }
  S.H = { inner, outer, cosmo };
  S.horizonList = roots.map((x) => x.r);
  S.horizons = () => S.H;

  // ---- two-sided (a wormhole): the metric is regular at r = 0 and on the negative side
  const q0 = f(0), qm = f(-5);
  S.twoSided = outer === null && ok(q0) && q0.A > 0 && q0.B > 0 && q0.C > 0 && ok(qm) && qm.A > 0 && qm.B > 0 && qm.C > 0;
  if (S.twoSided) {
    // throat: the minimum of C
    let lo = -50, hi = 50;
    const g = (Math.sqrt(5) - 1) / 2;
    let c = hi - g * (hi - lo), d = lo + g * (hi - lo);
    for (let i = 0; i < 120; i++) {
      if (f(c).C < f(d).C) hi = d; else lo = c;
      c = hi - g * (hi - lo);
      d = lo + g * (hi - lo);
    }
    S.throat = Math.abs((lo + hi) / 2) < 1e-6 ? 0 : (lo + hi) / 2;
  } else S.throat = null;
  // where the camera may be: outside the outer horizon, or out of the singular core
  S.rMin = outer !== null ? outer : S.twoSided ? 0.05 : (() => {
    for (let i = 0; i < 2400; i++) {
      const r = 1e-3 * 10 ** (i / 300), q = f(r);
      if (ok(q) && q.A > 0 && q.B > 0 && q.C > 0 && i > 0) return Math.max(r, 0.05);
    }
    return 0.3;
  })();
  // A far away on each side, for the starlight's shift
  const farA = (s) => { const q = f(s * 1e6); return ok(q) && q.A > 0 ? q.A : null; };
  S.Afar = cosmo !== null ? null : farA(1);
  S.AfarOther = S.twoSided ? farA(-1) : null;

  // ---- circular orbits (equatorial, +φ): Ω² = A'/C'
  S.circular = (_h, r) => {
    const q = f(r);
    if (!ok(q) || !(q.A > 0) || !(q.C > 0)) return null;
    const w2 = q.dC !== 0 ? q.dA / q.dC : q.dA === 0 ? 0 : NaN;
    if (!(w2 >= 0)) return null;
    const Omega = Math.sqrt(w2);
    const norm = q.A - w2 * q.C;
    if (!(norm > 0)) return null;
    const ut = 1 / Math.sqrt(norm);
    return { Omega, ut, E: q.A * ut, L: q.C * Omega * ut };
  };
  const lo0 = Math.max(S.rMin, 1e-3);
  const hi0 = (cosmo ?? 1e5) * 0.999;
  // where the circular orbits start (the photon sphere when there is one)
  S.orbitStart = (() => {
    for (let r = lo0 * 1.000001; r < hi0; r *= 1.01) if (S.circular(S, r)) {
      let lo = r / 1.01, hi = r;
      for (let i = 0; i < 100; i++) { const m = (lo + hi) / 2; if (S.circular(S, m)) hi = m; else lo = m; }
      return hi;
    }
    return null;
  })();
  S.photonOrbit = () => S.orbitStart;
  // the photon sphere proper: where C/A has a minimum (the ratio sets the light's impact parameter)
  S.photonSpheres = (() => {
    const out = [];
    const ratio = (r) => { const q = f(r); return q.A > 0 && q.C > 0 ? (q.dC * q.A - q.C * q.dA) : NaN; };
    // (the two-sided grid is offset so a throat at exactly r = 0 falls between points)
    let rPrev = S.twoSided ? -60.0123 : lo0 * 1.0001, gPrev = ratio(rPrev);
    const steps = 3000;
    for (let i = 1; i <= steps; i++) {
      const r = S.twoSided ? -60.0123 + (120 * i) / steps : lo0 * 1.0001 * (hi0 / (lo0 * 1.0001)) ** (i / steps);
      const g = ratio(r);
      if (Number.isFinite(g) && Number.isFinite(gPrev) && gPrev * g < 0) {
        let lo = rPrev, hi = r, flo = gPrev;
        for (let k = 0; k < 80; k++) { const m = (lo + hi) / 2, fm = ratio(m); if (fm * flo > 0) { lo = m; flo = fm; } else hi = m; }
        let rr = (lo + hi) / 2;
        if (Math.abs(rr) < 1e-9) rr = 0;
        const q = f(rr);
        // unstable (light can circle here and leave) where C/A has a minimum: g goes − to +
        out.push({ r: rr, b: Math.sqrt(q.C / q.A), stable: gPrev > 0 });
      }
      rPrev = r;
      gPrev = g;
    }
    return out;
  })();
  S.isco = () => {
    if (S.orbitStart === null) return null;
    const top = Math.min(1e4, (cosmo ?? Infinity) * 0.99);
    const E = (r) => S.circular(S, r)?.E ?? Infinity;
    let r = S.orbitStart * 1.0001, prev = E(r);
    for (let x = r * 1.01; x < top; x *= 1.01) {
      const e = E(x);
      if (e === Infinity) return null;
      if (e > prev + 1e-15) {
        let lo = x / 1.0201, hi = x;
        const g = (Math.sqrt(5) - 1) / 2;
        let c = hi - g * (hi - lo), d = lo + g * (hi - lo);
        for (let i = 0; i < 200 && hi - lo > 1e-12 * hi; i++) {
          if (E(c) < E(d)) hi = d; else lo = c;
          c = hi - g * (hi - lo);
          d = lo + g * (hi - lo);
        }
        const rI = (lo + hi) / 2;
        return rI <= S.orbitStart * 1.001 ? S.orbitStart : rI;
      }
      prev = e;
    }
    return null;
  };
  S.iscoR = S.isco();

  // ---- the static observer and its frame (θ only enters through sin θ in g_φφ)
  S.metric = (_h, r, th) => {
    const q = f(r), s2 = Math.sin(th) ** 2;
    return [[-q.A, 0, 0, 0], [0, q.B, 0, 0], [0, 0, q.C, 0], [0, 0, 0, q.C * s2]];
  };
  S.zamo = (_h, r, th) => {
    const q = f(r);
    if (!ok(q) || !(q.A > 0) || !(q.B > 0) || !(q.C > 0)) return null;
    const g = S.metric(S, r, th);
    const alpha = Math.sqrt(q.A);
    return { alpha, omega: 0, u: [1 / alpha, 0, 0, 0], er: [0, 1 / Math.sqrt(q.B), 0, 0], eth: [0, 0, 1 / Math.sqrt(q.C), 0], eph: [0, 0, 0, 1 / Math.sqrt(g[3][3])], g };
  };
  S.orbiter = (_h, r) => {
    const c = S.circular(S, r), z = S.zamo(S, r, Math.PI / 2);
    if (!c || !z) return null;
    return { v: (c.Omega * Math.sqrt(z.g[3][3])) / z.alpha, gamma: z.alpha * c.ut, circ: c, zamo: z };
  };

  // ---- geodesics in the equatorial plane: y = [t, r, θ, φ, p_r, p_θ], conserved p_t, p_φ.
  // H = ½(−p_t²/A + p_r²/B + p_φ²/C) = −½ (particles; λ is then proper time) or 0 (light)
  S.rayDerivs = (_h, pt, pp, y, out) => {
    const q = f(y[1]);
    out[0] = -pt / q.A;
    out[1] = y[4] / q.B;
    out[2] = 0;
    out[3] = pp / q.C;
    out[4] = -0.5 * ((pt * pt * q.dA) / (q.A * q.A) - (y[4] * y[4] * q.dB) / (q.B * q.B) - (pp * pp * q.dC) / (q.C * q.C));
    out[5] = 0;
    return out;
  };
  S.launchGeodesic = (_h, r, th, phi, dir, speed) => {
    const z = S.zamo(S, r, th);
    if (!z) return null;
    const light = speed >= 1;
    const l = Math.hypot(dir[0], dir[1], dir[2]);
    if (light && l === 0) return null;
    const d = l > 0 ? dir.map((x) => x / l) : [0, 0, 0];
    const gamma = light ? 1 : 1 / Math.sqrt(1 - speed * speed);
    const gv = light ? 1 : gamma * speed;
    const g = z.g;
    const ut = gamma / z.alpha, ur = (gv * d[0]) / Math.sqrt(g[1][1]), uph = (gv * d[2]) / Math.sqrt(g[3][3]);
    return { pt: g[0][0] * ut, pp: g[3][3] * uph, y: [0, r, th, phi, g[1][1] * ur, 0], mass: light ? 0 : 1, tau: 0, end: 'free' };
  };
  const ks = Array.from({ length: 5 }, () => new Float64Array(6));
  S.advanceGeodesic = (_h, gd, dtFar, opts = {}) => {
    if (gd.end !== 'free' || !(dtFar > 0)) return gd;
    const eta = opts.eta ?? 0.01;
    const rEsc = Math.min(opts.rEscape ?? 1e4, (cosmo ?? Infinity) * 0.999);
    const rCap = outer !== null ? outer * (1 + 1e-3) + 1e-4 : -Infinity;
    const y = Float64Array.from(gd.y);
    const [k1, k2, k3, k4, tmp] = ks;
    const tEnd = y[0] + dtFar;
    const maxSteps = opts.maxSteps ?? 4000;
    for (let n = 0; n < maxSteps && y[0] < tEnd; n++) {
      const r = y[1];
      if (outer !== null && r < rCap) { gd.end = 'horizon'; break; }
      const q = f(r);
      if (!ok(q) || !(q.C > 1e-8) || !(q.A > 0) || !(q.B > 0)) { gd.end = outer !== null ? 'horizon' : 'singular'; break; }
      if (Math.abs(r) > rEsc) { gd.end = 'escaped'; break; }
      S.rayDerivs(S, gd.pt, gd.pp, y, k1);
      const scale = Math.max(Math.min(Math.sqrt(q.C), outer !== null ? r - outer : Infinity, cosmo !== null ? cosmo - r : Infinity), 1e-3);
      const rate = Math.abs(k1[1]) / scale + Math.abs(k1[3]) + (k1[0] / Math.max(Math.sqrt(q.C), 1)) * 0.02 + 1e-12;
      let dl = eta / rate;
      if (k1[0] > 0 && y[0] + dl * k1[0] > tEnd) dl = (tEnd - y[0]) / k1[0];
      for (let i = 0; i < 6; i++) tmp[i] = y[i] + 0.5 * dl * k1[i];
      S.rayDerivs(S, gd.pt, gd.pp, tmp, k2);
      for (let i = 0; i < 6; i++) tmp[i] = y[i] + 0.5 * dl * k2[i];
      S.rayDerivs(S, gd.pt, gd.pp, tmp, k3);
      for (let i = 0; i < 6; i++) tmp[i] = y[i] + dl * k3[i];
      S.rayDerivs(S, gd.pt, gd.pp, tmp, k4);
      for (let i = 0; i < 6; i++) y[i] += (dl / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
      if (gd.mass) gd.tau += dl;
    }
    gd.y = Array.from(y);
    return gd;
  };
  S.zamoVelocity = (_h, gd) => {
    const z = S.zamo(S, gd.y[1], gd.y[2]);
    if (!z) return null;
    const g = z.g;
    // energy for the static observer: u^t α with u^t = p_t / g_tt; spatial parts on its legs
    const E = (gd.pt / g[0][0]) * z.alpha;
    const vr = ((gd.y[4] / g[1][1]) * Math.sqrt(g[1][1])) / E;
    const vph = ((gd.pp / g[3][3]) * Math.sqrt(g[3][3])) / E;
    const v = Math.hypot(vr, vph);
    return { v, dir: v > 0 ? [vr / v, 0, vph / v] : [0, 0, 0], E };
  };
  return S;
}

// ---------------------------------------------------------------- the metric as LaTeX and as a spec

/** ds² in LaTeX, as typed (not simplified). */
export function sphLatex(def) {
  const P = parseSph(def);
  const t = (k) => toLatex(P[k].node);
  const one = (k) => P[k].node.t === 'num' && P[k].node.v === 1;
  const wrap = (k) => (one(k) ? '' : P[k].node.t === 'op' && (P[k].node.op === '+' || P[k].node.op === '-') ? `\\left(${t(k)}\\right)\\,` : `${t(k)}\\,`);
  return `ds^2 = -${wrap('A')}dt^2 + ${wrap('B')}dr^2 + ${wrap('C')}d\\Omega^2`;
}

/** A spec for core/metric.ts compileMetric (the curvature pipeline), M = 1 units. */
export function sphSpec(def) {
  const P = parseSph(def);
  return {
    coords: ['t', 'r', 'θ', 'φ'],
    params: SPH_PARAMS,
    g: { '0,0': `-(${P.A.src})`, '1,1': P.B.src, '2,2': P.C.src, '3,3': `(${P.C.src})*sin(θ)^2` },
  };
}

// ---------------------------------------------------------------- GLSL: dual numbers (value, d/dr)

const glNum = (v) => {
  if (!Number.isFinite(v)) throw new SphError('glsl', `number ${v} cannot go to the GPU`);
  let s = String(v);
  if (!/[.e]/i.test(s)) return `${s}.0`;
  if (/e/i.test(s) && !s.split(/e/i)[0].includes('.')) s = s.replace(/e/i, '.0e');
  return s;
};
const UNI = { M: 'uP.x', Q: 'uP.y', Lambda: 'uP.z', k: 'uP.w' };

/** One expression as a GLSL vec2 (value, derivative in r). */
export function toGlsl(n) {
  switch (n.t) {
    case 'num':
      return `vec2(${glNum(n.v)}, 0.0)`;
    case 'sym':
      if (n.name === 'pi' || n.name === 'π') return 'vec2(3.141592653589793, 0.0)';
      if (n.name === 'r') return 'vec2(r, 1.0)';
      if (UNI[n.name]) return `vec2(${UNI[n.name]}, 0.0)`;
      throw new SphError('glsl', `unknown name '${n.name}'`);
    case 'neg':
      return `(-${toGlsl(n.a)})`;
    case 'op': {
      const a = toGlsl(n.a), b = toGlsl(n.b);
      switch (n.op) {
        case '+': return `(${a} + ${b})`;
        case '-': return `(${a} - ${b})`;
        case '*': return `dmul(${a}, ${b})`;
        case '/': return `ddiv(${a}, ${b})`;
        case '^': {
          // whole-number powers by multiplication (pow() of a negative base is undefined in GLSL)
          const e = n.b.t === 'num' ? n.b.v : n.b.t === 'neg' && n.b.a.t === 'num' ? -n.b.a.v : null;
          if (e !== null && Number.isInteger(e) && Math.abs(e) <= 12) return `dipow(${a}, ${e})`;
          return `dpow(${a}, ${b})`;
        }
      }
      break;
    }
    case 'call': {
      const a = toGlsl(n.args[0]);
      const F = { sin: 'dsin', cos: 'dcos', tan: 'dtan', exp: 'dexp', log: 'dlog', sqrt: 'dsqrt', abs: 'dabs', sinh: 'dsinh', cosh: 'dcosh', tanh: 'dtanh', atan: 'datan', asin: 'dasin', acos: 'dacos' };
      if (F[n.fn]) return `${F[n.fn]}(${a})`;
      if (n.fn === 'cot') return `ddiv(dcos(${a}), dsin(${a}))`;
      if (n.fn === 'sec') return `ddiv(vec2(1.0, 0.0), dcos(${a}))`;
      if (n.fn === 'csc') return `ddiv(vec2(1.0, 0.0), dsin(${a}))`;
      if (n.fn === 'coth') return `ddiv(vec2(1.0, 0.0), dtanh(${a}))`;
      if (n.fn === 'sech') return `ddiv(vec2(1.0, 0.0), dcosh(${a}))`;
      if (n.fn === 'csch') return `ddiv(vec2(1.0, 0.0), dsinh(${a}))`;
      throw new SphError('glsl', `function ${n.fn} has no GPU version`);
    }
  }
  throw new SphError('glsl', 'unknown expression');
}

export const DUAL_GLSL = `
vec2 dmul(vec2 a, vec2 b) { return vec2(a.x*b.x, a.x*b.y + a.y*b.x); }
vec2 ddiv(vec2 a, vec2 b) { return vec2(a.x/b.x, (a.y*b.x - a.x*b.y)/(b.x*b.x)); }
vec2 dipow(vec2 a, int n) {
  vec2 o = vec2(1.0, 0.0);
  int m = n < 0 ? -n : n;
  for (int i = 0; i < 12; i++) { if (i >= m) break; o = dmul(o, a); }
  return n < 0 ? ddiv(vec2(1.0, 0.0), o) : o;
}
vec2 dpow(vec2 a, vec2 b) {
  float v = pow(a.x, b.x);
  return vec2(v, v * (b.y * log(a.x) + b.x * a.y / a.x));
}
vec2 dsin(vec2 a) { return vec2(sin(a.x), cos(a.x)*a.y); }
vec2 dcos(vec2 a) { return vec2(cos(a.x), -sin(a.x)*a.y); }
vec2 dtan(vec2 a) { float c = cos(a.x); return vec2(tan(a.x), a.y/(c*c)); }
vec2 dexp(vec2 a) { float e = exp(a.x); return vec2(e, e*a.y); }
vec2 dlog(vec2 a) { return vec2(log(a.x), a.y/a.x); }
vec2 dsqrt(vec2 a) { float s = sqrt(a.x); return vec2(s, 0.5*a.y/s); }
vec2 dabs(vec2 a) { return vec2(abs(a.x), sign(a.x)*a.y); }
vec2 dsinh(vec2 a) { return vec2(sinh(a.x), cosh(a.x)*a.y); }
vec2 dcosh(vec2 a) { return vec2(cosh(a.x), sinh(a.x)*a.y); }
vec2 dtanh(vec2 a) { float c = cosh(a.x); return vec2(tanh(a.x), a.y/(c*c)); }
vec2 datan(vec2 a) { return vec2(atan(a.x), a.y/(1.0 + a.x*a.x)); }
vec2 dasin(vec2 a) { return vec2(asin(a.x), a.y/sqrt(1.0 - a.x*a.x)); }
vec2 dacos(vec2 a) { return vec2(acos(a.x), -a.y/sqrt(1.0 - a.x*a.x)); }
`;

/** GLSL functions fA, fB, fC (each vec2 value, d/dr) for the tracer. */
export function sphGlsl(def) {
  const P = parseSph(def);
  return ['A', 'B', 'C'].map((k) => `vec2 f${k}(float r) { return ${toGlsl(P[k].node)}; }`).join('\n');
}
