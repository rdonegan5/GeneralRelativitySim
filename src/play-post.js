// The falling camera's end, drawn over the finished (ray-traced) frame. The traced image is what a
// whole camera at this point would see; once the tides tear the camera apart (see tideStep in
// play.js), its pieces drift apart along r and are squeezed across it, by the geodesic deviation
// equation. This pass shows that: the view cut into pieces stacked along the radial direction
// (vertical on screen while the view follows the hole), parting along r and narrowed by the
// squeeze. The view draws back to keep every piece in frame, so the pieces shrink as the gaps
// between them grow. The cutting and the screen mapping are illustrative; the stretch and
// squeeze factors driving them are the physics. At the end: r = 0 (the moment every path inside
// reaches) collapses the view to a line and puts it out; the inner horizon of a spinning or
// charged hole flashes white (the whole future of the outside universe arriving at once,
// infinitely blueshifted), then goes out.
export const POST = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uRes;       // canvas pixels
uniform float uStretch;  // shown spread of the pieces along r (1: together)
uniform float uSqueeze;  // shown width across r (1: whole)
uniform float uCrack;    // 0..1: the camera has just broken
uniform float uPieces;   // how many pieces
uniform float uEnd;      // 0..1 through the end
uniform float uFlash;    // 1: the end is the inner horizon's flash, 0: the singularity
uniform float uSeed;
out vec4 outColor;

float hash(float n) { return fract(sin(n * 12.9898 + uSeed) * 43758.5453); }
float noise(float x) { float i = floor(x), f = fract(x); return mix(hash(i), hash(i + 1.0), f * f * (3.0 - 2.0 * f)); }
// the jagged edge between piece j-1 and piece j, in source rows, at source column x
float edge(float j, float x, float h0) {
  float base = -1.0 + j * h0;
  if (j <= 0.0 || j >= uPieces) return base + (j <= 0.0 ? -1.0 : 1.0); // the outer edges stay put
  return base + h0 * 0.45 * (noise(x * 5.0 + j * 7.31) - 0.5) + h0 * 0.12 * (noise(x * 23.0 + j * 3.7) - 0.5);
}
vec3 sampleAt(vec2 src, float spread) {
  vec2 uv = src * 0.5 + 0.5;
  // light from the pieces' edges, split a little by colour as they part
  float d = 0.004 * spread;
  return vec3(texture(uTex, uv + vec2(0.0, d)).r, texture(uTex, uv).g, texture(uTex, uv - vec2(0.0, d)).b);
}

void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / (0.5 * uRes);
  float D = uStretch;
  float S = uSqueeze;
  // the end: the singularity squeezes everything to a line and stretches it without limit
  if (uFlash < 0.5) { S *= pow(1.0 - uEnd, 2.0); D *= 1.0 + 6.0 * uEnd * uEnd; }
  float n = uPieces;
  float h0 = 2.0 / n;
  vec3 col = vec3(0.0);
  float covered = 0.0;
  float crackLine = 0.0;
  // which piece is here: pieces keep their places on screen and shrink by D (the gaps between them
  // grow); try the nearest three
  float k = floor((p.y + 1.0) / h0);
  for (int t = -1; t <= 1; t++) {
    float j = k + float(t);
    if (j < 0.0 || j >= n) continue;
    float c = -1.0 + (j + 0.5) * h0;
    // each piece drifts a little sideways and turns a little as it goes
    float spread = D - 1.0;
    float dx = (hash(j * 1.7) - 0.5) * 0.06 * spread;
    float tilt = (hash(j * 2.3) - 0.5) * 0.05 * min(spread, 3.0);
    vec2 src;
    float dy = (hash(j * 3.1) - 0.5) * h0 * 0.3 * min(spread, 1.0);
    src.y = c + (p.y - c - dy) * D;
    src.x = (p.x - dx) / max(S, 1e-4);
    src.y += tilt * src.x * S;
    if (abs(src.x) > 1.0) continue;
    float lo = edge(j, src.x, h0), hi = edge(j + 1.0, src.x, h0);
    if (src.y < lo || src.y > hi) continue;
    col = sampleAt(src, spread);
    covered = 1.0;
    // fresh cracks: thin dark lines along the edges
    float px = 2.0 / uRes.y;
    float dEdge = min(j > 0.0 ? src.y - lo : 1e9, j < n - 1.0 ? hi - src.y : 1e9); // inner edges only
    crackLine = max(crackLine, uCrack * (1.0 - smoothstep(0.0, 2.5 * px, dEdge)));
    break;
  }
  col *= 1.0 - 0.85 * crackLine;
  if (uFlash > 0.5) {
    // the inner horizon: everything that will ever fall in arrives at once
    float w = smoothstep(0.0, 0.55, uEnd);
    col = mix(col, vec3(1.6, 1.55, 1.45), w);
    col *= 1.0 - smoothstep(0.7, 1.0, uEnd);
  } else {
    // the singularity: the last light, then nothing
    col += vec3(1.2, 1.1, 1.0) * covered * smoothstep(0.55, 0.8, uEnd) * (1.0 - smoothstep(0.8, 0.95, uEnd));
    col *= 1.0 - smoothstep(0.85, 1.0, uEnd);
  }
  outColor = vec4(col, 1.0);
}`;
