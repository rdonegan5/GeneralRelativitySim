// General Relativity Simulator: the physics, as plain functions (no DOM), so node can test it.
//
// Units: geometric, G = c = 1. Orbit and wave code take the mass M (often 1); the light-ray
// tracer works in units of the Schwarzschild radius rs = 2M (so M = 1/2 there), the same
// units the WebGL shader uses (src/shader.js is a line-for-line twin of tracePhoton below).
// Physical numbers: multiply a length in M by M_SUN_KM * (mass in suns), a time by M_SUN_S * (mass).

export const M_SUN_S = 4.925490947e-6; // GM_sun / c^3, seconds
export const M_SUN_KM = 1.476625; // GM_sun / c^2, km (so rs = 2.953 km per solar mass)
export const MPC_KM = 3.0857e19; // one megaparsec, km

// ---------------------------------------------------------------- small helpers

// Simpson's rule on [a, b] with n (even) intervals.
export function simpson(f, a, b, n = 2000) {
  if (n % 2) n++;
  const h = (b - a) / n;
  let s = f(a) + f(b);
  for (let i = 1; i < n; i++) s += f(a + i * h) * (i % 2 ? 4 : 2);
  return (s * h) / 3;
}

// The real roots of a x^3 + b x^2 + c x + d = 0, ascending.
export function cubicRoots(a, b, c, d) {
  const B = b / a, C = c / a, D = d / a;
  const p = C - (B * B) / 3;
  const q = (2 * B * B * B) / 27 - (B * C) / 3 + D;
  const shift = -B / 3;
  const disc = (q * q) / 4 + (p * p * p) / 27;
  let roots;
  if (Math.abs(disc) < 1e-30 && Math.abs(p) < 1e-30) roots = [shift];
  else if (disc > 0) {
    const s = Math.sqrt(disc);
    roots = [Math.cbrt(-q / 2 + s) + Math.cbrt(-q / 2 - s) + shift];
  } else {
    const m = 2 * Math.sqrt(-p / 3);
    const th = Math.acos(Math.max(-1, Math.min(1, (3 * q) / (p * m)))) / 3;
    roots = [0, 1, 2].map((k) => m * Math.cos(th - (2 * Math.PI * k) / 3) + shift);
  }
  return roots.sort((x, y) => x - y);
}

// ---------------------------------------------------------------- time dilation

// Clock rate of an observer hovering at radius r, relative to a far-away clock: dτ/dt.
export function staticClockRate(r, rs) {
  return r <= rs ? 0 : Math.sqrt(1 - rs / r);
}

// Clock rate of a particle on a circular geodesic at radius r (gravity + its speed): sqrt(1 - 3M/r).
export function circularClockRate(r, M) {
  return r <= 3 * M ? 0 : Math.sqrt(1 - (3 * M) / r);
}

// Light of wavelength lambda sent out at r reaches a far observer with this wavelength.
export function redshiftedWavelength(lambda, r, rs) {
  const k = staticClockRate(r, rs);
  return k <= 0 ? Infinity : lambda / k;
}

// Rough sRGB for a wavelength in nm (visible 380–700; outside it, black). For the clock's colour.
export function wavelengthToRGB(nm) {
  let r = 0, g = 0, b = 0;
  if (nm >= 380 && nm < 440) { r = (440 - nm) / 60; b = 1; }
  else if (nm < 490) { g = (nm - 440) / 50; b = 1; }
  else if (nm < 510) { g = 1; b = (510 - nm) / 20; }
  else if (nm < 580) { r = (nm - 510) / 70; g = 1; }
  else if (nm < 645) { r = 1; g = (645 - nm) / 65; }
  else if (nm <= 700) { r = 1; }
  let k = 0;
  if (nm >= 380 && nm < 420) k = 0.3 + (0.7 * (nm - 380)) / 40;
  else if (nm >= 420 && nm <= 645) k = 1;
  else if (nm > 645 && nm <= 700) k = 0.3 + (0.7 * (700 - nm)) / 55;
  return [r, g, b].map((x) => Math.round(255 * Math.pow(x * k, 0.8)));
}

// ---------------------------------------------------------------- embedding diagram

// Flamm's paraboloid: the equatorial slice of space at one moment, drawn as a surface in flat 3D.
// Height has no physical meaning; only distances measured along the surface do.
export function embeddingHeight(r, rs) {
  return r < rs ? NaN : 2 * Math.sqrt(rs * (r - rs));
}

// Real (proper) radial distance between r1 and r2 at one moment: ∫ dr / sqrt(1 - rs/r)
// = [sqrt(r(r - rs)) + rs ln(sqrt(r) + sqrt(r - rs))] between the two.
export function properRadialDistance(r1, r2, rs) {
  const F = (r) => Math.sqrt(r * (r - rs)) + rs * Math.log(Math.sqrt(r) + Math.sqrt(r - rs));
  return F(r2) - F(r1);
}

// Angular radius of the shadow seen by a hovering camera at r (rs = 1):
// sin α = (3√3/2)(1/r) sqrt(1 - 1/r); bigger than a half sky inside the photon sphere.
export function shadowAngle(r) {
  if (r <= 1) return Math.PI;
  const s = Math.min(1, ((3 * Math.sqrt(3)) / 2 / r) * Math.sqrt(1 - 1 / r));
  return r >= 1.5 ? Math.asin(s) : Math.PI - Math.asin(s);
}

// ---------------------------------------------------------------- massive particles (orbits)

// Energy and angular momentum per unit mass of the bound orbit with semi-latus rectum p and
// eccentricity e (turning points r = p/(1±e) in Schwarzschild r). Stable only if p > 6 + 2e (in M).
export function orbitFromPE(p, e, M = 1) {
  const P = p / M;
  const den = P - 3 - e * e;
  if (den <= 0) return null;
  const L = M * P / Math.sqrt(den);
  const E = Math.sqrt(((P - 2 - 2 * e) * (P - 2 + 2 * e)) / (P * den));
  return { E, L, rPeri: p / (1 + e), rApo: p / (1 - e), stable: P > 6 + 2 * e };
}

// A particle launched at radius r with velocity (vr outward, vt sideways) in units of c, as
// measured by an observer hovering there. Returns its conserved E, L and dr/dτ.
export function launch(r, vr, vt, M = 1) {
  const v2 = vr * vr + vt * vt;
  if (v2 >= 1) throw new Error('speed must be below c');
  const g = 1 / Math.sqrt(1 - v2);
  const f = Math.sqrt(1 - (2 * M) / r);
  return { E: g * f, L: g * r * vt, ur: g * vr * f };
}

// Speed (seen by a hovering observer) for a circular orbit at r: sqrt(M / (r - 2M)).
export function circularSpeed(r, M = 1) {
  return Math.sqrt(M / (r - 2 * M));
}

// Turning points from E and L: (du/dφ)^2 = 2M u^3 - u^2 + 2M u/L^2 + (E^2-1)/L^2, u = 1/r.
// Returns {kind: 'bound'|'plunge'|'escape', rPeri, rApo, p, e}.
export function classifyOrbit(E, L, M = 1, r0) {
  if (Math.abs(L) < 1e-12) return { kind: 'plunge' };
  const L2 = L * L;
  const roots = cubicRoots(2 * M, -1, (2 * M) / L2, (E * E - 1) / L2).filter((u) => u > 0);
  const u0 = r0 ? 1 / r0 : null;
  if (E < 1 && roots.length >= 2) {
    const [u1, u2] = roots;
    if (!u0 || (u0 >= u1 * (1 - 1e-9) && u0 <= u2 * (1 + 1e-9))) {
      return { kind: 'bound', rApo: 1 / u1, rPeri: 1 / u2, p: 2 / (u1 + u2), e: (u2 - u1) / (u2 + u1), u: roots };
    }
  }
  if (E >= 1 && roots.length && u0 && u0 <= roots[0]) return { kind: 'escape', rPeri: 1 / roots[0] };
  return { kind: 'plunge' };
}

// The exact periapsis advance per orbit (radians) of a bound orbit, from the elliptic integral
// Δφ = 2 ∫ du / sqrt(2M (u-u1)(u2-u)(u3-u)) - 2π, with u = u1 + (u2-u1) sin^2 χ.
export function exactPrecession(p, e, M = 1) {
  const u1 = (1 - e) / p, u2 = (1 + e) / p;
  const u3 = 1 / (2 * M) - 2 / p;
  const f = (chi) => 2 / Math.sqrt(2 * M * (u3 - u1 - (u2 - u1) * Math.sin(chi) ** 2));
  return 2 * simpson(f, 0, Math.PI / 2, 4000) - 2 * Math.PI;
}

// Einstein's first-order formula, 6πGM / (c^2 a (1 - e^2)) = 6πM/p.
export function weakFieldPrecession(p, M = 1) {
  return (6 * Math.PI * M) / p;
}

// Right-hand side of the geodesic equations in proper time τ. y = [r, dr/dτ, φ, t].
function orbitRHS(y, E, L, M) {
  const r = y[0];
  return [
    y[1],
    -M / (r * r) + (L * L) / (r * r * r) - (3 * M * L * L) / (r * r * r * r),
    L / (r * r),
    E / (1 - (2 * M) / r),
  ];
}

function rk4(y, h, E, L, M) {
  const k1 = orbitRHS(y, E, L, M);
  const k2 = orbitRHS(y.map((v, i) => v + 0.5 * h * k1[i]), E, L, M);
  const k3 = orbitRHS(y.map((v, i) => v + 0.5 * h * k2[i]), E, L, M);
  const k4 = orbitRHS(y.map((v, i) => v + h * k3[i]), E, L, M);
  return y.map((v, i) => v + (h / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]));
}

// A test particle on an exact Schwarzschild geodesic (equatorial plane), integrated with RK4 and
// an adaptive step: dτ = eta · r^1.5/sqrt(M) (a fixed fraction of the local orbital time),
// shrunk near the horizon. Records each periapsis (angle interpolated to where dr/dτ = 0).
export class Particle {
  constructor({ r, phi = 0, ur, E, L, M = 1, eta = 0.004 }) {
    Object.assign(this, { E, L, M, eta });
    this.y = [r, ur, phi, 0];
    this.tau = 0;
    this.periapses = []; // {phi, t, tau, r}
    this.fell = false;
  }
  get r() { return this.y[0]; }
  get phi() { return this.y[2]; }
  get t() { return this.y[3]; }
  stepSize() {
    const { M } = this, r = this.y[0];
    let h = this.eta * Math.pow(r, 1.5) / Math.sqrt(M);
    h = Math.min(h, this.eta * 40 * Math.max(r - 2 * M, 1e-3)); // gentle near the horizon
    return h;
  }
  step() {
    if (this.fell) return false;
    const h = this.stepSize();
    const prev = this.y;
    const next = rk4(prev, h, this.E, this.L, this.M);
    if (!(next[0] > 2 * this.M * 1.0005) || !Number.isFinite(next[0])) {
      this.fell = true;
      return false;
    }
    if (prev[1] < 0 && next[1] >= 0) {
      const s = -prev[1] / (next[1] - prev[1]);
      const lerp = (i) => prev[i] + s * (next[i] - prev[i]);
      this.periapses.push({ phi: lerp(2), t: lerp(3), tau: this.tau + s * h, r: lerp(0) });
    }
    this.y = next;
    this.tau += h;
    return true;
  }
  // Steps until far-away time t reaches tEnd (or maxSteps). Near the horizon t runs away from τ,
  // so a falling particle seems to freeze there for a far observer, as it should.
  advanceTo(tEnd, maxSteps = 20000) {
    let n = 0;
    while (this.y[3] < tEnd && n++ < maxSteps && this.step());
    return n;
  }
  advanceTau(tauEnd, maxSteps = 20000) {
    let n = 0;
    while (this.tau < tauEnd && n++ < maxSteps && this.step());
    return n;
  }
  // Periapsis advance (radians) between the last two periapses, or null.
  lastPrecession() {
    const n = this.periapses.length;
    return n < 2 ? null : this.periapses[n - 1].phi - this.periapses[n - 2].phi - 2 * Math.PI;
  }
  // dτ/dt for the particle right now (its own clock against a far-away clock).
  clockRate() {
    return (1 - (2 * this.M) / this.y[0]) / this.E;
  }
}

// ---------------------------------------------------------------- light (lensing)
// Units: rs = 1 (M = 1/2). The photon path obeys the exact Schwarzschild orbit equation
// u'' + u = 3Mu^2, written in Cartesian form as  x'' = -(3/2) h^2 x / r^5,  h = |x × x'|.
// Integrated with leapfrog and a step proportional to r. Outside the "bound" sphere the rest of
// the bending is added in one go from the first-order (weak-field) formula.

export const RAY_DEFAULTS = { bound: 60, eta: 0.04, minStep: 0.004, maxStep: 4, maxSteps: 600 };

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const add = (a, b, k = 1) => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];
const len = (a) => Math.sqrt(dot(a, a));
const norm = (a) => { const l = len(a); return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// First-order bend of a nearly straight ray, from the same force law: along the straight line
// (s = distance from its closest approach b) the angle gathered so far is g(s)/b with
// g(s) = s (2s^2 + 3b^2) / (2 (b^2+s^2)^(3/2)), running from -1 to +1 (total 2/b = 4M/b).
const bendG = (s, b) => (s === Infinity ? 1 : (s * (2 * s * s + 3 * b * b)) / (2 * Math.pow(b * b + s * s, 1.5)));

// The ray at p heading v (unit), bent for its run from line position s1 to s2 (s2 may be Infinity).
export function weakBend(p, v, s1, s2) {
  const s = dot(p, v);
  const perp = add(p, v, -s);
  const b = len(perp);
  if (b < 1e-9) return v;
  const ang = (bendG(s2, b) - bendG(s1, b)) / b;
  return norm(add(v, perp, -ang / b));
}

// How far (toward the hole) the ray drifts off the straight line over that run:
// ∫ angle ds = [G(s2) - G(s1) - g(s1)(s2 - s1)] / b, with G = R - b^2/(2R), R = sqrt(b^2+s^2).
export function weakDrift(p, v, s1, s2) {
  const s = dot(p, v);
  const b = len(add(p, v, -s));
  if (b < 1e-9) return 0;
  const G = (x) => { const R = Math.hypot(b, x); return R - (b * b) / (2 * R); };
  return (G(s2) - G(s1) - bendG(s1, b) * (s2 - s1)) / b;
}

// A static (hovering) camera at camPos sees light arriving from local direction d; the ray's
// direction in Schwarzschild coordinates has its radial part scaled by sqrt(1 - rs/r).
export function cameraRayDir(camPos, d) {
  const r = len(camPos);
  const rh = [camPos[0] / r, camPos[1] / r, camPos[2] / r];
  const dr = dot(d, rh);
  return norm(add(add(d, rh, -dr), rh, dr * Math.sqrt(Math.max(1 - 1 / r, 0))));
}

// Traces a light ray backwards from pos along dir. Returns {captured, dir (final), steps,
// minR, crossings: [{p, v}] where it crossed the plane z = 0}.
export function tracePhoton(pos, dir, opts = {}) {
  const o = { ...RAY_DEFAULTS, ...opts };
  let p = pos.slice();
  let v = norm(dir);
  const crossings = [];
  let r = len(p);
  if (r > o.bound) {
    const bq = dot(p, v);
    const disc = bq * bq - (r * r - o.bound * o.bound);
    if (disc <= 0 || bq > 0) return { captured: false, dir: weakBend(p, v, bq, Infinity), steps: 0, minR: r, crossings };
    const t = -bq - Math.sqrt(disc);
    const vb = weakBend(p, v, bq, bq + t);
    const drift = weakDrift(p, v, bq, bq + t);
    const perp = add(p, v, -bq);
    p = add(add(p, v, t), perp, -drift / len(perp));
    v = vb;
  }
  const hv = cross(p, v);
  const h2 = dot(hv, hv);
  let minR = len(p);
  let i = 0;
  for (; i < o.maxSteps; i++) {
    r = len(p);
    minR = Math.min(minR, r);
    if (r < 1) return { captured: true, dir: v, steps: i, minR, crossings };
    if (r > o.bound && dot(p, v) > 0) return { captured: false, dir: weakBend(p, v, dot(p, v), Infinity), steps: i, minR, crossings };
    const dt = Math.min(Math.max(o.eta * r, o.minStep), o.maxStep);
    const acc = (q) => { const rq = Math.max(len(q), 0.5); return add([0, 0, 0], q, (-1.5 * h2) / rq ** 5); };
    const vh = add(v, acc(p), dt * 0.5);
    const pn = add(p, vh, dt);
    v = add(vh, acc(pn), dt * 0.5);
    if (p[2] * pn[2] < 0) crossings.push({ p: add(p, add(pn, p, -1), p[2] / (p[2] - pn[2])), v });
    p = pn;
  }
  return { captured: false, unresolved: true, dir: v, steps: i, minR, crossings };
}

// Deflection angle (radians) of a ray with impact parameter b (in rs), from the tracer.
export function tracedDeflection(b, opts) {
  const res = tracePhoton([-1e7, b, 0], [1, 0, 0], opts);
  if (res.captured) return Infinity;
  return Math.atan2(-res.dir[1], res.dir[0]);
}

// Exact deflection for impact parameter b (rs = 1): 2∫_0^{u0} du / sqrt(1/b^2 - u^2 + u^3) - π,
// with u0 the turning point; u = u0 (1 - y^2) removes the endpoint singularity.
export function exactDeflection(b) {
  if (b <= (3 * Math.sqrt(3)) / 2) return Infinity;
  const roots = cubicRoots(1, -1, 0, 1 / (b * b)).filter((u) => u > 0);
  const u0 = roots[0];
  const F = (u) => 1 / (b * b) - u * u + u * u * u;
  const g = (y) => {
    if (y === 0) return 2 * u0 / Math.sqrt(u0 * (2 * u0 - 3 * u0 * u0)); // limit: -F'(u0) u0 y^2
    const u = u0 * (1 - y * y);
    return (2 * u0 * y) / Math.sqrt(Math.max(F(u), 1e-300));
  };
  return 2 * simpson(g, 0, 1, 20000) - Math.PI;
}

// First-order (weak-field) deflection, 4GM/(c^2 b) = 2 rs / b.
export function weakDeflection(b) {
  return 2 / b;
}

// Critical impact parameter (edge of the shadow) and photon sphere, in rs.
export const B_CRIT = (3 * Math.sqrt(3)) / 2;
export const R_PHOTON = 1.5;
export const R_ISCO = 3;

// Redshift factor g = E_seen / E_emitted for light from a thin disk of gas on circular
// geodesics at r (rs = 1), seen by a static camera at rCam. lambdaZ = photon's L_z/E (b about the
// disk axis, positive if it moves with the gas). Exact for this model (Cunningham 1975).
export function diskRedshift(r, lambdaZ, rCam) {
  const M = 0.5;
  const omega = Math.sqrt(M / (r * r * r));
  return (Math.sqrt(1 - (3 * M) / r) / (1 - omega * lambdaZ)) / Math.sqrt(1 - 1 / rCam);
}

// ---------------------------------------------------------------- gravitational waves
// Two point masses on a slowly shrinking circular orbit (Newtonian motion + quadrupole radiation
// reaction, Peters 1964). Total mass M = 1, mass ratio q = m2/m1 <= 1.

export function chirpMass(m1, m2) {
  return Math.pow(m1 * m2, 0.6) / Math.pow(m1 + m2, 0.2);
}

// Time until the separation shrinks from a to aEnd (Peters): (5/256)(a^4 - aEnd^4)/(m1 m2 M).
export function inspiralTime(a, m1, m2, aEnd = 0) {
  const M = m1 + m2;
  return ((5 / 256) * (a ** 4 - aEnd ** 4)) / (m1 * m2 * M);
}

// Gravitational-wave frequency (twice the orbital one) at separation a: (1/π) sqrt(M/a^3).
export function gwFrequency(a, M = 1) {
  return Math.sqrt(M / (a * a * a)) / Math.PI;
}

// Strain amplitude at distance D for an optimally oriented (face-on) binary:
// h0 = 4 Mc^(5/3) (π f)^(2/3) / D.
export function strainAmplitude(Mc, f, D) {
  return (4 * Math.pow(Mc, 5 / 3) * Math.pow(Math.PI * f, 2 / 3)) / D;
}

export class Binary {
  constructor({ q = 1, a0 = 20, aEnd = 6 } = {}) {
    this.m1 = 1 / (1 + q);
    this.m2 = q / (1 + q);
    this.a = a0;
    this.a0 = a0;
    this.aEnd = aEnd; // the ISCO of the total mass; the model stops here
    this.phase = 0; // orbital phase
    this.t = 0;
    this.merged = false;
  }
  get eta() { return this.m1 * this.m2; } // symmetric mass ratio (M = 1)
  get omega() { return Math.sqrt(1 / this.a ** 3); }
  dadt(a) { return (-64 / 5) * this.eta / (a * a * a); }
  step(dt) {
    if (this.merged) return;
    // midpoint step for a; phase from the midpoint omega
    const am = this.a + 0.5 * dt * this.dadt(this.a);
    if (!(am > this.aEnd)) { this.merged = true; return; }
    const an = this.a + dt * this.dadt(am);
    this.phase += dt * Math.sqrt(1 / am ** 3);
    this.t += dt;
    if (!(an > this.aEnd)) { this.a = this.aEnd; this.merged = true; return; }
    this.a = an;
  }
  // Strain amplitude at distance D, face-on: 4 η M^2/(a D) (M = 1).
  amplitude(D) { return (4 * this.eta) / (this.a * D); }
}
