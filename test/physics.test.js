import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../src/physics.js';

const close = (a, b, rel, msg) => assert.ok(Math.abs(a - b) <= rel * Math.abs(b), `${msg}: ${a} vs ${b} (allowed ${rel * 100}%)`);

// Runs a particle from apoapsis until it has passed `n` periapses.
function precessionOf(p, e, n = 3) {
  const o = P.orbitFromPE(p, e);
  const part = new P.Particle({ r: o.rApo, ur: 0, E: o.E, L: o.L });
  for (let i = 0; i < 5e6 && part.periapses.length < n; i++) part.step();
  return part.lastPrecession();
}

test('precession per orbit matches 6πGM/(c²a(1−e²)) in the weak field', () => {
  // p = a(1-e^2) = 1000 M: the first-order formula should be within about 0.5%.
  const measured = precessionOf(1000, 0.2);
  close(measured, P.weakFieldPrecession(1000), 0.006, 'p = 1000M');
  // Mercury-like eccentricity at p = 5000 M: closer still.
  close(precessionOf(5000, 0.206), P.weakFieldPrecession(5000), 0.0015, 'p = 5000M');
});

test('precession matches the exact elliptic integral, also in strong field', () => {
  for (const [p, e] of [[200, 0.3], [24, 0.5], [12, 0.1]]) {
    close(precessionOf(p, e), P.exactPrecession(p, e), 1e-6, `p = ${p}M, e = ${e}`);
  }
  // ...where the first-order formula is far off (that is why the app shows both).
  assert.ok(P.exactPrecession(12, 0.1) > 1.5 * P.weakFieldPrecession(12));
});

test("Mercury's anomalous precession is about 43 arcseconds per century", () => {
  const GM = 1.32712440018e20, c = 299792458, a = 5.7909e10, e = 0.20563;
  const perOrbit = (6 * Math.PI * GM) / (c * c * a * (1 - e * e));
  const arcsecPerCentury = perOrbit * (180 / Math.PI) * 3600 * (36525 / 87.969);
  close(arcsecPerCentury, 43.0, 0.01, 'Mercury');
});

test('a launched circular orbit stays circular; classifyOrbit reads p and e back', () => {
  const M = 1, r = 10;
  const l = P.launch(r, 0, P.circularSpeed(r, M), M);
  const part = new P.Particle({ r, ur: l.ur, E: l.E, L: l.L });
  part.advanceTo(5000);
  close(part.r, r, 1e-6, 'radius');
  const o = P.orbitFromPE(30, 0.4);
  const k = P.classifyOrbit(o.E, o.L, 1, o.rApo);
  assert.equal(k.kind, 'bound');
  close(k.p, 30, 1e-9, 'p');
  close(k.e, 0.4, 1e-9, 'e');
  // too slow sideways: it falls in
  const slow = P.launch(10, 0, 0.1, M);
  assert.equal(P.classifyOrbit(slow.E, slow.L, M, 10).kind, 'plunge');
});

test('time dilation: sqrt(1 - rs/r)', () => {
  assert.equal(P.staticClockRate(4, 1), Math.sqrt(0.75));
  assert.equal(P.staticClockRate(1, 1), 0);
  close(P.staticClockRate(1.5, 1), 1 / Math.sqrt(3), 1e-12, 'photon sphere');
  // Earth's surface vs far away: about 7e-10 slower (part of the GPS correction).
  const rsEarth = 8.870e-3, R = 6.371e6;
  close(1 - P.staticClockRate(R, rsEarth), 6.96e-10, 0.01, 'Earth');
  // A circular orbit: gravity and speed together give sqrt(1 - 3M/r).
  const M = 1, r = 12;
  const l = P.launch(r, 0, P.circularSpeed(r, M), M);
  const part = new P.Particle({ r, ur: l.ur, E: l.E, L: l.L });
  close(part.clockRate(), P.circularClockRate(r, M), 1e-12, 'orbiting clock');
  // and the light it sends out is stretched by the same factor
  close(P.redshiftedWavelength(500, 2, 1), 500 * Math.SQRT2, 1e-12, 'redshift');
});

test('light deflection: 4GM/(c²b) in the weak limit (traced with the shader algorithm)', () => {
  for (const b of [1000, 3000]) {
    close(P.tracedDeflection(b), P.weakDeflection(b), 0.002, `b = ${b} rs`);
  }
  // The integrator itself (b inside the traced sphere) against the analytic weak limit, b = 50 rs:
  // the exact answer is 3% above 4GM/b (second-order term), and the tracer follows the exact one.
  close(P.tracedDeflection(50), P.weakDeflection(50) * (1 + (15 * Math.PI) / 32 / 50), 0.002, 'b = 50 rs, with 2nd order');
});

test('light deflection: tracer matches the exact integral in strong field', () => {
  for (const b of [2.7, 3, 5, 10, 20, 50]) {
    close(P.tracedDeflection(b), P.exactDeflection(b), 0.005, `b = ${b} rs`);
  }
  // Inside the critical impact parameter (shadow edge, 3√3/2 rs) light is captured.
  assert.equal(P.tracedDeflection(2.5), Infinity);
  assert.equal(P.tracePhoton([-1e7, 2.5, 0], [1, 0, 0]).captured, true);
});

test('a static camera sees radial rays radially and tangential rays tangentially', () => {
  const cam = [3, 0, 0];
  assert.deepEqual(P.cameraRayDir(cam, [-1, 0, 0]).map((x) => +x.toFixed(12)), [-1, 0, 0]);
  assert.deepEqual(P.cameraRayDir(cam, [0, 1, 0]).map((x) => +x.toFixed(12)), [0, 1, 0]);
  // a 45° local ray is steeper in Schwarzschild coordinates (tan β = tan α / sqrt(1 - rs/r))
  const d = P.cameraRayDir(cam, [-Math.SQRT1_2, Math.SQRT1_2, 0]);
  close(d[1] / -d[0], 1 / Math.sqrt(1 - 1 / 3), 1e-12, 'aberration');
});

test("embedding diagram (Flamm's paraboloid) has the right radial distances", () => {
  const rs = 1;
  assert.equal(P.embeddingHeight(1, rs), 0);
  assert.ok(Number.isNaN(P.embeddingHeight(0.5, rs)));
  // along the surface, ds^2 = dr^2 + dz^2 must equal the metric's dr^2 / (1 - rs/r)
  for (const r of [1.2, 2, 5, 20]) {
    const h = 1e-6;
    const dz = (P.embeddingHeight(r + h, rs) - P.embeddingHeight(r - h, rs)) / (2 * h);
    close(1 + dz * dz, 1 / (1 - rs / r), 1e-6, `r = ${r}`);
  }
});

test('proper radial distance and shadow size', () => {
  const rs = 1;
  const numeric = P.simpson((r) => 1 / Math.sqrt(1 - rs / r), 2, 10, 4000);
  close(P.properRadialDistance(2, 10, rs), numeric, 1e-8, 'proper distance');
  assert.ok(P.properRadialDistance(1.5, 3, rs) > 1.5); // more room than flat space
  close(P.shadowAngle(1.5), Math.PI / 2, 1e-12, 'photon sphere: half the sky');
  close(P.shadowAngle(1e6), P.B_CRIT / 1e6, 1e-5, 'far away: b_crit / r');
  // the tracer agrees: a ray just inside the shadow edge from r = 10 falls in, just outside escapes
  const r = 10, a = P.shadowAngle(r);
  const ray = (ang) => P.tracePhoton([r, 0, 0], P.cameraRayDir([r, 0, 0], [-Math.cos(ang), Math.sin(ang), 0]), { eta: 0.01, maxSteps: 4000 });
  assert.equal(ray(a * 0.995).captured, true);
  assert.equal(ray(a * 1.005).captured, false);
});

test('gravitational waves: inspiral time, ISCO frequency and strain scale', () => {
  // numeric inspiral vs Peters' formula
  const bin = new P.Binary({ q: 1, a0: 20, aEnd: 6 });
  while (!bin.merged) bin.step(0.5);
  close(bin.t, P.inspiralTime(20, 0.5, 0.5, 6), 0.002, 'time to ISCO');
  // GW frequency at the ISCO: about 4400 Hz for one solar mass
  close(P.gwFrequency(6) / P.M_SUN_S, 4397, 0.002, 'f_ISCO');
  // GW150914-like: Mc ≈ 28 suns, f = 150 Hz, 410 Mpc → h ~ 1e-21 (all lengths in km, f as f/c)
  const h = P.strainAmplitude(28.3 * P.M_SUN_KM, 150 / 299792.458, 410 * P.MPC_KM);
  assert.ok(h > 1e-21 && h < 4e-21, `h = ${h}`);
  close(P.chirpMass(0.5, 0.5), Math.pow(0.25, 0.6), 1e-12, 'chirp mass');
});

test('disk redshift: gas coming toward us is blueshifted, the far side redshifted', () => {
  const r = 6, rCam = 1e9;
  const still = P.diskRedshift(r, 0, rCam);
  close(still, Math.sqrt(1 - 1.5 / r), 1e-9, 'transverse');
  assert.ok(P.diskRedshift(r, 5, rCam) > still);
  assert.ok(P.diskRedshift(r, -5, rCam) < still);
});
