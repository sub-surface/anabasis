// The blow: a short column of spray that goes up fast, spreads, and falls back.

uniform vec4 uWhale;
uniform float uHeading;

out vec2 vCorner;
out vec4 vColour;
flat out int vShape;
flat out float vGlow;

float hash(float n) { return fract(sin(n * 91.3458) * 47453.5453); }

void main() {
  int k = gl_VertexID % 6, corner = k < 3 ? k : k == 3 ? 2 : k == 4 ? 1 : 3;
  vCorner = vec2(corner & 1, corner >> 1) * 2.0 - 1.0;
  float n = float(gl_VertexID / 6);
  float t = uWhale.w - 1.0 - hash(n) * 0.5;
  float turn = hash(n + 0.3) * 6.283, out_ = hash(n + 0.7);
  vec3 p = uWhale.xyz + vec3(sin(uHeading), 0.0, cos(uHeading)) * (5.0 + uWhale.w * 1.6);
  p.xz += vec2(cos(turn), sin(turn)) * out_ * (0.4 + t * 2.0) + uWind.xy * t * t * 0.12;
  p.y += 1.0 + (9.0 + 5.0 * hash(n + 0.9)) * t - 3.4 * t * t;
  float alive = step(0.0, t) * smoothstep(2.6, 1.2, t) * step(uWorld.z, p.y);
  vec4 air = airTo(p);
  vec3 colour = vec3(0.92, 0.95, 0.98) * (0.3 + uAmbient.rgb * 0.7 + uLampColour.rgb * 0.45);
  vColour = vec4(mix(colour, air.rgb, air.a), 0.6 * alive);
  vShape = 0;
  vGlow = 0.0;
  vec4 c = project(p);
  float rows = uScreen.y * 0.5 * length(vec3(uViewProj[0][1], uViewProj[1][1], uViewProj[2][1]));
  c.xy += vCorner * clamp((0.45 + t * 0.3) * rows / max(c.w, 0.1), 1.2, 7.0) * uScreen.zw * c.w;
  gl_Position = alive > 0.0 ? c : vec4(0.0, 0.0, -2.0, 1.0);
}
