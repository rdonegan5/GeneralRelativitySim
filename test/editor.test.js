import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNumber, numText, History } from '../src/editor.js';

test('typed numbers: plain, scientific, ×10^, superscripts, thousands, unicode minus', () => {
  assert.equal(parseNumber('10'), 10);
  assert.equal(parseNumber(' 1.5e6 '), 1.5e6);
  assert.equal(parseNumber('1.5×10^6'), 1.5e6);
  assert.equal(parseNumber('1.5*10^-3'), 1.5e-3);
  assert.equal(parseNumber('4.3×10⁶'), 4.3e6);
  assert.equal(parseNumber('2,000'), 2000);
  assert.equal(parseNumber('2 000'), 2000);
  assert.equal(parseNumber('−0.5'), -0.5);
  assert.equal(parseNumber('10^9'), 1e9);
  assert.equal(parseNumber('abc'), null);
  assert.equal(parseNumber(''), null);
  assert.equal(parseNumber('1e999'), null);
  assert.equal(numText(4.3e6), '4.3e6');
  assert.equal(numText(0.6), '0.6');
  assert.equal(parseNumber(numText(1.23456e-7)), 1.235e-7);
});

test('history: undo, redo, merged slider drags, reset is undoable', () => {
  const s = { m: 1, chi: 0 };
  const h = new History(() => ({ ...s }), (x) => Object.assign(s, x), { mergeMs: 1e9 });
  h.start();
  s.m = 2; h.commit('m'); s.m = 3; h.commit('m'); // one drag
  s.chi = 0.5; h.commit('chi');
  assert.equal(h.stack.length, 3);
  h.undo(); assert.deepEqual(s, { m: 3, chi: 0 });
  h.undo(); assert.deepEqual(s, { m: 1, chi: 0 });
  assert.equal(h.canUndo, false);
  h.redo(); h.redo(); assert.deepEqual(s, { m: 3, chi: 0.5 });
  h.reset(); assert.deepEqual(s, { m: 1, chi: 0 });
  h.undo(); assert.deepEqual(s, { m: 3, chi: 0.5 });
  // a new change after an undo drops the redo branch
  h.undo(); s.chi = -1; h.commit('chi2');
  assert.equal(h.canRedo, false);
  h.commit('same'); // unchanged scene: no new step
  assert.equal(h.stack.length, h.i + 1);
});
