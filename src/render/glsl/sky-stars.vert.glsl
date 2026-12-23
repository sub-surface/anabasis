// Stars are points on a dome, not noise in a pixel shader: a point lands on
// whole pixels, so it cannot swim or boil as the camera turns. No buffers; every
// star is a function of its index. The first few are the constellations.

uniform mat3 uCelestial;
uniform int uAirless;            // 1 on the moon: stars at noon, no weather, the Earth up
out vec3 vLight;

const int FIGURES = 19;
// xy offset from the figure's centre in radians, z which figure
const vec3 SHAPE[FIGURES] = vec3[](
  // the ladle
  vec3(-0.21, 0.05, 0), vec3(-0.13, 0.07, 0), vec3(-0.06, 0.05, 0), vec3(0.00, 0.01, 0),
  vec3(0.02, -0.06, 0), vec3(0.11, -0.07, 0), vec3(0.12, 0.01, 0),
  // the hunter
  vec3(-0.09, 0.13, 1), vec3(0.08, 0.15, 1), vec3(-0.033, -0.012, 1), vec3(0.000, 0.000, 1),
  vec3(0.034, 0.012, 1), vec3(-0.07, -0.15, 1), vec3(0.09, -0.13, 1),
  // the crown
  vec3(-0.14, 0.04, 2), vec3(-0.07, -0.04, 2), vec3(0.00, 0.02, 2), vec3(0.07, -0.05, 2), vec3(0.14, 0.03, 2));
const vec3 CENTRE[3] = vec3[](vec3(0.25, 0.55, -0.80), vec3(-0.75, 0.20, -0.62), vec3(0.45, -0.25, -0.86));

float hash(uint n) {
  n = (n ^ 61u ^ (n >> 16)) * 9u;
  n = (n ^ (n >> 4)) * 0x27d4eb2du;
  return float(n ^ (n >> 15)) / 4294967295.0;
}

void main() {
  uint id = uint(gl_VertexID) * 3u + 1u;
  float h1 = hash(id), h2 = hash(id + 1u), h3 = hash(id + 2u);
  float z = h1 * 2.0 - 1.0, phi = h2 * 2.0 * PI;
  vec3 d = vec3(sqrt(1.0 - z * z) * vec2(cos(phi), sin(phi)), z);
  if (gl_VertexID % 3 == 0) d = normalize(d - GALAXY * dot(d, GALAXY) * 0.82);   // crowd the Milky Way
  float magnitude = pow(h3, 7.0);
  float bright = 0.13 + 0.85 * magnitude;
  float size = magnitude > 0.55 ? 2.0 : 1.0;
  if (gl_VertexID < FIGURES) {
    vec3 s = SHAPE[gl_VertexID], at = normalize(CENTRE[int(s.z)]);
    vec3 right = normalize(cross(at, vec3(0, 1, 0)));
    d = normalize(at + right * s.x + cross(right, at) * s.y);
    bright = 0.72 + 0.28 * h3;
    size = 2.0;
  }
  vec3 dir = uCelestial * d;

  float air = uAirless == 1 ? 0.0 : 1.0;
  float starry = uAirless == 1 ? 1.0 : smoothstep(0.40, 0.95, uSun.w);
  float thinning = uAirless == 1 ? 26.0 : mix(16.0, 3.0, clamp(uFog.w * 1.4, 0.0, 1.0));
  float seen = starry * (1.0 - exp(-max(dir.y, 0.0) * thinning));
  seen *= 1.0 - air * 0.22 * (1.0 + 0.8 * exp(-max(dir.y, 0.0) * 5.0)) * (0.5 + 0.5 * sin(uEye.w * (1.3 + 2.5 * h2) + h1 * 60.0));
  // nothing behind a disc shines through it
  if (uAirless == 1) {
    if (length(dir - EARTH) < EARTH_R * 1.25) seen = 0.0;
  } else if (length(dir - moonDir()) < MOON_R * 1.15) {
    seen = 0.0;
  } else if (dir.y > 0.0) {
    seen *= 1.0 - cumulus(ceiling(dir), ceilingLod(dir)).x * smoothstep(0.005, 0.14, dir.y);
  }

  vec3 tint = h2 < 0.5 ? mix(vec3(0.66, 0.77, 1.0), vec3(1.0), h2 * 2.0)
                       : mix(vec3(1.0), vec3(1.0, 0.76, 0.52), pow(h2 * 2.0 - 1.0, 2.0));
  vLight = tint * bright * seen;
  if (dir.y <= 0.0 || seen < 0.05) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);          // clipped away
    return;
  }
  vec4 p = uViewProj * vec4(dir, 0.0);               // a point at infinity
  gl_Position = vec4(p.xy, p.w * 0.999999, p.w);     // behind all ground
  gl_PointSize = size * max(floor(uScreen.y / 400.0 + 0.5), 1.0);
}
