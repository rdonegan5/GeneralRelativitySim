// Built from core/freefly.ts by scripts/build-core.mjs. Edit the .ts file, not this one.
// The free-flying camera of the sandbox (Stage B): its kinematics, what it sees, and its clock.
//
// A free camera is an observer with its own velocity v (|v| < c), so it is not the hovering (static)
// observer of the Play view. What it sees is set by special relativity and the weak-field GR of the
// bodies it flies past:
//   - aberration: a photon travelling in direction n (in the bodies' frame) is seen in direction n′ =
//     [n − γβ + (γ − 1)(n·β̂)β̂] / [γ(1 − n·β)] (β = v/c); stars bunch forward as the camera speeds up;
//   - Doppler: a photon's frequency ratio, seen/emitted, is γ(1 − n·β) (blueshift towards the source);
//   - clock: dτ/dt = √(1 + 2Φ/c² − v²/c²) with Φ = −Σ Gm/r, the weak-field potential of all bodies.
//     For one non-spinning mass at rest this is the exact Schwarzschild rate √(1 − rs/r); for many
//     bodies it is the 1PN (weak-field) value, labelled Approximate.
// Units: SI in and out. No DOM, no GL: the shader in src/fly-shader.js is the float32 twin of aberrate().

                          

const dot = (a    , b    )         => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a    )         => Math.hypot(a[0], a[1], a[2]);

/** Lorentz factor for a velocity β (a 3-vector, |β| < 1). */
export function gammaOf(beta    )         {
  const b2 = dot(beta, beta);
  if (b2 >= 1) throw new Error('speed must be below c');
  return 1 / Math.sqrt(1 - b2);
}

/** A photon's propagation direction n (unit, in the bodies' frame) as seen by an observer moving at β; returns a unit vector. */
export function aberrate(n    , beta    )     {
  const g = gammaOf(beta);
  const b = norm(beta);
  if (b === 0) return n.slice();
  const bh = beta.map((q) => q / b);
  const nb = dot(n, bh);
  const denom = g * (1 - dot(n, beta));
  const out = [0, 1, 2].map((k) => (n[k] - g * beta[k] + (g - 1) * nb * bh[k]) / denom);
  const l = norm(out);
  return out.map((q) => q / l);
}

/** The frequency ratio seen/emitted for a photon of propagation direction n (bodies' frame) at an observer moving at β. */
export function dopplerRatio(n    , beta    )         {
  return gammaOf(beta) * (1 - dot(n, beta));
}

/** A mass for the clock sum: its mass (kg) and position (m). */
                            
            
        
 

/** dτ/dt of an observer at p moving at v, in the weak-field potential of the bodies (see the header). */
export function clockRate(bodies             , p    , v    , G        , c        )         {
  let phi = 0;
  for (const b of bodies) {
    if (b.m === 0) continue;
    const r = Math.hypot(p[0] - b.x[0], p[1] - b.x[1], p[2] - b.x[2]);
    if (r > 0) phi -= (G * b.m) / r;
  }
  const v2 = dot(v, v);
  return Math.sqrt(Math.max(0, 1 + (2 * phi) / (c * c) - v2 / (c * c)));
}

                           
        
        
 

/**
 * One step of the free camera: its velocity moves towards the wanted velocity `wish` at most `accel`
 * per second, and never reaches c (it is capped at `vmax` = 0.95 c). Position follows the velocity.
 */
export function flyStep(s          , wish    , dt        , accel        , c        , vmax = 0.95 * c)           {
  const dv = [0, 1, 2].map((k) => wish[k] - s.v[k]);
  const dl = norm(dv);
  const step = Math.min(dl, accel * dt);
  let v = dl > 0 ? s.v.map((q, k) => q + (dv[k] / dl) * step) : s.v.slice();
  const vl = norm(v);
  if (vl > vmax) v = v.map((q) => (q * vmax) / vl);
  return { x: [0, 1, 2].map((k) => s.x[k] + v[k] * dt), v };
}
