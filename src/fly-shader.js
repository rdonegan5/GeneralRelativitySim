// Free-camera view of many bodies (fly.html): a WebGL2 fragment shader that traces each pixel's light
// ray through every body's Binet pull (the same law as traceTwoHoles in core/binarylens.ts, the JS
// twin) and draws the bodies it hits and a grid of longitude and latitude at infinity. The camera's
// velocity aberrates the view as in core/freefly.ts (aberrate). Positions and masses are sent relative
// to the camera and in units of L (the distance to the nearest body), so float32 keeps its precision.
// Approximate with more than one body (their pulls are summed); exact for a single non-spinning hole.

export const MAX_BODIES = 32;

export const vertexSource = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

export const fragmentSource = `#version 300 es
precision highp float;
#define MAX_BODIES ${MAX_BODIES}
uniform vec2 uRes;
uniform vec3 uFwd, uRight, uUp;
uniform float uFocal;
uniform vec3 uBeta;            // camera velocity / c
uniform int uNB;
uniform vec3 uBPos[MAX_BODIES]; // relative to the camera, in units of L
uniform float uBM[MAX_BODIES];  // mass G m/(c² L): the horizon is 2M
uniform float uBR[MAX_BODIES];  // physical radius (stars), 0 for a hole
uniform vec3 uBCol[MAX_BODIES];
out vec4 outColor;

vec3 aberr(vec3 n, vec3 b) {
  float b2 = dot(b, b);
  float bl = length(b);
  if (bl < 1e-9) return n;
  float g = 1.0 / sqrt(max(1.0 - b2, 1e-6));
  vec3 bh = b / bl;
  vec3 o = (n - g * b + (g - 1.0) * dot(n, bh) * bh) / (g * (1.0 - dot(n, b)));
  return normalize(o);
}

vec3 pull(vec3 q, vec3 w) {
  vec3 a = vec3(0.0);
  for (int i = 0; i < MAX_BODIES; i++) {
    if (i >= uNB) break;
    float M = uBM[i];
    if (M <= 0.0) continue;
    vec3 d = q - uBPos[i];
    float r = max(length(d), 0.25 * M);
    vec3 cr = cross(d, w);
    float h2 = dot(cr, cr);
    a += (-3.0 * M * h2 / pow(r, 5.0)) * d;
  }
  return a;
}

vec3 background(vec3 d) {
  float lat = asin(clamp(d.y, -1.0, 1.0));
  float lon = atan(d.z, d.x);
  float ang = radians(15.0);
  float gl = min(abs(fract(lon / ang + 0.5) - 0.5), abs(fract(lat / ang + 0.5) - 0.5)) * ang;
  float line = 1.0 - smoothstep(0.0, 0.006, gl);
  vec3 q = floor(d * 400.0);
  float star = step(0.9985, fract(sin(dot(q, vec3(12.9898, 78.233, 37.719))) * 43758.5453));
  return vec3(0.004, 0.006, 0.012) + vec3(0.2, 0.4, 0.8) * line * 0.5 + vec3(0.9) * star;
}

void main() {
  vec2 px = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  vec3 view = normalize(uFwd * uFocal + uRight * px.x + uUp * px.y);
  // the light arriving along -view comes from the bodies' frame: aberrate its propagation direction
  vec3 dir = -aberr(-view, uBeta);
  vec3 p = vec3(0.0);
  vec3 v = dir;
  vec3 col = vec3(0.0);
  bool done = false;
  for (int i = 0; i < 600; i++) {
    float near = 1e9;
    for (int j = 0; j < MAX_BODIES; j++) {
      if (j >= uNB) break;
      float M = uBM[j];
      if (M <= 0.0 && uBR[j] <= 0.0) continue;
      float r = length(p - uBPos[j]);
      if (uBR[j] > 0.0 && r < uBR[j]) {
        vec3 n = normalize(p - uBPos[j]);
        float lam = 0.35 + 0.65 * max(dot(n, normalize(vec3(0.4, 0.7, 0.5))), 0.0);
        col = uBCol[j] * lam;
        done = true;
        break;
      }
      if (M > 0.0 && r < 2.0 * M) { col = vec3(0.0); done = true; break; }
      near = min(near, r);
    }
    if (done) break;
    float r0 = length(p);
    if (r0 > 80.0 && dot(p, v) > 0.0) { col = background(normalize(v)); break; }
    float dt = clamp(0.05 * near, 0.002, 2.0);
    vec3 a0 = pull(p, v);
    vec3 vh = v + a0 * dt * 0.5;
    vec3 pn = p + vh * dt;
    vec3 a1 = pull(pn, vh);
    v = vh + a1 * dt * 0.5;
    p = pn;
    if (i == 599) col = background(normalize(v));
  }
  outColor = vec4(pow(col, vec3(1.0 / 2.2)), 1.0);
}
`;
