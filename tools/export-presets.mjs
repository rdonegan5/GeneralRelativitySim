// Writes tools/presets.json: every catalogue metric as SymPy source plus the points the tests
// check, for tools/gen_sympy.py (the independent SymPy check and the precomputed formulas).
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRESETS, defaults, compileMetric, sympySpec, toGeometricPoint, asciiName } from '../src/core/index.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const EXTRA_POINTS = {
  kerr: [[0, 3.5, 0.4, 1.0]],
  'morris-thorne': [[0, 1.001, 1.1, 0.3]],
  alcubierre: [[0.5, 0.9, 0.4, 0.2]],
  flrw: [[0.5, 0.05, 1.1, 0.3]],
};
const out = [];
for (const p of PRESETS) {
  const values = defaults(p);
  const m = compileMetric(p.spec(values));
  const pts = [p.probe(values), ...(EXTRA_POINTS[p.id] ?? [])].map((rel) => toGeometricPoint(p, values, rel));
  const ascii = Object.fromEntries(Object.entries(values).map(([k, v]) => [asciiName(k), v]));
  out.push({ id: p.id, spec: sympySpec(m), values: ascii, points: pts });
}
writeFileSync(join(root, 'tools', 'presets.json'), JSON.stringify(out, null, 1));
console.log(`exported ${out.length} presets`);
