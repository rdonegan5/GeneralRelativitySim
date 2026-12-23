import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSph, parseSph, sphGlsl, sphLatex, sphSpec, toGlsl, SPH_CATALOGUE, SphError } from '../src/sph-metric.js';
import { parse } from '../src/core/expr.js';
import * as K from '../src/core/kerr.js';
import * as C from '../src/core/index.js';

const cat = (id) => SPH_CATALOGUE.find((c) => c.id === id);
const close = (a, b, tol, what) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${what}: ${a} vs ${b}`);

test('typed Schwarzschild matches the closed forms and the Kerr core', () => {
  const S = makeSph(cat('schw'), {});
  close(S.H.outer, 2, 1e-12, 'horizon');
  assert.equal(S.H.cosmo, null);
  close(S.orbitStart, 3, 1e-9, 'photon sphere (orbits start)');
  close(S.photonSpheres[0].r, 3, 1e-9, 'photon sphere (C/A)');
  close(S.photonSpheres[0].b, Math.sqrt(27), 1e-9, 'critical b');
  close(S.iscoR, 6, 1e-6, 'ISCO');
  const o = S.orbiter(S, 8);
  close(o.v, Math.sqrt(1 / 6), 1e-12, 'orbit speed √(M/(r−2M))');
  // the same particle in both cores
  const h = { M: 1, a: 0, Q: 0, Lambda: 0 };
  const a = K.launchGeodesic(h, 10, Math.PI / 2, 0, [0.3, 0, 0.95], 0.5);
  const b = S.launchGeodesic(S, 10, Math.PI / 2, 0, [0.3, 0, 0.95], 0.5);
  K.advanceGeodesic(h, a, 100, { maxSteps: 1e6 });
  S.advanceGeodesic(S, b, 100, { maxSteps: 1e6 });
  close(b.y[1], a.y[1], 1e-9, 'r after t = 100 M');
  close(b.y[3], a.y[3], 1e-9, 'φ after t = 100 M');
  close(b.tau, a.tau, 1e-9, 'proper time');
  // light aimed in is captured; the velocity read back is the one launched
  const l = S.launchGeodesic(S, 10, Math.PI / 2, 0, [-1, 0, 0], 1);
  S.advanceGeodesic(S, l, 100, { maxSteps: 1e5 });
  assert.equal(l.end, 'horizon');
  const p = S.launchGeodesic(S, 12, Math.PI / 2, 1, [0.6, 0, 0.8], 0.4);
  const zv = S.zamoVelocity(S, p);
  close(zv.v, 0.4, 1e-12, 'speed read back');
  close(zv.dir[0], 0.6, 1e-12, 'direction read back');
});

test('typed Reissner–Nordström and Schwarzschild–de Sitter horizons', () => {
  const rn = makeSph(cat('rn'), { Q: 0.6 });
  close(rn.H.outer, 1 + Math.sqrt(1 - 0.36), 1e-10, 'r+');
  close(rn.H.inner, 1 - Math.sqrt(1 - 0.36), 1e-10, 'r−');
  close(rn.photonSpheres[0].r, (3 + Math.sqrt(9 - 8 * 0.36)) / 2, 1e-9, 'RN photon sphere');
  const L = 1e-3;
  const sds = makeSph(cat('sds'), { Lambda: L });
  const H = K.horizons({ M: 1, a: 0, Q: 0, Lambda: L });
  close(sds.H.outer, H.outer, 1e-9, 'SdS event horizon');
  close(sds.H.cosmo, H.cosmo, 1e-9, 'SdS cosmological horizon');
  close(sds.photonSpheres[0].r, 3, 1e-9, 'SdS photon sphere stays at 3M');
});

test('Ellis wormhole: two-sided, throat at 0, light passes through', () => {
  const S = makeSph(cat('ellis'), { k: 3 });
  assert.equal(S.twoSided, true);
  assert.equal(S.H.outer, null);
  assert.equal(S.throat, 0);
  assert.equal(S.photonSpheres[0].r, 0);
  close(S.photonSpheres[0].b, 3, 1e-12, 'critical b = throat radius');
  const l = S.launchGeodesic(S, 10, Math.PI / 2, 0, [-1, 0, 0], 1);
  S.advanceGeodesic(S, l, 1000, { maxSteps: 1e5, rEscape: 50 });
  assert.equal(l.end, 'escaped');
  assert.ok(l.y[1] < -49, `came out on the far side (r = ${l.y[1]})`);
});

test('falling cameras: a raindrop into typed Schwarzschild, a launch through the Ellis throat', () => {
  // dropped from rest far away: at r its speed past the static observer is √(2M/r), E = 1,
  // and its own time from r0 to r is (2/3)(r0^{3/2} − r^{3/2})/√(2M)
  const S = makeSph(cat('schw'), {});
  const r0 = 20;
  const g = S.launchGeodesic(S, r0, Math.PI / 2, 0, [-1, 0, 0], Math.sqrt(2 / r0));
  close(g.pt, -1, 1e-12, 'E = 1');
  S.advanceGeodesic(S, g, 40, { maxSteps: 1e6 });
  const r = g.y[1];
  assert.ok(r < r0 - 1 && r > 2, `fell in a bit (r = ${r})`);
  close(S.zamoVelocity(S, g).v, Math.sqrt(2 / r), 1e-7, 'raindrop speed √(2M/r)');
  close(g.tau, ((2 / 3) * (r0 ** 1.5 - r ** 1.5)) / Math.sqrt(2), 1e-7, 'raindrop proper time');
  // Ellis has no pull (A = 1): launched in at 0.5 c it keeps 0.5 c and comes out in the other universe
  const E = makeSph(cat('ellis'), { k: 3 });
  const w = E.launchGeodesic(E, 10, Math.PI / 2, 0, [-1, 0, 0], 0.5);
  E.advanceGeodesic(E, w, 60, { maxSteps: 1e6, rEscape: 1e4 });
  assert.equal(w.end, 'free');
  assert.ok(w.y[1] < -5, `through the throat (r = ${w.y[1]})`);
  const zv = E.zamoVelocity(E, w);
  close(zv.v, 0.5, 1e-7, 'speed past the static observers');
  assert.ok(zv.dir[0] < 0, 'still heading to more negative r');
  close(w.tau, 60 * Math.sqrt(1 - 0.25), 1e-7, 'own time = far time / γ');
});

test('the curvature pipeline sees the right matter in typed metrics', () => {
  // Schwarzschild typed: vacuum outside; Ellis: negative energy density ρ = −k²/(8π(r²+k²)²)
  const m = C.compileMetric(sphSpec(cat('schw')));
  const r1 = C.analyse(m, [0, 7, 1.1, 0.3], { M: 1, Q: 0, Lambda: 0, k: 0 }, 0, 'static');
  assert.equal(r1.analysis.type, 'vacuum');
  close(r1.curv.Kretschmann, 48 / 7 ** 6, 1e-9, 'Schwarzschild K');
  const e = C.compileMetric(sphSpec(cat('ellis')));
  const r2 = C.analyse(e, [0, 2, 1.1, 0.3], { M: 1, Q: 0, Lambda: 0, k: 3 }, 0, 'static');
  close(r2.Tf[0][0], -9 / (8 * Math.PI * 13 ** 2), 1e-9, 'Ellis energy density');
});

test('expressions: names checked, GLSL and LaTeX made, nothing evaluated', () => {
  assert.throws(() => parseSph({ A: '1 - 2*M/r', B: '1', C: 'r^2 + x' }), SphError);
  assert.throws(() => parseSph({ A: 'alert(1)', B: '1', C: 'r^2' }), SphError);
  assert.throws(() => parseSph({ A: '', B: '1', C: 'r^2' }), /empty/);
  for (const c of SPH_CATALOGUE) {
    const g = sphGlsl(c);
    assert.match(g, /vec2 fA\(float r\)/);
    assert.doesNotMatch(g, /NaN|undefined|Infinity/);
    assert.match(sphLatex(c), /^ds\^2 = /);
  }
  // whole-number powers avoid pow() (undefined for negative bases in GLSL); others keep it
  assert.equal(toGlsl(parse('r^2')), 'dipow(vec2(r, 1.0), 2)');
  assert.match(toGlsl(parse('r^(3/2)')), /^dpow\(/);
  assert.equal(toGlsl(parse('2.5e-3')), 'vec2(0.0025, 0.0)');
  assert.equal(toGlsl(parse('3e-9')), 'vec2(3.0e-9, 0.0)');
  assert.equal(toGlsl(parse('1e6')), 'vec2(1000000.0, 0.0)');
  assert.equal(sphLatex(cat('ellis')), 'ds^2 = -dt^2 + dr^2 + \\left(r^{2} + k^{2}\\right)\\,d\\Omega^2');
});
