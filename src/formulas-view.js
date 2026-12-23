// Exact formulas on screen, shared by the workbench and the Play view's Equations tab:
// precomputed SymPy results (data/formulas.json), KaTeX from a CDN (plain TeX if it can't load),
// and the in-browser SymPy worker for typed metrics.
import * as C from './core/index.js?v=202612231230';

export const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined) e.append(kid);
  return e;
};

let FORMULAS = null;
let katexReady = null;
/** data/formulas.json ({} if it can't load) */
export async function loadFormulas() {
  if (!FORMULAS) {
    try {
      FORMULAS = await (await fetch('data/formulas.json?v=202612231230')).json();
    } catch {
      FORMULAS = {};
    }
  }
  return FORMULAS;
}
/** the precomputed formulas if already loaded (null before) */
export const formulasNow = () => FORMULAS;

/** KaTeX (null if the CDN can't be reached within 8 s: TeX is shown as code then) */
export function loadKatex() {
  if (!katexReady)
    katexReady = new Promise((resolve) => {
      const css = el('link', { rel: 'stylesheet', href: 'https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css' });
      const js = el('script', { src: 'https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js' });
      js.onload = () => resolve(window.katex);
      js.onerror = () => resolve(null);
      document.head.append(css, js);
      setTimeout(() => resolve(window.katex ?? null), 8000);
    });
  return katexReady;
}

export function texNode(tex, katex, display = false) {
  const span = el('span');
  if (katex) {
    try {
      katex.render(tex, span, { throwOnError: false, displayMode: display });
      return span;
    } catch {
      /* fall through */
    }
  }
  return el('code', { text: tex });
}

/** R, K, Ricci, Einstein and the Christoffel symbols, one row each */
export function formulaList(latex, katex) {
  const rows = [];
  const add = (lhs, rhs) => rows.push(el('div', { class: 'f-row' }, el('div', { class: 'lhs' }, texNode(lhs, katex)), el('div', {}, texNode(rhs, katex))));
  add('R', latex.R);
  if (latex.K) add('K = R_{abcd}R^{abcd}', latex.K);
  else add('K = R_{abcd}R^{abcd}', '\\text{too large to simplify; the numbers are still exact}');
  if (!latex.Ricci.length) add('R_{\\mu\\nu}', '0 \\text{ (all components)}');
  for (const [l, r] of latex.Ricci) add(l, r);
  if (!latex.Einstein.length) add('G_{\\mu\\nu}', '0 \\text{ (all components)}');
  for (const [l, r] of latex.Einstein) add(l, r);
  for (const [l, r] of latex.Gamma) add(l, r);
  return el('div', { class: 'f-list' }, rows);
}

/** How a precomputed entry was made, in one line. */
export function formulaMeta(f, F) {
  return f.how === 'cos-u'
    ? `Exact, by SymPy ${F._meta?.sympy ?? ''} offline (${C.fmt(f.seconds, 2)} s): written with u = cos θ so every term is a ratio of polynomials, cancelled and factored, then checked against the 30-digit values. Geometric units; parameters stay symbolic.`
    : `Exact, ${f.how === 'cancel' ? 'rational-simplified (full simplify() did not finish: ' + (f.note ?? '') + ')' : 'simplified'} by SymPy ${F._meta?.sympy ?? ''} offline (${C.fmt(f.seconds, 2)} s), in geometric units with this metric's symbols. Parameters stay symbolic.`;
}

/** A precomputed entry as nodes: the meta line, "where" symbols, the list. null if there is none. */
export function precomputedNodes(f, F, katex) {
  if (!f || !f.latex) return null;
  return [
    el('p', { class: 'f-meta', text: formulaMeta(f, F) }),
    ...(f.symbols ? [el('div', { class: 'f-row f-symbols' }, el('div', { class: 'lhs' }, texNode('\\text{where}', katex)), el('div', {}, texNode(f.symbols, katex)))] : []),
    formulaList(f.latex, katex),
  ];
}

let worker = null;
const SYMPY_TIMEOUT = 20000;
export function runSympy(spec, onStatus) {
  return new Promise((resolve, reject) => {
    if (!worker) worker = new Worker('src/sympy-worker.js?v=202612231230');
    const id = Math.random();
    let timer = null;
    const done = () => {
      clearTimeout(timer);
      worker.removeEventListener('message', onMsg);
    };
    const onMsg = (e) => {
      const m = e.data;
      if (m.id !== id) return;
      if (m.status === 'loading') onStatus('Loading Python and SymPy (Pyodide)…');
      else if (m.status === 'computing') {
        onStatus(`Simplifying (up to ${SYMPY_TIMEOUT / 1000} s)…`);
        timer = setTimeout(() => {
          done();
          worker.terminate();
          worker = null;
          reject(new Error(`Too complex for exact formulas in ${SYMPY_TIMEOUT / 1000} s; the numbers are still exact.`));
        }, SYMPY_TIMEOUT);
      } else if (m.ok) {
        done();
        resolve(m);
      } else if (m.error) {
        done();
        reject(new Error(`SymPy: ${m.error}`));
      }
    };
    worker.addEventListener('message', onMsg);
    worker.postMessage({ id, spec, how: 'simplify', pyUrl: new URL('src/py/gr_tensors.py?v=202612231230', location.href).href });
  });
}

/** A button that runs SymPy in the browser on a compiled metric and shows the formulas under it. */
export function sympyButton(compiled) {
  const status = el('p', { class: 'f-meta' });
  const out = el('div');
  const btn = el('button', {
    class: 'btn',
    type: 'button',
    onclick: async () => {
      btn.disabled = true;
      const katex = await loadKatex();
      try {
        const spec = C.sympySpec(compiled);
        const res = await runSympy(spec, (s) => (status.textContent = s));
        status.textContent = `Exact, simplified by SymPy in your browser in ${C.fmt(res.seconds, 3)} s.`;
        out.replaceChildren(formulaList(res.result.latex, katex));
      } catch (e) {
        status.textContent = e.message;
      }
      btn.disabled = false;
    },
  }, 'Compute exact formulas with SymPy (in your browser; downloads about 20 MB the first time)');
  return el('div', {}, btn, status, out);
}
