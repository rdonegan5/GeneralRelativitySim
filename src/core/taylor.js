// Built from core/taylor.ts by scripts/build-core.mjs. Edit the .ts file, not this one.
// Truncated multivariate Taylor polynomials ("jets"): forward-mode automatic differentiation
// to any order up to MAXK in n variables. A jet stores c_α = (∂^α f)(x0) / α! for every
// multi-index α with |α| ≤ k. Arithmetic on jets is exact to rounding: no step sizes,
// no truncation error, so derivatives of the metric come out as exact as the metric itself.
//
// Monomials are ordered by total degree, so the basis of order k is a prefix of the basis of
// order k+1 and truncating a jet is just a shorter copy.

export const MAXK = 4;

                 
            
                                            
                  
                                   
                 
                                                             
                   
                                                                                   
                     
                                                                                                          
                     
                     
                       
                                             
                  
 

const bases = new Map               ();

function makeBasis(n        )        {
  // all exponent vectors of total degree d, in a fixed (lexicographic, descending) order
  const ofDegree = (d        , vars        )             => {
    if (vars === 0) return d === 0 ? [[]] : [];
    if (vars === 1) return [[d]];
    const out             = [];
    for (let a = d; a >= 0; a--) for (const rest of ofDegree(d - a, vars - 1)) out.push([a, ...rest]);
    return out;
  };
  const byDeg               = [];
  for (let d = 0; d <= MAXK; d++) byDeg.push(ofDegree(d, n));
  const all = byDeg.flat();
  const N = all.length;
  const exps = new Int8Array(N * n);
  const deg = new Int8Array(N);
  const key = (e          ) => e.join(',');
  const index = new Map                ();
  all.forEach((e, i) => {
    for (let v = 0; v < n; v++) exps[i * n + v] = e[v];
    deg[i] = e.reduce((s, x) => s + x, 0);
    index.set(key(e), i);
  });
  const size = new Int32Array(MAXK + 1);
  for (let k = 0, acc = 0; k <= MAXK; k++) {
    acc += byDeg[k].length;
    size[k] = acc;
  }
  const prod               = [];
  for (let k = 0; k <= MAXK; k++) {
    const t           = [];
    for (let i = 0; i < size[k]; i++)
      for (let j = 0; j < size[k - deg[i]]; j++) {
        const e = all[i].map((x, v) => x + all[j][v]);
        t.push(i, j, index.get(key(e)) );
      }
    prod.push(Int32Array.from(t));
  }
  const dsrc               = [];
  const ddst               = [];
  const dfac                 = [];
  const lin = new Int32Array(n);
  for (let v = 0; v < n; v++) {
    const s           = [];
    const d           = [];
    const f           = [];
    all.forEach((e, i) => {
      if (e[v] > 0) {
        const e2 = e.slice();
        e2[v]--;
        s.push(i);
        d.push(index.get(key(e2)) );
        f.push(e[v]);
      }
    });
    dsrc.push(Int32Array.from(s));
    ddst.push(Int32Array.from(d));
    dfac.push(Float64Array.from(f));
    const unit = new Array(n).fill(0);
    unit[v] = 1;
    lin[v] = index.get(key(unit)) ;
  }
  return { n, exps, deg, size, prod, dsrc, ddst, dfac, lin };
}

export function basis(n        )        {
  let b = bases.get(n);
  if (!b) {
    b = makeBasis(n);
    bases.set(n, b);
  }
  return b;
}

/** A jet in n variables of order k. */
export class Jet {
           n        ;
           k        ;
           c              ;
  constructor(n        , k        , c               ) {
    this.n = n;
    this.k = k;
    this.c = c ?? new Float64Array(basis(n).size[k]);
  }
  get value()         {
    return this.c[0];
  }
  static constant(n        , k        , v        )      {
    const j = new Jet(n, k);
    j.c[0] = v;
    return j;
  }
  /** The coordinate x_v at the point x0 (value x0, derivative 1 along v). */
  static variable(n        , k        , v        , x0        )      {
    const j = new Jet(n, k);
    j.c[0] = x0;
    if (k >= 1) j.c[basis(n).lin[v]] = 1;
    return j;
  }
  truncate(k        )      {
    if (k >= this.k) return this;
    return new Jet(this.n, k, this.c.slice(0, basis(this.n).size[k]));
  }
  /** Partial derivative ∂_v as a jet of order k-1 (exact). */
  d(v        )      {
    if (this.k === 0) throw new Error('jet of order 0 has no derivative');
    const b = basis(this.n);
    const out = new Jet(this.n, this.k - 1);
    const lim = b.size[this.k - 1];
    const s = b.dsrc[v];
    const dd = b.ddst[v];
    const f = b.dfac[v];
    for (let i = 0; i < s.length; i++) {
      const dst = dd[i];
      if (dst < lim && s[i] < this.c.length) out.c[dst] = this.c[s[i]] * f[i];
    }
    return out;
  }
  /** ∂_v ∂_w f at the point (needs k ≥ 2). */
  d2(v        , w        )         {
    return this.d(v).d(w).c[0];
  }
  isConstant()          {
    for (let i = 1; i < this.c.length; i++) if (this.c[i] !== 0) return false;
    return true;
  }
}

                                   

function lift(a         , like     )      {
  return typeof a === 'number' ? Jet.constant(like.n, like.k, a) : a;
}

function pair(a         , b         )                     {
  if (typeof a === 'number' && typeof b === 'number') throw new Error('pair of numbers');
  const ref = (typeof a === 'number' ? b : a)       ;
  const A = lift(a, ref);
  const B = lift(b, ref);
  return [A, B, Math.min(A.k, B.k)];
}

// The arithmetic below takes jets or plain numbers; the result is a number only when both
// inputs are numbers (so constant sub-expressions stay cheap). Callers that need a Jet use `asJet`.

export function asJet(a         , n        , k        )      {
  return typeof a === 'number' ? Jet.constant(n, k, a) : a;
}

export function add(a         , b         )          {
  if (typeof a === 'number' && typeof b === 'number') return a + b;
  if (typeof a === 'number') return add(b, a);
  if (typeof b === 'number') {
    const out = new Jet(a.n, a.k, a.c.slice());
    out.c[0] += b;
    return out;
  }
  const [A, B, k] = pair(a, b);
  const out = new Jet(A.n, k);
  for (let i = 0; i < out.c.length; i++) out.c[i] = A.c[i] + B.c[i];
  return out;
}

export function sub(a         , b         )          {
  return add(a, neg(b));
}

export function neg(a         )          {
  if (typeof a === 'number') return -a;
  const out = new Jet(a.n, a.k);
  for (let i = 0; i < out.c.length; i++) out.c[i] = -a.c[i];
  return out;
}

export function scale(a     , s        )      {
  const out = new Jet(a.n, a.k);
  for (let i = 0; i < out.c.length; i++) out.c[i] = a.c[i] * s;
  return out;
}

export function mul(a         , b         )          {
  if (typeof a === 'number' && typeof b === 'number') return a * b;
  if (typeof b === 'number' && typeof a !== 'number') return scale(a, b);
  if (typeof a === 'number' && typeof b !== 'number') return scale(b, a);
  const [A, B, k] = pair(a, b);
  const out = new Jet(A.n, k);
  const t = basis(A.n).prod[k];
  const ac = A.c;
  const bc = B.c;
  const oc = out.c;
  for (let p = 0; p < t.length; p += 3) oc[t[p + 2]] += ac[t[p]] * bc[t[p + 1]];
  return out;
}

/**
 * Compose a univariate function with a jet: f(a0 + δ) = Σ_m f^(m)(a0)/m! δ^m.
 * `derivs` gives f, f', f'', ... at a0 (at least k+1 entries).
 */
export function compose(a     , derivs          )      {
  const out = Jet.constant(a.n, a.k, derivs[0]);
  if (a.k === 0) return out;
  const delta = new Jet(a.n, a.k, a.c.slice());
  delta.c[0] = 0;
  let power      = delta;
  let fact = 1;
  for (let m = 1; m <= a.k; m++) {
    fact *= m;
    const coef = derivs[m] / fact;
    if (coef !== 0) for (let i = 0; i < out.c.length; i++) out.c[i] += coef * power.c[i];
    if (m < a.k) power = mul(power, delta)       ;
  }
  return out;
}

function unary(a         , f                       , derivs                         )          {
  if (typeof a === 'number') return f(a);
  return compose(a, derivs(a.c[0]));
}

export function inv(a         )          {
  return unary(a, (x) => 1 / x, (x) => {
    const r = 1 / x;
    return [r, -r * r, 2 * r * r * r, -6 * r ** 4, 24 * r ** 5];
  });
}

export function div(a         , b         )          {
  if (typeof b === 'number') return typeof a === 'number' ? a / b : scale(a, 1 / b);
  return mul(a, inv(b)       );
}

/** Integer power by repeated multiplication (exact at a0 = 0, unlike exp(p log a)). */
function ipow(a     , p        )      {
  if (p === 0) return Jet.constant(a.n, a.k, 1);
  if (p < 0) return inv(ipow(a, -p))       ;
  let result             = null;
  let base = a;
  let e = p;
  while (e > 0) {
    if (e & 1) result = result ? (mul(result, base)       ) : base;
    e >>= 1;
    if (e) base = mul(base, base)       ;
  }
  return result ;
}

export function pow(a         , b         )          {
  if (typeof a === 'number' && typeof b === 'number') return a ** b;
  const bConst = typeof b === 'number' ? b : b.isConstant() ? b.c[0] : null;
  if (bConst !== null) {
    const p = bConst;
    if (typeof a === 'number') return a ** p;
    if (Number.isInteger(p) && Math.abs(p) <= 64) return ipow(a, p);
    return compose(a, (() => {
      const x = a.c[0];
      const out           = [];
      let coef = 1;
      for (let m = 0; m <= a.k; m++) {
        out.push(coef * x ** (p - m));
        coef *= p - m;
      }
      return out;
    })());
  }
  // variable exponent: a^b = exp(b log a)
  return exp(mul(b, log(a)));
}

export function sqrt(a         )          {
  return pow(a, 0.5);
}

export function exp(a         )          {
  return unary(a, Math.exp, (x) => new Array(MAXK + 1).fill(Math.exp(x)));
}

export function log(a         )          {
  return unary(a, Math.log, (x) => {
    const r = 1 / x;
    return [Math.log(x), r, -r * r, 2 * r ** 3, -6 * r ** 4];
  });
}

export function sin(a         )          {
  return unary(a, Math.sin, (x) => {
    const s = Math.sin(x);
    const c = Math.cos(x);
    return [s, c, -s, -c, s];
  });
}

export function cos(a         )          {
  return unary(a, Math.cos, (x) => {
    const s = Math.sin(x);
    const c = Math.cos(x);
    return [c, -s, -c, s, c];
  });
}

export function tan(a         )          {
  return unary(a, Math.tan, (x) => {
    const t = Math.tan(x);
    const d1 = 1 + t * t;
    return [t, d1, 2 * t * d1, 2 * d1 * (1 + 3 * t * t), (16 * t + 24 * t ** 3) * d1];
  });
}

export function sinh(a         )          {
  return unary(a, Math.sinh, (x) => {
    const s = Math.sinh(x);
    const c = Math.cosh(x);
    return [s, c, s, c, s];
  });
}

export function cosh(a         )          {
  return unary(a, Math.cosh, (x) => {
    const s = Math.sinh(x);
    const c = Math.cosh(x);
    return [c, s, c, s, c];
  });
}

export function tanh(a         )          {
  return unary(a, Math.tanh, (x) => {
    const T = Math.tanh(x);
    const d1 = 1 - T * T;
    return [T, d1, -2 * T * d1, -2 * d1 * (1 - 3 * T * T), (16 * T - 24 * T ** 3) * d1];
  });
}

export function atan(a         )          {
  return unary(a, Math.atan, (x) => {
    const q = 1 / (1 + x * x);
    return [Math.atan(x), q, -2 * x * q * q, (6 * x * x - 2) * q ** 3, 24 * x * (1 - x * x) * q ** 4];
  });
}

export function asin(a         )          {
  return unary(a, Math.asin, (x) => {
    const w = 1 - x * x;
    return [Math.asin(x), w ** -0.5, x * w ** -1.5, (1 + 2 * x * x) * w ** -2.5, 3 * x * (3 + 2 * x * x) * w ** -3.5];
  });
}

export function acos(a         )          {
  const s = asin(a);
  return typeof s === 'number' ? Math.PI / 2 - s : add(neg(s), Math.PI / 2);
}

export function abs(a         )          {
  if (typeof a === 'number') return Math.abs(a);
  return a.c[0] < 0 ? neg(a) : a;
}

/** out += s · a · b, truncated to out's order (out.k must be ≤ a.k and ≤ b.k). */
export function mulAcc(out     , a     , b     , s = 1)       {
  const t = basis(out.n).prod[out.k];
  const ac = a.c;
  const bc = b.c;
  const oc = out.c;
  if (s === 1) for (let p = 0; p < t.length; p += 3) oc[t[p + 2]] += ac[t[p]] * bc[t[p + 1]];
  else for (let p = 0; p < t.length; p += 3) oc[t[p + 2]] += s * ac[t[p]] * bc[t[p + 1]];
}

/** out += s · a (truncated to out's order). */
export function axpy(out     , s        , a     )       {
  const oc = out.c;
  const ac = a.c;
  for (let i = 0; i < oc.length; i++) oc[i] += s * ac[i];
}

/** Index of the monomial with exponents e (|e| ≤ MAXK) in a jet's coefficient array. */
export function monomialIndex(n        , e          )         {
  const b = basis(n);
  const N = b.size[MAXK];
  outer: for (let i = 0; i < N; i++) {
    for (let v = 0; v < n; v++) if (b.exps[i * n + v] !== e[v]) continue outer;
    return i;
  }
  throw new Error('no such monomial');
}
