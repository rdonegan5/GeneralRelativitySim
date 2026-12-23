import * as K from '../src/core/kerr.js';
const h = { M: 1, a: 0.9, Q: 0, Lambda: 0 };
const run = (nz, eta) => { const f = [-1, -0.3, nz]; const l = Math.hypot(...f); const L = K.launch(h, 28, 1.45, 0, f.map(v => v / l)); const r = K.traceRay(h, L.pt, L.pp, L.y, { eta, rEscape: 60, path: true }); return [r.dir.map(v => v.toFixed(4)).join(','), r.steps, L.pp.toExponential(2), Math.min(...r.path.map(y => Math.abs(Math.sin(y[2])))).toExponential(2)]; };
for (const nz of [0, 2e-3, -2e-3, 5e-3, -5e-3]) console.log(nz, run(nz, 0.03), run(nz, 0.01));
