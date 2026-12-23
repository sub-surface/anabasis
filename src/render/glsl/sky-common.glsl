// Shared by the sky and by the stars, which have to agree on where the clouds are.
// (sky.js pastes this in front of both.)

uniform sampler2D uNoise;
uniform vec2 uDrift;             // how far the wind has carried the clouds, in noise tiles

const vec3 EARTH = vec3(0.4981, 0.5479, -0.6720);   // where the author pinned it
const float EARTH_R = 0.095, MOON_R = 0.046;        // radians

/** The moon sits where its light comes from, which is opposite the sun near enough. */
vec3 moonDir() {
  return normalize(vec3(-uSun.xy, uSun.z * 0.6));
}

/** Where a ray meets a flat ceiling, in noise tiles. The offset keeps the horizon finite. */
vec2 ceiling(vec3 dir) {
  return dir.xz / (max(dir.y, 0.0) + 0.11) * 0.44 + uEye.xz * 0.0004 - uDrift;
}

/** Mip level for the ceiling: chosen by hand so both shaders see the same cloud. */
float ceilingLod(vec3 dir) {
  float h = max(dir.y, 0.0) + 0.11;
  return max(log2(180.0 * uScreen.w / (h * sqrt(h))), 0.0);
}

/** x: how opaque the cumulus is, y: how thick, z: the broad noise, for lighting. */
vec3 cumulus(vec2 uv, float lod) {
  vec2 n = textureLod(uNoise, uv, lod).rg;        // g is four times finer: detail for free
  float d = n.r * 0.68 + n.g * 0.32;
  float edge = mix(0.68, 0.34, uZenith.w);
  return vec3(smoothstep(edge, edge + 0.055, d), smoothstep(edge + 0.02, edge + 0.22, d), n.r);
}
