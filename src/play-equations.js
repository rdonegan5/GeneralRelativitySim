// The Play view's Equations tab: the metric being traced (as a line element), the field
// equations, the curvature and matter at the camera computed live from that metric (the
// workbench's exact AD pipeline), and the exact SymPy formulas for its family.
import { el, loadKatex, loadFormulas, texNode, precomputedNodes, sympyButton } from './formulas-view.js?v=202612230948';
import { sphLatex } from './sph-metric.js?v=202612230948';

const LINE = {
  schwarzschild: ['ds^2 = -\\left(1-\\frac{2M}{r}\\right)dt^2 + \\frac{dr^2}{1-\\frac{2M}{r}} + r^2\\,d\\Omega^2', ''],
  'reissner-nordstrom': ['ds^2 = -f\\,dt^2 + \\frac{dr^2}{f} + r^2\\,d\\Omega^2', 'f = 1-\\frac{2M}{r}+\\frac{Q^2}{r^2}'],
  'schwarzschild-de-sitter': ['ds^2 = -f\\,dt^2 + \\frac{dr^2}{f} + r^2\\,d\\Omega^2', 'f = 1-\\frac{2M}{r}-\\frac{\\Lambda r^2}{3}'],
  kerr: [
    'ds^2 = -\\left(1-\\frac{2Mr}{\\Sigma}\\right)dt^2 - \\frac{4Mar\\sin^2\\theta}{\\Sigma}\\,dt\\,d\\phi + \\frac{\\Sigma}{\\Delta}\\,dr^2 + \\Sigma\\,d\\theta^2 + \\left(r^2+a^2+\\frac{2Ma^2r\\sin^2\\theta}{\\Sigma}\\right)\\sin^2\\theta\\,d\\phi^2',
    '\\Sigma = r^2 + a^2\\cos^2\\theta,\\quad \\Delta = r^2 - 2Mr + a^2',
  ],
  'kerr-newman-de-sitter': [
    'ds^2 = -\\frac{\\Delta_r}{\\Xi^2\\Sigma}\\left(dt - a\\sin^2\\theta\\,d\\phi\\right)^2 + \\frac{\\Delta_\\theta\\sin^2\\theta}{\\Xi^2\\Sigma}\\left(a\\,dt - (r^2+a^2)\\,d\\phi\\right)^2 + \\Sigma\\left(\\frac{dr^2}{\\Delta_r} + \\frac{d\\theta^2}{\\Delta_\\theta}\\right)',
    '\\Sigma = r^2+a^2\\cos^2\\theta,\\ \\ \\Delta_r = (r^2+a^2)\\left(1-\\tfrac{\\Lambda r^2}{3}\\right) - 2Mr + Q^2,\\ \\ \\Delta_\\theta = 1+\\tfrac{\\Lambda a^2\\cos^2\\theta}{3},\\ \\ \\Xi = 1+\\tfrac{\\Lambda a^2}{3}',
  ],
};
const FAMILY_NAME = {
  schwarzschild: 'Schwarzschild (no spin, no charge, no Λ)',
  'reissner-nordstrom': 'Reissner–Nordström (charge only)',
  'schwarzschild-de-sitter': 'Schwarzschild–de Sitter (Λ only)',
  kerr: 'Kerr (spin only)',
  'kerr-newman-de-sitter': 'Kerr–Newman–de Sitter (the general case)',
};
/** typed catalogue entries that have precomputed formulas under another name */
const TYPED_FORMULAS = { schw: 'schwarzschild', rn: 'reissner-nordstrom', sds: 'schwarzschild-de-sitter' };

/** Which member of the Kerr–Newman–de Sitter family the sliders describe (Λ below 1e-30 M⁻² counts as 0). */
export function family(h) {
  const a = h.a !== 0, Q = h.Q !== 0, L = Math.abs(h.Lambda) > 1e-30;
  if (!a && !Q && !L) return 'schwarzschild';
  if (a && !Q && !L) return 'kerr';
  if (!a && Q && !L) return 'reissner-nordstrom';
  if (!a && !Q && L) return 'schwarzschild-de-sitter';
  return 'kerr-newman-de-sitter';
}

/**
 * Mount the tab in box. hooks: { C, state(), kerrMetric(), typedMetric(), Mm(), consts(),
 * validity(), fmt }. Returns sync(), cheap to call often (the formulas are rebuilt only when the
 * metric changes; the numbers at most every 150 ms).
 */
export function mountEquations(box, hooks) {
  const { C, fmt } = hooks;
  const head = el('div');
  const live = el('div', { class: 'eq-block' });
  const exact = el('details', { class: 'eq-block' }, el('summary', { text: 'Exact formulas (curvature, Ricci, Einstein, Christoffel)' }));
  const exactBody = el('div');
  exact.append(exactBody);
  box.replaceChildren(head, live, exact);
  let staticKey = '';
  let lastLive = 0;
  let exactKey = '';

  const sec = (title, ...kids) => el('div', { class: 'eq-block' }, el('h4', { text: title }), ...kids);
  const line = (tex, katex) => el('div', { class: 'eq-line' }, texNode(tex, katex, true));

  async function buildStatic(s, key) {
    const katex = await loadKatex();
    if (key !== staticKey) return; // changed while KaTeX loaded
    const kids = [];
    if (s.two) {
      kids.push(sec('Spacetime', el('p', { class: 'hint-sm', text: 'Two black holes: there is no exact metric for this (no closed-form solution of Einstein\'s equations exists). Each hole bends light by its own Schwarzschild law and the bends are added. Turn the second mass off to see the equations of a single hole here.' })));
      head.replaceChildren(...kids);
      return;
    }
    if (s.typed) {
      let tex;
      try { tex = sphLatex(s.def); } catch (e) { tex = `\\text{${String(e.message).replace(/[{}\\]/g, '')}}`; }
      kids.push(sec(`The metric: ${s.name}`, line(tex, katex), el('p', { class: 'hint-sm', text: 'As typed (Add a metric, on the left), in units of M. dΩ² = dθ² + sin²θ dφ². Change any box and everything here updates.' })));
    } else {
      const f = family(s.h);
      const [l, where] = LINE[f];
      kids.push(sec(`The metric: ${FAMILY_NAME[f]}`, line(l, katex), where ? line(where, katex) : null,
        el('p', { class: 'hint-sm', text: `Boyer–Lindquist coordinates, G = c = 1, M = 1. Now a = ${fmt(s.h.a, 4)} M, Q = ${fmt(s.h.Q, 4)} M, Λ = ${fmt(s.h.Lambda, 4)} M⁻². The sliders on the left move these; the ray tracer integrates exactly this metric.` })));
    }
    kids.push(sec('The field equations', line('G_{\\mu\\nu} + \\Lambda g_{\\mu\\nu} = \\frac{8\\pi G}{c^4}\\,T_{\\mu\\nu}', katex),
      el('p', { class: 'hint-sm', text: 'Read right to left for what matter makes; here left to right: the metric gives G_μν, and that says what matter (T_μν) would have to be there. The numbers below do this at the camera.' })));
    head.replaceChildren(...kids);
  }

  async function buildExact(s) {
    const key = JSON.stringify(s.typed ? ['t', s.def] : ['k', s.two ? 'two' : family(s.h)]);
    if (key === exactKey) return;
    exactKey = key;
    exactBody.replaceChildren(el('p', { class: 'f-meta', text: 'Loading…' }));
    const [F, katex] = await Promise.all([loadFormulas(), loadKatex()]);
    if (key !== exactKey) return;
    if (s.two) { exactBody.replaceChildren(el('p', { class: 'f-meta', text: 'No exact metric, so no exact formulas.' })); return; }
    const id = s.typed ? TYPED_FORMULAS[s.def.id] : family(s.h);
    const nodes = id ? precomputedNodes(F[id], F, katex) : null;
    if (nodes) {
      exactBody.replaceChildren(el('p', { class: 'f-meta', text: `${id.replace(/-/g, ' ')}: symbols as in the line element (a = χM, Q = qM where they appear).` }), ...nodes);
      return;
    }
    if (s.typed) {
      exactBody.replaceChildren(el('p', { class: 'f-meta', text: 'Your metric has no precomputed formulas. SymPy can derive them here in the browser (the numbers above are already exact, by automatic differentiation).' }), sympyButton(hooks.typedMetric().metric));
      return;
    }
    exactBody.replaceChildren(el('p', { class: 'f-meta', text: F[id]?.error ? `SymPy could not simplify this one offline (${F[id].error}). The numbers above are still exact.` : 'The general Kerr–Newman–de Sitter formulas are still being generated offline (they are very long). The numbers above are exact; pick a simpler member (spin only, charge only or Λ only) to see its formulas.' }));
  }

  function buildLive(s) {
    if (s.two) { live.replaceChildren(); return; }
    const k = hooks.consts();
    const M = hooks.Mm();
    const { metric, params } = s.typed ? hooks.typedMetric() : hooks.kerrMetric();
    let r;
    try {
      r = C.analyse(metric, [0, s.rM, s.th, s.ph], params, s.h.Lambda, s.typed ? 'static' : 'eulerian');
    } catch (e) {
      live.replaceChildren(sec('At the camera, now', el('p', { class: 'err', text: `Can't evaluate the curvature here: ${e.message}` })));
      return;
    }
    const zero = (v, floor) => (Math.abs(v) <= floor ? 0 : v);
    const R = zero(r.curv.R, r.noise * 1e3) / (M * M);
    const K = zero(r.curv.Kretschmann, (r.noise * 1e3) ** 2) / M ** 4;
    const rad = Math.abs(K) > 0 ? Math.abs(K) ** -0.25 : Infinity;
    const dens = (geo) => `${fmt(C.geometricToEnergyDensity(geo / (M * M), k))} J/m³`;
    const reading = C.describe(r, dens);
    const rows = [
      ['Ricci scalar R', `${fmt(R)} m⁻²`],
      ['Kretschmann K = R_abcd R^abcd', `${fmt(K)} m⁻⁴`],
      ['Curvature radius K^(−¼)', Number.isFinite(rad) && rad < 1e300 ? (rad > 1e3 ? `${fmt(rad / 1e3)} km` : `${fmt(rad)} m`) : '∞ (flat)'],
      ['Tidal stretch on 2 m', `${fmt(k.c * k.c * 2 * Math.sqrt(Math.abs(K) / 12))} m/s²`],
    ];
    const a = r.analysis;
    if (a.type === 'I' && a.rho !== undefined) {
      rows.push(['Energy density ρ', dens(a.rho)]);
      for (const p of a.pressures || []) rows.push([`Pressure (${['t', 'r', 'θ', 'φ'][p.axis] ?? p.axis})`, dens(p.value)]);
    }
    const v = hooks.validity();
    live.replaceChildren(
      el('h4', { text: `At the camera, now (r = ${fmt(s.rM)} M, ${s.typed ? 'static' : 'zero-angular-momentum'} observer)` }),
      el('dl', { class: 'eq-vals' }, rows.flatMap(([x, y]) => [el('dt', { text: x }), el('dd', { text: y })])),
      el('p', { class: 'hint-sm', text: `Matter: ${reading.text}` }),
      ...r.conditions.map((c) => el('div', { class: `eq-cond ${c.verdict === 'holds' ? 'ok' : 'bad'}`, title: C.CONDITION_TEXT?.[c.name] ?? '' }, el('span', { text: `${c.name} (${{ NEC: 'null', WEC: 'weak', SEC: 'strong', DEC: 'dominant' }[c.name] ?? ''} energy condition)` }), el('b', { text: c.verdict === 'holds' ? 'holds ✓' : 'violated ✗' }))),
      el('p', { class: `hint-sm`, text: v.mode === 'real' ? `Real ✓ (checked at ${v.sampled} points).` : `What-if: ${v.reasons.join('; ')}.` }),
    );
  }

  exact.addEventListener('toggle', () => { if (exact.open) buildExact(hooks.state()); });
  return function sync() {
    const s = hooks.state();
    const key = JSON.stringify([s.typed, s.two, s.def, s.name, s.typed ? 0 : family(s.h), s.typed ? 0 : [s.h.a, s.h.Q, s.h.Lambda].map((x) => +x.toPrecision(4))]);
    if (key !== staticKey) { staticKey = key; buildStatic(s, key); }
    if (exact.open) buildExact(s);
    const now = performance.now();
    if (now - lastLive > 150) { lastLive = now; buildLive(s); }
  };

}
