// The ray-traced black hole view (WebGL2). Draws only when something changed.
import { VERT, FRAG } from './shader.js?v=202612232349';

export const QUALITY = {
  low: { eta: 0.09, maxSteps: 160, scale: 0.5 },
  med: { eta: 0.05, maxSteps: 320, scale: 0.75 },
  high: { eta: 0.03, maxSteps: 600, scale: 1 },
};
export const BOUND = 60;

function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  return s;
}

export function createLens(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  if (!gl) return null;
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FRAG));
  gl.bindAttribLocation(prog, 0, 'aPos');
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const U = {};
  for (const n of ['uRes', 'uCam', 'uView', 'uTanFov', 'uPix', 'uBound', 'uEta', 'uMaxSteps', 'uDisk', 'uDiskIn', 'uDiskOut', 'uSky', 'uShift']) {
    U[n] = gl.getUniformLocation(prog, n);
  }

  // view: { rCam (rs), yaw, pitch (rad), fovDeg, quality, disk, grid, shift }
  function draw(view) {
    const q = QUALITY[view.quality] || QUALITY.med;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr * q.scale));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr * q.scale));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);
    const { rCam, yaw, pitch } = view;
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const cam = [rCam * cp * Math.sin(yaw), rCam * sp, rCam * cp * Math.cos(yaw)];
    // look at the hole: back = from hole to camera
    const back = cam.map((x) => x / rCam);
    let right = [back[2], 0, -back[0]];
    const rl = Math.hypot(right[0], right[2]) || 1;
    right = right.map((x) => x / rl);
    const up = [
      back[1] * right[2] - back[2] * right[1],
      back[2] * right[0] - back[0] * right[2],
      back[0] * right[1] - back[1] * right[0],
    ];
    const tanFov = Math.tan(((view.fovDeg || 60) * Math.PI) / 360);
    gl.uniform2f(U.uRes, w, h);
    gl.uniform3fv(U.uCam, cam);
    gl.uniformMatrix3fv(U.uView, false, [...right, ...up, ...back]);
    gl.uniform1f(U.uTanFov, tanFov);
    gl.uniform1f(U.uPix, (2 * tanFov) / h);
    gl.uniform1f(U.uBound, BOUND);
    gl.uniform1f(U.uEta, q.eta);
    gl.uniform1i(U.uMaxSteps, q.maxSteps);
    gl.uniform1i(U.uDisk, view.disk ? 1 : 0);
    gl.uniform1f(U.uDiskIn, 3);
    gl.uniform1f(U.uDiskOut, 10);
    gl.uniform1i(U.uSky, view.grid ? 1 : 0);
    gl.uniform1f(U.uShift, view.shift === false ? 0 : 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  return { draw, gl };
}
