import * as K from '../src/core/kerr.js';
const h = { M: 1, a: 0, Q: 0, Lambda: 0.03 };
const H = K.horizons(h);
const z = K.zamo(h, 4, 1.45);
console.log(H, z.alpha, z.g[0][0], z.g[1][1], z.g[3][3]);
for (const n of [[1, 0, 0], [0, 0, 1], [-1, 0, 0]]) {
  const L = K.launch(h, 4, 1.45, 0, n);
  const r = K.traceRay(h, L.pt, L.pp, L.y, { eta: 0.05, rEscape: 0.9 * H.cosmo, path: true });
  console.log(n, r.end, r.steps, r.path.slice(0, 6).map(y => y[1].toFixed(3)).join(' '), '...', r.y[1]);
}
