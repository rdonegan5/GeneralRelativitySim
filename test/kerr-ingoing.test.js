// Through the horizon: the ingoing-coordinate twin of the Kerr–Newman–de Sitter tracer (core/kerr.ts)
// against the Boyer–Lindquist one outside the hole, and against closed forms inside it.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../src/core/kerr.js';

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${msg}: ${a} vs ${b}`);
const hole = (a, Q = 0, Lambda = 0) => ({ M: 1, a, Q, Lambda });
const dot = (g, x, y) => { let s = 0; for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) s += g[i][j] * x[i] * y[j]; return s; };

test('ingoing metric: inverse pair, ingoing Eddington–Finkelstein for Schwarzschild, regular at the horizon', () => {
  for (const h of [hole(0), hole(0.9, 0.3), hole(0.6, 0.2, 0.01)]) {
    for (const r of [0.7, K.horizons(h).outer, 3, 9]) {
      const g = K.metricIn(h, r, 1.1), gi = K.inverseMetricIn(h, r, 1.1);
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
        let s = 0;
        for (let k = 0; k < 4; k++) s += g[i][k] * gi[k][j];
        close(s, i === j ? 1 : 0, 1e-9, `g·g⁻¹ [${i}][${j}] at r = ${r}`);
      }
    }
  }
  // ds² = −(1 − 2M/r) dv² + 2 dv dr + r² dΩ²
  const g = K.metricIn(hole(0), 2, Math.PI / 2);
  close(g[0][0], 0, 1e-12, 'g_vv at r = 2M');
  close(g[0][1], 1, 1e-12, 'g_vr');
  close(g[1][1], 0, 1e-12, 'g_rr');
  close(g[3][3], 4, 1e-12, 'g_φφ');
});

test('ingoing tracer sees the same sky as the Boyer–Lindquist one from a hovering camera', () => {
  const cases = [[hole(0.9, 0.3), 8, 1.2], [hole(0.99), 3.2, 1.45], [hole(0.5, 0, 2e-3), 6, 0.9], [hole(0), 4, 1.5]];
  for (const [h, r, th] of cases) {
    const z = K.zamo(h, r, th);
    const frame = K.cameraFrameIn(h, r, th, z.u);
    const ph = 0.4;
    const phIn = ph + K.phiShift(h, r);
    for (const n of [[-0.6, 0.3, 0.74], [0.2, -0.5, 0.84], [-0.95, 0.1, -0.29], [0.9, 0.3, -0.31], [-0.3, -0.8, 0.52]]) {
      const l = Math.hypot(...n);
      const nn = n.map((x) => x / l);
      const L = K.launch(h, r, th, ph, nn, 0);
      const a = K.traceRay(h, L.pt, L.pp, L.y, { rEscape: 400, eta: 0.004 });
      const k = K.pixelMomentum(frame, nn);
      close(k[0], L.pt, 1e-9, 'p_t from the frame');
      close(k[3], L.pp, 1e-9, 'p_φ from the frame');
      const b = K.traceRayIn(h, k, [0, r, th, phIn], { rEscape: 400, eta: 0.004 });
      assert.equal(b.end === 'sky', a.end === 'sky', `same fate (${a.end} vs ${b.end}) for n = ${nn}`);
      // with Λ there is no flat far away: the direction still turns a little between the two stopping radii
      if (a.end === 'sky') for (let i = 0; i < 3; i++) close(b.dir[i], a.dir[i], h.Lambda ? 2e-3 : 2e-5, `sky direction [${i}] for a = ${h.a}, n = ${nn}`);
    }
  }
});

test('the camera frame is orthonormal, inside the horizon too', () => {
  const h = hole(0.7, 0.2);
  const L = K.launchGeodesic(h, 12, 1.3, 0, [-1, 0.1, 0.2], 0.4);
  const g = K.toIngoing(h, L);
  for (const target of [5, K.horizons(h).outer, 1.2]) {
    while (g.y[1] > target && g.end === 'free') K.advanceProper(h, g, 0.01);
    assert.ok(Math.abs(g.y[1] - target) < 0.05, `reached r = ${target} (at ${g.y[1]})`);
    const u = K.velocityIn(h, g);
    const gm = K.metricIn(h, g.y[1], g.y[2]);
    close(dot(gm, u, u), -1, 1e-6, `u·u at r = ${g.y[1]}`);
    const f = K.cameraFrameIn(h, g.y[1], g.y[2], u);
    const E = [f.up.u, f.up.e1, f.up.e2, f.up.e3];
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) close(dot(gm, E[i], E[j]), i === j ? (i ? 1 : -1) : 0, 1e-8, `frame [${i}][${j}] at r = ${g.y[1]}`);
  }
});

test('a raindrop falls through the Schwarzschild horizon on time: τ = (2/3)(r₀^{3/2} − r^{3/2})/√(2M)', () => {
  const h = hole(0);
  const r0 = 20;
  const g = K.toIngoing(h, K.launchGeodesic(h, r0, Math.PI / 2, 0, [-1, 0, 0], Math.sqrt(2 / r0)));
  for (const r of [10, 2.5, 2, 1.2, 0.4]) {
    while (g.y[1] > r && g.end === 'free') K.advanceProper(h, g, Math.min(0.5, (g.y[1] - r) / 2 + 1e-4), { eta: 0.002 });
    const rr = g.y[1];
    close(g.tau, ((2 / 3) * (r0 ** 1.5 - rr ** 1.5)) / Math.sqrt(2), 1e-6, `proper time at r = ${rr}`);
    const u = K.velocityIn(h, g);
    close(dot(K.metricIn(h, rr, g.y[2]), u, u), -1, 1e-8, `normalisation at r = ${rr}`);
  }
  while (g.end === 'free') K.advanceProper(h, g, 0.05, { eta: 0.002 });
  assert.equal(g.end, 'singular');
  close(g.tau, ((2 / 3) * r0 ** 1.5) / Math.sqrt(2), 1e-3, 'reaches r = 0 at (2/3) r₀^{3/2}/√2');
});

test('spinning and charged holes: the fall ends at the inner (Cauchy) horizon', () => {
  for (const h of [hole(0.8), hole(0, 0.6), hole(0.5, 0.4, 1e-3)]) {
    const g = K.toIngoing(h, K.launchGeodesic(h, 10, 1.3, 0, [-1, 0, 0], 0.3));
    for (let i = 0; i < 2000 && g.end === 'free'; i++) K.advanceProper(h, g, 0.5);
    assert.equal(g.end, 'cauchy', `a = ${h.a}, Q = ${h.Q}`);
    const H = K.horizons(h);
    assert.ok(g.y[1] < H.inner * 1.01 && g.y[1] > H.inner * 0.99, `stopped at r₋ = ${H.inner} (r = ${g.y[1]})`);
  }
});

test('from inside the horizon: looking out shows the sky, looking down the dark of the hole', () => {
  for (const h of [hole(0), hole(0.7)]) {
    const g = K.toIngoing(h, K.launchGeodesic(h, 15, 1.4, 0, [-1, 0, 0], 0.4));
    const target = h.a ? 1.6 : 1;
    while (g.y[1] > target && g.end === 'free') K.advanceProper(h, g, 0.05);
    assert.ok(g.y[1] < K.horizons(h).outer, 'inside');
    const f = K.cameraFrameIn(h, g.y[1], g.y[2], K.velocityIn(h, g));
    const fate = (n) => {
      const l = Math.hypot(...n);
      return K.traceRayIn(h, K.pixelMomentum(f, n.map((x) => x / l)), g.y.slice(0, 4), { rEscape: 300 }).end;
    };
    // every ray goes back out through the horizon: to the sky, or (looking down) back towards the
    // white-hole horizon, which a real hole replaces with the star that collapsed: dark
    let sky = 0;
    for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) for (const x of [-1, 1]) {
      const e = fate([x, i * 0.4, j * 0.4]);
      assert.ok(e === 'sky' || e === 'horizon', `ends on the sky or the dark (got ${e})`);
      if (e === 'sky') sky++;
    }
    for (const n of [[1, 0, 0], [1, 0.4, 0.4], [0.2, -1, 0], [0.2, 0, 1]]) assert.equal(fate(n), 'sky', `looking out (n = ${n}) sees sky, a = ${h.a}`);
    assert.equal(fate([-1, 0, 0]), 'horizon', `straight down is dark, a = ${h.a}`);
    assert.ok(sky > 49, `most of the view is sky (${sky} of 98)`);
  }
});

test('in and out of ingoing coordinates is the identity outside the horizon', () => {
  const h = hole(0.9, 0.2);
  const L = K.launchGeodesic(h, 7, 1.0, 0.3, [0.3, -0.2, 0.9], 0.5);
  const back = K.fromIngoing(h, K.toIngoing(h, L));
  for (let i = 0; i < 6; i++) close(back.y[i], L.y[i], 1e-10, `y[${i}]`);
  close(back.pt, L.pt, 1e-12, 'p_t');
});

test('phiShift: exact (partial fractions) matches quadrature, and is instant at the horizon', () => {
  const simpson = (f, a, b, n = 200000) => { let s = 0; const hh = (b - a) / n; for (let i = 0; i <= n; i++) s += (i === 0 || i === n ? 1 : i % 2 ? 4 : 2) * f(a + i * hh); return (s * hh) / 3; };
  for (const h of [{ M: 1, a: 0.9, Q: 0, Lambda: 0 }, { M: 1, a: 0.6, Q: 0.3, Lambda: 0 }, { M: 1, a: 0.5, Q: 0.4, Lambda: 1e-3 }, { M: 1, a: 0.7, Q: 0, Lambda: -1e-3 }, { M: 1, a: 1.2, Q: 0, Lambda: 0 }]) {
    const H = K.horizons(h), Xi = 1 + (h.Lambda * h.a * h.a) / 3;
    const Dr = (x) => K.funcs(h, x, Math.PI / 2).Dr;
    for (const r of [(H.outer ?? 0) + 0.5, 20]) {
      const ref = h.Lambda > 0
        ? Xi * h.a * simpson((x) => 1 / Dr(x), (H.outer + H.cosmo) / 2, r)
        : -Xi * h.a * simpson((u) => (u === 0 ? (h.Lambda === 0 ? 1 : 0) : 1 / (Dr(1 / u) * u * u)), 0, 1 / r);
      assert.ok(Math.abs(K.phiShift(h, r) - ref) < 1e-8, `${JSON.stringify(h)} r=${r}: ${K.phiShift(h, r)} vs ${ref}`);
    }
    if (H.outer !== null) {
      const t = performance.now();
      for (const d of [1e-3, 1e-6, 1e-9]) assert.ok(Number.isFinite(K.phiShift(h, H.outer + d)));
      assert.ok(performance.now() - t < 50, 'phiShift near the horizon took too long (this froze the page)');
    }
  }
});

test('tides: Schwarzschild and Reissner–Nordström closed forms', () => {
  for (const r of [0.3, 2, 10]) {
    const s = K.tides(hole(0), r, 1.1);
    close(s.stretch, 2 / r ** 3, 1e-12, 'Schwarzschild stretch');
    close(s.squeeze, 1 / r ** 3, 1e-12, 'Schwarzschild squeeze');
    const q = K.tides(hole(0, 0.6), r, 1.1);
    close(q.stretch, 2 / r ** 3 - (3 * 0.36) / r ** 4, 1e-12, 'RN stretch');
    close(q.squeeze, 1 / r ** 3 - 0.36 / r ** 4, 1e-12, 'RN squeeze');
  }
  // on the axis of a spinning hole far away it tends to Schwarzschild
  close(K.tides(hole(0.9), 200, 0).stretch, 2 / 200 ** 3, 1e-3, 'Kerr far');
});
