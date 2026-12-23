// Stage 2: the post-Newtonian sandbox (core/nbody.ts) and the two-hole light model
// (core/binarylens.ts), tested against known results:
// - 1PN periapsis advance 6πGm/(c²a(1 − e²)) for any mass ratio (Robertson 1938, Damour & Deruelle 1985),
//   including Mercury (0.1035″ per orbit, 43″ per century) and S2 round Sgr A* (12.1′ per orbit);
// - 2.5PN radiation reaction: the instantaneous energy loss of a circular binary is Peters' flux, and the
//   integrated shrink rate is Peters' da/dt;
// - Newtonian limits, momentum conservation, merging, test particles;
// - two holes: exact Schwarzschild deflection with one hole, the summed weak-field bend far from two.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../src/core/index.js';
import { exactDeflection } from '../src/physics.js';
const { pnAccelerations, treeAccelerations, PNSim, TREE_MIN } = C;

const rel = (a, b) => Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b), 1e-300);
const AU = C.AU, M_SUN = C.M_SUN, G = C.CODATA.G, c = C.CODATA.c;

/** A two-body system on an orbit (a, e) at periapsis, centre of mass at rest; G = 1 units unless given. */
function binary(m1, m2, a, e, opts) {
  const Gm = opts.G * (m1 + m2);
  const { r, v } = C.periapsisState(Gm, a, e);
  const s = new C.PNSim(opts);
  const f1 = m2 / (m1 + m2), f2 = m1 / (m1 + m2);
  s.setBodies([
    { id: 1, m: m1, kind: 'star', x: r.map((q) => q * f1), v: v.map((q) => q * f1) },
    { id: 2, m: m2, kind: 'star', x: r.map((q) => -q * f2), v: v.map((q) => -q * f2) },
  ]);
  s.track(1, 2);
  return s;
}
const period = (Gm, a) => 2 * Math.PI * Math.sqrt(a ** 3 / Gm);

test('1PN periapsis advance matches 6πGm/(c²a(1−e²)) for a test mass and for equal masses', () => {
  for (const [q, eps, e, tol] of [[1e-3, 1e-4, 0.3, 2e-3], [1, 1e-4, 0.3, 2e-3], [1, 1e-3, 0.6, 2e-2], [0.3, 3e-4, 0.1, 3e-3]]) {
    const s = binary(1 / (1 + q), q / (1 + q), 1, e, { G: 1, c: Math.sqrt(1 / eps), pn1: true, rr: false, rtol: 1e-12 });
    s.advanceTo(period(1, 1) * 8.3);
    const m = s.measurements()[0];
    assert.ok(m.orbits >= 5, `orbits ${m.orbits}`);
    const want = C.pnPrecessionPerOrbit(1, Math.sqrt(1 / eps), 1, 1, e);
    assert.ok(rel(m.advance, want) < tol, `q=${q} ε=${eps} e=${e}: ${m.advance} vs ${want}`);
    assert.ok(rel(m.predictedAdvance, want) < 3 * eps, 'prediction from the osculating elements');
  }
});

test('Newtonian gravity alone: no periapsis advance, energy and momentum conserved', () => {
  const s = binary(0.7, 0.3, 1, 0.5, { G: 1, c: 100, pn1: false, rr: false, rtol: 1e-12 });
  const E0 = s.totals().E;
  s.advanceTo(period(1, 1) * 6.2);
  const m = s.measurements()[0];
  assert.ok(Math.abs(m.advance) < 1e-9, `advance ${m.advance}`);
  const T = s.totals();
  assert.ok(rel(T.E, E0) < 1e-9, `energy ${T.E} vs ${E0}`);
  assert.ok(Math.hypot(...T.P) < 1e-12, `momentum ${T.P}`);
});

test('Mercury: 0.1035″ per orbit, 42.98″ per century (two bodies, real constants)', () => {
  const s = binary(M_SUN, 3.3011e23, 0.387098 * AU, 0.20563, { G, c, pn1: true, rr: false, rtol: 1e-12 });
  const P = period(G * M_SUN, 0.387098 * AU);
  s.advanceTo(P * 4.2);
  const m = s.measurements()[0];
  const arcsec = Math.PI / 648000;
  const perCentury = (m.advance / arcsec) * ((100 * C.YEAR) / P);
  assert.ok(rel(m.advance / arcsec, 0.1035) < 5e-3, `${m.advance / arcsec}″ per orbit`);
  assert.ok(Math.abs(perCentury - 42.98) < 0.2, `${perCentury}″ per century`);
});

test('S2 round Sgr A*: 12.1′ per orbit (GRAVITY 2020 parameters)', () => {
  const a = 0.125058 * 8248.6 * AU, e = 0.884649, M = 4.261e6 * M_SUN;
  const s = binary(M, 15 * M_SUN, a, e, { G, c, pn1: true, rr: false, rtol: 1e-12 });
  s.advanceTo(period(G * M, a) * 2.1);
  const m = s.measurements()[0];
  const arcmin = Math.PI / 10800;
  assert.ok(Math.abs(m.advance / arcmin - 12.1) < 0.15, `${m.advance / arcmin}′`);
  assert.ok(rel(m.advance, m.predictedAdvance) < 5e-3);
});

test('2.5PN: a circular binary loses energy at exactly Peters\' rate', () => {
  // instantaneous check: μ v·a_rel = −(32/5) G⁴ μ² m³ / (c⁵ r⁵)
  const m1 = 0.6, m2 = 0.4, r = 50, cc = 1, Gg = 1;
  const v = Math.sqrt((Gg * (m1 + m2)) / r);
  const x = new Float64Array([m2 * r, 0, 0, -m1 * r, 0, 0]);
  const vel = new Float64Array([0, m2 * v, 0, 0, -m1 * v, 0]);
  const m = new Float64Array([m1, m2]);
  const a = new Float64Array(6), aN = new Float64Array(6);
  C.pnAccelerations(2, m, x, vel, { G: Gg, c: cc, pn1: false, rr: true }, a);
  C.pnAccelerations(2, m, x, vel, { G: Gg, c: cc, pn1: false, rr: false }, aN);
  const mu = (m1 * m2) / (m1 + m2);
  const rr = [0, 1, 2].map((d) => a[d] - aN[d] - (a[3 + d] - aN[3 + d]));
  const vrel = [0, v, 0];
  const dEdt = mu * (rr[0] * vrel[0] + rr[1] * vrel[1] + rr[2] * vrel[2]);
  const peters = (-(32 / 5) * Gg ** 4 * mu ** 2 * (m1 + m2) ** 3) / (cc ** 5 * r ** 5);
  assert.ok(rel(dEdt, peters) < 1e-12, `${dEdt} vs ${peters}`);
  // and it conserves total momentum (the pair's two shares are equal and opposite)
  assert.ok(Math.abs(m1 * (a[1] - aN[1]) + m2 * (a[4] - aN[4])) < 1e-18);
});

test('2.5PN: the orbit shrinks at Peters\' da/dt (Newtonian + RR exactly; with 1PN to O(Gm/ac²))', () => {
  for (const [pn1, aSep, tol] of [[false, 200, 2e-3], [true, 200, 0.04], [false, 60, 2e-3]]) {
    const s = new C.PNSim({ G: 1, c: 1, pn1, rr: true, rtol: 1e-11 });
    const v = pn1 ? C.circularSpeedPN(1, aSep, 0.25, 1) : Math.sqrt(1 / aSep);
    s.setBodies([
      { id: 1, m: 0.5, kind: 'bh', x: [aSep / 2, 0, 0], v: [0, v / 2, 0] },
      { id: 2, m: 0.5, kind: 'bh', x: [-aSep / 2, 0, 0], v: [0, -v / 2, 0] },
    ]);
    s.track(1, 2);
    s.advanceTo(period(1, aSep) * 3.5);
    const m = s.measurements()[0];
    // Peters at the separation now (it has shrunk a little; at a = 60 by ~0.3%)
    const want = C.petersDadt(1, 1, 0.5, 0.5, m.semiMajor, pn1 ? 0 : m.ecc);
    assert.ok(rel(m.dadt, want) < tol, `pn1=${pn1} a=${aSep}: ${m.dadt} vs ${want}`);
    assert.ok(m.semiMajor < aSep, 'it shrinks');
  }
  // Peters' merger time integrates his da/dt
  const t = C.petersTime(1, 1, 0.5, 0.5, 100, 50);
  const beta = (64 / 5) * 0.25;
  assert.ok(rel(t, (100 ** 4 - 50 ** 4) / (4 * beta)) < 1e-14);
});

test('test particles feel the field but do not pull, and fall in within 4Gm/c²', () => {
  const s = new C.PNSim({ G: 1, c: 10, pn1: true, rr: true, rtol: 1e-11 });
  const r = 30;
  s.setBodies([
    { id: 1, m: 1, kind: 'bh', x: [0, 0, 0], v: [0, 0, 0] },
    { id: 2, m: 0, kind: 'test', x: [r, 0, 0], v: [0, C.circularSpeedPN(1, r, 0, 10), 0] },
    { id: 3, m: 0, kind: 'test', x: [5, 0, 0], v: [0, 0, 0] }, // dropped from rest: falls in
  ]);
  s.advanceTo(period(1, r) * 1.5);
  const B = s.bodies();
  assert.deepEqual(B[0].x, [0, 0, 0], 'the hole does not move: test particles have no mass');
  assert.equal(B.length, 2);
  assert.ok(s.events.some((e) => e.kind === 'absorb' && e.ids[0] === 3));
  const rNow = Math.hypot(...B[1].x);
  assert.ok(Math.abs(rNow - r) < 1e-6 * r, `the 1PN circular orbit stays circular: r = ${rNow}`);
});

test('pnAccelerations agrees with eihAccelerations, and test particles cost nothing for the masses', () => {
  const n = 7;
  const b = C.makeBodies(n);
  let seed = 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;
  for (let i = 0; i < n; i++) {
    b.m[i] = i < 4 ? 1 + rnd() : 0;
    for (let d = 0; d < 3; d++) { b.x[3 * i + d] = 10 * rnd(); b.v[3 * i + d] = 0.1 * rnd(); }
  }
  const out1 = new Float64Array(3 * n), out2 = new Float64Array(3 * n);
  C.eihAccelerations(b, 1, 3, out1);
  C.pnAccelerations(n, b.m, b.x, b.v, { G: 1, c: 3, pn1: true, rr: false }, out2);
  for (let i = 0; i < 3 * n; i++) assert.ok(Math.abs(out1[i] - out2[i]) < 1e-14 * (1 + Math.abs(out1[i])));
  // the masses' accelerations do not depend on the test particles
  const four = C.makeBodies(4);
  four.m.set(b.m.subarray(0, 4));
  four.x.set(b.x.subarray(0, 12));
  four.v.set(b.v.subarray(0, 12));
  const out3 = new Float64Array(12);
  C.pnAccelerations(4, four.m, four.x, four.v, { G: 1, c: 3, pn1: true, rr: true }, out3);
  C.pnAccelerations(n, b.m, b.x, b.v, { G: 1, c: 3, pn1: true, rr: true }, out2);
  for (let i = 0; i < 12; i++) assert.ok(Math.abs(out3[i] - out2[i]) < 1e-14 * (1 + Math.abs(out3[i])));
});

test('merging keeps mass and momentum; the merged body carries on', () => {
  const s = new C.PNSim({ G: 1, c: 1e3, pn1: false, rr: false, rtol: 1e-10 });
  s.setBodies([
    { id: 1, m: 3, kind: 'star', R: 0.5, x: [-5, 0.2, 0], v: [1, 0, 0] },
    { id: 2, m: 1, kind: 'star', R: 0.5, x: [5, -0.2, 0], v: [-1, 0, 0] },
  ]);
  const P0 = s.totals().P;
  s.advanceTo(10);
  assert.equal(s.n, 1);
  assert.equal(s.events[0].kind, 'merge');
  const B = s.bodies()[0];
  assert.equal(B.m, 4);
  assert.ok(Math.abs(4 * B.v[0] - P0[0]) < 1e-9 && Math.abs(4 * B.v[1] - P0[1]) < 1e-9);
});

test('negative mass: the +M/−M pair runs away together (Bondi 1957), momentum stays zero', () => {
  const s = new C.PNSim({ G: 1, c: 1e4, pn1: true, rr: true, rtol: 1e-11 });
  s.setBodies([
    { id: 1, m: 1, kind: 'star', x: [0, 0, 0], v: [0, 0, 0] },
    { id: 2, m: -1, kind: 'star', x: [-1, 0, 0], v: [0, 0, 0] },
  ]);
  s.advanceTo(3);
  const [a, b] = s.bodies();
  assert.ok(a.v[0] > 2.5 && b.v[0] > 2.5, `both accelerate in +x: ${a.v[0]}, ${b.v[0]}`);
  assert.ok(Math.abs(a.x[0] - b.x[0] - 1) < 1e-3, 'their distance stays the same');
});

test('editing one body (PNSim.set) keeps the others and the clock, and restarts the measurements', () => {
  const s = binary(1, 1e-3, 1, 0.3, { G: 1, c: 100, pn1: true, rr: false, rtol: 1e-11 });
  s.add({ m: 0, kind: 'test', x: [5, 0, 0], v: [0, 0.4, 0] });
  s.advanceTo(period(1, 1) * 3.2);
  assert.ok(s.measurements()[0].orbits >= 2);
  const before = s.bodies();
  const t = s.t;
  // moving the test particle leaves the tracked pair's measurement alone
  assert.equal(s.set(3, { x: [6, 1, 0] }), true);
  assert.ok(s.measurements()[0].orbits >= 2);
  assert.deepEqual(s.bodies().find((b) => b.id === 3).x, [6, 1, 0]);
  // a new mass and velocity for body 2: only body 2 changes, time goes on, the tracker starts again
  assert.equal(s.set(2, { m: 2e-3, v: [0, 1.1, 0] }), true);
  const after = s.bodies();
  assert.equal(s.t, t);
  assert.equal(after.length, 3);
  const b1 = after.find((b) => b.id === 1), b2 = after.find((b) => b.id === 2);
  assert.deepEqual(b1, before.find((b) => b.id === 1));
  assert.equal(b2.m, 2e-3);
  assert.deepEqual(b2.v, [0, 1.1, 0]);
  assert.deepEqual(b2.x, before.find((b) => b.id === 2).x);
  assert.equal(s.measurements()[0].orbits, 0);
  assert.deepEqual(s.tracked(), [[1, 2]]);
  // kind 'test' takes the mass away; a mass given back with a kind makes it a star again
  s.set(2, { kind: 'test' });
  assert.equal(s.bodies().find((b) => b.id === 2).m, 0);
  s.set(2, { kind: 'star', m: 1e-3 });
  assert.equal(s.bodies().find((b) => b.id === 2).kind, 'star');
  assert.equal(s.set(99, { m: 1 }), false);
  // and it still integrates
  s.advanceTo(t + 1);
  assert.ok(s.t >= t + 1);
});

test('osculatingOrbit: the elements, period and 1PN advance of a body about another', () => {
  // Mercury about the Sun from its periapsis state
  const a = 0.387098 * AU, e = 0.20563, mM = 3.3011e23;
  const { r, v } = C.periapsisState(G * (M_SUN + mM), a, e);
  const o = C.osculatingOrbit(G, c, M_SUN, mM, r, v);
  assert.ok(o.bound);
  assert.ok(rel(o.a, a) < 1e-12 && Math.abs(o.e - e) < 1e-12);
  assert.ok(rel(o.period, period(G * (M_SUN + mM), a)) < 1e-12);
  assert.ok(rel(o.periapsis, a * (1 - e)) < 1e-12);
  assert.ok(rel(o.advance / (Math.PI / 648000), 0.1035) < 3e-3, `${o.advance / (Math.PI / 648000)}″`);
  assert.equal(o.sense, 1);
  // a circular orbit: speed = vCirc, e = 0; going the other way: sense −1
  const w = C.osculatingOrbit(1, 100, 1, 0, [2, 0, 0], [0, -Math.sqrt(0.5), 0]);
  assert.ok(w.e < 1e-12 && rel(w.speed, w.vCirc) < 1e-12 && w.sense === -1);
  // unbound: no period, no advance
  const u = C.osculatingOrbit(1, 100, 1, 0, [1, 0, 0], [0, 2, 0]);
  assert.equal(u.bound, false);
  assert.equal(u.period, null);
  assert.equal(u.advance, null);
});

// ---------------------------------------------------------------- two black holes, light

const deflection = (res) => Math.atan2(-res.dir[1], res.dir[0]);

test('two-hole light model: one hole gives the exact Schwarzschild deflection', () => {
  const one = [{ M: 1, x: [0, 0, 0] }, { M: 0, x: [40, 0, 0] }];
  for (const b of [6, 8, 12, 30]) {
    const r = C.traceTwoHoles([-1000, b, 0], [1, 0, 0], one, { eta: 0.01, escape: 1100 });
    assert.equal(r.captured, -1);
    assert.ok(rel(deflection(r), exactDeflection(b / 2)) < 2e-4, `b = ${b} M: ${deflection(r)} vs ${exactDeflection(b / 2)}`);
  }
  // inside the critical impact parameter √27 M the ray falls in
  assert.equal(C.traceTwoHoles([-1000, 5, 0], [1, 0, 0], one, { eta: 0.01, escape: 1100 }).captured, 0);
});

test('two-hole light model: far from both holes the bends add (weak field 4M₁/b₁ + 4M₂/b₂)', () => {
  const two = [{ M: 0.5, x: [0, -50, 0] }, { M: 0.5, x: [0, 50, 0] }];
  for (const y of [200, 400]) {
    const r = C.traceTwoHoles([-5000, y, 0], [1, 0, 0], two, { eta: 0.01, escape: 5100 });
    const weak = (4 * 0.5) / (y + 50) + (4 * 0.5) / (y - 50);
    assert.ok(rel(deflection(r), weak) < 0.03 * (200 / y), `y = ${y}: ${deflection(r)} vs ${weak}`);
  }
  // a ray aimed at the second hole falls into it
  assert.equal(C.traceTwoHoles([-500, 50, 0], [1, 0, 0], two, { eta: 0.01 }).captured, 1);
  // and the binary layout keeps the centre of mass at the origin
  const H = C.binaryHoles({ q: 0.25, d: 20, phase: 0.7 });
  const com = [0, 1, 2].map((k) => H[0].M * H[0].x[k] + H[1].M * H[1].x[k]);
  assert.ok(Math.hypot(...com) < 1e-12 && Math.abs(H[0].M + H[1].M - 1) < 1e-15);
  assert.ok(rel(Math.hypot(H[0].x[0] - H[1].x[0], H[0].x[1] - H[1].x[1]), 20) < 1e-12);
});

test('two-hole camera: static-observer aberration equals the one-hole formula when the second hole is massless', () => {
  const p = [10, 0, 0];
  const d = [-Math.SQRT1_2, Math.SQRT1_2, 0];
  const w = C.cameraDirTwo(p, d, [{ M: 1, x: [0, 0, 0] }, { M: 0, x: [50, 50, 0] }]);
  // radial part scaled by √(1 − 2M/r)
  const s = Math.sqrt(1 - 2 / 10);
  const want = [-Math.SQRT1_2 * s, Math.SQRT1_2, 0];
  const l = Math.hypot(...want);
  for (let k = 0; k < 3; k++) assert.ok(Math.abs(w[k] - want[k] / l) < 1e-12);
  // the binary's 1PN frequency equals the sandbox's 1PN circular speed (total mass 1)
  for (const q of [1, 0.25]) {
    const eta = q / (1 + q) ** 2;
    assert.ok(rel(C.binaryOmega(20, q) * 20, C.circularSpeedPN(1, 20, eta, 1)) < 1e-14);
  }
  assert.ok(rel(C.binaryOmega(20), Math.sqrt(1 / 8000)) < 1e-15);
  // Peters for the binary in M = 1 units
  assert.ok(rel(C.binaryDadt(1, 20), C.petersDadt(1, 1, 0.5, 0.5, 20)) < 1e-14);
});

// ---------------------------------------------------------------- many masses: the Barnes–Hut tree
function clusterAround(n, seed, Mbh) {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const G = 6.6743e-11, Msun = 1.98841e30, AU = 1.495978707e11;
  const N = n + (Mbh ? 1 : 0);
  const m = new Float64Array(N), x = new Float64Array(3 * N), v = new Float64Array(3 * N);
  let i0 = 0;
  if (Mbh) { m[0] = Mbh; i0 = 1; }
  for (let i = i0; i < N; i++) {
    m[i] = Msun * (0.5 + 10 * rnd() ** 3);
    const r = AU * 2000 * (0.2 + rnd());
    const ct = 2 * rnd() - 1, ph = 2 * Math.PI * rnd(), st = Math.sqrt(1 - ct * ct);
    x[3 * i] = r * st * Math.cos(ph); x[3 * i + 1] = r * st * Math.sin(ph); x[3 * i + 2] = r * ct;
    const vc = Math.sqrt((G * (Mbh || n * Msun)) / r);
    v[3 * i] = -vc * Math.sin(ph); v[3 * i + 1] = vc * Math.cos(ph); v[3 * i + 2] = 0.1 * vc * (rnd() - 0.5);
  }
  return { N, m, x, v };
}

test('nbody tree: accelerations agree with the exact sums to the measured error (θ = 0.5, quadrupoles)', () => {
  const o = { G: 6.6743e-11, c: 299792458, pn1: true, rr: true };
  for (const Mbh of [0, 4.261e6 * 1.98841e30]) {
    const { N, m, x, v } = clusterAround(900, 3, Mbh);
    const ex = new Float64Array(3 * N), tr = new Float64Array(3 * N);
    pnAccelerations(N, m, x, v, o, ex);
    treeAccelerations(N, m, x, v, o, tr, 0.5);
    let rms = 0;
    for (let i = 0; i < N; i++) rms += ex[3 * i] ** 2 + ex[3 * i + 1] ** 2 + ex[3 * i + 2] ** 2;
    rms = Math.sqrt(rms / N);
    const errs = [];
    for (let i = 0; i < N; i++) errs.push(Math.hypot(ex[3 * i] - tr[3 * i], ex[3 * i + 1] - tr[3 * i + 1], ex[3 * i + 2] - tr[3 * i + 2]) / rms);
    errs.sort((a, b) => a - b);
    assert.ok(errs[N >> 1] < 1e-3, `median error ${errs[N >> 1]} (black hole: ${!!Mbh})`);
    assert.ok(errs[N - 1] < 1e-2, `largest error ${errs[N - 1]} (black hole: ${!!Mbh})`);
  }
});

test('nbody tree: a tight relativistic pair inside a cluster keeps its exact 1PN + 2.5PN relative acceleration', () => {
  const o = { G: 6.6743e-11, c: 299792458, pn1: true, rr: true };
  const { N, m, x, v } = clusterAround(700, 5, 0);
  // a neutron-star pair at the cluster's edge, 300 km apart
  const Ms = 1.4 * 1.98841e30, d = 3e5, AU = 1.495978707e11;
  const vc = Math.sqrt((o.G * 2 * Ms) / d) / 2;
  const n2 = N + 2;
  const M2 = new Float64Array(n2), X2 = new Float64Array(3 * n2), V2 = new Float64Array(3 * n2);
  M2.set(m); X2.set(x); V2.set(v);
  M2[N] = Ms; M2[N + 1] = Ms;
  X2.set([5000 * AU + d / 2, 0, 0, 5000 * AU - d / 2, 0, 0], 3 * N);
  V2.set([0, vc, 0, 0, -vc, 0], 3 * N);
  const ex = new Float64Array(3 * n2), tr = new Float64Array(3 * n2);
  pnAccelerations(n2, M2, X2, V2, o, ex);
  treeAccelerations(n2, M2, X2, V2, o, tr, 0.5);
  const rel = (A) => [0, 1, 2].map((k) => A[3 * N + k] - A[3 * (N + 1) + k]);
  const a = rel(ex), b = rel(tr);
  const err = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / Math.hypot(...a);
  // the pair's 1PN part is ~ Gm/(dc²) ≈ 1.4% of its pull; the tree must keep it to far better than that
  assert.ok(err < 1e-9, `relative error ${err}`);
});

test('nbody tree: PNSim switches it on from TREE_MIN masses, and off for negative masses', () => {
  const sim = new PNSim({ G: 6.6743e-11, c: 299792458 });
  const { N, m, x, v } = clusterAround(TREE_MIN, 9, 0);
  const list = [];
  for (let i = 0; i < N; i++) list.push({ id: i + 1, m: m[i], kind: 'star', R: 7e8, x: [x[3 * i], x[3 * i + 1], x[3 * i + 2]], v: [v[3 * i], v[3 * i + 1], v[3 * i + 2]] });
  sim.setBodies(list);
  assert.equal(sim.treeNow, true);
  sim.setBodies(list.slice(0, TREE_MIN - 1));
  assert.equal(sim.treeNow, false);
  list[3].m = -list[3].m;
  sim.setBodies(list);
  assert.equal(sim.treeNow, false);
  sim.setOptions({ tree: 'off' });
  assert.equal(sim.usesTree(), false);
});
