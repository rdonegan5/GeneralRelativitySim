"""Exact (symbolic) curvature of a metric with SymPy.

Shared by the offline generator (tools/gen_sympy.py, desktop Python) and the in-browser
worker (src/sympy-worker.js, Pyodide). Input expressions are SymPy source printed by the
workbench from an already-validated AST (core/expr.ts toSympy): only ASCII names, numbers,
operators and whitelisted functions reach this file, never raw user text.

This is an independent implementation of the same formulas as core/tensors.ts (written
against the textbook definitions, not translated from the TypeScript), so the two can
check each other:
    Gamma^a_bc = 1/2 g^ad (d_b g_dc + d_c g_db - d_d g_bc)
    R^a_bcd    = d_c Gamma^a_db - d_d Gamma^a_cb + Gamma^a_ce Gamma^e_db - Gamma^a_de Gamma^e_cb
    R_bd = R^a_bad,  R = g^bd R_bd,  G_ab = R_ab - R g_ab / 2,  K = R_abcd R^abcd
"""

import time
import sympy as sp

FUNCS = {
    name: getattr(sp, name)
    for name in ['sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'sinh', 'cosh', 'tanh', 'coth', 'sech', 'csch',
                 'exp', 'log', 'sqrt', 'Abs', 'asin', 'acos', 'atan', 'pi', 'Rational', 'Float']
}
FUNCS['abs'] = sp.Abs


def build(coords, params, defs, g, sign=1):
    """coords, params: ASCII names. defs: [[name, src]]. g: {"i,j": src} upper triangle, or a ds2 string."""
    X, G, ns = _build(coords, params, defs, g)
    return X, G * sign, ns


def _build(coords, params, defs, g):
    ns = dict(FUNCS)
    X = [sp.Symbol(c, real=True) for c in coords]
    for c, s in zip(coords, X):
        ns[c] = s
    for p in params:
        ns[p] = sp.Symbol(p, real=True)
    for name, src in defs:
        ns[name] = sp.sympify(src, locals=ns)
    n = len(coords)
    G = sp.zeros(n, n)
    if isinstance(g, str):  # a line element in the differentials d_<coord>
        dX = [sp.Symbol('d_' + c) for c in coords]
        for c, s in zip(coords, dX):
            ns['d_' + c] = s
        ds2 = sp.expand(sp.sympify(g, locals=ns))
        for i in range(n):
            for j in range(n):
                G[i, j] = sp.diff(ds2, dX[i], dX[j]) / 2
        return X, G, ns
    for key, src in g.items():
        i, j = (int(v) for v in key.split(','))
        e = sp.sympify(src, locals=ns)
        G[i, j] = e
        G[j, i] = e
    return X, G, ns


def _simp(e, how):
    if how == 'none':
        return e
    if how == 'cancel':
        return sp.cancel(sp.together(e))
    return sp.simplify(e)


def curvature(X, g, how='simplify', deadline=None, log=None, want_k=True):
    """Returns dict with Gamma (n,n,n), Riemann R^a_bcd (as dict of nonzero), Ricci, R, Einstein, K.
    how: 'simplify' (full), 'cancel' (rational only), 'none' (raw, for numeric checks)."""
    n = len(X)
    t0 = time.time()

    def check():
        if deadline is not None and time.time() > deadline:
            raise TimeoutError('too complex for exact formulas in the time allowed')

    ginv = g.inv() if how == 'none' else _simp(g.inv(), how if how != 'simplify' else 'cancel')
    if how == 'simplify':
        ginv = ginv.applyfunc(sp.simplify)
    check()
    dg = [[[sp.diff(g[a, b], X[c]) for b in range(n)] for a in range(n)] for c in range(n)]
    Gam = [[[0] * n for _ in range(n)] for _ in range(n)]
    for a in range(n):
        for b in range(n):
            for c in range(b, n):
                s = sum(ginv[a, d] * (dg[b][d][c] + dg[c][d][b] - dg[d][b][c]) for d in range(n)) / 2
                s = _simp(s, how)
                Gam[a][b][c] = s
                Gam[a][c][b] = s
            check()
    if log:
        log('christoffel', time.time() - t0)
    Riem = {}
    for a in range(n):
        for b in range(n):
            for c in range(n):
                for d in range(c + 1, n):
                    e = sp.diff(Gam[a][d][b], X[c]) - sp.diff(Gam[a][c][b], X[d])
                    e += sum(Gam[a][c][k] * Gam[k][d][b] - Gam[a][d][k] * Gam[k][c][b] for k in range(n))
                    e = _simp(e, how)
                    if e != 0:
                        Riem[(a, b, c, d)] = e
                        Riem[(a, b, d, c)] = -e
            check()
    if log:
        log('riemann', time.time() - t0)
    Ric = sp.zeros(n, n)
    for b in range(n):
        for d in range(b, n):
            e = sum(Riem.get((a, b, a, d), 0) for a in range(n))
            e = _simp(e, how)
            Ric[b, d] = e
            Ric[d, b] = e
    check()
    R = _simp(sum(ginv[b, d] * Ric[b, d] for b in range(n) for d in range(n)), how)
    Ein = (Ric - R * g / 2).applyfunc(lambda e: _simp(e, how))
    check()
    if log:
        log('ricci-einstein', time.time() - t0)
    # Kretschmann: lower first index, raise the rest
    down = {}
    for (a, b, c, d), e in Riem.items():
        if c < d:
            for m in range(n):
                if g[m, a] != 0:
                    down[(m, b, c, d)] = down.get((m, b, c, d), 0) + g[m, a] * e
    if not want_k:
        return {'Gamma': Gam, 'Riemann': Riem, 'Ricci': Ric, 'R': R, 'Einstein': Ein, 'K': None}
    # K = R_abcd R^abcd = 2 sum_{c<d} R_abcd R^abcd, R^abcd = g^ai g^bj (g^ck g^dl - g^cl g^dk) R_ijkl (k<l)
    K = 0
    keys = list(down.keys())
    for (a, b, c, d) in keys:
        up = 0
        for (i, j, k, l) in keys:
            f = ginv[a, i] * ginv[b, j] * (ginv[c, k] * ginv[d, l] - ginv[c, l] * ginv[d, k])
            if f != 0:
                up += f * down[(i, j, k, l)]
        K += 2 * down[(a, b, c, d)] * up
        check()
    K = _simp(K, how)
    if log:
        log('kretschmann', time.time() - t0)
    return {'Gamma': Gam, 'Riemann': Riem, 'Ricci': Ric, 'R': R, 'Einstein': Ein, 'K': K}


def latex_all(coords, res):
    """LaTeX strings for the nonzero components."""
    n = len(coords)
    L = sp.latex
    sym = [sp.latex(sp.Symbol(c)) for c in coords]
    out = {'R': L(res['R']), 'K': L(res['K']) if res['K'] is not None else None, 'Gamma': [], 'Ricci': [], 'Einstein': []}
    for a in range(n):
        for b in range(n):
            for c in range(b, n):
                if res['Gamma'][a][b][c] != 0:
                    out['Gamma'].append([f'\\Gamma^{{{sym[a]}}}_{{{sym[b]}{sym[c]}}}', L(res['Gamma'][a][b][c])])
    for name, M in (('Ricci', res['Ricci']), ('Einstein', res['Einstein'])):
        letter = 'R' if name == 'Ricci' else 'G'
        for a in range(n):
            for b in range(a, n):
                if M[a, b] != 0:
                    out[name].append([f'{letter}_{{{sym[a]}{sym[b]}}}', L(M[a, b])])
    return out


def run(spec, how='simplify', timeout=None, want_k=True):
    """spec: {coords, params, defs, g}. Returns {latex, timings, ok} or raises TimeoutError."""
    timings = []
    deadline = time.time() + timeout if timeout else None
    X, g, _ = build(spec['coords'], spec['params'], spec.get('defs', []), spec.get('ds2') or spec['g'], spec.get('sign', 1))
    res = curvature(X, g, how=how, deadline=deadline, log=lambda s, t: timings.append([s, t]), want_k=want_k)
    return {'latex': latex_all(spec['coords'], res), 'timings': timings}


def numeric_at(spec, values, point, dps=30):
    """Curvature at one point to `dps` digits: symbolic derivatives of g (SymPy), then the
    tensor algebra in mpmath. Used to check the workbench's automatic differentiation."""
    import mpmath as mp
    mp.mp.dps = dps
    X, g, ns = build(spec['coords'], spec['params'], spec.get('defs', []), spec.get('ds2') or spec['g'], spec.get('sign', 1))
    n = len(X)
    subs = {X[i]: sp.Float(repr(point[i]), dps) for i in range(n)}
    for p in spec['params']:
        subs[ns[p]] = sp.Float(repr(values[p]), dps)
    ev = lambda e: mp.mpf(str(sp.N(sp.sympify(e).subs(subs), dps))) if e != 0 else mp.mpf(0)
    G0 = mp.matrix(n, n)
    d1 = [[[mp.mpf(0)] * n for _ in range(n)] for _ in range(n)]          # d1[c][a][b] = d_c g_ab
    d2 = [[[[mp.mpf(0)] * n for _ in range(n)] for _ in range(n)] for _ in range(n)]  # d2[c][e][a][b]
    for a in range(n):
        for b in range(a, n):
            e = g[a, b]
            if e == 0:
                continue
            G0[a, b] = G0[b, a] = ev(e)
            for c in range(n):
                dc = sp.diff(e, X[c])
                d1[c][a][b] = d1[c][b][a] = ev(dc)
                for f in range(c, n):
                    v = ev(sp.diff(dc, X[f]))
                    d2[c][f][a][b] = d2[c][f][b][a] = d2[f][c][a][b] = d2[f][c][b][a] = v
    # Gauss-Jordan (mpmath's LU uses an absolute singularity test, which fails for r^2 ~ 1e51)
    A = [[G0[i, j] for j in range(n)] + [mp.mpf(1 if i == j else 0) for j in range(n)] for i in range(n)]
    for c in range(n):
        piv = max(range(c, n), key=lambda r: abs(A[r][c]))
        A[c], A[piv] = A[piv], A[c]
        pv = A[c][c]
        A[c] = [v / pv for v in A[c]]
        for r in range(n):
            if r != c and A[r][c] != 0:
                fct = A[r][c]
                A[r] = [v - fct * w for v, w in zip(A[r], A[c])]
    Gi = mp.matrix([row[n:] for row in A])
    rng = range(n)
    # d_e g^ad = -g^ai d_e g_ij g^jd
    dGi = [[[-sum(Gi[a, i] * d1[e][i][j] * Gi[j, d] for i in rng for j in rng) for d in rng] for a in rng] for e in rng]
    low = lambda d, b, c: (d1[b][d][c] + d1[c][d][b] - d1[d][b][c]) / 2
    dlow = lambda e, d, b, c: (d2[e][b][d][c] + d2[e][c][d][b] - d2[e][d][b][c]) / 2
    Gam = [[[sum(Gi[a, d] * low(d, b, c) for d in rng) for c in rng] for b in rng] for a in rng]
    dGam = [[[[sum(dGi[e][a][d] * low(d, b, c) + Gi[a, d] * dlow(e, d, b, c) for d in rng) for c in rng] for b in rng] for a in rng] for e in rng]
    Riem = [[[[dGam[c][a][d][b] - dGam[d][a][c][b] + sum(Gam[a][c][k] * Gam[k][d][b] - Gam[a][d][k] * Gam[k][c][b] for k in rng)
               for d in rng] for c in rng] for b in rng] for a in rng]
    Ric = [[sum(Riem[a][b][a][d] for a in rng) for d in rng] for b in rng]
    R = sum(Gi[b, d] * Ric[b][d] for b in rng for d in rng)
    Ein = [[Ric[a][b] - R * G0[a, b] / 2 for b in rng] for a in rng]
    down = [[[[sum(G0[a, m] * Riem[m][b][c][d] for m in rng) for d in rng] for c in rng] for b in rng] for a in rng]
    up = down
    for slot in range(4):
        def raised(a, b, c, d, src=up, slot=slot):
            idx = [a, b, c, d]
            tot = mp.mpf(0)
            for m in rng:
                j = list(idx)
                j[slot] = m
                tot += Gi[idx[slot], m] * src[j[0]][j[1]][j[2]][j[3]]
            return tot
        up = [[[[raised(a, b, c, d) for d in rng] for c in rng] for b in rng] for a in rng]
    K = sum(down[a][b][c][d] * up[a][b][c][d] for a in rng for b in rng for c in rng for d in rng)
    f = lambda v: float(v)
    return {
        'Gamma': [[[f(Gam[a][b][c]) for c in rng] for b in rng] for a in rng],
        'Ricci': [[f(v) for v in row] for row in Ric],
        'Einstein': [[f(v) for v in row] for row in Ein],
        'R': f(R),
        'K': f(K),
    }
