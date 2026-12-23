// The Play view's tracer for a typed static, spherically symmetric metric ("Add a metric"):
//
//   ds² = −A(r) dt² + B(r) dr² + C(r) dΩ²
//
// fA, fB, fC come from sph-metric.js (the typed expressions compiled to GLSL dual numbers, so
// the r-derivatives are exact). A ray stays in one plane through the centre, so it is traced in
// that plane: H = ½(−E²/A + p_r²/B + L²/C) = 0 with E = 1, RK4 with an adaptive affine step.
// The camera is a static observer. A ray that ends where A ≤ 0 inside the camera (a horizon) or
// where C → 0 (a singularity) is black; one that runs out past the escape radius reads the sky.
// When the metric has two sides (a wormhole, r < 0), the far side gets its own, warmer sky.
import { SKY_GLSL } from './play-shader.js?v=202612231230';
import { DUAL_GLSL } from './sph-metric.js?v=202612231230';

export const SPH_UNIFORMS = ['uRes', 'uTanFov', 'uPix', 'uSky', 'uCam', 'uP', 'uHor', 'uEta', 'uMaxSteps', 'uLook', 'uDebug', 'uShift', 'uStars', 'uDisk', 'uDiskR', 'uTime', 'uVel'];

/** The fragment shader for one metric (funcs: GLSL fA, fB, fC from sphGlsl()). */
export function sphFrag(funcs) {
  return `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTanFov;
uniform float uPix;
uniform int uSky;          // 0 stars, 1 grid
uniform vec3 uCam;         // r, theta, phi
uniform vec4 uP;           // M, Q, Lambda, k (M = 1)
uniform vec4 uHor;         // outer horizon (0: none), cosmological horizon (0: none), escape radius, capture radius
uniform float uEta;
uniform int uMaxSteps;
uniform vec2 uLook;
uniform int uDebug;
uniform vec3 uShift;       // starlight shift seen by the camera: this side, the far side; z: 1 on
uniform vec3 uStars;
uniform int uDisk;
uniform vec2 uDiskR;
uniform float uTime;
uniform vec4 uVel;         // an orbiting camera: β (outward, south, east) relative to the static observer, γ (1: none)
out vec4 outColor;

${SKY_GLSL}
${DUAL_GLSL}
${funcs}

// (r, φ, p_r, t) along the ray; L conserved, E = 1
vec4 derivs(vec4 y, float L, out bool bad) {
  vec2 A = fA(y.x), B = fB(y.x), C = fC(y.x);
  bad = !(A.x > 0.0) || !(B.x > 0.0) || !(C.x > 1e-7);
  float pr = y.z;
  float dr = pr / B.x;
  float dph = L / C.x;
  float dpr = -0.5 * (A.y / (A.x*A.x) - pr*pr*B.y / (B.x*B.x) - L*L*C.y / (C.x*C.x));
  return vec4(dr, dph, dpr, 1.0 / A.x);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / (0.5 * min(uRes.x, uRes.y)) * uTanFov;
  vec3 f = normalize(vec3(-1.0, -uv.y, uv.x));
  float cy = cos(uLook.x), sy = sin(uLook.x), cp = cos(uLook.y), sp = sin(uLook.y);
  f = vec3(f.x*cy - f.z*sy, f.y, f.x*sy + f.z*cy);
  f = vec3(f.x*cp + f.y*sp, -f.x*sp + f.y*cp, f.z);
  vec3 n = normalize(f); // outward, south, east in the camera's frame
  // a moving camera: the direction the static observer sees the same light from; E = γ(1 − β·n)
  float E = 1.0;
  if (uVel.w > 1.0) {
    vec3 b = uVel.xyz;
    float gam = uVel.w, bl = length(b);
    vec3 bh = b / bl;
    float nb = dot(n, bh);
    E = gam * (1.0 - bl * nb);
    n = normalize((n + (gam - 1.0) * nb * bh - gam * b) / E);
  }

  // the plane of the ray: e1 out from the centre through the camera, e2 the sideways part of n
  float s = sin(uCam.y), c = cos(uCam.y), sph = sin(uCam.z), cph = cos(uCam.z);
  vec3 er = vec3(s*cph, s*sph, c), eth = vec3(c*cph, c*sph, -s), eph = vec3(-sph, cph, 0.0);
  vec3 side = n.y * eth + n.z * eph;
  float nt = length(side);
  vec3 e1 = er;
  vec3 e2 = nt > 1e-9 ? side / nt : eth;
  float Lz = cross(e1, e2).z; // the plane's tilt: ẑ·(e1 × e2)

  float rc = uCam.x;
  vec2 A0 = fA(rc), B0 = fB(rc), C0 = fC(rc);
  float sA = sqrt(A0.x);
  float L = sqrt(C0.x) * nt / sA;
  // on the far side of a throat (r < 0) "outward" points away from the throat, toward more negative r
  float sgc = rc < 0.0 ? -1.0 : 1.0;
  vec4 y = vec4(rc, 0.0, sgc * sqrt(B0.x) * n.x / sA, 0.0);

  vec3 col = vec3(0.0);
  float trans = 1.0;
  bool escaped = false, other = false, captured = false;
  vec3 dir = vec3(0.0);
  int used = 0;
  bool bad;
  for (int i = 0; i < 1500; i++) {
    if (i >= uMaxSteps) break;
    used = i;
    float r = y.x;
    if (uHor.x > 0.0 && r < uHor.w) { captured = true; break; }
    vec4 k1 = derivs(y, L, bad);
    if (bad) {
      // past the cosmological horizon going out: the light came from the far universe
      if (uHor.y > 0.0 && r > uHor.x) { escaped = true; }
      else captured = true;
      if (escaped) {
        vec3 R = cos(y.y)*e1 + sin(y.y)*e2, Ph = -sin(y.y)*e1 + cos(y.y)*e2;
        dir = normalize(R + 0.0 * Ph);
      }
      break;
    }
    float sg = r < 0.0 ? -1.0 : 1.0;
    if (abs(r) > uHor.z && sg * k1.x > 0.0) {
      vec2 B = fB(r), C = fC(r);
      float vr = sg * y.z / sqrt(B.x), vt = L / sqrt(C.x);
      vec3 R = cos(y.y)*e1 + sin(y.y)*e2, Ph = -sin(y.y)*e1 + cos(y.y)*e2;
      dir = normalize(vr * R + vt * Ph);
      escaped = true;
      other = r < 0.0;
      break;
    }
    float scale = sqrt(fC(r).x);
    if (uHor.x > 0.0) scale = min(scale, r - uHor.x);
    if (uHor.y > 0.0) scale = min(scale, uHor.y - r);
    scale = max(scale, 1e-3);
    float h = uEta / (abs(k1.x) / scale + abs(k1.y) + 1e-12);
    vec4 k2 = derivs(y + 0.5*h*k1, L, bad);
    vec4 k3 = derivs(y + 0.5*h*k2, L, bad);
    vec4 k4 = derivs(y + h*k3, L, bad);
    vec4 yn = y + (h/6.0)*(k1 + 2.0*k2 + 2.0*k3 + k4);
    // a thin disk in the equatorial plane: where the ray's height above it changes sign
    if (uDisk == 1) {
      float z0 = cos(y.y)*e1.z + sin(y.y)*e2.z, z1 = cos(yn.y)*e1.z + sin(yn.y)*e2.z;
      if (z0 * z1 < 0.0) {
        float fr = z0 / (z0 - z1);
        vec4 yc = mix(y, yn, fr);
        float rr = yc.x;
        if (rr > uDiskR.x && rr < uDiskR.y) {
          vec2 A = fA(rr), C = fC(rr);
          float W2 = A.y / C.y, nrm = A.x - W2 * C.x;
          if (W2 >= 0.0 && nrm > 0.0) {
            float W = sqrt(W2), ut = 1.0 / sqrt(nrm);
            // the ray's angular momentum about the disk's axis, and the gas's sense (+φ)
            vec3 P = cos(yc.y)*e1 + sin(yc.y)*e2;
            float lz = L * Lz;
            float g = 1.0 / (sA * ut * (1.0 + W * lz) * E);
            if (g > 0.0) {
              float rin = uDiskR.x;
              float T = pow(rin / rr, 0.75) * pow(max(1.0 - sqrt(rin / rr), 0.0), 0.25) * 2.05;
              float ang = atan(P.y, P.x) - W * (uTime + yc.w);
              vec3 cs = vec3(cos(ang) * rr, sin(ang) * rr, rr * 3.0);
              float tex = 0.55 + 0.3 * vnoise3(vec3(rr * 4.0 / rin * 3.0, 0.0, 0.0)) + 0.25 * vnoise3(cs * vec3(0.6, 0.6, 1.4) * 3.0 / rin);
              float I = pow(g, 4.0) * pow(T, 4.0) * tex;
              vec3 e = heatColor(T * g * 0.95) * (1.0 - exp(-I * 4.0)) * 1.35;
              float edge = smoothstep(rin, rin * 1.04, rr) * (1.0 - smoothstep(uDiskR.y * 0.7, uDiskR.y, rr));
              col += trans * e * 0.92 * edge;
              trans *= 1.0 - 0.92 * edge;
              if (trans < 0.02) break;
            }
          }
        }
      }
    }
    y = yn;
  }
  vec3 sd = escaped ? vec3(dir.x, dir.z, dir.y) : vec3(0.0);
  if (other) sd = vec3(-sd.z, sd.x, -sd.y); // another universe: another sky
  vec3 ddx = dFdx(sd), ddy = dFdy(sd);
  bool smoothHere = fwidth(escaped ? 1.0 : 0.0) == 0.0 && dot(ddx, ddx) < 0.04 && dot(ddy, ddy) < 0.04;
  float pixSA = uPix * uPix / pow(1.0 + dot(uv, uv), 1.5);
  float gStar = uShift.z > 0.5 ? (other ? uShift.y : uShift.x) / E : 1.0;
  if (uDebug == 1) { outColor = vec4(float(used) / float(uMaxSteps), escaped ? 1.0 : 0.0, captured ? 1.0 : 0.0, 1.0); return; }
  if (escaped) {
    vec3 skyCol = uSky == 1 ? gridSky(sd) : lensedSky(sd, smoothHere, ddx, ddy, pixSA, gStar, uStars);
    // the far universe: warmer, with a faint glow of its own so it reads as another place
    if (other) skyCol = skyCol * vec3(1.3, 0.85, 0.55) + vec3(0.07, 0.035, 0.012) * (0.6 + 0.4 * sd.y);
    col += trans * skyCol;
  }
  col = col / (1.0 + col * 0.25);
  col = pow(col, vec3(1.0 / 1.1));
  outColor = vec4(col, 1.0);
}
`;
}
