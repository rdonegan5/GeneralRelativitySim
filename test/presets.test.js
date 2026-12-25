// Sandbox starting scenes (core/presets.ts) run through the post-Newtonian engine (core/nbody.ts):
// - Earth and Moon for 100 years: energy conserved, the orbit's size and eccentricity hold, and the
//   period matches Kepler's law with the two masses;
// - Sun and Earth: one year gives Earth's orbit back (a, e and the period from Kepler's law);
// - two black holes: the inspiral rate matches Peters' (1964) formula, a(t)⁴ = a₀⁴ − 4βt, over the
//   first part of the spiral (the 1PN and 2.5PN terms are good to about 1 % at this separation).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../src/core/index.js';

const rel = (a, b) => Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b), 1e-300);
const G = C.CODATA.G, c = C.CODATA.c;

function engine(bodies, rtol = 1e-10) {
  const s = new C.PNSim({ G, c, pn1: true, rr: true, rtol, tree: 'off' });
  s.setBodies(bodies);
  s.track(1, 2);
  return s;
}
const keplerPeriod = (a, mt) => 2 * Math.PI * Math.sqrt(a ** 3 / (G * mt));

test('presets: the bodies, their kinds and the centre of mass at rest', () => {
  for (const build of [C.earthMoon, C.sunEarth, C.binaryBH]) {
    const b = build();
    assert.equal(b.length, 2);
    const M = b[0].m + b[1].m;
    for (let d = 0; d < 3; d++) {
      const cm = (b[0].m * b[0].x[d] + b[1].m * b[1].x[d]) / M;
      const cv = (b[0].m * b[0].v[d] + b[1].m * b[1].v[d]) / M;
      assert.ok(Math.abs(cm) < 1e-6 * Math.hypot(b[0].x[0], b[0].x[1]), `centre of mass ${cm}`);
      assert.ok(Math.abs(cv) < 1e-9, `centre-of-mass velocity ${cv}`);
    }
  }
  const [earth, moon] = C.earthMoon();
  assert.equal(earth.name, 'Earth');
  assert.equal(moon.name, 'Moon');
  assert.equal(earth.kind, 'star');
  assert.ok(Math.abs(moon.m / earth.m - 0.0123) < 1e-3, 'Moon/Earth mass ratio');
  const [h1, h2] = C.binaryBH();
  assert.equal(h1.kind, 'bh');
  assert.equal(h2.kind, 'bh');
  assert.equal(h1.m, 10 * C.M_SUN);
});

test('Earth and Moon: 100 years of orbits keep the energy, the size, the shape and the period', () => {
  const s = engine(C.earthMoon(), 1e-10);
  const E0 = s.totals().E;
  const a0 = C.MOON.a, e0 = C.MOON.e;
  const mt = C.M_EARTH + C.MOON.m;
  assert.ok(s.advanceTo(100 * C.YEAR, 5e6, 60000), 'reached 100 years');
  const dE = rel(s.totals().E, E0);
  assert.ok(dE < 1e-6, `energy drift ${dE}`);
  const m = s.measurements()[0];
  // the tracker keeps the last 400 periapsis passages, so this counts 399 of the ~1350 orbits
  assert.ok(m.orbits >= 300, `orbits ${m.orbits}`);
  assert.ok(rel(m.semiMajor, a0) < 1e-4, `a ${m.semiMajor} vs ${a0}`);
  assert.ok(Math.abs(m.ecc - e0) < 1e-4, `e ${m.ecc} vs ${e0}`);
  assert.ok(rel(m.period, keplerPeriod(a0, mt)) < 1e-4, `period ${m.period} vs ${keplerPeriod(a0, mt)}`);
  // the Moon's sidereal month is 27.32 days; the Kepler period with these masses is 27.29 days (0.1 % apart)
  assert.ok(rel(m.period / C.DAY, 27.32) < 2e-3, `period in days ${m.period / C.DAY}`);
});

test('Sun and Earth: one year gives Earth back its orbit (a = 1 AU, e = 0.0167, 365.26 days)', () => {
  const s = engine(C.sunEarth(), 1e-10);
  assert.ok(s.advanceTo(C.YEAR, 5e6, 60000));
  const m = s.measurements()[0];
  assert.ok(rel(m.semiMajor, C.AU) < 1e-6, `a/AU ${m.semiMajor / C.AU}`);
  assert.ok(Math.abs(m.ecc - C.EARTH_ORBIT.e) < 1e-5, `e ${m.ecc}`);
  assert.ok(rel(m.period / C.DAY, 365.256) < 1e-3, `period ${m.period / C.DAY} d`);
});

test('two black holes: the inspiral rate follows Peters (a⁴ falls linearly in time) over the first part of the spiral', () => {
  const a0 = 1e7; // the preset's default separation (binaryBH)
  const m1 = 10 * C.M_SUN, m2 = 10 * C.M_SUN;
  const beta = ((64 / 5) * G ** 3 * m1 * m2 * (m1 + m2)) / c ** 5;
  const s = engine(C.binaryBH(G, c, a0), 1e-9);
  const tEnd = 0.05 * C.petersTime(G, c, m1, m2, a0);
  assert.ok(s.advanceTo(tEnd, 3e6, 100000), 'reached the end of the segment');
  const m = s.measurements()[0];
  // the osculating a wobbles by ~e·a, so compare the shrink over the segment (from the first sample) and the rate
  const first = s.trackers[0].samples[0];
  const shrinkPeters = Math.pow(a0 ** 4 - 4 * beta * first.t, 0.25) - Math.pow(a0 ** 4 - 4 * beta * s.t, 0.25);
  const shrink = first.a - m.semiMajor;
  assert.ok(Math.abs(shrink - shrinkPeters) < 0.05 * shrinkPeters, `shrink ${shrink} vs Peters ${shrinkPeters}`);
  const dadtPeters = C.petersDadt(G, c, m1, m2, m.semiMajor);
  assert.ok(Math.abs(m.dadt - dadtPeters) < 0.03 * Math.abs(dadtPeters), `da/dt ${m.dadt} vs Peters ${dadtPeters}`);
});
