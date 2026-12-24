// Built from core/matter.ts by scripts/build-core.mjs. Edit the .ts file, not this one.
// What the curvature implies about matter: the stress–energy tensor
//   T_μν = (G_μν + Λ g_μν) / (8π)     (geometric units, 1/m²; × c⁴/G for J/m³)
// read in an observer's orthonormal frame, its Hawking–Ellis type, and the energy conditions.
//
// Coordinate components of T are not "energy density"; frame components are. The observer is
// the static one (along ∂_t) where it exists, otherwise the Eulerian (normal) observer.

import { symmetricEigen, eigenvalues, nullSpace } from './linalg.js?v=202612232349';
                                              

                                                 

                        
                     
                                                                                                  
                
               
 

const dot = (g            , u          , v          ) => {
  let s = 0;
  for (let i = 0; i < u.length; i++) for (let j = 0; j < v.length; j++) s += g[i][j] * u[i] * v[j];
  return s;
};

/** Orthonormal frame of the static (∂_t) or Eulerian (normal to t = const) observer. */
export function observerFrame(g            , gInv            , want               = 'static')        {
  const n = g.length;
  let kind = want;
  let note = '';
  let u          ;
  if (kind === 'static' && !(g[0][0] < 0)) {
    kind = 'eulerian';
    note = 'No static observer here (∂t is not timelike, e.g. inside an ergoregion or horizon); using the Eulerian observer instead. ';
  }
  if (kind === 'static') {
    const s = Math.sqrt(-g[0][0]);
    u = g.map((_, i) => (i === 0 ? 1 / s : 0));
    note += 'Static observer: at rest in these coordinates (4-velocity along ∂t).';
  } else {
    if (!(gInv[0][0] < 0)) throw new Error('neither ∂t nor the normal to t = const is timelike here: no observer frame');
    const alpha = 1 / Math.sqrt(-gInv[0][0]);
    // u^μ = −α g^{μ0}
    u = gInv.map((row) => -alpha * row[0]);
    note += 'Eulerian observer: moves normal to the slices t = const.';
  }
  const e             = [u];
  for (let i = 1; i < n; i++) {
    let v = g.map((_, j) => (j === i ? 1 : 0));
    for (const prev of e) {
      const pp = dot(g, prev, prev);
      const c = dot(g, v, prev) / pp;
      v = v.map((x, j) => x - c * prev[j]);
    }
    const nn = dot(g, v, v);
    if (!(nn > 0)) throw new Error('could not build an orthonormal frame here');
    e.push(v.map((x) => x / Math.sqrt(nn)));
  }
  return { kind, e, note };
}

/** T_μν = (G_μν + Λ g_μν)/(8π) in geometric units. */
export function stressEnergy(c           , Lambda        )             {
  return c.Einstein.map((row, i) => row.map((G, j) => (G + Lambda * c.g[i][j]) / (8 * Math.PI)));
}

/** Frame components X_ab = e_a^μ e_b^ν X_μν. */
export function toFrame(X            , f       )             {
  return f.e.map((ea) => f.e.map((eb) => dot(X, ea, eb)));
}

                                                                                 

                            
                
                                            
                
                                                          
               
 

                           
               
                                                                              
               
                          
                                                             
               
                
               
 

const ETA = (n        ) => Array.from({ length: n }, (_, i) => (i === 0 ? -1 : 1));

/**
 * Hawking–Ellis classification of a frame stress tensor T̂_ab (η = diag(−1, 1, …)).
 * Type I = diagonalisable with a timelike eigenvector: then ρ and the principal pressures exist.
 * `noise` (a curvature, 1/m²) is the rounding floor: smaller T reads as vacuum.
 */
export function hawkingEllis(T            , noise        )           {
  const n = T.length;
  const eta = ETA(n);
  const scale = Math.max(...T.flat().map(Math.abs));
  const zeroTol = noise / (8 * Math.PI);
  if (scale <= zeroTol) return { type: 'vacuum', rho: 0, pressures: [], scale, note: 'T = 0 to rounding: vacuum.' };
  // M^a_b = η^aa T_ab, scaled to O(1)
  const M = T.map((row, a) => row.map((v) => (eta[a] * v) / scale));
  const roots = eigenvalues(M);
  if (roots.some((z) => Math.abs(z.im) > 1e-7)) return { type: 'IV', scale, note: 'Complex eigenvalues (Hawking–Ellis type IV): no observer sees a real energy density and pressures; only sampled NEC/WEC bounds are shown.' };
  const reals = roots.map((z) => z.re).sort((a, b) => a - b);
  const clusters             = [];
  for (const r of reals) {
    const last = clusters[clusters.length - 1];
    if (last && Math.abs(r - last[last.length - 1]) < 1e-8) last.push(r);
    else clusters.push([r]);
  }
  let timelike                                         = null;
  const pressures              = [];
  let total = 0;
  let nullDir = false;
  for (const cl of clusters) {
    const lam = cl.reduce((s, v) => s + v, 0) / cl.length;
    const A = M.map((row, i) => row.map((v, j) => v - (i === j ? lam : 0)));
    const V = nullSpace(A, 1e-8);
    total += V.length;
    if (V.length === 0) continue;
    // induced metric on the eigenspace
    const h = V.map((a) => V.map((b) => a.reduce((s, x, i) => s + eta[i] * x * b[i], 0)));
    const { values, vectors } = symmetricEigen(h);
    const hs = Math.max(...values.map(Math.abs));
    values.forEach((hv, k) => {
      const w = V[0].map((_, i) => V.reduce((s, vec, m) => s + vectors[m][k] * vec[i], 0));
      if (Math.abs(hv) <= 1e-9 * hs) {
        nullDir = true;
        return;
      }
      const unit = w.map((x) => x / Math.sqrt(Math.abs(hv)));
      if (hv < 0) {
        if (!timelike) timelike = { u: unit[0] < 0 ? unit.map((x) => -x) : unit, lambda: lam };
      } else {
        // Rayleigh quotient for accuracy: p = T(w, w)
        const p = unit.reduce((s, x, i) => s + x * unit.reduce((ss, y, j) => ss + T[i][j] * y, 0), 0);
        let axis = 1;
        for (let i = 2; i < n; i++) if (Math.abs(unit[i]) > Math.abs(unit[axis])) axis = i;
        pressures.push({ value: p, dir: unit[axis] < 0 ? unit.map((x) => -x) : unit, axis });
      }
    });
  }
  if (total < n) {
    return {
      type: nullDir ? 'II' : 'not-diagonalisable',
      scale,
      note: nullDir
        ? 'Not diagonalisable with a timelike eigenvector (Hawking–Ellis type II/III, e.g. null radiation); only sampled NEC/WEC bounds are shown.'
        : 'Not diagonalisable (Hawking–Ellis type II/III); only sampled NEC/WEC bounds are shown.',
    };
  }
  if (!timelike) return { type: 'II', scale, note: 'No timelike eigenvector (Hawking–Ellis type II/III); only sampled NEC/WEC bounds are shown.' };
  const tl = timelike                                   ;
  const rho = tl.u.reduce((s, x, i) => s + x * tl.u.reduce((ss, y, j) => ss + T[i][j] * y, 0), 0);
  pressures.sort((a, b) => a.axis - b.axis);
  return { type: 'I', rho, pressures, u: tl.u, scale, note: 'Hawking–Ellis type I: an observer exists who sees energy density ρ and principal pressures p_i.' };
}

                                           

                            
                                      
                   
                                                                                
                 
                                                   
                   
                                                                         
                   
 

export const CONDITION_TEXT                                    = {
  NEC: 'Null: ρ + p_i ≥ 0 (light rays see non-negative energy)',
  WEC: 'Weak: ρ ≥ 0 and ρ + p_i ≥ 0 (every observer sees non-negative energy density)',
  SEC: 'Strong: ρ + p_i ≥ 0 and ρ + Σp ≥ 0 in 4D (gravity attracts)',
  DEC: 'Dominant: ρ ≥ |p_i| (energy flows no faster than light)',
};

/** The four pointwise energy conditions with margins. */
export function energyConditions(T            , a          )              {
  const n = T.length;
  const tol = 1e-9 * Math.max(a.scale, 1e-300);
  const mk = (name                   , items                    , sampled = false)            => {
    let m = Infinity;
    let lim = '';
    for (const [v, s] of items)
      if (v < m) {
        m = v;
        lim = s;
      }
    if (items.length === 0) m = 0;
    return { name, verdict: m >= -tol ? 'holds' : 'violated', margin: Math.abs(m) <= tol ? 0 : m, limiting: lim, sampled };
  };
  if (a.type === 'vacuum') return (['NEC', 'WEC', 'SEC', 'DEC']         ).map((nm) => ({ name: nm, verdict: 'holds'           , margin: 0, limiting: 'vacuum', sampled: false }));
  if (a.type === 'I') {
    const rho = a.rho ;
    const ps = a.pressures ;
    const nec                     = ps.map((p, i) => [rho + p.value, `ρ + p${i + 1}`]);
    const sumP = ps.reduce((s, p) => s + p.value, 0);
    const secTrace = ((n - 3) * rho + sumP) / Math.max(n - 2, 1);
    return [
      mk('NEC', nec),
      mk('WEC', [[rho, 'ρ'], ...nec]),
      mk('SEC', [...nec, [secTrace, n === 4 ? '(ρ + Σp)/2' : '((n−3)ρ + Σp)/(n−2)']]),
      mk('DEC', [[rho, 'ρ'], ...ps.map((p, i) => [rho - Math.abs(p.value), `ρ − |p${i + 1}|`]                    )]),
    ];
  }
  // Not type I: sample null and timelike directions in the frame.
  const dirs = sphere(n - 1, 600);
  const quad = (v          ) => v.reduce((s, x, i) => s + x * v.reduce((ss, y, j) => ss + T[i][j] * y, 0), 0);
  let necMin = Infinity;
  for (const d of dirs) necMin = Math.min(necMin, quad([1, ...d]));
  let wecMin = Infinity;
  for (const chi of [0, 0.5, 1, 2, 3]) for (const d of dirs) wecMin = Math.min(wecMin, quad([Math.cosh(chi), ...d.map((x) => Math.sinh(chi) * x)]));
  return [
    mk('NEC', [[necMin, 'min over null directions T(k,k)']], true),
    mk('WEC', [[Math.min(wecMin, necMin), 'min over sampled observers T(u,u)']], true),
    { name: 'SEC', verdict: 'violated', margin: NaN, limiting: 'not evaluated for this Hawking–Ellis type', sampled: true },
    { name: 'DEC', verdict: 'violated', margin: NaN, limiting: 'not evaluated for this Hawking–Ellis type', sampled: true },
  ];
}

/** Roughly uniform unit vectors in d dimensions (Fibonacci sphere for d = 3, deterministic pseudo-random otherwise). */
function sphere(d        , count        )             {
  const out             = [];
  if (d === 1) return [[1], [-1]];
  if (d === 2) {
    for (let i = 0; i < count; i++) out.push([Math.cos((2 * Math.PI * i) / count), Math.sin((2 * Math.PI * i) / count)]);
    return out;
  }
  if (d === 3) {
    const ga = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < count; i++) {
      const z = 1 - (2 * (i + 0.5)) / count;
      const r = Math.sqrt(1 - z * z);
      out.push([r * Math.cos(ga * i), r * Math.sin(ga * i), z]);
    }
    return out;
  }
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff) * 2 - 1;
  while (out.length < count) {
    const v = Array.from({ length: d }, rnd);
    const l = Math.hypot(...v);
    if (l > 1e-3 && l <= 1) out.push(v.map((x) => x / l));
  }
  return out;
}
