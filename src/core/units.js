// Built from core/units.ts by scripts/build-core.mjs. Edit the .ts file, not this one.
// Units. The core computes in geometric units (G = c = 1) with lengths in metres: a mass M
// becomes the length GM/c², a time t becomes ct, a charge Q becomes Q√(G/(4πε₀))/c², and
// curvature (and T_μν in these units) is in 1/m². This module converts at the UI boundary
// using the current constants, so changing c or G (What-if) changes every conversion.

                            
                            
            
                                       
            
                                                           
                 
 

/** CODATA 2018 (c exact) and the Planck 2018 cosmological constant. */
export const CODATA                      = Object.freeze({ c: 299792458, G: 6.6743e-11, Lambda: 0 });
export const LAMBDA_OBSERVED = 1.1056e-52; // 1/m² (Planck 2018, Λ = 3 H0² Ω_Λ / c²)
export const EPS0 = 8.8541878128e-12; // F/m
export const GM_SUN = 1.32712440018e20; // m³/s² (IAU)
export const M_SUN = GM_SUN / CODATA.G; // kg, ≈ 1.98841e30
export const M_EARTH = 5.9722e24; // kg
export const R_EARTH = 6.371e6; // m
export const R_SUN = 6.957e8; // m (IAU nominal)
export const AU = 1.495978707e11; // m
export const LIGHT_YEAR = 9.4607304725808e15; // m
export const PARSEC = 3.0856775814913673e16; // m
export const YEAR = 3.15576e7; // s (Julian)
export const DAY = 86400;

export function isCodata(k           )          {
  return k.c === CODATA.c && k.G === CODATA.G && (k.Lambda === 0 || k.Lambda === LAMBDA_OBSERVED);
}

/** κ = 8πG/c⁴ in s² kg⁻¹ m⁻¹ (the coupling between curvature and energy). */
export const kappa = (k           ) => (8 * Math.PI * k.G) / k.c ** 4;

// --- geometric ↔ SI ---
export const massToLength = (kg        , k           ) => (k.G * kg) / (k.c * k.c);
export const lengthToMass = (m        , k           ) => (m * k.c * k.c) / k.G;
export const timeToLength = (s        , k           ) => k.c * s;
export const lengthToTime = (m        , k           ) => m / k.c;
export const chargeToLength = (C        , k           ) => (C * Math.sqrt(k.G / (4 * Math.PI * EPS0))) / (k.c * k.c);
export const lengthToCharge = (m        , k           ) => (m * k.c * k.c) / Math.sqrt(k.G / (4 * Math.PI * EPS0));
export const velocityToGeometric = (mps        , k           ) => mps / k.c;
export const geometricToVelocity = (beta        , k           ) => beta * k.c;
/** A geometric energy density / pressure / stress (1/m², as in G_μν = 8π T_μν) in J/m³ = Pa. */
export const geometricToEnergyDensity = (perM2        , k           ) => (perM2 * k.c ** 4) / k.G;
export const energyDensityToGeometric = (Jm3        , k           ) => (Jm3 * k.G) / k.c ** 4;
/** Energy density (J/m³) as mass density (kg/m³). */
export const energyToMassDensity = (Jm3        , k           ) => Jm3 / (k.c * k.c);
/** Schwarzschild radius 2GM/c² in metres. */
export const schwarzschildRadius = (kg        , k           ) => 2 * massToLength(kg, k);

// --- dimensions of quantities shown in the workbench ---
                 
                          
            
                                                
            
                                            
                              
                                            
                                                                         
                                    
                                              
           
           

                                                      

/** geometric → SI number for a dimension */
export function toSI(v        , dim     , k           )         {
  switch (dim) {
    case 'mass':
      return lengthToMass(v, k);
    case 'time':
      return lengthToTime(v, k);
    case 'charge':
      return lengthToCharge(v, k);
    case 'velocity':
      return geometricToVelocity(v, k);
    case 'energyDensity':
      return geometricToEnergyDensity(v, k);
    default:
      return v;
  }
}

/** SI → geometric number for a dimension */
export function fromSI(v        , dim     , k           )         {
  switch (dim) {
    case 'mass':
      return massToLength(v, k);
    case 'time':
      return timeToLength(v, k);
    case 'charge':
      return chargeToLength(v, k);
    case 'velocity':
      return velocityToGeometric(v, k);
    case 'energyDensity':
      return energyDensityToGeometric(v, k);
    default:
      return v;
  }
}

const SI_UNIT                      = {
  mass: 'kg', length: 'm', time: 's', charge: 'C', velocity: 'm/s', invLength: '1/m', invArea: '1/m²', curvature: '1/m²',
  invArea2: '1/m⁴', energyDensity: 'J/m³', angle: 'rad', none: '',
};
const GEO_UNIT                      = {
  mass: 'm', length: 'm', time: 'm', charge: 'm', velocity: 'c', invLength: '1/m', invArea: '1/m²', curvature: '1/m²',
  invArea2: '1/m⁴', energyDensity: '1/m²', angle: 'rad', none: '',
};

                        
                
               
 

/** Human-friendly choice of unit for a value given in SI. */
function human(si        , dim     )        {
  const a = Math.abs(si);
  switch (dim) {
    case 'mass':
      if (a >= 1e-3 * M_SUN) return { value: si / M_SUN, unit: 'M☉' };
      if (a >= 1e-3 * M_EARTH) return { value: si / M_EARTH, unit: 'M⊕' };
      if (a >= 1000) return { value: si / 1000, unit: 't' };
      return { value: si, unit: 'kg' };
    case 'length':
      if (a >= 0.1 * PARSEC) return a >= 1e5 * PARSEC ? { value: si / (1e6 * PARSEC), unit: 'Mpc' } : { value: si / LIGHT_YEAR, unit: 'ly' };
      if (a >= 0.01 * AU) return { value: si / AU, unit: 'AU' };
      if (a >= 1000) return { value: si / 1000, unit: 'km' };
      if (a >= 1 || a === 0) return { value: si, unit: 'm' };
      if (a >= 1e-3) return { value: si * 100, unit: 'cm' };
      return { value: si, unit: 'm' };
    case 'time':
      if (a >= 0.5 * YEAR) return a >= 1e8 * YEAR ? { value: si / (1e9 * YEAR), unit: 'Gyr' } : { value: si / YEAR, unit: 'yr' };
      if (a >= DAY) return { value: si / DAY, unit: 'd' };
      if (a >= 3600) return { value: si / 3600, unit: 'h' };
      if (a >= 1 || a === 0) return { value: si, unit: 's' };
      if (a >= 1e-3) return { value: si * 1e3, unit: 'ms' };
      return { value: si * 1e6, unit: 'µs' };
    case 'velocity':
      return { value: si / CODATA.c, unit: 'c₀' };
    case 'energyDensity':
      // as an equivalent mass density, which people can picture (water = 1000 kg/m³)
      return { value: si / CODATA.c ** 2, unit: 'kg/m³ (÷c²)' };
    case 'angle':
      return { value: (si * 180) / Math.PI, unit: '°' };
    default:
      return { value: si, unit: SI_UNIT[dim] };
  }
}

/** Convert a geometric value for display in a unit system. */
export function show(geo        , dim     , system            , k           )        {
  if (system === 'geometric') return { value: geo, unit: GEO_UNIT[dim] };
  const si = toSI(geo, dim, k);
  if (system === 'si') return { value: si, unit: SI_UNIT[dim] };
  return human(si, dim);
}

/** Parse a value typed in a unit system back to geometric (human uses the unit shown). */
export function fromShown(value        , unit        , dim     , k           )         {
  const table                         = {
    'M☉': M_SUN, 'M⊕': M_EARTH, t: 1000, kg: 1, Mpc: 1e6 * PARSEC, ly: LIGHT_YEAR, AU, km: 1000, m: 1, cm: 0.01,
    Gyr: 1e9 * YEAR, yr: YEAR, d: DAY, h: 3600, s: 1, ms: 1e-3, 'µs': 1e-6, 'c₀': CODATA.c, '°': Math.PI / 180, rad: 1,
  };
  if (dim === 'velocity' && unit === 'c') return value;
  if (unit === GEO_UNIT[dim] && unit !== SI_UNIT[dim]) return value; // geometric
  const f = table[unit] ?? 1;
  return fromSI(value * f, dim, k);
}

/** Compact number formatting: 3 significant figures, exponent form outside 1e-3..1e5. */
export function fmt(v        , digits = 3)         {
  if (!Number.isFinite(v)) return Number.isNaN(v) ? '—' : v > 0 ? '∞' : '−∞';
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a >= 1e-3 && a < 1e5) {
    const s = Number(v.toPrecision(digits)).toString();
    return s.replace('-', '−');
  }
  const [m, e] = v.toExponential(digits - 1).split('e');
  return `${m.replace('-', '−')}×10${superscript(Number(e))}`;
}

const SUP                         = { '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };
const superscript = (n        ) => String(n).split('').map((c) => SUP[c] ?? c).join('');
