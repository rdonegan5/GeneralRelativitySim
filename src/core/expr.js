// Built from core/expr.ts by scripts/build-core.mjs. Edit the .ts file, not this one.
// A small, whitelisted expression language for metric components. Typed metrics are parsed
// into an AST here and never handed to eval() or new Function(): only the operators and
// functions listed below exist, and every name must be a coordinate, a parameter or a
// definition the user made.
//
// The same AST is compiled to a jet function (numbers + exact derivatives), printed as
// SymPy source (for the exact-formula worker) and printed as LaTeX (for display).

import * as J from './taylor.js?v=202612232349';
                                           

                  
                           
                              
                         
                                                                  
                                            

export class ParseError extends Error {
  pos        ;
  constructor(message        , pos        ) {
    super(message);
    this.pos = pos;
  }
}

/** Functions a metric may use, with their jet implementation. */
const FUNCS                                          = {
  sin: J.sin,
  cos: J.cos,
  tan: J.tan,
  cot: (a) => J.div(J.cos(a), J.sin(a)),
  sec: (a) => J.inv(J.cos(a)),
  csc: (a) => J.inv(J.sin(a)),
  sinh: J.sinh,
  cosh: J.cosh,
  tanh: J.tanh,
  coth: (a) => J.inv(J.tanh(a)),
  sech: (a) => J.inv(J.cosh(a)),
  csch: (a) => J.inv(J.sinh(a)),
  exp: J.exp,
  log: J.log,
  sqrt: J.sqrt,
  abs: J.abs,
  asin: J.asin,
  acos: J.acos,
  atan: J.atan,
};
const ALIASES                         = { ln: 'log', arcsin: 'asin', arccos: 'acos', arctan: 'atan' };
export const FUNCTION_NAMES = [...Object.keys(FUNCS), ...Object.keys(ALIASES)];
const CONSTANTS                         = { pi: Math.PI, π: Math.PI };
// own-property lookups only: 'constructor' or '__proto__' must never resolve to anything
const has = (o        , k        ) => Object.prototype.hasOwnProperty.call(o, k);

const MAX_LEN = 4000;
const MAX_DEPTH = 120;

                                                                                  

const SUPERSCRIPTS                         = { '²': '^2', '³': '^3', '⁴': '^4', '⁻¹': '^(-1)' };

function normalise(src        )         {
  return src
    .replace(/⁻¹/g, '^(-1)')
    .replace(/[²³⁴]/g, (m) => SUPERSCRIPTS[m])
    .replace(/[−–]/g, '-')
    .replace(/[·×⋅]/g, '*')
    .replace(/\*\*/g, '^');
}

const ID_START = /[A-Za-z_Ͱ-Ͽἀ-῿]/;
const ID_PART = /[A-Za-z0-9_Ͱ-Ͽἀ-῿']/;

function tokenize(src        )        {
  const out        = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      const m = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(src.slice(i));
      if (!m) throw new ParseError(`bad number`, i);
      out.push({ k: 'num', s: m[0], v: Number(m[0]), pos: i });
      i += m[0].length;
      continue;
    }
    if (ID_START.test(ch)) {
      let j = i + 1;
      while (j < src.length && ID_PART.test(src[j])) j++;
      out.push({ k: 'id', s: src.slice(i, j), pos: i });
      i = j;
      continue;
    }
    if ('+-*/^(),'.includes(ch)) {
      out.push({ k: 'op', s: ch, pos: i });
      i++;
      continue;
    }
    throw new ParseError(`unexpected character '${ch}'`, i);
  }
  out.push({ k: 'end', s: '', pos: src.length });
  return out;
}

/** Parse an expression. Implicit multiplication is allowed: 2M, 2(r+1), (a)(b), 2 sin(x). */
export function parse(source        )       {
  if (source.length > MAX_LEN) throw new ParseError(`expression longer than ${MAX_LEN} characters`, MAX_LEN);
  const src = normalise(source);
  const toks = tokenize(src);
  let p = 0;
  let depth = 0;
  const peek = () => toks[p];
  const next = () => toks[p++];
  const expect = (s        ) => {
    const t = next();
    if (t.s !== s) throw new ParseError(t.k === 'end' ? `missing '${s}'` : `expected '${s}' but found '${t.s}'`, t.pos);
  };
  const enter = (pos        ) => {
    if (++depth > MAX_DEPTH) throw new ParseError('expression nested too deeply', pos);
  };

  function expr()       {
    enter(peek().pos);
    let a = term();
    while (peek().s === '+' || peek().s === '-') {
      const op = next().s             ;
      a = { t: 'op', op, a, b: term() };
    }
    depth--;
    return a;
  }
  const startsFactor = (t     ) => t.k === 'num' || t.k === 'id' || t.s === '(';
  function term()       {
    let a = unary();
    for (;;) {
      const t = peek();
      if (t.s === '*' || t.s === '/') {
        next();
        a = { t: 'op', op: t.s             , a, b: unary() };
      } else if (startsFactor(t)) {
        a = { t: 'op', op: '*', a, b: power() };
      } else break;
    }
    return a;
  }
  function unary()       {
    if (peek().s === '-') {
      next();
      return { t: 'neg', a: unary() };
    }
    if (peek().s === '+') {
      next();
      return unary();
    }
    return power();
  }
  function power()       {
    const base = atom();
    if (peek().s === '^') {
      next();
      enter(peek().pos);
      const e = unary(); // right-associative, allows 2^-1
      depth--;
      return { t: 'op', op: '^', a: base, b: e };
    }
    return base;
  }
  function atom()       {
    const t = next();
    if (t.k === 'num') return { t: 'num', v: t.v  };
    if (t.k === 'id') {
      const name = has(ALIASES, t.s) ? ALIASES[t.s] : t.s;
      if (peek().s === '(' && has(FUNCS, name)) {
        next();
        const args = [expr()];
        while (peek().s === ',') {
          next();
          args.push(expr());
        }
        expect(')');
        if (args.length !== 1) throw new ParseError(`${name}() takes one argument`, t.pos);
        return { t: 'call', fn: name, args };
      }
      if (has(FUNCS, name)) throw new ParseError(`${name} needs brackets: ${name}(…)`, t.pos);
      return { t: 'sym', name: t.s };
    }
    if (t.s === '(') {
      const e = expr();
      expect(')');
      return e;
    }
    throw new ParseError(t.k === 'end' ? 'expression ends too early' : `unexpected '${t.s}'`, t.pos);
  }

  const root = expr();
  if (peek().k !== 'end') throw new ParseError(`unexpected '${peek().s}'`, peek().pos);
  return root;
}

/** Names used by an expression (excluding pi). */
export function symbols(n      , out = new Set        ())              {
  switch (n.t) {
    case 'sym':
      if (!has(CONSTANTS, n.name)) out.add(n.name);
      break;
    case 'neg':
      symbols(n.a, out);
      break;
    case 'op':
      symbols(n.a, out);
      symbols(n.b, out);
      break;
    case 'call':
      n.args.forEach((a) => symbols(a, out));
      break;
  }
  return out;
}

                                          
                                             

/** Compile to a closure over jets. Unknown names are rejected here, not at run time. */
export function compile(n      , known             )           {
  switch (n.t) {
    case 'num': {
      const v = n.v;
      return () => v;
    }
    case 'sym': {
      if (has(CONSTANTS, n.name)) {
        const v = CONSTANTS[n.name];
        return () => v;
      }
      if (!known.has(n.name)) throw new ParseError(`unknown name '${n.name}': use a coordinate, a parameter or a definition`, 0);
      const name = n.name;
      return (env) => env[name];
    }
    case 'neg': {
      const a = compile(n.a, known);
      return (env) => J.neg(a(env));
    }
    case 'op': {
      const a = compile(n.a, known);
      const b = compile(n.b, known);
      switch (n.op) {
        case '+':
          return (env) => J.add(a(env), b(env));
        case '-':
          return (env) => J.sub(a(env), b(env));
        case '*':
          return (env) => J.mul(a(env), b(env));
        case '/':
          return (env) => J.div(a(env), b(env));
        case '^':
          return (env) => J.pow(a(env), b(env));
      }
    }
    // eslint-disable-next-line no-fallthrough
    case 'call': {
      if (!has(FUNCS, n.fn)) throw new ParseError(`unknown function '${n.fn}'`, 0);
      const f = FUNCS[n.fn];
      const a = compile(n.args[0], known);
      return (env) => f(a(env));
    }
  }
}

// ---------- printing ----------

const GREEK                         = {
  α: 'alpha', β: 'beta', γ: 'gamma', δ: 'delta', ε: 'epsilon', ζ: 'zeta', η: 'eta', θ: 'theta', ι: 'iota',
  κ: 'kappa', λ: 'lambda', μ: 'mu', ν: 'nu', ξ: 'xi', ο: 'omicron', π: 'pi', ρ: 'rho', σ: 'sigma', τ: 'tau',
  υ: 'upsilon', φ: 'phi', ϕ: 'phi', χ: 'chi', ψ: 'psi', ω: 'omega', Λ: 'Lambda', Φ: 'Phi', Ω: 'Omega',
  Δ: 'Delta', Σ: 'Sigma', Γ: 'Gamma', Θ: 'Theta', Ψ: 'Psi', Ξ: 'Xi', Π: 'Pi',
};

/** A plain ASCII identifier for SymPy (θ → theta, r' → r_p). Keeps names distinct. */
export function asciiName(name        )         {
  let s = '';
  for (const ch of name) s += GREEK[ch] ? (s && !s.endsWith('_') ? '_' : '') + GREEK[ch] : ch === "'" ? '_p' : ch;
  if (/^(lambda|pi|E|I|N|S|O|Q|beta|gamma|zeta)$/.test(s)) s += '_';
  return s;
}

const PREC                         = { '+': 1, '-': 1, '*': 2, '/': 2, neg: 3, '^': 4 };

function prec(n      )         {
  if (n.t === 'op') return PREC[n.op];
  if (n.t === 'neg') return PREC.neg;
  if (n.t === 'num' && n.v < 0) return PREC.neg;
  return 9;
}

/** SymPy source. Numbers become exact rationals where they are short decimals. */
export function toSympy(n      , rename                        = asciiName)         {
  const wrap = (c      , p        , strict = false) => {
    const s = toSympy(c, rename);
    return prec(c) < p || (strict && prec(c) === p) ? `(${s})` : s;
  };
  switch (n.t) {
    case 'num': {
      if (Number.isInteger(n.v)) return String(n.v);
      const s = String(n.v);
      return /e/i.test(s) ? `Float('${s}')` : `Rational('${s}')`;
    }
    case 'sym':
      return n.name === 'π' || n.name === 'pi' ? 'pi' : rename(n.name);
    case 'neg':
      return `-${wrap(n.a, PREC.neg)}`;
    case 'op':
      if (n.op === '^') return `${wrap(n.a, 5)}**${wrap(n.b, 5)}`;
      return `${wrap(n.a, PREC[n.op])}${n.op === '+' || n.op === '-' ? ` ${n.op} ` : n.op}${wrap(n.b, PREC[n.op], n.op === '-' || n.op === '/')}`;
    case 'call':
      return `${n.fn}(${toSympy(n.args[0], rename)})`;
  }
}

const LATEX_GREEK = new Set(Object.values(GREEK));

function latexName(name        )         {
  const m = /^([^_0-9']+)(_?)([0-9A-Za-z]*)('*)$/.exec(name);
  const base = m ? m[1] : name;
  const sub = m ? m[3] : '';
  const primes = m ? m[4] : '';
  let b = GREEK[base] && LATEX_GREEK.has(GREEK[base]) ? `\\${GREEK[base]}` : base.length > 1 ? `\\mathrm{${base}}` : base;
  if (base === 'ϕ') b = '\\phi';
  return b + (sub ? `_{${sub}}` : '') + primes;
}

/** LaTeX for display of what the user typed (not simplified). */
export function toLatex(n      )         {
  const wrap = (c      , p        , strict = false) => {
    const s = toLatex(c);
    return prec(c) < p || (strict && prec(c) === p) ? `\\left(${s}\\right)` : s;
  };
  switch (n.t) {
    case 'num':
      return String(n.v).replace(/e([+-]?\d+)/i, '\\times 10^{$1}');
    case 'sym':
      return n.name === 'pi' || n.name === 'π' ? '\\pi' : latexName(n.name);
    case 'neg':
      return `-${wrap(n.a, PREC.neg)}`;
    case 'op':
      switch (n.op) {
        case '/':
          return `\\frac{${toLatex(n.a)}}{${toLatex(n.b)}}`;
        case '^':
          return `${wrap(n.a, 5)}^{${toLatex(n.b)}}`;
        case '*':
          return `${wrap(n.a, 2)}\\,${wrap(n.b, 2)}`;
        default:
          return `${wrap(n.a, 1)} ${n.op} ${wrap(n.b, 1, n.op === '-')}`;
      }
    case 'call': {
      const f = n.fn === 'sqrt' ? null : ['sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'sinh', 'cosh', 'tanh', 'coth', 'exp', 'log'].includes(n.fn) ? `\\${n.fn}` : `\\operatorname{${n.fn}}`;
      if (!f) return `\\sqrt{${toLatex(n.args[0])}}`;
      return `${f}\\left(${toLatex(n.args[0])}\\right)`;
    }
  }
}
