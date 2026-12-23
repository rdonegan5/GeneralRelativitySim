import * as K from '../src/core/kerr.js';
const Lc = 36 / 15 ** 4;
for (const f of [0.9, 0.999, 1.001, 1.1]) { const h = { M: 1, a: 0, Q: 0, Lambda: f * Lc }; console.log(f, K.isco(h)); }
