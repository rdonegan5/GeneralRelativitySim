// Built from core/probes.ts by scripts/build-core.mjs. Edit the .ts file, not this one.
// Stage C, the geodesic side of the hybrid sandbox: a light probe near a black hole follows the exact
// Schwarzschild geodesic in that hole's frame, while heavy bodies move by the post-Newtonian engine
// (core/nbody.ts). This file has the geodesic and the two-way change of description; the engine does
// not switch to it yet (see the note in the Plan).
//
// Schwarzschild, c = 1 inside, lengths in metres: rs = 2GM/c², τ = proper time (metres), dots = d/dτ,
// T = c t (metres). The geodesic equations are the Christoffel form of
//   Ṫ̈ = −(rs/(r(r−rs))) Ṫ ṙ
//   r̈  = −(rs(r−rs)/(2r³)) Ṫ² + (rs/(2r(r−rs))) ṙ² + (r−rs) φ̇²
//   φ̈  = −(2/r) ṙ φ̇
// with the conserved energy E = (1 − rs/r) Ṫ and angular momentum L = r² φ̇, and the normalisation
// −(1 − rs/r) Ṫ² + ṙ²/(1 − rs/r) + r² φ̇² = −1.
//
// Motion stays in one plane through the hole: the state is (r, φ) in that plane with basis e₁ = x̂ and
// e₂ = L̂ × e₁. Converting from Cartesian (the engine's description) uses the same plane.
// Handover: the engine's radius is harmonic, r_h; Schwarzschild r = r_h + GM/c² (the 1PN coordinate
// shift). Used at the seam; the round trip is exact in both directions.

                          

const dot = (a    , b    )         => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a    , b    )     => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a    )         => Math.hypot(a[0], a[1], a[2]);

/** The geodesic state: T = ct, r, φ in the plane, and their proper-time derivatives. */
                      
            
            
              
             
             
               
 

/** Right-hand side of the Schwarzschild geodesic equations (see the header). */
export function geoRhs(s     , rs        )           {
  const { r, Td, rd, phid } = s;
  const f = r - rs;
  return [
    Td, // dT/dτ
    rd,
    phid,
    -(rs / (r * f)) * Td * rd,
    -((rs * f) / (2 * r * r * r)) * Td * Td + (rs / (2 * r * f)) * rd * rd + f * phid * phid,
    (-2 / r) * rd * phid,
  ];
}

/** Advance the geodesic by dτ with one RK4 step. */
export function geoStep(s     , rs        , dtau        )      {
  const pack = (q          )      => ({ T: q[0], r: q[1], phi: q[2], Td: q[3], rd: q[4], phid: q[5] });
  const y = [s.T, s.r, s.phi, s.Td, s.rd, s.phid];
  const add = (a          , b          , h        ) => a.map((q, i) => q + h * b[i]);
  const k1 = geoRhs(s, rs);
  const k2 = geoRhs(pack(add(y, k1, dtau / 2)), rs);
  const k3 = geoRhs(pack(add(y, k2, dtau / 2)), rs);
  const k4 = geoRhs(pack(add(y, k3, dtau)), rs);
  const out = y.map((q, i) => q + (dtau / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]));
  return pack(out);
}

/** E = (1 − rs/r) Ṫ and L = r² φ̇: the constants of motion. */
export function geoConstants(s     , rs        )                                         {
  const f = 1 - rs / s.r;
  const norm = -f * s.Td * s.Td + (s.rd * s.rd) / f + s.r * s.r * s.phid * s.phid;
  return { E: f * s.Td, L: s.r * s.r * s.phid, norm };
}

/**
 * From the engine's state about a hole of mass M (SI): relative position x (m) and velocity v (m/s).
 * Returns the geodesic state in the plane of the motion, its unit normal, and the in-plane basis.
 * The radius is shifted to Schwarzschild r = r_h + GM/c² (1PN harmonic-to-Schwarzschild, Approximate).
 */
export function toGeodesic(x    , v    , G        , M        , c        ) {
  const rs = (2 * G * M) / (c * c);
  const rh = norm(x);
  const n = x.map((q) => q / rh);
  const Lvec = cross(x, v);
  const Ll = norm(Lvec);
  if (Ll === 0) throw new Error('a radial fall has no plane of motion; give it some angular momentum');
  const normal = Lvec.map((q) => q / Ll);
  const e2 = cross(normal, n);
  const r = rh + (G * M) / (c * c);
  // dr/dT and dφ/dT from the velocity (u = v/c, with T = ct)
  const u = v.map((q) => q / c);
  const dr = dot(u, n);
  const dphi = dot(u, e2) / rh;
  const f = 1 - rs / r;
  const Td = 1 / Math.sqrt(f - (dr * dr) / f - r * r * dphi * dphi);
  if (!(Td > 0) || !Number.isFinite(Td)) throw new Error('speed too high for a bound or escaping geodesic here');
  return {
    rs,
    normal,
    e1: n,
    e2,
    state: { T: 0, r, phi: 0, Td, rd: dr * Td, phid: dphi * Td }       ,
  };
}

/** Back to the engine's description: relative position and velocity (SI), in the plane given by e1, e2. */
export function fromGeodesic(s     , rs        , G        , M        , c        , e1    , e2    ) {
  const rh = s.r - (G * M) / (c * c);
  const cp = Math.cos(s.phi), sp = Math.sin(s.phi);
  const n = [0, 1, 2].map((k) => cp * e1[k] + sp * e2[k]);
  const ep = [0, 1, 2].map((k) => -sp * e1[k] + cp * e2[k]);
  const dr = s.rd / s.Td;
  const dphi = s.phid / s.Td;
  const x = n.map((q) => q * rh);
  const v = [0, 1, 2].map((k) => c * (dr * n[k] + rh * dphi * ep[k]));
  return { x, v, rs };
}
