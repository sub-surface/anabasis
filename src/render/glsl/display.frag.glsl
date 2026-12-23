// What the finished frame is shown on. Only runs when that is not simply the screen.

in vec2 vUV;
out vec4 oColour;

uniform sampler2D uScene;
uniform int uDisplay;            // 1 crt  2 handheld  3 cga  4 amber terminal  5 one bit
uniform vec2 uSource;            // size of the frame, in its own pixels

vec3 crt() {
  vec2 p = vUV * 2.0 - 1.0;
  p *= 1.0 + dot(p, p) * vec2(0.018, 0.026);              // the glass bulges
  vec2 uv = p * 0.5 + 0.5;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return vec3(0.0);
  vec2 px = uv * uSource;
  // the beam is sharp vertically and smears horizontally, a little per gun
  vec2 at = vec2(px.x, floor(px.y) + 0.5) / uSource;
  float w = 0.6 / uSource.x;
  vec3 c = vec3(texture(uScene, at + vec2(w, 0.0)).r, texture(uScene, at).g, texture(uScene, at - vec2(w, 0.0)).b);
  c = c * 0.7 + (texture(uScene, at + vec2(w * 1.6, 0.0)).rgb + texture(uScene, at - vec2(w * 1.6, 0.0)).rgb) * 0.15;
  // the dark between lines stays on whole pixels, uncurved, or it beats against them in rings
  float pitch = max(round(1.0 / (fwidth(vUV.y) * uSource.y)), 1.0);
  float gap = smoothstep(0.35, 1.0, (floor(mod(gl_FragCoord.y, pitch)) + 0.5) / pitch);
  c *= mix(1.12, 0.5, gap * (1.0 - 0.5 * luma(c)));               // bright lines bloom shut
  int slot = int(gl_FragCoord.x) % 3;
  c *= vec3(slot == 0, slot == 1, slot == 2) * 0.32 + 0.86;
  return c * (1.0 - 0.28 * dot(p, p) * 0.5) * 1.12;
}

/** Nearest of four inks for tone t, dithered between neighbours. */
vec3 inks(float t, vec3 a, vec3 b, vec3 c, vec3 d) {
  float i = clamp(floor(t * 3.0 + 0.5 + bayer()), 0.0, 3.0);
  return i < 0.5 ? a : i < 1.5 ? b : i < 2.5 ? c : d;
}

void main() {
  if (uDisplay == 1) { oColour = vec4(crt(), 1.0); return; }
  vec3 c = texelFetch(uScene, ivec2(gl_FragCoord.xy), 0).rgb;
  float t = clamp((luma(c) - 0.06) * 1.25, 0.0, 1.0);
  if (uDisplay == 2) c = inks(t, vec3(0.06, 0.22, 0.06), vec3(0.19, 0.38, 0.19), vec3(0.55, 0.67, 0.06), vec3(0.61, 0.74, 0.06));
  else if (uDisplay == 3) c = inks(t, vec3(0.0), vec3(1.0, 0.33, 1.0), vec3(0.33, 1.0, 1.0), vec3(1.0));
  else if (uDisplay == 4) c = vec3(1.0, 0.64, 0.12) * floor(t * 7.0 + 0.5 + bayer()) / 7.0;
  else c = t + bayer() * 0.95 > 0.5 ? vec3(0.93, 0.91, 0.86) : vec3(0.07, 0.07, 0.09);
  oColour = vec4(c, 1.0);
}
