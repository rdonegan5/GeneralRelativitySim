"""Exact formulas for the spinning presets (Kerr, Kerr–Newman–de Sitter), which full simplify()
can't finish (> 15 min, see data/formulas.json history). The trick: write u = cos θ and
s = sin θ and use s² = 1 − u². Every expression is then A + s·B with A, B rational functions of
(r, u) and the parameters, which cancel() handles in seconds; ∂θ becomes −s ∂u + u ∂s.

Same definitions as src/py/gr_tensors.py (Γ, Riemann, Ricci, R, Einstein, Kretschmann), written
for this representation; the result is checked numerically against gr_tensors.numeric_at (the
30-digit SymPy fixture values) before it is written to data/formulas.json.

Usage: python tools/gen_kerr_u.py [--only kerr,kerr-newman-de-sitter] [--no-k] [--fresh]
(results are cached in tools/.cache-<id>.pickle; --fresh recomputes)
Needs SymPy. Input: tools/presets.json (node tools/export-presets.mjs).
"""
import json, os, sys, time
import sympy as sp

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'src', 'py'))
import gr_tensors as grt  # noqa: E402

u, s = sp.symbols('u s', real=True)
REL = s**2 - (1 - u**2)


def red(e):
    """e as A + s·B (A, B cancelled rational functions without s)."""
    e = sp.together(sp.sympify(e))
    n, d = sp.fraction(e)
    n, d = sp.expand(n), sp.expand(d)
    d = sp.rem(d, REL, s) if d.has(s) else d
    if d.has(s):  # d0 + d1 s: multiply through by d0 − d1 s
        d0, d1 = d.coeff(s, 0), d.coeff(s, 1)
        n = sp.expand(n * (d0 - d1 * s))
        d = sp.expand(d0**2 - d1**2 * (1 - u**2))
    n = sp.rem(n, REL, s) if n.has(s) else n
    n0, n1 = sp.expand(n).coeff(s, 0), sp.expand(n).coeff(s, 1)
    A = sp.cancel(n0 / d)
    B = sp.cancel(n1 / d)
    return A + s * B if B != 0 else A


def deriv(e, X, i, th_index):
    if i == th_index:
        return red(-s * sp.diff(e, u) + u * sp.diff(e, s))
    return red(sp.diff(e, X[i]))


def curvature_u(X, g, th_index, want_k=True, log=print):
    n = len(X)
    t0 = time.time()
    ginv = g.inv(method='LU').applyfunc(red)
    dg = [[[deriv(g[a, b], X, c, th_index) for b in range(n)] for a in range(n)] for c in range(n)]
    Gam = [[[0] * n for _ in range(n)] for _ in range(n)]
    for a in range(n):
        for b in range(n):
            for c in range(b, n):
                e = red(sum(ginv[a, d] * (dg[b][d][c] + dg[c][d][b] - dg[d][b][c]) for d in range(n)) / 2)
                Gam[a][b][c] = Gam[a][c][b] = e
    log(f'  christoffel {time.time() - t0:.1f}s')
    dGam = {}
    def dG(a, b, c, k):
        key = (a, min(b, c), max(b, c), k)
        if key not in dGam:
            dGam[key] = deriv(Gam[a][b][c], X, k, th_index) if Gam[a][b][c] != 0 else 0
        return dGam[key]
    Riem = {}
    for a in range(n):
        for b in range(n):
            for c in range(n):
                for d in range(c + 1, n):
                    e = dG(a, d, b, c) - dG(a, c, b, d)
                    e += sum(Gam[a][c][k] * Gam[k][d][b] - Gam[a][d][k] * Gam[k][c][b] for k in range(n))
                    e = red(e)
                    if e != 0:
                        Riem[(a, b, c, d)] = e
                        Riem[(a, b, d, c)] = -e
    log(f'  riemann {time.time() - t0:.1f}s')
    Ric = sp.zeros(n, n)
    for b in range(n):
        for d in range(b, n):
            Ric[b, d] = Ric[d, b] = red(sum(Riem.get((a, b, a, d), 0) for a in range(n)))
    R = red(sum(ginv[b, d] * Ric[b, d] for b in range(n) for d in range(n)))
    Ein = sp.zeros(n, n)
    for b in range(n):
        for d in range(b, n):
            Ein[b, d] = Ein[d, b] = red(Ric[b, d] - R * g[b, d] / 2)
    log(f'  ricci-einstein {time.time() - t0:.1f}s')
    K = None
    if want_k:
        down = {}
        for (a, b, c, d), e in Riem.items():
            if c < d:
                for m in range(n):
                    if g[m, a] != 0:
                        down[(m, b, c, d)] = down.get((m, b, c, d), 0) + g[m, a] * e
        down = {k: red(v) for k, v in down.items()}
        down = {k: v for k, v in down.items() if v != 0}
        keys = list(down.keys())
        K = 0
        for (a, b, c, d) in keys:
            up = 0
            for (i, j, k, l) in keys:
                f = ginv[a, i] * ginv[b, j] * (ginv[c, k] * ginv[d, l] - ginv[c, l] * ginv[d, k])
                if f != 0:
                    up += f * down[(i, j, k, l)]
            K += 2 * down[(a, b, c, d)] * red(up)
        K = red(K)
        log(f'  kretschmann {time.time() - t0:.1f}s')
    return {'Gamma': Gam, 'Ricci': Ric, 'R': R, 'Einstein': Ein, 'K': K}


def sin_pairs(x):
    """(u − 1)(u + 1) = −sin²θ: put the sines back where factor() split them."""
    if not isinstance(x, sp.Mul):
        return x
    pw, rest = {}, []
    for f in x.args:
        b, e = f.as_base_exp()
        if b in (u - 1, 1 - u, u + 1) and e.is_Integer and e > 0:
            pw[b] = pw.get(b, 0) + int(e)
        else:
            rest.append(f)
    m, p, q = pw.get(u - 1, 0), pw.get(1 - u, 0), pw.get(u + 1, 0)
    k1 = min(m, q); q -= k1
    k2 = min(p, q); q -= k2
    return sp.Mul(*rest) * (-s**2)**k1 * (s**2)**k2 * (u - 1)**(m - k1) * (1 - u)**(p - k2) * (u + 1)**q


def pretty(e, names):
    """Back to θ: factor, then name the recurring polynomials (Σ, Δ…) and put sin, cos back."""
    th = sp.Symbol('theta', real=True)
    def one(x):
        if x == 0:
            return x
        x = sin_pairs(sp.factor(x))
        for poly, sym in names:
            x = x.subs(poly, sym)
        return x
    A, B = (sp.expand(e).coeff(s, 0), sp.expand(e).coeff(s, 1)) if e.has(s) else (e, 0)
    out = one(sp.together(A)) + (sp.sin(th) * one(sp.together(B)) if B != 0 else 0)
    return out.subs({u: sp.cos(th), s: sp.sin(th)})


def run(p, want_k=True):
    spec = p['spec']
    X, g, ns = grt.build(spec['coords'], spec['params'], spec.get('defs', []), spec.get('ds2') or spec['g'], spec.get('sign', 1))
    th = X[2]
    # the preset's own parameter names, with a = χM etc. kept as single symbols for readability
    M, chi = ns['M'], ns['chi']
    a = sp.Symbol('a', positive=True)
    subs = {chi: a / M}
    named = []
    if 'q' in ns:
        Qs = sp.Symbol('Q', real=True)
        subs[ns['q']] = Qs / M
    G = g.subs(subs).applyfunc(lambda e: red(e.subs({sp.sin(th): s, sp.cos(th): u})))
    assert not any(x.has(th) for x in G), 'θ left after the substitution'
    t0 = time.time()
    res = curvature_u(X, G, 2, want_k=want_k)
    secs = time.time() - t0
    # recurring factors, named
    r = X[1]
    Sig = sp.Symbol('Sigma', positive=True)
    named.append((sp.expand(r**2 + a**2 * u**2), Sig))
    if 'Lambda' in ns:
        L = ns['Lambda']
        Dr = sp.Symbol('Delta_r', real=True)
        named.append((sp.expand(((r**2 + a**2) * (1 - L * r**2 / 3) - 2 * M * r + sp.Symbol('Q', real=True)**2) * 3), 3 * Dr))
    else:
        named.append((sp.expand(r**2 - 2 * M * r + a**2 + (sp.Symbol('Q', real=True)**2 if 'q' in ns else 0)), sp.Symbol('Delta', real=True)))
    return res, secs, named, subs


def check(p, res, subs, X):
    """Compare R, K and a few components with gr_tensors.numeric_at (independent, 30 digits)."""
    import mpmath as mp
    spec = p['spec']
    for pt in p['points'][:2]:
        ref = grt.numeric_at(spec, p['values'], pt)
        vals = {sp.Symbol(k, real=True): v for k, v in p['values'].items()}
        M = vals[sp.Symbol('M', real=True)]
        env = {X[0]: pt[0], X[1]: pt[1], u: mp.cos(pt[2]), s: mp.sin(pt[2]), sp.Symbol('a', positive=True): vals[sp.Symbol('chi', real=True)] * M}
        if sp.Symbol('q', real=True) in vals:
            env[sp.Symbol('Q', real=True)] = vals[sp.Symbol('q', real=True)] * M
        env.update(vals)
        def num(e):
            return complex(sp.N(sp.sympify(e).subs(env), 25)).real
        # tolerance: 1e-9 of the size of that kind of quantity here (a vacuum's R is 0 exactly, but
        # the float reference carries rounding noise of the curvature's size times 1e-16)
        curv = abs(ref['K']) ** 0.5
        gsize = max(abs(v) for a in ref['Gamma'] for b in a for v in b)
        def same(got, want, what, scale):
            assert abs(got - want) <= 1e-9 * (abs(want) + scale), f'{p["id"]} {what} at {pt}: {got} vs {want}'
        same(num(res['R']), ref['R'], 'R', curv)
        if res['K'] is not None:
            same(num(res['K']), ref['K'], 'K', 0)
        for i in range(4):
            for j in range(4):
                same(num(res['Ricci'][i, j]), ref['Ricci'][i][j], f'Ricci[{i}{j}]', curv)
                for k in range(4):
                    same(num(res['Gamma'][i][j][k]), ref['Gamma'][i][j][k], f'Gamma[{i}{j}{k}]', gsize)
    return True


def main():
    args = sys.argv[1:]
    only = set(args[args.index('--only') + 1].split(',')) if '--only' in args else {'kerr', 'kerr-newman-de-sitter'}
    presets = json.load(open(os.path.join(ROOT, 'tools', 'presets.json'), encoding='utf8'))
    fpath = os.path.join(ROOT, 'data', 'formulas.json')
    forms = json.load(open(fpath, encoding='utf8'))
    for p in presets:
        if p['id'] not in only:
            continue
        print(p['id'], flush=True)
        import pickle
        cache = os.path.join(ROOT, 'tools', f'.cache-{p["id"]}.pickle')  # ignored by git
        if os.path.exists(cache) and '--fresh' not in args:
            res, secs, named, subs = pickle.load(open(cache, 'rb'))
        else:
            res, secs, named, subs = run(p, want_k='--no-k' not in args)
            pickle.dump((res, secs, named, subs), open(cache, 'wb'))
        X = [sp.Symbol(c, real=True) for c in p['spec']['coords']]
        check(p, res, subs, X)
        print(f'  checked against the 30-digit values', flush=True)
        n = 4
        PR = lambda e: pretty(e, named)
        latex_res = {
            'Gamma': [[[PR(res['Gamma'][a][b][c]) for c in range(n)] for b in range(n)] for a in range(n)],
            'Ricci': res['Ricci'].applyfunc(PR),
            'Einstein': res['Einstein'].applyfunc(PR),
            'R': PR(res['R']),
            'K': PR(res['K']) if res['K'] is not None else None,
        }
        out = {'latex': grt.latex_all(p['spec']['coords'], latex_res), 'how': 'cos-u', 'seconds': secs,
               'symbols': 'a = \\chi M' + (', Q = qM' if 'q' in p['spec']['params'] else '') + ', \\Sigma = r^2 + a^2\\cos^2\\theta'
               + (', \\Delta_r = (r^2 + a^2)(1 - \\Lambda r^2/3) - 2Mr + Q^2' if 'Lambda' in p['spec']['params'] else ', \\Delta = r^2 - 2Mr + a^2' + (' + Q^2' if 'q' in p['spec']['params'] else ''))}
        forms[p['id']] = out
        forms['_meta'] = {**forms.get('_meta', {}), 'sympy': sp.__version__, 'python': sys.version.split()[0], 'generated': time.strftime('%Y-%m-%d')}
        json.dump(forms, open(fpath, 'w', encoding='utf8'), indent=1, ensure_ascii=False)
        print(f'  written ({secs:.1f}s)', flush=True)


if __name__ == '__main__':
    main()
