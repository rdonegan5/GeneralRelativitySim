// Built from core/linalg.ts by scripts/build-core.mjs. Edit the .ts file, not this one.
// Small dense linear algebra for n ≤ 8 (f64): symmetric eigenvalues (Jacobi), inverse,
// eigenvalues of a general real matrix (characteristic polynomial + Aberth iteration),
// and null spaces with a tolerance.

                             

export const zeros = (n        , m = n)      => Array.from({ length: n }, () => new Array(m).fill(0));
export const identity = (n        )      => zeros(n).map((r, i) => ((r[i] = 1), r));
export const matmul = (A     , B     )      => A.map((row) => B[0].map((_, j) => row.reduce((s, a, k) => s + a * B[k][j], 0)));
export const transpose = (A     )      => A[0].map((_, j) => A.map((r) => r[j]));
export const maxAbs = (A     )         => A.reduce((m, r) => r.reduce((mm, v) => Math.max(mm, Math.abs(v)), m), 0);

/** Eigenvalues (ascending) and eigenvectors (columns) of a symmetric matrix, cyclic Jacobi. */
export function symmetricEigen(S     )                                     {
  const n = S.length;
  const A = S.map((r) => r.slice());
  const V = identity(n);
  for (let sweep = 0; sweep < 100; sweep++) {
    let off = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += A[i][j] * A[i][j];
    if (off === 0 || off < 1e-30 * maxAbs(A) ** 2) break;
    for (let p = 0; p < n; p++)
      for (let q = p + 1; q < n; q++) {
        if (A[p][q] === 0) continue;
        const theta = (A[q][q] - A[p][p]) / (2 * A[p][q]);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < n; k++) {
          const akp = A[k][p];
          const akq = A[k][q];
          A[k][p] = c * akp - s * akq;
          A[k][q] = s * akp + c * akq;
        }
        for (let k = 0; k < n; k++) {
          const apk = A[p][k];
          const aqk = A[q][k];
          A[p][k] = c * apk - s * aqk;
          A[q][k] = s * apk + c * aqk;
        }
        for (let k = 0; k < n; k++) {
          const vkp = V[k][p];
          const vkq = V[k][q];
          V[k][p] = c * vkp - s * vkq;
          V[k][q] = s * vkp + c * vkq;
        }
      }
  }
  const order = A.map((_, i) => i).sort((a, b) => A[a][a] - A[b][b]);
  return { values: order.map((i) => A[i][i]), vectors: V.map((row) => order.map((i) => row[i])) };
}

/** Inverse by Gauss–Jordan with partial pivoting. Throws if singular. */
export function inverse(M     )      {
  const n = M.length;
  const A = M.map((r, i) => [...r, ...identity(n)[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (A[p][c] === 0) throw new Error('singular matrix');
    [A[c], A[p]] = [A[p], A[c]];
    const piv = A[c][c];
    for (let j = 0; j < 2 * n; j++) A[c][j] /= piv;
    for (let r = 0; r < n; r++)
      if (r !== c && A[r][c] !== 0) {
        const f = A[r][c];
        for (let j = 0; j < 2 * n; j++) A[r][j] -= f * A[c][j];
      }
  }
  return A.map((r) => r.slice(n));
}

                          
             
             
 

/** Characteristic polynomial coefficients of A (monic, highest first) by Faddeev–LeVerrier. */
export function charPoly(A     )           {
  const n = A.length;
  const coeffs = [1];
  let M = zeros(n);
  let c = 1;
  for (let k = 1; k <= n; k++) {
    M = matmul(A, M);
    for (let i = 0; i < n; i++) M[i][i] += c;
    const AM = matmul(A, M);
    let tr = 0;
    for (let i = 0; i < n; i++) tr += AM[i][i];
    c = -tr / k;
    coeffs.push(c);
  }
  return coeffs;
}

/** All complex roots of a real polynomial (highest coefficient first), Aberth–Ehrlich iteration. */
export function polyRoots(coeffs          )            {
  const a = coeffs.slice();
  while (a.length > 1 && a[0] === 0) a.shift();
  const n = a.length - 1;
  if (n < 1) return [];
  const lead = a[0];
  const p = a.map((x) => x / lead);
  const bound = 1 + Math.max(...p.slice(1).map(Math.abs));
  const z            = Array.from({ length: n }, (_, k) => {
    const ang = (2 * Math.PI * k) / n + 0.4;
    return { re: 0.5 * bound * Math.cos(ang), im: 0.5 * bound * Math.sin(ang) };
  });
  const cmul = (x         , y         )          => ({ re: x.re * y.re - x.im * y.im, im: x.re * y.im + x.im * y.re });
  const cdiv = (x         , y         )          => {
    const d = y.re * y.re + y.im * y.im;
    return { re: (x.re * y.re + x.im * y.im) / d, im: (x.im * y.re - x.re * y.im) / d };
  };
  const evalP = (x         )                     => {
    let v          = { re: p[0], im: 0 };
    let d          = { re: 0, im: 0 };
    for (let i = 1; i <= n; i++) {
      d = cmul(d, x);
      d.re += v.re;
      d.im += v.im;
      v = cmul(v, x);
      v.re += p[i];
    }
    return [v, d];
  };
  for (let it = 0; it < 500; it++) {
    let moved = 0;
    for (let i = 0; i < n; i++) {
      const [v, d] = evalP(z[i]);
      if (v.re === 0 && v.im === 0) continue;
      const ratio = cdiv(v, d);
      let sum          = { re: 0, im: 0 };
      for (let j = 0; j < n; j++)
        if (j !== i) {
          const diff = { re: z[i].re - z[j].re, im: z[i].im - z[j].im };
          const r = cdiv({ re: 1, im: 0 }, diff);
          sum = { re: sum.re + r.re, im: sum.im + r.im };
        }
      const denom = { re: 1 - (ratio.re * sum.re - ratio.im * sum.im), im: -(ratio.re * sum.im + ratio.im * sum.re) };
      const w = cdiv(ratio, denom);
      if (!Number.isFinite(w.re) || !Number.isFinite(w.im)) continue;
      z[i] = { re: z[i].re - w.re, im: z[i].im - w.im };
      moved = Math.max(moved, Math.hypot(w.re, w.im) / Math.max(1e-300, Math.hypot(z[i].re, z[i].im)));
    }
    if (moved < 1e-15) break;
  }
  return z;
}

/** Orthonormal-ish basis (columns as arrays) of the null space of A, by Gaussian elimination with a relative tolerance. */
export function nullSpace(A     , tol        )             {
  const n = A.length;
  const m = A[0].length;
  const R = A.map((r) => r.slice());
  const pivots           = [];
  let row = 0;
  for (let c = 0; c < m && row < n; c++) {
    let p = row;
    for (let r = row + 1; r < n; r++) if (Math.abs(R[r][c]) > Math.abs(R[p][c])) p = r;
    if (Math.abs(R[p][c]) <= tol) continue;
    [R[row], R[p]] = [R[p], R[row]];
    const piv = R[row][c];
    for (let j = 0; j < m; j++) R[row][j] /= piv;
    for (let r = 0; r < n; r++)
      if (r !== row) {
        const f = R[r][c];
        if (f !== 0) for (let j = 0; j < m; j++) R[r][j] -= f * R[row][j];
      }
    pivots.push(c);
    row++;
  }
  const free = [...Array(m).keys()].filter((c) => !pivots.includes(c));
  return free.map((f) => {
    const v = new Array(m).fill(0);
    v[f] = 1;
    pivots.forEach((c, r) => (v[c] = -R[r][f]));
    return v;
  });
}

/**
 * Eigenvalues of a general real matrix by the shifted QR algorithm in complex arithmetic
 * (Wilkinson shifts, deflation). Backward stable: repeated eigenvalues of a diagonalisable
 * matrix come out to ~1e-15 relative, unlike roots of the characteristic polynomial.
 */
export function eigenvalues(A     )            {
  const n = A.length;
  const re = A.map((r) => r.slice());
  const im = zeros(n);
  const out            = [];
  const norm = Math.max(maxAbs(A), 1e-300);
  let m = n;
  let iter = 0;
  while (m > 0) {
    if (m === 1) {
      out.push({ re: re[0][0], im: im[0][0] });
      break;
    }
    // deflate when the last row (left of the diagonal) is negligible
    let off = 0;
    for (let j = 0; j < m - 1; j++) off = Math.max(off, Math.hypot(re[m - 1][j], im[m - 1][j]));
    if (off <= 1e-15 * norm || iter > 60 * n) {
      out.push({ re: re[m - 1][m - 1], im: im[m - 1][m - 1] });
      m--;
      iter = 0;
      continue;
    }
    iter++;
    // Wilkinson shift: eigenvalue of the trailing 2×2 block closest to the corner
    const a = { re: re[m - 2][m - 2], im: im[m - 2][m - 2] };
    const b = { re: re[m - 2][m - 1], im: im[m - 2][m - 1] };
    const c = { re: re[m - 1][m - 2], im: im[m - 1][m - 2] };
    const d = { re: re[m - 1][m - 1], im: im[m - 1][m - 1] };
    const tr = { re: (a.re + d.re) / 2, im: (a.im + d.im) / 2 };
    const half = { re: (a.re - d.re) / 2, im: (a.im - d.im) / 2 };
    const disc = { re: half.re * half.re - half.im * half.im + (b.re * c.re - b.im * c.im), im: 2 * half.re * half.im + (b.re * c.im + b.im * c.re) };
    const r = Math.hypot(disc.re, disc.im);
    const sq = { re: Math.sqrt((r + disc.re) / 2), im: Math.sign(disc.im || 1) * Math.sqrt(Math.max(0, (r - disc.re) / 2)) };
    const l1 = { re: tr.re + sq.re, im: tr.im + sq.im };
    const l2 = { re: tr.re - sq.re, im: tr.im - sq.im };
    let mu = Math.hypot(l1.re - d.re, l1.im - d.im) < Math.hypot(l2.re - d.re, l2.im - d.im) ? l1 : l2;
    if (iter % 11 === 10) mu = { re: mu.re + 0.75 * off, im: mu.im }; // exceptional shift
    // QR of (A − μI) on the active block by modified Gram–Schmidt (complex), then A ← RQ + μI
    const Qr = zeros(m);
    const Qi = zeros(m);
    const Rr = zeros(m);
    const Ri = zeros(m);
    for (let j = 0; j < m; j++) {
      const vr = re.slice(0, m).map((row, i) => row[j] - (i === j ? mu.re : 0));
      const vi = im.slice(0, m).map((row, i) => row[j] - (i === j ? mu.im : 0));
      for (let k = 0; k < j; k++) {
        // r_kj = <q_k, v> (conjugate-linear in q)
        let sr = 0;
        let si = 0;
        for (let i = 0; i < m; i++) {
          sr += Qr[i][k] * vr[i] + Qi[i][k] * vi[i];
          si += Qr[i][k] * vi[i] - Qi[i][k] * vr[i];
        }
        Rr[k][j] = sr;
        Ri[k][j] = si;
        for (let i = 0; i < m; i++) {
          vr[i] -= sr * Qr[i][k] - si * Qi[i][k];
          vi[i] -= sr * Qi[i][k] + si * Qr[i][k];
        }
      }
      let nv = 0;
      for (let i = 0; i < m; i++) nv += vr[i] * vr[i] + vi[i] * vi[i];
      nv = Math.sqrt(nv);
      Rr[j][j] = nv;
      for (let i = 0; i < m; i++) {
        Qr[i][j] = nv > 0 ? vr[i] / nv : i === j ? 1 : 0;
        Qi[i][j] = nv > 0 ? vi[i] / nv : 0;
      }
    }
    for (let i = 0; i < m; i++)
      for (let j = 0; j < m; j++) {
        let sr = 0;
        let si = 0;
        for (let k = i; k < m; k++) {
          sr += Rr[i][k] * Qr[k][j] - Ri[i][k] * Qi[k][j];
          si += Rr[i][k] * Qi[k][j] + Ri[i][k] * Qr[k][j];
        }
        re[i][j] = sr + (i === j ? mu.re : 0);
        im[i][j] = si + (i === j ? mu.im : 0);
      }
    // the trailing columns beyond m were deflated; the coupling above them does not affect eigenvalues
  }
  return out;
}
