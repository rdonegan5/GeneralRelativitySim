// Curvature of a metric at one point, from jets of g (exact derivatives to rounding).
//
//   Γ^a_bc = ½ g^ad (∂_b g_dc + ∂_c g_db − ∂_d g_bc)
//   R^a_bcd = ∂_c Γ^a_db − ∂_d Γ^a_cb + Γ^a_ce Γ^e_db − Γ^a_de Γ^e_cb
//   R_bd = R^a_bad,  R = g^bd R_bd,  G_ab = R_ab − ½ R g_ab,  K = R_abcd R^abcd
//
// The whole pipeline runs in jet arithmetic: g is a jet of order k, Γ comes out of order k−1,
// Riemann of order k−2. With k = 2 every result is a number; with k = 3 the Einstein tensor
// is still a jet of order 1, which gives its exact derivative for the contracted Bianchi
// identity ∇_a G^a_b = 0 (a test of the whole pipeline).

import { Jet, mulAcc, axpy, monomialIndex } from './taylor.ts';
import type { CompiledMetric } from './metric.ts';
import { checkMetricAt } from './metric.ts';
import type { MetricCheck } from './metric.ts';

export interface Curvature {
  n: number;
  x: number[];
  g: number[][];
  gInv: number[][];
  /** ∂_c g_ab as dg[c][a][b] */
  dg: number[][][];
  /** Γ^a_bc as Gamma[a][b][c] */
  Gamma: number[][][];
  /** R^a_bcd */
  Riemann: number[][][][];
  /** R_abcd (all indices down) */
  RiemannDown: number[][][][];
  Ricci: number[][];
  R: number;
  /** G_ab */
  Einstein: number[][];
  Kretschmann: number;
  check: MetricCheck;
  /** present when computed with order 3: ∇_a G^a_b and a scale to compare it with */
  bianchi?: { residual: number[]; scale: number };
}

type JM = Jet[][];

const jzero = (n: number, k: number) => new Jet(n, k);

/** Inverse of a symmetric matrix of jets (Gauss–Jordan in jet arithmetic, pivoting on values). */
export function jetInverse(g: JM): JM {
  const n = g.length;
  const k = g[0][0].k;
  const nv = g[0][0].n;
  const A: JM = g.map((row, i) => [...row.map((e) => new Jet(nv, k, e.c.slice())), ...Array.from({ length: n }, (_, j) => Jet.constant(nv, k, i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c].c[0]) > Math.abs(A[p][c].c[0])) p = r;
    if (A[p][c].c[0] === 0) throw new Error('metric is singular here');
    [A[c], A[p]] = [A[p], A[c]];
    const pivInv = invJet(A[c][c]);
    A[c] = A[c].map((e) => {
      const o = jzero(nv, k);
      mulAcc(o, e, pivInv);
      return o;
    });
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = A[r][c];
      if (f.c.every((v) => v === 0)) continue;
      const fcopy = new Jet(nv, k, f.c.slice());
      for (let j = 0; j < 2 * n; j++) mulAcc(A[r][j], fcopy, A[c][j], -1);
    }
  }
  return A.map((row) => row.slice(n));
}

function invJet(a: Jet): Jet {
  // 1/(a0 + δ) = (1/a0) Σ (−δ/a0)^m
  const k = a.k;
  const a0 = a.c[0];
  const out = Jet.constant(a.n, k, 1 / a0);
  if (k === 0) return out;
  const q = new Jet(a.n, k, a.c.map((v) => -v / a0));
  q.c[0] = 0;
  let pw = q;
  for (let m = 1; m <= k; m++) {
    axpy(out, 1 / a0, pw);
    if (m < k) {
      const nx = jzero(a.n, k);
      mulAcc(nx, pw, q);
      pw = nx;
    }
  }
  return out;
}

const tr = (j: Jet, k: number) => j.truncate(k);

/** Curvature from jets of g (order k ≥ 2). */
export function curvatureFromJets(gJ: JM, x: number[]): Curvature {
  const n = gJ.length;
  const nv = gJ[0][0].n;
  const K = gJ[0][0].k;
  if (K < 2) throw new Error('need jets of order ≥ 2');
  const gVal = gJ.map((r) => r.map((e) => e.c[0]));
  const check = checkMetricAt(gVal);
  const gi = jetInverse(gJ);
  const k1 = K - 1;
  const k2 = K - 2;

  // ∂_c g_ab
  const dgJ: Jet[][][] = [];
  for (let c = 0; c < n; c++) dgJ.push(gJ.map((row) => row.map((e) => e.d(c))));

  // Γ_dbc = ½ (∂_b g_dc + ∂_c g_db − ∂_d g_bc), then raise
  const GamLow: Jet[][][] = [];
  for (let d = 0; d < n; d++) {
    GamLow.push([]);
    for (let b = 0; b < n; b++) {
      GamLow[d].push([]);
      for (let c = 0; c < n; c++) {
        if (c < b) {
          GamLow[d][b].push(GamLow[d][c][b]);
          continue;
        }
        const o = jzero(nv, k1);
        axpy(o, 0.5, dgJ[b][d][c]);
        axpy(o, 0.5, dgJ[c][d][b]);
        axpy(o, -0.5, dgJ[d][b][c]);
        GamLow[d][b].push(o);
      }
    }
  }
  const giK1 = gi.map((r) => r.map((e) => tr(e, k1)));
  const Gam: Jet[][][] = [];
  for (let a = 0; a < n; a++) {
    Gam.push([]);
    for (let b = 0; b < n; b++) {
      Gam[a].push([]);
      for (let c = 0; c < n; c++) {
        if (c < b) {
          Gam[a][b].push(Gam[a][c][b]);
          continue;
        }
        const o = jzero(nv, k1);
        for (let d = 0; d < n; d++) mulAcc(o, giK1[a][d], GamLow[d][b][c]);
        Gam[a][b].push(o);
      }
    }
  }

  // ∂_e Γ^a_bc
  const dGam = (e: number, a: number, b: number, c: number) => Gam[a][b][c].d(e);
  const dGamCache = new Map<number, Jet>();
  const dG = (e: number, a: number, b: number, c: number) => {
    const key = ((e * n + a) * n + Math.min(b, c)) * n + Math.max(b, c);
    let v = dGamCache.get(key);
    if (!v) {
      v = dGam(e, a, b, c);
      dGamCache.set(key, v);
    }
    return v;
  };

  // R^a_bcd for c < d, antisymmetric in (c, d)
  const Riem: Jet[][][][] = [];
  for (let a = 0; a < n; a++) {
    Riem.push([]);
    for (let b = 0; b < n; b++) {
      Riem[a].push([]);
      for (let c = 0; c < n; c++) Riem[a][b].push(new Array(n));
    }
  }
  for (let a = 0; a < n; a++)
    for (let b = 0; b < n; b++)
      for (let c = 0; c < n; c++) {
        Riem[a][b][c][c] = jzero(nv, k2);
        for (let d = c + 1; d < n; d++) {
          const o = jzero(nv, k2);
          axpy(o, 1, dG(c, a, d, b));
          axpy(o, -1, dG(d, a, c, b));
          for (let e = 0; e < n; e++) {
            mulAcc(o, Gam[a][c][e], Gam[e][d][b]);
            mulAcc(o, Gam[a][d][e], Gam[e][c][b], -1);
          }
          Riem[a][b][c][d] = o;
          const m = jzero(nv, k2);
          axpy(m, -1, o);
          Riem[a][b][d][c] = m;
        }
      }

  // Ricci, scalar, Einstein (jets of order k2)
  const Ric: JM = [];
  for (let b = 0; b < n; b++) {
    Ric.push([]);
    for (let d = 0; d < n; d++) {
      if (d < b) {
        Ric[b].push(Ric[d][b]);
        continue;
      }
      const o = jzero(nv, k2);
      for (let a = 0; a < n; a++) axpy(o, 1, Riem[a][b][a][d]);
      Ric[b].push(o);
    }
  }
  const giK2 = gi.map((r) => r.map((e) => tr(e, k2)));
  const gK2 = gJ.map((r) => r.map((e) => tr(e, k2)));
  const Rs = jzero(nv, k2);
  for (let b = 0; b < n; b++) for (let d = 0; d < n; d++) mulAcc(Rs, giK2[b][d], Ric[b][d]);
  const Ein: JM = Ric.map((row, a) =>
    row.map((e, b) => {
      const o = new Jet(nv, k2, e.c.slice());
      mulAcc(o, Rs, gK2[a][b], -0.5);
      return o;
    }),
  );

  const val = (j: Jet) => j.c[0];
  const giV = gi.map((r) => r.map(val));
  const RiemV = Riem.map((A) => A.map((B) => B.map((C) => C.map(val))));
  // lower the first index, then K = R_abcd R^abcd
  const down: number[][][][] = [];
  for (let a = 0; a < n; a++) {
    down.push([]);
    for (let b = 0; b < n; b++) {
      down[a].push([]);
      for (let c = 0; c < n; c++) {
        down[a][b].push([]);
        for (let d = 0; d < n; d++) {
          let s = 0;
          for (let e = 0; e < n; e++) s += gVal[a][e] * RiemV[e][b][c][d];
          down[a][b][c].push(s);
        }
      }
    }
  }
  const raiseAll = (T: number[][][][]) => {
    // T^abcd = g^ai g^bj g^ck g^dl T_ijkl, one index at a time
    let cur = T;
    for (let slot = 0; slot < 4; slot++) {
      const next: number[][][][] = cur.map((A) => A.map((B) => B.map((C) => C.slice())));
      for (let a = 0; a < n; a++)
        for (let b = 0; b < n; b++)
          for (let c = 0; c < n; c++)
            for (let d = 0; d < n; d++) {
              const idx = [a, b, c, d];
              let s = 0;
              for (let m = 0; m < n; m++) {
                const j = idx.slice();
                j[slot] = m;
                s += giV[idx[slot]][m] * cur[j[0]][j[1]][j[2]][j[3]];
              }
              next[a][b][c][d] = s;
            }
      cur = next;
    }
    return cur;
  };
  const up = raiseAll(down);
  let Kr = 0;
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) for (let c = 0; c < n; c++) for (let d = 0; d < n; d++) Kr += down[a][b][c][d] * up[a][b][c][d];

  const out: Curvature = {
    n,
    x,
    g: gVal,
    gInv: giV,
    dg: dgJ.map((A) => A.map((B) => B.map((e) => e.c[0]))),
    Gamma: Gam.map((A) => A.map((B) => B.map(val))),
    Riemann: RiemV,
    RiemannDown: down,
    Ricci: Ric.map((r) => r.map(val)),
    R: Rs.c[0],
    Einstein: Ein.map((r) => r.map(val)),
    Kretschmann: Kr,
    check,
  };

  if (k2 >= 1) {
    // ∇_a G^a_b = ∂_a G^a_b + Γ^a_ae G^e_b − Γ^e_ab G^a_e, with G^a_b = g^ac G_cb (order 1)
    const giK2b = giK2;
    const Gmix: JM = [];
    for (let a = 0; a < n; a++) {
      Gmix.push([]);
      for (let b = 0; b < n; b++) {
        const o = jzero(nv, k2);
        for (let c = 0; c < n; c++) mulAcc(o, giK2b[a][c], Ein[c][b]);
        Gmix[a].push(o);
      }
    }
    const GamV = out.Gamma;
    const residual: number[] = [];
    let scale = 0;
    for (let b = 0; b < n; b++) {
      let s = 0;
      for (let a = 0; a < n; a++) {
        const term = Gmix[a][b].d(a).c[0];
        s += term;
        scale = Math.max(scale, Math.abs(term));
        for (let e = 0; e < n; e++) {
          const t1 = GamV[a][a][e] * Gmix[e][b].c[0];
          const t2 = GamV[e][a][b] * Gmix[a][e].c[0];
          s += t1 - t2;
          scale = Math.max(scale, Math.abs(t1), Math.abs(t2));
        }
      }
      residual.push(s);
    }
    out.bianchi = { residual, scale };
  }
  return out;
}

/** Curvature of a compiled metric at x (exact to rounding, forward-mode AD). */
export function curvature(metric: CompiledMetric, x: number[], params: Record<string, number>, opts: { bianchi?: boolean } = {}): Curvature {
  const K = opts.bianchi ? 3 : 2;
  const gJ = metric.jets(x, params, K);
  const g0 = gJ.map((r) => r.map((e) => e.c[0]));
  const check = checkMetricAt(g0);
  if (!check.ok) {
    const err = new Error(check.errors.join('; '));
    (err as any).check = check;
    throw err;
  }
  return curvatureFromJets(gJ, x);
}

/**
 * The same pipeline fed with derivatives from central finite differences of g instead of AD.
 * A coarse, independent check of the AD derivatives (agreement ~1e-6 relative, not 1e-12).
 */
export function curvatureFD(metric: CompiledMetric, x: number[], params: Record<string, number>, steps?: number[]): Curvature {
  const n = metric.n;
  const h = steps ?? x.map((xi) => 1e-4 * Math.max(Math.abs(xi), 1e-3));
  const G = (dx: number[]) => metric.values(x.map((xi, i) => xi + dx[i]), params);
  const e = (i: number, s: number) => x.map((_, j) => (j === i ? s * h[i] : 0));
  const plus = (a: number[], b: number[]) => a.map((v, i) => v + b[i]);
  const g0 = G(x.map(() => 0));
  const jets: Jet[][] = g0.map((row) => row.map((v) => Jet.constant(n, 2, v)));
  const lin = (i: number) => monomialIndex(n, x.map((_, j) => (j === i ? 1 : 0)));
  const quad = (i: number, j: number) => monomialIndex(n, x.map((_, m) => (m === i ? 1 : 0) + (m === j ? 1 : 0)));
  for (let i = 0; i < n; i++) {
    const gp = G(e(i, 1));
    const gm = G(e(i, -1));
    for (let a = 0; a < n; a++)
      for (let b = 0; b < n; b++) {
        jets[a][b].c[lin(i)] = (gp[a][b] - gm[a][b]) / (2 * h[i]);
        jets[a][b].c[quad(i, i)] = (gp[a][b] - 2 * g0[a][b] + gm[a][b]) / (h[i] * h[i]) / 2;
      }
    for (let j = i + 1; j < n; j++) {
      const pp = G(plus(e(i, 1), e(j, 1)));
      const pm = G(plus(e(i, 1), e(j, -1)));
      const mp = G(plus(e(i, -1), e(j, 1)));
      const mm = G(plus(e(i, -1), e(j, -1)));
      for (let a = 0; a < n; a++)
        for (let b = 0; b < n; b++) jets[a][b].c[quad(i, j)] = (pp[a][b] - pm[a][b] - mp[a][b] + mm[a][b]) / (4 * h[i] * h[j]);
    }
  }
  return curvatureFromJets(jets, x);
}
