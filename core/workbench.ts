// The workbench pipeline: metric + point → curvature → implied matter → energy conditions →
// a plain-language reading and the Real / What-if verdict. Pure functions, no DOM.

import { curvature } from './tensors.ts';
import type { Curvature } from './tensors.ts';
import type { CompiledMetric } from './metric.ts';
import { checkMetricAt } from './metric.ts';
import { observerFrame, stressEnergy, toFrame, hawkingEllis, energyConditions } from './matter.ts';
import type { Frame, Analysis, Condition, ObserverKind } from './matter.ts';
import type { Constants } from './units.ts';
import { CODATA, LAMBDA_OBSERVED } from './units.ts';

export interface Result {
  curv: Curvature;
  /** T_μν, coordinate components, geometric (1/m²) */
  T: number[][];
  frame: Frame;
  /** frame components of g (η), Ricci, Einstein and T */
  Ricf: number[][];
  Gf: number[][];
  Tf: number[][];
  analysis: Analysis;
  conditions: Condition[];
  /** typical curvature magnitude here (1/m²) */
  curvScale: number;
  /** rounding-noise floor for curvature components here (1/m²): anything smaller reads as zero */
  noise: number;
  flat: boolean;
  Lambda: number;
}

/** A scale for "how big could curvature be here" from the connection, so rounding noise reads as zero. */
function connectionScale(c: Curvature): number {
  const n = c.n;
  let s = 0;
  for (let a = 0; a < n; a++)
    for (let b = 0; b < n; b++)
      for (let d = 0; d < n; d++) {
        const v = c.Gamma[a][b][d];
        if (!v) continue;
        const norm = Math.sqrt(Math.abs(c.g[a][a]) / Math.max(Math.abs(c.g[b][b] * c.g[d][d]), 1e-300));
        s = Math.max(s, Math.abs(v) * (Number.isFinite(norm) ? norm : 1));
      }
  return s * s;
}

export function analyse(metric: CompiledMetric, x: number[], params: Record<string, number>, Lambda: number, observer: ObserverKind, opts: { bianchi?: boolean } = {}): Result {
  const curv = curvature(metric, x, params, opts);
  const T = stressEnergy(curv, Lambda);
  const frame = observerFrame(curv.g, curv.gInv, observer);
  const Ricf = toFrame(curv.Ricci, frame);
  const Gf = toFrame(curv.Einstein, frame);
  const Tf = toFrame(T, frame);
  const kScale = Math.sqrt(Math.abs(curv.Kretschmann));
  const riemannFrameMax = Math.max(Math.abs(curv.R), ...Ricf.flat().map(Math.abs));
  const conn = connectionScale(curv);
  // Curvature is a difference of terms of size ~Γ² and ~∂Γ; rounding leaves ~1e-16 of those.
  const noise = 1e-12 * Math.max(conn, kScale, Math.abs(Lambda));
  const curvScale = Math.max(kScale, riemannFrameMax, Math.abs(Lambda), noise);
  const flat = kScale <= noise && riemannFrameMax <= noise;
  const analysis = hawkingEllis(Tf, noise);
  const conditions = energyConditions(Tf, analysis);
  return { curv, T, frame, Ricf, Gf, Tf, analysis, conditions, curvScale, noise, flat, Lambda };
}

export type MatterKind = 'flat' | 'vacuum' | 'vacuum-lambda' | 'lambda-like' | 'dust' | 'perfect-fluid' | 'electromagnetic' | 'anisotropic' | 'not-type-I';

export interface Reading {
  kind: MatterKind;
  /** one line, with numbers formatted by the caller's density formatter */
  text: string;
  exotic: boolean;
}

/** The plain-language summary line. `density` formats a geometric energy density (1/m²). */
export function describe(r: Result, density: (geo: number) => string): Reading {
  const a = r.analysis;
  const nec = r.conditions.find((c) => c.name === 'NEC')!;
  if (a.type === 'vacuum') {
    if (r.flat) return { kind: 'flat', text: 'Flat and empty: no curvature and no matter here. Any nonzero Christoffel symbols are just the coordinates bending, not spacetime.', exotic: false };
    if (r.Lambda !== 0) return { kind: 'vacuum-lambda', text: 'Vacuum with a cosmological constant: curved, but no matter here (R_μν = Λ g_μν).', exotic: false };
    return { kind: 'vacuum', text: 'Vacuum: spacetime is curved here, but there is no matter (R_μν = 0). The curvature is pure tidal stretching (Weyl curvature).', exotic: false };
  }
  if (a.type !== 'I') return { kind: 'not-type-I', text: a.note + (nec.verdict === 'violated' ? ' The null energy condition fails: exotic.' : ''), exotic: nec.verdict === 'violated' };
  const rho = a.rho!;
  const ps = a.pressures!.map((p) => p.value);
  const tol = 1e-7 * a.scale;
  const eq = (u: number, v: number) => Math.abs(u - v) <= tol;
  let kind: MatterKind;
  let text: string;
  if (ps.every((p) => eq(p, -rho))) {
    kind = 'lambda-like';
    text = `Vacuum energy (behaves like a cosmological constant): p = −ρ, ρ = ${density(rho)}.`;
  } else if (ps.every((p) => eq(p, 0))) {
    kind = 'dust';
    text = `Dust: pressure-free matter with ρ = ${density(rho)}.`;
  } else if (ps.every((p) => eq(p, ps[0]))) {
    kind = 'perfect-fluid';
    text = `Perfect fluid: ρ = ${density(rho)}, p = ${density(ps[0])} (w = p/ρ = ${(ps[0] / rho).toPrecision(3)}).`;
  } else if (ps.length === 3 && eq(rho + ps.reduce((s, p) => s + p, 0) - 2 * rho, 0) && ps.filter((p) => eq(p, -rho)).length === 1 && ps.filter((p) => eq(p, rho)).length === 2) {
    kind = 'electromagnetic';
    text = `Electromagnetic-like (traceless): tension −ρ along one axis, pressure +ρ across it, ρ = ${density(rho)}; a static electric or magnetic field looks like this.`;
  } else {
    kind = 'anisotropic';
    text = `Anisotropic matter: ρ = ${density(rho)}, principal pressures ${ps.map(density).join(', ')}.`;
  }
  let exotic = false;
  if (rho < -tol) {
    text += ' Needs negative energy density: exotic matter.';
    exotic = true;
  } else if (nec.verdict === 'violated') {
    text += ' Violates the null energy condition: exotic matter.';
    exotic = true;
  }
  return { kind, text, exotic };
}

export interface SampleFailure {
  /** the sample point (geometric) */
  x: number[];
  rule: string;
}

export interface Validity {
  mode: 'real' | 'whatif';
  reasons: string[];
  /** sampled points and failures (for the badge tooltip) */
  sampled: number;
  failures: SampleFailure[];
}

/**
 * Real = a checked property: constants at CODATA (Λ zero or observed), the metric is not an
 * exotic preset, and the implied T is type I (or vacuum) and satisfies WEC and DEC at every
 * sampled point. Anything else is What-if, with the broken rules listed.
 */
export function validity(
  metric: CompiledMetric,
  points: number[][],
  params: Record<string, number>,
  constants: Constants,
  Lambda: number,
  observer: ObserverKind,
  presetReasons: string[],
): Validity {
  const reasons = [...presetReasons];
  if (constants.c !== CODATA.c) reasons.push('c changed');
  if (constants.G !== CODATA.G) reasons.push('G changed');
  if (Lambda !== 0 && Math.abs(Lambda / LAMBDA_OBSERVED - 1) > 1e-9) reasons.push('Λ is not 0 or the observed value');
  const failures: SampleFailure[] = [];
  let sampled = 0;
  for (const x of points) {
    let r: Result;
    try {
      const g = metric.values(x, params);
      if (!checkMetricAt(g).ok) continue; // skip points where the metric is not regular (e.g. inside a horizon in these coordinates)
      r = analyse(metric, x, params, Lambda, observer);
    } catch {
      continue;
    }
    sampled++;
    if (r.analysis.type !== 'I' && r.analysis.type !== 'vacuum') failures.push({ x, rule: `Hawking–Ellis type ${r.analysis.type}: no physical rest frame for the matter` });
    for (const c of r.conditions) if ((c.name === 'WEC' || c.name === 'DEC' || c.name === 'NEC') && c.verdict === 'violated') failures.push({ x, rule: `${c.name} violated` });
  }
  const seen = new Set<string>();
  for (const f of failures) if (!seen.has(f.rule)) {
    seen.add(f.rule);
    reasons.push(`${f.rule} (at ${failures.filter((g) => g.rule === f.rule).length} of ${sampled} sampled points)`);
  }
  if (sampled === 0) reasons.push('no regular sample points to check');
  return { mode: reasons.length ? 'whatif' : 'real', reasons, sampled, failures };
}
