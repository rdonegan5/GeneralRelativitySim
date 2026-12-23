import * as K from '../src/core/kerr.js';
const h = { M: 1, a: 0.5, Q: 0, Lambda: 0.03 };
const H = K.horizons(h); console.log(H);
for (const n of [[1, 0, 0], [-0.3, 0.2, 0.93], [0.5, -0.5, 0.707], [-1, 0, 0]]) {
  const l = Math.hypot(...n); const L = K.launch(h, 4, 1.45, 0, n.map(v => v / l));
  const r = K.traceRay(h, L.pt, L.pp, L.y, { eta: 0.03, rEscape: 0.9 * H.cosmo / 0.95 });
  console.log(n, r.end, r.steps, r.y.slice(0, 3).map(v => v.toFixed(3)));
}
