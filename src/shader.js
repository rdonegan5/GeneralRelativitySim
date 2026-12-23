// The black hole view: one WebGL2 fragment shader that traces a light ray backwards from the
// camera for every pixel. Units: rs = 1 (M = 1/2).
//
// The ray tracer is the twin of tracePhoton() in physics.js (which node tests against the exact
// deflection integral): exact Schwarzschild light paths, x'' = -1.5 h^2 x / r^5, leapfrog with a
// step proportional to r, and the first-order bend outside the traced sphere (radius uBound).
//
// Ported from ColonAI's black_hole.gdshader (space visuals, section 05), with these changes:
// - ColonAI faded the bending out with exp(-(b - 2.6)/lens_radius) to keep it local; that is gone:
//   the bending is the real one everywhere (and added analytically outside the sphere).
// - ColonAI painted the photon ring as a Gaussian at b = 2.62; gone too: the ring here is the
//   real one, made of light that circled the hole.
// - Its step was clamp(0.16 r - 0.12, 0.02, 1.6) with 140 steps; here it is eta * r (eta 0.03 to
//   0.09 by quality) with up to 600 steps, measured against the exact deflection in node.
// - The camera is a static observer, so its view is aberrated (radial part of each ray scaled by
//   sqrt(1 - rs/r)); the disk's colour uses the exact redshift for gas on circular orbits.
// - Its blackbody colour ramp (heat_color) and value noise are kept.

export const VERT = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

export const FRAG = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform vec3 uCam;        // camera position (rs)
uniform mat3 uView;       // columns: right, up, back
uniform float uTanFov;    // tan(half vertical field of view)
uniform float uPix;       // angle of one pixel (rad)
uniform float uBound;     // radius of the traced sphere (rs)
uniform float uEta;       // step = eta * r
uniform int uMaxSteps;
uniform int uDisk;        // 1: thin accretion disk in the plane y = 0
uniform float uDiskIn;    // inner edge (rs), the ISCO = 3
uniform float uDiskOut;
uniform int uSky;         // 0: stars, 1: grid
uniform float uShift;     // 1: starlight blueshifted for the hovering camera (g = 1/√(1 − rs/r)), 0: not
out vec4 outColor;

float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float hash3(vec3 p) { return hash(p.xy + p.z * 17.13); }
float vnoise3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
}

// Rough blackbody colour for a normalised temperature (0 cool .. 1+ hot), from ColonAI.
vec3 heatColor(float t) {
  vec3 c = mix(vec3(0.45, 0.03, 0.01), vec3(0.95, 0.2, 0.03), smoothstep(0.0, 0.3, t));
  c = mix(c, vec3(1.0, 0.5, 0.1), smoothstep(0.25, 0.5, t));
  c = mix(c, vec3(1.0, 0.85, 0.55), smoothstep(0.5, 0.75, t));
  c = mix(c, vec3(0.85, 0.92, 1.0), smoothstep(0.75, 0.95, t));
  c = mix(c, vec3(0.45, 0.65, 1.0), smoothstep(0.95, 1.2, t));
  return c;
}

// ---- the far sky, by direction ----
vec3 stars(vec3 d) {
  vec3 a = abs(d);
  vec2 f; float face;
  if (a.x >= a.y && a.x >= a.z) { f = d.yz / a.x; face = d.x > 0.0 ? 0.0 : 1.0; }
  else if (a.y >= a.z) { f = d.xz / a.y; face = d.y > 0.0 ? 2.0 : 3.0; }
  else { f = d.xy / a.z; face = d.z > 0.0 ? 4.0 : 5.0; }
  vec3 col = vec3(0.0);
  float w = max(uPix * 0.6, 0.0005);
  for (int i = 0; i < 3; i++) {
    float N = i == 0 ? 36.0 : (i == 1 ? 90.0 : 220.0);
    vec2 g = (f * 0.5 + 0.5) * N;
    vec2 c = floor(g);
    vec2 key = c + vec2(face * 631.0 + float(i) * 97.0, float(i) * 53.0);
    float pick = hash(key);
    if (pick < (i == 0 ? 0.55 : 0.75)) continue;
    vec2 pos = c + 0.2 + 0.6 * vec2(hash(key + 3.1), hash(key + 7.7));
    float dist = length(g - pos) * 2.0 / N;
    float bright = pow(hash(key + 11.3), 6.0) * (i == 0 ? 6.0 : 3.0) + 0.15;
    float temp = hash(key + 19.9);
    vec3 tint = mix(vec3(1.0, 0.75, 0.55), vec3(0.75, 0.85, 1.0), temp);
    col += tint * bright * exp(-dist * dist / (w * w));
  }
  // a faint galaxy band, with dust
  vec3 nb = normalize(vec3(0.35, 1.0, 0.25));
  float t = dot(d, nb);
  float band = exp(-t * t / 0.03);
  float n = vnoise3(d * 5.0) * 0.6 + vnoise3(d * 13.0) * 0.4;
  float dust = smoothstep(0.45, 0.7, vnoise3(d * 9.0 + 4.0));
  col += band * (0.05 + 0.10 * n) * (1.0 - 0.7 * dust) * vec3(0.75, 0.8, 1.0);
  col += vec3(0.006, 0.008, 0.016);
  return col;
}

// ---- point stars, seen through the lens ----
// Blackbody colour of a temperature in kelvin (Tanner Helland's fit), brightest channel 1.
vec3 bbColor(float T) {
  float t = clamp(T, 1000.0, 40000.0) / 100.0;
  float r = t <= 66.0 ? 1.0 : clamp(1.292936 * pow(t - 60.0, -0.1332047592), 0.0, 1.0);
  float g = t <= 66.0 ? clamp(0.3900815788 * log(t) - 0.6318414438, 0.0, 1.0) : clamp(1.129890861 * pow(t - 60.0, -0.0755148492), 0.0, 1.0);
  float b = t >= 66.0 ? 1.0 : (t <= 19.0 ? 0.0 : clamp(0.5432067891 * log(t - 10.0) - 1.19625408914, 0.0, 1.0));
  return vec3(r, g, b);
}
vec3 faceDir(float face, vec2 f) {
  if (face < 0.5) return vec3(1.0, f.x, f.y);
  if (face < 1.5) return vec3(-1.0, f.x, f.y);
  if (face < 2.5) return vec3(f.x, 1.0, f.y);
  if (face < 3.5) return vec3(f.x, -1.0, f.y);
  if (face < 4.5) return vec3(f.x, f.y, 1.0);
  return vec3(f.x, f.y, -1.0);
}
// The faint galaxy band, a surface brightness: lensing keeps it, the shift g scales it by g⁴.
vec3 galaxy(vec3 d, float g, float bandOn) {
  vec3 nb = normalize(vec3(0.35, 1.0, 0.25));
  float t = dot(d, nb);
  float band = exp(-t * t / 0.03);
  float n = vnoise3(d * 5.0) * 0.6 + vnoise3(d * 13.0) * 0.4;
  float dust = smoothstep(0.45, 0.7, vnoise3(d * 9.0 + 4.0));
  vec3 tint = vec3(0.75, 0.8, 1.0) * bbColor(6500.0 * g) / bbColor(6500.0);
  return bandOn * band * (0.05 + 0.10 * n) * (1.0 - 0.7 * dust) * tint * min(pow(g, 4.0), 1e4) + vec3(0.006, 0.008, 0.016);
}
// Real stars are points. d is where this pixel's ray ends up on the sky, ddx and ddy how d changes
// to the next pixel (screen derivatives). A star's image stays a ~1 px spot: the star's offset
// from d is turned back into pixels through [ddx ddy], and its light is multiplied by the
// magnification μ = (the pixel's solid angle) / (the patch of sky the pixel sees) and by g⁴ for the
// shift g of its light (g > 1: blueshift); its colour temperature is multiplied by g.
// μ is capped at 300 (a real star's size caps it too). st: star density ×, brightness ×.
vec3 pointStars(vec3 d, vec3 ddx, vec3 ddy, float pixSA, float g, vec2 st) {
  float a11 = dot(ddx, ddx), a12 = dot(ddx, ddy), a22 = dot(ddy, ddy);
  float det = a11 * a22 - a12 * a12;
  float skySA = length(cross(ddx, ddy));
  if (!(skySA > 0.0) || !(det > 0.0)) return vec3(0.0);
  float mu = min(pixSA / skySA, 300.0);
  float boost = min(pow(g, 4.0), 1e4);
  float reach = 3.5 * sqrt(max(a11, a22));
  vec3 a = abs(d);
  vec2 f; float face;
  if (a.x >= a.y && a.x >= a.z) { f = d.yz / a.x; face = d.x > 0.0 ? 0.0 : 1.0; }
  else if (a.y >= a.z) { f = d.xz / a.y; face = d.y > 0.0 ? 2.0 : 3.0; }
  else { f = d.xy / a.z; face = d.z > 0.0 ? 4.0 : 5.0; }
  vec3 col = vec3(0.0);
  for (int i = 0; i < 3; i++) {
    float N = i == 0 ? 36.0 : (i == 1 ? 90.0 : 220.0);
    vec2 g0 = floor((f * 0.5 + 0.5) * N);
    for (int j = 0; j < 9; j++) {
      vec2 c = g0 + vec2(float(j % 3) - 1.0, float(j / 3) - 1.0);
      if (c.x < 0.0 || c.y < 0.0 || c.x >= N || c.y >= N) continue;
      vec2 key = c + vec2(face * 631.0 + float(i) * 97.0, float(i) * 53.0);
      if (hash(key) < 1.0 - min(1.0, (i == 0 ? 0.45 : 0.25) * st.x)) continue;
      vec2 pos = c + 0.2 + 0.6 * vec2(hash(key + 3.1), hash(key + 7.7));
      vec3 sdir = normalize(faceDir(face, pos / N * 2.0 - 1.0));
      vec3 del = sdir - d;
      del -= dot(del, d) * d;
      if (dot(del, del) > reach * reach) continue;
      vec2 b = vec2(dot(ddx, del), dot(ddy, del));
      vec2 u = vec2(a22 * b.x - a12 * b.y, a11 * b.y - a12 * b.x) / det;   // offset in pixels
      float w = exp(-dot(u, u) / (2.0 * 0.36));                              // a spot of σ = 0.6 px
      if (w < 1e-4) continue;
      float bright = pow(hash(key + 11.3), 6.0) * (i == 0 ? 6.0 : 3.0) + 0.15;
      float T = mix(3200.0, 12000.0, pow(hash(key + 19.9), 1.5));
      col += bbColor(T * g) * bright * w;
    }
  }
  return col * mu * boost * st.y;
}
// The sky behind a traced ray: point stars and the galaxy band when the neighbouring pixels' rays
// escaped too (so the derivatives mean something), else the band alone.
// st: star density ×, brightness ×, galaxy band on (1) or off (0)
vec3 lensedSky(vec3 d, bool smoothHere, vec3 ddx, vec3 ddy, float pixSA, float g, vec3 st) {
  vec3 col = galaxy(d, g, st.z);
  if (smoothHere) col += pointStars(d, ddx, ddy, pixSA, g, st.xy);
  return col;
}

vec3 gridSky(vec3 d) {
  float lon = atan(d.z, d.x);
  float lat = asin(clamp(d.y, -1.0, 1.0));
  vec3 base = d.y > 0.0 ? (d.x > 0.0 ? vec3(0.55, 0.2, 0.2) : vec3(0.2, 0.45, 0.25)) : (d.x > 0.0 ? vec3(0.2, 0.3, 0.6) : vec3(0.55, 0.5, 0.2));
  base *= d.z > 0.0 ? 1.0 : 0.7;
  float step = 3.14159265 / 12.0;
  float wl = max(uPix * 1.2, 0.002);
  float gl = min(abs(fract(lon / step + 0.5) - 0.5) * step * cos(lat), abs(fract(lat / step + 0.5) - 0.5) * step);
  float line = 1.0 - smoothstep(wl * 0.5, wl * 1.5, gl);
  return mix(base * 0.5, vec3(0.95), line);
}

vec3 sky(vec3 d) { return uSky == 1 ? gridSky(d) : stars(d); }

// ---- first-order bend outside the traced sphere (as weakBend/weakDrift in physics.js) ----
float bendG(float s, float b) { return s * (2.0 * s * s + 3.0 * b * b) / (2.0 * pow(b * b + s * s, 1.5)); }
float bendInt(float s, float b) { float R = sqrt(b * b + s * s); return R - b * b / (2.0 * R); }

// ---- the disk: thin, on circular geodesics, from the ISCO out ----
vec4 diskEmit(vec3 q, vec3 v, float h2) {
  float r = length(q);
  if (r < uDiskIn || r > uDiskOut) return vec4(0.0);
  // photon's angular momentum about the disk axis (+y) per unit energy; the real photon moves along -v
  float vinf = sqrt(max(dot(v, v) - h2 / (r * r * r), 1e-6));
  float lz = -(q.z * v.x - q.x * v.z) / vinf;
  float omega = sqrt(0.5 / (r * r * r));
  float rc = length(uCam);
  float g = sqrt(1.0 - 1.5 / r) / (1.0 - omega * lz) / sqrt(max(1.0 - 1.0 / rc, 1e-4));
  // Newtonian thin-disk temperature profile T ~ r^-3/4 (1 - sqrt(rin/r))^1/4 (shape only)
  float T = pow(uDiskIn / r, 0.75) * pow(max(1.0 - sqrt(uDiskIn / r), 0.0), 0.25) * 2.05;
  float Tobs = T * g;
  // artistic texture: rings by radius and streaks along the orbit
  float ang = atan(q.z, q.x);
  vec3 cs = vec3(cos(ang) * r, sin(ang) * r, r * 3.0);
  float tex = 0.55 + 0.3 * vnoise3(vec3(r * 4.0, 0.0, 0.0)) + 0.25 * vnoise3(cs * vec3(0.6, 0.6, 1.4));
  float I = pow(g, 4.0) * pow(T, 4.0) * tex;
  vec3 col = heatColor(Tobs * 0.95) * (1.0 - exp(-I * 4.0)) * 1.35;
  float edge = smoothstep(uDiskIn, uDiskIn * 1.04, r) * (1.0 - smoothstep(uDiskOut * 0.7, uDiskOut, r));
  return vec4(col, 0.92 * edge);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / (0.5 * uRes.y) * uTanFov;
  vec3 d = normalize(uView * vec3(uv, -1.0));
  // static camera: aberrate into Schwarzschild coordinates (cameraRayDir)
  float rcam = length(uCam);
  vec3 rh = uCam / rcam;
  float dr = dot(d, rh);
  vec3 v = normalize(d - rh * dr + rh * dr * sqrt(max(1.0 - 1.0 / rcam, 0.0)));
  vec3 p = uCam;

  vec3 col = vec3(0.0);
  float trans = 1.0;
  bool captured = false;
  bool done = false;

  if (rcam > uBound) {
    float bq = dot(p, v);
    float disc = bq * bq - (rcam * rcam - uBound * uBound);
    vec3 perp = p - v * bq;
    float b = max(length(perp), 1e-6);
    vec3 toward = -perp / b;
    if (disc <= 0.0 || bq > 0.0) {
      v = normalize(v + toward * (1.0 - bendG(bq, b)) / b);
      done = true;
    } else {
      float t = -bq - sqrt(disc);
      float s2 = bq + t;
      float drift = (bendInt(s2, b) - bendInt(bq, b) - bendG(bq, b) * (s2 - bq)) / b;
      vec3 vb = normalize(v + toward * (bendG(s2, b) - bendG(bq, b)) / b);
      p = p + v * t + toward * drift;
      v = vb;
    }
  }

  if (!done) {
    vec3 hv = cross(p, v);
    float h2 = dot(hv, hv);
    bool escaped = false;
    for (int i = 0; i < 600; i++) {
      if (i >= uMaxSteps) break;
      float r = length(p);
      if (r < 1.0) { captured = true; break; }
      if (r > uBound && dot(p, v) > 0.0) {
        float s = dot(p, v);
        vec3 perp = p - v * s;
        float b = max(length(perp), 1e-6);
        v = normalize(v - perp / b * (1.0 - bendG(s, b)) / b);
        escaped = true;
        break;
      }
      float dt = clamp(uEta * r, 0.004, 4.0);
      vec3 acc = -1.5 * h2 * p / pow(max(r, 0.5), 5.0);
      vec3 vh = v + acc * dt * 0.5;
      vec3 pn = p + vh * dt;
      float rn = length(pn);
      vec3 accn = -1.5 * h2 * pn / pow(max(rn, 0.5), 5.0);
      v = vh + accn * dt * 0.5;
      if (uDisk == 1 && p.y * pn.y < 0.0) {
        vec3 q = mix(p, pn, p.y / (p.y - pn.y));
        vec4 e = diskEmit(q, v, h2);
        col += trans * e.rgb * e.a;
        trans *= 1.0 - e.a;
        if (trans < 0.02) break;
      }
      p = pn;
    }
    // rays still circling after the step budget hug the photon sphere: drawn as the shadow
    if (!escaped) captured = true;
  }

  // where the ray ends up on the sky, and how that changes from pixel to pixel (point stars)
  vec3 sd = captured ? vec3(0.0) : normalize(v);
  vec3 ddx = dFdx(sd), ddy = dFdy(sd);
  float esc = captured ? 0.0 : 1.0;
  bool smoothHere = fwidth(esc) == 0.0 && dot(ddx, ddx) < 0.04 && dot(ddy, ddy) < 0.04;
  float pixSA = uPix * uPix / pow(1.0 + dot(uv, uv), 1.5);
  float gStar = uShift > 0.5 ? 1.0 / sqrt(max(1.0 - 1.0 / rcam, 1e-4)) : 1.0;
  if (!captured) col += trans * (uSky == 1 ? gridSky(sd) : lensedSky(sd, smoothHere, ddx, ddy, pixSA, gStar, vec3(1.0)));
  col = col / (1.0 + col * 0.25);       // soft tone map
  col = pow(col, vec3(1.0 / 1.1));
  outColor = vec4(col, 1.0);
}
`;
