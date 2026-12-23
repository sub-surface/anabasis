// Instanced props. An instance is only (x, z, height, yaw); its footing comes from
// the field every frame, so things ride the ground while it moves. All lighting and
// air are worked out here, per vertex, so the fragment shader has nothing to do.

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColour;
layout(location = 3) in vec2 aFx;            // glow kind (4: a cut-out), sway weight

uniform highp sampler2D uInstances;          // x, z, height, yaw of everything in view
uniform ivec3 uFetch;                        // first instance, first vertex, vertices per repeat or 0

uniform sampler2D uField, uLight;
uniform vec3 uRule;                          // view distance, 1 if it lives under water, sink
uniform vec3 uTint;
uniform vec4 uSnow;                          // rgb of snow, w altitude of the snow line
uniform float uSnowing;
uniform int uInk;                            // 0 lit   1 survey scan   2 ink

out vec3 vColour;

void main() {
  int which = uFetch.x + (uFetch.z > 0 ? (gl_VertexID - uFetch.y) / uFetch.z : gl_InstanceID);
  vec4 instance = texelFetch(uInstances, ivec2(which & 511, which >> 9), 0);
  vec2 foot = instance.xy;
  vec2 uv = groundUV(foot);
  float altitude = textureLod(uField, uv, 0.0).r;
  vec3 light = textureLod(uLight, uv, 0.0).rgb;        // sun, sky, slope
  vec3 ground = vec3(foot.x, (altitude - 0.5) * uWorld.x, foot.y);
  float dist = distance(uEye.xyz, ground);

  // shrink to nothing at the limit of sight; ortho has no distance worth the name
  float shown = uHorizon.w > 0.5 ? 1.0 : clamp((uRule.x - dist) / (uRule.x * 0.2), 0.0, 1.0);
  // land things drown, reef things strand, while the ground or the sea is moving
  float above = ground.y - uWorld.z;
  shown *= uRule.y > 0.5 ? step(above, -0.5) : step(-0.7, above);

  float chance = fract(sin(dot(foot, vec2(12.9898, 78.233))) * 43758.5453);
  float other = fract(chance * 43.37);
  float stretch = 0.82 + 0.36 * other;
  float size = instance.z * shown;
  vec2 turn = vec2(cos(instance.w), sin(instance.w));
  mat2 spin = mat2(turn.x, turn.y, -turn.y, turn.x);

  vec3 p = aPos * vec3(size, size * stretch, size);
  vec3 normal = aNormal;
  if (aFx.x > 3.5) {                                   // turn a cut-out to the eye
    vec2 to = normalize(uEye.xz - foot + vec2(1e-3));
    spin = mat2(to.y, -to.x, to.x, to.y);
    normal = vec3(0.0, 0.55, 0.83);
  }
  p.xz = spin * p.xz;
  float gust = length(uWind.xy) * 0.0035;
  float phase = uEye.w * (1.6 + other) + chance * 6.28 + dot(foot, vec2(0.031, 0.017));
  p.xz += uWind.xy * (0.09 * (0.6 + sin(phase) * 0.55 + sin(phase * 2.7) * 0.2)) * gust * aFx.y * size * 4.0;
  p.y -= light.b * instance.z * uRule.z * shown;
  vec3 world = ground + p;

  vec3 n = vec3(normal.x, normal.y / stretch, normal.z);
  n.xz = spin * n.xz;
  n = normalize(n);

  gl_Position = project(world);
  if (uInk == 1) {
    vColour = vec3(0.10, 0.55, 0.66) * (0.35 + 0.65 * exp(-dist * 0.0022)) * (0.8 + 0.2 * n.y);
    return;
  }
  if (uInk == 2) {
    vec4 veil = airTo(world);
    vec3 ink = mix(INK, vec3(0.42, 0.37, 0.30), max(dot(n, uLamp.xyz), 0.0) * 0.6);
    vColour = mix(ink, mix(INK, PAPER, clamp(luma(veil.rgb) * 1.3, 0.0, 1.0)), veil.a);
    return;
  }

  vec3 c = aColour * uTint * (0.84 + 0.32 * chance);
  c *= 1.0 + vec3(0.10, 0.02, -0.08) * (other - 0.5);
  float snow = max(smoothstep(uSnow.w, uSnow.w + 0.09, altitude), min(uSnowing * 1.7, 1.0));
  c = mix(c, uSnow.rgb, snow * smoothstep(0.05, 0.6, n.y));
  c *= 1.0 - uWorld.w * 0.28;

  // the lightmap's sun already includes the angle to the flat ground; take it out again
  float sun = clamp(light.r / max(uLamp.y * 0.85, 0.06), 0.0, 1.0);
  float facing = max(dot(n, uLamp.xyz) * 0.8 + 0.2, 0.0);
  float sky = light.g * light.g * 0.85 + 0.15;
  // a little darker at the foot, which is all the contact shadow there is; a cut-out
  // darkens all the way down, or a wood of them is confetti
  float contact = aFx.x > 3.5 ? 0.5 + 0.6 * clamp(aPos.y, 0.0, 1.0) : 0.72 + 0.28 * clamp(aPos.y * 4.0, 0.0, 1.0);
  vec3 lit = c * (uLampColour.rgb * sun * facing + uAmbient.rgb * sky * (1.15 + 0.3 * n.y)) * contact;

  if (aFx.x > 2.5 && aFx.x < 3.5) {                                    // windows: only some floors are in
    lit = mix(lit * 0.5, aColour, smoothstep(0.05, 0.6, uSun.w) * step(0.35, fract(chance * 7.0 + aPos.y * 9.7)));
  } else if (aFx.x > 1.5 && aFx.x < 2.5) {              // aircraft warning light
    float on = step(0.55, fract(uEye.w * 0.55 + chance)) * smoothstep(0.1, 0.5, uSun.w);
    lit = mix(aColour * (0.35 + 0.3 * sun), aColour * 1.5, on);
  } else if (aFx.x > 0.5 && aFx.x < 1.5) {
    lit = mix(lit, aColour, 0.35 + 0.65 * uSun.w) * (1.0 + 0.12 * sin(phase * 0.7));
  }

  if (uRule.y > 0.5) lit = mix(lit, aColour, 0.25) * 1.35;     // reef colours, through water

  vec4 air = airTo(world);
  // glow carries further through the dark than paint does
  vColour = mix(lit, air.rgb, air.a * (aFx.x > 0.5 && aFx.x < 3.5 ? 1.0 - 0.6 * uSun.w : 1.0));
}
