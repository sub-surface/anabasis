// The sea. Knows its own depth, because the ground is one texture fetch away.
//
// One source, several surfaces: liquid (sea, coral, oil), brine, lava and dust,
// with pack ice laid over whichever it is when the world freezes. water.js builds
// a program for each, with KIND and perhaps ICE and RAIN defined, because even a
// branch never taken is paid for on a slow machine. ENGRAVED turns the result to ink;
// CHARTED is the sea as a map draws it.
// Everything that has a size in the world is faded out as it approaches the size
// of a pixel, so the distance holds still.

in vec3 vPos;
flat in vec3 vParallel;
out vec4 oColour;

uniform sampler2D uField, uLight, uNoise, uMirror;
uniform vec3 uDeep, uShallow;
uniform vec4 uSurface;           // x swell   y murk   z reflection   w how frozen, 0 to 1
uniform vec3 uFlow;              // xy distance the wind has carried things   z rain

const int SEA = 0, CORAL = 1, LAVA = 2, BRINE = 3, DUST = 4, OIL = 5;

float pow4(float x) { x *= x; return x * x; }

/** 1 while a feature `size` across still spans a few pixels, 0 once it cannot. */
float resolved(float size, float foot) { return clamp(size / (foot * 3.0) - 0.34, 0.0, 1.0); }

/** A random number for a cell of the plane. */
float chance(vec2 cell) { return texelFetch(uNoise, ivec2(cell) & 255, 0).a; }

/**
 * Cells of the plane, about one unit across: x how far to the nearest border,
 * y a random number for the cell. The four cells around p are enough, because
 * the points stay near their cells' middles. `wander` sets them adrift.
 */
vec2 cells(vec2 p, float wander) {
  vec2 base = floor(p - 0.5);
  float first = 8.0, second = 8.0, id = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 cell = base + vec2(i & 1, i >> 1);
    float h = chance(cell), k = fract(h * 61.0);
    vec2 point = cell + 0.5 + (vec2(h, k) - 0.5) * 0.6 + wander * sin(uEye.w * 0.06 + vec2(k, h) * 6.3);
    float d = distance(p, point);
    if (d < first) { second = first; first = d; id = h; }
    else second = min(second, d);
  }
  return vec2(second - first, id);
}

/**
 * Circles spreading on a surface, at most one to a cell so that no neighbour has
 * to be asked: xy the slope of the ring, z its brightness.
 */
vec3 rings(vec2 p, float rate, float amount) {
  vec2 cell = floor(p);
  float h = chance(cell);
  float life = uEye.w * rate + h * 7.0;
  float age = fract(life);
  if (chance(cell + floor(life) * 17.0) > amount) return vec3(0.0);
  vec2 d = p - cell - 0.5 - (vec2(h, fract(h * 61.0)) - 0.5) * 0.4;
  float r = length(d), edge = r - age * 0.3;
  float ring = max(1.0 - abs(edge) * 16.0, 0.0) * (1.0 - age);
  return vec3(d / max(r, 1e-3) * ring * sign(edge), ring);
}

void main() {
  vec2 xz = vPos.xz;
  float t = uEye.w;
  bool diorama = uHorizon.w > 0.5;
  vec3 toEye = uEye.xyz - vPos;
  float dist = length(toEye);
  vec3 view = diorama ? vParallel : toEye / dist;
  float foot = max(max(fwidth(vPos.x), fwidth(vPos.z)), 1e-3);      // world units per pixel
  vec4 air = airTo(vPos);
#if !defined(ENGRAVED) && !defined(CHARTED)
  if (!diorama && dist > 3600.0) {       // lost in the air: nothing left to work out
    oColour = finish(air.rgb);
    return;
  }
#endif

  // beyond the world the floor is flat at altitude 0; ease into it so no square shows
  vec2 uv = groundUV(xz);
  float outside = diorama ? 0.0 : smoothstep(370.0, 400.0, max(abs(xz.x), abs(xz.y)));
  float depth = uWorld.y * uWorld.x, shore = 100.0;
  if (outside < 1.0) {
    depth = mix(max((uWorld.y - textureLod(uField, uv, 0.0).r) * uWorld.x, 0.0), depth, outside);
    // how far it is to the shore, along the ground: depth over the bed's gradient
    float up = 1.0 - textureLod(uLight, uv, 0.0).b;
    shore = mix(depth * up / max(sqrt(1.0 - up * up), 0.09), shore, outside);
  }

  vec2 along = normalize(uWind.xy + vec2(1e-4, 0.0));
  mat2 wind = mat2(along.x, -along.y, along.y, along.x);            // world -> (downwind, across)
  float gust = clamp(length(uWind.xy) / 6.0, 0.0, 4.0);
  vec2 ripple = wind * (xz - uFlow.xy * 0.35);
  float breakUp = texture(uNoise, xz * 0.021 + vec2(t * 0.006, 0.0)).g;    // about 0.5, ragged

  vec3 daylight = uAmbient.rgb * 0.8 + uLampColour.rgb * 0.35;
  vec3 c;
#ifdef CHARTED
  // waterlines, each a little fainter and further from the last, as on an old chart
  float mark = sqrt(shore + 0.6) * 0.75, wide = max(fwidth(mark), 1e-4);
  float ruled = (1.0 - smoothstep(0.5, 1.5, abs(fract(mark) - 0.5) / wide)) * smoothstep(0.5, 0.2, wide);
  vec2 grid = abs(fract(xz / 100.0 + 0.5) - 0.5) * 100.0 / foot;
  float lines = max(ruled * exp(-shore * 0.035) * (1.0 - outside) * 0.8, clamp(1.0 - min(grid.x, grid.y), 0.0, 1.0) * 0.3);
  c = mix(vec3(0.70, 0.82, 0.86), vec3(0.25, 0.40, 0.55), lines);
  if (!diorama) c = mix(c, PAPER, max(air.a, smoothstep(300.0, 2400.0, dist)));
  oColour = finish(c);
  return;
#endif
  vec2 slope = vec2(0.0);       // of the surface, in world x and z
  float alpha = 1.0;
  float gloss = 0.0;            // how much of a mirror, 0 matt
  float shine = 0.0;            // the sun or moon's own reflection
  float foam = 0.0;
  vec3 foamColour = vec3(0.85);
  float frozen = uSurface.w;
  float model = diorama ? 0.4 : 1.0;     // plates and floes a model-maker would cut

#ifdef ICE
  if (frozen > 0.99) {
    // nothing of what is under the ice shows, so do not work it out
    c = uDeep * (0.25 + daylight * 0.5);
    gloss = 0.5;
  } else
#endif
  if (KIND == LAVA) {
    // plates of crust riding on the melt, opening and closing the cracks between them
    vec2 warp = texture(uNoise, xz * 0.013).rg - 0.5;
    vec2 p = (xz - uFlow.xy * 0.06) * 0.06 * model + warp * 0.9;
    vec2 plate = cells(p, 0.14);
    float hot = exp(-depth * 0.16);                              // thin and bright over the shallows
    float grain = texture(uNoise, xz * 0.05).g;
    float width = 0.05 + hot * 0.22 + (breakUp - 0.5) * 0.14 + 0.02 * sin(t * 0.7 + plate.y * 30.0);
    float melt = 1.0 - smoothstep(width * 0.5, width, plate.x);
    float near = resolved(5.0 / model, foot);
    melt = mix(0.16 + hot * 0.45, melt, near);                   // far off, only its average
    vec3 crust = uDeep * (0.25 + 0.5 * grain + 0.2 * plate.y) + uAmbient.rgb * 0.05
      + vec3(0.25, 0.05, 0.0) * (1.0 - smoothstep(width, width * 4.0, plate.x)) * near;
    float churn = texture(uNoise, xz * 0.031 + vec2(t * 0.01, -t * 0.007)).g;
    vec3 glow = uShallow * (0.55 + churn * 0.9) + vec3(0.5, 0.35, 0.05) * max(churn + hot - 1.0, 0.0);
    c = mix(crust, glow, max(melt, hot * hot * 0.75));
    alpha = smoothstep(0.0, 0.5, depth);
    foam = smoothstep(2.6, 0.0, shore + (breakUp - 0.5) * 3.0) * 0.7;   // a soft bright lip
    foamColour = uShallow + vec3(0.2, 0.25, 0.05);

  } else if (KIND == DUST) {
    // no liquid: a mare of regolith, matt, with long soft ripples and small pocks
    vec2 warp = texture(uNoise, xz * 0.004).rg;
    float phase = dot(xz, vec2(0.55, 0.23)) + warp.x * 22.0;
    float soft = resolved(10.0, foot) * smoothstep(0.35, 0.7, warp.y);
    slope = vec2(0.92, 0.39) * cos(phase) * 0.2 * soft;
    float grain = texture(uNoise, xz * 0.09).g + texture(uNoise, xz * 0.011).r - 1.0;
    // a few old craters: the same noise twice, a step apart, lights their walls
    vec2 sunward = uLamp.xz * 0.012;
    float bowl = smoothstep(0.24, 0.14, texture(uNoise, xz * 0.0045).b);
    float wall = smoothstep(0.24, 0.14, texture(uNoise, xz * 0.0045 + sunward).b) - bowl;
    float crater = (wall * 0.55 - bowl * 0.12) * smoothstep(0.45, 0.6, warp.x) * resolved(8.0, foot);
    vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
    float lit = max(dot(n, uLamp.xyz), 0.0);
    c = mix(uDeep, uShallow, 0.25 + grain * 0.5) * (1.0 + grain * 0.3 + crater)
      * (uAmbient.rgb + uLampColour.rgb * (0.25 + lit * 0.9));
    alpha = smoothstep(0.0, 1.2, depth + (breakUp - 0.5));

  } else if (KIND == BRINE) {
    // centimetres of water on salt: the polygons show, and everything stands on its twin
    vec2 p = xz * 0.11 * model + (texture(uNoise, xz * 0.02).rg - 0.5) * 0.7;
    vec2 pan = cells(p, 0.0);
    float rim = mix(0.12, 1.0 - smoothstep(0.03, 0.1, pan.x), resolved(5.0 / model, foot));
    c = mix(uDeep * (0.88 + pan.y * 0.2), uShallow, rim * 0.8) * (0.3 + daylight * 0.9);
    slope = vec2(texture(uNoise, ripple * 0.012).g - 0.5) * uSurface.x * resolved(20.0, foot);
    alpha = smoothstep(0.0, 1.4, depth) * 0.9 + rim * 0.1;
    gloss = 0.75 - rim * 0.45;
    foam = smoothstep(2.5, 0.5, shore + (breakUp - 0.5) * 5.0);

  } else {
    // liquid: two swells across the wind, and two scales of chop stretched along it
    float swell = uSurface.x * (0.5 + 0.5 * min(gust, 2.6));
    vec4 broad = texture(uNoise, xz * 0.0045);
    vec2 noise = broad.rg - 0.5;
    vec2 q = xz - uFlow.xy * 0.5;
    vec2 second = mat2(0.81, 0.59, -0.59, 0.81) * along;
    float a = dot(q, along) * 0.13 - t * 0.9 + noise.x * 9.0;
    float b = dot(q, second) * 0.31 - t * 1.6 + noise.y * 11.0;
    slope = (along * cos(a) * 0.055 * resolved(30.0, foot) + second * cos(b) * 0.04 * resolved(14.0, foot)) * swell;
    float fine = resolved(4.0, foot), coarse = resolved(16.0, foot);
    vec2 chop = vec2(texture(uNoise, ripple * vec2(0.031, 0.013)).g - 0.5,
                     texture(uNoise, ripple.yx * vec2(0.017, 0.027) + vec2(0.37, -t * 0.014)).g - 0.5);
    slope += (chop * mat2(along.x, along.y, -along.y, along.x)) * (0.32 * fine + 0.06 * coarse) * swell;
    slope += noise * 0.07 * swell * coarse;

    float clear = exp(-depth * uSurface.y);
    c = mix(uDeep, uShallow, clear) * (0.3 + daylight);
    alpha = clamp(1.0 - clear * 0.92, 0.0, 1.0) * smoothstep(0.0, 0.25, depth);
    gloss = 1.0;

    if (KIND == CORAL) {
      // caustics, drawn where the line of sight meets the bed
      float bed = exp(-depth * 0.09) * smoothstep(0.1, 1.0, depth) * resolved(7.0, foot);
      if (bed > 0.01) {
        vec2 at = xz - view.xz / max(view.y, 0.2) * depth + slope * 9.0;
        float net = textureLod(uNoise, at * 0.011 + vec2(t * 0.011, t * 0.006), 0.0).b
                  + textureLod(uNoise, at.yx * 0.014 - vec2(t * 0.009, t * 0.012), 0.0).b;
        float light = smoothstep(0.82, 1.15, net) * bed * (uLampColour.r + uLampColour.g) * 0.7;
        c = mix(c, vec3(0.75, 1.0, 0.9), min(light * 1.4, 1.0));
        alpha = max(alpha, light * 0.8);
      }
    }

    // foam: a swash that runs up and back, and broken lines that follow it in
    float ragged = shore + (breakUp - 0.5) * 3.5;
    float lap = 0.5 + 0.5 * sin(t * 0.8 + noise.x * 14.0);
    float swash = smoothstep(0.55, 0.25, abs(ragged - 0.2 - lap * 2.0)) * step(0.4, breakUp + lap * 0.15);
    float phase = fract(ragged * 0.17 + t * 0.13 + noise.y * 2.0);
    float crest = step(phase, 0.13) * step(0.5, broad.g) * smoothstep(13.0, 4.0, shore);
    foam = mix(0.12 * smoothstep(8.0, 2.0, shore), max(swash, crest * 0.8), resolved(3.5, foot));
    foam *= clamp(uSurface.x * 3.0 - 0.35, 0.0, 1.0) * step(0.02, depth);
    // whitecaps, when it blows
    float white = smoothstep(1.6, 3.5, gust) * uSurface.x * fine;
    float cap = step(1.0 - white * 0.19, chop.x + 0.5 + 0.25 * sin(a)) * step(0.55, breakUp) * white;
    if (cap > 0.0) cap *= smoothstep(0.42, 0.56, textureLod(uNoise, ripple * vec2(0.13, 0.06), 0.0).g);     // torn, not solid
    foam = max(foam, cap);

    if (KIND == OIL) {
      // a slick: thickness swirls slowly, and colour follows thickness
      vec2 warp = texture(uNoise, xz * 0.003 + vec2(t * 0.001, -t * 0.0008)).rg - 0.5;
      vec2 swirl = texture(uNoise, xz * 0.0045 + warp * 0.9).rg;
      vec3 film = 0.5 + 0.5 * cos(6.2832 * (swirl.x * 3.0 + view.y * 0.6 + vec3(0.0, 0.33, 0.67)));
      film = mix(vec3(0.42, 0.4, 0.3), film, 0.75);
      float patchy = smoothstep(0.46, 0.66, swirl.y);
      c = mix(c, film * (0.18 + daylight * 0.45), patchy * 0.65);
      alpha = max(alpha, patchy * 0.6);
      gloss = 1.0 - patchy * 0.2;
      vec3 bubble = rings(xz * 0.22, 0.28, 0.35) * resolved(3.0, foot);
      c += vec3(0.45, 0.55, 0.15) * bubble.z * (0.4 + daylight);
      slope += bubble.xy * 0.6;
      alpha = max(alpha, bubble.z);
      foamColour = uShallow * 0.8;
      foam = smoothstep(2.0, 0.4, ragged) * smoothstep(0.35, 0.65, swirl.x);
    }
  }

#ifdef RAIN
  // two staggered fields of rings, near enough to be told apart
  float wet = KIND == LAVA || KIND == DUST ? 0.0 : uFlow.z * resolved(2.5, foot);
  if (wet > 0.0) {
    vec3 drop = rings(xz * 0.45, 1.3, wet) + rings(xz * 0.37 + vec2(17.5, 3.25), 1.1, wet);
    slope += drop.xy * 0.45;
    foam = max(foam, drop.z * 0.55);
  }
#endif

#ifdef ICE
  {
    // pack ice: pale floes, dark leads between them, fast ice against the shore
    vec2 p = (xz - uFlow.xy * 0.012) * 0.045 * model + (texture(uNoise, xz * 0.016).rg - 0.5) * 0.45;
    vec2 floe = cells(p, 0.0);
    float lead = 0.04 + 0.22 * fract(floe.y * 13.0) * (1.0 - smoothstep(2.0, 14.0, shore));
    float ice = smoothstep(lead, lead + 0.04, floe.x + (breakUp - 0.5) * 0.12);
    float near = resolved(6.0 / model, foot);
    ice = mix(0.82, ice, near);
    ice = max(ice, smoothstep(5.0, 3.0, shore + (breakUp - 0.5) * 8.0));
    ice *= smoothstep(0.0, 0.3, frozen - floe.y * 0.7);       // floe by floe
    float rime = texture(uNoise, xz * 0.037).g;
    float ridge = smoothstep(lead + 0.16, lead + 0.04, floe.x) * resolved(3.0, foot);
    vec3 white = vec3(0.66, 0.73, 0.8) * (0.9 + (floe.y - 0.5) * 0.2 * near + (rime - 0.5) * 0.45 + ridge * 0.25)
      * (uAmbient.rgb * 0.9 + uLampColour.rgb * 0.5);
    c = mix(c, white, ice);
    slope *= 1.0 - frozen * 0.85;
    alpha = mix(alpha, max(smoothstep(0.0, 1.0, depth) * 0.9, ice), frozen);
    gloss *= 1.0 - ice * 0.93;
    foam *= 1.0 - frozen;
  }
#endif

  // ---- what the surface reflects -------------------------------------------

  float rough = clamp(uFlow.z * 0.7 + (gust - 1.0) * 0.15, 0.0, 0.8);
  if (gloss > 0.0) {
    vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
    vec3 r = reflect(-view, n);
    r.y = abs(r.y);
    float fresnel = 0.03 + 0.9 * pow4(1.0 - max(dot(n, view), 0.0));
    if (diorama) fresnel = 0.1 + fresnel * 0.3;                  // poured resin, seen from above
    if (KIND == BRINE) fresnel = 0.45 + fresnel * 0.5;
    fresnel *= gloss;
    float shown = min(uSurface.z, 1.0) * (1.0 - rough * 0.6);     // of the mirror image
    vec3 sky = shown < 1.0 ? skyGlow(r) : vec3(0.0);
    if (uSurface.z > 0.0) {
      // smeared up and down more than sideways, as a ruffled surface does it
      vec2 ahead = normalize(view.xz + vec2(0.0, 1e-4));
      vec2 bend = vec2(dot(slope, vec2(ahead.y, -ahead.x)) * 0.12, dot(slope, ahead) * 0.32);
      vec2 at = gl_FragCoord.xy * uScreen.zw + clamp(bend, -0.06, 0.06);
      vec3 image = textureLod(uMirror, at, 0.0).rgb;
      sky = mix(sky, image, shown);
      fresnel = min(fresnel * max(uSurface.z, 1.0), 0.95);
    }
    c = mix(c, sky, fresnel);
    alpha = max(alpha, fresnel);

    // the glitter path: a broad lobe towards the light, broken into points
    float towards = max(dot(r, uLamp.xyz), 0.0);
    float spread = mix(260.0, 40.0, rough);
    float lobe = pow(towards, spread);
    float path = pow(towards, 24.0);
    float points = 0.0;
    if (path > 0.02)
      points = step(0.9, chance(floor(ripple * vec2(1.4, 0.7)) + floor(t * 5.0 + breakUp * 9.0) * 31.0))
        * resolved(1.6, foot);
    shine = (lobe * 1.2 + path * (points * 2.2 + 0.1)) * gloss * (1.0 - rough * 0.5)
      * (diorama ? 0.5 : 1.0);
    c += uLampColour.rgb * shine;
    alpha = max(alpha, min(shine * 2.0, 1.0));
  }

  foam = clamp(foam, 0.0, 1.0);
  bool emissive = KIND == LAVA && frozen < 0.5;
  c = mix(c, foamColour * (emissive ? vec3(1.0) : uAmbient.rgb + uLampColour.rgb * 0.55), foam * 0.8);
  alpha = max(alpha, foam * 0.85);

  if (diorama) {
    // the cut edge of the slab catches the studio light
    float bevel = step(WORLD * 0.5 - max(abs(xz.x), abs(xz.y)), 3.0);
    c = mix(c, c * 1.5 + 0.08, bevel * step(0.02, depth));
  }

  c = mix(c, air.rgb, air.a);
  if (!diorama) {
    // the plane ends and the sky carries on below the horizon in the colour of
    // the air: be exactly that colour before the far plane cuts us
    float gone = smoothstep(700.0, 3600.0, dist);
    c = mix(c, air.rgb, gone);
    alpha = max(alpha, max(gone, outside));
  }
#ifdef ENGRAVED
  // level strokes, bent a little by the waves, over whatever the bed was
  float strokes = diorama ? gl_FragCoord.y * 0.25 : levels(-view);
  // by night the plate is left black, and only what shines is cut into it
  c = engrave(luma(c) * 1.25, strokes + (slope.x + slope.y) * 4.0, uSun.w > 0.5 ? 0.5 : 0.0);
  alpha = step(0.02, depth);
#endif
  oColour = vec4(finish(c).rgb, alpha);
}
