import * as K from '../src/core/kerr.js';
const h = { M: 1, a: 0.9, Q: 0, Lambda: 0 };
for (const nz of [0, 1e-4, 6e-4, 2e-3, 1e-2]) {
  const uy = 0.3; const f = [-1, -uy, nz]; const l = Math.hypot(...f); const n = f.map(v => v / l);
  const L = K.launch(h, 28, 1.45, 0, n);
  for (const eta of [0.05, 0.03]) {
  const res = K.traceRay(h, L.pt, L.pp, L.y, { eta, rEscape: 60 });
  const minS = Math.min(...(K.traceRay(h, L.pt, L.pp, L.y, { eta, rEscape: 60, path: true }).path.map(y => Math.abs(Math.sin(y[2])))));
  console.log(nz, eta, res.end, res.steps, res.dir?.map(v => v.toFixed(5)).join(','), minS.toExponential(2));
  }
}
