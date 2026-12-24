// Benchmark page: measures the plan's [est] numbers on this device.
import * as C from './core/index.js?v=202612232349';

const $ = (id) => document.getElementById(id);
const results = { started: new Date().toISOString(), env: {}, sympy: {}, lens: [], nbody: [], ad: [] };
window.__bench = results;
const raw = () => ($('raw').textContent = JSON.stringify(results, null, 1));
const status = (s) => ($('status').textContent = s);
const row = (table, cells) => {
  const tr = document.createElement('tr');
  for (const c of cells) {
    const td = document.createElement('td');
    td.textContent = c;
    if (/^[\d.,\s×⁰¹²³⁴⁵⁶⁷⁸⁹⁻−]+\s?(ms|s|fps|µs)?$/.test(c)) td.className = 'num';
    tr.append(td);
  }
  $(table).append(tr);
  return tr;
};
const ms = (x) => (x >= 1000 ? `${(x / 1000).toPrecision(3)} s` : x >= 1 ? `${x.toPrecision(3)} ms` : `${(x * 1000).toPrecision(3)} µs`);
const sleep = (t) => new Promise((r) => setTimeout(r, t));

function environment() {
  const env = results.env;
  env.userAgent = navigator.userAgent;
  env.cores = navigator.hardwareConcurrency;
  const gl = document.createElement('canvas').getContext('webgl2');
  if (gl) {
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    env.gpu = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  } else env.gpu = 'no WebGL2';
  env.webgpu = 'gpu' in navigator;
  $('env').textContent = `Device: ${env.cores} logical cores · GPU: ${env.gpu} · WebGPU ${env.webgpu ? 'available' : 'not available'} · ${env.userAgent}`;
}

const summary = new Map();
function setSummary(key, what, measured, estimate, reading) {
  let tr = summary.get(key);
  if (!tr) {
    tr = row('summary', [what, measured, estimate, reading]);
    summary.set(key, tr);
  } else [what, measured, estimate, reading].forEach((t, i) => (tr.children[i].textContent = t));
}

// ---------- 1. SymPy in Pyodide ----------

function sympyRun(spec, how, timeoutMs, w) {
  return new Promise((resolve) => {
    const worker = w ?? new Worker('src/sympy-worker.js?v=202612232349');
    const id = Math.random();
    let timer = null;
    let loadSeconds = null;
    worker.onmessage = (e) => {
      const m = e.data;
      if (m.id !== id) return;
      if (m.status === 'computing') {
        loadSeconds = m.loadSeconds;
        timer = setTimeout(() => {
          worker.terminate();
          resolve({ timeout: true, loadSeconds, worker: null });
        }, timeoutMs);
      } else if (m.ok || m.error) {
        clearTimeout(timer);
        resolve({ ...m, loadSeconds, worker });
      }
    };
    worker.postMessage({ id, spec, how, pyUrl: new URL('src/py/gr_tensors.py?v=202612232349', location.href).href });
  });
}

const specOf = (id) => C.sympySpec(C.compileMetric(C.presetById(id).spec(C.defaults(C.presetById(id)))));

async function benchSympy() {
  status('SymPy: loading Pyodide…');
  const t0 = performance.now();
  let w = null;
  const first = await sympyRun(specOf('schwarzschild'), 'simplify', 60000, w);
  const total = (performance.now() - t0) / 1000;
  if (first.error) {
    row('t-sympy', ['Pyodide + SymPy load', `failed: ${first.error}`]);
    results.sympy.error = first.error;
    setSummary('sympy', 'SymPy (Pyodide): first load', 'failed', '10+ MB, multi-second', first.error);
    return;
  }
  w = first.worker;
  results.sympy.loadSeconds = first.loadSeconds;
  results.sympy.schwarzschildSimplify = first.seconds;
  row('t-sympy', ['Download + start Pyodide and SymPy (first time)', `${first.loadSeconds.toFixed(1)} s`]);
  row('t-sympy', ['Schwarzschild, full simplify', `${first.seconds.toFixed(2)} s`]);
  setSummary('sympy-load', 'SymPy in browser: first load', `${first.loadSeconds.toFixed(1)} s`, '10+ MB, multi-second cold start', first.loadSeconds < 15 ? 'acceptable once, lazy-loaded' : 'slow: keep it lazy and optional');
  for (const [id, how, cap] of [
    ['reissner-nordstrom', 'simplify', 60000],
    ['kerr', 'cancel', 120000],
    ['kerr', 'simplify', 60000],
  ]) {
    status(`SymPy: ${id} (${how})…`);
    const r = await sympyRun(specOf(id), how, cap, w);
    w = r.worker;
    const label = `${C.presetById(id).name}, ${how === 'cancel' ? 'rational only' : 'full simplify'}`;
    const key = `${id}-${how}`;
    if (r.timeout) {
      results.sympy[key] = `> ${cap / 1000} s (stopped)`;
      row('t-sympy', [label, `did not finish in ${cap / 1000} s (stopped)`]);
    } else if (r.error) {
      results.sympy[key] = r.error;
      row('t-sympy', [label, `error: ${r.error}`]);
    } else {
      results.sympy[key] = r.seconds;
      row('t-sympy', [label, `${r.seconds.toFixed(2)} s`]);
    }
  }
  if (w) w.terminate();
  const kc = results.sympy['kerr-cancel'];
  const ks = results.sympy['kerr-simplify'];
  setSummary('sympy-kerr', 'SymPy in browser: Kerr curvature', `full simplify: ${typeof ks === 'number' ? ks.toFixed(1) + ' s' : ks}; rational only: ${typeof kc === 'number' ? kc.toFixed(1) + ' s' : kc}`, 'tens of seconds', 'Kerr needs precomputed formulas (done offline); live SymPy is for ordinary typed metrics with a 20 s limit');
  raw();
}

// ---------- 3. generic-metric lensing ----------

const VS = `#version 300 es
in vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }`;
const FS = `#version 300 es
precision highp float;
uniform vec2 res;
uniform int steps;
uniform float M, A;
uniform vec3 cam; // r, theta, phi
out vec4 o;
// The only physics the tracer knows: g(x). Everything else is generic.
mat4 metric(vec4 x) {
  float r = x.y, th = x.z;
  float s = sin(th), c = cos(th);
  float S = r * r + A * A * c * c;
  float D = r * r - 2.0 * M * r + A * A;
  mat4 g = mat4(0.0);
  g[0][0] = -(1.0 - 2.0 * M * r / S);
  g[0][3] = -2.0 * M * A * r * s * s / S;
  g[3][0] = g[0][3];
  g[1][1] = S / D;
  g[2][2] = S;
  g[3][3] = (r * r + A * A + 2.0 * M * A * A * r * s * s / S) * s * s;
  return g;
}
vec4 accel(vec4 x, vec4 p) {
  mat4 dg[4];
  for (int k = 0; k < 4; k++) {
    vec4 e = vec4(0.0);
    float h = 1e-3 * (k == 1 ? max(x.y, 1.0) : 1.0);
    e[k] = h;
    dg[k] = (metric(x + e) - metric(x - e)) / (2.0 * h);
  }
  vec4 w;
  for (int d = 0; d < 4; d++) {
    float s = 0.0;
    for (int b = 0; b < 4; b++) s += p[b] * (dg[b] * p)[d];
    w[d] = s - 0.5 * dot(p, dg[d] * p);
  }
  return -(inverse(metric(x)) * w);
}
void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * res) / res.y;
  vec4 x = vec4(0.0, cam);
  mat4 g = metric(x);
  // static observer's frame (Gram–Schmidt on dt, dr, dtheta, dphi)
  vec4 u = vec4(1.0 / sqrt(-g[0][0]), 0.0, 0.0, 0.0);
  vec4 er = vec4(0.0, 1.0 / sqrt(g[1][1]), 0.0, 0.0);
  vec4 eth = vec4(0.0, 0.0, 1.0 / sqrt(g[2][2]), 0.0);
  vec4 eph = vec4(0.0, 0.0, 0.0, 1.0);
  eph -= dot(eph, g * u) / dot(u, g * u) * u;
  eph /= sqrt(dot(eph, g * eph));
  vec3 dir = normalize(vec3(-1.0, uv.x * 1.2, -uv.y * 1.2));
  vec4 p = -u + dir.x * er + dir.z * eth + dir.y * eph; // traced backwards
  float rh = M + sqrt(max(M * M - A * A, 0.0));
  vec3 col = vec3(0.0);
  bool done = false;
  for (int i = 0; i < 2000; i++) {
    if (i >= steps) break;
    float h = 0.03 * (x.y - rh) + 0.02 * M;
    vec4 k1x = p, k1p = accel(x, p);
    vec4 k2x = p + 0.5 * h * k1p, k2p = accel(x + 0.5 * h * k1x, k2x);
    vec4 k3x = p + 0.5 * h * k2p, k3p = accel(x + 0.5 * h * k2x, k3x);
    vec4 k4x = p + h * k3p, k4p = accel(x + h * k3x, k4x);
    x += h / 6.0 * (k1x + 2.0 * k2x + 2.0 * k3x + k4x);
    p += h / 6.0 * (k1p + 2.0 * k2p + 2.0 * k3p + k4p);
    if (x.y < rh * 1.02) { done = true; break; }
    if (x.y > 40.0 * M) {
      float a = mod(floor(x.w * 6.0 / 3.14159) + floor(x.z * 6.0 / 3.14159), 2.0);
      col = mix(vec3(0.15, 0.2, 0.35), vec3(0.9, 0.75, 0.45), a);
      done = true;
      break;
    }
  }
  if (!done) col = vec3(0.4, 0.0, 0.0);
  o = vec4(col, 1.0);
}`;

function lensSetup(canvas) {
  const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true });
  if (!gl) return null;
  const sh = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = (n) => gl.getUniformLocation(prog, n);
  gl.uniform1f(U('M'), 1);
  gl.uniform1f(U('A'), 0.9);
  gl.uniform3f(U('cam'), 20, 1.4, 0);
  return { gl, U };
}

async function renderTimed(ctx, w, h, steps, frames = 3) {
  const { gl, U } = ctx;
  const fb = gl.createFramebuffer();
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.viewport(0, 0, w, h);
  gl.uniform2f(U('res'), w, h);
  gl.uniform1i(U('steps'), steps);
  gl.enable(gl.SCISSOR_TEST);
  const px = new Uint8Array(4);
  const strips = 8;
  const frame = async () => {
    const t0 = performance.now();
    for (let s = 0; s < strips; s++) {
      gl.scissor(0, Math.floor((s * h) / strips), w, Math.ceil(h / strips));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.readPixels(0, Math.floor((s * h) / strips), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); // waits for the strip
      if (gl.isContextLost()) throw new Error('GPU context lost');
    }
    const t = performance.now() - t0;
    await sleep(0);
    return t;
  };
  const first = await frame();
  let times = [first];
  if (first < 15000) {
    times = [];
    for (let i = 0; i < frames; i++) times.push(await frame());
  }
  times.sort((a, b) => a - b);
  gl.disable(gl.SCISSOR_TEST);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.deleteFramebuffer(fb);
  gl.deleteTexture(tex);
  return times[Math.floor(times.length / 2)];
}

async function benchLens() {
  status('Light tracing…');
  const canvas = $('lens');
  let ctx;
  try {
    ctx = lensSetup(canvas);
  } catch (e) {
    row('t-lens', ['—', '—', `shader error: ${e.message}`, '—']);
    return;
  }
  if (!ctx) {
    row('t-lens', ['—', '—', 'no WebGL2', '—']);
    return;
  }
  for (const [w, h, steps] of [
    [640, 360, 250],
    [960, 540, 250],
    [1920, 1080, 250],
  ]) {
    try {
      const t = await renderTimed(ctx, w, h, steps);
      results.lens.push({ w, h, steps, ms: t, fps: 1000 / t });
      row('t-lens', [`${w}×${h}`, String(steps), ms(t), (1000 / t).toPrecision(3)]);
      if (t > 20000) break;
    } catch (e) {
      row('t-lens', [`${w}×${h}`, String(steps), `failed: ${e.message}`, '—']);
      break;
    }
  }
  // show a picture at canvas size
  const { gl, U } = ctx;
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.uniform2f(U('res'), canvas.width, canvas.height);
  gl.uniform1i(U('steps'), 250);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  const full = results.lens.find((l) => l.w === 1920);
  const half = results.lens.find((l) => l.w === 960);
  setSummary('lens', 'Generic-metric (Kerr) light tracing, WebGL2', full ? `1080p: ${full.fps.toPrecision(2)} fps; 540p: ${half ? half.fps.toPrecision(2) : '—'} fps` : 'see table', 'integrated GPU 1–2 fps, discrete 15–30 fps (1080p)', full && full.fps >= 20 ? 'live at 1080p' : half && half.fps >= 20 ? 'live at half resolution; refine progressively at full' : 'needs progressive rendering (half-res first, refine when still)');
  raw();
}

// ---------- 4. N-body ----------

function benchNbody() {
  status('N-body…');
  for (const N of [100, 300, 1000, 3000]) {
    const b = C.makeBodies(N);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
    for (let i = 0; i < N; i++) {
      b.m[i] = 1e30 * (0.5 + Math.random());
      for (let k = 0; k < 3; k++) {
        b.x[3 * i + k] = 1e12 * rnd();
        b.v[3 * i + k] = 3e4 * rnd();
      }
    }
    const out = new Float64Array(3 * N);
    const scratch = { phi: new Float64Array(N), aN: new Float64Array(3 * N) };
    const time = (newton) => {
      C.eihAccelerations(b, C.CODATA.G, C.CODATA.c, out, newton, scratch); // warm up
      let reps = 0;
      const t0 = performance.now();
      let t = 0;
      while ((t = performance.now() - t0) < 300 || reps < 3) {
        C.eihAccelerations(b, C.CODATA.G, C.CODATA.c, out, newton, scratch);
        reps++;
      }
      return t / reps;
    };
    const tn = time(true);
    const t1 = time(false);
    results.nbody.push({ N, newtonMs: tn, eihMs: t1, rk4StepMs: 4 * t1 });
    row('t-nbody', [String(N), ms(tn), ms(t1), ms(4 * t1)]);
  }
  const k = results.nbody.find((r) => r.N === 1000);
  setSummary('nbody', 'N = 1000 bodies, 1PN accelerations (JS, 1 thread)', `${ms(k.eihMs)} per evaluation; RK4 step ${ms(k.rk4StepMs)}`, '5–15 ms', k.rk4StepMs < 16 ? 'one RK4 step per frame at 60 fps' : k.eihMs < 16 ? 'one evaluation per frame; use a cheaper integrator step or a worker' : 'too slow per frame: worker + WASM, or fewer bodies');
  raw();
}

// ---------- 5. AD ----------

function benchAD() {
  status('Workbench AD…');
  for (const [id, over] of [
    ['schwarzschild', {}],
    ['kerr', {}],
    ['alcubierre', {}],
    ['tangherlini', { D: 7 }],
  ]) {
    const p = C.presetById(id);
    const v = { ...C.defaults(p), ...over };
    const m = C.compileMetric(p.spec(v));
    const x = C.toGeometricPoint(p, v, p.probe(v));
    const L = p.lambdaParam ? v[p.lambdaParam] : 0;
    const t = (bianchi) => {
      C.analyse(m, x, v, L, p.observer, { bianchi });
      let reps = 0;
      const t0 = performance.now();
      let el = 0;
      while ((el = performance.now() - t0) < 250 || reps < 3) {
        C.analyse(m, x, v, L, p.observer, { bianchi });
        reps++;
      }
      return el / reps;
    };
    const a = t(false);
    const b = t(true);
    const name = id === 'tangherlini' ? 'Tangherlini, D = 7 (7×7)' : p.name;
    results.ad.push({ id, over, ms: a, bianchiMs: b });
    row('t-ad', [name, ms(a), ms(b)]);
  }
  const k = results.ad.find((r) => r.id === 'kerr');
  setSummary('ad', 'Workbench numbers (AD), Kerr, one point', ms(k.ms), '"instant"', 'instant: drives sliders and the Real check (~15 points) live');
  raw();
}

async function runAll(withSympy) {
  $('runAll').disabled = $('runFast').disabled = true;
  environment();
  benchAD();
  await sleep(50);
  benchNbody();
  await sleep(50);
  await benchLens();
  if (withSympy) await benchSympy();
  results.finished = new Date().toISOString();
  raw();
  status('Done.');
  results.done = true;
  $('runAll').disabled = $('runFast').disabled = false;
}

$('runAll').addEventListener('click', () => runAll(true));
$('runFast').addEventListener('click', () => runAll(false));
environment();
setSummary('giac', 'Giac (GeoGebra CAS) as WASM', 'not measured', 'unknown', 'no browser build is published; would need our own Emscripten build');
const q = new URLSearchParams(location.search);
if (q.get('auto') === 'all') runAll(true);
else if (q.get('auto') === 'fast') runAll(false);
