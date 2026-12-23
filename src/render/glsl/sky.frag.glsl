// The sky, drawn after the ground so it only pays for the pixels it owns.
// Painted back to front: air, things beyond the air, weather, then the haze the
// ground also fades into, so that the two meet without a seam.
//
// sky.js builds this once for each: BACKDROP (diorama, scan and map), AIRLESS (the
// moon), NIGHT, and plain day; and the last three again ENGRAVED if ever asked to. Branching on a uniform is free enough on a GPU, but a
// software rasteriser pays for both sides, and a clear noon should not buy aurora.

in vec2 vUV;
out vec4 oColour;

#ifdef BACKDROP

uniform int uSheet;              // 0 a studio   1 nothing at all, for the scan   2 blank paper

void main() {
  if (uSheet == 1) { oColour = finish(vec3(0.0, 0.012, 0.03)); return; }
  if (uSheet == 2) { oColour = finish(PAPER); return; }
  vec2 ndc = vUV * 2.0 - 1.0;            // no horizon in the diorama: a studio backdrop
  oColour = finish(mix(uFog.rgb, uZenith.rgb, vUV.y * 0.6) * (1.0 - 0.25 * dot(ndc, ndc) * 0.5));
}

#else

#if defined(NIGHT) || defined(AIRLESS)
#define STARRY
#endif

uniform mat3 uCelestial;         // star space -> world space, turning with the hour
uniform vec3 uPhase;             // direction of the light on the moon's face, as seen
uniform vec4 uMeteor;            // xyz head of a shooting star, w brightness
uniform vec3 uTail;              // where its trail ends
uniform float uAurora, uRainbow; // 0 to 1
// worked out once a frame by sky.js, not once a pixel
uniform vec4 uDisc;              // rgb of the sun's face, w its radius: both change as it sinks
uniform float uGolden;           // 1 at sunrise and sunset
uniform float uRisen;            // 0 once the sun has set

/** Where `dir` falls on a disc of angular radius r facing us at `at`, in units of r. */
vec2 onDisc(vec3 dir, vec3 at, float r) {
  vec3 right = normalize(cross(at, vec3(0, 1, 0)));
  return vec2(dot(dir, right), dot(dir, cross(right, at))) / r;
}

#ifdef STARRY
vec3 milkyWay(vec3 dir) {
  vec3 d = dir * uCelestial;                       // the transpose: world -> stars
  float off = dot(d, GALAXY);
  float band = exp(-off * off * 24.0);
  if (band < 0.04) return vec3(0.0);
  vec3 a = normalize(cross(GALAXY, vec3(0, 0, 1)));
  float along = atan(dot(d, cross(GALAXY, a)), dot(d, a)) / (2.0 * PI);
  vec4 n = textureLod(uNoise, vec2(along * 5.0, off * 1.3), 0.0);
  float cloud = smoothstep(0.34, 0.72, n.r * 0.6 + n.g * 0.4);
  float lane = smoothstep(0.09, 0.0, abs(off + (n.r - 0.5) * 0.22));    // the dust rift
  return vec3(0.085, 0.095, 0.150) * band * (0.25 + cloud) * (1.0 - 0.6 * lane);
}

#endif

#ifdef NIGHT

vec3 aurora(vec3 dir) {
  float az = atan(dir.x, -dir.z);                  // 0 is north; the wrap is out of sight
  float north = 1.0 - smoothstep(1.7, 2.9, abs(az));
  float t = uEye.w;
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 2; i++) {
    float k = float(i);
    float fold = textureLod(uNoise, vec2(az * 0.19 + k * 0.37 + t * 0.0021, k * 0.5 + t * 0.0017), 1.0).r;
    float h = dir.y - (0.13 + k * 0.13 + (fold - 0.5) * 0.8);
    if (h < -0.02) continue;
    float ray = textureLod(uNoise, vec2(az * 0.7 + fold * 1.3 + t * (0.004 - k * 0.007), 0.13 + k * 0.5), 0.0).g;
    float curtain = smoothstep(-0.02, 0.012, h) * exp(-max(h, 0.0) * (9.0 - 3.0 * k));
    vec3 hue = mix(vec3(0.10, 0.50, 0.30), vec3(0.28, 0.12, 0.44), smoothstep(0.0, 0.20, h));
    sum += hue * curtain * (0.20 + 1.1 * smoothstep(0.34, 0.70, ray)) * (1.0 - 0.35 * k);
  }
  return sum * 0.85 * north * uAurora;
}

vec3 moon(vec3 c, vec3 dir, float px) {
  vec3 at = moonDir();
  float away = length(dir - at);
  c += vec3(0.20, 0.25, 0.38) * exp(-away * 17.0) * 0.55 * uSun.w;
  if (away > MOON_R + px || at.y < -0.06) return c;
  vec2 q = onDisc(dir, at, MOON_R);
  float z = sqrt(max(1.0 - dot(q, q), 0.0));
  vec4 n = textureLod(uNoise, q * 0.23 + vec2(0.18, 0.62), 0.0);    // one fetch: maria in r, craters in b
  float face = 0.92 - 0.40 * smoothstep(0.43, 0.55, n.r);            // maria
  face -= 0.15 * smoothstep(0.30, 0.16, n.b);                        // crater floors
  face += 0.14 * smoothstep(0.07, 0.0, abs(n.b - 0.36));             // and their rims
  float lit = smoothstep(-0.06, 0.22, dot(vec3(q, z), uPhase));
  vec3 rock = vec3(0.92, 0.93, 0.95) * face * (0.82 + 0.18 * z);
  vec3 col = mix(c + rock * 0.07, rock, lit);                        // earthshine
  return mix(c, col, smoothstep(MOON_R + px, MOON_R - px, away) * smoothstep(0.1, 0.6, uSun.w));
}

#endif

#ifdef AIRLESS

vec3 earth(vec3 c, vec3 dir, float px) {
  float away = length(dir - EARTH);
  if (away > EARTH_R * 2.0) return c;
  vec2 q = onDisc(dir, EARTH, EARTH_R);
  float r2 = dot(q, q), z = sqrt(max(1.0 - r2, 0.0));
  vec3 right = normalize(cross(EARTH, vec3(0, 1, 0)));
  vec3 n = right * q.x + cross(right, EARTH) * q.y - EARTH * z;      // surface normal, world space
  float light = dot(n, uSun.xyz);
  float day = smoothstep(-0.12, 0.28, light);
  float halo = exp(-max(away / EARTH_R - 1.0, 0.0) * 11.0);
  c += vec3(0.10, 0.24, 0.55) * halo * 0.6 * smoothstep(-0.5, 0.4, light);
  float cover = smoothstep(EARTH_R + px, EARTH_R - px, away);
  if (cover == 0.0) return c;
  float lon = atan(q.x, z) / (2.0 * PI) + uEye.w * 0.0016;           // it does turn
  vec4 map = textureLod(uNoise, vec2(lon * 2.0, q.y * 0.47 + 0.21), 0.0);
  vec4 wx = textureLod(uNoise, vec2(lon * 2.0 - uEye.w * 0.0011 + map.r * 0.35, q.y * 1.25 + map.r * 0.6), 0.0);
  float land = smoothstep(0.52, 0.55, map.r * 0.8 + map.g * 0.2);
  vec3 ground = mix(vec3(0.16, 0.33, 0.14), vec3(0.52, 0.40, 0.22), smoothstep(0.42, 0.62, map.g));
  vec3 surf = mix(vec3(0.04, 0.15, 0.42), ground, land);
  surf = mix(surf, vec3(0.86, 0.90, 0.94), smoothstep(0.78, 0.86, abs(q.y) + map.g * 0.12));   // caps
  surf = mix(surf, vec3(0.93), smoothstep(0.46, 0.70, wx.r * 0.55 + wx.g * 0.45) * 0.92);
  vec3 col = surf * (0.05 + day * (0.55 + 0.6 * max(light, 0.0)));
  col += vec3(0.30, 0.10, 0.02) * exp(-light * light * 220.0) * 0.28;  // sunset along the terminator
  col += vec3(0.16, 0.38, 0.85) * (1.0 - z) * (1.0 - z) * day;       // air seen edge on
  return mix(c, col, cover);
}

#endif

void main() {
  vec2 ndc = vUV * 2.0 - 1.0;
  // not divided by w: the reflection's oblique projection can put the far plane behind the eye
  vec4 far = uInverse * vec4(ndc, 1.0, 1.0);
  vec3 dir = normalize(far.xyz - uEye.xyz * far.w);
  float px = 0.6 * length(fwidth(dir));
  float up = max(dir.y, 0.0);

#ifdef AIRLESS
  // no air: black straight down to a thin line of glare
  vec3 c = mix(uHorizon.rgb, uZenith.rgb, 1.0 - exp(-up * 9.0)) * 0.55;
  const float starry = 1.0, toward = 0.0;
#else
  vec3 c = mix(skyGlow(dir), uFog.rgb * 0.92, uWind.z * 0.8);     // no blue behind the rain
  vec2 flat_ = normalize(dir.xz + 1e-5), sunward = normalize(uSun.xz + 1e-5);
  float toward = dot(flat_, sunward) * 0.5 + 0.5;
  // the belt of colour along the horizon at sunrise and sunset, and its violet echo opposite
  c = mix(c, mix(vec3(0.42, 0.28, 0.52), vec3(0.98, 0.45, 0.16), toward * toward),
          uGolden * exp(-up * 5.5) * (0.30 + 0.55 * toward * toward * toward));
#endif

#ifdef STARRY
#ifdef NIGHT
  float starry = smoothstep(0.40, 0.95, uSun.w);
#endif
  if (starry > 0.0 && dir.y > 0.0) c += milkyWay(dir) * starry;
  if (uMeteor.w > 0.0) {
    vec3 ab = uMeteor.xyz - uTail;
    float along = clamp(dot(dir - uTail, ab) / dot(ab, ab), 0.0, 1.0);
    float d = length(dir - uTail - ab * along);
    c += vec3(0.85, 0.90, 1.0) * uMeteor.w * along * smoothstep(px * 2.2, 0.0, d);
  }
#endif
#ifdef NIGHT
  if (uAurora > 0.0 && dir.y > 0.02) c += aurora(dir);
#endif

  float away = length(dir - uSun.xyz);
  float disc = smoothstep(uDisc.w + px, uDisc.w - px, away) * uRisen;
  vec3 corona = min(uDisc.rgb, 1.3) * (exp(-away * 24.0) * 0.34 + exp(-away * 6.0) * 0.10) * uRisen;
  c = mix(c, uDisc.rgb, disc);

#ifdef AIRLESS
  c = earth(c, dir, px);
  c += corona;
  c = mix(c, airColour(dir), exp(-up * 26.0));
#else
#ifdef NIGHT
  c = moon(c, dir, px);
#endif

  float veil = 0.0;                        // how much cloud is in front of the sun's side of things
  if (dir.y > 0.0) {
    float storm = uWind.z;
    vec2 uv = ceiling(dir);
    float lod = ceilingLod(dir);
    vec3 glow = mix(vec3(0.82, 0.34, 0.48), vec3(1.10, 0.55, 0.18), toward * toward);

    vec3 k = cumulus(uv, lod);

    // high streaks, combed out of true by the cumulus noise; the last thing to lose the sun
    // uDrift wraps at 1, so it may only be added back in whole multiples: skew the still ceiling
    vec2 still = uv + uDrift;
    vec2 comb = vec2(still.x * 0.62 + still.y * 0.30, still.y * 1.75 - still.x * 0.70) + k.z * 0.24 - uDrift * vec2(1.0, 2.0);
    float wisp = textureLod(uNoise, comb, lod).g;
    wisp = smoothstep(0.54, 0.86, wisp) * smoothstep(0.02, 0.28, dir.y) * (1.0 - storm)
         * smoothstep(0.05, 0.2, uZenith.w) * 0.50;
    vec3 high = uFog.rgb * 0.6 + uLampColour.rgb * 0.45 + 0.06 * (1.0 - uSun.w);
    c = mix(c, mix(high, glow, uGolden * (0.40 + 0.45 * toward)), wisp);

    // thinner by night, or small clouds read as holes punched in the stars
    float alpha = k.x * smoothstep(0.005, 0.14, dir.y) * (1.0 - 0.3 * uSun.w * (1.0 - storm));
    if (alpha > 0.0) {
      // one step towards the light: less cloud that way means this face is lit
      float beyond = textureLod(uNoise, uv + uLamp.xz * 0.035, lod).r;
      float lit = floor(clamp((k.z - beyond) * 7.0 + 0.5, 0.0, 1.0) * 3.0 + 0.5) / 3.0;
      float thick = floor(k.y * 4.0 + 0.5) / 4.0;
      vec3 bright = uFog.rgb * 0.62 + uLampColour.rgb * 0.52 + 0.07 * (1.0 - uSun.w);
      vec3 shade = mix(uFog.rgb, uZenith.rgb, 0.5) * 0.80;
      vec3 body = mix(bright, shade, thick * 0.85) + uLampColour.rgb * (lit - 0.5) * 0.34;
      vec3 fire = mix(glow * (0.55 + 0.55 * lit), vec3(0.34, 0.17, 0.33), thick * (0.85 - 0.5 * toward));
      body = mix(body, fire, uGolden * (0.55 + 0.40 * toward));
      vec3 slate = uFog.rgb * (0.86 - 0.46 * thick + 0.16 * lit);
      body = mix(body, slate, smoothstep(0.0, 0.8, storm));
      float near = max(dot(dir, uLamp.xyz), 0.0);
      float n2 = near * near, n8 = n2 * n2 * n2 * n2;
      body += uLampColour.rgb * (1.0 - thick) * (n8 * n8 * 0.9 + n8 * 0.25) * (1.0 - storm);
      c = mix(c, body, alpha * (0.78 + 0.22 * k.y));
    }
    veil = max(alpha * (0.6 + 0.4 * k.y), wisp * 0.4);
  }
  c += corona * (1.0 - 0.75 * veil);

  // a bow 42 degrees round the point opposite the sun, red outside
  if (uRainbow > 0.0) {
    float band = (0.768 + dot(dir, uSun.xyz)) / 0.040;      // 0 at the violet edge, 1 at the red
    if (band > 0.0 && band < 1.0) {
      vec3 hue = clamp(abs(fract((1.0 - band) * 0.75 + vec3(0.0, 0.667, 0.333)) * 6.0 - 3.0) - 1.0, 0.0, 1.0);
      c += hue * sin(band * PI) * 0.13 * uRainbow;
    }
  }

  c = mix(c, airColour(dir), exp(-up * mix(16.0, 3.0, clamp(uFog.w * 1.4, 0.0, 1.0))));
#endif
#ifdef ENGRAVED
  // ruled level, a few pixels apart; the clouds are where the engraver lifted the tool
  c = engrave(luma(c) * 1.12, levels(dir), 0.5);
#endif
  oColour = finish(c);
}

#endif
