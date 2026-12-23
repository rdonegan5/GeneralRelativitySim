// The Play view with a second black hole: APPROXIMATE. The float32 twin of traceTwoHoles() in
// core/binarylens.ts (node tests that one: exact Schwarzschild bending with one hole, the summed
// weak-field bend far from two). Each hole bends light by its own exact law and the pulls are
// added; the holes stand still while a ray crosses (quasi-static). Units: total mass M = 1.
import { SKY_GLSL } from './play-shader.js?v=202612231230';

export const FRAG2 = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTanFov;
uniform float uPix;
uniform int uSky;
uniform vec3 uCam;        // camera position (M), centre of mass at the origin, z = orbit axis
uniform mat3 uBasis;      // columns: r̂ (out), θ̂ (south), φ̂ (east) at the camera
uniform vec4 uH1;         // hole 1: x, y, z, mass
uniform vec4 uH2;         // hole 2
uniform float uEta;
uniform int uMaxSteps;
uniform float uEsc;       // escape radius from the origin
uniform int uDebug;
out vec4 outColor;

${SKY_GLSL}

vec3 sky(vec3 d) { return uSky == 1 ? gridSky(d) : stars(d); }

vec3 pull(vec4 H, vec3 q, vec3 w) {
  if (H.w <= 0.0) return vec3(0.0);
  vec3 d = q - H.xyz;
  float r = max(length(d), 0.25 * H.w);
  vec3 c = cross(d, w);
  return (-3.0 * H.w * dot(c, c) / pow(r, 5.0)) * d;
}

vec3 tail(vec4 H, vec3 p, vec3 u) {
  if (H.w <= 0.0) return u;
  vec3 d = p - H.xyz;
  float s = dot(d, u);
  vec3 perp = d - u * s;
  float b = max(length(perp), 1e-6);
  float t = (H.w / b) * (2.0 - s * (2.0*s*s + 3.0*b*b) / pow(s*s + b*b, 1.5));
  return u - (perp / b) * t;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / (0.5 * min(uRes.x, uRes.y)) * uTanFov;
  vec3 d = normalize(uBasis * vec3(-1.0, -uv.y, uv.x));
  // static camera in the summed potential: radial part (along the pull) scaled by sqrt(f)
  vec3 p = uCam;
  vec3 d1 = p - uH1.xyz, d2 = p - uH2.xyz;
  float r1 = length(d1), r2 = length(d2);
  float f = 1.0 - 2.0 * uH1.w / r1 - (uH2.w > 0.0 ? 2.0 * uH2.w / r2 : 0.0);
  vec3 g = uH1.w * d1 / (r1*r1*r1) + (uH2.w > 0.0 ? uH2.w * d2 / (r2*r2*r2) : vec3(0.0));
  vec3 up = normalize(g);
  float dr = dot(d, up);
  vec3 v = normalize(d - up * dr + up * dr * sqrt(max(f, 0.0)));

  bool escaped = false;
  int hit = 0;
  int used = 0;
  for (int i = 0; i < 1500; i++) {
    if (i >= uMaxSteps) break;
    used = i;
    float a1 = length(p - uH1.xyz), a2 = uH2.w > 0.0 ? length(p - uH2.xyz) : 1e30;
    if (a1 < 2.0 * uH1.w) { hit = 1; break; }
    if (a2 < 2.0 * uH2.w) { hit = 2; break; }
    if (length(p) > uEsc && dot(p, v) > 0.0) {
      vec3 u = normalize(v);
      u = tail(uH1, p, u);
      u = tail(uH2, p, u);
      v = normalize(u);
      escaped = true;
      break;
    }
    float dt = clamp(uEta * min(a1, a2), 0.002, 50.0);
    vec3 vh = v + pull(uH1, p, v) * dt * 0.5 + pull(uH2, p, v) * dt * 0.5;
    vec3 pn = p + vh * dt;
    v = vh + pull(uH1, pn, vh) * dt * 0.5 + pull(uH2, pn, vh) * dt * 0.5;
    p = pn;
  }
  if (uDebug == 1) { outColor = vec4(float(used) / float(uMaxSteps), escaped ? 1.0 : 0.0, float(hit) * 0.5, 1.0); return; }
  vec3 col = vec3(0.0);
  // the shared sky functions take y as "up"; z is the orbit axis here
  if (escaped) col = sky(vec3(v.x, v.z, v.y));
  col = col / (1.0 + col * 0.25);
  col = pow(col, vec3(1.0 / 1.1));
  outColor = vec4(col, 1.0);
}
`;
