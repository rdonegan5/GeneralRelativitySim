import * as K from '../src/core/kerr.js';
for (const h of [{ M: 1, a: 0, Q: 0, Lambda: 0.03 }, { M: 1, a: 0.5, Q: 0, Lambda: 0.03 }, { M: 1, a: 0.5, Q: 0, Lambda: 0 }]) {
  const r = 4.64;
  console.log(h, K.circular(h, r), Math.sqrt(1 / r ** 3 - h.Lambda / 3), K.isco(h), K.photonOrbit(h));
}
