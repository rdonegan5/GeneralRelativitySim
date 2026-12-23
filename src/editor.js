// Scene-editor pieces shared by Play and Many bodies:
//  - field(): one quantity as a slider AND a typed value (the box takes 1e6, 1.5×10^6, 2,000, −3),
//  - History: undo / redo / reset over snapshots of a scene, with slider drags merged into one step,
//  - bindHistoryKeys(): Ctrl+Z, Ctrl+Shift+Z / Ctrl+Y (left to the browser while typing in a box).

/** Read a typed number: 1e6, 1.5×10^6, 1.5*10^6, 2,000, 2 000, −3 (unicode minus). null if not a number. */
export function parseNumber(text) {
  if (typeof text === 'number') return Number.isFinite(text) ? text : null;
  let s = String(text).trim().replace(/[−–]/g, '-').replace(/[\s  ]/g, '');
  if (!s) return null;
  // superscript exponents: 10⁻³
  s = s.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]+/g, (m) => '^' + [...m].map((ch) => '⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(ch) >= 0 ? '⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(ch) : '-').join(''));
  s = s.replace(/(\d),(\d{3})(?!\d)/g, '$1$2');
  const m = s.match(/^([+-]?(?:\d+\.?\d*|\.\d+))(?:[x×*·]10\^?([+-]?\d+))?(?:e([+-]?\d+))?$/i);
  if (m) {
    const v = parseFloat(`${m[1]}e${parseInt(m[2] ?? '0', 10) + parseInt(m[3] ?? '0', 10)}`);
    return Number.isFinite(v) ? v : null;
  }
  if (/^[+-]?10\^[+-]?\d+$/.test(s)) return 10 ** parseInt(s.split('^')[1], 10) * (s.startsWith('-') ? -1 : 1);
  return null;
}

/** Short, editable text for a number (what goes back into the box). */
export function numText(v, digits = 4) {
  if (!Number.isFinite(v)) return '';
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a >= 1e-3 && a < 1e6) return String(+v.toPrecision(digits));
  const [m, e] = v.toExponential(digits - 1).split('e');
  return `${+m}e${parseInt(e, 10)}`;
}

/**
 * One editable quantity. spec:
 *  id, label, unit (shown after the box), help,
 *  min, max, step: the slider's own range; toSlider(v) / fromSlider(s) map value ⇄ slider (default identity),
 *  get(): the value now; set(v, how): apply it ('slide' while dragging, 'type' from the box); return a
 *  string to refuse with that message (the box turns red and keeps the text), anything else to accept,
 *  lo, hi: the typed value is clamped to these (defaults: the slider's range mapped through fromSlider),
 *  show(): optional text in the label (e.g. the value in other units), digits: for the box.
 * Returns { el, sync(), input, box, setLocked(locked, why) }.
 */
export function field(spec) {
  const to = spec.toSlider || ((v) => v);
  const from = spec.fromSlider || ((s) => s);
  const el = document.createElement('div');
  el.className = 'param field';
  el.dataset.f = spec.id;
  el.innerHTML = `<span class="top"><span class="f-label">${spec.label}</span><b class="f-show"></b>
      <span class="f-val"><input class="num" type="text" inputmode="decimal" spellcheck="false" aria-label="${spec.label.replace(/<[^>]+>/g, '')} (type a value)" />${spec.unit ? `<span class="unit">${spec.unit}</span>` : ''}</span></span>
    <input type="range" min="${spec.min}" max="${spec.max}" step="${spec.step ?? 'any'}" aria-label="${spec.label.replace(/<[^>]+>/g, '')}" />
    ${spec.help ? `<span class="help">${spec.help}</span>` : ''}
    <span class="f-err" hidden></span>`;
  const input = el.querySelector('input[type=range]');
  const box = el.querySelector('input.num');
  const show = el.querySelector('.f-show');
  const err = el.querySelector('.f-err');
  const say = (msg) => { err.textContent = msg || ''; err.hidden = !msg; box.classList.toggle('bad', !!msg); };
  const lo = spec.lo ?? Math.min(from(spec.min), from(spec.max));
  const hi = spec.hi ?? Math.max(from(spec.min), from(spec.max));

  input.addEventListener('input', () => {
    const r = spec.set(from(parseFloat(input.value)), 'slide');
    say(typeof r === 'string' ? r : '');
    api.sync();
  });
  input.addEventListener('change', () => spec.done?.());
  const commitBox = () => {
    const v = spec.parse ? spec.parse(box.value) : parseNumber(box.value);
    if (v === null || Number.isNaN(v)) { say('Not a number'); return; }
    const c = Math.min(hi, Math.max(lo, v));
    const r = spec.set(c, 'type');
    if (typeof r === 'string') { say(r); return; }
    say(c !== v ? `Kept to ${numText(c)} (range ${numText(lo)} to ${numText(hi)})` : '');
    spec.done?.();
    api.sync(true);
  };
  box.addEventListener('change', commitBox);
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); commitBox(); box.select(); }
    if (e.key === 'Escape') { say(''); api.sync(true); box.blur(); }
    e.stopPropagation(); // typing never triggers the page's shortcuts
  });
  box.addEventListener('focus', () => box.select());

  const api = {
    el, input, box,
    sync(force) {
      const v = spec.get();
      if (document.activeElement !== input) input.value = to(v);
      if (force || document.activeElement !== box) box.value = spec.format ? spec.format(v) : numText(v, spec.digits ?? 4);
      show.textContent = spec.show ? spec.show() : '';
    },
    setLocked(locked, why) {
      input.disabled = !!locked;
      box.disabled = !!locked;
      el.classList.toggle('locked', !!locked);
      el.title = locked && why ? why : '';
    },
    say,
  };
  return api;
}

/**
 * Undo / redo over whole-scene snapshots. capture() returns a plain object (JSON-safe), restore(s)
 * puts it back. commit(label) after every change: consecutive commits with the same label within
 * mergeMs (a slider drag) become one step.
 */
export class History {
  constructor(capture, restore, { limit = 200, mergeMs = 800, onChange } = {}) {
    Object.assign(this, { capture, restore, limit, mergeMs, onChange });
    this.stack = [];
    this.i = -1;
    this.last = { label: null, at: 0 };
    this.baseline = null;
  }
  /** Start over from the scene as it is now (a preset or scenario was loaded): Reset comes back here. */
  start() {
    const s = this.capture();
    this.stack = [s];
    this.i = 0;
    this.baseline = s;
    this.last = { label: null, at: 0 };
    this.onChange?.();
  }
  commit(label = '') {
    const s = this.capture();
    const key = JSON.stringify(s);
    if (this.i >= 0 && JSON.stringify(this.stack[this.i]) === key) return;
    const now = performance.now();
    this.stack.length = this.i + 1;
    if (label && label === this.last.label && now - this.last.at < this.mergeMs && this.i > 0) this.stack[this.i] = s;
    else { this.stack.push(s); this.i++; }
    if (this.stack.length > this.limit) { this.stack.shift(); this.i--; }
    this.last = { label, at: now };
    this.onChange?.();
  }
  get canUndo() { return this.i > 0; }
  get canRedo() { return this.i < this.stack.length - 1; }
  undo() { if (!this.canUndo) return; this.i--; this.last = { label: null, at: 0 }; this.restore(structuredClone(this.stack[this.i])); this.onChange?.(); }
  redo() { if (!this.canRedo) return; this.i++; this.last = { label: null, at: 0 }; this.restore(structuredClone(this.stack[this.i])); this.onChange?.(); }
  /** Back to where this scene started, as one more undoable step. */
  reset() {
    if (!this.baseline) return;
    this.restore(structuredClone(this.baseline));
    this.last = { label: null, at: 0 };
    this.commit('reset');
  }
}

/** Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y (⌘ on a Mac); not while typing in a text box. */
export function bindHistoryKeys(history) {
  window.addEventListener('keydown', (e) => {
    const t = e.target;
    if (t && (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && t.type !== 'range' && t.type !== 'checkbox'))) return;
    if (!(e.ctrlKey || e.metaKey)) return;
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); history.undo(); }
    else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); history.redo(); }
  });
}

/** Undo / Redo / Reset buttons wired to a History; returns a function that updates their state. */
export function historyButtons(box, history, { resetTitle = 'Back to how this scene started' } = {}) {
  box.innerHTML = `<button class="btn hist" data-h="undo" title="Undo (Ctrl+Z)">↶ Undo</button><button class="btn hist" data-h="redo" title="Redo (Ctrl+Shift+Z)">↷ Redo</button><button class="btn hist" data-h="reset" title="${resetTitle}">⟲ Reset</button>`;
  box.addEventListener('click', (e) => {
    const h = e.target.closest('[data-h]')?.dataset.h;
    if (h) history[h]();
  });
  return () => {
    box.querySelector('[data-h=undo]').disabled = !history.canUndo;
    box.querySelector('[data-h=redo]').disabled = !history.canRedo;
    box.querySelector('[data-h=reset]').disabled = !history.baseline;
  };
}
