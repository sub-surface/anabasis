// Prepended to every shader. Unused functions cost nothing: the compiler drops them.

layout(std140) uniform Frame {
  mat4 uViewProj;
  mat4 uInverse;      // clip space -> world space
  vec4 uEye;          // xyz camera position       w seconds since start
  vec4 uSun;          // xyz towards the sun       w night, 0 at day to 1 at night
  vec4 uLamp;         // xyz towards whichever of sun or moon is up   w wobble: rows to snap to, 0 off
  vec4 uLampColour;   // rgb of that light         w lightning flash, 0 to 1
  vec4 uAmbient;      // rgb light from the sky    w haze strength
  vec4 uFog;          // rgb                       w density
  vec4 uZenith;       // rgb                       w cloud cover, 0 to 1
  vec4 uHorizon;      // rgb                       w 1 in orthographic projection
  vec4 uWorld;        // x world units per unit altitude   y sea level altitude   z sea level Y   w wetness of the ground
  vec4 uWind;         // xy direction times speed  z precipitation, 0 to 1   w 1 while drawing the reflection
  vec4 uScreen;       // xy size in pixels         zw 1 / size
};

const float WORLD = 800.0;    // world units along one edge
const float CELLS = 512.0;    // field samples along one edge, minus one
const float PI = 3.14159265;
const vec3 PAPER = vec3(0.91, 0.87, 0.78), INK = vec3(0.13, 0.10, 0.09);

float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

/** Texture coordinates, for any texture baked over the ground, at world (x, z). */
vec2 groundUV(vec2 xz) {
  return ((xz / WORLD + 0.5) * CELLS + 0.5) / (CELLS + 1.0);
}

/** Four random numbers in [0, 1) for a whole one: pcg4d, after Jarzynski and Olano. */
vec4 hash4(uint n) {
  uvec4 v = uvec4(n, n + 17u, n + 31u, n + 47u) * 1664525u + 1013904223u;
  v.x += v.y * v.w; v.y += v.z * v.x; v.z += v.x * v.y; v.w += v.y * v.z;
  v ^= v >> 16u;
  v.x += v.y * v.w; v.y += v.z * v.x; v.z += v.x * v.y; v.w += v.y * v.z;
  return vec4(v >> 8u) / 16777216.0;
}

/** Clip-space position, snapped to a coarse raster: the PS1's missing subpixel bits. */
vec4 project(vec3 p) {
  vec4 c = uViewProj * vec4(p, 1.0);
  if (uLamp.w > 0.0 && c.w > 0.0) {
    vec2 grid = vec2(uLamp.w * uScreen.x * uScreen.w, uLamp.w) * 0.5;
    c.xy = floor(c.xy / c.w * grid + 0.5) / grid * c.w;
  }
  return c;
}

/** Forward scattering: how much brighter the air is towards the light. */
float scatter(float s) {
  float s2 = s * s, s4 = s2 * s2;
  return 0.08 * s2 + 0.20 * s4 * s4 * s4;
}

/** Sky colour in a direction: gradient and glow, without disc, stars or clouds. */
vec3 skyGlow(vec3 dir) {
  float up = max(dir.y, 0.0);
  vec3 c = mix(uHorizon.rgb, uZenith.rgb, 1.0 - exp(-up * 3.2));
  return c + uLampColour.rgb * scatter(max(dot(dir, uLamp.xyz), 0.0)) * (1.0 - up * 0.5);
}

/** The colour of thick air in a direction: what everything fades to. */
vec3 airColour(vec3 dir) {
  return uFog.rgb + uLampColour.rgb * scatter(max(dot(dir, uLamp.xyz), 0.0));
}

/**
 * The air between the eye and p: rgb its colour, a how much of p it hides.
 * Smooth enough to evaluate per vertex and interpolate, which is how it was done.
 * Then: colour = mix(colour, air.rgb, air.a).
 */
vec4 airTo(vec3 p) {
  if (uHorizon.w > 0.5) return vec4(0.0);       // the diorama sits in clear air
  vec3 ray = p - uEye.xyz;
  float dist = length(ray);
  float haze = (1.0 - exp(-dist * 0.0016)) * uAmbient.w * 0.7;
  float f = uFog.w * dist * 0.012;
  // fog pools: thickest on the water, thinning as you climb out of it
  f *= 0.55 + 0.45 * exp(-max(p.y - uWorld.z, 0.0) * 0.02);
  return vec4(airColour(ray / dist), 1.0 - (1.0 - haze) * exp(-f * f));
}

/** World units between the engraver's lines at p, so that they stay a few pixels apart. */
float ruling(vec3 p) {
  float away = uHorizon.w > 0.5 ? 400.0 : distance(uEye.xyz, p);
  return exp2(ceil(log2(away * uScreen.w * 5.0)));
}

/** Copperplate, where tone is only ever the weight of a line. a and b count lines, two ways. */
vec3 engrave(float tone, float a, float b) {
  float hatch = abs(fract(a) - 0.5) * 2.0, crossed = abs(fract(b) - 0.5) * 2.0;
  // the darkest dark is crossed lines, never a flat: some paper always shows
  float ink = max(step(hatch, min(0.95 - tone * 1.25, 0.72)), step(crossed, 0.55 - tone * 1.6));
  return mix(PAPER, INK, ink * 0.88);
}

/** Counts level lines up the view, straight whichever way you face; sky and sea agree. */
float levels(vec3 dir) {
  vec4 far = uInverse * vec4(0.0, 0.0, 1.0, 1.0);
  vec2 ahead = normalize(far.xz - uEye.xz * far.w);
  return dir.y / max(dot(dir.xz, ahead), 0.2) * uScreen.y * 0.15;
}

#ifdef FRAGMENT
/** 4x4 ordered dither, in (-0.5, 0.5). */
float bayer() {
  ivec2 p = ivec2(gl_FragCoord.xy) & 3;
  int x = p.x ^ p.y;
  int v = (x & 1) << 3 | (p.y & 1) << 2 | (x & 2) | (p.y & 2) >> 1;
  return (float(v) + 0.5) / 16.0 - 0.5;
}

/** The last thing every opaque shader does: lightning, then 15-bit colour with dither. */
vec4 finish(vec3 c) {
  c = c * (1.0 + 1.3 * uLampColour.w) + uLampColour.w * vec3(0.09, 0.11, 0.16);
  vec3 over = max(c - 0.7, 0.0);
  c = min(c, 0.7) + 0.3 * over / (over + 0.3);            // roll off, never clip
  return vec4(floor(clamp(c, 0.0, 1.0) * 31.0 + 0.5 + bayer()) / 31.0, 1.0);
}
#endif
