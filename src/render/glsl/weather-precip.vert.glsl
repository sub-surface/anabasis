// Rain, snow and the splashes, with no memory: where a drop is follows from its
// number and the time. A drop is a line and a flake a point, because on a slow
// machine every vertex of thousands is felt. No instancing for the same reason:
// SwiftShader treats each instance as a draw of its own. The drops fill a box that
// wraps round, so walking moves you through them rather than carrying them along.

uniform sampler2D uField, uNoise;
uniform vec3 uOrigin;            // low corner of the box around the eye
uniform vec3 uBox;
uniform vec2 uDrift;             // how far the wind has carried everything, ever
uniform int uDrops;              // particles below this fall, the rest are splashes
uniform int uSnow;
uniform vec3 uTint;              // zero for natural colour

out vec2 vCorner;
out vec4 vColour;
flat out int vShape;
flat out float vGlow;

void main() {
  int which = uSnow == 1 ? gl_VertexID : gl_VertexID / 2;
  bool tip = uSnow == 0 && (gl_VertexID & 1) == 1;
  float end = tip ? 1.0 : -1.0;
  vCorner = vec2(0.0);
  vShape = 0;
  uint id = uint(which);
  vec4 h = hash4(id);
  bool diorama = uHorizon.w > 0.5;
  vec3 light = uAmbient.rgb + uLampColour.rgb * 0.45;
  vec3 air = airColour(vec3(0.0, 0.2, 1.0));
  vGlow = 0.0;

  if (which >= uDrops) {
    // a splash is born somewhere new each time round
    float t = uEye.w * (2.4 + h.x) + h.y;
    vec4 s = hash4(id * 977u + uint(t) * 7919u);
    float age = fract(t);
    vec3 p = vec3(uEye.x + (s.x - 0.5) * 70.0, 0.0, uEye.z + (s.y - 0.5) * 70.0);
    bool inland = all(lessThan(abs(p.xz), vec2(WORLD * 0.5)));
    float ground = inland ? (textureLod(uField, groundUV(p.xz), 0.0).r - 0.5) * uWorld.x : -1e4;
    p.y = max(ground, uWorld.z) + 0.15;
    float r = 0.1 + age * (ground < uWorld.z ? 0.55 : 0.35);
    // a short ripple spreading, which is all a ring is at this resolution
    p.x += end * r;
    float d = length(p - uEye.xyz);
    vColour = vec4(mix(air, vec3(0.85), 0.5) * (0.35 + light * 0.6), (1.0 - age) * 0.55 * smoothstep(40.0, 15.0, d));
    if (uTint.g > 0.0) vColour.rgb = uTint;
    gl_Position = project(p);
    return;
  }

  // two shells: a dense near one, and a wide thin one that reads as sheets far off
  bool far = !diorama && (which & 1) == 1;
  float fall = uSnow == 1 ? 4.0 + h.w * 3.0 : 48.0 + h.w * 14.0;
  vec3 box = uBox;
  vec3 origin = uOrigin;
  if (far) { box *= vec3(4.0, 2.0, 4.0); origin = uOrigin + uBox * 0.5 - box * 0.5; }
  vec3 at = h.xyz * box + vec3(uDrift.x, -uEye.w * fall, uDrift.y);
  if (uSnow == 1) {
    float s = uEye.w * (0.6 + h.w) + h.x * 40.0;
    at.xz += vec2(sin(s), cos(s * 0.8 + h.z * 6.0)) * 1.4;
  }
  vec3 p = origin + mod(at - origin, box);

  float d = length(p - uEye.xyz);
  float fade = diorama ? 1.0 : smoothstep(1.5, 5.0, d) * smoothstep(box.x * 0.5, box.x * 0.3, length(p.xz - (origin.xz + box.xz * 0.5)));
  // gusts: the wind carries bands of thicker weather across the land
  float gust = textureLod(uNoise, (p.xz - uDrift * 1.6) * 0.0045, 0.0).r;
  float storm = smoothstep(0.8, 1.0, uWind.z);
  fade *= mix(1.0, smoothstep(0.3, 0.7, gust) * 1.7, 0.25 + 0.6 * storm);

  if (uSnow == 1) {
    // soft squares, tumbling: the point stays put and the square inside it turns
    float size = diorama ? 1.6 : (0.1 + h.w * 0.1) * (far ? 2.2 : 1.0);
    vec4 c = project(p);
    float px = diorama ? max(1.0, (1.4 + h.w * 1.3) * uScreen.y / 360.0) : clamp(size * uScreen.y * 0.8 / max(c.w, 0.1), 1.6, 9.0);
    // too small to turn: a rotated square of two pixels is only a broken one
    float a = px > 3.0 ? uEye.w * (1.0 + h.z * 2.0) * (h.x < 0.5 ? -1.0 : 1.0) + h.y * 6.3 : 0.0;
    vShape = 2;
    vCorner = vec2(cos(a), sin(a));
    vColour = vec4(mix(air, vec3(0.97, 0.98, 1.0), 0.75) * (0.3 + light * 0.75), 0.9 * fade * (far ? 0.7 : 1.0));
    gl_PointSize = px > 3.0 ? px * 1.35 : px;
    gl_Position = c;
  } else {
    float len = diorama ? 0.34 : (far ? 0.07 : 0.038) * (1.0 + 0.5 * storm);
    vec3 v = vec3(uWind.x, -fall, uWind.y);
    // brighter than the air behind it: rain is only ever seen against something darker
    vColour = vec4(air * 0.75 + light * 0.38 + 0.04, fade * (diorama ? 0.45 : far ? 0.22 : 0.4) * (0.6 + 0.4 * h.w) * (1.0 + 0.35 * storm));
    gl_Position = project(tip ? p - v * len : p);
  }
  if (uTint.g > 0.0) vColour.rgb = uTint;
}
