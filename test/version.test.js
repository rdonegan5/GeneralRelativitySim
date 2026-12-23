// Every local reference in index.html and src/*.js carries the same ?v= stamp, so a deploy never
// serves a mix of old and new files (see scripts/bump-version.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const files = [
  'index.html',
  'learn.html',
  'workbench.html',
  'bench.html',
  'play.html',
  'sandbox.html',
  ...readdirSync(join(root, 'src')).filter((f) => f.endsWith('.js')).map((f) => join('src', f)),
  ...readdirSync(join(root, 'src', 'core')).filter((f) => f.endsWith('.js')).map((f) => join('src', 'core', f)),
];

test('all local script, style and module references are stamped with one version', () => {
  const versions = new Set();
  for (const f of files) {
    const text = readFileSync(join(root, f), 'utf8');
    for (const m of text.matchAll(/(?:src|href)="((?!https?:)[^"]+\.(?:js|css))(\?v=[\w.-]+)?"/g)) {
      assert.ok(m[2], `${f}: ${m[1]} has no ?v= stamp`);
      versions.add(m[2]);
    }
    for (const m of text.matchAll(/from '(\.\/[^']+)'/g)) {
      assert.match(m[1], /\.js\?v=[\w.-]+$/, `${f}: import ${m[1]} has no ?v= stamp`);
      versions.add(m[1].slice(m[1].indexOf('?')));
    }
    for (const m of text.matchAll(/['"]((?:src|data)\/[^'"]+\.(?:js|json|py))(\?v=[\w.-]+)?['"]/g)) {
      assert.ok(m[2], `${f}: ${m[1]} has no ?v= stamp`);
      versions.add(m[2]);
    }
  }
  assert.equal(versions.size, 1, [...versions].join(', '));
});
