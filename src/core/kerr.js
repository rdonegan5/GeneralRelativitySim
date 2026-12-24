// Built from core/kerr.ts by scripts/build-core.mjs. Edit the .ts file, not this one.
// Kerr–Newman–de Sitter (Carter 1968) in Boyer–Lindquist coordinates: light rays and circular
// orbits from the exact, separable Hamiltonian. This is the JS twin of the Play view's shader:
// node tests it against closed forms (photon orbits, ISCO, critical impact parameters, the
// Schwarzschild shadow) and against the general curvature pipeline's metric.
//
//   ds² = −Δr/(Ξ²Σ) (dt − a sin²θ dφ)² + Δθ sin²θ/(Ξ²Σ) (a dt − (r²+a²) dφ)² + Σ (dr²/Δr + dθ²/Δθ)
//   Σ = r² + a² cos²θ,  Δr = (r²+a²)(1 − Λr²/3) − 2Mr + Q²,  Δθ = 1 + Λa²cos²θ/3,  Ξ = 1 + Λa²/3
//
// Geometric units (G = c = 1); any length unit, as long as M, a, Q, r share it and Λ is 1/length².
// For a = 0 it is Reissner–Nordström–de Sitter, for Λ = 0 Kerr–Newman, for Q = 0 Kerr–de Sitter.

import { polyRoots } from './linalg.js?v=202612232349';

                       
            
                                                                     
            
                                     
            
                                          
                 
 

                        
                
             
              
             
            
            
 

export function funcs(h      , r        , th        )        {
  const { M, a, Q, Lambda: L } = h;
  const s = Math.sin(th), c = Math.cos(th);
  const a2 = a * a;
  return {
    Sigma: r * r + a2 * c * c,
    Dr: (r * r + a2) * (1 - (L * r * r) / 3) - 2 * M * r + Q * Q,
    Dth: 1 + (L * a2 * c * c) / 3,
    Xi: 1 + (L * a2) / 3,
    s,
    c,
  };
}

/** g_μν at (r, θ), coordinates (t, r, θ, φ). */
export function metric(h      , r        , th        )             {
  const { Sigma, Dr, Dth, Xi, s } = funcs(h, r, th);
  const a = h.a, s2 = s * s, k = 1 / (Xi * Xi * Sigma), A = r * r + a * a;
  const gtt = k * (-Dr + Dth * a * a * s2);
  const gtp = k * a * s2 * (Dr - Dth * A);
  const gpp = k * s2 * (Dth * A * A - Dr * a * a * s2);
  return [
    [gtt, 0, 0, gtp],
    [0, Sigma / Dr, 0, 0],
    [0, 0, Sigma / Dth, 0],
    [gtp, 0, 0, gpp],
  ];
}

/** g^μν at (r, θ), read off the Hamiltonian 2Σ H = Δr p_r² + Δθ p_θ² − Ξ²P²/Δr + Ξ²T²/(Δθ sin²θ). */
export function inverseMetric(h      , r        , th        )             {
  const { Sigma, Dr, Dth, Xi, s } = funcs(h, r, th);
  const a = h.a, s2 = s * s, A = r * r + a * a, X2 = Xi * Xi;
  // P = A p_t + a p_φ,  T = a s² p_t + p_φ
  const tt = (X2 / Sigma) * (-(A * A) / Dr + (a * a * s2) / Dth);
  const tp = (X2 / Sigma) * (-(A * a) / Dr + a / Dth);
  const pp = (X2 / Sigma) * (-(a * a) / Dr + 1 / (Dth * s2));
  return [
    [tt, 0, 0, tp],
    [0, Dr / Sigma, 0, 0],
    [0, 0, Dth / Sigma, 0],
    [tp, 0, 0, pp],
  ];
}

/** Positive real roots of Δr = 0, ascending: inner (Cauchy), outer (event) and, with Λ > 0, the cosmological horizon. */
export function horizonRoots(h      )           {
  const { M, a, Q, Lambda: L } = h;
  // −(Λ/3) r⁴ + 0 r³ + (1 − Λa²/3) r² − 2M r + (a² + Q²)
  const coeffs = L !== 0 ? [-L / 3, 0, 1 - (L * a * a) / 3, -2 * M, a * a + Q * Q] : [1 - (L * a * a) / 3, -2 * M, a * a + Q * Q];
  const scale = Math.max(Math.abs(M), Math.abs(a), Math.abs(Q), L > 0 ? 1 / Math.sqrt(L) : 0, 1e-300);
  const out           = [];
  for (const z of polyRoots(coeffs)) {
    if (Math.abs(z.im) > 1e-7 * scale || z.re <= 0) continue;
    // polish with Newton on Δr
    let r = z.re;
    for (let i = 0; i < 30; i++) {
      const d = funcs(h, r, Math.PI / 2).Dr;
      const dd = dDr(h, r);
      if (dd === 0) break;
      const step = d / dd;
      r -= step;
      if (Math.abs(step) < 1e-15 * r) break;
    }
    out.push(r);
  }
  out.sort((x, y) => x - y);
  // merge doubled roots (extremal holes)
  return out.filter((r, i) => i === 0 || Math.abs(r - out[i - 1]) > 1e-9 * scale);
}

                           
                                                                                             
                       
                       
                                              
                       
 

export function horizons(h      )           {
  const roots = horizonRoots(h);
  if (h.Lambda > 0) {
    // Δr → −∞ at large r: the largest root is the cosmological horizon, the next the event horizon
    // (with a = Q = 0 the inner root sits at r = 0 and is not listed)
    const n = roots.length;
    if (n >= 2) return { inner: n >= 3 ? roots[n - 3] : null, outer: roots[n - 2], cosmo: roots[n - 1] };
    if (n === 1) return { inner: null, outer: null, cosmo: roots[0] };
    return { inner: null, outer: null, cosmo: null };
  }
  if (roots.length >= 2) return { inner: roots[roots.length - 2], outer: roots[roots.length - 1], cosmo: null };
  if (roots.length === 1) return { inner: null, outer: roots[0], cosmo: null };
  return { inner: null, outer: null, cosmo: null };
}

export const dDr = (h      , r        ) => 2 * r * (1 - (h.Lambda * r * r) / 3) - ((2 * h.Lambda * r) / 3) * (r * r + h.a * h.a) - 2 * h.M;

// ------------------------------------------------------------------ light rays
// State y = [t, r, θ, φ, p_r, p_θ]; p_t and p_φ are constants of motion.

export function rayDerivs(h      , pt        , pp        , y                   , out                         )       {
  const r = y[1], th = y[2], pr = y[4], pth = y[5];
  const a = h.a, L = h.Lambda;
  const { Sigma, Dr, Dth, Xi, s, c } = funcs(h, r, th);
  const X2 = Xi * Xi, A = r * r + a * a;
  const s2 = Math.max(s * s, 1e-300);
  const P = A * pt + a * pp;
  const T = a * s2 * pt + pp;
  const D = Dth * s2;
  const N = Dr * pr * pr + Dth * pth * pth - (X2 * P * P) / Dr + (X2 * T * T) / D;
  out[0] = (X2 / Sigma) * (-(P * A) / Dr + (T * a) / Dth);
  out[1] = (Dr * pr) / Sigma;
  out[2] = (Dth * pth) / Sigma;
  out[3] = (X2 / Sigma) * (-(P * a) / Dr + T / D);
  const dDrr = dDr(h, r);
  const dNr = dDrr * pr * pr - X2 * ((4 * r * pt * P) / Dr - (P * P * dDrr) / (Dr * Dr));
  const dDth = (-2 * L * a * a * c * s) / 3;
  const dD = dDth * s2 + 2 * Dth * s * c;
  const dT = 2 * a * s * c * pt;
  const dNth = dDth * pth * pth + X2 * ((2 * T * dT) / D - (T * T * dD) / (D * D));
  const dSr = 2 * r, dSth = -2 * a * a * c * s;
  out[4] = -dNr / (2 * Sigma) + (N * dSr) / (2 * Sigma * Sigma);
  out[5] = -dNth / (2 * Sigma) + (N * dSth) / (2 * Sigma * Sigma);
}

/** H = ½ g^μν p_μ p_ν; zero on light rays. */
export function hamiltonian(h      , pt        , pp        , y                   )         {
  const g = inverseMetric(h, y[1], y[2]);
  const p = [pt, y[4], y[5], pp];
  let H = 0;
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) H += g[i][j] * p[i] * p[j];
  return H / 2;
}

/** Zero-angular-momentum observer at (r, θ): 4-velocity and orthonormal spatial legs, all contravariant. */
export function zamo(h      , r        , th        ) {
  const g = metric(h, r, th);
  const gi = inverseMetric(h, r, th);
  if (!(gi[0][0] < 0)) return null; // beyond a horizon: no ZAMO
  const alpha = Math.sqrt(-1 / gi[0][0]);
  const omega = -g[0][3] / g[3][3];
  const u = [1 / alpha, 0, 0, omega / alpha];
  const er = [0, 1 / Math.sqrt(g[1][1]), 0, 0];
  const eth = [0, 0, 1 / Math.sqrt(g[2][2]), 0];
  const eph = [0, 0, 0, 1 / Math.sqrt(g[3][3])];
  return { alpha, omega, u, er, eth, eph, g };
}

/**
 * Start a ray backwards from a ZAMO camera at (r, θ, φ): the pixel sees light arriving from the
 * local unit direction n = (n_r, n_θ, n_φ) (outward, south, east). The traced tangent is
 * k = −u + n (past-directed), so k·u = 1 and the redshift to an emitter with velocity v is 1/(k·v).
 */
export function launch(h      , r        , th        , phi        , n                          , poleSnap = POLE_SNAP) {
  const z = zamo(h, r, th);
  if (!z) return null;
  let [nr, nth, nph] = n;
  // Θ(θ) = Δθ p_θ² + Ξ²T²/(Δθ sin²θ) is a constant of motion, so the ray's closest approach to
  // the axis is sin θ_min ≈ Ξ|p_φ|/√Θ. Rays passing closer than poleSnap are traced with p_φ = 0
  // (straight over the pole): the swing round the axis is only a coordinate effect, and the
  // change of direction is below poleSnap radians.
  if (nph !== 0 && poleSnap > 0) {
    const f = funcs(h, r, th);
    const sq = Math.sqrt(z.g[3][3]);
    const pp = nph * sq, pth = nth * Math.sqrt(z.g[2][2]);
    const pt = z.alpha + (nph * z.g[0][3]) / sq;
    const T = h.a * f.s * f.s * pt + pp;
    const Theta = f.Dth * pth * pth + (f.Xi * f.Xi * T * T) / (f.Dth * f.s * f.s);
    if (f.Xi * Math.abs(pp) < poleSnap * Math.sqrt(Theta)) {
      const k = 1 / Math.hypot(nr, nth);
      nr *= k;
      nth *= k;
      nph = 0;
    }
  }
  // lowered: a ZAMO has u_φ = 0 and u_t = −α, so these are exact (rays in the meridian get p_φ = 0)
  const sq = Math.sqrt(z.g[3][3]);
  const pt = z.alpha + (nph * z.g[0][3]) / sq;
  const pp = nph * sq;
  return { pt, pp, y: [0, r, th, phi, nr * Math.sqrt(z.g[1][1]), nth * Math.sqrt(z.g[2][2])], zamo: z };
}

/**
 * A camera falling freely from rest far away with no angular momentum: E = 1, L = 0 and Carter's
 * Q = 0 (a "raindrop"). In Kerr–Newman it keeps θ fixed, and relative to the ZAMO there it moves
 * straight inward with γ = 1/α (its energy per unit mass in the ZAMO's frame is (E − ωL)/α).
 * Only for Λ = 0 (with Λ there is no "rest far away") and outside the outer horizon, where the
 * Boyer–Lindquist coordinates hold. u = dx^μ/dτ; v, γ and 1 − v (kept apart for precision near
 * the horizon) are its speed relative to the ZAMO.
 */
export function rainDrop(h      , r        , th        ) {
  if (h.Lambda !== 0) return null;
  const z = zamo(h, r, th);
  if (!z) return null;
  const { Sigma, Dr, s } = funcs(h, r, th);
  const a = h.a, A = r * r + a * a, W = 2 * h.M * r - h.Q * h.Q;
  if (!(W > 0) || !(Dr > 0)) return null;
  const u = [(A * A / Dr - a * a * s * s) / Sigma, -Math.sqrt(A * W) / Sigma, 0, (a * W) / (Dr * Sigma)];
  const v = Math.sqrt(Math.max(0, 1 - z.alpha * z.alpha));
  return { u, v, gamma: 1 / z.alpha, oneMinusV: (z.alpha * z.alpha) / (1 + v), zamo: z };
}

/**
 * A camera moving straight inward at speed v relative to the ZAMO sees light arriving from its own
 * local direction nCam = (n_r, n_θ, n_φ). Returns the direction n the ZAMO sees it from, and E,
 * the light's energy for the ZAMO per unit energy for the camera: E = γ(1 + v n_r). The play
 * shader does the same sums (1 + n_r and 1 − v kept apart for precision).
 */
export function aberrateInward(nCam                          , v        , gamma        , oneMinusV = 1 - v) {
  const [x, y, zc] = nCam;
  const onePlusX = x < -0.5 ? (y * y + zc * zc) / (1 - x) : 1 + x;
  const E = gamma * (oneMinusV + v * onePlusX);
  const nx = (gamma * (onePlusX - oneMinusV)) / E, ny = y / E, nz = zc / E;
  const k = 1 / Math.hypot(nx, ny, nz);
  return { n: [nx * k, ny * k, nz * k]                            , E };
}

/** rays passing closer than this (sin θ) to the spin axis are traced over the pole */
export const POLE_SNAP = 1e-3;

                           
                
                         
             
                                                  
            
            
 

/** Derivatives of the equatorial metric functions with respect to r, Ξ² r² stripped off: [g_tt', g_tφ', g_φφ']. */
function equatorialSlopes(h      , r        ) {
  const a = h.a;
  const D = funcs(h, r, Math.PI / 2).Dr;
  const Dp = dDr(h, r);
  const A = a * a - D, Ap = -Dp;
  const B = a * (D - r * r - a * a), Bp = a * (Dp - 2 * r);
  const C = (r * r + a * a) ** 2 - D * a * a, Cp = 4 * r * (r * r + a * a) - Dp * a * a;
  // d/dr (X / r²) ∝ X' r − 2X
  return [Ap * r - 2 * A, Bp * r - 2 * B, Cp * r - 2 * C];
}

/** Circular equatorial geodesic at r going round in the +φ sense (prograde for a > 0), or null. */
export function circular(h      , r        )                  {
  const [A, B, C] = equatorialSlopes(h, r);
  const disc = B * B - A * C;
  if (disc < 0 || C === 0) return null;
  const w1 = (-B + Math.sqrt(disc)) / C, w2 = (-B - Math.sqrt(disc)) / C;
  const Omega = Math.max(w1, w2);
  const g = metric(h, r, Math.PI / 2);
  const norm = -(g[0][0] + 2 * Omega * g[0][3] + Omega * Omega * g[3][3]);
  if (!(norm > 0)) return null;
  const ut = 1 / Math.sqrt(norm);
  return { Omega, ut, E: -(g[0][0] + Omega * g[0][3]) * ut, L: (g[0][3] + Omega * g[3][3]) * ut };
}

/** Radius of the circular photon orbit in the +φ sense (where the circular orbits stop being timelike). */
export function photonOrbit(h      )                {
  const H = horizons(h);
  const lo0 = H.outer ?? 1e-6 * Math.abs(h.M);
  const hi0 = (H.cosmo ?? 1e9 * h.M) * 0.999;
  // scan outward from the horizon for the first radius with a timelike circular orbit
  let lo = lo0 * 1.000001, hi = NaN;
  for (let r = lo; r < hi0; r *= 1.02) {
    if (circular(h, r)) { hi = r; break; }
    lo = r;
  }
  if (!Number.isFinite(hi)) return null;
  for (let i = 0; i < 200 && hi - lo > 1e-14 * hi; i++) {
    const m = (lo + hi) / 2;
    if (circular(h, m)) hi = m; else lo = m;
  }
  return hi;
}

/** Innermost stable circular orbit in the +φ sense: the minimum of E(r) on circular orbits. */
export function isco(h      )                {
  const rp = photonOrbit(h);
  if (rp === null) return null;
  const top = Math.min(1e4 * Math.abs(h.M), (horizons(h).cosmo ?? Infinity) * 0.99);
  const E = (r        ) => circular(h, r)?.E ?? Infinity;
  let prev = E(rp * 1.0001), r = rp * 1.0001;
  for (let x = r * 1.01; x < top; x *= 1.01) {
    const e = E(x);
    // circular orbits end (e.g. Λ's push beats gravity) before E turns up: none is stable
    if (e === Infinity) return null;
    if (e > prev) {
      // minimum between x/1.0201 and x: golden-section
      let lo = x / 1.0201, hi = x;
      const g = (Math.sqrt(5) - 1) / 2;
      let c = hi - g * (hi - lo), d = lo + g * (hi - lo);
      for (let i = 0; i < 200 && hi - lo > 1e-12 * hi; i++) {
        if (E(c) < E(d)) hi = d; else lo = c;
        c = hi - g * (hi - lo);
        d = lo + g * (hi - lo);
      }
      return (lo + hi) / 2;
    }
    prev = e;
    r = x;
  }
  return null;
}

/** Kerr (Q = Λ = 0) closed forms, for the tests and for display. */
export const kerrClosed = {
  /** Bardeen, Press & Teukolsky 1972; a > 0 prograde, a < 0 retrograde (orbit in +φ) */
  isco(M        , a        ) {
    const chi = a / M;
    const z1 = 1 + Math.cbrt(1 - chi * chi) * (Math.cbrt(1 + chi) + Math.cbrt(1 - chi));
    const z2 = Math.sqrt(3 * chi * chi + z1 * z1);
    return M * (3 + z2 - Math.sign(chi || 1) * Math.sqrt((3 - z1) * (3 + z1 + 2 * z2)));
  },
  photonOrbit(M        , a        ) {
    return 2 * M * (1 + Math.cos((2 / 3) * Math.acos(-a / M)));
  },
  /** critical equatorial impact parameter |L/E| of rays going round in the +φ sense */
  criticalB(M        , a        ) {
    return -a + 6 * M * Math.cos((1 / 3) * Math.acos(-a / M));
  },
};

                                                              

                               
                                      
               
                    
                      
                   
                        
                 
                                                                    
                                       
 

                            
                       
                
              
             
             
                                                                                                          
                                 
                    
 

const scratch = Array.from({ length: 5 }, () => new Float64Array(6));

/** RK4 along the ray with an adaptive step; the shader runs the same loop in float32. */
export function traceRay(h      , pt        , pp        , y0          , opts               = {})            {
  const H = horizons(h);
  const eta = opts.eta ?? 0.02;
  const maxSteps = opts.maxSteps ?? 20000;
  const M = Math.abs(h.M) || 1;
  const rEsc = Math.min(opts.rEscape ?? 1000 * M, (H.cosmo ?? Infinity) * 0.95);
  const rCap = H.outer !== null ? H.outer * (1 + 1e-3) + 1e-4 * M : 0;
  const y = Float64Array.from(y0);
  const [k1, k2, k3, k4, tmp] = scratch;
  const path                         = opts.path ? [Array.from(y)] : undefined;
  let steps = 0;
  for (; steps < maxSteps; steps++) {
    const r = y[1];
    if (H.outer !== null && r < rCap) return { end: 'horizon', steps, y: Array.from(y), pt, pp, path };
    if (H.outer === null && funcs(h, r, y[2]).Sigma < 1e-4 * M * M) return { end: 'singular', steps, y: Array.from(y), pt, pp, path };
    rayDerivs(h, pt, pp, y, k1);
    if (r > rEsc && k1[1] > 0) {
      const { s, c } = funcs(h, r, y[2]);
      const cp = Math.cos(y[3]), sp = Math.sin(y[3]);
      const vr = k1[1], vth = r * k1[2], vph = r * s * k1[3];
      const dx = vr * s * cp + vth * c * cp - vph * sp;
      const dy = vr * s * sp + vth * c * sp + vph * cp;
      const dz = vr * c - vth * s;
      const l = Math.hypot(dx, dy, dz);
      return { end: 'sky', steps, y: Array.from(y), pt, pp, dir: [dx / l, dy / l, dz / l], path };
    }
    // step: a fixed fraction of the distance to the horizon (or of r) and of a radian of angle
    const dist = H.outer !== null ? Math.max(r - H.outer, 1e-3 * M) : Math.max(r, 1e-3 * M);
    const distC = H.cosmo !== null ? Math.max(H.cosmo - r, 1e-3 * M) : Infinity;
    // near the axis a ray with p_φ ≠ 0 meets a narrow centrifugal barrier: shrink the θ step there
    const sAbs = Math.abs(Math.sin(y[2]));
    const pole = pp !== 0 ? Math.max(1, 0.2 / Math.max(sAbs, POLE_SNAP)) : 1;
    // …and φ, which swings by ~π while passing the axis
    const rate = Math.abs(k1[1]) / Math.min(dist, r, distC) + Math.abs(k1[2]) * pole + Math.abs(k1[3]) * (pp !== 0 ? Math.max(sAbs, 0.2) : sAbs) + 1e-12;
    const dl = eta / rate;
    for (let i = 0; i < 6; i++) tmp[i] = y[i] + 0.5 * dl * k1[i];
    rayDerivs(h, pt, pp, tmp, k2);
    for (let i = 0; i < 6; i++) tmp[i] = y[i] + 0.5 * dl * k2[i];
    rayDerivs(h, pt, pp, tmp, k3);
    for (let i = 0; i < 6; i++) tmp[i] = y[i] + dl * k3[i];
    rayDerivs(h, pt, pp, tmp, k4);
    const c0 = Math.cos(y[2]);
    for (let i = 0; i < 6; i++) tmp[i] = y[i] + (dl / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
    const c1 = Math.cos(tmp[2]);
    // the equator is cos θ = 0 (θ may run past a pole: (−θ, φ + π) is the same point)
    if (opts.disk && c0 * c1 < 0) {
      const f = c0 / (c0 - c1);
      const rx = y[1] + f * (tmp[1] - y[1]);
      if (rx >= opts.disk.rIn && rx <= opts.disk.rOut) {
        for (let i = 0; i < 6; i++) y[i] = y[i] + f * (tmp[i] - y[i]);
        return { end: 'disk', steps: steps + 1, y: Array.from(y), pt, pp, path };
      }
    }
    y.set(tmp);
    if (path) path.push(Array.from(y));
  }
  return { end: 'steps', steps, y: Array.from(y), pt, pp, path };
}

/** Redshift factor g = ν_seen / ν_emitted for gas on the +φ circular orbit through the ray's end (traced with k·u_cam = 1). */
export function diskRedshift(h      , ray           )                {
  const c = circular(h, ray.y[1]);
  if (!c) return null;
  return 1 / (c.ut * (ray.pt + c.Omega * ray.pp));
}

// ------------------------------------------------------------------ observers, particles and photons in the scene

/**
 * An observer on the +φ circular equatorial geodesic at r: its speed relative to the ZAMO there,
 * v = (Ω − ω)√g_φφ / α (along +φ), and γ = α u^t. null where there is no timelike circular orbit.
 */
export function orbiter(h      , r        ) {
  const c = circular(h, r);
  const z = zamo(h, r, Math.PI / 2);
  if (!c || !z) return null;
  const v = ((c.Omega - z.omega) * Math.sqrt(z.g[3][3])) / z.alpha;
  return { v, gamma: z.alpha * c.ut, circ: c, zamo: z };
}

/**
 * A camera moving with velocity beta = (β_r, β_θ, β_φ) relative to the ZAMO sees light arriving
 * from its own local direction nCam. Returns the direction n the ZAMO sees it from and E, the
 * light's energy for the ZAMO per unit energy for the camera: E = γ(1 − β·n). (For a straight
 * inward β this is aberrateInward; that one keeps 1 − v apart for speeds near c.)
 */
export function aberrate(nCam                          , beta                          ) {
  const b2 = beta[0] ** 2 + beta[1] ** 2 + beta[2] ** 2;
  if (b2 === 0) return { n: [...nCam]                            , E: 1 };
  const gamma = 1 / Math.sqrt(1 - b2), b = Math.sqrt(b2);
  const bh = beta.map((x) => x / b);
  const nb = nCam[0] * bh[0] + nCam[1] * bh[1] + nCam[2] * bh[2];
  const E = gamma * (1 - b * nb);
  const n = [0, 1, 2].map((i) => (nCam[i] + (gamma - 1) * nb * bh[i] - gamma * beta[i]) / E);
  const k = 1 / Math.hypot(n[0], n[1], n[2]);
  return { n: [n[0] * k, n[1] * k, n[2] * k]                            , E };
}

                           
                               
             
             
                               
              
                                                                                     
              
                                       
              
                                                   
 

/**
 * Start a test particle (speed < 1) or a light ray (speed = 1) at (r, θ, φ), moving with
 * speed × dir relative to the ZAMO there (dir: unit vector, components outward, south, east).
 * Future-directed, so p_t < 0. null inside a horizon (no ZAMO) or for speed ≥ 1 with mass.
 */
export function launchGeodesic(h      , r        , th        , phi        , dir                          , speed        )                  {
  const z = zamo(h, r, th);
  if (!z) return null;
  const light = speed >= 1;
  const l = Math.hypot(dir[0], dir[1], dir[2]);
  const d = l > 0 ? dir.map((x) => x / l) : [0, 0, 0];
  if (light && l === 0) return null;
  const gamma = light ? 1 : 1 / Math.sqrt(1 - speed * speed);
  const gv = light ? 1 : gamma * speed;
  const g = z.g;
  // k = γ e₀ + γv d (light: e₀ + d)
  const ut = gamma / z.alpha;
  const ur = (gv * d[0]) / Math.sqrt(g[1][1]);
  const uth = (gv * d[1]) / Math.sqrt(g[2][2]);
  const uph = (gamma * z.omega) / z.alpha + (gv * d[2]) / Math.sqrt(g[3][3]);
  return {
    pt: g[0][0] * ut + g[0][3] * uph,
    pp: g[0][3] * ut + g[3][3] * uph,
    y: [0, r, th, phi, g[1][1] * ur, g[2][2] * uth],
    mass: light ? 0 : 1,
    tau: 0,
    end: 'free',
  };
}

const gs = Array.from({ length: 5 }, () => new Float64Array(6));

/**
 * Move a geodesic on by dtFar of far-away time t (RK4 on Carter's Hamiltonian, adaptive in the
 * affine parameter). Stops at the horizon, past rEscape, or at a naked singularity's ring.
 * maxSteps bounds the work per call (the rest is left for the next call).
 */
export function advanceGeodesic(h      , gd          , dtFar        , opts                                                        = {}) {
  if (gd.end !== 'free' || !(dtFar > 0)) return gd;
  const H = horizons(h);
  const M = Math.abs(h.M) || 1;
  const eta = opts.eta ?? 0.01;
  const rEsc = Math.min(opts.rEscape ?? 1e4 * M, (H.cosmo ?? Infinity) * 0.999);
  const rCap = H.outer !== null ? H.outer * (1 + 1e-3) + 1e-4 * M : 0;
  const y = Float64Array.from(gd.y);
  const [k1, k2, k3, k4, tmp] = gs;
  const tEnd = y[0] + dtFar;
  const maxSteps = opts.maxSteps ?? 4000;
  for (let n = 0; n < maxSteps && y[0] < tEnd; n++) {
    const r = y[1];
    if (H.outer !== null && r < rCap) { gd.end = 'horizon'; break; }
    if (H.outer === null && funcs(h, r, y[2]).Sigma < 1e-4 * M * M) { gd.end = 'singular'; break; }
    if (r > rEsc) { gd.end = 'escaped'; break; }
    rayDerivs(h, gd.pt, gd.pp, y, k1);
    const dist = H.outer !== null ? Math.max(r - H.outer, 1e-3 * M) : Math.max(r, 1e-3 * M);
    const distC = H.cosmo !== null ? Math.max(H.cosmo - r, 1e-3 * M) : Infinity;
    const sAbs = Math.abs(Math.sin(y[2]));
    // a fraction of the distance to the horizon, of a radian, and of the orbit's own scale
    const rate = Math.abs(k1[1]) / Math.min(dist, r, distC) + Math.abs(k1[2]) + Math.abs(k1[3]) * Math.max(sAbs, 0.2) + k1[0] / Math.max(r, M) * 0.02 + 1e-12;
    let dl = eta / rate;
    // land on tEnd (dt/dλ > 0 outside the horizon for a future-directed geodesic)
    if (k1[0] > 0 && y[0] + dl * k1[0] > tEnd) dl = (tEnd - y[0]) / k1[0];
    for (let i = 0; i < 6; i++) tmp[i] = y[i] + 0.5 * dl * k1[i];
    rayDerivs(h, gd.pt, gd.pp, tmp, k2);
    for (let i = 0; i < 6; i++) tmp[i] = y[i] + 0.5 * dl * k2[i];
    rayDerivs(h, gd.pt, gd.pp, tmp, k3);
    for (let i = 0; i < 6; i++) tmp[i] = y[i] + dl * k3[i];
    rayDerivs(h, gd.pt, gd.pp, tmp, k4);
    for (let i = 0; i < 6; i++) y[i] += (dl / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
    if (gd.mass) gd.tau += dl;
  }
  gd.y = Array.from(y);
  return gd;
}

/** Velocity of a geodesic relative to the ZAMO where it is: speed and unit direction (outward, south, east). */
export function zamoVelocity(h      , gd          ) {
  const z = zamo(h, gd.y[1], gd.y[2]);
  if (!z) return null;
  const gi = inverseMetric(h, gd.y[1], gd.y[2]);
  const p = [gd.pt, gd.y[4], gd.y[5], gd.pp];
  const up = [0, 1, 2, 3].map((m) => gi[m][0] * p[0] + gi[m][1] * p[1] + gi[m][2] * p[2] + gi[m][3] * p[3]);
  // energy in the ZAMO frame and the spatial components on its legs
  const E = up[0] * z.alpha;
  const vr = (up[1] * Math.sqrt(z.g[1][1])) / E;
  const vth = (up[2] * Math.sqrt(z.g[2][2])) / E;
  const vph = ((up[3] - z.omega * up[0]) * Math.sqrt(z.g[3][3])) / E;
  const v = Math.hypot(vr, vth, vph);
  return { v, dir: v > 0 ? [vr / v, vth / v, vph / v] : [0, 0, 0], E };
}

// ------------------------------------------------------------------ through the horizon: ingoing coordinates
// Boyer–Lindquist t and φ run off to infinity at every horizon. Ingoing coordinates
//   dv = dt + Ξ(r²+a²)/Δr dr,   dφ̃ = dφ + Ξa/Δr dr   (r and θ unchanged)
// follow light falling in, and in them the metric is regular at every horizon. The momenta are
// p_v = p_t, p_φ̃ = p_φ and p̃_r = p_r − ΞP/Δr, so the Hamiltonian becomes
//   2Σ H = Δr p̃_r² + 2ΞP p̃_r + Δθ p_θ² + Ξ²T²/(Δθ sin²θ),   P = (r²+a²)p_v + a p_φ,  T = a sin²θ p_v + p_φ
// with nothing divided by Δr. A camera falling through the horizon, and light traced back from a
// camera inside the hole, integrate straight through r₊. (Rays aimed back at a white-hole horizon,
// which these coordinates do not cover, are the shadow, as before.)

/** g^μν in ingoing coordinates (v, r, θ, φ̃). */
export function inverseMetricIn(h      , r        , th        )             {
  const { Sigma, Dr, Dth, Xi, s } = funcs(h, r, th);
  const a = h.a, s2 = Math.max(s * s, 1e-300), A = r * r + a * a, X2 = Xi * Xi;
  const vv = (X2 * a * a * s2) / (Dth * Sigma), vp = (X2 * a) / (Dth * Sigma), pp = X2 / (Dth * s2 * Sigma);
  const vr = (Xi * A) / Sigma, rp = (Xi * a) / Sigma;
  return [
    [vv, vr, 0, vp],
    [vr, Dr / Sigma, 0, rp],
    [0, 0, Dth / Sigma, 0],
    [vp, rp, 0, pp],
  ];
}

/** g_μν in ingoing coordinates: the inverse of inverseMetricIn (θ decouples; the rest is a 3 × 3 block). */
export function metricIn(h      , r        , th        )             {
  const gi = inverseMetricIn(h, r, th);
  const idx = [0, 1, 3];
  const m = idx.map((i) => idx.map((j) => gi[i][j]));
  const det = m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const cof = (i        , j        ) => {
    const rr = [0, 1, 2].filter((x) => x !== i), cc = [0, 1, 2].filter((x) => x !== j);
    const d = m[rr[0]][cc[0]] * m[rr[1]][cc[1]] - m[rr[0]][cc[1]] * m[rr[1]][cc[0]];
    return ((i + j) % 2 ? -d : d) / det;
  };
  const g = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
  idx.forEach((I, i) => idx.forEach((J, j) => { g[I][J] = cof(j, i); }));
  g[2][2] = 1 / gi[2][2];
  return g;
}

/** y = [v, r, θ, φ̃, p̃_r, p_θ]; p_v and p_φ conserved. Hamilton's equations of the ingoing H (light or particles). */
export function rayDerivsIn(h      , pv        , pp        , y                   , out                         )       {
  const r = y[1], th = y[2], pr = y[4], pth = y[5];
  const a = h.a, L = h.Lambda;
  const { Sigma, Dr, Dth, Xi, s, c } = funcs(h, r, th);
  const X2 = Xi * Xi, A = r * r + a * a;
  const s2 = Math.max(s * s, 1e-300);
  const P = A * pv + a * pp;
  const T = a * s2 * pv + pp;
  const D = Dth * s2;
  const N = Dr * pr * pr + 2 * Xi * P * pr + Dth * pth * pth + (X2 * T * T) / D;
  out[0] = (Xi * A * pr + (X2 * a * T) / Dth) / Sigma;
  out[1] = (Dr * pr + Xi * P) / Sigma;
  out[2] = (Dth * pth) / Sigma;
  out[3] = (Xi * a * pr + (X2 * T) / D) / Sigma;
  const dNr = dDr(h, r) * pr * pr + 4 * Xi * r * pv * pr;
  const dDth = (-2 * L * a * a * c * s) / 3;
  const dD = dDth * s2 + 2 * Dth * s * c;
  const dT = 2 * a * s * c * pv;
  const dNth = dDth * pth * pth + X2 * ((2 * T * dT) / D - (T * T * dD) / (D * D));
  out[4] = -dNr / (2 * Sigma) + (N * 2 * r) / (2 * Sigma * Sigma);
  out[5] = -dNth / (2 * Sigma) + (N * (-2 * a * a * c * s)) / (2 * Sigma * Sigma);
}

/** adaptive Simpson; maxDepth bounds the work (2^maxDepth evaluations at worst) */
function simpson(f                       , a        , b        , tol        , maxDepth = 22, depth = 0, fa = f(a), fb = f(b), fm = f((a + b) / 2))         {
  const m = (a + b) / 2, lm = (a + m) / 2, rm = (m + b) / 2;
  const flm = f(lm), frm = f(rm);
  const whole = ((b - a) / 6) * (fa + 4 * fm + fb);
  const left = ((m - a) / 6) * (fa + 4 * flm + fm), right = ((b - m) / 6) * (fm + 4 * frm + fb);
  if (depth >= maxDepth || Math.abs(left + right - whole) < 15 * tol) return left + right + (left + right - whole) / 15;
  return simpson(f, a, m, tol / 2, maxDepth, depth + 1, fa, fm, flm) + simpson(f, m, b, tol / 2, maxDepth, depth + 1, fm, fb, frm);
}

/**
 * φ̃ − φ at r, outside every horizon: Ξa ∫ dr/Δr, counted from infinity (Λ ≤ 0) or from midway
 * between the event and cosmological horizons (Λ > 0). Only differences matter: a camera at
 * (r_c, φ_c) sits at φ̃_c = φ_c + phiShift(r_c), and a ray leaving at r_e, φ̃_e points at the sky
 * azimuth φ̃_e − phiShift(r_e).
 */
export function phiShift(h      , r        )         {
  if (h.a === 0) return 0;
  const Xi = 1 + (h.Lambda * h.a * h.a) / 3;
  const H = horizons(h);
  // exact: Δr is a polynomial (degree 2 without Λ, 4 with), so ∫dr/Δr = Σ ln(r − rᵢ)/Δr′(rᵢ) over its
  // roots (real or complex). Numerical quadrature here took seconds a call just outside a horizon,
  // where 1/Δr has its pole, and froze the page as a falling camera reached it.
  const F = deltaPrimitive(h);
  if (F) {
    if (h.Lambda > 0 && H.cosmo !== null) {
      const r0 = H.outer !== null ? (H.outer + H.cosmo) / 2 : H.cosmo / 2;
      return Xi * h.a * (F(r) - F(r0));
    }
    // −Ξa ∫_r^∞ = Ξa (F(r) − F(∞)), and F(∞) = 0: the residues sum to zero, so the logarithms cancel far away
    return Xi * h.a * F(r);
  }
  // (nearly) a double root, an extremal hole: quadrature, with a bounded tolerance
  const Dr = (x        ) => funcs(h, x, Math.PI / 2).Dr;
  if (h.Lambda > 0 && H.cosmo !== null) {
    const r0 = H.outer !== null ? (H.outer + H.cosmo) / 2 : H.cosmo / 2;
    return Xi * h.a * simpson((x) => 1 / Dr(x), r0, r, 1e-9, 22);
  }
  // ∫_r^∞ dr/Δr = ∫_0^{1/r} du / (Δr u²), and Δr u² → 1 (Λ = 0) or ∞ (Λ < 0) as u → 0
  const g = (u        ) => (u === 0 ? (h.Lambda === 0 ? 1 : 0) : 1 / (Dr(1 / u) * u * u));
  return -Xi * h.a * simpson(g, 0, 1 / r, 1e-9, 22);
}

/**
 * A primitive of 1/Δr (Δr at the equator: −Λ/3 r⁴ + (1 − Λa²/3) r² − 2Mr + a² + Q²) by partial
 * fractions over its roots: F(r) = Re Σ ln(r − rᵢ)/Δr′(rᵢ) (ln|r − rᵢ| for a real root). null when
 * two roots (nearly) coincide, where the fractions lose their precision.
 */
const primCache = new Map                                        ();
function deltaPrimitive(h      )                                 {
  const key = `${h.M},${h.a},${h.Q},${h.Lambda}`;
  if (primCache.has(key)) return primCache.get(key) ;
  const { M, a, Q, Lambda: L } = h;
  const M0 = Math.abs(M) || 1;
  // coefficients, highest power first
  const co = L === 0 ? [1, -2 * M, a * a + Q * Q] : [-L / 3, 0, 1 - (L * a * a) / 3, -2 * M, a * a + Q * Q];
  const roots = rootsOf(co);
  let F                                 = null;
  // residues 1/Δr′(rᵢ) = 1/(lead · Π (rᵢ − rⱼ))
  const res                     = [];
  let ok = true;
  for (let i = 0; i < roots.length; i++) {
    let pr = co[0], pi = 0;
    for (let j = 0; j < roots.length; j++) {
      if (j === i) continue;
      const dr = roots[i][0] - roots[j][0], di = roots[i][1] - roots[j][1];
      if (Math.hypot(dr, di) < 1e-4 * M0) ok = false;
      [pr, pi] = [pr * dr - pi * di, pr * di + pi * dr];
    }
    const m2 = pr * pr + pi * pi;
    res.push([pr / m2, -pi / m2]);
  }
  if (ok) {
    F = (r        ) => {
      let s = 0;
      for (let i = 0; i < roots.length; i++) {
        const xr = r - roots[i][0], xi = -roots[i][1];
        const lr = Math.log(Math.hypot(xr, xi)), li = Math.abs(xi) < 1e-14 * M0 ? 0 : Math.atan2(xi, xr);
        s += res[i][0] * lr - res[i][1] * li;
      }
      return s;
    };
  }
  if (primCache.size > 64) primCache.clear();
  primCache.set(key, F);
  return F;
}

/** All roots of a real polynomial (coefficients highest first) as [re, im]: Durand–Kerner, then Newton polish. */
function rootsOf(co          )                     {
  const n = co.length - 1;
  const c = co.map((x) => x / co[0]);
  const ev = (zr        , zi        ) => {
    let pr = 1, pi = 0;
    for (let k = 1; k <= n; k++) [pr, pi] = [pr * zr - pi * zi + c[k], pr * zi + pi * zr];
    return [pr, pi];
  };
  const R = 1 + Math.max(...c.slice(1).map(Math.abs));
  let z                     = Array.from({ length: n }, (_, k) => [R * 0.9 * Math.cos(0.4 + (2 * Math.PI * k) / n), R * 0.9 * Math.sin(0.4 + (2 * Math.PI * k) / n)]);
  for (let it = 0; it < 500; it++) {
    let moved = 0;
    const next = z.map((zi, i) => {
      const [fr, fi] = ev(zi[0], zi[1]);
      let dr = 1, di = 0;
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        const xr = zi[0] - z[j][0], xi = zi[1] - z[j][1];
        [dr, di] = [dr * xr - di * xi, dr * xi + di * xr];
      }
      const m2 = dr * dr + di * di || 1e-300;
      const qr = (fr * dr + fi * di) / m2, qi = (fi * dr - fr * di) / m2;
      moved = Math.max(moved, Math.hypot(qr, qi) / (1 + Math.hypot(zi[0], zi[1])));
      return [zi[0] - qr, zi[1] - qi]                    ;
    });
    z = next;
    if (moved < 1e-15) break;
  }
  // real roots come out with a tiny imaginary part: snap them to the axis
  return z.map(([re, im]) => (Math.abs(im) < 1e-9 * (1 + Math.abs(re)) ? [re, 0] : [re, im])                    );
}

/**
 * An orthonormal frame for a camera with 4-velocity u (contravariant, ingoing coordinates) at
 * (r, θ): e₃ along +φ, e₂ along +θ (south) and e₁ the rest (outward), each made orthogonal to u
 * and to the ones before (Gram–Schmidt). For the ZAMO this is the ZAMO's own frame; for a moving
 * camera it is that frame boosted to its velocity (up to a small rotation). It exists inside the
 * horizon too. Returned lowered, so a pixel looking along n (outward, south, east) traces the
 * past-directed k_μ = −u_μ + n₁e₁_μ + n₂e₂_μ + n₃e₃_μ, with k·u = 1.
 */
export function cameraFrameIn(h      , r        , th        , uIn          ) {
  const g = metricIn(h, r, th);
  const dot = (x          , y          ) => {
    let s = 0;
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) s += g[i][j] * x[i] * y[j];
    return s;
  };
  // renormalise (integration drift)
  const un = Math.sqrt(-dot(uIn, uIn));
  const u = uIn.map((x) => x / un);
  const along = (x          , e          , sign        ) => { const k = sign * dot(x, e); return x.map((xi, i) => xi - k * e[i]); };
  const unit = (x          ) => { const l = Math.sqrt(dot(x, x)); return x.map((xi) => xi / l); };
  // x + (x·u)u removes the part along u (u·u = −1)
  const e3 = unit(along([0, 0, 0, 1], u, -1));
  const e2 = unit(along(along([0, 0, 1, 0], u, -1), e3, 1));
  const e1 = unit(along(along(along([0, 1, 0, 0], u, -1), e3, 1), e2, 1));
  const lower = (x          ) => [0, 1, 2, 3].map((m) => g[m][0] * x[0] + g[m][1] * x[1] + g[m][2] * x[2] + g[m][3] * x[3]);
  return { u: lower(u), e1: lower(e1), e2: lower(e2), e3: lower(e3), up: { u, e1, e2, e3 } };
}

/** A geodesic in ingoing coordinates: y = [v, r, θ, φ̃, p̃_r, p_θ], p_v and p_φ conserved. */
                             
             
             
              
              
              
                                                  
 

/** A Boyer–Lindquist geodesic (outside the horizon) in ingoing coordinates; v starts at t. */
export function toIngoing(h      , gd          )             {
  const [t, r, th, ph, pr, pth] = gd.y;
  const { Dr, Xi } = funcs(h, r, th);
  const P = (r * r + h.a * h.a) * gd.pt + h.a * gd.pp;
  return { pv: gd.pt, pp: gd.pp, y: [t, r, th, ph + phiShift(h, r), pr - (Xi * P) / Dr, pth], mass: gd.mass, tau: gd.tau, end: 'free' };
}

/** Back to Boyer–Lindquist (outside the horizon only; null inside, where those coordinates do not reach). */
export function fromIngoing(h      , g            )                  {
  const [v, r, th, ph, pr, pth] = g.y;
  const { Dr, Xi } = funcs(h, r, th);
  if (!(Dr > 0) || !zamo(h, r, th)) return null;
  const P = (r * r + h.a * h.a) * g.pv + h.a * g.pp;
  return { pt: g.pv, pp: g.pp, y: [v, r, th, ph - phiShift(h, r), pr + (Xi * P) / Dr, pth], mass: g.mass, tau: g.tau, end: 'free' };
}

/** 4-velocity (contravariant, ingoing coordinates) of an ingoing geodesic. */
export function velocityIn(h      , g            )           {
  const gi = inverseMetricIn(h, g.y[1], g.y[2]);
  const p = [g.pv, g.y[4], g.y[5], g.pp];
  return [0, 1, 2, 3].map((m) => gi[m][0] * p[0] + gi[m][1] * p[1] + gi[m][2] * p[2] + gi[m][3] * p[3]);
}

const gsIn = Array.from({ length: 5 }, () => new Float64Array(6));

/**
 * Move a particle on by dTau of its own time, in ingoing coordinates: straight through the event
 * horizon. Ends: 'singular' (Σ below sigmaStop M², default 1e-6: r = 0 without spin, the ring with it), 'cauchy' (reaching the
 * inner horizon, where the exact solution is not trusted: light falling in behind piles up
 * infinitely blueshifted), 'escaped' (past rEscape, or nearly at the cosmological horizon).
 */
export function advanceProper(h      , g            , dTau        , opts                                                                            = {}) {
  if (g.end !== 'free' || !(dTau > 0)) return g;
  const H = horizons(h);
  const M = Math.abs(h.M) || 1;
  const eta = opts.eta ?? 0.01;
  const rEsc = Math.min(opts.rEscape ?? 1e4 * M, (H.cosmo ?? Infinity) * 0.999);
  const rIn = H.inner !== null && H.outer !== null ? H.inner * (1 + 1e-3) : -Infinity;
  const y = Float64Array.from(g.y);
  const [k1, k2, k3, k4, tmp] = gsIn;
  const tauEnd = g.tau + dTau;
  const maxSteps = opts.maxSteps ?? 20000;
  for (let n = 0; n < maxSteps && g.tau < tauEnd; n++) {
    const r = y[1];
    const f = funcs(h, r, y[2]);
    if (f.Sigma < (opts.sigmaStop ?? 1e-6) * M * M) { g.end = 'singular'; break; }
    if (r > rEsc) { g.end = 'escaped'; break; }
    rayDerivsIn(h, g.pv, g.pp, y, k1);
    if (r < rIn && k1[1] < 0) { g.end = 'cauchy'; break; }
    const distC = H.cosmo !== null ? Math.max(H.cosmo - r, 1e-3 * M) : Infinity;
    const scale = Math.max(Math.min(Math.sqrt(f.Sigma), distC), 1e-9 * M);
    const sAbs = Math.abs(f.s);
    const rate = Math.abs(k1[1]) / scale + Math.abs(k1[2]) + Math.abs(k1[3]) * Math.max(sAbs, 0.2) + 1 / Math.max(r, M) * 0.02 + 1e-12;
    const dl = Math.min(eta / rate, tauEnd - g.tau);
    for (let i = 0; i < 6; i++) tmp[i] = y[i] + 0.5 * dl * k1[i];
    rayDerivsIn(h, g.pv, g.pp, tmp, k2);
    for (let i = 0; i < 6; i++) tmp[i] = y[i] + 0.5 * dl * k2[i];
    rayDerivsIn(h, g.pv, g.pp, tmp, k3);
    for (let i = 0; i < 6; i++) tmp[i] = y[i] + dl * k3[i];
    rayDerivsIn(h, g.pv, g.pp, tmp, k4);
    for (let i = 0; i < 6; i++) y[i] += (dl / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
    g.tau += dl;
  }
  g.y = Array.from(y);
  return g;
}

/**
 * A light ray traced back from a camera in ingoing coordinates (the shader's loop, in float64):
 * k = the lowered past-directed momentum [k_v, k_r, k_θ, k_φ], pos = [v, r, θ, φ̃]. 'horizon':
 * it heads back into the horizon from outside (a white-hole horizon in these coordinates: the
 * shadow). For 'sky', dir is the direction of travel far away, as traceRay gives it.
 */
export function traceRayIn(h      , k          , pos          , opts               = {})            {
  const H = horizons(h);
  const eta = opts.eta ?? 0.02;
  const maxSteps = opts.maxSteps ?? 20000;
  const M = Math.abs(h.M) || 1;
  const rEsc = Math.min(opts.rEscape ?? 1000 * M, (H.cosmo ?? Infinity) * 0.95);
  const rCap = H.outer !== null ? H.outer * (1 + 1e-3) + 1e-4 * M : 0;
  const pt = k[0], pp = k[3];
  const y = Float64Array.from([pos[0], pos[1], pos[2], pos[3], k[1], k[2]]);
  const [k1, k2, k3, k4, tmp] = scratch;
  // from inside the hole, rays looking down creep back to the far branch of the horizon (towards
  // another universe, which a real hole replaces with the star that collapsed): p̃_r runs away
  const pBig = 1e3 * Math.max(1, Math.abs(k[0]), Math.abs(k[1]), Math.abs(k[2]));
  let steps = 0;
  for (; steps < maxSteps; steps++) {
    const r = y[1];
    rayDerivsIn(h, pt, pp, y, k1);
    if (H.outer !== null && r < rCap && k1[1] < 0) return { end: 'horizon', steps, y: Array.from(y), pt, pp };
    if (H.outer !== null && r < H.outer && !(Math.abs(y[4]) < pBig)) return { end: 'horizon', steps, y: Array.from(y), pt, pp };
    const f = funcs(h, r, y[2]);
    if (f.Sigma < 1e-4 * M * M) return { end: 'singular', steps, y: Array.from(y), pt, pp };
    if (r > rEsc && k1[1] > 0) {
      const { s, c, Dr, Xi } = f;
      const ph = y[3] - phiShift(h, r);
      const cp = Math.cos(ph), sp = Math.sin(ph);
      const vr = k1[1], vth = r * k1[2], vph = r * s * (k1[3] - ((Xi * h.a) / Dr) * k1[1]);
      const dx = vr * s * cp + vth * c * cp - vph * sp;
      const dy = vr * s * sp + vth * c * sp + vph * cp;
      const dz = vr * c - vth * s;
      const l = Math.hypot(dx, dy, dz);
      return { end: 'sky', steps, y: Array.from(y), pt, pp, dir: [dx / l, dy / l, dz / l] };
    }
    const dist = H.outer !== null && r > H.outer ? Math.max(r - H.outer, 1e-3 * M) : Math.max(r, 1e-3 * M);
    const distC = H.cosmo !== null ? Math.max(H.cosmo - r, 1e-3 * M) : Infinity;
    const sAbs = Math.abs(f.s);
    const pole = pp !== 0 ? Math.max(1, 0.2 / Math.max(sAbs, POLE_SNAP)) : 1;
    const rate = Math.abs(k1[1]) / Math.min(dist, r, distC) + Math.abs(k1[2]) * pole + Math.abs(k1[3]) * (pp !== 0 ? Math.max(sAbs, 0.2) : sAbs) + 1e-12;
    const dl = eta / rate;
    for (let i = 0; i < 6; i++) tmp[i] = y[i] + 0.5 * dl * k1[i];
    rayDerivsIn(h, pt, pp, tmp, k2);
    for (let i = 0; i < 6; i++) tmp[i] = y[i] + 0.5 * dl * k2[i];
    rayDerivsIn(h, pt, pp, tmp, k3);
    for (let i = 0; i < 6; i++) tmp[i] = y[i] + dl * k3[i];
    rayDerivsIn(h, pt, pp, tmp, k4);
    for (let i = 0; i < 6; i++) y[i] += (dl / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
  }
  return { end: 'steps', steps, y: Array.from(y), pt, pp };
}

/** The past-directed photon momentum for a pixel looking along n (outward, south, east) from a camera frame (cameraFrameIn). */
export function pixelMomentum(frame                                                           , n                          )           {
  return [0, 1, 2, 3].map((m) => -frame.u[m] + n[0] * frame.e1[m] + n[1] * frame.e2[m] + n[2] * frame.e3[m]);
}

/**
 * Tides on a small body falling (nearly) radially, from the Weyl scalar Ψ₂ = −M/ρ̄³ + Q²/(ρ̄³ρ)
 * (ρ = r + ia cos θ) plus the field's own stress and Λ: per unit length, in M⁻² (geometric units).
 * stretch: along r (d²ξ/dτ² = stretch·ξ); squeeze: across it (d²η/dτ² = −squeeze·η). Exact for
 * Schwarzschild (2M/r³, M/r³) and Reissner–Nordström (2M/r³ − 3Q²/r⁴, M/r³ − Q²/r⁴), for any
 * radial fall (boosts along r leave them unchanged); with spin, the principal-frame values.
 */
export function tides(h      , r        , th        )                                       {
  const c = Math.cos(th);
  const x = r, y = -h.a * c; // ρ̄ = r − ia cos θ
  // 1/ρ̄³
  const m2 = x * x + y * y;
  const ir = x / m2, ii = -y / m2; // 1/ρ̄
  const i2r = ir * ir - ii * ii, i2i = 2 * ir * ii;
  const i3r = i2r * ir - i2i * ii, i3i = i2r * ii + i2i * ir;
  // 1/ρ = conj(1/ρ̄)
  const jr = ir, ji = -ii;
  const pr = i3r * jr - i3i * ji; // Re(1/(ρ̄³ρ))
  const rePsi2 = -h.M * i3r + h.Q * h.Q * pr;
  const Sigma = m2;
  return {
    stretch: -2 * rePsi2 - (h.Q * h.Q) / (Sigma * Sigma) + h.Lambda / 3,
    squeeze: -rePsi2 - h.Lambda / 3,
  };
}
