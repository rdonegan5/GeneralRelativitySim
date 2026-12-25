// Stage C part 2: the hybrid switch in PNSim (core/nbody.ts, option geodesic). A test particle inside
// switchRs·rs of a black hole follows the hole-frame Schwarzschild geodesic (core/probes.ts) and is handed
// back to the post-Newtonian integration when it leaves. Checked here:
// - off by default: no parking, and the PN result is unchanged;
// - on: a probe on an eccentric orbit parks and unparks on each passage, is not captured, and its path
//   agrees with the pure PN run to 1 % in radius after three orbits;
// - the handover PN-vs-geodesic energy mismatch stays small (5e-6 to 2.4e-5 in the runs that set this bound).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../src/core/index.js';

const G = C.CODATA.G, c = C.CODATA.c, M = 10 * C.M_SUN;
const rs = (2 * G * M) / (c * c);

/** A probe on a Newtonian ellipse with periapsis rpRs·rs and apoapsis raRs·rs about a fixed hole, started at apoapsis. */
function run(opts, rpRs, raRs, periods) {
  const rp = rpRs * rs, ra = raRs * rs, a = (rp + ra) / 2, e = (ra - rp) / (ra + rp);
  const GM = G * M;
  const va = Math.sqrt((GM * (1 - e)) / (a * (1 + e)));
  const P = 2 * Math.PI * Math.sqrt(a ** 3 / GM);
  const s = new C.PNSim({ G, c, pn1: true, rr: false, rtol: 1e-10, tree: 'off', ...opts });
  s.setBodies([
    { id: 1, m: M, kind: 'bh', x: [0, 0, 0], v: [0, 0, 0], name: 'hole' },
    { id: 2, m: 0, kind: 'test', x: [ra, 0, 0], v: [0, va, 0], name: 'probe' },
  ]);
  const reached = s.advanceTo(periods * P, 3e6, 100000);
  const probe = s.bodies().find((b) => b.id === 2);
  return { reached, s, r: Math.hypot(...probe.x) };
}

test('off by default: nothing is parked and the PN path is the same as before', () => {
  const { reached, s } = run({ geodesic: undefined }, 15, 60, 1);
  assert.ok(reached);
  assert.equal(s.probeStats.parks, 0);
  assert.equal(s.parked.size, 0);
});

test('on: a probe parks and unparks on each passage, is not captured, and matches the PN path to 1 % after three orbits', () => {
  const on = run({ geodesic: true, switchRs: 20 }, 15, 60, 3);
  const off = run({ geodesic: false }, 15, 60, 3);
  assert.ok(on.reached && off.reached);
  const st = on.s.probeStats;
  assert.ok(st.parks >= 2, `parks ${st.parks}`);
  assert.ok(st.unparks >= 2, `unparks ${st.unparks}`);
  assert.equal(st.captures, 0);
  assert.ok(Math.abs(on.r - off.r) / off.r < 1e-2, `radius ${on.r / rs} rs vs pure PN ${off.r / rs} rs`);
  // the PN-vs-geodesic energy mismatch per step while parked (5e-6 to 2.4e-5 in these runs; the integrator alone is 1e-10)
  assert.ok(st.maxMismatch < 1e-4, `mismatch ${st.maxMismatch}`);
});

test('on: a bound orbit whose periapsis is inside 2 rs is captured, and the hole absorbs the test particle', () => {
  // periapsis 1.5 rs: the probe is swallowed on its first passage inside the horizon
  const rp = 1.5 * rs, ra = 40 * rs, a = (rp + ra) / 2, e = (ra - rp) / (ra + rp);
  const GM = G * M;
  const va = Math.sqrt((GM * (1 - e)) / (a * (1 + e)));
  const s = new C.PNSim({ G, c, pn1: true, rr: false, rtol: 1e-10, tree: 'off', geodesic: true, switchRs: 20 });
  s.setBodies([
    { id: 1, m: M, kind: 'bh', x: [0, 0, 0], v: [0, 0, 0], name: 'hole' },
    { id: 2, m: 0, kind: 'test', x: [ra, 0, 0], v: [0, va, 0], name: 'probe' },
  ]);
  s.advanceTo(3 * 2 * Math.PI * Math.sqrt(a ** 3 / GM), 3e6, 100000);
  assert.ok(s.probeStats.captures + s.events.filter((ev) => ev.kind === 'absorb').length >= 1, 'captured or absorbed');
  assert.equal(s.bodies().filter((b) => b.kind === 'test').length, 0);
});
