// One tiling texture of noise, drawn once at startup and shared by every shader.
//   r  fbm, 4 cells wide at its broadest    g  fbm, 16 cells wide
//   b  cellular: 0 at cell centres          a  white noise

out vec4 oNoise;
in vec2 vUV;

vec3 hash3(vec2 p, float period) {
  p = mod(p, period);
  uvec3 q = uvec3(uvec2(p) + 7u, uint(period)) * uvec3(1597334673u, 3812015801u, 2798796415u);
  uint n = q.x ^ q.y ^ q.z;
  return vec3(uvec3(n) * uvec3(1597334673u, 3812015801u, 2798796415u) >> 8) / 16777215.0;
}

float value(vec2 p, float period) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash3(i, period).x, hash3(i + vec2(1, 0), period).x, f.x),
             mix(hash3(i + vec2(0, 1), period).x, hash3(i + vec2(1, 1), period).x, f.x), f.y);
}

float fbm(vec2 uv, float period) {
  float sum = 0.0, amp = 0.5;
  for (int i = 0; i < 5; i++) {
    sum += amp * value(uv * period, period);
    period *= 2.0;
    amp *= 0.5;
  }
  return sum / 0.96875;
}

float cells(vec2 uv, float period) {
  vec2 p = uv * period, i = floor(p), f = fract(p);
  float best = 8.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 o = vec2(x, y), d = o + hash3(i + o, period).xy - f;
    best = min(best, dot(d, d));
  }
  return sqrt(best);
}

void main() {
  oNoise = vec4(fbm(vUV, 4.0), fbm(vUV + 0.37, 16.0), min(cells(vUV, 12.0), 1.0),
                hash3(floor(gl_FragCoord.xy), 4096.0).y);
}
