// Builds the TypeScript core (core/*.ts) into browser-ready JavaScript (src/core/*.js) with
// Node's own type stripper: no compiler, no dependencies. Types are erased, nothing else
// changes, so line numbers match the source. Imports get the site's ?v= stamp.
// Usage: node scripts/build-core.mjs [--check]   (--check: fail if src/core is out of date)
import { stripTypeScriptTypes } from 'node:module';
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'core');
const out = join(root, 'src', 'core');
const check = process.argv.includes('--check');
const stamp = /\?v=([\w.-]+)/.exec(readFileSync(join(root, 'index.html'), 'utf8'))?.[1] ?? 'dev';
mkdirSync(out, { recursive: true });
let stale = [];
const emitWarning = process.emitWarning;
process.emitWarning = () => {}; // stripTypeScriptTypes is experimental in Node 22 and says so
for (const f of readdirSync(src).filter((f) => f.endsWith('.ts'))) {
  const ts = readFileSync(join(src, f), 'utf8').replace(/\r\n/g, '\n');
  let js = stripTypeScriptTypes(ts, { mode: 'strip' });
  js = js.replace(/from '(\.\/[\w-]+)\.ts'/g, `from '$1.js?v=${stamp}'`);
  js = `// Built from core/${f} by scripts/build-core.mjs. Edit the .ts file, not this one.\n` + js;
  const dest = join(out, f.replace(/\.ts$/, '.js'));
  const before = existsSync(dest) ? readFileSync(dest, 'utf8').replace(/\r\n/g, '\n') : '';
  if (before !== js) {
    stale.push(f);
    if (!check) writeFileSync(dest, js);
  }
}
process.emitWarning = emitWarning;
if (check && stale.length) {
  console.error(`src/core is out of date for: ${stale.join(', ')}. Run: node scripts/build-core.mjs`);
  process.exit(1);
}
console.log(check ? 'src/core is up to date.' : `Built ${stale.length} core file(s) (stamp ${stamp}).`);
