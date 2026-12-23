// Tests for the maths core (core/*.ts, built to src/core/*.js).
// Three-way verification: automatic differentiation (the workbench) vs SymPy symbolic
// derivatives evaluated to 30 digits (test/fixtures/sympy-values.json, from
// tools/gen_sympy.py) vs finite differences; the contracted Bianchi identity for every
// preset; and the closed forms from the literature for every catalogue metric.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import * as C from '../src/core/index.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sympy = JSON.parse(readFileSync(join(root, 'test', 'fixtures', 'sympy-values.json'), 'utf8'));
const presetsJson = JSON.parse(readFileSync(join(root, 'tools', 'presets.json'), 'utf8'));

const rel = (a, b, floor = 0) => Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b), floor, 1e-300);
const setup = (id, over = {}) => {
  const p = C.presetById(id);
  const v = { ...C.defaults(p), ...over };
  const m = C.compileMetric(p.spec(v));
  const L = p.lambdaParam ? v[p.lambdaParam] : 0;
  return { p, v, m, L };
};
const run = (id, rel0, over = {}, opts = {}) => {
  const { p, v, m, L } = setup(id, over);
  const x = C.toGeometricPoint(p, v, rel0 ?? p.probe(v));
  const r = C.analyse(m, x, v, L, opts.observer ?? p.observer, opts);
  return { p, v, m, x, r, ctx: { p: v, x, curv: r.curv, Tf: r.Tf, Ricf: r.Ricf, analysis: r.analysis, noise: r.noise } };
};

// ---------- jets ----------

test('jets: exact first, second and third derivatives', () => {
  const n = 2;
  const x = C.Jet.variable(n, 3, 0, 0.7);
  const y = C.Jet.variable(n, 3, 1, -0.3);
  // f = sin(x) e^(x y) / (1 + y^2)
  const f = C.div(C.mul(C.sin(x), C.exp(C.mul(x, y))), C.add(1, C.mul(y, y)));
  const X = 0.7;
  const Y = -0.3;
  const F = (a, b) => (Math.sin(a) * Math.exp(a * b)) / (1 + b * b);
  assert.ok(rel(f.value, F(X, Y)) < 1e-15);
  // analytic ∂x f = (cos x + y sin x) e^{xy}/(1+y²)
  assert.ok(rel(f.d(0).value, ((Math.cos(X) + Y * Math.sin(X)) * Math.exp(X * Y)) / (1 + Y * Y)) < 1e-14);
  // ∂x∂x f = ((−sin x + 2y cos x + y² sin x) e^{xy})/(1+y²)
  assert.ok(rel(f.d2(0, 0), ((-Math.sin(X) + 2 * Y * Math.cos(X) + Y * Y * Math.sin(X)) * Math.exp(X * Y)) / (1 + Y * Y)) < 1e-13);
  // mixed second and a third derivative against high-order finite differences
  const h = 1e-3;
  const fd2 = (F(X + h, Y + h) - F(X + h, Y - h) - F(X - h, Y + h) + F(X - h, Y - h)) / (4 * h * h);
  assert.ok(rel(f.d2(0, 1), fd2) < 1e-5);
  const fxxx = (F(X + 2 * h, Y) - 2 * F(X + h, Y) + 2 * F(X - h, Y) - F(X - 2 * h, Y)) / (2 * h ** 3);
  assert.ok(rel(f.d(0).d(0).d(0).value, fxxx) < 1e-5);
});

test('jets: integer powers are exact at zero, fractional powers and inverse trig', () => {
  const x = C.Jet.variable(1, 2, 0, 0);
  const sq = C.pow(x, 2);
  assert.equal(sq.value, 0);
  assert.equal(sq.d2(0, 0), 2);
  const z = C.Jet.variable(1, 3, 0, 0.4);
  for (const [f, d1] of [
    [C.sqrt, 0.5 / Math.sqrt(0.4)],
    [C.atan, 1 / 1.16],
    [C.asin, 1 / Math.sqrt(0.84)],
    [C.acos, -1 / Math.sqrt(0.84)],
    [C.tanh, 1 - Math.tanh(0.4) ** 2],
    [C.log, 2.5],
  ])
    assert.ok(rel(f(z).d(0).value, d1) < 1e-14, f.name);
});

// ---------- parser ----------

test('parser: precedence, implicit multiplication, unicode', () => {
  const ev = (s, env = {}) => C.compile(C.parse(s), new Set(Object.keys(env)))(env);
  assert.equal(ev('2+3*4^2'), 50);
  assert.equal(ev('-2^2'), -4);
  assert.equal(ev('2^-1'), 0.5);
  assert.equal(ev('2^3^2'), 512);
  assert.equal(ev('2M', { M: 3 }), 6);
  assert.equal(ev('2(1+M)', { M: 3 }), 8);
  assert.equal(ev('r² − 1', { r: 3 }), 8);
  assert.ok(Math.abs(ev('sin(θ)^2 + cos(θ)²', { θ: 0.3 }) - 1) < 1e-15);
  assert.equal(ev('2 · π', {}), 2 * Math.PI);
  assert.equal(ev('ln(1)'), 0);
});

test('parser: rejects anything outside the whitelist (no eval)', () => {
  const bad = ['constructor', 'alert(1)', 'x;y', 'globalThis.process', '__proto__', 'r[0]', '"a"', 'sin x', 'exp(1, 2)', '(1+2', '1+', 'import("fs")', 'eval(1)'];
  for (const s of bad)
    assert.throws(() => C.compile(C.parse(s), new Set(['x', 'y', 'r'])), (e) => e instanceof C.ParseError, s);
  assert.throws(() => C.parse('1+'.repeat(3000)), C.ParseError);
  assert.throws(() => C.parse('('.repeat(500) + '1' + ')'.repeat(500)), C.ParseError);
});

test('parser: prints SymPy and LaTeX', () => {
  assert.equal(C.toSympy(C.parse('-(1-2M/r)')), '-(1 - 2*M/r)');
  assert.equal(C.toSympy(C.parse('r^2 sin(θ)^2')), 'r**2*sin(theta)**2');
  assert.equal(C.toSympy(C.parse('a-(b-c)')), 'a - (b - c)');
  assert.equal(C.toSympy(C.parse('a/(b*c)')), 'a/(b*c)');
  assert.equal(C.toSympy(C.parse('0.5 x')), "Rational('0.5')*x");
  assert.equal(C.toLatex(C.parse('r^2 sin(θ)^2')), 'r^{2}\\,\\sin\\left(\\theta\\right)^{2}');
  assert.equal(C.asciiName('Q'), 'Q_');
  assert.equal(C.asciiName('Σ'), 'Sigma');
});

// ---------- metric input ----------

test('metric: ds² line gives the same metric as the matrix (Kerr)', () => {
  const { m: kerr, v } = setup('kerr');
  const lineEl = C.compileMetric({
    coords: ['t', 'r', 'θ', 'φ'],
    params: ['M', 'chi'],
    defs: [['a', 'chi*M'], ['Σ', 'r^2 + a^2 cos(θ)^2'], ['Δ', 'r^2 - 2M r + a^2']],
    ds2: 'ds^2 = -(1 - 2M r/Σ) dt^2 - 4 M a r sin(θ)^2/Σ dt dφ + Σ/Δ dr^2 + Σ dθ^2 + (r^2 + a^2 + 2M a^2 r sin(θ)^2/Σ) sin(θ)^2 dφ^2',
  });
  const x = [0, 5000, 1.0, 0.2];
  const A = C.curvature(kerr, x, v);
  const B = C.curvature(lineEl, x, v);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) assert.ok(Math.abs(A.g[i][j] - B.g[i][j]) <= 1e-12 * Math.sqrt(Math.abs(A.g[i][i] * A.g[j][j])), `g ${i}${j}`);
  assert.ok(rel(A.Kretschmann, B.Kretschmann) < 1e-12);
});

test('metric: signature, invertibility and symmetry checks', () => {
  const minus = C.compileMetric({ coords: ['t', 'x', 'y', 'z'], params: [], g: { '0,0': '1', '1,1': '-1', '2,2': '-1', '3,3': '-1' }, signature: 'mostly-minus' });
  assert.ok(C.checkMetricAt(minus.values([0, 1, 2, 3], {})).ok, 'mostly-minus is normalised');
  const wrong = C.compileMetric({ coords: ['t', 'x', 'y', 'z'], params: [], g: { '0,0': '1', '1,1': '-1', '2,2': '-1', '3,3': '-1' } });
  assert.match(C.checkMetricAt(wrong.values([0, 1, 2, 3], {})).errors[0], /mostly minus/);
  const riem = C.compileMetric({ coords: ['t', 'x', 'y', 'z'], params: [], g: { '0,0': '1', '1,1': '1', '2,2': '1', '3,3': '1' } });
  assert.match(C.checkMetricAt(riem.values([0, 1, 2, 3], {})).errors[0], /0 negative|Lorentzian/);
  const { m, v } = setup('schwarzschild');
  assert.throws(() => C.curvature(m, [0, 2 * v.M, 1, 0], v), /infinite|not invertible/);
  const asym = C.compileMetric({ coords: ['t', 'x', 'y', 'z'], params: [], g: { '0,0': '-1', '0,1': 'x', '1,0': '2*x', '1,1': '1', '2,2': '1', '3,3': '1' } });
  assert.throws(() => asym.values([0, 0.3, 0, 0], {}), /not symmetric/);
  assert.throws(() => C.compileMetric({ coords: ['t', 'r', 'θ', 'φ'], params: [], g: { '0,0': '-(1-2*M/r)' } }), /unknown name 'M'/);
  assert.throws(() => C.compileMetric({ coords: ['t', 'r', 'θ', 'φ'], params: [], ds2: '-dt^2 + dr^3' }).values([0, 2, 1, 0], {}), /quadratic/);
});

// ---------- three-way verification ----------

for (const pj of presetsJson) {
  test(`three-way: ${pj.id} — AD vs SymPy (30 digits) vs finite differences`, () => {
    const p = C.presetById(pj.id);
    const v = C.defaults(p);
    const m = C.compileMetric(p.spec(v));
    const ref = sympy[pj.id];
    assert.ok(ref && ref.length === pj.points.length, 'fixtures are current (python tools/gen_sympy.py --values-only)');
    ref.forEach((S) => {
      const x = S.x;
      const L = p.lambdaParam ? v[p.lambdaParam] : 0;
      const r = C.analyse(m, x, v, L, p.observer);
      const ad = r.curv;
      // rounding floor: curvature is a difference of terms of size ~Γ²; 1e-9 of those (noise is 1e-12 of them)
      const floor = r.noise * 1e3;
      const n = ad.n;
      const gmax = Math.max(...S.Gamma.flat(2).map(Math.abs));
      for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) for (let c = 0; c < n; c++) assert.ok(Math.abs(ad.Gamma[a][b][c] - S.Gamma[a][b][c]) <= 1e-11 * gmax, `Γ ${a}${b}${c}`);
      // Ricci, Einstein: coordinate components scaled to orthonormal size (÷ √|g_ii g_jj|)
      const sc = (i, j) => Math.sqrt(Math.abs(ad.g[i][i] * ad.g[j][j])) || 1;
      const close = (a, b, i, j) => Math.abs(a - b) / sc(i, j) <= 1e-9 * Math.abs(b) / sc(i, j) + floor;
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) {
          assert.ok(close(ad.Ricci[i][j], S.Ricci[i][j], i, j), `Ricci ${i}${j}: ${ad.Ricci[i][j]} vs ${S.Ricci[i][j]}`);
          assert.ok(close(ad.Einstein[i][j], S.Einstein[i][j], i, j), `G ${i}${j}: ${ad.Einstein[i][j]} vs ${S.Einstein[i][j]}`);
        }
      assert.ok(Math.abs(ad.R - S.R) <= 1e-9 * Math.abs(S.R) + floor, `R ${ad.R} vs ${S.R}`);
      assert.ok(Math.abs(ad.Kretschmann - S.K) <= 1e-9 * Math.abs(S.K) + floor * floor + 2 * floor * Math.sqrt(Math.abs(S.K)), `K ${ad.Kretschmann} vs ${S.K}`);
      // finite differences: a coarse but fully independent derivative
      if (pj.id === 'morris-thorne' && x[1] / v.b0 < 1.01) return; // g_rr varies on 1e-3 b0 here: too sharp for FD steps
      const Ls = p.scale(v);
      const dims = p.coordDims(v);
      const fd = C.curvatureFD(m, x, v, dims.map((d) => (d === 'angle' ? 1e-4 : 1e-4 * Ls)));
      const fdFloor = 1e-5 * Math.max(r.curvScale, r.noise * 1e12);
      assert.ok(Math.abs(fd.Kretschmann - ad.Kretschmann) <= 1e-5 * Math.abs(ad.Kretschmann) + fdFloor * fdFloor + 2 * fdFloor * Math.sqrt(Math.abs(ad.Kretschmann)), `FD K ${fd.Kretschmann} vs ${ad.Kretschmann}`);
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) assert.ok(Math.abs(fd.Einstein[i][j] - ad.Einstein[i][j]) / sc(i, j) <= 1e-5 * Math.abs(ad.Einstein[i][j]) / sc(i, j) + fdFloor, `FD G ${i}${j}: ${fd.Einstein[i][j]} vs ${ad.Einstein[i][j]}`);
    });
  });
}

// ---------- contracted Bianchi identity ----------

for (const p of C.PRESETS) {
  test(`Bianchi: ∇_μ G^μ_ν = 0 for ${p.id}`, () => {
    const { r } = run(p.id, undefined, {}, { bianchi: true });
    const { residual, scale } = r.curv.bianchi;
    // ∇G has units 1/m³ ~ (terms of size Γ³); rounding leaves ~1e-16 of those. Compare the
    // covector in orthonormal size (÷ √|g_νν|), where that floor applies.
    const conn = r.noise * 1e12;
    const floor = 1e-9 * conn ** 1.5;
    residual.forEach((res, b) => {
      const s = Math.sqrt(Math.abs(r.curv.g[b][b])) || 1;
      assert.ok(Math.abs(res) / s <= 1e-9 * scale / s + floor, `component ${b}: ${res} vs scale ${scale}, floor ${floor}`);
    });
  });
}

// ---------- book checks: every table in section 1 ----------

for (const p of C.PRESETS) {
  test(`book checks: ${p.name}`, () => {
    const pts = [p.probe(C.defaults(p)), ...p.samples(C.defaults(p)).slice(0, 4)];
    for (const rel0 of pts) {
      let res;
      try {
        res = run(p.id, rel0);
      } catch {
        continue; // sample inside a horizon etc.
      }
      const { ctx } = res;
      for (const ck of p.checks) {
        const c = C.checkPasses(ck, ctx);
        assert.ok(c.ok, `${ck.label} at ${rel0}: expected ${c.expected}, got ${c.actual}`);
      }
    }
  });
}

test('Schwarzschild: Kretschmann is 48 G²M²/(c⁴ r⁶) in SI', () => {
  const Mkg = 10 * C.M_SUN;
  const M = C.massToLength(Mkg, C.CODATA);
  const { r } = run('schwarzschild', [0, 7, 1, 0], { M });
  const rSI = 7 * M;
  const expected = (48 * C.CODATA.G ** 2 * Mkg ** 2) / (C.CODATA.c ** 4 * rSI ** 6);
  assert.ok(rel(r.curv.Kretschmann, expected) < 1e-12);
});

test('Kerr: Ricci = 0 also inside the ergosphere and off the equator', () => {
  for (const pt of [[0, 1.8, 1.4, 0], [0, 3.5, 0.4, 1], [0, 50, 2.5, 3]]) {
    const { r } = run('kerr', pt, { chi: 0.99 }, { observer: 'eulerian' });
    assert.equal(r.analysis.type, 'vacuum', `at ${pt}`);
  }
});

test('Reissner–Nordström: T is traceless EM stress, ρ = Q²/(8πr⁴), and matches ε₀E²/2 in SI', () => {
  const { r, v, x } = run('reissner-nordstrom');
  assert.equal(C.describe(r, String).kind, 'electromagnetic');
  const Q = v.q * v.M;
  assert.ok(rel(r.analysis.rho, Q * Q / (8 * Math.PI * x[1] ** 4)) < 1e-10);
  // dimensional check: the same energy density from Coulomb's law in SI
  const QC = C.lengthToCharge(Q, C.CODATA);
  const E = QC / (4 * Math.PI * C.EPS0 * x[1] ** 2);
  const uSI = 0.5 * C.EPS0 * E * E;
  assert.ok(rel(C.geometricToEnergyDensity(r.analysis.rho, C.CODATA), uSI) < 1e-9, `${C.geometricToEnergyDensity(r.analysis.rho, C.CODATA)} J/m³ vs ${uSI}`);
  for (const c of r.conditions) assert.equal(c.verdict, 'holds', c.name);
});

test('de Sitter: R_μν = Λ g_μν for every component, R = 4Λ, T = 0 with the same Λ', () => {
  for (const L of [C.LAMBDA_OBSERVED, 1e-10]) {
    const { r } = run('de-sitter', undefined, { Lambda: L });
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) assert.ok(Math.abs(r.curv.Ricci[i][j] - L * r.curv.g[i][j]) <= 1e-10 * L * Math.max(1, Math.abs(r.curv.g[i][j])));
    assert.ok(rel(r.curv.R, 4 * L) < 1e-10);
    assert.equal(r.analysis.type, 'vacuum');
  }
  // with Λ = 0 in the field equations, the same geometry needs vacuum energy p = −ρ < 0? (ρ = Λ/8π > 0)
  const { m, v, p } = setup('de-sitter');
  const x = C.toGeometricPoint(p, v, p.probe(v));
  const r0 = C.analyse(m, x, v, 0, 'static');
  assert.equal(C.describe(r0, String).kind, 'lambda-like');
  assert.ok(rel(r0.analysis.rho, v.Lambda / (8 * Math.PI)) < 1e-10);
});

test('FLRW: both Friedmann equations for open, flat and closed, with Λ', () => {
  for (const k of [-1, 0, 1])
    for (const n of [0.5, 2 / 3, 1.5])
      for (const Lambda of [0, 3e-53]) {
        const { ctx, p } = run('flrw', [0.7, 0.05, 1.1, 0.3], { k, n, Lambda, R0: 2e26 });
        for (const ck of p.checks) {
          const c = C.checkPasses(ck, ctx);
          assert.ok(c.ok, `${ck.label} k=${k} n=${n} Λ=${Lambda}: ${c.actual} vs ${c.expected}`);
        }
      }
  const dust = run('flrw', undefined, { n: 2 / 3 });
  assert.equal(C.describe(dust.r, String).kind, 'dust');
  const rad = run('flrw', undefined, { n: 0.5 });
  const pr = rad.r.analysis.pressures.map((q) => q.value);
  assert.ok(pr.every((q) => rel(q, rad.r.analysis.rho / 3) < 1e-9), 'radiation: p = ρ/3');
});

test('ΛCDM: pressure-free dust plus Λ', () => {
  const { r } = run('lcdm');
  assert.equal(C.describe(r, String).kind, 'dust');
  for (const c of r.conditions) assert.equal(c.verdict, 'holds');
});

test('Morris–Thorne: ρ = b′/(8πr²), NEC violated at the throat with ρ + p_r = (b′ − 1)/(8π b₀²)', () => {
  for (const q of [-1, 0, 0.5]) {
    const { r, v, x } = run('morris-thorne', [0, 1.0001, 1.1, 0.3], { q });
    const nec = r.conditions.find((c) => c.name === 'NEC');
    assert.equal(nec.verdict, 'violated', `q=${q}`);
    const bp = q; // b′ at the throat = q
    const expected = (bp - 1) / (8 * Math.PI * v.b0 ** 2);
    assert.ok(rel(r.Tf[0][0] + r.Tf[1][1], expected) < 1e-3, `ρ + p_r = ${r.Tf[0][0] + r.Tf[1][1]} vs ${expected}`); // 1e-4 off the throat
    assert.ok(Math.abs(x[1] / v.b0 - 1.0001) < 1e-12);
  }
});

test('Alcubierre: Eulerian energy density is negative wherever the wall is', () => {
  for (const pt of [[0, 0.3, 0.95, 0], [0, -0.2, 0.7, 0.6], [0, 1.0, 0.1, 0.05], [0.4, 0.5, 0.5, 0.5]]) {
    const { r, ctx, p } = run('alcubierre', pt, { v: 1.5 });
    assert.ok(r.Tf[0][0] < 0, `ρ at ${pt} = ${r.Tf[0][0]}`);
    const ck = p.checks[0];
    assert.ok(rel(ck.actual(ctx), ck.expected(ctx)) < 1e-9);
    assert.equal(r.conditions.find((c) => c.name === 'WEC').verdict, 'violated');
  }
});

test('Tangherlini: D = 4 is Schwarzschild; D = 5, 6, 7 are Ricci-flat', () => {
  const s = run('schwarzschild', [0, 6, 1.1, 0.3]);
  const t = run('tangherlini', [0, 3, 1.1, 0.3], { D: 4, rh: 2 * s.v.M });
  assert.ok(rel(s.r.curv.Kretschmann, t.r.curv.Kretschmann) < 1e-12);
  for (const D of [5, 6, 7]) {
    const { r, p, ctx } = run('tangherlini', undefined, { D });
    assert.equal(r.curv.n, D);
    assert.equal(r.analysis.type, 'vacuum');
    assert.ok(rel(p.checks[1].actual(ctx), p.checks[1].expected(ctx)) < 1e-9);
  }
});

// ---------- matter analysis on hand-made tensors ----------

test('Hawking–Ellis: perfect fluid, boosted fluid, null dust, type IV', () => {
  const eta = [-1, 1, 1, 1];
  const fluid = (rho, p) => [[rho, 0, 0, 0], [0, p, 0, 0], [0, 0, p, 0], [0, 0, 0, p]];
  let a = C.hawkingEllis(fluid(2, 0.5), 1e-12);
  assert.equal(a.type, 'I');
  assert.ok(rel(a.rho, 2) < 1e-12);
  // boost the fluid along x: ρ and p must come out unchanged
  const b = 0.6;
  const g = 1 / Math.sqrt(1 - b * b);
  const L = [[g, g * b, 0, 0], [g * b, g, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
  const T = fluid(2, 0.5);
  const Tb = L.map((_, i) => L.map((_, j) => L.reduce((s, row, k) => s + L[i][k] * row.reduce((ss, x, l) => ss + T[k][l] * L[j][l], 0), 0)));
  a = C.hawkingEllis(Tb, 1e-12);
  assert.equal(a.type, 'I');
  assert.ok(rel(a.rho, 2) < 1e-10, `boosted ρ ${a.rho}`);
  assert.ok(a.pressures.every((p) => rel(p.value, 0.5) < 1e-10));
  // null dust T = k k, k = (1, 1, 0, 0): type II, NEC holds by sampling
  const N = [[1, 1, 0, 0], [1, 1, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
  a = C.hawkingEllis(N, 1e-12);
  assert.equal(a.type, 'II');
  assert.equal(C.energyConditions(N, a).find((c) => c.name === 'NEC').verdict, 'holds');
  // type IV: T_01 larger than (ρ + p)/2
  const IV = [[1, 2, 0, 0], [2, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
  assert.equal(C.hawkingEllis(IV, 1e-12).type, 'IV');
  void eta;
});

test('energy conditions: margins and verdicts for type I', () => {
  const cond = (rho, ps) => {
    const T = [[rho, 0, 0, 0], ...ps.map((p, i) => [0, ...ps.map((_, j) => (i === j ? p : 0))])];
    return Object.fromEntries(C.energyConditions(T, C.hawkingEllis(T, 1e-12)).map((c) => [c.name, c]));
  };
  let c = cond(1, [1 / 3, 1 / 3, 1 / 3]); // radiation: all hold
  assert.deepEqual(Object.values(c).map((x) => x.verdict), ['holds', 'holds', 'holds', 'holds']);
  c = cond(1, [-1, -1, -1]); // vacuum energy: SEC fails (accelerates), others hold
  assert.equal(c.SEC.verdict, 'violated');
  assert.ok(rel(c.SEC.margin, -1) < 1e-12, 'SEC margin is (T − ½T g)(u,u) = (ρ + Σp)/2');
  assert.equal(c.NEC.verdict, 'holds');
  c = cond(1, [2, 0, 0]); // stiff beyond light: DEC fails
  assert.equal(c.DEC.verdict, 'violated');
  assert.ok(rel(c.DEC.margin, -1) < 1e-12);
  c = cond(-1, [0.5, 0.5, 0.5]); // negative energy: WEC fails, NEC holds (ρ + p < 0? −0.5 → fails too)
  assert.equal(c.WEC.verdict, 'violated');
  assert.equal(c.NEC.verdict, 'violated');
});

test('observer frame is orthonormal (static and Eulerian, Kerr)', () => {
  const { r } = run('kerr');
  for (const kind of ['static', 'eulerian']) {
    const f = C.observerFrame(r.curv.g, r.curv.gInv, kind);
    for (let a = 0; a < 4; a++)
      for (let b = 0; b < 4; b++) {
        const dot = f.e[a].reduce((s, x, i) => s + x * f.e[b].reduce((ss, y, j) => ss + r.curv.g[i][j] * y, 0), 0);
        assert.ok(Math.abs(dot - (a === b ? (a === 0 ? -1 : 1) : 0)) < 1e-12, `${kind} ${a}${b}`);
      }
  }
  // inside the ergosphere there is no static observer: falls back to Eulerian
  const inErgo = run('kerr', [0, 1.8, Math.PI / 2, 0], { chi: 0.99 });
  assert.equal(inErgo.r.frame.kind, 'eulerian');
});

// ---------- Real vs What-if ----------

test('validity: Real is a checked property', () => {
  const V = (id, over = {}, constants = C.CODATA) => {
    const { p, v, m, L } = setup(id, over);
    const pts = p.samples(v).map((s) => C.toGeometricPoint(p, v, s));
    return C.validity(m, pts, v, constants, L, p.observer, p.whatIf(v));
  };
  assert.equal(V('schwarzschild').mode, 'real');
  assert.equal(V('kerr').mode, 'real');
  assert.equal(V('reissner-nordstrom').mode, 'real');
  assert.equal(V('lcdm').mode, 'real');
  assert.equal(V('flrw').mode, 'real');
  const neg = V('negative-mass');
  assert.equal(neg.mode, 'whatif');
  assert.ok(neg.reasons.includes('negative mass'));
  const mt = V('morris-thorne');
  assert.equal(mt.mode, 'whatif');
  assert.ok(mt.reasons.some((s) => s.startsWith('NEC violated')), mt.reasons.join('; '));
  assert.ok(V('alcubierre').reasons.some((s) => /WEC|NEC|type/.test(s)));
  assert.equal(V('schwarzschild', {}, { ...C.CODATA, c: 1e5 }).mode, 'whatif');
  assert.ok(V('kerr', { chi: 1.1 }).reasons[0].includes('naked'));
  assert.ok(V('tangherlini').reasons[0].includes('extra dimensions'));
  assert.equal(V('tangherlini', { D: 4 }).mode, 'real');
  // a typed metric that is exotic is caught by the energy conditions, not by a list
  const typed = C.compileMetric({ coords: ['t', 'r', 'θ', 'φ'], params: ['b0'], ds2: '-dt^2 + dr^2/(1 - b0^2/r^2) + r^2 dθ^2 + r^2 sin(θ)^2 dφ^2' });
  const vt = C.validity(typed, [[0, 1500, 1, 0], [0, 3000, 1, 0]], { b0: 1000 }, C.CODATA, 0, 'static', []);
  assert.equal(vt.mode, 'whatif');
});

// ---------- units ----------

test('units: conversions and round trips', () => {
  const k = C.CODATA;
  assert.ok(rel(C.massToLength(C.M_SUN, k), 1476.625) < 1e-6);
  assert.ok(rel(C.schwarzschildRadius(C.M_SUN, k), 2953.25) < 1e-6);
  assert.ok(rel(C.kappa(k), 2.0766e-43) < 1e-4);
  for (const dim of ['mass', 'time', 'charge', 'velocity', 'energyDensity', 'length'])
    for (const v of [1e-20, 3.7, 1e30]) assert.ok(rel(C.fromSI(C.toSI(v, dim, k), dim, k), v) < 1e-15, dim);
  // energy density: geometric 1/m² × c⁴/G → J/m³; water's rest energy density 1000 kg/m³ × c²
  const water = 1000 * k.c ** 2;
  assert.ok(rel(C.geometricToEnergyDensity(C.energyDensityToGeometric(water, k), k), water) < 1e-15);
  assert.ok(rel(C.energyDensityToGeometric(water, k), (1000 * k.G) / k.c ** 2) < 1e-15);
  // changing c changes the conversions (What-if)
  const slow = { ...k, c: 1000 };
  assert.ok(C.schwarzschildRadius(C.M_EARTH, slow) > C.R_EARTH, 'with c = 1 km/s the Earth is inside its Schwarzschild radius');
  // human units pick sensible units
  assert.deepEqual(C.show(C.massToLength(2 * C.M_SUN, k), 'mass', 'human', k).unit, 'M☉');
  assert.ok(rel(C.show(C.massToLength(2 * C.M_SUN, k), 'mass', 'human', k).value, 2) < 1e-12);
  assert.equal(C.show(1500, 'length', 'human', k).unit, 'km');
  assert.equal(C.show(C.timeToLength(3 * C.YEAR, k), 'time', 'human', k).unit, 'yr');
  assert.ok(rel(C.fromShown(2, 'M☉', 'mass', k), C.massToLength(2 * C.M_SUN, k)) < 1e-15);
  assert.equal(C.fmt(0.00123456), '0.00123');
  assert.equal(C.fmt(0.000123456), '1.23×10⁻⁴');
  assert.equal(C.fmt(-1.5e-52), '−1.50×10⁻⁵²');
  assert.equal(C.fmt(12345), '12300');
});

test('built core matches its TypeScript source', () => {
  execFileSync(process.execPath, [join(root, 'scripts', 'build-core.mjs'), '--check'], { stdio: 'pipe' });
});

test('1PN (EIH): test-particle limit matches the Schwarzschild harmonic-gauge acceleration', () => {
  const b = C.makeBodies(2);
  const G = 1, c = 1, M = 1, r = 50;
  b.m[0] = M;
  b.m[1] = 1e-12;
  b.x.set([0, 0, 0, r, 0, 0]);
  b.v.set([0, 0, 0, 0.03, 0.12, 0]);
  const out = new Float64Array(6);
  C.eihAccelerations(b, G, c, out);
  // a = −(GM/r²) n̂ [1 − 4GM/(rc²) + v²/c²] + 4GM/(r²c²)(n̂·v) v
  const v2 = 0.03 ** 2 + 0.12 ** 2;
  const ax = -(G * M / r ** 2) * (1 - 4 * G * M / (r * c * c) + v2 / (c * c)) + (4 * G * M / (r * r * c * c)) * 0.03 * 0.03;
  const ay = (4 * G * M / (r * r * c * c)) * 0.03 * 0.12;
  assert.ok(rel(out[3], ax) < 1e-9, `${out[3]} vs ${ax}`);
  assert.ok(rel(out[4], ay) < 1e-9, `${out[4]} vs ${ay}`);
  // momentum balance of the Newtonian part for an equal-mass pair
  const n = C.makeBodies(2);
  n.m.set([1, 1]);
  n.x.set([-1, 0, 0, 1, 0, 0]);
  C.eihAccelerations(n, 1, 1e9, out, true);
  assert.ok(Math.abs(out[0] + out[3]) < 1e-15);
});
