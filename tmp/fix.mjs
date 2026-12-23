import fs from 'node:fs';
let s = fs.readFileSync('core/kerr.ts', 'utf8');
s = s.replace(`    // Δr → −∞ at large r: the largest root is the cosmological horizon; a black hole needs two below it
    if (roots.length >= 3) return { inner: roots[roots.length - 3], outer: roots[roots.length - 2], cosmo: roots[roots.length - 1] };
    if (roots.length >= 1) return { inner: null, outer: null, cosmo: roots[roots.length - 1] };`,
`    // Δr → −∞ at large r: the largest root is the cosmological horizon, the next the event horizon
    // (with a = Q = 0 the inner root sits at r = 0 and is not listed)
    const n = roots.length;
    if (n >= 2) return { inner: n >= 3 ? roots[n - 3] : null, outer: roots[n - 2], cosmo: roots[n - 1] };
    if (n === 1) return { inner: null, outer: null, cosmo: roots[0] };`);
fs.writeFileSync('core/kerr.ts', s);
let t = fs.readFileSync('test/kerr.test.js', 'utf8');
t = t.replace(`  const res = K.traceRay(h, L.pt, L.pp, L.y, { eta: 0.02 });
  assert.ok(res.steps > 50, \`traced \${res.steps} steps\`);
  assert.ok(Math.abs(K.hamiltonian(h, res.pt, res.pp, res.y)) < 1e-7, \`H = \${K.hamiltonian(h, res.pt, res.pp, res.y)}\`);`,
`  const res = K.traceRay(h, L.pt, L.pp, L.y, { eta: 0.02, path: true });
  assert.ok(res.steps > 50, \`traced \${res.steps} steps\`);
  // relative to the size of its terms (p_r diverges at the horizon, so H is judged against Δr p_r²/Σ)
  let worst = 0;
  for (const y of res.path) {
    const f = K.funcs(h, y[1], y[2]);
    const size = (Math.abs(f.Dr) * y[4] ** 2 + f.Dth * y[5] ** 2) / f.Sigma + 1e-300;
    worst = Math.max(worst, Math.abs(K.hamiltonian(h, res.pt, res.pp, y)) / size);
  }
  assert.ok(worst < 1e-6, \`relative H drift \${worst}\`);`);
fs.writeFileSync('test/kerr.test.js', t);
