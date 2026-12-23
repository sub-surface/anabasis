// What the air is full of when it is not raining. One draw per biome: the kind picks
// the behaviour, and everything is again a function of the instance and the time.

uniform sampler2D uField;
uniform vec3 uCentre;            // a point a little ahead of the eye
uniform vec2 uDrift;
uniform int uKind;               // 1 ash and embers  2 spores  3 sand  4 pollen and fireflies  5 diamond dust  6 steam and embers
uniform int uCount;
uniform float uAmount;           // fades the lot out when real weather arrives

out vec2 vCorner;
out vec4 vColour;
flat out int vShape;
flat out float vGlow;

vec3 wrap(vec3 p, vec3 box) {
  vec3 origin = uCentre - box * 0.5;
  return origin + mod(p - origin, box);
}

/** ground or sea, whichever is on top; the sea goes on past the edge of the world */
float floorAt(vec2 xz) {
  if (any(greaterThan(abs(xz), vec2(WORLD * 0.5)))) return uWorld.z;
  return max((textureLod(uField, groundUV(xz), 0.0).r - 0.5) * uWorld.x, uWorld.z);
}

void main() {
  // two triangles a particle: corners 0 1 2, 2 1 3
  int which = gl_VertexID / 6, k = gl_VertexID % 6;
  int corner = k < 3 ? k : k == 3 ? 2 : k == 4 ? 1 : 3;
  vCorner = vec2(corner & 1, corner >> 1) * 2.0 - 1.0;
  uint id = uint(which);
  vec4 h = hash4(id);
  float t = uEye.w, night = uSun.w;
  vec3 light = uAmbient.rgb + uLampColour.rgb * 0.5;
  vec3 drift = vec3(uDrift.x, 0.0, uDrift.y);
  vec3 p = vec3(0.0), colour = vec3(1.0);
  float size = 0.1, alpha = 1.0, maxPixels = 5.0, reach = 60.0;
  vec2 stretch = vec2(0.0);      // world-space tail, for things that streak
  vShape = 0;
  vGlow = 0.0;

  if (uKind == 1) {
    bool ember = which * 4 < uCount;
    float s = t * (0.7 + h.w) + h.x * 30.0;
    vec3 v = ember ? vec3(0.0, t * (2.0 + h.w * 3.0), 0.0) : vec3(0.0, -t * (1.2 + h.w), 0.0);
    p = wrap(h.xyz * vec3(110.0, 50.0, 110.0) + drift * 0.45 + v + vec3(sin(s), 0.0, cos(s * 1.3)) * (ember ? 1.8 : 0.9),
             vec3(110.0, 50.0, 110.0));
    if (ember) {
      float flicker = 0.55 + 0.45 * sin(t * 9.0 + h.y * 40.0);
      colour = mix(vec3(1.0, 0.25, 0.03), vec3(1.0, 0.75, 0.25), flicker * h.w);
      size = 0.11; alpha = flicker; vGlow = 0.8;
    } else {
      colour = vec3(0.56, 0.50, 0.48) * (0.35 + light * 0.7);
      size = 0.09 + h.w * 0.1; alpha = 0.8;
    }
  } else if (uKind == 2) {
    float s = t * (0.25 + h.w * 0.3) + h.x * 30.0;
    p = wrap(h.xyz * vec3(100.0, 30.0, 100.0) + drift * 0.15 + vec3(sin(s), sin(s * 0.7 + h.y * 5.0), cos(s * 0.9)) * 3.0,
             vec3(100.0, 30.0, 100.0));
    float breathe = 0.6 + 0.4 * sin(t * 1.3 + h.z * 30.0);
    vec3 spore = h.w < 0.6 ? vec3(0.75, 1.0, 0.2) : vec3(1.0, 0.25, 0.7);
    colour = mix(spore * (0.25 + light * 0.45), spore, night);
    size = 0.1 + h.y * 0.14 * breathe; alpha = mix(0.6, breathe, night); vGlow = night * 0.8; vShape = 1; maxPixels = 7.0;
  } else if (uKind == 3) {
    int devil = uCount / 4;
    if (which < devil) {
      // a dust devil: a leaning, widening spiral that wanders downwind, then dies
      float life = t / 26.0, age = fract(life);
      vec4 s = hash4(uint(life) * 131u + 5u);
      vec3 foot = wrap(vec3(s.x * 180.0, 0.0, s.y * 180.0) + drift * 0.5, vec3(180.0));
      float up = h.x * h.x * 26.0;
      float radius = 0.7 + up * 0.17 + h.z * 1.2;
      float turn = h.y * 6.283 + t * (7.0 - up * 0.15);
      p = vec3(foot.x + cos(turn) * radius + sin(t * 0.7 + up * 0.12) * up * 0.12, 0.0,
               foot.z + sin(turn) * radius);
      p.y = floorAt(foot.xz) + up;
      stretch = vec2(sin(turn), -cos(turn)) * radius * 0.35;
      colour = vec3(0.86, 0.70, 0.47) * (0.25 + light * 0.6);
      size = 0.3; alpha = 0.55 * smoothstep(0.0, 0.15, age) * smoothstep(1.0, 0.75, age) * (1.0 - up / 34.0);
      reach = 320.0; maxPixels = 3.0;
    } else {
      // ribbons: grains share a path and follow each other along it
      vec4 r = hash4(uint(which / 96) * 53u + 3u);
      float along = h.x * 26.0;
      vec2 wind = normalize(uWind.xy + vec2(0.001, 0.0));
      vec2 side = vec2(-wind.y, wind.x);
      p = wrap(vec3(r.x * 90.0, 0.0, r.y * 90.0) + drift * (1.3) + vec3(wind.x, 0.0, wind.y) * (along + t * 7.0),
               vec3(90.0));
      float snake = sin(along * 0.24 - t * 3.0 + r.z * 6.0) * 1.6 + (h.y - 0.5) * h.y * 1.6;
      p.xz += side * snake;
      float ground = floorAt(p.xz);
      p.y = ground + 0.35 + h.z * h.z * 1.3 + 0.4 * sin(along * 0.4 + r.w * 6.0);
      stretch = wind * (1.2 + h.w * 2.0);
      // pale where the sun catches it, or it would vanish against the dune it came off
      colour = vec3(1.0, 0.91, 0.70) * (0.3 + light * 0.8);
      size = 0.09; alpha = 0.7 * sin(h.x * 3.14159) * step(uWorld.z + 0.05, ground); maxPixels = 2.5;
    }
  } else if (uKind == 4) {
    bool fly = (which & 1) == 0;
    float s = t * (0.3 + h.w * 0.4) + h.x * 30.0;
    vec3 wander = vec3(sin(s) + sin(s * 2.3) * 0.4, sin(s * 1.7) * 0.5, cos(s * 1.1));
    if (fly) {
      p = wrap(vec3(h.x * 90.0, 0.0, h.z * 90.0) + wander * 2.5, vec3(90.0));
      float ground = floorAt(p.xz);
      p.y = ground + 0.6 + h.y * 3.0 + wander.y;
      float blink = smoothstep(0.55, 0.9, sin(t * (1.1 + h.w) + h.y * 40.0));
      colour = vec3(0.80, 1.0, 0.25);
      // fireflies keep off the water
      size = 0.13; alpha = blink * smoothstep(0.3, 0.8, night) * step(uWorld.z + 0.05, ground);
      vGlow = 0.85; maxPixels = 4.0;
    } else {
      p = wrap(h.xyz * vec3(70.0, 24.0, 70.0) + drift * 0.25 + wander * 1.5, vec3(70.0, 24.0, 70.0));
      colour = vec3(1.0, 0.93, 0.55) * (0.35 + light * 0.6);
      size = 0.07; alpha = 0.75 * (1.0 - smoothstep(0.2, 0.6, night)); maxPixels = 3.0;
    }
  } else if (uKind == 5) {
    float s = t * 0.4 + h.x * 30.0;
    p = wrap(h.xyz * vec3(56.0, 28.0, 56.0) + drift * 0.2 + vec3(sin(s), -t * 0.35, cos(s)), vec3(56.0, 28.0, 56.0));
    // each crystal only catches the light now and then
    float glint = pow(max(sin(t * (1.5 + h.w * 2.0) + h.y * 60.0), 0.0), 8.0);
    colour = vec3(0.8, 0.9, 1.0) * (0.45 + light * 0.6) + uLampColour.rgb * 0.3;
    size = 0.06 + glint * 0.05; alpha = 0.2 + 0.8 * glint; vGlow = glint * 0.6; maxPixels = 3.0;
  } else {
    // vents sit on a fixed grid across the world; the nearest twenty-five steam
    const float CELL = 44.0;
    int vent = which / 48;
    vec2 cell = floor(uCentre.xz / CELL) + vec2(vent % 5, vent / 5) - 2.0;
    vec4 v = hash4(uint(int(cell.x) * 374761 + int(cell.y) * 668265));
    vec2 foot = (cell + 0.15 + v.xy * 0.7) * CELL;
    float base = floorAt(foot);
    bool live = v.z < 0.75 && base > uWorld.z + 0.5 && all(lessThan(abs(foot), vec2(WORLD * 0.5)));
    bool ember = h.w < 0.12;
    float age = fract(t * (0.22 + 0.08 * v.w) * (ember ? 1.6 : 1.0) + h.x);
    float spread = 0.3 + age * (2.0 + v.w);
    p = vec3(foot.x + (h.y - 0.5) * spread * 2.0 + uWind.x * age * age * 0.5,
             base + age * (ember ? 24.0 : 15.0 + v.w * 8.0),
             foot.y + (h.z - 0.5) * spread * 2.0 + uWind.y * age * age * 0.5);
    float puff = 0.75 + 0.25 * sin(t * 0.7 + v.w * 20.0);
    if (ember) {
      colour = vec3(1.0, 0.55, 0.12); size = 0.12; alpha = 1.0 - age; vGlow = 0.85;
    } else {
      colour = vec3(0.86, 0.88, 0.92) * (0.3 + light * 0.8);
      size = 0.5 + age * 2.6; alpha = 0.6 * (1.0 - age) * smoothstep(0.0, 0.08, age) * puff; vShape = 1; maxPixels = 40.0;
    }
    if (!live) alpha = 0.0;
    reach = 150.0;
  }

  float d = length(p - uEye.xyz);
  alpha *= uAmount * smoothstep(reach, reach * 0.6, d) * smoothstep(0.8, 3.0, d);
  vec4 fog = airTo(p);
  vColour = vec4(mix(colour, fog.rgb, fog.a * (1.0 - vGlow)), alpha);

  vec4 c = project(p);
  if (alpha <= 0.0 || c.w < 0.5) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }
  float px = clamp(size * uScreen.y * 0.85 / c.w, 0.75, maxPixels);
  vec4 tail = project(p - vec3(stretch.x, 0.0, stretch.y));
  if (tail.w > 0.5) {
    vec2 dir = (tail.xy / tail.w - c.xy / c.w) * uScreen.xy * 0.5;
    if (dot(dir, dir) > 1.0) {
      // a short line along the motion instead of a square
      vec2 n = normalize(vec2(-dir.y, dir.x));
      vec4 q = vCorner.y < 0.0 ? c : tail;
      q.xy += n * vCorner.x * max(px * 0.6, 0.6) * uScreen.zw * q.w;
      gl_Position = q;
      return;
    }
  }
  c.xy += vCorner * px * uScreen.zw * c.w;
  gl_Position = c;
}
