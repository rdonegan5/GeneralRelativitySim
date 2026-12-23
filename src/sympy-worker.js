// Exact formulas in the browser: SymPy running in Pyodide (CPython compiled to WebAssembly),
// in a worker so the page stays responsive and can be stopped (the page terminates this worker
// after a time limit). Loaded only when asked: the first load downloads ~20 MB.
// Input is SymPy source printed by the core from a validated AST (never raw user text).
/* global importScripts, loadPyodide */
const PYODIDE = 'https://cdn.jsdelivr.net/pyodide/v0.27.8/full/';
let ready = null;

async function boot(pyUrl, id) {
  postMessage({ id, status: 'loading' });
  const t0 = performance.now();
  importScripts(PYODIDE + 'pyodide.js');
  const py = await loadPyodide({ indexURL: PYODIDE });
  await py.loadPackage(['sympy']);
  const src = await (await fetch(pyUrl)).text();
  py.FS.writeFile('/home/pyodide/gr_tensors.py', src);
  py.runPython('import sys; sys.path.insert(0, "/home/pyodide"); import gr_tensors, json');
  return { py, loadSeconds: (performance.now() - t0) / 1000 };
}

self.onmessage = async (e) => {
  const { id, spec, how = 'simplify', pyUrl } = e.data;
  try {
    if (!ready) ready = boot(pyUrl, id);
    const { py, loadSeconds } = await ready;
    postMessage({ id, status: 'computing', loadSeconds });
    py.globals.set('spec_json', JSON.stringify(spec));
    py.globals.set('how', how);
    const t0 = performance.now();
    const out = py.runPython('json.dumps(gr_tensors.run(json.loads(spec_json), how=how))');
    postMessage({ id, ok: true, result: JSON.parse(out), seconds: (performance.now() - t0) / 1000, loadSeconds });
  } catch (err) {
    postMessage({ id, error: String(err && err.message ? err.message : err).split('\n').slice(-3).join(' ') });
  }
};
