import * as K from '../src/core/kerr.js';
for (const a of [0, 0.5, 0.9, -0.9, 0.998]) {
  const h = { M: 1, a, Q: 0, Lambda: 0 };
  console.log(a, K.horizons(h), K.photonOrbit(h), K.kerrClosed.photonOrbit(1, a), K.isco(h), K.kerrClosed.isco(1, a));
}
// shadow, Schwarzschild static camera at r=20
const h = { M: 1, a: 0, Q: 0, Lambda: 0 };
const r = 20;
let lo = 0, hi = Math.PI / 2;
for (let i = 0; i < 40; i++) {
  const al = (lo + hi) / 2;
  const L = K.launch(h, r, Math.PI / 2, 0, [-Math.cos(al), 0, Math.sin(al)]);
  const res = K.traceRay(h, L.pt, L.pp, L.y);
  if (res.end === 'horizon') lo = al; else hi = al;
}
console.log('shadow', lo, Math.asin(3 * Math.sqrt(3) / r * Math.sqrt(1 - 2 / r)));
for (const a of [0, 0.9, -0.9]) {
  const h = { M: 1, a, Q: 0, Lambda: 0 };
  const r = 2000;
  let lo = 0, hi = 0.01;
  let b = 0;
  for (let i = 0; i < 50; i++) {
    const al = (lo + hi) / 2;
    const L = K.launch(h, r, Math.PI / 2, 0, [-Math.cos(al), 0, Math.sin(al)]);
    const res = K.traceRay(h, L.pt, L.pp, L.y, { rEscape: 3000 });
    if (res.end === 'horizon') lo = al; else hi = al;
    b = Math.abs(L.pp / L.pt);
  }
  console.log('bcrit', a, b, K.kerrClosed.criticalB(1, a));
}
console.log(K.horizons({ M: 1, a: 0.5, Q: 0.3, Lambda: 0.01 }));
