// A lightning bolt from nothing but a seed: a straight line from cloud to ground,
// bent by noise at four scales, with a few forks leaving it. Instance 0 is the
// glow and instance 1 the white core inside it.

uniform vec3 uTop, uFoot;
uniform float uSeed, uBright;
uniform vec3 uTint;

out vec2 vCorner;
out vec4 vColour;
flat out int vShape;
flat out float vGlow;

const int TRUNK = 40, FORKS = 6, TWIG = 10;

float hash(float n) { return fract(sin(n * 12.9898 + uSeed) * 43758.5453); }

vec3 jitter(float t, float key) {
  vec3 sum = vec3(0.0);
  float n = 5.0, amp = 1.0;
  for (int o = 0; o < 4; o++) {
    float x = t * n, i = floor(x), k = key + float(o) * 61.0;
    vec3 a = vec3(hash(k + i), hash(k + i + 0.31), hash(k + i + 0.67));
    vec3 b = vec3(hash(k + i + 1.0), hash(k + i + 1.31), hash(k + i + 1.67));
    sum += (mix(a, b, x - i) - 0.5) * amp;
    n *= 2.0;
    amp *= 0.52;
  }
  return sum * vec3(1.0, 0.25, 1.0);
}

vec3 trunk(float t) {
  float reach = min(1.0, min(t * 5.0, (1.0 - t) * 7.0));
  return mix(uTop, uFoot, t) + jitter(t, 3.0) * distance(uTop, uFoot) * 0.2 * reach;
}

void main() {
  int segment = gl_VertexID / 6, corner = gl_VertexID % 6;
  // two triangles: 0 1 2, 2 1 3
  int q = corner < 3 ? corner : corner == 3 ? 2 : corner == 4 ? 1 : 3;
  vCorner = vec2(q & 1, q >> 1) * 2.0 - 1.0;

  vec3 a, b;
  float weight = 1.0;
  if (segment < TRUNK) {
    a = trunk(float(segment) / float(TRUNK));
    b = trunk(float(segment + 1) / float(TRUNK));
  } else {
    int s = segment - TRUNK, fork = s / TWIG;
    float key = 100.0 + float(fork) * 211.0;
    float from = 0.12 + 0.62 * hash(key);
    vec3 root = trunk(from);
    float turn = hash(key + 1.0) * 6.283;
    float len = distance(uTop, uFoot) * (0.14 + 0.24 * hash(key + 2.0));
    vec3 way = vec3(cos(turn) * 0.75, -0.65, sin(turn) * 0.75) * len;
    float t0 = float(s % TWIG) / float(TWIG), t1 = t0 + 1.0 / float(TWIG);
    a = root + way * t0 + jitter(t0, key + 9.0) * len * 0.35 * min(t0 * 4.0, 1.0);
    b = root + way * t1 + jitter(t1, key + 9.0) * len * 0.35 * min(t1 * 4.0, 1.0);
    weight = 0.55 * (1.0 - t0 * 0.6);
  }

  bool core = gl_InstanceID == 1;
  vec4 ca = project(a), cb = project(b);
  vShape = 0;
  vGlow = 1.0;
  vec3 colour = core ? vec3(0.92, 0.94, 1.0) : vec3(0.40, 0.42, 0.95);
  if (uTint.g > 0.0) colour = uTint;
  float seen = 1.0 - airTo(mix(a, b, 0.5)).a * 0.45;
  vColour = vec4(colour, uBright * seen * (core ? 1.0 : 0.22) * min(1.0, weight * 1.5));
  if (ca.w < 1.0 || cb.w < 1.0) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }
  vec2 dir = normalize((cb.xy / cb.w - ca.xy / ca.w) * uScreen.xy + vec2(0.0, 1e-3));
  vec4 p = vCorner.y < 0.0 ? ca : cb;
  float px = (core ? 1.3 : 7.0) * weight * max(1.0, uScreen.y / 360.0);
  p.xy += (vec2(-dir.y, dir.x) * vCorner.x + dir * vCorner.y * 0.5) * px * uScreen.zw * p.w;
  gl_Position = p;
}
