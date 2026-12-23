// Built from core/catalogue.ts by scripts/build-core.mjs. Edit the .ts file, not this one.
// The metric catalogue. Every metric is written in geometric units (G = c = 1), lengths in
// metres, as plain expressions in the same language users type (so presets and typed metrics
// go through one parser, one compiler and the same SymPy printer).
//
// Each preset also carries "book checks": closed-form results from the literature that the
// workbench shows next to the computed numbers and the tests assert.

                                              
                                      
import { M_SUN, CODATA, LAMBDA_OBSERVED, YEAR, massToLength } from './units.js?v=202612230448';
                                              
                                            
import { horizons } from './kerr.js?v=202612230448';

                           
               
                
           
                                 
                
                                      
              
              
                                                  
                
                      
                    
                                                                
                       
               
 

                               
                            
              
                  
                                          
                 
                                
                   
                     
                                                      
                
 

/** A book check passes when it agrees to 1e-9 relative, or both sides are rounding noise. */
export function checkPasses(ck           , c              )                                                                   {
  const expected = ck.expected(c);
  const actual = ck.actual(c);
  const err = Math.abs(actual - expected);
  const scale = Math.max(Math.abs(expected), Math.abs(actual));
  const ok = err <= 1e-9 * scale + 1e3 * c.noise;
  return { expected, actual, ok, error: scale > 0 ? err / scale : 0 };
}

                            
                
                                     
                  
                                        
                                      
                                                                                          
                 
 

                         
             
               
                
                     
                                                                                            
                                                  
                                                  
                                                          
                                               
                     
                                                                                         
                                                 
                                                                    
                                                     
                                  
                                                            
                       
                                                                           
                                                  
                      
                     
 

const M1 = massToLength(M_SUN, CODATA); // 1 solar mass in metres, ≈ 1476.6 m
const sph = (f        )                         => ({ '0,0': `-(${f})`, '1,1': `1/(${f})`, '2,2': 'r^2', '3,3': 'r^2*sin(θ)^2' });
const SPH = ['t', 'r', 'θ', 'φ'];
const SPH_DIMS        = ['time', 'length', 'angle', 'angle'];
const grid = (rs          , ths          ) => rs.flatMap((r) => ths.map((th) => [0, r, th, 0.3]));
const ricciMax = (c              ) => Math.max(...c.Ricf.flat().map(Math.abs));
const zeroCheck = (label        , source        )            => ({ label, formula: 'R_μν = 0 (orthonormal frame)', expected: () => 0, actual: ricciMax, source });

const massParam = (value = M1, label = 'Mass M', min = 1e-3 * M1, max = 1e10 * M1)           => ({
  name: 'M', label, dim: 'mass', value, min, max, log: true, help: 'Mass of the central body. In geometric units it is the length GM/c² (1 M☉ ≈ 1.48 km).',
});

export const PRESETS           = [
  {
    id: 'minkowski',
    name: 'Minkowski (flat, spherical coordinates)',
    blurb: 'Empty, flat spacetime. The Christoffel symbols are not zero in spherical coordinates, but every curvature component is: a reminder that Γ depends on coordinates and curvature does not.',
    params: [],
    spec: () => ({ coords: SPH, params: [], g: sph('1') }),
    coordDims: () => SPH_DIMS,
    scale: () => 1000,
    scaleLabel: 'km',
    probe: () => [0, 5, 1.1, 0.3],
    samples: () => grid([0.5, 1, 5, 50], [0.6, 1.5]),
    observer: 'static',
    whatIf: () => [],
    checks: [{ label: 'Curvature', formula: 'R^a_bcd = 0 (shown: √|K|)', expected: () => 0, actual: (c) => Math.sqrt(Math.abs(c.curv.Kretschmann)), source: 'any textbook' }],
    references: 'Carroll §3.2 (Christoffels of flat space in polar coordinates).',
  },
  {
    id: 'schwarzschild',
    name: 'Schwarzschild',
    blurb: 'The vacuum outside any non-rotating, uncharged spherical mass (Birkhoff). Horizon at r = 2M, photon sphere at 3M, innermost stable orbit at 6M.',
    params: [massParam()],
    spec: () => ({ coords: SPH, params: ['M'], g: sph('1 - 2*M/r') }),
    coordDims: () => SPH_DIMS,
    scale: (p) => p.M,
    scaleLabel: 'M',
    probe: () => [0, 6, 1.1, 0.3],
    samples: () => grid([2.2, 3, 4, 6, 10, 30, 100], [0.6, Math.PI / 2]),
    observer: 'static',
    whatIf: () => [],
    checks: [
      zeroCheck('Ricci tensor (vacuum)', 'MTW §31.2'),
      { label: 'Kretschmann scalar', formula: 'K = 48 M² / r⁶', expected: (c) => (48 * c.p.M ** 2) / c.x[1] ** 6, actual: (c) => c.curv.Kretschmann, source: 'MTW eq. 31.4; Carroll eq. 5.103 (×G²/c⁴ in SI)' },
    ],
    references: 'Schwarzschild 1916; MTW ch. 31; Carroll ch. 5.',
  },
  {
    id: 'negative-mass',
    name: 'Negative-mass Schwarzschild',
    blurb: 'Schwarzschild with M < 0: an exact vacuum solution that repels everything, with no horizon and a naked singularity at r = 0. No known matter has negative mass.',
    params: [{ ...massParam(-M1, 'Mass M (negative)', -1e10 * M1, -1e-3 * M1), log: false, min: -100 * M1, max: -0.01 * M1 }],
    spec: () => ({ coords: SPH, params: ['M'], g: sph('1 - 2*M/r') }),
    coordDims: () => SPH_DIMS,
    scale: (p) => Math.abs(p.M),
    scaleLabel: '|M|',
    probe: () => [0, 3, 1.1, 0.3],
    samples: () => grid([0.3, 1, 3, 10, 30], [0.6, Math.PI / 2]),
    observer: 'static',
    whatIf: () => ['negative mass'],
    checks: [
      zeroCheck('Ricci tensor (vacuum)', 'Bondi 1957'),
      { label: 'Kretschmann scalar', formula: 'K = 48 M² / r⁶', expected: (c) => (48 * c.p.M ** 2) / c.x[1] ** 6, actual: (c) => c.curv.Kretschmann, source: 'same form as Schwarzschild' },
    ],
    references: 'Bondi, Rev. Mod. Phys. 29, 423 (1957).',
  },
  {
    id: 'kerr',
    name: 'Kerr (rotating, Boyer–Lindquist)',
    blurb: 'A rotating black hole, spin a = χM. Vacuum, but the off-diagonal g_tφ drags frames; inside the ergosphere nothing can stay at rest.',
    params: [
      massParam(),
      { name: 'chi', label: 'Spin χ = a/M', dim: 'none', value: 0.9, min: -1.2, max: 1.2, help: 'Dimensionless spin. |χ| ≤ 1 is a black hole; |χ| > 1 is a naked singularity.' },
    ],
    spec: () => ({
      coords: SPH,
      params: ['M', 'chi'],
      defs: [['a', 'chi*M'], ['Σ', 'r^2 + a^2*cos(θ)^2'], ['Δ', 'r^2 - 2*M*r + a^2']],
      g: {
        '0,0': '-(1 - 2*M*r/Σ)',
        '0,3': '-2*M*a*r*sin(θ)^2/Σ',
        '1,1': 'Σ/Δ',
        '2,2': 'Σ',
        '3,3': '(r^2 + a^2 + 2*M*a^2*r*sin(θ)^2/Σ)*sin(θ)^2',
      },
    }),
    coordDims: () => SPH_DIMS,
    scale: (p) => p.M,
    scaleLabel: 'M',
    probe: () => [0, 6, 1.1, 0.3],
    samples: () => grid([2.5, 3, 4, 6, 10, 30, 100], [0.4, 1.0, Math.PI / 2]),
    observer: 'static',
    whatIf: (p) => (Math.abs(p.chi) > 1 ? ['|χ| > 1: naked singularity (cosmic censorship)'] : []),
    checks: [
      zeroCheck('Ricci tensor (vacuum)', 'Kerr 1963'),
      {
        label: 'Kretschmann scalar',
        formula: 'K = 48M²(r⁶ − 15a²r⁴cos²θ + 15a⁴r²cos⁴θ − a⁶cos⁶θ)/Σ⁶',
        expected: (c) => {
          const a = c.p.chi * c.p.M;
          const r = c.x[1];
          const C = Math.cos(c.x[2]) ** 2;
          const S = r * r + a * a * C;
          return (48 * c.p.M ** 2 * (r ** 6 - 15 * a * a * r ** 4 * C + 15 * a ** 4 * r * r * C * C - a ** 6 * C ** 3)) / S ** 6;
        },
        actual: (c) => c.curv.Kretschmann,
        source: 'Henry, ApJ 535, 350 (2000), eq. 1',
      },
    ],
    references: 'Kerr 1963; Boyer & Lindquist 1967; Carroll §6.6.',
  },
  {
    id: 'kerr-newman-de-sitter',
    name: 'Kerr–Newman–de Sitter (spin, charge, Λ)',
    blurb: 'The most general stationary black hole of Einstein–Maxwell theory with Λ (Carter 1968): mass, spin, charge and a cosmological constant. The Play view ray-traces this metric exactly.',
    params: [
      massParam(),
      { name: 'chi', label: 'Spin χ = a/M', dim: 'none', value: 0.7, min: -1.2, max: 1.2, help: 'Dimensionless spin; a² + Q² ≤ M² (for small Λ) is a black hole.' },
      { name: 'q', label: 'Charge Q/M', dim: 'none', value: 0.4, min: 0, max: 1.5, help: 'Charge in units of the mass (geometric, Gaussian).' },
      { name: 'Lambda', label: 'Λ', dim: 'invArea', value: 1e-9, min: 1e-60, max: 1e-6, log: true, help: 'Cosmological constant (1/m²). Exaggerated by default so it shows.' },
    ],
    spec: () => ({
      coords: SPH,
      params: ['M', 'chi', 'q', 'Lambda'],
      defs: [
        ['a', 'chi*M'],
        ['Q', 'q*M'],
        ['Σ', 'r^2 + a^2*cos(θ)^2'],
        ['Δr', '(r^2 + a^2)*(1 - Lambda*r^2/3) - 2*M*r + Q^2'],
        ['Δθ', '1 + Lambda*a^2*cos(θ)^2/3'],
        ['Ξ', '1 + Lambda*a^2/3'],
      ],
      g: {
        '0,0': '(-Δr + Δθ*a^2*sin(θ)^2)/(Ξ^2*Σ)',
        '0,3': 'a*sin(θ)^2*(Δr - Δθ*(r^2 + a^2))/(Ξ^2*Σ)',
        '1,1': 'Σ/Δr',
        '2,2': 'Σ/Δθ',
        '3,3': 'sin(θ)^2*(Δθ*(r^2 + a^2)^2 - Δr*a^2*sin(θ)^2)/(Ξ^2*Σ)',
      },
    }),
    coordDims: () => SPH_DIMS,
    scale: (p) => p.M,
    scaleLabel: 'M',
    probe: () => [0, 6, 1.1, 0.3],
    samples: () => grid([2.5, 3, 4, 6, 10, 20], [0.5, 1.1, Math.PI / 2]),
    observer: 'static',
    lambdaParam: 'Lambda',
    whatIf: (p) => {
      const H = horizons({ M: 1, a: p.chi, Q: p.q, Lambda: p.Lambda * p.M * p.M });
      return H.outer === null ? ['no event horizon: naked singularity (cosmic censorship)'] : [];
    },
    checks: [
      { label: 'Ricci scalar', formula: 'R = 4Λ (Maxwell stress is traceless)', expected: (c) => 4 * c.p.Lambda, actual: (c) => c.curv.R, source: 'Carter 1968' },
      { label: 'Trace of T', formula: 'T^μ_μ = 0', expected: () => 0, actual: (c) => -c.Tf[0][0] + c.Tf[1][1] + c.Tf[2][2] + c.Tf[3][3], source: 'Maxwell stress is traceless' },
      {
        label: 'Energy density (principal frame)',
        formula: 'ρ = Q² / (8π Σ²)',
        expected: (c) => {
          const a = c.p.chi * c.p.M, r = c.x[1];
          const S = r * r + a * a * Math.cos(c.x[2]) ** 2;
          return (c.p.q * c.p.M) ** 2 / (8 * Math.PI * S * S);
        },
        actual: (c) => c.analysis.rho ?? NaN,
        source: 'Kerr–Newman field: E² + B² = Q²/Σ² in the Carter frame (MTW §33.2)',
      },
    ],
    references: 'Carter, Commun. Math. Phys. 10, 280 (1968); Newman et al. 1965; Griffiths & Podolský §9.',
  },
  {
    id: 'reissner-nordstrom',
    name: 'Reissner–Nordström (charged)',
    blurb: 'A charged, non-rotating black hole. Not vacuum: the electric field carries energy, so T_μν is the traceless electromagnetic stress ρ = −p_r = p_t = Q²/(8πr⁴).',
    params: [
      massParam(),
      { name: 'q', label: 'Charge Q/M', dim: 'none', value: 0.6, min: 0, max: 1.5, help: 'Charge in units of the mass (geometric, Gaussian). Q > M is a naked singularity.' },
    ],
    spec: () => ({ coords: SPH, params: ['M', 'q'], defs: [['Q', 'q*M']], g: sph('1 - 2*M/r + Q^2/r^2') }),
    coordDims: () => SPH_DIMS,
    scale: (p) => p.M,
    scaleLabel: 'M',
    probe: () => [0, 6, 1.1, 0.3],
    samples: () => grid([2.2, 3, 4, 6, 10, 30], [0.6, Math.PI / 2]),
    observer: 'static',
    whatIf: (p) => (p.q > 1 ? ['Q > M: naked singularity (cosmic censorship)'] : []),
    checks: [
      { label: 'Energy density', formula: 'ρ = Q² / (8π r⁴)', expected: (c) => (c.p.q * c.p.M) ** 2 / (8 * Math.PI * c.x[1] ** 4), actual: (c) => c.analysis.rho ?? NaN, source: 'Carroll eq. 6.94; MTW §32' },
      { label: 'Radial pressure', formula: 'p_r = −ρ', expected: (c) => -((c.p.q * c.p.M) ** 2) / (8 * Math.PI * c.x[1] ** 4), actual: (c) => c.Tf[1][1], source: 'EM stress along the field' },
      { label: 'Trace of T', formula: 'T^μ_μ = 0', expected: () => 0, actual: (c) => -c.Tf[0][0] + c.Tf[1][1] + c.Tf[2][2] + c.Tf[3][3], source: 'Maxwell stress is traceless' },
    ],
    references: 'Reissner 1916, Nordström 1918; Carroll §6.5.',
  },
  {
    id: 'de-sitter',
    name: 'de Sitter (static patch)',
    blurb: 'Empty space with only a cosmological constant: R_μν = Λ g_μν, R = 4Λ. A cosmological horizon at r = √(3/Λ).',
    params: [{ name: 'Lambda', label: 'Λ', dim: 'invArea', value: LAMBDA_OBSERVED, min: 1e-60, max: 1e-6, log: true, help: 'Cosmological constant (1/m²). The observed value is about 1.1×10⁻⁵² m⁻².' }],
    spec: () => ({ coords: SPH, params: ['Lambda'], g: sph('1 - Lambda*r^2/3') }),
    coordDims: () => SPH_DIMS,
    scale: (p) => 1 / Math.sqrt(p.Lambda),
    scaleLabel: '1/√Λ',
    probe: () => [0, 0.5, 1.1, 0.3],
    samples: () => grid([0.05, 0.3, 0.8, 1.5], [0.6, Math.PI / 2]),
    observer: 'static',
    lambdaParam: 'Lambda',
    whatIf: () => [],
    checks: [
      { label: 'Ricci scalar', formula: 'R = 4Λ', expected: (c) => 4 * c.p.Lambda, actual: (c) => c.curv.R, source: 'Carroll §8.3' },
      { label: 'R_θθ', formula: 'R_μν = Λ g_μν (θθ)', expected: (c) => c.p.Lambda * c.curv.g[2][2], actual: (c) => c.curv.Ricci[2][2], source: 'Carroll eq. 8.5' },
      { label: 'R_tt', formula: 'R_μν = Λ g_μν (tt)', expected: (c) => c.p.Lambda * c.curv.g[0][0], actual: (c) => c.curv.Ricci[0][0], source: 'Carroll eq. 8.5' },
    ],
    references: 'de Sitter 1917; Carroll §8.3; Hawking & Ellis §5.2.',
  },
  {
    id: 'schwarzschild-de-sitter',
    name: 'Schwarzschild–de Sitter (Kottler)',
    blurb: 'A black hole in a universe with Λ: f(r) = 1 − 2M/r − Λr²/3. Vacuum with a cosmological constant.',
    params: [massParam(), { name: 'Lambda', label: 'Λ', dim: 'invArea', value: 1e-9, min: 1e-60, max: 1e-6, log: true, help: 'Cosmological constant (1/m²). Exaggerated by default so it shows; set 1.1×10⁻⁵² for ours.' }],
    spec: () => ({ coords: SPH, params: ['M', 'Lambda'], g: sph('1 - 2*M/r - Lambda*r^2/3') }),
    coordDims: () => SPH_DIMS,
    scale: (p) => p.M,
    scaleLabel: 'M',
    probe: () => [0, 6, 1.1, 0.3],
    samples: () => grid([2.5, 4, 6, 10], [0.6, Math.PI / 2]),
    observer: 'static',
    lambdaParam: 'Lambda',
    whatIf: () => [],
    checks: [
      { label: 'Ricci scalar', formula: 'R = 4Λ', expected: (c) => 4 * c.p.Lambda, actual: (c) => c.curv.R, source: 'Kottler 1918' },
      { label: 'R_rr', formula: 'R_μν = Λ g_μν (rr)', expected: (c) => c.p.Lambda * c.curv.g[1][1], actual: (c) => c.curv.Ricci[1][1], source: 'vacuum with Λ' },
    ],
    references: 'Kottler 1918; Rindler §15.',
  },
  {
    id: 'flrw',
    name: 'FLRW (power-law a ∝ tⁿ, any k)',
    blurb: 'A homogeneous, isotropic universe. G_tt gives the first Friedmann equation, G_ii the second: n = 2/3 is matter, n = 1/2 radiation.',
    params: [
      { name: 'n', label: 'Exponent n (a ∝ tⁿ)', dim: 'none', value: 2 / 3, min: 0.1, max: 2, help: 'n = 2/3: pressure-free matter (dust); n = 1/2: radiation; n > 1: accelerating.' },
      { name: 't0', label: 'Time t₀ (a = 1)', dim: 'time', value: 13.8e9 * YEAR * CODATA.c, min: 1e3 * YEAR * CODATA.c, max: 1e11 * YEAR * CODATA.c, log: true, help: 'The time at which the scale factor is 1.' },
      { name: 'k', label: 'Curvature k', dim: 'none', value: 0, min: -1, max: 1, integer: true, help: '−1 open, 0 flat, +1 closed.' },
      { name: 'R0', label: 'Curvature radius R₀', dim: 'length', value: 1e27, min: 1e20, max: 1e30, log: true, help: 'Spatial curvature is k/R₀² (comoving).' },
      { name: 'Lambda', label: 'Λ', dim: 'invArea', value: 0, min: 0, max: 1e-50, help: 'Cosmological constant in the field equations (1/m²).' },
    ],
    spec: () => ({
      coords: SPH,
      params: ['n', 't0', 'k', 'R0', 'Lambda'],
      defs: [['a', '(t/t0)^n'], ['K', 'k/R0^2']],
      g: { '0,0': '-1', '1,1': 'a^2/(1 - K*r^2)', '2,2': 'a^2*r^2', '3,3': 'a^2*r^2*sin(θ)^2' },
    }),
    coordDims: () => SPH_DIMS,
    scale: (p) => p.t0,
    scaleLabel: 't₀ (c·t₀ for lengths)',
    probe: () => [1, 0.01, 1.1, 0.3],
    samples: () => [0.2, 0.5, 1, 2].flatMap((t) => [0.001, 0.01, 0.1].map((r) => [t, r, 1.1, 0.3])),
    observer: 'static',
    lambdaParam: 'Lambda',
    whatIf: () => [],
    checks: [
      {
        label: '1st Friedmann equation',
        formula: '8πρ = 3(ȧ/a)² + 3k/(R₀²a²) − Λ',
        expected: (c) => {
          const { n, t0, k, R0, Lambda } = c.p;
          const t = c.x[0];
          const a = (t / t0) ** n;
          return (3 * (n / t) ** 2 + (3 * k) / (R0 * R0 * a * a) - Lambda) / (8 * Math.PI);
        },
        actual: (c) => c.Tf[0][0],
        source: 'Carroll eq. 8.46',
      },
      {
        label: '2nd Friedmann equation',
        formula: '8πp = −2ä/a − (ȧ/a)² − k/(R₀²a²) + Λ',
        expected: (c) => {
          const { n, t0, k, R0, Lambda } = c.p;
          const t = c.x[0];
          const a = (t / t0) ** n;
          return (-2 * n * (n - 1) / (t * t) - (n / t) ** 2 - k / (R0 * R0 * a * a) + Lambda) / (8 * Math.PI);
        },
        actual: (c) => c.Tf[1][1],
        source: 'Carroll eq. 8.47 (combined with 8.46)',
      },
    ],
    references: 'Friedmann 1922; Lemaître; Robertson; Walker; Carroll ch. 8.',
  },
  {
    id: 'lcdm',
    name: 'Flat ΛCDM (dust + Λ)',
    blurb: 'Our universe on large scales, ignoring radiation: a(t) ∝ sinh^(2/3)(3/2 √(Λ/3) t). The implied matter is pressure-free dust, and Λ does the accelerating.',
    params: [{ name: 'Lambda', label: 'Λ', dim: 'invArea', value: LAMBDA_OBSERVED, min: 1e-60, max: 1e-40, log: true, help: 'Cosmological constant (1/m²).' }],
    spec: () => ({
      coords: SPH,
      params: ['Lambda'],
      defs: [['a', 'sinh(3/2*sqrt(Lambda/3)*t)^(2/3)']],
      g: { '0,0': '-1', '1,1': 'a^2', '2,2': 'a^2*r^2', '3,3': 'a^2*r^2*sin(θ)^2' },
    }),
    coordDims: () => SPH_DIMS,
    scale: (p) => 1 / (1.5 * Math.sqrt(p.Lambda / 3)),
    scaleLabel: '2/(3√(Λ/3))',
    probe: () => [1, 0.01, 1.1, 0.3],
    samples: () => [0.1, 0.5, 1, 2, 4].flatMap((t) => [[t, 0.01, 1.1, 0.3]]),
    observer: 'static',
    lambdaParam: 'Lambda',
    whatIf: () => [],
    checks: [
      { label: 'Pressure (dust)', formula: 'p = 0', expected: () => 0, actual: (c) => c.Tf[1][1], source: 'ΛCDM: matter is pressure-free' },
      {
        label: 'Matter density',
        formula: '8πρ = Λ / sinh²(3/2 √(Λ/3) t)',
        expected: (c) => c.p.Lambda / Math.sinh(1.5 * Math.sqrt(c.p.Lambda / 3) * c.x[0]) ** 2 / (8 * Math.PI),
        actual: (c) => c.Tf[0][0],
        source: 'from the Friedmann equation with H = √(Λ/3) coth(…)',
      },
    ],
    references: 'Carroll §8.7; Peebles, Principles of Physical Cosmology.',
  },
  {
    id: 'morris-thorne',
    name: 'Morris–Thorne wormhole',
    blurb: 'A traversable wormhole with shape function b(r) = b₀(r/b₀)^q and redshift Φ(r) = φ₀ b₀/r. Its throat at r = b₀ needs matter with ρ + p_r < 0: the null energy condition fails.',
    params: [
      { name: 'b0', label: 'Throat radius b₀', dim: 'length', value: 1000, min: 1, max: 1e9, log: true, help: 'Radius of the throat.' },
      { name: 'q', label: 'Shape exponent q', dim: 'none', value: -1, min: -3, max: 0.9, help: 'b(r) = b₀(r/b₀)^q; q = −1 is the Ellis wormhole. Must be < 1 (flaring out).' },
      { name: 'phi0', label: 'Redshift φ₀', dim: 'none', value: 0, min: -1, max: 1, help: 'Φ(r) = φ₀ b₀/r; 0 means no tidal redshift.' },
    ],
    spec: () => ({
      coords: SPH,
      params: ['b0', 'q', 'phi0'],
      defs: [['b', 'b0*(r/b0)^q'], ['Φ', 'phi0*b0/r']],
      g: { '0,0': '-exp(2*Φ)', '1,1': '1/(1 - b/r)', '2,2': 'r^2', '3,3': 'r^2*sin(θ)^2' },
    }),
    coordDims: () => SPH_DIMS,
    scale: (p) => p.b0,
    scaleLabel: 'b₀',
    probe: () => [0, 1.5, 1.1, 0.3],
    samples: () => grid([1.001, 1.1, 1.5, 3, 10], [0.6, Math.PI / 2]),
    observer: 'static',
    whatIf: () => ['wormhole (exotic matter)'],
    checks: [
      {
        label: 'Energy density',
        formula: "ρ = b′/(8πr²)",
        expected: (c) => {
          const { b0, q } = c.p;
          const r = c.x[1];
          return (q * (r / b0) ** (q - 1)) / (8 * Math.PI * r * r);
        },
        actual: (c) => c.Tf[0][0],
        source: 'Morris & Thorne, Am. J. Phys. 56, 395 (1988), eq. 14',
      },
      {
        label: 'Radial pressure',
        formula: 'p_r = −b/(8πr³) + 2(1 − b/r)Φ′/(8πr)',
        expected: (c) => {
          const { b0, q, phi0 } = c.p;
          const r = c.x[1];
          const b = b0 * (r / b0) ** q;
          const dPhi = (-phi0 * b0) / (r * r);
          return (-b / r ** 3 + (2 * (1 - b / r) * dPhi) / r) / (8 * Math.PI);
        },
        actual: (c) => c.Tf[1][1],
        source: 'Morris & Thorne 1988, eq. 14',
      },
    ],
    references: 'Morris & Thorne, Am. J. Phys. 56, 395 (1988); Visser, Lorentzian Wormholes.',
  },
  {
    id: 'alcubierre',
    name: 'Alcubierre warp bubble',
    blurb: 'A bubble of flat space carried along x at speed v by contracting space in front and expanding it behind. Eulerian observers measure negative energy density in the bubble wall.',
    params: [
      { name: 'v', label: 'Bubble speed v', dim: 'velocity', value: 0.5, min: 0, max: 5, help: 'Speed of the bubble centre (can exceed c: the metric does not forbid it).' },
      { name: 'R', label: 'Bubble radius R', dim: 'length', value: 100, min: 1, max: 1e6, log: true, help: 'Radius of the bubble.' },
      { name: 'sigma', label: 'Wall sharpness σR', dim: 'none', value: 8, min: 1, max: 40, help: 'σ·R: larger makes a thinner wall.' },
    ],
    spec: () => ({
      coords: ['t', 'x', 'y', 'z'],
      params: ['v', 'R', 'sigma'],
      defs: [
        ['s', 'sigma/R'],
        ['xs', 'v*t'],
        ['rs', 'sqrt((x - xs)^2 + y^2 + z^2)'],
        ['f', '(tanh(s*(rs + R)) - tanh(s*(rs - R)))/(2*tanh(s*R))'],
      ],
      g: { '0,0': '-(1 - v^2*f^2)', '0,1': '-v*f', '1,1': '1', '2,2': '1', '3,3': '1' },
    }),
    coordDims: () => ['time', 'length', 'length', 'length'],
    scale: (p) => p.R,
    scaleLabel: 'R',
    probe: () => [0, 0.3, 0.95, 0],
    samples: () => [[0, 0.3, 0.95, 0], [0, 1, 0.2, 0.1], [0, -0.5, 0.8, 0.3], [0, 2, 0.5, 0], [0, 0.1, 0.1, 0.05]],
    observer: 'eulerian',
    whatIf: () => ['warp drive (exotic matter)'],
    checks: [
      {
        label: 'Eulerian energy density',
        formula: 'ρ = −(1/8π) v² (y²+z²)/(4 r_s²) (df/dr_s)²',
        expected: (c) => {
          const { v, R, sigma } = c.p;
          const s = sigma / R;
          const [t, x, y, z] = c.x;
          const rs = Math.hypot(x - v * t, y, z);
          const dfdr = (s * (Math.cosh(s * (rs - R)) ** -2 - Math.cosh(s * (rs + R)) ** -2)) / (2 * Math.tanh(s * R)) * -1;
          return (-(v * v) * (y * y + z * z) * dfdr * dfdr) / (4 * rs * rs) / (8 * Math.PI);
        },
        actual: (c) => c.Tf[0][0],
        source: 'Alcubierre, Class. Quantum Grav. 11, L73 (1994), eq. 19',
      },
    ],
    references: 'Alcubierre 1994; Pfenning & Ford 1997.',
  },
  {
    id: 'tangherlini',
    name: 'Tangherlini (D-dimensional black hole)',
    blurb: 'Schwarzschild in D spacetime dimensions: f = 1 − (r_h/r)^(D−3). Gravity falls as 1/r^(D−2); for D ≥ 5 there are no stable circular orbits.',
    params: [
      { name: 'D', label: 'Dimensions D', dim: 'none', value: 5, min: 4, max: 7, integer: true, structural: true, help: 'Number of spacetime dimensions (4 = ordinary Schwarzschild).' },
      { name: 'rh', label: 'Horizon radius r_h', dim: 'length', value: 2 * M1, min: 1, max: 1e12, log: true, help: 'Radius of the horizon.' },
    ],
    spec: (p) => {
      const D = Math.round(p.D);
      const angles = Array.from({ length: D - 2 }, (_, i) => `θ${i + 1}`);
      const g                         = { '0,0': `-(1 - (rh/r)^${D - 3})`, '1,1': `1/(1 - (rh/r)^${D - 3})` };
      angles.forEach((_, i) => {
        const sines = angles.slice(0, i).map((a) => `sin(${a})^2`);
        g[`${i + 2},${i + 2}`] = ['r^2', ...sines].join('*');
      });
      return { coords: ['t', 'r', ...angles], params: ['rh'], g };
    },
    coordDims: (p) => ['time', 'length', ...Array.from({ length: Math.round(p.D) - 2 }, () => 'angle'       )],
    scale: (p) => p.rh,
    scaleLabel: 'r_h',
    probe: (p) => [0, 3, ...Array.from({ length: Math.round(p.D) - 2 }, (_, i) => 1.1 - 0.1 * i)],
    samples: (p) => [1.2, 2, 3, 10].map((r) => [0, r, ...Array.from({ length: Math.round(p.D) - 2 }, (_, i) => 1.1 - 0.1 * i)]),
    observer: 'static',
    whatIf: (p) => (Math.round(p.D) !== 4 ? [`extra dimensions (D = ${Math.round(p.D)})`] : []),
    checks: [
      zeroCheck('Ricci tensor (vacuum in D dimensions)', 'Tangherlini 1963'),
      {
        label: 'Kretschmann scalar',
        formula: 'K = (D−1)(D−2)²(D−3) r_h^(2D−6) / r^(2D−2)',
        expected: (c) => {
          const D = Math.round(c.p.D);
          return ((D - 1) * (D - 2) ** 2 * (D - 3) * c.p.rh ** (2 * D - 6)) / c.x[1] ** (2 * D - 2);
        },
        actual: (c) => c.curv.Kretschmann,
        source: 'Tangherlini, Nuovo Cimento 27, 636 (1963); reduces to 12 r_h²/r⁶ for D = 4',
      },
    ],
    references: 'Tangherlini 1963; Emparan & Reall, Living Rev. Rel. 11, 6 (2008).',
  },
];

export const presetById = (id        ) => PRESETS.find((p) => p.id === id);

export function defaults(p        )                         {
  return Object.fromEntries(p.params.map((d) => [d.name, d.value]));
}

/** Convert a probe/sample point given in preset units (scale for lengths and times) to geometric metres. */
export function toGeometricPoint(p        , values                        , rel          )           {
  const L = p.scale(values);
  const dims = p.coordDims(values);
  return rel.map((v, i) => (dims[i] === 'length' || dims[i] === 'time' ? v * L : v));
}
