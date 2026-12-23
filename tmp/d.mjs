import * as K from '../src/core/kerr.js';
import { polyRoots } from '../src/core/linalg.js';
const h = { M: 1, a: 0, Q: 0, Lambda: 1/18 };
console.log(K.horizonRoots(h), K.horizons(h), polyRoots([-1/54, 0, 1, -2, 0]));
const h2 = { M: 1, a: 0.9, Q: 0.2, Lambda: 1e-4 };
for (const eta of [0.04, 0.02, 0.01, 0.005]) {
const L = K.launch(h2, 30, 1.2, 0, [-0.985, 0.05, Math.sqrt(1 - 0.985 ** 2 - 0.05 ** 2)]);
const res = K.traceRay(h2, L.pt, L.pp, L.y, { eta });
console.log(eta, res.end, res.steps, res.y.map(v=>v.toFixed(4)).join(' '), K.hamiltonian(h2, res.pt, res.pp, res.y));
}
