// Bakes everything about the ground's shape that shading needs, once per change
// rather than once per pixel per frame. In the 90s this ran overnight.
//   r  direct light: n.l, shadowed     g  sky visibility
//   b  slope, 0 flat to 1 vertical     a  curvature, 0.5 flat, above 0.5 on ridges
//
// Only r depends on where the sun is, so when nothing but the sun has moved, uShape
// is 0 and the colour mask protects the rest.

out vec4 oLight;

uniform sampler2D uHeight, uField;
uniform int uShape;

float at(ivec2 p) {
  return texelFetch(uHeight, clamp(p, ivec2(0), ivec2(CELLS)), 0).r;
}

float field(vec2 cell) { return texture(uField, (cell + 0.5) / (CELLS + 1.0)).r; }

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  float unit = uWorld.x * CELLS / WORLD;      // altitude -> cells, so slopes are true angles
  float h = at(p);
  float l = at(p - ivec2(1, 0)), r = at(p + ivec2(1, 0));
  float d = at(p - ivec2(0, 1)), u = at(p + ivec2(0, 1));
  vec3 n = normalize(vec3((l - r) * unit, 2.0, (d - u) * unit));

  // walk towards the light; the tightest squeak past a ridge sets the penumbra
  vec3 dir = uLamp.xyz;
  float sun = max(dot(n, dir), 0.0);
  float run = length(dir.xz);
  if (sun > 0.0 && run > 1e-3) {
    vec2 heading = dir.xz / run;
    float rise = dir.y / run / unit;          // altitude gained per cell walked
    float shade = 1.0, t = 1.5;
    for (int i = 0; i < 24; i++) {
      float ray = h + rise * t;
      if (ray > 1.0) break;
      vec2 c = vec2(p) + heading * t;
      if (any(lessThan(c, vec2(0.0))) || any(greaterThan(c, vec2(CELLS)))) break;
      shade = min(shade, 0.5 + (ray - field(c)) * unit / t * 9.0);
      if (shade <= 0.0) break;
      t = t * 1.18 + 0.8;
    }
    sun *= smoothstep(0.0, 1.0, shade);
  }

  if (uShape == 0) {
    oLight = vec4(sun);
    return;
  }

  // sky visibility: how high the horizon stands in eight directions
  float open = 0.0;
  for (int i = 0; i < 8; i++) {
    float a = (float(i) + 0.5) * PI / 4.0;
    vec2 heading = vec2(cos(a), sin(a));
    float horizon = 0.0;
    for (float s = 2.5; s < 40.0; s *= 3.0) {
      horizon = max(horizon, (field(vec2(p) + heading * s) - h) * unit / s);
    }
    open += 1.0 - horizon / sqrt(1.0 + horizon * horizon);
  }

  float curve = (4.0 * h - l - r - d - u) * unit;
  oLight = vec4(sun, open / 8.0, 1.0 - n.y, 0.5 + curve * 0.35);
}
