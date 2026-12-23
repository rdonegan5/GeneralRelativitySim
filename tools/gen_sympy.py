"""Offline SymPy pass over the catalogue (run once after changing a preset):
  1. test/fixtures/sympy-values.json: curvature at the test points to 30 digits, from SymPy's
     symbolic derivatives + mpmath (the independent check of the workbench's AD numbers);
  2. data/formulas.json: simplified LaTeX formulas for every preset (shown in the workbench
     without loading SymPy in the browser), with per-preset timings.
Usage: python tools/gen_sympy.py [--only id,id] [--timeout 600] [--values-only] [--cancel] [--no-k]
(--cancel: rational simplification only, for metrics where full simplify() takes too long)
Needs: SymPy (pip install sympy). Input: tools/presets.json from tools/export-presets.mjs.
"""
import json, sys, os, time, multiprocessing as mpc

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'src', 'py'))
import gr_tensors as grt  # noqa: E402


def formulas_job(spec, q, how='simplify', want_k=True):
    t0 = time.time()
    try:
        out = grt.run(spec, how=how, want_k=want_k)
        out['how'] = how
        out['seconds'] = time.time() - t0
        q.put(out)
    except Exception as e:  # pragma: no cover
        q.put({'error': repr(e), 'seconds': time.time() - t0})


def main():
    args = sys.argv[1:]
    only = None
    timeout = 600
    if '--only' in args:
        only = set(args[args.index('--only') + 1].split(','))
    if '--timeout' in args:
        timeout = float(args[args.index('--timeout') + 1])
    presets = json.load(open(os.path.join(ROOT, 'tools', 'presets.json'), encoding='utf8'))
    vpath = os.path.join(ROOT, 'test', 'fixtures', 'sympy-values.json')
    fpath = os.path.join(ROOT, 'data', 'formulas.json')
    values = json.load(open(vpath, encoding='utf8')) if os.path.exists(vpath) else {}
    forms = json.load(open(fpath, encoding='utf8')) if os.path.exists(fpath) else {}
    for p in presets:
        if only and p['id'] not in only:
            continue
        t0 = time.time()
        values[p['id']] = [{'x': x, **grt.numeric_at(p['spec'], p['values'], x)} for x in p['points']]
        print(f"{p['id']}: values in {time.time() - t0:.1f}s", flush=True)
        json.dump(values, open(vpath, 'w', encoding='utf8'), indent=1)
        if '--values-only' in args:
            continue
        how = 'cancel' if '--cancel' in args else 'simplify'
        q = mpc.Queue()
        proc = mpc.Process(target=formulas_job, args=(p['spec'], q, how, '--no-k' not in args))
        proc.start()
        proc.join(timeout)
        if proc.is_alive():
            proc.terminate()
            prev = forms.get(p['id'], {})
            note = f'{how} did not finish in {timeout:.0f} s'
            forms[p['id']] = {'error': note if not prev.get('error') else prev['error'] + '; ' + note, 'seconds': timeout}
        else:
            prev = forms.get(p['id'], {})
            forms[p['id']] = q.get()
            if prev.get('error'):
                forms[p['id']]['note'] = prev['error']
        print(f"{p['id']}: formulas {forms[p['id']].get('error', 'ok')} in {forms[p['id']]['seconds']:.1f}s", flush=True)
        forms['_meta'] = {'sympy': grt.sp.__version__, 'python': sys.version.split()[0], 'generated': time.strftime('%Y-%m-%d')}
        json.dump(forms, open(fpath, 'w', encoding='utf8'), indent=1, ensure_ascii=False)


if __name__ == '__main__':
    main()
