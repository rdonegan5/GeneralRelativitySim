// Built from core/binarylens.ts by scripts/build-core.mjs. Edit the .ts file, not this one.
// Light around two black holes, APPROXIMATE (there is no exact metric for a binary).
//
// Each hole bends a ray by its own exact Schwarzschild law, written for a straight-line parameter
// (Binet's equation u'' + u = 3Mu² in vector form): x'' = −3M h² (x − x_i)/|x − x_i|⁵ with
// h = |(x − x_i) × x'|; the two pulls are added. With one hole (or the other far away) that is
// the exact Schwarzschild light path, the same equation as the classic view's tracer
// (physics.js tracePhoton, in units rs = 1). Far from both it is the weak-field superposition,
// 4M₁/b₁ + 4M₂/b₂. Where both holes bend strongly at once (between them, and the shared photon
// rings) it is a model, not a solution of Einstein's equations. The holes do not move while a ray
// crosses the system (quasi-static), and the camera is a static observer in the summed potential.
// Units: total mass M = M₁ + M₂ = 1, G = c = 1. src/play-binary-shader.js is the float32 twin.

                           
              
            
 

                              
                               
            
                       
            
                            
                
 

/** The two holes of a circular binary in the z = 0 plane, centre of mass at the origin, total mass 1. */
export function binaryHoles(s             )             {
  const M1 = 1 / (1 + s.q), M2 = s.q / (1 + s.q);
  const c = Math.cos(s.phase), sn = Math.sin(s.phase);
  return [
    { M: M1, x: [-M2 * s.d * c, -M2 * s.d * sn, 0] },
    { M: M2, x: [M1 * s.d * c, M1 * s.d * sn, 0] },
  ];
}

/** Angular speed of the circular binary at 1PN, harmonic coordinates (M = 1): ω² = (1/d³)[1 − (3 − η)/d] (Blanchet 2014, eq. 228). Without q: Kepler. */
export const binaryOmega = (d        , q         )         => {
  const kepler2 = 1 / (d * d * d);
  if (q === undefined) return Math.sqrt(kepler2);
  const eta = q / (1 + q) ** 2;
  return Math.sqrt(kepler2 * Math.max(0.05, 1 - (3 - eta) / d));
};

/** Peters: da/dt of a circular binary with total mass 1 and η = q/(1 + q)². */
export const binaryDadt = (q        , d        )         => (-(64 / 5) * (q / (1 + q) ** 2)) / (d * d * d);

/** Peters: time (M) for the separation to fall from d to dEnd. */
export const binaryMergeTime = (q        , d        , dEnd = 0)         => (d ** 4 - dEnd ** 4) / (4 * (64 / 5) * (q / (1 + q) ** 2));

/** The summed weak-field potential at p: 1 − 2ΣM_i/r_i (the static camera's lapse²) and the unit vector away from the pull. */
export function staticFrame(p          , holes            ) {
  let f = 1;
  const g = [0, 0, 0];
  for (const h of holes) {
    const d = [p[0] - h.x[0], p[1] - h.x[1], p[2] - h.x[2]];
    const r = Math.hypot(d[0], d[1], d[2]);
    f -= (2 * h.M) / r;
    for (let k = 0; k < 3; k++) g[k] += (h.M * d[k]) / r ** 3;
  }
  const gl = Math.hypot(g[0], g[1], g[2]) || 1;
  return { f, up: g.map((q) => q / gl) };
}

/** A direction seen by the static camera, turned into a coordinate direction (radial part scaled by √f, as cameraRayDir in physics.js). */
export function cameraDirTwo(p          , d          , holes            )           {
  const { f, up } = staticFrame(p, holes);
  const dr = d[0] * up[0] + d[1] * up[1] + d[2] * up[2];
  const s = Math.sqrt(Math.max(f, 0));
  const w = [0, 1, 2].map((k) => d[k] - up[k] * dr + up[k] * dr * s);
  const l = Math.hypot(w[0], w[1], w[2]);
  return w.map((q) => q / l);
}

/** Remaining bend from s to +∞ along a straight line, impact parameter b (Binet law, first order): (M/b)[2 − s(2s² + 3b²)/(s² + b²)^{3/2}]. */
export function tailBend(M        , s        , b        )         {
  return (M / b) * (2 - (s * (2 * s * s + 3 * b * b)) / (s * s + b * b) ** 1.5);
}

                                  
              
                   
                  
                  
                                                                                                         
                 
 

/** Trace a ray from pos along dir (coordinate direction) through the two holes. captured = index of the hole it fell into, or −1. */
export function traceTwoHoles(pos          , dir          , holes            , opts                           = {}) {
  const o                  = { eta: 0.02, maxSteps: 20000, minStep: 1e-3, maxStep: 50, escape: 0, ...opts };
  const R = o.escape || Math.max(1.02 * Math.hypot(pos[0], pos[1], pos[2]), 60);
  let p = pos.slice();
  const l0 = Math.hypot(dir[0], dir[1], dir[2]);
  let v = dir.map((q) => q / l0);
  let minR = Infinity;
  const acc = (q          , w          ) => {
    const a = [0, 0, 0];
    for (const h of holes) {
      if (h.M === 0) continue;
      const d = [q[0] - h.x[0], q[1] - h.x[1], q[2] - h.x[2]];
      const r = Math.max(Math.hypot(d[0], d[1], d[2]), 0.25 * h.M);
      const c = [d[1] * w[2] - d[2] * w[1], d[2] * w[0] - d[0] * w[2], d[0] * w[1] - d[1] * w[0]];
      const h2 = c[0] * c[0] + c[1] * c[1] + c[2] * c[2];
      const k = (-3 * h.M * h2) / r ** 5;
      for (let i = 0; i < 3; i++) a[i] += k * d[i];
    }
    return a;
  };
  for (let i = 0; i < o.maxSteps; i++) {
    for (let j = 0; j < holes.length; j++) {
      const h = holes[j];
      if (h.M === 0) continue;
      const r = Math.hypot(p[0] - h.x[0], p[1] - h.x[1], p[2] - h.x[2]);
      if (r < 2 * h.M) return { captured: j, dir: v, steps: i, minR };
      minR = Math.min(minR, r);
    }
    const r0 = Math.hypot(p[0], p[1], p[2]);
    if (r0 > R && p[0] * v[0] + p[1] * v[1] + p[2] * v[2] > 0) {
      const vl = Math.hypot(v[0], v[1], v[2]);
      let u = v.map((q) => q / vl);
      for (const h of holes) {
        if (h.M === 0) continue;
        const d = [p[0] - h.x[0], p[1] - h.x[1], p[2] - h.x[2]];
        const s = d[0] * u[0] + d[1] * u[1] + d[2] * u[2];
        const perp = [d[0] - u[0] * s, d[1] - u[1] * s, d[2] - u[2] * s];
        const b = Math.max(Math.hypot(perp[0], perp[1], perp[2]), 1e-9);
        const t = tailBend(h.M, s, b);
        u = u.map((q, k) => q - (perp[k] / b) * t);
      }
      const ul = Math.hypot(u[0], u[1], u[2]);
      return { captured: -1, dir: u.map((q) => q / ul), steps: i, minR };
    }
    // step ∝ the distance to the nearest hole (in its own rs), as the one-hole tracer
    let near = Infinity;
    for (const h of holes) if (h.M > 0) near = Math.min(near, Math.hypot(p[0] - h.x[0], p[1] - h.x[1], p[2] - h.x[2]));
    const dt = Math.min(Math.max(o.eta * near, o.minStep), o.maxStep);
    // velocity Verlet; the pull depends on v through h, so the half-step velocity is used for both
    const a0 = acc(p, v);
    const vh = v.map((q, k) => q + a0[k] * dt * 0.5);
    const pn = p.map((q, k) => q + vh[k] * dt);
    const a1 = acc(pn, vh);
    v = vh.map((q, k) => q + a1[k] * dt * 0.5);
    p = pn;
  }
  return { captured: -2, dir: v, steps: o.maxSteps, minR };
}
