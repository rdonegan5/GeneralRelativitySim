// The free-flying camera (core/freefly.ts): aberration, Doppler shift, clock rate and the camera's speed limit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../src/core/index.js';

const G = C.CODATA.G, c = C.CODATA.c;
const close = (a, b, tol = 1e-12) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));

test('aberration: no motion changes nothing; the result is always a unit vector', () => {
  const n = [0.3, -0.5, 0.8];
  const l = Math.hypot(...n);
  const n0 = n.map((q) => q / l);
  const same = C.aberrate(n0, [0, 0, 0]);
  for (let k = 0; k < 3; k++) assert.ok(close(same[k], n0[k]));
  for (const beta of [[0.5, 0, 0], [0.1, 0.2, -0.3], [0, 0.9, 0], [-0.7, 0.1, 0.05]]) {
    const out = C.aberrate(n0, beta);
    assert.ok(close(Math.hypot(...out), 1, 1e-12), `unit length for β = ${beta}`);
  }
});

test('aberration: a photon at right angles to the motion is tilted towards the direction of motion (n′ = (−β, 1/γ, 0))', () => {
  const beta = 0.6;
  const g = 1 / Math.sqrt(1 - beta * beta);
  const out = C.aberrate([0, 1, 0], [beta, 0, 0]);
  // unnormalised: (−γβ, 1, 0)/γ = (−β, 1/γ, 0), which is already unit length
  assert.ok(close(out[0], -beta, 1e-12), `x ${out[0]}`);
  assert.ok(close(out[1], 1 / g, 1e-12), `y ${out[1]}`);
});

test('aberration: a photon straight along the motion is not bent', () => {
  const out = C.aberrate([-1, 0, 0], [0.5, 0, 0]);
  assert.ok(close(out[0], -1, 1e-12) && close(out[1], 0, 1e-12) && close(out[2], 0, 1e-12));
});

test('Doppler: head-on towards a source, the ratio is √((1 + β)/(1 − β)), here √3 for β = 1/2', () => {
  const r = C.dopplerRatio([-1, 0, 0], [0.5, 0, 0]);
  assert.ok(close(r, Math.sqrt(3), 1e-12), `${r}`);
  // the same photon from behind (the observer moves away from the source): redshift by the inverse
  assert.ok(close(C.dopplerRatio([1, 0, 0], [0.5, 0, 0]), 1 / Math.sqrt(3), 1e-12));
});

test('clock: a static observer at r = 10 rs round one mass runs at √(1 − rs/r), the Schwarzschild rate', () => {
  const M = 10 * C.M_SUN;
  const rs = (2 * G * M) / (c * c);
  const r = 10 * rs;
  const rate = C.clockRate([{ m: M, x: [0, 0, 0] }], [r, 0, 0], [0, 0, 0], G, c);
  assert.ok(close(rate, Math.sqrt(1 - rs / r), 1e-12), `${rate} vs ${Math.sqrt(1 - rs / r)}`);
});

test('clock: moving slows the clock by the Lorentz factor (with no mass, the rate is 1/γ)', () => {
  const v = [0.6 * c, 0, 0];
  const rate = C.clockRate([], [1, 0, 0], v, G, c);
  assert.ok(close(rate, 0.8, 1e-12), `${rate}`);
});

test('clock: many bodies add their potentials', () => {
  const bodies = [{ m: C.M_EARTH, x: [0, 0, 0] }, { m: C.M_EARTH, x: [2e7, 0, 0] }];
  const p = [1e7, 0, 0];
  const one = C.clockRate([bodies[0]], p, [0, 0, 0], G, c);
  const two = C.clockRate(bodies, p, [0, 0, 0], G, c);
  assert.ok(two < one, 'a second mass lowers the clock further');
});

test('flying: the camera never reaches c, and its velocity moves towards the wanted one', () => {
  let s = { x: [0, 0, 0], v: [0, 0, 0] };
  const wish = [10 * c, 0, 0]; // asks for far more than c
  for (let i = 0; i < 2000; i++) {
    s = C.flyStep(s, wish, 0.01, 5 * c, c);
    assert.ok(Math.hypot(...s.v) <= 0.95 * c * (1 + 1e-12), 'speed capped below c');
  }
  assert.ok(close(s.v[0], 0.95 * c, 1e-9), `ends at the cap: ${s.v[0] / c}`);
  assert.ok(s.x[0] > 0, 'moves forward');
  // a wish of rest brings it back to rest
  for (let i = 0; i < 2000; i++) s = C.flyStep(s, [0, 0, 0], 0.01, 5 * c, c);
  assert.ok(Math.hypot(...s.v) < 1e-6 * c, 'stops');
});
