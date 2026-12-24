// The falling camera's end, drawn over the finished (ray-traced) frame. The traced image is what a
// whole camera at this point would see; once the tides tear the camera apart (see tideStep in
// play.js), what is left of it is pulled out along r and squeezed across it, by the geodesic
// deviation equation (spaghettification). This pass shows that smoothly: each point of light is
// smeared into a streak along the radial direction (vertical on screen while the view follows the
// hole), longer as the stretch grows, and the view is narrowed across it, with soft edges. The screen mapping
// is illustrative; the stretch and squeeze factors driving it are the physics. At the end: r = 0
// (the moment every path inside reaches) pulls the view into a line and puts it out; the inner
// horizon of a spinning or charged hole flashes white (the whole future of the outside universe
// arriving at once, infinitely blueshifted), then goes out.
export const POST = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uRes;       // canvas pixels
uniform float uStretch;  // shown stretch along r (1: whole)
uniform float uSqueeze;  // shown width across r (1: whole)
uniform float uEnd;      // 0..1 through the end
uniform float uFlash;    // 1: the end is the inner horizon's flash, 0: the singularity
out vec4 outColor;

void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / (0.5 * uRes);
  float D = uStretch;
  float S = uSqueeze;
  // the end: the singularity squeezes everything to a line and stretches it without limit
  if (uFlash < 0.5) { S *= pow(1.0 - uEnd, 2.0); D *= 1.0 + 6.0 * uEnd * uEnd; }
  // narrowed across r (the stretch along it is drawn by the streaks, so the sky stays in frame)
  vec2 src = vec2(p.x / max(S, 1e-4), p.y);
  // soft sides: the strand fades out at its edges instead of ending on a line
  float side = 1.0 - smoothstep(0.75, 1.0, abs(src.x));
  // every point of light smeared into a streak along r, longer as the stretch grows; its colours
  // part very slightly (the leading end bluer, the trailing end redder)
  float len = 0.25 * (D - 1.0) / D;
  vec3 col = vec3(0.0), mx = vec3(0.0);
  float wsum = 0.0;
  for (int i = 0; i < 16; i++) {
    float t = (float(i) + 0.5) / 16.0 - 0.5;
    float w = 1.0 - abs(2.0 * t) * 0.6;
    vec2 uv = vec2(src.x, src.y + t * len) * 0.5 + 0.5;
    float d = 0.02 * len;
    vec3 c = vec3(texture(uTex, uv + vec2(0.0, d)).r, texture(uTex, uv).g, texture(uTex, uv - vec2(0.0, d)).b);
    col += w * c;
    mx = max(mx, c * w);
    wsum += w;
  }
  // a star becomes a streak about as bright as the star (between the mean and the brightest sample);
  // smooth sky stays as it was
  col = mix(col / wsum, mx, 0.6);
  col *= side;
  if (uFlash > 0.5) {
    // the inner horizon: everything that will ever fall in arrives at once
    float w = smoothstep(0.0, 0.55, uEnd);
    col = mix(col, vec3(1.6, 1.55, 1.45), w);
    col *= 1.0 - smoothstep(0.7, 1.0, uEnd);
  } else {
    // the singularity: the last light, then nothing
    col += vec3(1.2, 1.1, 1.0) * side * smoothstep(0.55, 0.8, uEnd) * (1.0 - smoothstep(0.8, 0.95, uEnd));
    col *= 1.0 - smoothstep(0.85, 1.0, uEnd);
  }
  outColor = vec4(col, 1.0);
}`;
