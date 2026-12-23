// The exact Kerr–Newman–de Sitter tracer (core/kerr.ts, the Play view's JS twin) against closed forms.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as K from '../src/core/kerr.js';
import { compileMetric, presetById, defaults } from '../src/core/index.js';

const close = (a, b, rel, msg) => assert.ok(Math.abs(a - b) <= rel * Math.max(1, Math.abs(b)), `${msg}: ${a} vs ${b}`);
const kerr = (a, Q = 0, Lambda = 0) => ({ M: 1, a, Q, Lambda });

test('kerr: inverse metric is the inverse, and matches the catalogue preset', () => {
  const pre = presetById('kerr-newman-de-sitter');
  const cm = compileMetric(pre.spec(defaults(pre)));
  for (const [a, Q, L] of [[0.7, 0.4, 1e-3], [-0.9, 0, 0], [0.3, 0.9, 0.02]]) {
    const h = kerr(a, Q, L);
    for (const [r, th] of [[3, 1.1], [7.5, 0.3], [2.2, Math.PI / 2]]) {
      const g = K.metric(h, r, th), gi = K.inverseMetric(h, r, th);
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
        const s = [0, 1, 2, 3].reduce((acc, k) => acc + g[i][k] * gi[k][j], 0);
        close(s, i === j ? 1 : 0, 1e-12, `g g⁻¹ [${i}${j}]`);
      }
      const v = cm.values([0, r, th, 0.3], { M: 1, chi: a, q: Q, Lambda: L });
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) close(v[i][j], g[i][j], 1e-12, `preset g[${i}${j}]`);
    }
  }
});

test('kerr: horizons (Kerr–Newman closed form, Kottler cosmological horizon, naked)', () => {
  for (const [a, Q] of [[0, 0], [0.6, 0], [0.5, 0.5], [0.99, 0.1]]) {
    const H = K.horizons(kerr(a, Q));
    const d = Math.sqrt(1 - a * a - Q * Q);
    close(H.outer, 1 + d, 1e-12, 'r+');
    if (d > 0) close(H.inner, 1 - d, 1e-10, 'r−');
  }
  // Schwarzschild–de Sitter with 9ΛM² = 1/2: roots of r − 2M − Λr³/3
  const L = 1 / 18;
  const H = K.horizons(kerr(0, 0, L));
  for (const r of [H.outer, H.cosmo]) close(r - 2 - (L * r ** 3) / 3, 0, 1e-12, 'SdS root');
  assert.ok(H.outer < H.cosmo);
  assert.equal(K.horizons(kerr(1.1)).outer, null, 'a > M is naked');
  assert.equal(K.horizons(kerr(0, 0, 0.2)).outer, null, '9ΛM² > 1 has no black hole');
});

test('kerr: photon orbits and ISCO agree with the closed forms', () => {
  for (const a of [0, 0.3, 0.7, 0.9, 0.998, -0.5, -0.99]) {
    close(K.photonOrbit(kerr(a)), K.kerrClosed.photonOrbit(1, a), 1e-10, `photon orbit a=${a}`);
    close(K.isco(kerr(a)), K.kerrClosed.isco(1, a), 1e-6, `ISCO a=${a}`);
  }
  // Reissner–Nordström photon sphere: r = (3M + √(9M² − 8Q²))/2
  close(K.photonOrbit(kerr(0, 0.8)), (3 + Math.sqrt(9 - 8 * 0.64)) / 2, 1e-10, 'RN photon sphere');
  // Λ does not move the Schwarzschild photon sphere
  close(K.photonOrbit(kerr(0, 0, 0.01)), 3, 1e-10, 'SdS photon sphere');
});

test('kerr: Schwarzschild–de Sitter orbits: Ω² = M/r³ − Λ/3, and no stable orbit once ΛM² > 36/15⁴', () => {
  for (const L of [1e-5, 1e-4]) {
    for (const r of [6, 10, 20]) close(K.circular(kerr(0, 0, L), r).Omega, Math.sqrt(1 / r ** 3 - L / 3), 1e-12, `Ω Λ=${L} r=${r}`);
  }
  // marginal stability (Stuchlík & Hledík 1999, y = ΛM²/3 < 12/15⁴): the ISCO and the outermost
  // stable orbit merge at r = 7.5 M
  const Lc = 36 / 15 ** 4;
  const r = K.isco(kerr(0, 0, 0.999 * Lc));
  assert.ok(r > 7.3 && r < 7.5, `ISCO ${r}`);
  assert.equal(K.isco(kerr(0, 0, 1.001 * Lc)), null);
  assert.equal(K.isco(kerr(0.5, 0, 0.03)), null);
});

test('kerr: circular orbits carry the Bardeen–Press–Teukolsky energy and angular momentum', () => {
  for (const a of [0, 0.5, 0.9, -0.7]) {
    for (const r of [6, 9, 20]) {
      const c = K.circular(kerr(a), r);
      const sr = Math.sqrt(r);
      const den = r ** 0.75 * Math.sqrt(r ** 1.5 - 3 * sr + 2 * a);
      close(c.E, (r ** 1.5 - 2 * sr + a) / den, 1e-12, `E a=${a} r=${r}`);
      close(c.L, (r * r - 2 * a * sr + a * a) / den, 1e-12, `L a=${a} r=${r}`);
      close(c.Omega, 1 / (r ** 1.5 + a), 1e-12, `Ω a=${a} r=${r}`);
    }
  }
});

test('kerr: the Hamiltonian stays null along a ray that whirls near the photon orbit', () => {
  const h = kerr(0.9, 0.2, 1e-4);
  const L = K.launch(h, 30, 1.2, 0, [-0.985, 0.05, Math.sqrt(1 - 0.985 ** 2 - 0.05 ** 2)]);
  assert.ok(Math.abs(K.hamiltonian(h, L.pt, L.pp, L.y)) < 1e-14, 'starts null');
  const res = K.traceRay(h, L.pt, L.pp, L.y, { eta: 0.02, path: true });
  assert.ok(res.steps > 50, `traced ${res.steps} steps`);
  // relative to the size of its terms (p_r diverges at the horizon, so H is judged against Δr p_r²/Σ)
  let worst = 0;
  for (const y of res.path) {
    const f = K.funcs(h, y[1], y[2]);
    const size = (Math.abs(f.Dr) * y[4] ** 2 + f.Dth * y[5] ** 2) / f.Sigma + 1e-300;
    worst = Math.max(worst, Math.abs(K.hamiltonian(h, res.pt, res.pp, y)) / size);
  }
  assert.ok(worst < 1e-6, `relative H drift ${worst}`);
});

test('kerr: camera launch equals lowering k = −u + n, and meridian rays cross the pole cleanly', () => {
  const h = kerr(0.9, 0.3, 1e-3);
  const n = [-0.8, 0.36, 0.48];
  const L = K.launch(h, 7, 1.0, 0.2, n);
  const z = L.zamo;
  const k = [0, 1, 2, 3].map((i) => -z.u[i] + n[0] * z.er[i] + n[1] * z.eth[i] + n[2] * z.eph[i]);
  const low = [0, 1, 2, 3].map((i) => z.g[i].reduce((s, gij, j) => s + gij * k[j], 0));
  close(L.pt, low[0], 1e-13, 'p_t');
  close(L.pp, low[3], 1e-13, 'p_φ');
  close(L.y[4], low[1], 1e-13, 'p_r');
  close(L.y[5], low[2], 1e-13, 'p_θ');
  // a ray aimed past the hole in the meridian (p_φ = 0) goes over the north pole and escapes
  const M = K.launch(h, 30, 1.2, 0, [-0.95, -Math.sqrt(1 - 0.95 ** 2), 0]);
  assert.equal(M.pp, 0);
  const res = K.traceRay(h, M.pt, M.pp, M.y, { path: true });
  assert.equal(res.end, 'sky');
  assert.ok(Math.min(...res.path.map((y) => y[2])) < 0, 'θ ran past the pole');
  for (const y of res.path) {
    const f = K.funcs(h, y[1], y[2]);
    const size = (Math.abs(f.Dr) * y[4] ** 2 + f.Dth * y[5] ** 2) / f.Sigma;
    assert.ok(Math.abs(K.hamiltonian(h, res.pt, res.pp, y)) < 1e-6 * size, `still null at r=${y[1]}`);
  }
});

test('kerr: rays just off the meridian leave in nearly the same direction (no seam over the pole)', () => {
  const h = kerr(0.9);
  const dir = (nz) => {
    const f = [-1, -0.3, nz];
    const l = Math.hypot(...f);
    const L = K.launch(h, 28, 1.45, 0, f.map((v) => v / l));
    return K.traceRay(h, L.pt, L.pp, L.y, { eta: 0.03, rEscape: 60 }).dir;
  };
  const d0 = dir(0);
  for (const nz of [1e-4, -1e-4, 6e-4, -6e-4, 2e-3, -2e-3, 5e-3]) {
    const d = dir(nz);
    const ang = Math.acos(Math.min(1, d[0] * d0[0] + d[1] * d0[1] + d[2] * d0[2]));
    assert.ok(ang < 0.03, `n_φ = ${nz}: ${ang} rad off`);
  }
});

// angle from the inward radial direction where rays switch from captured to escaping
function criticalAngle(h, r, side, opts = {}) {
  let lo = 0, hi = Math.PI / 2, pt = 0, pp = 0;
  for (let i = 0; i < 45; i++) {
    const al = (lo + hi) / 2;
    const L = K.launch(h, r, Math.PI / 2, 0, [-Math.cos(al), 0, side * Math.sin(al)]);
    const res = K.traceRay(h, L.pt, L.pp, L.y, opts);
    if (res.end === 'horizon') lo = al; else hi = al;
    pt = L.pt;
    pp = L.pp;
  }
  return { angle: lo, b: Math.abs(pp / pt) };
}

test('kerr: Schwarzschild shadow seen by a hovering camera (sin α = 3√3 M √(1 − 2M/r) / r)', () => {
  for (const r of [6, 20, 100]) {
    const { angle } = criticalAngle(kerr(0), r, 1);
    close(angle, Math.asin(((3 * Math.sqrt(3)) / r) * Math.sqrt(1 - 2 / r)), 1e-7, `shadow at r=${r}`);
  }
});

test('kerr: critical equatorial impact parameters (prograde and retrograde) match the closed form', () => {
  for (const a of [0.5, 0.9, 0.99]) {
    // n_φ > 0 traces back towards +φ, so the light itself travels in −φ: retrograde for a > 0
    const retro = criticalAngle(kerr(a), 3000, 1, { rEscape: 4000 }).b;
    const pro = criticalAngle(kerr(a), 3000, -1, { rEscape: 4000 }).b;
    close(retro, K.kerrClosed.criticalB(1, -a), 1e-6, `retrograde b a=${a}`);
    close(pro, K.kerrClosed.criticalB(1, a), 1e-6, `prograde b a=${a}`);
  }
});

test('kerr: disk redshift agrees with the Schwarzschild model (Cunningham) and Kerr gas shows a blue side', async () => {
  const { diskRedshift } = await import('../src/physics.js');
  const h = kerr(0);
  const R = 40;
  let hits = 0;
  for (const [nth, nph] of [[0.3, 0.2], [0.25, -0.2], [0.1, 0.05], [0.35, -0.02]]) {
    const n = [-Math.sqrt(1 - nth * nth - nph * nph), nth, nph];
    const L = K.launch(h, R, 1.2, 0, n);
    const res = K.traceRay(h, L.pt, L.pp, L.y, { disk: { rIn: 6, rOut: 30 } });
    if (res.end !== 'disk') continue;
    const lz = -L.pp / L.pt; // the light's own L_z/E (it travels along −k)
    close(K.diskRedshift(h, res), diskRedshift(res.y[1] / 2, lz / 2, R / 2), 1e-10, 'g vs physics.js');
    hits++;
  }
  assert.ok(hits >= 2, `${hits} rays hit the disk`);
  // fast Kerr gas, seen nearly edge-on: the approaching side is blueshifted (g > 1)
  const hk = kerr(0.9);
  const rIn = K.isco(hk);
  let gmax = 0;
  for (let nph = -0.5; nph <= 0.5; nph += 0.05) {
    const L = K.launch(hk, 60, Math.PI / 2 - 0.05, 0, [-Math.sqrt(1 - nph * nph - 0.0004), 0.02, nph]);
    const res = K.traceRay(hk, L.pt, L.pp, L.y, { disk: { rIn, rOut: 30 } });
    if (res.end === 'disk') gmax = Math.max(gmax, K.diskRedshift(hk, res));
  }
  assert.ok(gmax > 1.1, `max g = ${gmax}`);
});

test('kerr: the falling ("raindrop") camera is a unit timelike geodesic velocity, γ = 1/α relative to the ZAMO', () => {
  for (const [a, Q, r, th] of [[0, 0, 10, 1.2], [0.9, 0, 3, 1.5], [0.5, 0.6, 4, 0.7], [0.99, 0.1, 2.5, 1.0]]) {
    const h = kerr(a, Q);
    const d = K.rainDrop(h, r, th);
    const g = K.metric(h, r, th);
    let n = 0, dot = 0;
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { n += g[i][j] * d.u[i] * d.u[j]; dot += g[i][j] * d.u[i] * d.zamo.u[j]; }
    close(n, -1, 1e-12, `u·u (a=${a}, Q=${Q})`);
    close(-dot, d.gamma, 1e-12, 'γ = −u·u_ZAMO');
    // the ZAMO-frame velocity is purely radial: no θ, and u_φ = 0 (zero angular momentum)
    const uphiLow = g[3][0] * d.u[0] + g[3][3] * d.u[3];
    close(uphiLow, 0, 1e-12, 'u_φ = 0');
    close(d.oneMinusV, 1 - d.v, 1e-12, '1 − v');
  }
  // Schwarzschild: dr/dτ = −√(2M/r), dt/dτ = 1/(1 − 2M/r)
  const d = K.rainDrop(kerr(0), 8, 1);
  close(d.u[1], -Math.sqrt(2 / 8), 1e-14, 'dr/dτ');
  close(d.u[0], 1 / (1 - 2 / 8), 1e-14, 'dt/dτ');
  assert.equal(K.rainDrop(kerr(0, 0, 1e-4), 8, 1), null, 'no raindrop with Λ');
  assert.equal(K.rainDrop(kerr(0), 1.9, 1), null, 'none inside the horizon');
});

test('kerr: aberration for the falling camera equals building k from its boosted frame', () => {
  for (const [a, Q, r, th] of [[0, 0, 2.05, 1.3], [0.8, 0.2, 3.5, 0.9]]) {
    const h = kerr(a, Q);
    const d = K.rainDrop(h, r, th);
    const z = d.zamo, v = d.v, G = d.gamma;
    // the camera's frame: u_c = γ(u − v e_r), e_r' = γ(e_r − v u) (it moves inward)
    const uc = z.u.map((x, i) => G * (x - v * z.er[i]));
    const erc = z.er.map((x, i) => G * (x - v * z.u[i]));
    for (const nCam of [[-1, 0, 0], [0.3, -0.5, 0.81], [0.9, 0.1, -0.2], [-0.999, 0.02, 0.03]]) {
      const len = Math.hypot(...nCam);
      const nc = nCam.map((x) => x / len);
      const kc = uc.map((x, i) => -x + nc[0] * erc[i] + nc[1] * z.eth[i] + nc[2] * z.eph[i]);
      const { n, E } = K.aberrateInward(nc, v, G, d.oneMinusV);
      const kz = z.u.map((x, i) => E * (-x + n[0] * z.er[i] + n[1] * z.eth[i] + n[2] * z.eph[i]));
      for (let i = 0; i < 4; i++) close(kz[i], kc[i], 1e-9, `k[${i}] for n = ${nc.map((x) => x.toFixed(2))}`);
    }
  }
  // looking straight ahead (inward) the light is blueshifted by 1/(γ(1 − v)) = √((1 + v)/(1 − v))
  const { E } = K.aberrateInward([-1, 0, 0], 0.6, 1.25, 0.4);
  close(1 / E, 2, 1e-14, 'Doppler factor');
});

test('scene geodesics: orbiter speed, circular orbits stay circular, H normalisation, light', () => {
  const sch = { M: 1, a: 0, Q: 0, Lambda: 0 };
  // a circular orbit's speed measured by a static observer: v = √(M/(r − 2M))
  for (const r of [6, 10, 40]) assert.ok(Math.abs(K.orbiter(sch, r).v - Math.sqrt(1 / (r - 2))) < 1e-12);
  // launched at the orbiter's speed along +φ, it stays on the circle for three orbits
  for (const h of [sch, { M: 1, a: 0.6, Q: 0, Lambda: 0 }, { M: 1, a: 0.5, Q: 0.4, Lambda: 0 }]) {
    const r = 9, o = K.orbiter(h, r);
    const gd = K.launchGeodesic(h, r, Math.PI / 2, 0, [0, 0, 1], o.v);
    assert.ok(Math.abs(K.hamiltonian(h, gd.pt, gd.pp, gd.y) + 0.5) < 1e-12, 'H = −½ for a particle');
    assert.ok(Math.abs(-gd.pt - o.circ.E) < 1e-10 && Math.abs(gd.pp - o.circ.L) < 1e-10, 'E and L of the circular orbit');
    const T = (2 * Math.PI) / o.circ.Omega;
    for (let i = 0; i < 30; i++) K.advanceGeodesic(h, gd, T / 10);
    assert.equal(gd.end, 'free');
    assert.ok(Math.abs(gd.y[1] - r) < 1e-5 * r, `r stays ${r}: ${gd.y[1]}`);
    assert.ok(Math.abs(gd.y[0] - 3 * T) < 1e-6 * T);
    assert.ok(Math.abs(((gd.y[3] % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) - 0) < 1e-4 || Math.abs(((gd.y[3] % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) - 2 * Math.PI) < 1e-4, 'back where it started after 3 orbits');
    assert.ok(Math.abs(gd.tau - (3 * T) / o.circ.ut) < 1e-6 * T, 'proper time = t / u^t');
    assert.ok(Math.abs(K.zamoVelocity(h, gd).v - o.v) < 1e-6);
  }
  // light: H = 0; aimed straight in it reaches the horizon, aimed out it escapes
  const inward = K.launchGeodesic(sch, 10, Math.PI / 2, 0, [-1, 0, 0], 1);
  assert.ok(Math.abs(K.hamiltonian(sch, inward.pt, inward.pp, inward.y)) < 1e-12);
  K.advanceGeodesic(sch, inward, 100);
  assert.equal(inward.end, 'horizon');
  const out = K.launchGeodesic(sch, 10, Math.PI / 2, 0, [1, 0, 0], 1);
  K.advanceGeodesic(sch, out, 2e4, { rEscape: 200, maxSteps: 1e5 });
  assert.equal(out.end, 'escaped');
  // a particle dropped from rest at r = 10 (Schwarzschild) reaches the horizon after τ = π(r0/2)^{3/2}·… check against the cycloid
  const drop = K.launchGeodesic(sch, 10, Math.PI / 2, 0, [-1, 0, 0], 0);
  K.advanceGeodesic(sch, drop, 1e4, { maxSteps: 1e6, eta: 0.002 });
  assert.equal(drop.end, 'horizon');
  const r0 = 10, rEnd = drop.y[1];
  const eta = Math.acos(2 * rEnd / r0 - 1); // r = (r0/2)(1 + cos η), τ = √(r0³/8M)(η + sin η)
  const tauExact = Math.sqrt(r0 ** 3 / 8) * (eta + Math.sin(eta));
  assert.ok(Math.abs(drop.tau - tauExact) < 1e-4 * tauExact, `${drop.tau} vs ${tauExact}`);
});

test('aberration in any direction agrees with the inward formula', () => {
  for (const n of [[1, 0, 0], [0.3, -0.4, 0.866], [-0.9, 0.1, 0.42]]) {
    const l = Math.hypot(...n), nc = n.map((x) => x / l);
    const v = 0.7, gamma = 1 / Math.sqrt(1 - v * v);
    const a = K.aberrate(nc, [-v, 0, 0]);
    const b = K.aberrateInward(nc, v, gamma);
    assert.ok(Math.abs(a.E - b.E) < 1e-12);
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(a.n[i] - b.n[i]) < 1e-12);
  }
  // looking along the motion: blueshift factor E = γ(1 − v), the forward view is squeezed
  const f = K.aberrate([0, 0, 1], [0, 0, 0.6]);
  assert.ok(Math.abs(f.E - 1.25 * 0.4) < 1e-12);
});
