// Built from core/nbody.ts by scripts/build-core.mjs. Edit the .ts file, not this one.
// Post-Newtonian many-body motion.
//
// 1PN: the Einstein–Infeld–Hoffmann equations in harmonic coordinates (Einstein, Infeld & Hoffmann
// 1938; Will, "Theory and Experiment in Gravitational Physics" §6.2). Valid while v/c and
// GM/(rc²) are small. O(N²): the sums over a third body are precomputed as potentials, and the
// Newtonian accelerations once per call.
//
//   a_a = −Σ_b G m_b n_ab / r_ab² [1 − 4Φ_a/c² − Φ_b/c² + v_a²/c² + 2v_b²/c² − 4 v_a·v_b/c²
//                                  − (3/2)(n_ab·v_b)²/c² + (x_b − x_a)·a_b/(2c²)]
//         + Σ_b G m_b/(c² r_ab²) [n_ab·(4v_a − 3v_b)] (v_a − v_b)
//         + (7/2c²) Σ_b G m_b a_b / r_ab
// with n_ab = (x_a − x_b)/r_ab, Φ_a = Σ_{c≠a} G m_c / r_ac and a_b the Newtonian acceleration.
//
// 2.5PN radiation reaction, applied to every pair of masses as if it were an isolated binary
// (harmonic gauge; Blanchet, Living Rev. Relativity 17 (2014) 2, eq. 219, the c⁻⁵ terms):
//   a_rel = (8/5) η (Gm)²/(c⁵ r³) [ (3v² + (17/3) Gm/r) ṙ n − (v² + 3Gm/r) v ]
// with m = m₁ + m₂, η = m₁m₂/m², n = x₁₂/r, v = v₁₂, ṙ = n·v; body 1 gets (m₂/m) a_rel and
// body 2 −(m₁/m) a_rel. Averaged over an orbit it gives Peters' (1964) da/dt and de/dt exactly.
// 1PN and 2.5PN cross terms (3.5PN) and 2PN are left out.
//
// Bodies with m = 0 are test particles: they move in the field and do not source it.

import { toGeodesic, fromGeodesic, geoStep, geoConstants } from './probes.js?v=202612232349';
                                           

                         
            
                  
                                                  
                  
                  
 

export function makeBodies(n        )         {
  return { n, m: new Float64Array(n), x: new Float64Array(3 * n), v: new Float64Array(3 * n) };
}

/** Writes accelerations into `out` (length 3n). `newton` = true skips the 1PN terms. */
export function eihAccelerations(b        , G        , c        , out              , newton = false, scratch                                          )       {
  pnAccelerations(b.n, b.m, b.x, b.v, { G, c, pn1: !newton, rr: false }, out, scratch);
}

                            
            
            
                            
               
                                                             
              
 

/** Accelerations of n bodies (masses m, positions x, velocities v) into out. Test particles (m = 0) cost O(N_mass) each. */
export function pnAccelerations(n        , m              , x              , v              , o           , out              , scratch                                          )       {
  const { G, c } = o;
  const phi = scratch?.phi && scratch.phi.length >= n ? scratch.phi : new Float64Array(n);
  const aN = scratch?.aN && scratch.aN.length >= 3 * n ? scratch.aN : new Float64Array(3 * n);
  const src           = [];
  for (let i = 0; i < n; i++) if (m[i] !== 0) src.push(i);
  const ns = src.length;
  // Newtonian potentials and accelerations from the masses
  for (let i = 0; i < n; i++) {
    const xi = x[3 * i], yi = x[3 * i + 1], zi = x[3 * i + 2];
    let p = 0, ax = 0, ay = 0, az = 0;
    for (let k = 0; k < ns; k++) {
      const j = src[k];
      if (j === i) continue;
      const dx = x[3 * j] - xi, dy = x[3 * j + 1] - yi, dz = x[3 * j + 2] - zi;
      const r2 = dx * dx + dy * dy + dz * dz;
      const r = Math.sqrt(r2);
      const Gm = G * m[j];
      const inv3 = Gm / (r2 * r);
      p += Gm / r;
      ax += dx * inv3;
      ay += dy * inv3;
      az += dz * inv3;
    }
    phi[i] = p;
    aN[3 * i] = ax;
    aN[3 * i + 1] = ay;
    aN[3 * i + 2] = az;
  }
  if (!o.pn1) {
    for (let i = 0; i < 3 * n; i++) out[i] = aN[i];
  } else {
    const c2 = c * c;
    for (let a = 0; a < n; a++) {
      const xa = x[3 * a], ya = x[3 * a + 1], za = x[3 * a + 2];
      const vax = v[3 * a], vay = v[3 * a + 1], vaz = v[3 * a + 2];
      const va2 = vax * vax + vay * vay + vaz * vaz;
      let ax = 0, ay = 0, az = 0;
      for (let k = 0; k < ns; k++) {
        const bb = src[k];
        if (bb === a) continue;
        const dx = xa - x[3 * bb], dy = ya - x[3 * bb + 1], dz = za - x[3 * bb + 2];
        const r = Math.sqrt(dx * dx + dy * dy + dz * dz);
        const nx = dx / r, ny = dy / r, nz = dz / r;
        const vbx = v[3 * bb], vby = v[3 * bb + 1], vbz = v[3 * bb + 2];
        const vb2 = vbx * vbx + vby * vby + vbz * vbz;
        const vab = vax * vbx + vay * vby + vaz * vbz;
        const nvb = nx * vbx + ny * vby + nz * vbz;
        const xbaDotAb = -(dx * aN[3 * bb] + dy * aN[3 * bb + 1] + dz * aN[3 * bb + 2]); // (x_b − x_a)·a_b
        const Gm = G * m[bb];
        const bracket = 1 + (-4 * phi[a] - phi[bb] + va2 + 2 * vb2 - 4 * vab - 1.5 * nvb * nvb + 0.5 * xbaDotAb) / c2;
        const f = (-Gm / (r * r)) * bracket;
        ax += f * nx;
        ay += f * ny;
        az += f * nz;
        const nw = nx * (4 * vax - 3 * vbx) + ny * (4 * vay - 3 * vby) + nz * (4 * vaz - 3 * vbz);
        const g2 = (Gm / (c2 * r * r)) * nw;
        ax += g2 * (vax - vbx);
        ay += g2 * (vay - vby);
        az += g2 * (vaz - vbz);
        const g3 = (3.5 * Gm) / (c2 * r);
        ax += g3 * aN[3 * bb];
        ay += g3 * aN[3 * bb + 1];
        az += g3 * aN[3 * bb + 2];
      }
      out[3 * a] = ax;
      out[3 * a + 1] = ay;
      out[3 * a + 2] = az;
    }
  }
  if (o.rr) {
    const c5 = c ** 5;
    for (let p = 0; p < ns; p++) {
      const i = src[p];
      for (let q = p + 1; q < ns; q++) {
        const j = src[q];
        const mt = m[i] + m[j];
        if (!(mt > 0) || m[i] <= 0 || m[j] <= 0) continue; // a negative-mass pair has no meaningful quadrupole flux
        const dx = x[3 * i] - x[3 * j], dy = x[3 * i + 1] - x[3 * j + 1], dz = x[3 * i + 2] - x[3 * j + 2];
        const r = Math.sqrt(dx * dx + dy * dy + dz * dz);
        const nx = dx / r, ny = dy / r, nz = dz / r;
        const vx = v[3 * i] - v[3 * j], vy = v[3 * i + 1] - v[3 * j + 1], vz = v[3 * i + 2] - v[3 * j + 2];
        const v2 = vx * vx + vy * vy + vz * vz;
        const rd = nx * vx + ny * vy + nz * vz;
        const Gm = G * mt;
        const eta = (m[i] * m[j]) / (mt * mt);
        const k = ((8 / 5) * eta * Gm * Gm) / (c5 * r * r * r);
        const A = k * (3 * v2 + ((17 / 3) * Gm) / r) * rd;
        const B = -k * (v2 + (3 * Gm) / r);
        const rx = A * nx + B * vx, ry = A * ny + B * vy, rz = A * nz + B * vz;
        const fi = m[j] / mt, fj = m[i] / mt;
        out[3 * i] += fi * rx;
        out[3 * i + 1] += fi * ry;
        out[3 * i + 2] += fi * rz;
        out[3 * j] -= fj * rx;
        out[3 * j + 1] -= fj * ry;
        out[3 * j + 2] -= fj * rz;
      }
    }
  }
}


// ---------------------------------------------------------------- many masses: a Barnes–Hut tree
//
// With many masses (TREE_MIN or more masses, all positive) the O(N²) sums are replaced by an octree
// (Barnes & Hut 1986). For each body the tree is walked: a cell seen at an angle below `theta`
// (size / distance) pulls as one point at its centre of mass, by Newton's law only; the masses in
// cells that are opened up to a leaf are "near": Newton pairwise, plus the 1PN EIH and 2.5PN
// radiation-reaction pair terms when the pair pulls at least PN_CUT of the body's whole pull. Left out: the 1PN terms from far cells, of relative size
// Φ/c² ~ (v/c)² of an already-small far pull, and the far cells' octupole and higher moments
// (cells pull with their monopole + quadrupole; the error at the default theta is measured in
// test/nbody.test.js). Labelled Approximate in the sandbox.

/** The v1 cap on bodies in the sandbox (decision 2026-12-26): one thread; a worker version comes later. */
export const MAX_BODIES_V1 = 300;
export const TREE_MIN = 512;
/** in tree mode, near pairs pulling less than this share of a body's whole pull get no PN terms */
export const PN_CUT = 1e-3;
const LEAF = 8;

                            
                                                                       
                    
                   
                                                                                    
                
                
                   
 

/** Builds the octree over the masses and walks it for every body: Newtonian accelerations and potentials into aN, phi; near lists returned. */
export function treeNewton(n        , m              , x              , G        , theta        , phi              , aN              )            {
  const src           = [];
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) {
    if (m[i] === 0) continue;
    src.push(i);
    for (let d = 0; d < 3; d++) { lo[d] = Math.min(lo[d], x[3 * i + d]); hi[d] = Math.max(hi[d], x[3 * i + d]); }
  }
  // cells as parallel arrays: mass, centre of mass, opening radius², quadrupole (xx xy xz yy yz zz,
  // traceless, about the centre of mass), children (or a leaf's bodies)
  const cM           = [], cX           = [], cY           = [], cZ           = [], cR2           = [];
  const Q           = [];
  const kidLists                      = [];
  const leafStart           = [], leafEnd           = [];
  const order           = [];
  const build = (list          , cx        , cy        , cz        , h        , depth        )         => {
    const id = cM.length;
    cM.push(0); cX.push(0); cY.push(0); cZ.push(0); cR2.push(0); kidLists.push(null); leafStart.push(0); leafEnd.push(0);
    for (let k = 0; k < 6; k++) Q.push(0);
    let M = 0, X = 0, Y = 0, Z = 0;
    const pts                                                      = []; // mass, position, quadrupole of each part
    if (list.length <= LEAF || depth > 40) {
      leafStart[id] = order.length;
      for (const i of list) { order.push(i); pts.push([m[i], x[3 * i], x[3 * i + 1], x[3 * i + 2], null]); }
      leafEnd[id] = order.length;
    } else {
      const parts             = [[], [], [], [], [], [], [], []];
      for (const i of list) parts[(x[3 * i] > cx ? 1 : 0) + (x[3 * i + 1] > cy ? 2 : 0) + (x[3 * i + 2] > cz ? 4 : 0)].push(i);
      const kids           = [];
      const q = h / 2;
      for (let o = 0; o < 8; o++) if (parts[o].length) kids.push(build(parts[o], cx + (o & 1 ? q : -q), cy + (o & 2 ? q : -q), cz + (o & 4 ? q : -q), q, depth + 1));
      kidLists[id] = kids;
      for (const k of kids) pts.push([cM[k], cX[k], cY[k], cZ[k], Q.slice(6 * k, 6 * k + 6)]);
    }
    for (const [mm, px, py, pz] of pts) { M += mm; X += mm * px; Y += mm * py; Z += mm * pz; }
    X /= M; Y /= M; Z /= M;
    cM[id] = M; cX[id] = X; cY[id] = Y; cZ[id] = Z;
    for (const [mm, px, py, pz, qk] of pts) {
      const sx = px - X, sy = py - Y, sz = pz - Z, s2 = sx * sx + sy * sy + sz * sz;
      const o = 6 * id;
      Q[o] += mm * (3 * sx * sx - s2); Q[o + 1] += mm * 3 * sx * sy; Q[o + 2] += mm * 3 * sx * sz;
      Q[o + 3] += mm * (3 * sy * sy - s2); Q[o + 4] += mm * 3 * sy * sz; Q[o + 5] += mm * (3 * sz * sz - s2);
      if (qk) for (let k = 0; k < 6; k++) Q[o + k] += qk[k];
    }
    // Barnes' rule: open the cell unless the body is farther than size/θ plus the offset of the
    // centre of mass from the cell's middle (a body just outside a lopsided cell is never "far")
    const off = Math.hypot(X - cx, Y - cy, Z - cz);
    const ropen = (2 * h) / theta + off;
    cR2[id] = ropen * ropen;
    return id;
  };
  if (src.length) {
    const half = (Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2) * 1.0001 + 1e-300;
    build(src, (lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2, half, 0);
  }
  const start = new Int32Array(n + 1);
  const near           = [];
  let cells = 0, pairs = 0;
  const stack           = [];
  for (let i = 0; i < n; i++) {
    start[i] = near.length;
    const xi = x[3 * i], yi = x[3 * i + 1], zi = x[3 * i + 2];
    let p = 0, ax = 0, ay = 0, az = 0;
    if (src.length) stack.push(0);
    while (stack.length) {
      const c = stack.pop() ;
      cells++;
      const dx = cX[c] - xi, dy = cY[c] - yi, dz = cZ[c] - zi;
      const r2 = dx * dx + dy * dy + dz * dz;
      const kids = kidLists[c];
      if (r2 > cR2[c]) {
        // monopole + quadrupole (d = −(dx, dy, dz) points from the cell to the body)
        const r = Math.sqrt(r2), inv2 = 1 / r2, inv3 = inv2 / r, inv5 = inv3 * inv2;
        const o = 6 * c;
        const qx = Q[o] * dx + Q[o + 1] * dy + Q[o + 2] * dz;
        const qy = Q[o + 1] * dx + Q[o + 3] * dy + Q[o + 4] * dz;
        const qz = Q[o + 2] * dx + Q[o + 4] * dy + Q[o + 5] * dz;
        const dQd = dx * qx + dy * qy + dz * qz;
        const GM = G * cM[c];
        p += GM / r + (G * dQd * inv5) / 2;
        const f = GM * inv3 + 2.5 * G * dQd * inv5 * inv2;
        ax += f * dx - G * qx * inv5; ay += f * dy - G * qy * inv5; az += f * dz - G * qz * inv5;
      } else if (!kids) {
        for (let k = leafStart[c]; k < leafEnd[c]; k++) {
          const j = order[k];
          if (j === i) continue;
          const ex = x[3 * j] - xi, ey = x[3 * j + 1] - yi, ez = x[3 * j + 2] - zi;
          const s2 = ex * ex + ey * ey + ez * ez, s = Math.sqrt(s2), Gm = G * m[j], inv3 = Gm / (s2 * s);
          p += Gm / s; ax += ex * inv3; ay += ey * inv3; az += ez * inv3;
          near.push(j);
          pairs++;
        }
      } else {
        for (const k of kids) stack.push(k);
      }
    }
    phi[i] = p; aN[3 * i] = ax; aN[3 * i + 1] = ay; aN[3 * i + 2] = az;
  }
  start[n] = near.length;
  return { start, near: Int32Array.from(near), cells, pairs };
}

/** pnAccelerations with the tree: exact pair terms for near masses, Newton from far cells (see above). */
export function treeAccelerations(n        , m              , x              , v              , o           , out              , theta = 0.5, scratch                                          )            {
  const { G, c } = o;
  const phi = scratch?.phi && scratch.phi.length >= n ? scratch.phi : new Float64Array(n);
  const aN = scratch?.aN && scratch.aN.length >= 3 * n ? scratch.aN : new Float64Array(3 * n);
  const T = treeNewton(n, m, x, G, theta, phi, aN);
  for (let i = 0; i < 3 * n; i++) out[i] = aN[i];
  const c2 = c * c, c5 = c ** 5;
  let kept = 0;
  for (let a = 0; a < n; a++) {
    const xa = x[3 * a], ya = x[3 * a + 1], za = x[3 * a + 2];
    const vax = v[3 * a], vay = v[3 * a + 1], vaz = v[3 * a + 2];
    const va2 = vax * vax + vay * vay + vaz * vaz;
    // pairs pulling less than PN_CUT of the body's whole Newtonian pull get no PN terms: their 1PN
    // part is below PN_CUT · (v/c)² of the total, under the tree's own error
    const cut2 = PN_CUT * Math.hypot(aN[3 * a], aN[3 * a + 1], aN[3 * a + 2]);
    let ax = 0, ay = 0, az = 0;
    for (let k = T.start[a]; k < T.start[a + 1]; k++) {
      const bb = T.near[k];
      const dx = xa - x[3 * bb], dy = ya - x[3 * bb + 1], dz = za - x[3 * bb + 2];
      const r2 = dx * dx + dy * dy + dz * dz;
      if ((G * m[bb]) / r2 < cut2) continue;
      kept++;
      const r = Math.sqrt(r2);
      const nx = dx / r, ny = dy / r, nz = dz / r;
      const vbx = v[3 * bb], vby = v[3 * bb + 1], vbz = v[3 * bb + 2];
      const Gm = G * m[bb];
      if (o.pn1) {
        const vb2 = vbx * vbx + vby * vby + vbz * vbz;
        const vab = vax * vbx + vay * vby + vaz * vbz;
        const nvb = nx * vbx + ny * vby + nz * vbz;
        const xbaDotAb = -(dx * aN[3 * bb] + dy * aN[3 * bb + 1] + dz * aN[3 * bb + 2]);
        // the EIH pair term minus its Newtonian part (already in aN)
        const f = (-Gm / (r * r)) * ((-4 * phi[a] - phi[bb] + va2 + 2 * vb2 - 4 * vab - 1.5 * nvb * nvb + 0.5 * xbaDotAb) / c2);
        ax += f * nx; ay += f * ny; az += f * nz;
        const nw = nx * (4 * vax - 3 * vbx) + ny * (4 * vay - 3 * vby) + nz * (4 * vaz - 3 * vbz);
        const g2 = (Gm / (c2 * r * r)) * nw;
        ax += g2 * (vax - vbx); ay += g2 * (vay - vby); az += g2 * (vaz - vbz);
        const g3 = (3.5 * Gm) / (c2 * r);
        ax += g3 * aN[3 * bb]; ay += g3 * aN[3 * bb + 1]; az += g3 * aN[3 * bb + 2];
      }
      if (o.rr && m[a] > 0 && m[bb] > 0) {
        // body a's share of the pair's radiation reaction (as in pnAccelerations, one side at a time)
        const mt = m[a] + m[bb];
        const wx = vax - vbx, wy = vay - vby, wz = vaz - vbz;
        const w2 = wx * wx + wy * wy + wz * wz;
        const rd = nx * wx + ny * wy + nz * wz;
        const Gmt = G * mt, eta = (m[a] * m[bb]) / (mt * mt);
        const kk = ((8 / 5) * eta * Gmt * Gmt) / (c5 * r * r * r);
        const A = kk * (3 * w2 + ((17 / 3) * Gmt) / r) * rd, B = -kk * (w2 + (3 * Gmt) / r);
        const fa = m[bb] / mt;
        ax += fa * (A * nx + B * wx); ay += fa * (A * ny + B * wy); az += fa * (A * nz + B * wz);
      }
    }
    out[3 * a] += ax; out[3 * a + 1] += ay; out[3 * a + 2] += az;
  }
  T.pnPairs = kept;
  return T;
}

// ---------------------------------------------------------------- closed forms to test against

/** Periapsis advance per orbit at 1PN, any mass ratio (Robertson 1938; Damour & Deruelle 1985): 6πGm/(c²a(1 − e²)). */
export function pnPrecessionPerOrbit(G        , c        , m        , a        , e        )         {
  return (6 * Math.PI * G * m) / (c * c * a * (1 - e * e));
}

/** Peters (1964) orbit-averaged da/dt from gravitational radiation (negative). */
export function petersDadt(G        , c        , m1        , m2        , a        , e = 0)         {
  const e2 = e * e;
  return (-(64 / 5) * G ** 3 * m1 * m2 * (m1 + m2) * (1 + (73 / 24) * e2 + (37 / 96) * e2 * e2)) / (c ** 5 * a ** 3 * (1 - e2) ** 3.5);
}

/** Time for a circular binary to shrink from a to aEnd by gravitational radiation (Peters). */
export function petersTime(G        , c        , m1        , m2        , a        , aEnd = 0)         {
  const beta = ((64 / 5) * G ** 3 * m1 * m2 * (m1 + m2)) / c ** 5;
  return (a ** 4 - aEnd ** 4) / (4 * beta);
}

/** Osculating Newtonian elements of a relative orbit: a, e, the Laplace–Runge–Lenz vector and the angular momentum. */
export function kepler(Gm        , r          , v          ) {
  const rr = Math.hypot(r[0], r[1], r[2]);
  const v2 = v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
  const h = [r[1] * v[2] - r[2] * v[1], r[2] * v[0] - r[0] * v[2], r[0] * v[1] - r[1] * v[0]];
  const E = v2 / 2 - Gm / rr;
  // A = v × h − Gm r̂
  const A = [v[1] * h[2] - v[2] * h[1] - (Gm * r[0]) / rr, v[2] * h[0] - v[0] * h[2] - (Gm * r[1]) / rr, v[0] * h[1] - v[1] * h[0] - (Gm * r[2]) / rr];
  const e = Math.hypot(A[0], A[1], A[2]) / Gm;
  return { a: -Gm / (2 * E), e, A, h, E, r: rr, rdot: (r[0] * v[0] + r[1] * v[1] + r[2] * v[2]) / rr };
}

/**
 * The osculating Newtonian two-body orbit of a body of mass m about one of mass M, from the relative
 * position r and velocity v (SI or any consistent units): semi-major axis, eccentricity, period, the
 * circular speed at that distance, and (bound orbits) the 1PN periapsis advance per orbit
 * 6πG(M + m)/(c²a(1 − e²)). The sandbox's inspector shows these for the selected body.
 */
export function osculatingOrbit(G        , c        , M        , m        , r          , v          ) {
  const mt = M + m;
  const Gm = G * mt;
  const K = kepler(Gm, r, v);
  const bound = Gm > 0 && K.E < 0 && K.e < 1;
  return {
    a: K.a,
    e: K.e,
    r: K.r,
    speed: Math.hypot(v[0], v[1], v[2]),
    bound,
    period: bound ? 2 * Math.PI * Math.sqrt(K.a ** 3 / Gm) : null,
    periapsis: bound ? K.a * (1 - K.e) : null,
    apoapsis: bound ? K.a * (1 + K.e) : null,
    vCirc: Gm > 0 ? Math.sqrt(Gm / K.r) : 0,
    advance: bound ? pnPrecessionPerOrbit(G, c, mt, K.a, K.e) : null,
    /** sign of the angular momentum about z: +1 anticlockwise seen from above */
    sense: K.h[2] < 0 ? -1 : 1,
  };
}

/** Relative speed of a circular binary of separation r at 1PN, harmonic coordinates: ω² = (Gm/r³)[1 − (3 − η)Gm/(rc²)] (Blanchet 2014, eq. 228). */
export function circularSpeedPN(Gm        , r        , eta        , c        )         {
  return r * Math.sqrt((Gm / r ** 3) * (1 - ((3 - eta) * Gm) / (r * c * c)));
}

/** Relative position and velocity for a two-body orbit of semi-major axis a and eccentricity e, starting at periapsis. */
export function periapsisState(Gm        , a        , e        ) {
  const rp = a * (1 - e);
  const vp = Math.sqrt((Gm * (1 + e)) / (a * (1 - e)));
  return { r: [rp, 0, 0], v: [0, vp, 0] };
}

// ---------------------------------------------------------------- the simulation

                                              
                       
             
            
              
              
                 
                                                                                 
             
                
 
                                               
                                                            
               
                                                                                       
                              
                                                        
                
                                                                                                                   
                     
                                                              
                    
 
                           
            
                           
                
               
               
 
                   
            
            
                   
                    
                      
                      
                                                             
                                                 
                 
                  
 

// Dormand–Prince 5(4) coefficients
const A21 = 1 / 5;
const A31 = 3 / 40, A32 = 9 / 40;
const A41 = 44 / 45, A42 = -56 / 15, A43 = 32 / 9;
const A51 = 19372 / 6561, A52 = -25360 / 2187, A53 = 64448 / 6561, A54 = -212 / 729;
const A61 = 9017 / 3168, A62 = -355 / 33, A63 = 46732 / 5247, A64 = 49 / 176, A65 = -5103 / 18656;
const B1 = 35 / 384, B3 = 500 / 1113, B4 = 125 / 192, B5 = -2187 / 6784, B6 = 11 / 84;
const E1 = 71 / 57600, E3 = -71 / 16695, E4 = 71 / 1920, E5 = -17253 / 339200, E6 = 22 / 525, E7 = -1 / 40;
const C2 = 1 / 5, C3 = 3 / 10, C4 = 4 / 5, C5 = 8 / 9;

/**
 * N bodies under 1PN (+2.5PN) gravity, integrated by adaptive Dormand–Prince 5(4) in float64.
 * The error of each body is measured against its distance to, and speed relative to, its nearest
 * mass, so a tight pair and a wide orbit are both resolved. Masses that touch merge (mass and
 * momentum conserved; the energy radiated in a real merger is not modelled); test particles that
 * touch a mass are absorbed.
 */
export class PNSim {
  o            ;
  t = 0;
  h = 0;
  n = 0;
  ids           = [];
  kind             = [];
  names           = [];
  m = new Float64Array(0);
  R = new Float64Array(0);
  y = new Float64Array(0); // x (3n) then v (3n)
  events             = [];
  trackers            = [];
  steps = 0;
  /** called after every accepted step (the sandbox records trail points between frames with it) */
  onStep                      = null;
  rejected = 0;
          k                 = [];
          yt = new Float64Array(0);
          y5 = new Float64Array(0);
          acc = new Float64Array(0);
          scratch = { phi: new Float64Array(0), aN: new Float64Array(0) };
          fsal = false;
          nextId = 1;

  constructor(o                      = {}) {
    this.o = { G: 6.6743e-11, c: 299792458, pn1: true, rr: true, rtol: 1e-10, tree: 'auto', theta: 0.5, geodesic: false, switchRs: 20, ...o };
  }

  setOptions(o                     )       {
    Object.assign(this.o, o);
    this.fsal = false;
    this.treeNow = this.usesTree();
  }
  treeNow = false;

  bodies()         {
    const out         = [];
    const n = this.n, y = this.y;
    for (let i = 0; i < n; i++) {
      out.push({ id: this.ids[i], m: this.m[i], kind: this.kind[i], R: this.R[i], name: this.names[i] || undefined, x: [y[3 * i], y[3 * i + 1], y[3 * i + 2]], v: [y[3 * n + 3 * i], y[3 * n + 3 * i + 1], y[3 * n + 3 * i + 2]] });
    }
    return out;
  }

  setBodies(list        )       {
    const n = list.length;
    this.n = n;
    this.ids = list.map((b) => (b.id ? b.id : this.nextId++));
    for (const id of this.ids) this.nextId = Math.max(this.nextId, id + 1);
    this.kind = list.map((b) => (b.m === 0 ? 'test' : b.kind));
    this.names = list.map((b) => b.name || '');
    this.m = new Float64Array(list.map((b) => (b.kind === 'test' ? 0 : b.m)));
    this.R = new Float64Array(list.map((b) => b.R ?? 0));
    this.y = new Float64Array(6 * n);
    list.forEach((b, i) => {
      for (let d = 0; d < 3; d++) {
        this.y[3 * i + d] = b.x[d];
        this.y[3 * n + 3 * i + d] = b.v[d];
      }
    });
    this.k = Array.from({ length: 7 }, () => new Float64Array(6 * n));
    this.yt = new Float64Array(6 * n);
    this.y5 = new Float64Array(6 * n);
    this.acc = new Float64Array(3 * n);
    this.scratch = { phi: new Float64Array(n), aN: new Float64Array(3 * n) };
    this.fsal = false;
    this.h = 0;
    this.treeNow = this.usesTree();
    this.lists = null;
    this.trackers = this.trackers.filter((tr) => this.ids.includes(tr.a) && this.ids.includes(tr.b));
  }

  add(b                                    )         {
    const id = b.id ?? this.nextId++;
    this.setBodies([...this.bodies(), { ...b, id }        ]);
    return id;
  }

  remove(id        )       {
    this.setBodies(this.bodies().filter((b) => b.id !== id));
  }

  /**
   * Change one body in place (mass, kind, position, velocity, radius, name), keeping the others and
   * the clock. kind 'test' (or m = 0) makes it a test particle; a mass given to a test particle needs
   * a kind too (it stays a test particle otherwise). When a mass changes, every tracked orbit starts
   * its measurement again (the old periapsis passages belong to another system); a moved test
   * particle restarts only its own. Returns false if there is no body with that id.
   */
  set(id        , patch                           )          {
    const list = this.bodies();
    const b = list.find((q) => q.id === id);
    if (!b) return false;
    const wasMass = b.m !== 0;
    if (patch.x) b.x = [patch.x[0] ?? b.x[0], patch.x[1] ?? b.x[1], patch.x[2] ?? b.x[2]];
    if (patch.v) b.v = [patch.v[0] ?? b.v[0], patch.v[1] ?? b.v[1], patch.v[2] ?? b.v[2]];
    if (patch.m !== undefined && Number.isFinite(patch.m)) b.m = patch.m;
    if (patch.kind) b.kind = patch.kind;
    if (patch.R !== undefined) b.R = patch.R;
    if (patch.name !== undefined) b.name = patch.name;
    if (b.kind === 'test') b.m = 0;
    else if (b.m === 0) b.kind = 'test';
    this.setBodies(list);
    for (const tr of this.trackers) if (wasMass || b.m !== 0 || tr.a === id || tr.b === id) this.restartTracker(tr);
    return true;
  }

          restartTracker(tr         )       {
    Object.assign(tr, { prevRdot: NaN, prevAngle: NaN, e1: null, e2: null, peri: [], samples: [], unwrap: 0, lastRaw: NaN });
  }

  /** The pairs being tracked, as [id, id]. */
  tracked()                     {
    return this.trackers.map((tr) => [tr.a, tr.b]);
  }

  /** Horizon radius 2Gm/c² for black holes, the given radius otherwise. */
  radius(i        )         {
    if (this.kind[i] === 'bh') return (2 * this.o.G * Math.abs(this.m[i])) / (this.o.c * this.o.c);
    return this.R[i];
  }

  /** Follow the relative orbit of two bodies: periapsis passages (for the precession) and a(t) (for the decay). */
  track(a        , b        )       {
    if (this.trackers.some((t) => (t.a === a && t.b === b) || (t.a === b && t.b === a))) return;
    this.trackers.push({ a, b, prevRdot: NaN, prevAngle: NaN, e1: null, e2: null, peri: [], samples: [], unwrap: 0, lastRaw: NaN });
  }

  /** the near lists of the last tree evaluation (null: exact sums) */
  lists                   = null;

  /** Whether the Barnes–Hut tree is in use now. */
  usesTree()          {
    if (this.o.tree === 'off') return false;
    let masses = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.m[i] < 0) return false;
      if (this.m[i] > 0) masses++;
    }
    return this.o.tree === 'on' || masses >= TREE_MIN;
  }

          deriv(y              , out              )       {
    const n = this.n;
    const x = y.subarray(0, 3 * n), v = y.subarray(3 * n);
    if (this.treeNow) this.lists = treeAccelerations(n, this.m, x, v, this.o, this.acc, this.o.theta, this.scratch);
    else pnAccelerations(n, this.m, x, v, this.o, this.acc, this.scratch);
    out.set(v, 0);
    out.set(this.acc, 3 * n);
  }

  /** For each body, a length and a speed to measure its error against (its nearest mass). */
          scales(y              ) {
    const n = this.n, G = this.o.G;
    const rs = new Float64Array(n), vs = new Float64Array(n);
    const L = this.treeNow ? this.lists : null;
    for (let i = 0; i < n; i++) {
      let best = Infinity, bj = -1;
      if (L) {
        for (let k = L.start[i]; k < L.start[i + 1]; k++) {
          const j = L.near[k];
          const d = Math.hypot(y[3 * i] - y[3 * j], y[3 * i + 1] - y[3 * j + 1], y[3 * i + 2] - y[3 * j + 2]);
          if (d < best) { best = d; bj = j; }
        }
      }
      for (let j = L ? n : 0; j < n; j++) {
        if (j === i || this.m[j] === 0) continue;
        const dx = y[3 * i] - y[3 * j], dy = y[3 * i + 1] - y[3 * j + 1], dz = y[3 * i + 2] - y[3 * j + 2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d < best) { best = d; bj = j; }
      }
      const o = 3 * n;
      if (bj < 0) {
        rs[i] = Math.hypot(y[3 * i], y[3 * i + 1], y[3 * i + 2]) + 1;
        vs[i] = Math.hypot(y[o + 3 * i], y[o + 3 * i + 1], y[o + 3 * i + 2]) + 1e-3;
      } else {
        rs[i] = best;
        const dv = Math.hypot(y[o + 3 * i] - y[o + 3 * bj], y[o + 3 * i + 1] - y[o + 3 * bj + 1], y[o + 3 * i + 2] - y[o + 3 * bj + 2]);
        vs[i] = dv + Math.sqrt((G * Math.abs(this.m[bj] + this.m[i])) / best) + 1e-12;
      }
    }
    return { rs, vs };
  }

  /** One adaptive step, not past tEnd. Returns false if the step was rejected. */
          tryStep(tEnd        )          {
    const n = this.n, N = 6 * n, y = this.y, k = this.k, yt = this.yt;
    const [k1, k2, k3, k4, k5, k6, k7] = k;
    if (!this.fsal) { this.deriv(y, k1); this.fsal = true; }
    const { rs, vs } = this.scales(y);
    if (!(this.h > 0)) {
      let tmin = Infinity;
      for (let i = 0; i < n; i++) tmin = Math.min(tmin, rs[i] / vs[i]);
      this.h = 1e-3 * (Number.isFinite(tmin) ? tmin : 1);
    }
    let h = Math.min(this.h, tEnd - this.t);
    for (let i = 0; i < N; i++) yt[i] = y[i] + h * A21 * k1[i];
    this.deriv(yt, k2);
    for (let i = 0; i < N; i++) yt[i] = y[i] + h * (A31 * k1[i] + A32 * k2[i]);
    this.deriv(yt, k3);
    for (let i = 0; i < N; i++) yt[i] = y[i] + h * (A41 * k1[i] + A42 * k2[i] + A43 * k3[i]);
    this.deriv(yt, k4);
    for (let i = 0; i < N; i++) yt[i] = y[i] + h * (A51 * k1[i] + A52 * k2[i] + A53 * k3[i] + A54 * k4[i]);
    this.deriv(yt, k5);
    for (let i = 0; i < N; i++) yt[i] = y[i] + h * (A61 * k1[i] + A62 * k2[i] + A63 * k3[i] + A64 * k4[i] + A65 * k5[i]);
    this.deriv(yt, k6);
    const y5 = this.y5;
    for (let i = 0; i < N; i++) y5[i] = y[i] + h * (B1 * k1[i] + B3 * k3[i] + B4 * k4[i] + B5 * k5[i] + B6 * k6[i]);
    this.deriv(y5, k7);
    let err = 0;
    for (let i = 0; i < n; i++) {
      let ex = 0, ev = 0;
      for (let d = 0; d < 3; d++) {
        const ix = 3 * i + d, iv = 3 * n + 3 * i + d;
        const dx = h * (E1 * k1[ix] + E3 * k3[ix] + E4 * k4[ix] + E5 * k5[ix] + E6 * k6[ix] + E7 * k7[ix]);
        const dv = h * (E1 * k1[iv] + E3 * k3[iv] + E4 * k4[iv] + E5 * k5[iv] + E6 * k6[iv] + E7 * k7[iv]);
        ex += dx * dx;
        ev += dv * dv;
      }
      err = Math.max(err, Math.sqrt(ex) / rs[i], Math.sqrt(ev) / vs[i]);
    }
    err /= this.o.rtol;
    if (!Number.isFinite(err)) err = 1e10;
    const grow = err === 0 ? 5 : Math.min(5, Math.max(0.2, 0.9 * err ** -0.2));
    if (err > 1) {
      this.h = h * Math.max(0.1, grow);
      this.rejected++;
      return false;
    }
    this.t += h;
    y.set(y5);
    k1.set(k7);
    if (h === this.h || this.t < tEnd) this.h = h * grow;
    this.steps++;
    return true;
  }

  /** Advance to time tEnd, or until maxSteps or budgetMs runs out. Returns whether tEnd was reached. */
  advanceTo(tEnd        , maxSteps = 1e6, budgetMs = Infinity)          {
    const t0 = budgetMs < Infinity ? Date.now() : 0;
    let s = 0;
    while (this.t < tEnd && s < maxSteps) {
      if (this.n === 0) { this.t = tEnd; break; }
      const ok = this.tryStep(tEnd);
      s++;
      if (!ok) {
        if (this.h < 1e-12 * Math.max(Math.abs(this.t), 1)) break; // stuck: a singular approach
        continue;
      }
      if (this.o.geodesic) this.syncProbes();
      this.collide();
      this.observe();
      if (this.onStep) this.onStep();
      if (budgetMs < Infinity && (s & 15) === 0 && Date.now() - t0 > budgetMs) break;
    }
    return this.t >= tEnd;
  }

  /** Test particles that are parked on a hole's geodesic (their state is written over after every step). */
  parked = new Map                                                                                                         ();
  /** counts for the readout: parks, unparks, captures, and the largest PN-vs-geodesic energy mismatch at a handover */
  probeStats = { parks: 0, unparks: 0, captures: 0, maxMismatch: 0 };

  /**
   * The hybrid switch (opt-in, o.geodesic). A test particle inside switchRs·rs of its nearest black hole is
   * parked: its state is then the hole-frame Schwarzschild geodesic (core/probes.ts), advanced to the
   * current time and written back into the PN state after every step, so heavy bodies are unaffected (test
   * particles do not source the field). It is handed back to the PN integration once it is outside
   * 1.5·switchRs·rs and moving out. The hole is taken as fixed during a passage (valid while it moves slowly);
   * the handover mismatch is the PN-side geodesic energy minus the parked one, a measure of the 1PN seam error.
   */
          syncProbes()       {
    const { G, c } = this.o;
    const R = this.o.switchRs ?? 20;
    const n = this.n, y = this.y;
    for (let i = 0; i < n; i++) {
      if (this.m[i] !== 0) continue;
      const id = this.ids[i];
      let p = this.parked.get(id);
      // the hole: the parked one, or the nearest black hole
      let jb = -1;
      if (p) jb = this.ids.indexOf(p.hole);
      if (jb < 0) {
        let best = Infinity;
        for (let j = 0; j < n; j++) {
          if (j === i || this.kind[j] !== 'bh' || this.m[j] <= 0) continue;
          const d = Math.hypot(y[3 * i] - y[3 * j], y[3 * i + 1] - y[3 * j + 1], y[3 * i + 2] - y[3 * j + 2]);
          if (d < best) { best = d; jb = j; }
        }
        if (jb < 0) { if (p) this.parked.delete(id); continue; }
      }
      const M = this.m[jb], rs = (2 * G * M) / (c * c);
      const hx = [y[3 * jb], y[3 * jb + 1], y[3 * jb + 2]];
      const hv = [y[3 * n + 3 * jb], y[3 * n + 3 * jb + 1], y[3 * n + 3 * jb + 2]];
      const x = [y[3 * i] - hx[0], y[3 * i + 1] - hx[1], y[3 * i + 2] - hx[2]];
      const v = [y[3 * n + 3 * i] - hv[0], y[3 * n + 3 * i + 1] - hv[1], y[3 * n + 3 * i + 2] - hv[2]];
      const dist = Math.hypot(x[0], x[1], x[2]);
      if (!p) {
        if (dist > R * rs) continue;
        let g;
        try { g = toGeodesic(x, v, G, M, c); } catch { continue; } // radial or too fast: stays on the PN side
        p = { hole: this.ids[jb], geo: g.state, e1: g.e1, e2: g.e2, t0: this.t, rs, M, mismatch: 0 };
        this.parked.set(id, p);
        this.probeStats.parks++;
        continue; // the PN state this step is already the handover point
      }
      // parked: the PN-side state of this step, against the geodesic
      const pnE = geoConstants(toGeodesic(x, v, G, M, c).state, rs).E;
      const geoE = geoConstants(p.geo, rs).E;
      p.mismatch = Math.max(p.mismatch, Math.abs(pnE - geoE) / Math.abs(geoE));
      this.probeStats.maxMismatch = Math.max(this.probeStats.maxMismatch, p.mismatch);
      // advance the geodesic to the current time (its T is c·(t − t0), as the hole is taken at rest)
      const target = c * (this.t - p.t0);
      let guard = 0;
      while (p.geo.T < target && guard++ < 1e6) p.geo = geoStep(p.geo, rs, 0.01 * p.geo.r);
      if (p.geo.r < 2 * rs) {
        // captured: the hole swallows it, as the PN collision rule does
        this.parked.delete(id);
        this.probeStats.captures++;
        this.join(i, jb);
        return;
      }
      if (p.geo.r > R * 1.5 * rs && p.geo.rd > 0) {
        this.parked.delete(id);
        this.probeStats.unparks++;
        continue; // the PN state takes over from the next step (it was written at the last step)
      }
      const out = fromGeodesic(p.geo, rs, G, M, c, p.e1, p.e2);
      for (let d = 0; d < 3; d++) {
        y[3 * i + d] = hx[d] + out.x[d];
        y[3 * n + 3 * i + d] = hv[d] + out.v[d];
      }
      this.fsal = false;
    }
  }

          collide()       {
    const n = this.n, y = this.y;
    const L = this.treeNow ? this.lists : null;
    for (let i = 0; i < n; i++) {
      const jEnd = L ? L.start[i + 1] - L.start[i] : n - i - 1;
      for (let q = 0; q < jEnd; q++) {
        const j = L ? L.near[L.start[i] + q] : i + 1 + q;
        if (L && j === i) continue;
        if (this.m[i] === 0 && this.m[j] === 0) continue;
        const ri = this.radius(i), rj = this.radius(j);
        // a test particle is caught within 4Gm/c² of a black hole (twice the horizon: the periapsis
        // of the marginally bound Schwarzschild orbit; closer passes are not reliable in PN anyway)
        const catchR = (k        , r        ) => (this.kind[k] === 'bh' ? 2 * r : r);
        const reach = this.m[i] === 0 ? catchR(j, rj) : this.m[j] === 0 ? catchR(i, ri) : ri + rj;
        if (!(reach > 0)) continue;
        const dx = y[3 * i] - y[3 * j], dy = y[3 * i + 1] - y[3 * j + 1], dz = y[3 * i + 2] - y[3 * j + 2];
        if (dx * dx + dy * dy + dz * dz > reach * reach) continue;
        this.join(i, j);
        return this.collide(); // indices changed
      }
    }
  }

          join(i        , j        )       {
    const list = this.bodies();
    const A = list[i], B = list[j];
    if (A.m === 0 || B.m === 0) {
      const [test, mass] = A.m === 0 ? [A, B] : [B, A];
      this.events.push({ t: this.t, kind: 'absorb', ids: [test.id], into: mass.id, text: `test particle ${test.id} fell into ${mass.name || 'body ' + mass.id}` });
      this.setBodies(list.filter((b) => b.id !== test.id));
      return;
    }
    const m = A.m + B.m;
    const w = Math.abs(m) > 0 ? [A.m / m, B.m / m] : [0.5, 0.5];
    const x = [0, 1, 2].map((d) => w[0] * A.x[d] + w[1] * B.x[d]);
    const v = [0, 1, 2].map((d) => w[0] * A.v[d] + w[1] * B.v[d]);
    const big = Math.abs(A.m) >= Math.abs(B.m) ? A : B;
    const kind           = A.kind === 'bh' || B.kind === 'bh' ? 'bh' : 'star';
    const R = kind === 'star' ? Math.cbrt((A.R ?? 0) ** 3 + (B.R ?? 0) ** 3) : 0;
    const merged       = { id: big.id, m, x, v, kind, R, name: big.name };
    this.events.push({ t: this.t, kind: 'merge', ids: [A.id, B.id], into: big.id, text: `${A.name || 'body ' + A.id} and ${B.name || 'body ' + B.id} merged` });
    this.setBodies([...list.filter((b) => b.id !== A.id && b.id !== B.id), merged]);
  }

          observe()       {
    if (!this.trackers.length) return;
    const n = this.n, y = this.y, G = this.o.G;
    for (const tr of this.trackers) {
      const i = this.ids.indexOf(tr.a), j = this.ids.indexOf(tr.b);
      if (i < 0 || j < 0) continue;
      const r = [0, 1, 2].map((d) => y[3 * i + d] - y[3 * j + d]);
      const v = [0, 1, 2].map((d) => y[3 * n + 3 * i + d] - y[3 * n + 3 * j + d]);
      const K = kepler(G * (this.m[i] + this.m[j]), r, v);
      if (!tr.e1) {
        const hn = Math.hypot(K.h[0], K.h[1], K.h[2]);
        const hz = K.h.map((q) => q / hn);
        // reference axis in the orbital plane: the LRL direction, or r̂ for a circle
        const base = K.e > 1e-6 ? K.A : r;
        const bl = Math.hypot(base[0], base[1], base[2]);
        tr.e1 = base.map((q) => q / bl);
        tr.e2 = [hz[1] * tr.e1[2] - hz[2] * tr.e1[1], hz[2] * tr.e1[0] - hz[0] * tr.e1[2], hz[0] * tr.e1[1] - hz[1] * tr.e1[0]];
      }
      const e1 = tr.e1, e2 = tr.e2 ;
      const raw = Math.atan2(K.A[0] * e2[0] + K.A[1] * e2[1] + K.A[2] * e2[2], K.A[0] * e1[0] + K.A[1] * e1[1] + K.A[2] * e1[2]);
      if (Number.isFinite(tr.lastRaw)) {
        let d = raw - tr.lastRaw;
        if (d > Math.PI) tr.unwrap -= 2 * Math.PI;
        else if (d < -Math.PI) tr.unwrap += 2 * Math.PI;
      }
      tr.lastRaw = raw;
      const angle = raw + tr.unwrap;
      if (tr.prevRdot < 0 && K.rdot >= 0) {
        const f = -tr.prevRdot / (K.rdot - tr.prevRdot);
        tr.peri.push({ t: this.t, angle: tr.prevAngle + f * (angle - tr.prevAngle), a: K.a, e: K.e });
        if (tr.peri.length > 400) tr.peri.shift();
      }
      tr.prevRdot = K.rdot;
      tr.prevAngle = angle;
      const last = tr.samples[tr.samples.length - 1];
      const P = K.a > 0 ? 2 * Math.PI * Math.sqrt(K.a ** 3 / (G * (this.m[i] + this.m[j]))) : Infinity;
      if (!last || this.t - last.t >= P / 64) {
        tr.samples.push({ t: this.t, a: K.a, e: K.e });
        if (tr.samples.length > 640) tr.samples.shift();
      }
    }
  }

  /** What the trackers measured: periapsis advance per orbit and da/dt, with the 1PN and Peters predictions. */
  measurements() {
    const G = this.o.G, c = this.o.c;
    return this.trackers.map((tr) => {
      const i = this.ids.indexOf(tr.a), j = this.ids.indexOf(tr.b);
      if (i < 0 || j < 0) return null;
      const m1 = this.m[i], m2 = this.m[j], m = m1 + m2;
      const out                                                           = { a: tr.a, b: tr.b, orbits: Math.max(0, tr.peri.length - 1), advance: null, predictedAdvance: null, dadt: null, predictedDadt: null, semiMajor: null, ecc: null, period: null };
      const s = tr.samples;
      if (s.length) {
        const cur = s[s.length - 1];
        out.semiMajor = cur.a;
        out.ecc = cur.e;
        out.period = cur.a > 0 ? 2 * Math.PI * Math.sqrt(cur.a ** 3 / (G * m)) : null;
        out.predictedDadt = this.o.rr && cur.a > 0 && cur.e < 1 && m1 > 0 && m2 > 0 ? petersDadt(G, c, m1, m2, cur.a, cur.e) : this.o.rr ? null : 0;
      }
      // a periapsis needs a real ellipse: the Newtonian eccentricity of a 1PN circular orbit is ~3Gm/(ac²), so ask for ten times that
      const p0e = tr.peri[0];
      if (tr.peri.length >= 2 && p0e.a > 0 && p0e.e > (30 * G * m) / (p0e.a * c * c)) {
        const p0 = tr.peri[0], p1 = tr.peri[tr.peri.length - 1];
        out.advance = (p1.angle - p0.angle) / (tr.peri.length - 1);
        out.predictedAdvance = this.o.pn1 && p0.a > 0 ? pnPrecessionPerOrbit(G, c, m, p0.a, p0.e) : 0;
      }
      // da/dt from the mean of a over the last orbit minus the mean over the one before (a mean
      // over a whole orbit cancels the osculating wobble at the orbital frequency)
      if (s.length >= 16 && out.period) {
        const P = out.period          ;
        const tEnd = s[s.length - 1].t;
        const mean = (lo        , hi        ) => {
          const w = s.filter((q) => q.t > lo && q.t <= hi);
          return w.length >= 8 ? w.reduce((acc, q) => acc + q.a, 0) / w.length : NaN;
        };
        const m1a = mean(tEnd - P, tEnd), m0a = mean(tEnd - 2 * P, tEnd - P);
        if (Number.isFinite(m1a) && Number.isFinite(m0a) && s[0].t <= tEnd - 2 * P + P / 32) out.dadt = (m1a - m0a) / P;
      }
      return out;
    }).filter(Boolean);
  }

  /** The post-Newtonian expansion parameter: the largest Gm/(rc²) between masses and v²/c² about the centre of mass. */
  pnParameter()                                                    {
    const n = this.n, y = this.y, G = this.o.G, c2 = this.o.c * this.o.c;
    let pot = 0, sp = 0, M = 0;
    const P = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      M += Math.abs(this.m[i]);
      for (let d = 0; d < 3; d++) P[d] += Math.abs(this.m[i]) * y[3 * n + 3 * i + d];
    }
    const V = M > 0 ? P.map((q) => q / M) : [0, 0, 0];
    for (let i = 0; i < n; i++) {
      const vx = y[3 * n + 3 * i] - V[0], vy = y[3 * n + 3 * i + 1] - V[1], vz = y[3 * n + 3 * i + 2] - V[2];
      if (this.m[i] !== 0 || this.kind[i] === 'test') sp = Math.max(sp, (vx * vx + vy * vy + vz * vz) / c2);
      const L = this.treeNow ? this.lists : null;
      const jEnd = L ? L.start[i + 1] - L.start[i] : n - i - 1;
      for (let q = 0; q < jEnd; q++) {
        const j = L ? L.near[L.start[i] + q] : i + 1 + q;
        if (this.m[i] === 0 && this.m[j] === 0) continue;
        const r = Math.hypot(y[3 * i] - y[3 * j], y[3 * i + 1] - y[3 * j + 1], y[3 * i + 2] - y[3 * j + 2]);
        pot = Math.max(pot, (G * Math.abs(this.m[i] + this.m[j])) / (r * c2));
      }
    }
    return { potential: pot, speed: sp, max: Math.max(pot, sp) };
  }

  /** Newtonian energy and momentum (diagnostics). */
  totals() {
    const n = this.n, y = this.y, G = this.o.G;
    let E = 0;
    const P = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      const v2 = y[3 * n + 3 * i] ** 2 + y[3 * n + 3 * i + 1] ** 2 + y[3 * n + 3 * i + 2] ** 2;
      E += 0.5 * this.m[i] * v2;
      for (let d = 0; d < 3; d++) P[d] += this.m[i] * y[3 * n + 3 * i + d];
      for (let j = i + 1; j < n; j++) {
        const r = Math.hypot(y[3 * i] - y[3 * j], y[3 * i + 1] - y[3 * j + 1], y[3 * i + 2] - y[3 * j + 2]);
        E -= (G * this.m[i] * this.m[j]) / r;
      }
    }
    return { E, P };
  }
}
