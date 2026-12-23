import * as K from '../src/core/kerr.js';
const h = { M: 1, a: 0.9, Q: 0.3, Lambda: 1e-3 };
const M = K.launch(h, 30, 1.2, 0, [-0.95, -Math.sqrt(1 - 0.95 ** 2), 0]);
const res = K.traceRay(h, M.pt, M.pp, M.y, { path: true });
let worst = 0, at = 0;
for (const y of res.path) { const f = K.funcs(h, y[1], y[2]); const size = (Math.abs(f.Dr) * y[4] ** 2 + f.Dth * y[5] ** 2) / f.Sigma; const v = Math.abs(K.hamiltonian(h, res.pt, res.pp, y)) / size; if (v > worst) { worst = v; at = y; } }
console.log(res.end, res.steps, res.y, K.horizons(h), worst, at);
