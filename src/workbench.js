// Metric workbench UI. All maths lives in ./core (pure TypeScript core, built to JS);
// this file only reads inputs, calls the core and draws the results.
import * as C from './core/index.js?v=202612230448';
import { firstRun, startTour } from './tour.js?v=202612230448';

const $ = (id) => document.getElementById(id);
const el = (tag, attrs = {}, ...kids) => {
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
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// ---------- state ----------

const PRESET_SI = {}; // physical (SI) parameter values per preset, so constants can change their geometric size
const state = {
  mode: 'real',
  units: 'si',
  constants: { ...C.CODATA },
  undoConstants: null,
  source: 'catalogue',
  presetId: 'schwarzschild',
  probeRel: {}, // per preset: probe in preset units
  observer: null, // null = preset default
  tensor: 'g',
  frame: false,
  typed: null, // { compiled, params, coords, probe, sympy }
};

function siValues(p) {
  if (!PRESET_SI[p.id]) PRESET_SI[p.id] = Object.fromEntries(p.params.map((d) => [d.name, C.toSI(d.value, d.dim, C.CODATA)]));
  return PRESET_SI[p.id];
}
/** geometric parameter values for the current constants */
function geoValues(p) {
  const si = siValues(p);
  return Object.fromEntries(p.params.map((d) => [d.name, C.fromSI(si[d.name], d.dim, state.constants)]));
}
const preset = () => C.presetById(state.presetId);
const fmtU = (geo, dim) => {
  const s = C.show(geo, dim, state.units, state.constants);
  return `${C.fmt(s.value)}${s.unit ? ' ' + s.unit : ''}`;
};
const density = (geo) => fmtU(geo, 'energyDensity');

// ---------- current problem (metric + point) ----------

const metricCache = new Map();
function compiledFor(spec) {
  const key = JSON.stringify(spec);
  let m = metricCache.get(key);
  if (!m) {
    m = C.compileMetric(spec);
    metricCache.set(key, m);
    if (metricCache.size > 40) metricCache.delete(metricCache.keys().next().value);
  }
  return m;
}

function problem() {
  if (state.source === 'typed') {
    const t = state.typed;
    if (!t) return null;
    return {
      kind: 'typed',
      metric: t.compiled,
      params: t.params,
      x: t.probe.slice(),
      coords: t.compiled.spec.coords,
      dims: t.compiled.spec.coords.map((_, i) => (i === 0 ? 'time' : 'length')),
      Lambda: state.constants.Lambda,
      observer: state.observer ?? 'static',
      samples: typedSamples(t.probe),
      whatIf: [],
      checks: [],
    };
  }
  const p = preset();
  const v = geoValues(p);
  const spec = p.spec(v);
  const metric = compiledFor(spec);
  let rel = state.probeRel[p.id];
  if (!rel || rel.length !== spec.coords.length) rel = state.probeRel[p.id] = p.probe(v);
  return {
    kind: 'preset',
    preset: p,
    metric,
    params: v,
    x: C.toGeometricPoint(p, v, rel),
    coords: spec.coords,
    dims: p.coordDims(v),
    Lambda: p.lambdaParam ? v[p.lambdaParam] : state.constants.Lambda,
    observer: state.observer ?? p.observer,
    samples: p.samples(v).map((s) => C.toGeometricPoint(p, v, s)),
    whatIf: p.whatIf(v),
    checks: p.checks,
  };
}

function typedSamples(x) {
  const pts = [x.slice()];
  const big = Math.max(...x.map(Math.abs), 1);
  x.forEach((xi, i) => {
    if (i === 0) return;
    for (const f of [0.6, 1.5, 3]) {
      const y = x.slice();
      y[i] = xi !== 0 ? xi * f : (f - 1) * 0.1 * big;
      pts.push(y);
    }
  });
  return pts;
}

// ---------- compute ----------

let last = null;

function compute() {
  const P = problem();
  if (!P) return { error: 'Type a metric and press "Use this metric".' };
  const out = { P };
  try {
    const n = P.metric.n;
    out.r = C.analyse(P.metric, P.x, P.params, P.Lambda, P.observer, { bianchi: n <= 6 });
  } catch (e) {
    out.error = e.message;
    return out;
  }
  try {
    const steps = P.kind === 'preset' ? P.dims.map((d) => (d === 'angle' ? 1e-4 : 1e-4 * P.preset.scale(P.params))) : undefined;
    out.fd = C.curvatureFD(P.metric, P.x, P.params, steps);
  } catch {
    out.fd = null;
  }
  out.validity = C.validity(P.metric, P.samples, P.params, state.constants, P.Lambda, P.observer, P.whatIf);
  out.reading = C.describe(out.r, density);
  return out;
}

// ---------- rendering ----------

function render() {
  const res = compute();
  last = res;
  renderBadges(res);
  $('outErr').hidden = !res.error;
  $('outErr').textContent = res.error ? `Can't compute here: ${res.error}` : '';
  for (const id of ['summary', 'invariants', 'conds', 'matter', 'selfcheck', 'grid', 'checks']) if (res.error) $(id).replaceChildren();
  if (res.error) return;
  $('summary').textContent = res.reading.text;
  renderInvariants(res);
  renderConditions(res);
  renderMatter(res);
  renderSelfCheck(res);
  renderTensors(res);
  renderChecks(res);
  if ($('formulas').open) renderFormulas();
}

function renderBadges(res) {
  const b = $('badges');
  b.replaceChildren();
  if (res.validity) {
    const real = res.validity.mode === 'real';
    b.append(el('span', { class: `badge ${real ? 'real' : 'whatif'}`, title: `Checked at ${res.validity.sampled} sample points` }, real ? 'Real ✓ (checked)' : 'What-if'));
  }
  b.append(el('span', { class: 'badge exact', title: 'Forward-mode automatic differentiation in double precision: no step sizes, no truncation' }, 'Numbers: exact (AD, f64)'));
  const P = res.P;
  const fstate = P?.kind === 'preset' ? (FORMULAS?.[P.preset.id]?.latex ? 'Formulas: exact (SymPy, precomputed)' : 'Formulas: exact on request') : 'Formulas: exact on request (SymPy)';
  b.append(el('span', { class: 'badge exact' }, fstate));
  if (res.r?.frame) b.append(el('span', { class: 'badge', title: res.r.frame.note }, res.r.frame.kind === 'static' ? 'Observer: static' : 'Observer: Eulerian'));
  if (res.validity && res.validity.reasons.length) {
    const ul = el('ul', { class: 'reasons' }, res.validity.reasons.map((r) => el('li', { text: r })));
    b.append(el('div', { style: 'flex-basis:100%' }, ul));
  }
  if (state.mode === 'real' && res.validity?.mode === 'whatif') {
    b.append(el('div', { style: 'flex-basis:100%' }, el('span', { class: 'badge warn' }, 'Not allowed in Real mode. '), el('button', { class: 'btn', type: 'button', onclick: () => setMode('whatif') }, 'Explore it in What-if')));
  }
}

function renderInvariants(res) {
  const { curv } = res.r;
  const K = curv.Kretschmann;
  const radius = Math.abs(K) > 0 ? Math.abs(K) ** -0.25 : Infinity;
  const inv = $('invariants');
  const zero = (v, floor) => (Math.abs(v) <= floor ? 0 : v);
  inv.replaceChildren(
    el('div', {}, el('span', { text: 'Ricci scalar R' }), el('b', { text: `${C.fmt(zero(curv.R, res.r.noise * 1e3))} 1/m²` })),
    el('div', { title: 'K = R_abcd R^abcd: the squared size of the full curvature, tidal part included' }, el('span', { text: 'Kretschmann K = R_abcd R^abcd' }), el('b', { text: `${C.fmt(zero(K, (res.r.noise * 1e3) ** 2))} 1/m⁴` })),
    el('div', { title: 'K^(−1/4): the length over which tidal effects become order one' }, el('span', { text: 'Curvature radius K^(−¼)' }), el('b', { text: Number.isFinite(radius) && radius < 1e300 ? fmtU(radius, 'length') : '∞ (flat)' })),
  );
}

function renderConditions(res) {
  const box = $('conds');
  box.replaceChildren(
    ...res.r.conditions.map((c) => {
      const ok = c.verdict === 'holds';
      const margin = Number.isNaN(c.margin) ? 'not evaluated' : `margin ${density(c.margin)}${c.limiting ? ` (${c.limiting})` : ''}`;
      const d = el('div', { class: `cond ${ok ? 'ok' : 'bad'}` }, el('div', { class: 'h' }, el('span', { text: c.name }), el('b', { text: ok ? 'holds ✓' : 'violated ✗' })), el('div', { class: 'm', text: margin + (c.sampled ? ' · sampled' : '') }));
      tipOn(d, `<b>${c.name}</b>: ${esc(C.CONDITION_TEXT[c.name])}.<br>${ok ? 'Holds' : 'Violated'} here; ${esc(margin)}. Negative margin = how far it is broken.`);
      return d;
    }),
  );
}

function renderMatter(res) {
  const a = res.r.analysis;
  const coords = res.P.coords;
  const lines = [el('div', {}, el('span', { class: 'k', text: 'Hawking–Ellis type: ' }), a.type === 'vacuum' ? 'vacuum (T = 0)' : `type ${a.type}`, a.type !== 'I' && a.type !== 'vacuum' ? ` — ${a.note}` : '')];
  if (a.type === 'I') {
    lines.push(el('div', {}, el('span', { class: 'k', text: 'Energy density in the matter’s rest frame ρ = ' }), density(a.rho), el('span', { class: 'k', text: ` (mass density ${C.fmt(C.energyToMassDensity(C.geometricToEnergyDensity(a.rho, state.constants), state.constants))} kg/m³)` })));
    lines.push(el('div', {}, el('span', { class: 'k', text: 'Principal pressures: ' }), a.pressures.map((p) => `p(${coords[p.axis] ?? p.axis}) = ${density(p.value)}`).join(', ')));
    const u = a.u;
    const speed = Math.hypot(...u.slice(1)) / u[0];
    if (speed > 1e-9) lines.push(el('div', { class: 'k', text: `The matter moves at ${C.fmt(speed)} c relative to the chosen observer.` }));
  }
  lines.push(el('div', { class: 'k', text: res.r.frame.note }));
  $('matter').replaceChildren(...lines);
}

function renderSelfCheck(res) {
  const parts = [];
  const b = res.r.curv.bianchi;
  if (b) {
    const conn = res.r.noise * 1e12;
    const floor = conn ** 1.5;
    const worst = Math.max(...b.residual.map((v, i) => Math.abs(v) / (Math.sqrt(Math.abs(res.r.curv.g[i][i])) || 1)));
    const rel = worst / Math.max(b.scale / Math.max(...res.r.curv.g.map((row, i) => Math.sqrt(Math.abs(row[i])) || 1)), floor);
    parts.push(`Bianchi identity ∇_μG^μ_ν = 0: residual ${C.fmt(rel, 2)} (relative) ${rel < 1e-8 ? '✓' : '✗'}`);
  }
  if (res.fd) {
    // compare in orthonormal size (÷ √|g_ii g_jj|), relative to the curvature scale here
    const g = res.r.curv.g;
    let diff = 0;
    res.fd.Einstein.forEach((row, i) => row.forEach((v, j) => (diff = Math.max(diff, Math.abs(v - res.r.curv.Einstein[i][j]) / (Math.sqrt(Math.abs(g[i][i] * g[j][j])) || 1)))));
    const rel = diff / Math.max(res.r.curvScale, res.r.noise * 1e3);
    parts.push(`finite differences agree with AD to ${C.fmt(rel, 2)} of the curvature ${rel < 1e-4 ? '✓' : '✗'} (FD is the coarse check)`);
  }
  parts.push('SymPy (30 digits) agreement for every preset is in the test suite.');
  $('selfcheck').textContent = 'Self-checks: ' + parts.join(' · ');
}

// --- heat grids ---

const TENS = {
  g: { cap: 'The metric: how to measure time and distance in these coordinates.', capF: 'In the observer’s frame the metric is always η = diag(−1, 1, 1, 1): that is what “orthonormal” means.', dim: 'none' },
  Ricci: { cap: 'Ricci curvature R_μν (1/m² in the frame; coordinate components carry coordinate units): how a small ball of free particles changes volume.', capF: 'Ricci curvature as the observer measures it (1/m²).', dim: 'curvature' },
  Einstein: { cap: 'Einstein tensor G_μν = R_μν − ½R g_μν: the left-hand side of the field equations.', capF: 'Einstein tensor in the observer’s frame (1/m²).', dim: 'curvature' },
  T: { cap: 'Stress–energy T_μν = (c⁴/8πG)(G_μν + Λg_μν), coordinate components. Switch to the observer’s frame for energy density and pressure.', capF: 'Stress–energy as the observer measures it: T₀₀ = energy density, T₀ᵢ = energy flux, Tᵢᵢ = pressure, Tᵢⱼ = shear.', dim: 'energyDensity' },
  Gamma: { cap: 'Christoffel symbols Γ^λ_μν (nonzero ones): how the coordinate basis turns from point to point. Not a tensor: they can be nonzero in flat space.', dim: 'none' },
};

function color(v, s0, vmax) {
  if (!Number.isFinite(v)) return '#3a1010';
  const t = Math.asinh(v / s0) / Math.asinh(vmax / s0); // −1..1
  const a = Math.min(1, Math.abs(t));
  const mix = (c0, c1) => c0.map((x, i) => Math.round(x + (c1[i] - x) * a));
  const base = [21, 24, 33];
  const c = v >= 0 ? mix(base, [232, 138, 42]) : mix(base, [47, 111, 214]);
  return `rgb(${c.join(',')})`;
}

function explain(kind, i, j, coords, frame) {
  const n = (k) => (frame ? (k === 0 ? 't̂' : coords[k] + '̂') : coords[k]);
  const a = n(i);
  const b = n(j);
  const time = (k) => k === 0;
  if (kind === 'g') {
    if (frame) return i === j ? `η_${a}${a} = ${i === 0 ? '−1' : '+1'}: the observer's own clock and rulers.` : 'Zero: the frame axes are perpendicular.';
    if (time(i) && time(j)) return `g_${a}${a}: sets the clock rate. A clock at rest here ticks √(−g_tt) as fast as coordinate time (if g_tt < 0); g_tt = 0 is where nothing can stay at rest.`;
    if (time(i) || time(j)) return `g_${a}${b}: mixes time with ${time(i) ? b : a}. Nonzero means the coordinates are rotating or sliding relative to local frames: frame dragging (Kerr) or a flowing space (warp bubble).`;
    if (i === j) return `g_${a}${a}: the proper length of a coordinate step: ds = √g_${a}${a} d${a}.`;
    return `g_${a}${b}: the ${a} and ${b} directions are not perpendicular in these coordinates.`;
  }
  const what = kind === 'Ricci' ? 'Ricci curvature' : kind === 'Einstein' ? 'Einstein curvature' : 'stress–energy';
  const sym = kind === 'Ricci' ? 'R' : kind === 'Einstein' ? 'G' : 'T';
  const scale = kind === 'T' ? '' : ' (8π × this is the matter’s value in geometric units)';
  if (time(i) && time(j)) return `${sym}_${a}${a}: ${kind === 'Ricci' ? 'how fast a ball of particles at rest starts to shrink (focusing)' : 'energy density' + (frame ? ' measured by the observer' : ' (coordinate component; see the frame view for the measured value)')}.${kind === 'Einstein' ? scale : ''}`;
  if (time(i) || time(j)) return `${sym}_${a}${b}: ${kind === 'Ricci' ? 'mixed time–space curvature' : `energy flowing along ${time(i) ? b : a} (momentum density)`}. Zero for matter at rest.`;
  if (i === j) return `${sym}_${a}${a}: ${kind === 'Ricci' ? `volume change of a ball of particles along ${a}` : `pressure (or tension, if negative) along ${a}`}.`;
  return `${sym}_${a}${b}: ${kind === 'Ricci' ? 'shear-like curvature' : 'shear stress'} between ${a} and ${b}. ${what} off the diagonal.`;
}

function renderTensors(res) {
  const { r, P } = res;
  const t = state.tensor;
  const info = TENS[t];
  const frame = state.frame && t !== 'Gamma';
  $('tensCap').textContent = frame ? info.capF : info.cap;
  const grid = $('grid');
  const coords = P.coords;
  if (t === 'Gamma') {
    const items = [];
    const G = r.curv.Gamma;
    const n = r.curv.n;
    let vmax = 0;
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) for (let c = b; c < n; c++) vmax = Math.max(vmax, Math.abs(G[a][b][c]));
    for (let a = 0; a < n; a++)
      for (let b = 0; b < n; b++)
        for (let c = b; c < n; c++) {
          const v = G[a][b][c];
          if (Math.abs(v) <= 1e-14 * vmax) continue;
          const d = el('div', { style: `background:${color(v, vmax * 1e-6, vmax)}` }, `Γ^${coords[a]}_${coords[b]}${coords[c]} = ${C.fmt(v)}`);
          let why = `Γ^${coords[a]}_${coords[b]}${coords[c]}: how the ${coords[a]} component of a vector changes when it is carried along ${coords[b]}${b !== c ? ' and ' + coords[c] : ''}.`;
          if (a !== 0 && b === 0 && c === 0) why += ` Γ^${coords[a]}_tt is the coordinate acceleration of a particle at rest: what you feel as gravity when you hover.`;
          tipOn(d, esc(why));
          items.push(d);
        }
    grid.replaceChildren(items.length ? el('div', { class: 'gamma-list' }, items) : el('p', { class: 'hint-sm', text: 'All Christoffel symbols vanish: Cartesian-like coordinates in flat space.' }));
    return;
  }
  let M;
  if (t === 'g') M = frame ? r.curv.g.map((row, i) => row.map((_, j) => (i === j ? (i === 0 ? -1 : 1) : 0))) : r.curv.g;
  else if (t === 'Ricci') M = frame ? r.Ricf : r.curv.Ricci;
  else if (t === 'Einstein') M = frame ? r.Gf : r.curv.Einstein;
  else M = frame ? r.Tf : r.T;
  const n = M.length;
  const flat = M.flat().map(Math.abs);
  const vmax = Math.max(...flat, 1e-300);
  // a floor for "zero": rounding noise (in frame units; coordinate components scaled by √|g_ii g_jj|)
  const zeroAt = (i, j) => {
    if (t === 'g') return 1e-15 * vmax;
    const s = frame ? 1 : Math.sqrt(Math.abs(r.curv.g[i][i] * r.curv.g[j][j])) || 1;
    return r.noise * 1e3 * s / (t === 'T' ? 8 * Math.PI : 1);
  };
  const s0 = Math.max(vmax * 1e-6, Math.min(...M.flatMap((row, i) => row.map((_, j) => zeroAt(i, j)))));
  const hdr = (k) => (frame ? (k === 0 ? 't̂' : `${coords[k]}̂`) : coords[k]);
  const table = el('table', { class: 'heat' }, el('tr', {}, el('th'), ...coords.map((_, j) => el('th', { text: hdr(j) }))));
  for (let i = 0; i < n; i++) {
    const tr = el('tr', {}, el('th', { text: hdr(i) }));
    for (let j = 0; j < n; j++) {
      const v = M[i][j];
      const isZero = Math.abs(v) <= zeroAt(i, j);
      let shown;
      if (t === 'T') shown = frame ? density(v) : C.fmt(state.units === 'geometric' ? v : C.toSI(v, 'energyDensity', state.constants));
      else shown = C.fmt(v);
      const td = el('td', { class: isZero ? 'zero' : '', style: `background:${isZero ? '#12151d' : color(v, s0, vmax)}` }, isZero ? '0' : shown);
      const unitNote = t === 'T' && !frame ? (state.units === 'geometric' ? ' (geometric, × coordinate factors)' : ' (J/m³ × coordinate factors)') : '';
      tipOn(td, `<b>${esc(hdr(i))}${esc(hdr(j))}</b> = ${esc(isZero ? '0 (to rounding)' : shown + unitNote)}<br>${esc(explain(t, i, j, coords, frame))}`);
      tr.append(td);
    }
    table.append(tr);
  }
  grid.replaceChildren(table);
}

function renderChecks(res) {
  const box = $('checks');
  if (res.P.kind !== 'preset') {
    box.replaceChildren(el('p', { class: 'hint-sm', text: 'Typed metrics have no book values to compare with; the Bianchi identity and the finite-difference check above still run.' }));
    return;
  }
  const ctx = { p: res.P.params, x: res.P.x, curv: res.r.curv, Tf: res.r.Tf, Ricf: res.r.Ricf, analysis: res.r.analysis, noise: res.r.noise };
  const rows = res.P.checks.map((ck) => {
    let c;
    try {
      c = C.checkPasses(ck, ctx);
    } catch (e) {
      return el('tr', {}, el('td', { text: ck.label }), el('td', { colspan: 4, text: e.message }));
    }
    return el(
      'tr',
      {},
      el('td', {}, el('div', { text: ck.label }), el('div', { class: 'src', text: ck.source })),
      el('td', { text: ck.formula }),
      el('td', { class: 'num', text: C.fmt(c.expected, 6) }),
      el('td', { class: 'num', text: C.fmt(c.actual, 6) }),
      el('td', { class: c.ok ? 'ok' : 'bad', text: c.ok ? (c.expected === 0 ? '✓ zero to rounding' : c.error > 0 ? `✓ ${C.fmt(c.error, 1)}` : '✓ exactly') : `✗ ${C.fmt(c.error, 2)}` }),
    );
  });
  box.replaceChildren(
    el('table', { class: 'book' }, el('tr', {}, el('th', { text: 'Quantity' }), el('th', { text: 'Book formula' }), el('th', { text: 'Book value' }), el('th', { text: 'Computed' }), el('th', { text: 'Agree' })), rows),
    el('p', { class: 'hint-sm', text: 'Values in geometric units (1/m², 1/m⁴) at the probe point. Agreement shows the relative difference (rounding). ' + res.P.preset.references }),
  );
}

// ---------- formulas (precomputed SymPy for presets, live SymPy worker for typed) ----------

let FORMULAS = null;
let katexReady = null;
async function loadFormulas() {
  if (!FORMULAS) {
    try {
      FORMULAS = await (await fetch('data/formulas.json?v=202612230448')).json();
    } catch {
      FORMULAS = {};
    }
  }
  return FORMULAS;
}
function loadKatex() {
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
function texNode(tex, katex) {
  const span = el('span');
  if (katex) {
    try {
      katex.render(tex, span, { throwOnError: false, displayMode: false });
      return span;
    } catch {
      /* fall through */
    }
  }
  return el('code', { text: tex });
}

function formulaList(latex, katex) {
  const rows = [];
  const add = (lhs, rhs) => rows.push(el('div', { class: 'f-row' }, el('div', { class: 'lhs' }, texNode(lhs, katex)), el('div', {}, texNode(rhs, katex))));
  add('R', latex.R);
  if (latex.K) add('K = R_{abcd}R^{abcd}', latex.K);
  else add('K = R_{abcd}R^{abcd}', '\\text{too large to simplify; see the book check above}');
  if (!latex.Ricci.length) add('R_{\\mu\\nu}', '0 \\text{ (all components)}');
  for (const [l, r] of latex.Ricci) add(l, r);
  if (!latex.Einstein.length) add('G_{\\mu\\nu}', '0 \\text{ (all components)}');
  for (const [l, r] of latex.Einstein) add(l, r);
  for (const [l, r] of latex.Gamma) add(l, r);
  return el('div', { class: 'f-list' }, rows);
}

let worker = null;
async function renderFormulas() {
  const body = $('formulaBody');
  const P = last?.P;
  if (!P) return;
  if (P.kind === 'preset') {
    body.replaceChildren(el('p', { class: 'f-meta', text: 'Loading…' }));
    const [F, katex] = await Promise.all([loadFormulas(), loadKatex()]);
    const f = F[P.preset.id];
    if (!f || !f.latex) {
      body.replaceChildren(el('p', { class: 'f-meta', text: f?.error ? `SymPy could not simplify this one offline (${f.error}). The numbers above are still exact.` : 'No precomputed formulas for this metric yet.' }), sympyButton(P));
      return;
    }
    body.replaceChildren(
      el('p', { class: 'f-meta', text: f.how === 'cos-u'
        ? `Exact, by SymPy ${F._meta?.sympy ?? ''} offline (${C.fmt(f.seconds, 2)} s): written with u = cos θ so every term is a ratio of polynomials, cancelled and factored, then checked against the 30-digit values. Geometric units; parameters stay symbolic.`
        : `Exact, ${f.how === 'cancel' ? 'rational-simplified (full simplify() did not finish: ' + (f.note ?? '') + ')' : 'simplified'} by SymPy ${F._meta?.sympy ?? ''} offline (${C.fmt(f.seconds, 2)} s), in geometric units with this metric's symbols. Parameters stay symbolic.` }),
      ...(f.symbols ? [el('div', { class: 'f-row f-symbols' }, el('div', { class: 'lhs' }, texNode('\\text{where}', katex)), el('div', {}, texNode(f.symbols, katex)))] : []),
      formulaList(f.latex, katex),
    );
    return;
  }
  body.replaceChildren(sympyButton(P));
}

function sympyButton(P) {
  const status = el('p', { class: 'f-meta' });
  const out = el('div');
  const btn = el('button', {
    class: 'btn',
    type: 'button',
    onclick: async () => {
      btn.disabled = true;
      const katex = await loadKatex();
      try {
        const spec = C.sympySpec(P.metric);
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

const SYMPY_TIMEOUT = 20000;
function runSympy(spec, onStatus) {
  return new Promise((resolve, reject) => {
    if (!worker) worker = new Worker('src/sympy-worker.js?v=202612230448');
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
          reject(new Error(`Too complex for exact formulas in ${SYMPY_TIMEOUT / 1000} s; the numbers above are still exact.`));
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
    worker.postMessage({ id, spec, how: 'simplify', pyUrl: new URL('src/py/gr_tensors.py?v=202612230448', location.href).href });
  });
}

// ---------- inputs: presets ----------

function buildPresetSelect() {
  const sel = $('preset');
  sel.replaceChildren(
    ...C.PRESETS.map((p) => {
      const exotic = p.whatIf(C.defaults(p)).length > 0;
      return el('option', { value: p.id, disabled: state.mode === 'real' && exotic, text: p.name + (exotic ? ' (What-if)' : '') });
    }),
  );
  sel.value = state.presetId;
}

function sliderPos(d, si) {
  const lo = C.toSI(d.min, d.dim, C.CODATA);
  const hi = C.toSI(d.max, d.dim, C.CODATA);
  if (d.log) return (1000 * (Math.log10(si) - Math.log10(lo))) / (Math.log10(hi) - Math.log10(lo));
  return (1000 * (si - lo)) / (hi - lo);
}
function sliderValue(d, pos) {
  const lo = C.toSI(d.min, d.dim, C.CODATA);
  const hi = C.toSI(d.max, d.dim, C.CODATA);
  let v = d.log ? 10 ** (Math.log10(lo) + (pos / 1000) * (Math.log10(hi) - Math.log10(lo))) : lo + (pos / 1000) * (hi - lo);
  if (d.integer) v = Math.round(v);
  return v;
}

function buildParams() {
  const p = preset();
  $('blurb').textContent = p.blurb;
  $('refs').textContent = 'References: ' + p.references;
  const si = siValues(p);
  const box = $('params');
  box.replaceChildren();
  if (!p.params.length) box.append(el('p', { class: 'hint-sm', text: 'No parameters.' }));
  for (const d of p.params) {
    const out = el('b');
    const txt = el('input', { type: 'text', inputmode: 'decimal', 'aria-label': d.label });
    const range = el('input', { type: 'range', min: 0, max: 1000, step: d.integer ? 1000 / (C.toSI(d.max, d.dim, C.CODATA) - C.toSI(d.min, d.dim, C.CODATA)) : 1, 'aria-label': d.label });
    const unit = el('span', { class: 'hint-sm' });
    const sync = () => {
      const geo = C.fromSI(si[d.name], d.dim, state.constants);
      const s = C.show(geo, d.dim, state.units, state.constants);
      out.textContent = `${C.fmt(s.value, 4)}${s.unit ? ' ' + s.unit : ''}`;
      txt.value = Number(s.value.toPrecision(6)).toString();
      unit.textContent = s.unit;
      range.value = sliderPos(d, si[d.name]);
    };
    const lockedLambda = state.mode === 'real' && d.dim === 'invArea' && p.lambdaParam === d.name;
    const commit = (newSI) => {
      const old = si[d.name];
      si[d.name] = newSI;
      if (d.structural) state.probeRel[p.id] = null;
      if (!guardReal(() => (si[d.name] = old))) {
        sync();
        return;
      }
      sync();
      if (d.structural) buildProbe();
      schedule();
    };
    range.addEventListener('input', () => commit(sliderValue(d, +range.value)));
    txt.addEventListener('change', () => {
      const v = Number(txt.value.replace('−', '-'));
      if (!Number.isFinite(v)) return sync();
      const geo = C.fromShown(v, unit.textContent, d.dim, state.constants);
      commit(C.toSI(geo, d.dim, state.constants));
    });
    if (lockedLambda) {
      range.disabled = true;
      txt.disabled = true;
    }
    sync();
    const row = el('div', { class: `param${lockedLambda ? ' locked' : ''}` }, el('div', { class: 'top' }, el('span', { text: d.label }), out), range, el('div', { class: 'val' }, txt, unit), el('div', { class: 'help', text: d.help + (lockedLambda ? ' Real mode: Λ is fixed at the observed value (or 0).' : '') }));
    box.append(row);
  }
}

// ---------- probe ----------

function buildProbe() {
  const P = problem();
  const box = $('probe');
  box.replaceChildren();
  if (!P) return;
  const isPreset = P.kind === 'preset';
  const rel = isPreset ? state.probeRel[P.preset.id] : state.typed.probe;
  P.coords.forEach((c, i) => {
    const dim = P.dims[i];
    const scaled = isPreset && (dim === 'length' || dim === 'time');
    const ro = el('span', { class: 'ro' });
    const input = el('input', { type: 'text', inputmode: 'decimal', value: String(rel[i]), 'aria-label': `coordinate ${c}` });
    const syncRo = () => {
      const x = problem().x[i];
      ro.textContent = dim === 'angle' ? `${C.fmt((x * 180) / Math.PI, 4)}°` : isPreset ? `= ${fmtU(x, dim)}` : 'geometric units';
    };
    input.addEventListener('change', () => {
      const v = Number(input.value.replace('−', '-'));
      if (!Number.isFinite(v)) return;
      rel[i] = v;
      syncRo();
      schedule();
    });
    syncRo();
    ro.addEventListener('refresh', syncRo);
    box.append(el('label', {}, `${c}${scaled ? ` (× ${P.preset.scaleLabel})` : dim === 'angle' ? ' (rad)' : ''}`, input, ro));
  });
  $('observer').value = P.observer;
}

// ---------- typed metrics ----------

const EXAMPLES = [
  { name: 'Schwarzschild (ds² form)', coords: 't, r, θ, φ', params: 'M = 1476.6', defs: '', form: 'ds2', ds2: '-(1 - 2M/r) dt^2 + dr^2/(1 - 2M/r) + r^2 dθ^2 + r^2 sin(θ)^2 dφ^2', probe: [0, 8859.6, 1.1, 0.3] },
  { name: 'Kerr (matrix form)', coords: 't, r, θ, φ', params: 'M = 1476.6\na = 1300', defs: 'Σ = r^2 + a^2 cos(θ)^2\nΔ = r^2 - 2M r + a^2', form: 'matrix', cells: { '0,0': '-(1 - 2M r/Σ)', '0,3': '-2M a r sin(θ)^2/Σ', '1,1': 'Σ/Δ', '2,2': 'Σ', '3,3': '(r^2 + a^2 + 2M a^2 r sin(θ)^2/Σ) sin(θ)^2' }, probe: [0, 8859.6, 1.1, 0.3] },
  { name: 'Interior Schwarzschild star (constant density)', coords: 't, r, θ, φ', params: 'M = 1476.6\nR = 6000', defs: 'A = 3/2 sqrt(1 - 2M/R)\nB = 1/2 sqrt(1 - 2M r^2/R^3)', form: 'matrix', cells: { '0,0': '-(A - B)^2', '1,1': '1/(1 - 2M r^2/R^3)', '2,2': 'r^2', '3,3': 'r^2 sin(θ)^2' }, probe: [0, 3000, 1.1, 0.3] },
  { name: 'Gödel rotating universe', coords: 't, x, y, z', params: 'a = 1e6', defs: '', form: 'ds2', ds2: 'a^2 (-dt^2 - 2 exp(x) dt dy + dx^2 - exp(2x)/2 dy^2 + dz^2)', probe: [0, 0.3, 0.2, 0] },
  { name: 'Weak-field Earth (linearised)', coords: 't, x, y, z', params: 'M = 0.004435', defs: 'r = sqrt(x^2 + y^2 + z^2)\nΦ = -M/r', form: 'matrix', cells: { '0,0': '-(1 + 2Φ)', '1,1': '1 - 2Φ', '2,2': '1 - 2Φ', '3,3': '1 - 2Φ' }, probe: [0, 6.371e6, 0, 0] },
  { name: 'Vaidya (radiating star, null dust)', coords: 'v, r, θ, φ', params: 'm0 = 1476.6\nk = 0.01', defs: 'm = m0 + k v', form: 'ds2', ds2: '-(1 - 2m/r) dv^2 + 2 dv dr + r^2 dθ^2 + r^2 sin(θ)^2 dφ^2', probe: [0, 8859.6, 1.1, 0.3] },
  { name: 'Your own (blank 4×4)', coords: 't, x, y, z', params: '', defs: '', form: 'matrix', cells: { '0,0': '-1', '1,1': '1', '2,2': '1', '3,3': '1' }, probe: [0, 1, 1, 1] },
];

let typedCells = {};
function buildExampleSelect() {
  $('example').replaceChildren(...EXAMPLES.map((e, i) => el('option', { value: i, text: e.name })));
}
function loadExample(i) {
  const e = EXAMPLES[i];
  $('tCoords').value = e.coords;
  $('tParams').value = e.params;
  $('tDefs').value = e.defs;
  $('tForm').value = e.form;
  $('tSig').value = 'mostly-plus';
  $('tDs2').value = e.ds2 ?? '';
  typedCells = { ...(e.cells ?? {}) };
  pendingProbe = e.probe;
  buildMatrixInputs();
}
let pendingProbe = null;
function coordList() {
  return $('tCoords').value.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
}
function buildMatrixInputs() {
  const form = $('tForm').value;
  $('tDs2Wrap').hidden = form !== 'ds2';
  const box = $('tMatrix');
  box.hidden = form !== 'matrix';
  if (form !== 'matrix') return;
  const cs = coordList();
  const n = cs.length;
  box.replaceChildren();
  box.style.gridTemplateColumns = '1fr';
  const header = el('div', { class: 'mrow', style: `grid-template-columns: 28px repeat(${n}, minmax(0,1fr))` }, el('span'), ...cs.map((c) => el('span', { class: 'lab', text: c })));
  box.append(header);
  for (let i = 0; i < n; i++) {
    const row = el('div', { class: 'mrow', style: `grid-template-columns: 28px repeat(${n}, minmax(0,1fr))` }, el('span', { class: 'lab', text: cs[i] }));
    for (let j = 0; j < n; j++) {
      const key = `${Math.min(i, j)},${Math.max(i, j)}`;
      const inp = el('input', { type: 'text', spellcheck: 'false', value: typedCells[key] ?? '', placeholder: '0', 'aria-label': `g ${cs[i]} ${cs[j]}`, disabled: j < i, title: j < i ? 'Mirrors the upper triangle (the metric is symmetric)' : '' });
      if (j >= i)
        inp.addEventListener('input', () => {
          typedCells[key] = inp.value;
          const mirror = box.querySelector(`input[data-k="${j},${i}"]`);
          if (mirror) mirror.value = inp.value;
        });
      inp.dataset.k = `${i},${j}`;
      row.append(inp);
    }
    box.append(row);
  }
}

function parseAssignments(text, what) {
  const out = [];
  text.split(/\n|;/).forEach((line, k) => {
    const s = line.trim();
    if (!s) return;
    const m = /^([^=]+)=(.+)$/.exec(s);
    if (!m) throw new Error(`${what}, line ${k + 1}: write it as name = ${what === 'Parameters' ? 'number' : 'expression'}`);
    out.push([m[1].trim(), m[2].trim()]);
  });
  return out;
}

function applyTyped() {
  const err = $('tErr');
  err.hidden = true;
  try {
    const coords = coordList();
    const params = parseAssignments($('tParams').value, 'Parameters');
    const values = {};
    for (const [k, v] of params) {
      const num = Number(v.replace('−', '-'));
      if (!Number.isFinite(num)) throw new Error(`Parameter ${k}: "${v}" is not a number (put formulas in Definitions)`);
      values[k] = num;
    }
    const defs = parseAssignments($('tDefs').value, 'Definitions');
    const spec = { coords, params: Object.keys(values), defs, signature: $('tSig').value };
    if ($('tForm').value === 'ds2') spec.ds2 = $('tDs2').value;
    else spec.g = Object.fromEntries(Object.entries(typedCells).filter(([, v]) => v && v.trim()));
    const compiled = C.compileMetric(spec);
    const probe = pendingProbe && pendingProbe.length === coords.length ? pendingProbe.slice() : state.typed?.probe?.length === coords.length ? state.typed.probe : coords.map((_, i) => (i === 0 ? 0 : 1));
    pendingProbe = null;
    // evaluate once so errors (symmetry, quadratic form) show here
    const g = compiled.values(probe, values);
    const chk = C.checkMetricAt(g);
    state.typed = { compiled, params: values, probe };
    if (!chk.ok) {
      err.hidden = false;
      err.textContent = `At the probe point: ${chk.errors.join('; ')}. Move the probe point, or fix the metric.`;
    }
    buildProbe();
    schedule();
  } catch (e) {
    err.hidden = false;
    err.textContent = e.where ? `${e.where}: ${e.message}` : e.message;
  }
}

// ---------- Real / What-if ----------

/** In Real mode, refuse a change that would leave Real (undo it and say why). Returns true if kept. */
function guardReal(undo) {
  if (state.mode !== 'real') return true;
  const P = problem();
  let v;
  try {
    v = C.validity(P.metric, P.samples, P.params, state.constants, P.Lambda, P.observer, P.whatIf);
  } catch {
    return true;
  }
  if (v.mode === 'real') return true;
  undo();
  flash(`That would leave Real: ${v.reasons.join('; ')}. Switch to What-if to go there.`);
  return false;
}

let flashTimer = null;
function flash(msg) {
  $('modeNote').textContent = msg;
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => ($('modeNote').textContent = ''), 6000);
}

function setMode(mode) {
  if (mode === 'real' && state.mode !== 'real') {
    const notReal = !C.isCodata(state.constants) || last?.validity?.mode === 'whatif';
    if (notReal && !confirm('Switching to Real resets the constants to their real values and leaves exotic metrics. Go ahead?')) return;
    state.constants = { ...C.CODATA };
    state.undoConstants = null;
    for (const p of C.PRESETS) {
      if (!PRESET_SI[p.id]) continue;
      if (p.lambdaParam) PRESET_SI[p.id][p.lambdaParam] = p.params.find((d) => d.name === p.lambdaParam).min === 0 ? 0 : C.LAMBDA_OBSERVED;
    }
    state.mode = 'real';
    const P = problem();
    const v = P ? C.validity(P.metric, P.samples, P.params, state.constants, P.Lambda, P.observer, P.whatIf) : { mode: 'whatif' };
    if (v.mode !== 'real') {
      if (state.source === 'catalogue') delete PRESET_SI[state.presetId];
      const again = problem();
      const v2 = state.source === 'catalogue' ? C.validity(again.metric, again.samples, again.params, state.constants, again.Lambda, again.observer, again.whatIf) : v;
      if (v2.mode !== 'real') {
        state.source = 'catalogue';
        state.presetId = 'schwarzschild';
      }
    }
  } else state.mode = mode;
  document.querySelectorAll('#mode button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.mode === state.mode)));
  $('constBtn').title = state.mode === 'real' ? 'Real mode: you can preview other constants, but applying them needs What-if' : '';
  setSource(state.source);
}

// ---------- constants: preview, then apply ----------

function stagedConstants() {
  const num = (id) => Number($(id).value.replace('−', '-').replace('×10^', 'e'));
  return { c: num('kc'), G: num('kG'), Lambda: num('kL') };
}
function openConstants() {
  $('kc').value = state.constants.c;
  $('kG').value = state.constants.G;
  $('kL').value = state.constants.Lambda;
  renderPreview();
  $('constDlg').showModal();
}
function renderPreview() {
  const now = state.constants;
  const next = stagedConstants();
  const box = $('constPreview');
  if (![next.c, next.G, next.Lambda].every(Number.isFinite) || next.c <= 0 || next.G <= 0) {
    box.replaceChildren(el('p', { class: 'err', text: 'c and G must be positive numbers; Λ a number (1/m²).' }));
    $('constApply').disabled = true;
    return;
  }
  const rows = [];
  const row = (label, a, b, unit = '') => {
    const changed = Math.abs(a - b) > 1e-12 * Math.max(Math.abs(a), Math.abs(b));
    rows.push(el('tr', {}, el('td', { text: label }), el('td', { text: `${C.fmt(a, 4)} ${unit}` }), el('td', { class: changed ? 'chg' : '', text: `${C.fmt(b, 4)} ${unit}` })));
  };
  row('κ = 8πG/c⁴ (curvature per energy density)', C.kappa(now), C.kappa(next), 's² kg⁻¹ m⁻¹');
  row('Sun: Schwarzschild radius 2GM/c²', C.schwarzschildRadius(C.M_SUN, now), C.schwarzschildRadius(C.M_SUN, next), 'm');
  row('Earth: Schwarzschild radius', C.schwarzschildRadius(C.M_EARTH, now), C.schwarzschildRadius(C.M_EARTH, next), 'm');
  row('Light-crossing time of 1 AU', C.AU / now.c, C.AU / next.c, 's');
  row('de Sitter horizon √(3/Λ)', now.Lambda > 0 ? Math.sqrt(3 / now.Lambda) : Infinity, next.Lambda > 0 ? Math.sqrt(3 / next.Lambda) : Infinity, 'm');
  const P = problem();
  if (P?.kind === 'preset') {
    for (const d of P.preset.params.filter((q) => q.dim === 'mass' || q.dim === 'charge' || q.dim === 'velocity')) {
      const si = siValues(P.preset)[d.name];
      row(`${d.label}: geometric size`, C.fromSI(si, d.dim, now), C.fromSI(si, d.dim, next), d.dim === 'velocity' ? 'c' : 'm');
    }
  }
  const notes = [];
  const earthBH = C.schwarzschildRadius(C.M_EARTH, next) > C.R_EARTH;
  const sunBH = C.schwarzschildRadius(C.M_SUN, next) > C.R_SUN;
  notes.push(`Earth would ${earthBH ? '' : 'not '}be a black hole (that needs c below ${C.fmt(Math.sqrt((2 * next.G * C.M_EARTH) / C.R_EARTH), 4)} m/s, Earth's escape speed, at this G).`);
  if (sunBH) notes.push('The Sun would be inside its own horizon.');
  if (next.c < 30) notes.push('Everyday speeds would exceed c: cars and people would be "faster than light"; light-cone pictures would not apply to them.');
  // validity after
  let after = '';
  if (P) {
    const Lam = P.kind === 'preset' && P.preset.lambdaParam ? P.Lambda : next.Lambda;
    let v;
    if (P.kind === 'preset') {
      // parameters and sample points as they would be under the new constants
      const gv = geoValuesWith(P.preset, next);
      const pts = P.preset.samples(gv).map((s) => C.toGeometricPoint(P.preset, gv, s));
      const L2 = P.preset.lambdaParam ? gv[P.preset.lambdaParam] : next.Lambda;
      v = C.validity(compiledFor(P.preset.spec(gv)), pts, gv, next, L2, P.observer, P.preset.whatIf(gv));
    } else v = C.validity(P.metric, P.samples, P.params, next, Lam, P.observer, P.whatIf);
    after = v.mode === 'real' ? 'After applying: still Real.' : `After applying: What-if (${v.reasons.join('; ')}).`;
  }
  const realBlock = state.mode === 'real' && !C.isCodata(next);
  $('constApply').disabled = realBlock;
  box.replaceChildren(
    el('table', {}, el('tr', {}, el('th', { text: 'Derived value' }), el('th', { text: 'Now' }), el('th', { text: 'After' })), rows),
    ...notes.map((t) => el('p', { text: t })),
    el('p', { text: after }),
    realBlock ? el('p', { class: 'err', text: 'Real mode keeps the real constants. Switch to What-if to apply these.' }) : null,
  );
}
function geoValuesWith(p, k) {
  const si = siValues(p);
  return Object.fromEntries(p.params.map((d) => [d.name, C.fromSI(si[d.name], d.dim, k)]));
}

// ---------- tooltips ----------

const tip = $('tip');
function tipOn(node, html) {
  const show = (ev) => {
    tip.innerHTML = html;
    tip.hidden = false;
    const r = node.getBoundingClientRect();
    const x = Math.min(window.innerWidth - 350, Math.max(6, (ev?.clientX ?? r.left) + 12));
    let y = r.bottom + 6;
    if (y + 120 > window.innerHeight) y = r.top - 6 - tip.offsetHeight;
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
  };
  node.addEventListener('mouseenter', show);
  node.addEventListener('mousemove', show);
  node.addEventListener('mouseleave', () => (tip.hidden = true));
  node.addEventListener('click', show);
}
document.addEventListener('scroll', () => (tip.hidden = true), { passive: true });

// ---------- wiring ----------

let pending = false;
function schedule() {
  if (pending) return;
  pending = true;
  requestAnimationFrame(() => {
    pending = false;
    render();
    for (const r of document.querySelectorAll('#probe .ro')) r.dispatchEvent(new Event('refresh'));
  });
}

function setSource(src) {
  state.source = src;
  document.querySelectorAll('[data-src]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.src === src)));
  $('catPanel').hidden = src !== 'catalogue';
  $('typedPanel').hidden = src !== 'typed';
  buildPresetSelect();
  if (src === 'catalogue') buildParams();
  buildProbe();
  schedule();
}

$('preset').addEventListener('change', () => {
  const prev = state.presetId;
  state.presetId = $('preset').value;
  state.observer = null;
  if (!guardReal(() => (state.presetId = prev))) {
    $('preset').value = prev;
    return;
  }
  buildParams();
  buildProbe();
  schedule();
});
document.querySelectorAll('[data-src]').forEach((b) => b.addEventListener('click', () => setSource(b.dataset.src)));
document.querySelectorAll('#mode button').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
$('units').addEventListener('change', () => {
  state.units = $('units').value;
  if (state.source === 'catalogue') buildParams();
  buildProbe();
  schedule();
});
$('observer').addEventListener('change', () => {
  state.observer = $('observer').value;
  schedule();
});
document.querySelectorAll('#tensTabs button').forEach((b) =>
  b.addEventListener('click', () => {
    state.tensor = b.dataset.t;
    document.querySelectorAll('#tensTabs button').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
    if (last && !last.error) renderTensors(last);
  }),
);
document.querySelectorAll('#frameSeg button').forEach((b) =>
  b.addEventListener('click', () => {
    state.frame = b.dataset.frame === 'frame';
    document.querySelectorAll('#frameSeg button').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
    if (last && !last.error) renderTensors(last);
  }),
);
$('formulas').addEventListener('toggle', () => $('formulas').open && renderFormulas());
$('example').addEventListener('change', () => loadExample(+$('example').value));
$('tForm').addEventListener('change', buildMatrixInputs);
$('tCoords').addEventListener('change', buildMatrixInputs);
$('tApply').addEventListener('click', applyTyped);
$('constBtn').addEventListener('click', openConstants);
for (const id of ['kc', 'kG', 'kL']) $(id).addEventListener('input', renderPreview);
document.querySelectorAll('[data-k]').forEach((b) =>
  b.addEventListener('click', () => {
    const k = b.dataset.k;
    if (k === 'codata') {
      $('kc').value = C.CODATA.c;
      $('kG').value = C.CODATA.G;
      $('kL').value = 0;
    } else if (k === 'lambda') $('kL').value = C.LAMBDA_OBSERVED;
    else if (k === 'slow') $('kc').value = 1000;
    else if (k === 'strongG') $('kG').value = C.CODATA.G * 1e12;
    renderPreview();
  }),
);
$('constForm').addEventListener('submit', (e) => {
  if (e.submitter?.value !== 'apply') return;
  const next = stagedConstants();
  state.undoConstants = { ...state.constants };
  state.constants = next;
  $('undoConst').hidden = false;
  if (state.source === 'catalogue') buildParams();
  buildProbe();
  schedule();
});
$('undoConst').addEventListener('click', () => {
  if (!state.undoConstants) return;
  state.constants = state.undoConstants;
  state.undoConstants = null;
  $('undoConst').hidden = true;
  if (state.source === 'catalogue') buildParams();
  buildProbe();
  schedule();
});

// deep links: #preset=kerr&mode=whatif
const hash = new URLSearchParams(location.hash.slice(1));
if (hash.get('mode') === 'whatif') state.mode = 'whatif';
if (hash.get('preset') && C.presetById(hash.get('preset'))) state.presetId = hash.get('preset');
if (hash.get('tensor')) state.tensor = hash.get('tensor');
if (hash.get('frame') === '1') state.frame = true;
document.querySelectorAll('#mode button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.mode === state.mode)));
document.querySelectorAll('#tensTabs button').forEach((x) => x.setAttribute('aria-selected', String(x.dataset.t === state.tensor)));
document.querySelectorAll('#frameSeg button').forEach((x) => x.setAttribute('aria-checked', String((x.dataset.frame === 'frame') === state.frame)));
buildExampleSelect();
loadExample(0);
loadFormulas().then(() => schedule());
setSource(hash.get('typed') === '1' ? 'typed' : 'catalogue');
if (hash.get('typed') === '1') applyTyped();
if (hash.get('formulas') === '1') $('formulas').open = true;

// ---------------------------------------------------------------- first-run tour
const WB_TOUR = [
  { title: 'The metric workbench', text: 'A metric is the rule for measuring distances and times in a spacetime. Put one in, and this page works out how curved it is and what matter would be needed to curve it that way.' },
  { at: ['#preset'], title: 'Pick a spacetime', text: 'The catalogue has the famous ones: Schwarzschild, Kerr, a charged hole, an expanding universe, a wormhole, a warp bubble. Their parameters are just below. "Type a metric" lets you enter your own.' },
  { at: ['#probe'], title: 'Where to look', text: 'Everything is computed at this probe point. Change r (or t, θ) to see how the curvature and the matter change from place to place.' },
  { at: ['#verdict'], title: 'The verdict', text: 'First the invariants (numbers every observer agrees on), then the matter this spacetime needs and whether it passes the energy conditions, the tests that real matter passes. A wormhole fails them: it needs negative energy.' },
  { at: ['#mode'], title: 'Real or What-if', text: 'Real keeps the measured constants and only matter that could exist. What-if allows anything and lists every rule that is broken.' },
  { at: ['#grid'], title: 'The tensors', text: 'Each tab is one of the quantities in Einstein\'s equation, shown as a heat grid. Hover or tap a cell to see what it means. "Checked against the books", lower down, compares the numbers with the formulas in the textbooks.' },
];
$('tourBtn').addEventListener('click', () => startTour(WB_TOUR, { key: 'workbench' }));
firstRun('workbench', WB_TOUR, { delay: 900 });
window.__wb = { state, compute, C };
