// Built from core/presets.ts by scripts/build-core.mjs. Edit the .ts file, not this one.
// Starting scenes for the many-body sandbox, in SI units (metres, kilograms, seconds), ready for
// PNSim.setBodies(). Each is the relative orbit of two bodies started at periapsis with the centre of
// mass at rest at the origin (the same convention as the sandbox's own scenarios). Real values:
//   Earth: M⊕ = 5.9722e24 kg, R⊕ = 6.371e6 m; Moon: 7.342e22 kg, 1737.4 km, a = 384 400 km, e = 0.0549;
//   Sun: M☉ = GM☉/G, 6.957e8 m; Earth: a = 1 AU, e = 0.0167 (J2000 mean values, rounded).
// Holes are kind 'bh' (their radius is the horizon 2Gm/c²); the rest are 'star' with a physical radius.
import { CODATA, M_SUN, M_EARTH, R_EARTH, AU } from './units.js?v=202612232349';
import { periapsisState, circularSpeedPN } from './nbody.js?v=202612232349';

                             
             
            
              
              
                               
             
               
 

export const MOON = { m: 7.342e22, R: 1.7374e6, a: 3.844e8, e: 0.0549 };
export const EARTH_ORBIT = { a: AU, e: 0.0167 };

/** Two bodies on a relative orbit (a, e) starting at periapsis; the centre of mass is at rest at the origin. */
export function pairScene(
  G        ,
  c        ,
  m1        ,
  m2        ,
  a        ,
  e        ,
  one                     ,
  two                     ,
  pn = false,
)               {
  const Gm = G * (m1 + m2);
  const state = periapsisState(Gm, a, e);
  let v = state.v;
  if (pn && e === 0) v = [0, circularSpeedPN(Gm, a, (m1 * m2) / (m1 + m2) ** 2, c), 0];
  const f1 = m2 / (m1 + m2), f2 = m1 / (m1 + m2);
  const r = state.r;
  return [
    { id: 1, m: m1, x: r.map((q) => q * f1), v: v.map((q) => q * f1), kind: 'star', name: 'Body 1', ...one }              ,
    { id: 2, m: m2, x: r.map((q) => -q * f2), v: v.map((q) => -q * f2), kind: 'star', name: 'Body 2', ...two }              ,
  ];
}

/** Earth and the Moon, real masses, radii and orbit (the Moon is 1.0 % of Earth's mass). */
export function earthMoon(G = CODATA.G, c = CODATA.c)               {
  return pairScene(
    G, c, M_EARTH, MOON.m, MOON.a, MOON.e,
    { kind: 'star', R: R_EARTH, name: 'Earth' },
    { kind: 'star', R: MOON.R, name: 'Moon' },
  );
}

/** The Sun and the Earth on Earth's orbit (1 AU, e = 0.0167). */
export function sunEarth(G = CODATA.G, c = CODATA.c)               {
  return pairScene(
    G, c, M_SUN, M_EARTH, EARTH_ORBIT.a, EARTH_ORBIT.e,
    { kind: 'star', R: 6.957e8, name: 'Sun' },
    { kind: 'star', R: R_EARTH, name: 'Earth' },
  );
}

/**
 * Two 10-solar-mass black holes 10 000 km apart (about 170 times their combined Schwarzschild radius),
 * on a circular orbit with the 1PN speed. Gravitational waves shrink the orbit; by Peters' formula
 * it merges after about 1.0e5 s (about 28 hours) of simulated time. At this separation the 1PN and
 * 2.5PN terms are good to about 1 % in the inspiral rate; they are labelled Approximate in the sandbox.
 * (At 1000 km the merger takes 10 s but the PN error is ~10 %: too far off to present as exact.)
 */
export function binaryBH(G = CODATA.G, c = CODATA.c, a = 1e7)               {
  return pairScene(G, c, 10 * M_SUN, 10 * M_SUN, a, 0, { kind: 'bh', name: 'BH 10' }, { kind: 'bh', name: 'BH 10b' }, true);
}

/** Named starting scenes for the sandbox (PRESETS is already the metric catalogue's name). */
export const SCENE_PRESETS = {
  'earth-moon': { title: 'Earth and Moon', build: earthMoon },
  'sun-earth': { title: 'Sun and Earth', build: sunEarth },
  'binary-bh': { title: 'Two black holes (10 + 10 suns, 1000 km apart)', build: binaryBH },
}         ;
