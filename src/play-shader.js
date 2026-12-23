// The Play view's black hole: an exact Kerr–Newman–de Sitter light-ray tracer in one WebGL2
// fragment shader. It is the float32 twin of traceRay() in core/kerr.ts (node tests that one
// against closed forms): the same Carter Hamiltonian, the same RK4 with the same adaptive step,
// the same ZAMO camera and the same disk redshift. Units: M = 1.
//
// The far sky (stars, grid) and the blackbody colour ramp are shared with the Schwarzschild view
// (shader.js, ported from ColonAI's black_hole.gdshader).
import { FRAG as SCHW } from './shader.js?v=202612231230';

const start = SCHW.indexOf('float hash(vec2 p)');
const end = SCHW.indexOf('vec3 sky(vec3 d)');
/** hash, vnoise3, heatColor, stars, point stars, galaxy, gridSky (they read uPix and uSky) */
export const SKY_GLSL = SCHW.slice(start, end);

export const VERT = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

export const FRAG = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTanFov;
uniform float uPix;
uniform int uSky;          // 0 stars, 1 grid
uniform vec4 uHole;        // a, Q, Lambda (M = 1), Xi
uniform vec4 uHor;         // outer horizon (0: none), cosmological horizon (0: none), escape radius, capture radius
uniform vec3 uCam;         // r, theta, phi
uniform vec4 uCamG;        // g_tt, g_tφ, g_φφ, ZAMO lapse α
uniform vec2 uCamG2;       // g_rr, g_θθ
uniform float uEta;
uniform int uMaxSteps;
uniform int uDisk;
uniform vec2 uDiskR;       // inner (ISCO), outer
uniform float uTime;       // far-away time t (M)
uniform vec2 uLook;        // free look: yaw, pitch (rad) away from the hole
uniform int uDebug;        // 1: show steps used / escaped / captured
uniform vec4 uBoost;       // camera speed v relative to the ZAMO (straight inward; 0: the ZAMO itself), γ, 1 − v; w: 1 starlight shift on
uniform vec4 uVel;         // any other camera velocity relative to the ZAMO: β (outward, south, east), γ (1: none)
uniform vec3 uStars;       // star field: density ×, brightness ×, Milky Way band 0/1
out vec4 outColor;

${SKY_GLSL}

vec3 sky(vec3 d) { return uSky == 1 ? gridSky(d) : stars(d); }

// Δr and its slope
float Dr(float r) { float a = uHole.x, Q = uHole.y, L = uHole.z; return (r*r + a*a) * (1.0 - L*r*r/3.0) - 2.0*r + Q*Q; }
float dDr(float r) { float a = uHole.x, L = uHole.z; return 2.0*r*(1.0 - L*r*r/3.0) - (2.0*L*r/3.0)*(r*r + a*a) - 2.0; }

// y = (t, r, θ, φ), p = (p_r, p_θ); pt, pp constant
void derivs(vec4 y, vec2 p, float pt, float pp, out vec4 dy, out vec2 dp) {
  float a = uHole.x, L = uHole.z, X2 = uHole.w * uHole.w;
  float r = y.y, s = sin(y.z), c = cos(y.z);
  float s2 = max(s*s, 1e-8);
  float Sg = r*r + a*a*c*c;
  float D = Dr(r);
  float Dth = 1.0 + L*a*a*c*c/3.0;
  float A = r*r + a*a;
  float P = A*pt + a*pp;
  float T = a*s2*pt + pp;
  float Dd = Dth*s2;
  float N = D*p.x*p.x + Dth*p.y*p.y - X2*P*P/D + X2*T*T/Dd;
  dy.x = (X2/Sg) * (-(P*A)/D + T*a/Dth);
  dy.y = D*p.x/Sg;
  dy.z = Dth*p.y/Sg;
  dy.w = (X2/Sg) * (-(P*a)/D + T/Dd);
  float dDrr = dDr(r);
  float dNr = dDrr*p.x*p.x - X2*(4.0*r*pt*P/D - P*P*dDrr/(D*D));
  float dDth = -2.0*L*a*a*c*s/3.0;
  float dD = dDth*s2 + 2.0*Dth*s*c;
  float dT = 2.0*a*s*c*pt;
  float dNth = dDth*p.y*p.y + X2*(2.0*T*dT/Dd - T*T*dD/(Dd*Dd));
  dp.x = -dNr/(2.0*Sg) + N*r/(Sg*Sg);
  dp.y = -dNth/(2.0*Sg) + N*(-a*a*c*s)/(Sg*Sg);
}

// circular equatorial orbit in the +φ sense at r: (Ω, u^t), u^t = 0 if none
vec2 circular(float r) {
  float a = uHole.x, X2 = uHole.w * uHole.w;
  float D = Dr(r), Dp = dDr(r);
  float A = a*a - D, Ap = -Dp;
  float B = a*(D - r*r - a*a), Bp = a*(Dp - 2.0*r);
  float C = (r*r + a*a)*(r*r + a*a) - D*a*a, Cp = 4.0*r*(r*r + a*a) - Dp*a*a;
  float sA = Ap*r - 2.0*A, sB = Bp*r - 2.0*B, sC = Cp*r - 2.0*C;
  float disc = sB*sB - sA*sC;
  if (disc < 0.0) return vec2(0.0);
  float w1 = (-sB + sqrt(disc))/sC, w2 = (-sB - sqrt(disc))/sC;
  float W = max(w1, w2);
  float k = 1.0/(X2*r*r);
  float gtt = k*A, gtp = k*B, gpp = k*C;
  float nrm = -(gtt + 2.0*W*gtp + W*W*gpp);
  if (nrm <= 0.0) return vec2(0.0);
  return vec2(W, 1.0/sqrt(nrm));
}

// E: the light's energy for the ZAMO per unit energy for the camera (1 for the ZAMO camera)
vec4 diskEmit(float r, float phi, float tEm, float pt, float pp, float E) {
  if (r < uDiskR.x || r > uDiskR.y) return vec4(0.0);
  vec2 cu = circular(r);
  if (cu.y <= 0.0) return vec4(0.0);
  float g = 1.0 / (cu.y * (pt + cu.x * pp) * E);
  if (!(g > 0.0)) return vec4(0.0);
  // thin-disk temperature shape T ~ r^-3/4 (1 - sqrt(rin/r))^1/4 (illustrative, not Novikov–Thorne)
  float rin = uDiskR.x;
  float T = pow(rin / r, 0.75) * pow(max(1.0 - sqrt(rin / r), 0.0), 0.25) * 2.05;
  // the pattern turns with the gas, seen at the time the light left it
  float ang = phi - cu.x * tEm;
  vec3 cs = vec3(cos(ang) * r, sin(ang) * r, r * 3.0);
  float tex = 0.55 + 0.3 * vnoise3(vec3(r * 4.0 / rin * 3.0, 0.0, 0.0)) + 0.25 * vnoise3(cs * vec3(0.6, 0.6, 1.4) * 3.0 / rin);
  float I = pow(g, 4.0) * pow(T, 4.0) * tex;
  vec3 col = heatColor(T * g * 0.95) * (1.0 - exp(-I * 4.0)) * 1.35;
  float edge = smoothstep(rin, rin * 1.04, r) * (1.0 - smoothstep(uDiskR.y * 0.7, uDiskR.y, r));
  return vec4(col, 0.92 * edge);
}

void main() {
  // the field of view spans the shorter side (portrait phones see the same as landscape)
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / (0.5 * min(uRes.x, uRes.y)) * uTanFov;
  // local direction in the ZAMO frame (outward r, south θ, east φ); looking at the hole, north up
  vec3 f = normalize(vec3(-1.0, -uv.y, uv.x));
  // free look: yaw about the local north, then pitch
  float cy = cos(uLook.x), sy = sin(uLook.x), cp = cos(uLook.y), sp = sin(uLook.y);
  f = vec3(f.x*cy - f.z*sy, f.y, f.x*sy + f.z*cy);
  f = vec3(f.x*cp + f.y*sp, -f.x*sp + f.y*cp, f.z);
  vec3 n = normalize(f);
  // a falling camera (aberrateInward() in core/kerr.ts): the direction the ZAMO there sees the same
  // light from, and E = γ(1 + v n_r), the light's energy for the ZAMO per unit for the camera
  float E = 1.0;
  if (uBoost.x > 0.0) {
    float v = uBoost.x, gam = uBoost.y, omv = uBoost.z;
    float onePlusX = n.x < -0.5 ? (n.y*n.y + n.z*n.z) / (1.0 - n.x) : 1.0 + n.x;
    E = gam * (omv + v * onePlusX);
    n = normalize(vec3(gam * (onePlusX - omv), n.y, n.z) / E);
  } else if (uVel.w > 1.0) {
    // an orbiting camera (aberrate() in core/kerr.ts): E = γ(1 − β·n)
    vec3 b = uVel.xyz;
    float gam = uVel.w, bl = length(b);
    vec3 bh = b / bl;
    float nb = dot(n, bh);
    E = gam * (1.0 - bl * nb);
    n = normalize((n + (gam - 1.0) * nb * bh - gam * b) / E);
  }
  // pole snap (as launch() in core/kerr.ts): Θ = Δθ p_θ² + Ξ²T²/(Δθ sin²θ) is conserved, so a ray
  // comes within sin θ ≈ Ξ|p_φ|/√Θ of the spin axis; closer than 1e-3 it is traced over the pole
  {
    float a = uHole.x, L = uHole.z, Xi = uHole.w;
    float s = sin(uCam.y), c = cos(uCam.y);
    float Dth = 1.0 + L*a*a*c*c/3.0;
    float sq = sqrt(uCamG.z);
    float pp0 = n.z * sq, pth0 = n.y * sqrt(uCamG2.y);
    float pt0 = uCamG.w + n.z * uCamG.y / sq;
    float T = a*s*s*pt0 + pp0;
    float Th = Dth*pth0*pth0 + Xi*Xi*T*T/(Dth*s*s);
    if (Xi * abs(pp0) < 1e-3 * sqrt(Th)) n = vec3(normalize(n.xy), 0.0);
  }

  // k = −u + n, lowered with the camera's metric. For a ZAMO u_φ = 0 and u_t = −α, so
  // p_φ = n_φ √g_φφ and p_t = α + n_φ g_tφ/√g_φφ exactly (no cancellation: rays in the
  // meridian get p_φ = 0 and cross the pole smoothly)
  float sq = sqrt(uCamG.z);
  float pt = uCamG.w + n.z * uCamG.y / sq;
  float pp = n.z * sq;
  vec4 y = vec4(0.0, uCam);
  vec2 p = vec2(n.x * sqrt(uCamG2.x), n.y * sqrt(uCamG2.y));

  vec3 col = vec3(0.0);
  float trans = 1.0;
  bool escaped = false;
  vec3 dir = vec3(0.0);
  float rH = uHor.x;
  int used = 0;
  bool captured = false;
  for (int i = 0; i < 1500; i++) {
    if (i >= uMaxSteps) break;
    used = i;
    float r = y.y;
    if (rH > 0.0 && r < uHor.w) { captured = true; break; }
    float s = sin(y.z), c = cos(y.z);
    if (rH <= 0.0 && r*r + uHole.x*uHole.x*c*c < 1e-3) break;
    vec4 k1; vec2 q1;
    derivs(y, p, pt, pp, k1, q1);
    if (r > uHor.z && k1.y > 0.0) {
      float vr = k1.y, vth = r*k1.z, vph = r*s*k1.w;
      float cph = cos(y.w), sph = sin(y.w);
      vec3 d = vec3(vr*s*cph + vth*c*cph - vph*sph, vr*s*sph + vth*c*sph + vph*cph, vr*c - vth*s);
      dir = normalize(d);
      escaped = true;
      break;
    }
    float dist = rH > 0.0 ? max(r - rH, 1e-3) : max(r, 1e-3);
    float distC = uHor.y > 0.0 ? max(uHor.y - r, 1e-3) : 1e30;
    // near the axis a ray with p_φ ≠ 0 meets a narrow centrifugal barrier: shrink the θ step there
    float sAbs = abs(s);
    float pole = pp != 0.0 ? max(1.0, 0.2 / max(sAbs, 1e-3)) : 1.0;
    // …and φ, which swings by ~π while passing the axis
    float rate = abs(k1.y)/min(min(dist, r), distC) + abs(k1.z)*pole + abs(k1.w)*(pp != 0.0 ? max(sAbs, 0.2) : sAbs) + 1e-12;
    float h = uEta / rate;
    vec4 k2, k3, k4; vec2 q2, q3, q4;
    derivs(y + 0.5*h*k1, p + 0.5*h*q1, pt, pp, k2, q2);
    derivs(y + 0.5*h*k2, p + 0.5*h*q2, pt, pp, k3, q3);
    derivs(y + h*k3, p + h*q3, pt, pp, k4, q4);
    vec4 yn = y + (h/6.0)*(k1 + 2.0*k2 + 2.0*k3 + k4);
    vec2 pn = p + (h/6.0)*(q1 + 2.0*q2 + 2.0*q3 + q4);
    // the equator is cos θ = 0 (θ may run past a pole, which is the same as (−θ, φ + π))
    float c0 = cos(y.z), c1 = cos(yn.z);
    if (uDisk == 1 && c0 * c1 < 0.0) {
      float fr = c0 / (c0 - c1);
      vec4 yc = mix(y, yn, fr);
      vec4 e = diskEmit(yc.y, yc.w, uTime + yc.x, pt, pp, E);
      col += trans * e.rgb * e.a;
      trans *= 1.0 - e.a;
      if (trans < 0.02) break;
    }
    y = yn;
    p = pn;
  }
  // where the ray ends up on the sky (z is the spin axis; the sky functions take y as "up"), and
  // how that changes from pixel to pixel, for the point stars
  vec3 sd = escaped ? vec3(dir.x, dir.z, dir.y) : vec3(0.0);
  vec3 ddx = dFdx(sd), ddy = dFdy(sd);
  bool smoothHere = fwidth(escaped ? 1.0 : 0.0) == 0.0 && dot(ddx, ddx) < 0.04 && dot(ddy, ddy) < 0.04;
  float pixSA = uPix * uPix / pow(1.0 + dot(uv, uv), 1.5);
  // the starlight's shift: camera energy / energy far away = 1/(E p_t) (p_t per unit ZAMO energy)
  float gStar = uBoost.w > 0.5 ? 1.0 / max(E * pt, 1e-6) : 1.0;
  // debug: red = share of the step budget used, green = escaped, blue = captured
  if (uDebug == 1) { outColor = vec4(float(used) / float(uMaxSteps), escaped ? 1.0 : 0.0, captured ? 1.0 : 0.0, 1.0); return; }
  if (escaped) col += trans * (uSky == 1 ? gridSky(sd) : lensedSky(sd, smoothHere, ddx, ddy, pixSA, gStar, uStars));
  col = col / (1.0 + col * 0.25);
  col = pow(col, vec3(1.0 / 1.1));
  outColor = vec4(col, 1.0);
}
`;
