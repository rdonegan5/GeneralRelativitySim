// Built from core/metric.ts by scripts/build-core.mjs. Edit the .ts file, not this one.
// A metric = coordinate names + parameters + helper definitions + the n×n matrix g_μν of
// expressions (geometric units, G = c = 1, lengths in metres unless a preset says otherwise).
// compileMetric checks every name and builds a function x ↦ g(x) on jets of any order.

import { parse, compile, symbols, ParseError, toSympy, asciiName } from './expr.js?v=202612231951';
                                                     
import { Jet, asJet } from './taylor.js?v=202612231951';
                                           
import { symmetricEigen } from './linalg.js?v=202612231951';

                                                       

                             
                                                                            
                   
                                                        
                   
                                                         
                            
                                                                                         
                             
                                                                                             
               
                        
 

                                 
            
                   
                                                                               
                                                                        
                               
                                                                  
                                                                                        
                                
                            
                      
 

export class MetricError extends Error {
  where        ;
  constructor(where        , message        ) {
    super(message);
    this.where = where;
  }
}

const NAME = /^[A-Za-z_Ͱ-Ͽἀ-῿][A-Za-z0-9_Ͱ-Ͽἀ-῿']*$/;

export function compileMetric(spec            )                 {
  const n = spec.coords.length;
  if (n < 2 || n > 8) throw new MetricError('coords', 'need between 2 and 8 coordinates');
  const known = new Set        ();
  const declare = (name        , where        ) => {
    if (!NAME.test(name) || name.startsWith('__') || name === 'constructor' || name === 'prototype') throw new MetricError(where, `'${name}' is not a valid name`);
    if (known.has(name)) throw new MetricError(where, `'${name}' is defined twice`);
    if (name === 'pi' || name === 'π') throw new MetricError(where, `'${name}' is reserved`);
    known.add(name);
  };
  spec.coords.forEach((c) => declare(c, 'coords'));
  spec.params.forEach((p) => declare(p, 'params'));
  const sign = spec.signature === 'mostly-minus' ? -1 : 1;

  const wrapParse = (src        , where        )       => {
    try {
      return parse(src);
    } catch (e) {
      if (e instanceof ParseError) throw new MetricError(where, `${e.message} (at character ${e.pos + 1})`);
      throw e;
    }
  };
  const wrapCompile = (node      , where        , names             )           => {
    try {
      return compile(node, names);
    } catch (e) {
      if (e instanceof ParseError) throw new MetricError(where, e.message);
      throw e;
    }
  };

  const defsAst                   = [];
  const defs                       = [];
  for (const [name, src] of spec.defs ?? []) {
    const node = wrapParse(src, `definition ${name}`);
    defs.push([name, wrapCompile(node, `definition ${name}`, known)]);
    declare(name, `definition ${name}`);
    defsAst.push([name, node]);
  }

  const env0 = (x          , params                        , k        )      => {
    const env      = Object.create(null);
    spec.coords.forEach((c, i) => (env[c] = Jet.variable(n, k, i, x[i])));
    for (const p of spec.params) {
      const v = params[p];
      if (typeof v !== 'number' || !Number.isFinite(v)) throw new MetricError('params', `parameter ${p} has no value`);
      env[p] = v;
    }
    for (const [name, f] of defs) env[name] = f(env);
    return env;
  };

  let comps                       ;
  let ast                           = null;
  let ds2Ast              = null;
  let jetsFn                                  ;

  if (spec.ds2 !== undefined && spec.ds2.trim() !== '') {
    // ds² is a quadratic form in the differentials d<coord>. Read off g_μν by polarisation:
    // g_μμ = ds²(e_μ), g_μν = (ds²(e_μ+e_ν) − ds²(e_μ) − ds²(e_ν)) / 2.
    const src = spec.ds2.replace(/^\s*d\s*s\s*(\^\s*2|²)\s*=/, '');
    ds2Ast = wrapParse(src, 'ds²');
    const dnames = spec.coords.map((c) => 'd' + c);
    for (const d of dnames) if (known.has(d)) throw new MetricError('ds²', `'${d}' clashes with a name; rename it`);
    const used = symbols(ds2Ast);
    if (!dnames.some((d) => used.has(d))) throw new MetricError('ds²', `no differentials found: write d${spec.coords[0]}, d${spec.coords[1]}, …`);
    const f = wrapCompile(ds2Ast, 'ds²', new Set([...known, ...dnames]));
    jetsFn = (env, k) => {
      const at = (dx          )          => {
        const e      = Object.assign(Object.create(null), env);
        dnames.forEach((d, i) => (e[d] = dx[i]));
        return f(e);
      };
      const unit = (i        ) => dnames.map((_, j) => (i === j ? 1 : 0));
      const diag = spec.coords.map((_, i) => asJet(at(unit(i)), n, k));
      const g          = [];
      for (let i = 0; i < n; i++) {
        g.push([]);
        for (let j = 0; j < n; j++) {
          if (i === j) g[i].push(diag[i]);
          else if (j < i) g[i].push(g[j][i]);
          else {
            const both = asJet(at(dnames.map((_, m) => (m === i || m === j ? 1 : 0))), n, k);
            const out = new Jet(n, k);
            for (let q = 0; q < out.c.length; q++) out.c[q] = (both.c[q] - diag[i].c[q] - diag[j].c[q]) / 2;
            g[i].push(out);
          }
        }
      }
      // check it really is quadratic: ds²(2e) = 4 ds²(e) and ds²(-e) = ds²(e)
      for (let i = 0; i < n; i++) {
        const two = asJet(at(dnames.map((_, j) => (i === j ? 2 : 0))), n, 0).c[0];
        const minus = asJet(at(dnames.map((_, j) => (i === j ? -1 : 0))), n, 0).c[0];
        const one = diag[i].c[0];
        const tol = 1e-9 * Math.max(1, Math.abs(one));
        if (Math.abs(two - 4 * one) > 4 * tol || Math.abs(minus - one) > tol)
          throw new MetricError('ds²', `ds² is not quadratic in d${spec.coords[i]}: every term needs exactly two differentials`);
      }
      return g;
    };
  } else {
    comps = [];
    ast = [];
    const lowerChecks                               = [];
    const g = spec.g ?? {};
    for (const key of Object.keys(g)) {
      const m = /^(\d+),(\d+)$/.exec(key);
      if (!m || +m[1] >= n || +m[2] >= n) throw new MetricError('g', `bad component key '${key}'`);
    }
    for (let i = 0; i < n; i++) {
      comps.push([]);
      ast.push([]);
      for (let j = 0; j < n; j++) {
        const where = `g[${spec.coords[i]},${spec.coords[j]}]`;
        const src = g[`${i},${j}`];
        const srcT = g[`${j},${i}`];
        if (j < i) {
          // lower triangle: must agree with the upper one if both were typed (checked numerically)
          comps[i].push(null);
          ast[i].push(null);
          if (src !== undefined && src.trim() !== '' && srcT !== undefined && srcT.trim() !== '' && src.replace(/\s/g, '') !== srcT.replace(/\s/g, '')) {
            lowerChecks.push([i, j, wrapCompile(wrapParse(src, where), where, known)]);
          }
          continue;
        }
        const s = src !== undefined && src.trim() !== '' ? src : srcT !== undefined && srcT.trim() !== '' && i !== j ? srcT : undefined;
        if (s === undefined || s.trim() === '' || s.trim() === '0') {
          comps[i].push(null);
          ast[i].push(null);
          continue;
        }
        const node = wrapParse(s, where);
        ast[i].push(node);
        comps[i].push(wrapCompile(node, where, known));
      }
    }
    jetsFn = (env, k) => {
      const out          = [];
      for (let i = 0; i < n; i++) {
        out.push([]);
        for (let j = 0; j < n; j++) {
          if (j < i) out[i].push(out[j][i]);
          else {
            const f = comps[i][j];
            out[i].push(asJet(f ? f(env) : 0, n, k));
          }
        }
      }
      for (const [i, j, f] of lowerChecks) {
        const lo = asJet(f(env), n, 0).c[0];
        const up = out[j][i].c[0];
        if (Math.abs(lo - up) > 1e-9 * Math.max(Math.abs(lo), Math.abs(up), 1e-300))
          throw new MetricError(`g[${spec.coords[i]},${spec.coords[j]}]`, `not symmetric: g[${spec.coords[i]},${spec.coords[j]}] = ${lo} but g[${spec.coords[j]},${spec.coords[i]}] = ${up}`);
      }
      return out;
    };
  }

  const jets = (x          , params                        , k        )          => {
    if (x.length !== n) throw new MetricError('point', `the point needs ${n} coordinates`);
    const g = jetsFn(env0(x, params, k), k);
    if (sign === 1) return g;
    return g.map((row) => row.map((e) => {
      const o = new Jet(n, k);
      for (let q = 0; q < o.c.length; q++) o.c[q] = -e.c[q];
      return o;
    }));
  };
  return {
    n,
    spec,
    jets,
    values: (x, params) => jets(x, params, 0).map((row) => row.map((e) => e.c[0])),
    ast,
    defsAst,
    ds2Ast,
  };
}

                              
              
                                                         
                   
                                           
                        
              
                    
 

/** Signature, finiteness and invertibility of g at one point (g already normalised to −+++). */
export function checkMetricAt(g            )              {
  const n = g.length;
  const errors           = [];
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++)
      if (!Number.isFinite(g[i][j])) {
        errors.push(`g has an infinite or undefined component here (row ${i + 1}, column ${j + 1}): a horizon, a coordinate singularity or outside the metric's domain`);
        return { ok: false, errors, eigenvalues: [], det: NaN, negatives: 0 };
      }
  // Components carry different units (g_tt vs r²), so judge invertibility on the
  // diagonally rescaled matrix D^-½ g D^-½ (same signature, by Sylvester's law of inertia).
  const d = g.map((row, i) => (row[i] !== 0 ? 1 / Math.sqrt(Math.abs(row[i])) : 1));
  const scaled = g.map((row, i) => row.map((v, j) => v * d[i] * d[j]));
  const { values: sv } = symmetricEigen(scaled);
  const { values } = symmetricEigen(g);
  const det = values.reduce((p, v) => p * v, 1);
  const negatives = sv.filter((v) => v < 0).length;
  const scale = Math.max(...sv.map(Math.abs));
  if (scale === 0 || sv.some((v) => Math.abs(v) <= 1e-12 * scale)) {
    errors.push('g is not invertible here (an eigenvalue is zero): a horizon or a coordinate singularity, so curvature cannot be computed at this point');
  } else if (negatives !== 1) {
    if (negatives === n - 1) errors.push(`signature is (+,−,−,…): ${negatives} negative directions. Switch the sign convention to "mostly minus"`);
    else errors.push(`signature has ${negatives} negative eigenvalues; a spacetime needs exactly one time direction (Lorentzian signature)`);
  }
  return { ok: errors.length === 0, errors, eigenvalues: values, det, negatives };
}

                            
                   
                   
                           
                            
               
               
 

/** The metric as SymPy source (ASCII names), for the exact-formula worker and the offline generator. */
export function sympySpec(m                )            {
  const { spec } = m;
  const out            = {
    coords: spec.coords.map(asciiName),
    params: spec.params.map(asciiName),
    defs: m.defsAst.map(([name, node]) => [asciiName(name), toSympy(node)]),
    g: {},
    sign: spec.signature === 'mostly-minus' ? -1 : 1,
  };
  const all = [...out.coords, ...out.params, ...out.defs.map((d) => d[0])];
  if (new Set(all).size !== all.length) throw new MetricError('names', 'two names become the same in ASCII (e.g. θ and theta); rename one');
  if (m.ds2Ast) {
    out.ds2 = toSympy(m.ds2Ast, (s) => (spec.coords.includes(s.slice(1)) && s.startsWith('d') && !spec.params.includes(s) ? 'd_' + asciiName(s.slice(1)) : asciiName(s)));
  } else if (m.ast) {
    m.ast.forEach((row, i) => row.forEach((node, j) => {
      if (node && j >= i) out.g[`${i},${j}`] = toSympy(node);
    }));
  }
  return out;
}
