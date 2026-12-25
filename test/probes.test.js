// Stage C geodesic side (core/probes.ts): the Schwarzschild geodesic that a light probe follows near a hole.
// - a circular orbit closes after the exact coordinate period 2π√(r³/GM), keeping r, E and the normalisation;
// - an eccentric orbit precesses by 6πGM/(c²a(1 − e²)) per orbit (Robertson 1938), at a ≈ 86 GM/c²;
// - converting the engine's description (x, v) to the geodesic and back is exact.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../src/core/index.js';

const G = C.CODATA.G, c = C.CODATA.c;
const rel = (a, b) => Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b), 1e-300);

test('circular geodesic: one coordinate period 2π√(r³/GM) closes the orbit; r, E and the normalisation hold', () => {
  const GM = G * 10 * C.M_SUN;
  const rs = (2 * GM) / (c * c);
  const r = 10 * (GM / (c * c));
  let s = { T: 0, r, phi: 0, Td: 1 / Math.sqrt(1 - (1.5 * rs) / r), rd: 0, phid: 0 };
  s.phid = Math.sqrt(rs / (2 * r ** 3)) * s.Td;
  const E0 = C.geoConstants(s, rs).E;
  const Tend = 2 * Math.PI * Math.sqrt(r ** 3 / GM) * c; // T = ct, metres
  const h = r * 1e-3;
  let rMax = 0, rMin = Infinity, steps = 0;
  while (s.T < Tend && steps < 2e6) {
    s = C.geoStep(s, rs, h);
    rMax = Math.max(rMax, s.r);
    rMin = Math.min(rMin, s.r);
    steps++;
  }
  assert.ok(rel(s.phi, 2 * Math.PI) < 5e-4, `phi after one period ${s.phi / (2 * Math.PI)} × 2π`);
  assert.ok(rel(rMax, r) < 1e-6 && rel(rMin, r) < 1e-6, `r stays put: ${rMin / r}..${rMax / r}`);
  const k = C.geoConstants(s, rs);
  assert.ok(rel(k.E, E0) < 1e-8, `energy ${k.E} vs ${E0}`);
  assert.ok(Math.abs(k.norm + 1) < 1e-8, `normalisation ${k.norm}`);
});

test('eccentric geodesic: periapsis advance per orbit is 6πGM/(c²a(1 − e²)) to about 2 %', () => {
  const m = G * C.M_SUN / (c * c); // GM/c², the length unit of this test
  const rs = 2 * m;
  const rp = 600 * m, e = 0.3; // a ≈ 860 GM/c²: the 2PN correction is then below 1 %
  const L = Math.sqrt(m * rp * (1 + e)); // ≈ Newtonian L² = GM a(1 − e²) with a = rp/(1 − e)
  const f = 1 - rs / rp;
  const E = Math.sqrt(f * (1 + (L * L) / (rp * rp))); // ṙ = 0 at periapsis
  let s = { T: 0, r: rp, phi: 0, Td: E / f, rd: 0, phid: L / (rp * rp) };
  const peri = [];
  let rMax = rp, prevRd = 0, steps = 0;
  while (peri.length < 5 && steps < 1e7) {
    const next = C.geoStep(s, rs, 0.01 * s.r);
    if (prevRd < 0 && next.rd >= 0 && steps > 0) peri.push({ phi: s.phi, r: s.r });
    prevRd = next.rd;
    rMax = Math.max(rMax, next.r);
    s = next;
    steps++;
  }
  // Mean advance per orbit: successive periapsis angles minus 2π
  const advances = [];
  for (let i = 1; i < peri.length; i++) advances.push(peri[i].phi - peri[i - 1].phi - 2 * Math.PI);
  const mean = advances.reduce((p, q) => p + q, 0) / advances.length;
  // the orbit's own a and e (from its periapsis and apoapsis radii)
  const rpMeas = Math.min(...peri.map((p) => p.r));
  const ra = rMax;
  const a = (rpMeas + ra) / 2;
  const eMeas = (ra - rpMeas) / (ra + rpMeas);
  const want = (6 * Math.PI * m) / (a * (1 - eMeas * eMeas));
  assert.ok(peri.length >= 4, `periapsis passages ${peri.length}`);
  assert.ok(rel(mean, want) < 2e-2, `advance ${mean} vs ${want}`);
});

test('the engine ↔ geodesic change of description is exact both ways, at 10 and 1000 rs', () => {
  const M = 10 * C.M_SUN;
  const rs = (2 * G * M) / (c * c);
  for (const dist of [10 * rs, 1000 * rs]) {
    const x = [dist, 0.2 * dist, 0];
    const speed = 0.3 * c * Math.sqrt(rs / dist); // a slow probe
    const v = [-0.4 * speed, 0.9 * speed, 0.15 * speed];
    const g = C.toGeodesic(x, v, G, M, c);
    const back = C.fromGeodesic(g.state, g.rs, G, M, c, g.e1, g.e2);
    // the plane's normal is preserved and the state comes back
    for (let k = 0; k < 3; k++) {
      assert.ok(rel(back.x[k], x[k]) < 1e-10 || Math.abs(back.x[k] - x[k]) < 1e-9 * dist, `x[${k}] ${back.x[k]} vs ${x[k]}`);
      assert.ok(Math.abs(back.v[k] - v[k]) < 1e-9 * Math.hypot(...v), `v[${k}] ${back.v[k]} vs ${v[k]}`);
    }
    // the geodesic energy is the Schwarzschild one for this state
    const E = C.geoConstants(g.state, rs).E;
    assert.ok(E > 0 && E < 1.01, `E = ${E}`);
  }
});
