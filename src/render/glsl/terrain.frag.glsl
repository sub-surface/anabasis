// Shading for the ground: a lightmap, a colour ramp and some noise. Every term is a
// texture fetch; the expensive thinking happened when those textures were baked.
// No `discard` in here, ever: it would cost the whole scene its early depth test.
//
// terrain.js builds this for what is wanted and nothing else, by defining
//   STYLE  0 solid   1 scan   2 contour map   3 engraving   4 the photograph
//   GLOW   0 none    1 lit windows   2 fire in the gullies   3 rim light
//   GLITCH, SKIRT    if there is any; if these are the cut faces of the world

in vec3 vPos;
in vec4 vAir;
out vec4 oColour;

uniform sampler2D uLight, uSkin, uRamp, uNoise, uField;
uniform vec4 uGround;            // surface detail, photo ecology, photo residue, glitch
uniform vec3 uGlow;              // emissive colour

/** 1 on a line every `every` units of x, `width` pixels wide at any distance. */
float line(float x, float every, float width) {
  float d = abs(fract(x / every + 0.5) - 0.5) * every;
  return 1.0 - smoothstep(width - 0.5, width + 0.5, d / max(fwidth(x), 1e-4));
}

/** Noise as an unfiltered texture: square texels, half a unit across, mipmapped with distance. */
vec4 texels(vec2 p, float scale) {
  vec2 uv = p * scale;
  return textureGrad(uNoise, (floor(p * 2.0) + 0.5) * 0.5 * scale, dFdx(uv), dFdy(uv));
}

vec3 strata(vec3 p) {
  float depth = p.y + texture(uNoise, vec2(p.x + p.z, p.y * 2.0) * 0.0015).r * 60.0;
  float band = texture(uNoise, vec2(0.13, depth * 0.011)).g;
  vec3 rock = mix(texture(uRamp, vec2(band, 0.9)).rgb, texture(uRamp, vec2(band, 0.05)).rgb, 0.45);
  return rock * (0.62 + 0.5 * texture(uNoise, vec2((p.x + p.z) * 0.01, depth * 0.05)).g);
}

void main() {
  vec2 uv = groundUV(vPos.xz);
  float altitude = vPos.y / uWorld.x + 0.5;
  vec3 c;

#ifdef SKIRT
  float ground = texture(uField, uv).r;
  c = altitude > ground + 0.002 ? texture(uRamp, vec2(uWorld.y * 0.5, 0.0)).rgb * vec3(0.35, 0.55, 0.65)
                                : strata(vPos);
  c *= uAmbient.rgb + uLampColour.rgb * (abs(uLamp.x) > abs(uLamp.z) ? 0.35 : 0.5);
#if STYLE == 3
  c = engrave(luma(c) + 0.15, vPos.y / 4.0, (vPos.x + vPos.z + vPos.y) / 8.0);
#elif STYLE == 2
  c = mix(PAPER * 0.86, c, 0.35);
#endif
  oColour = finish(mix(c, vAir.rgb, vAir.a));

#else
  vec4 light = texture(uLight, uv);
  float sun = light.r, sky = light.g;

#if STYLE == 1                                            // holographic survey scan
  float grid = max(line(vPos.x, 8.0, 0.6), line(vPos.z, 8.0, 0.6));
  float contour = line(vPos.y, 12.0, 0.8);
  float sweep = pow(fract(length(vPos.xz) * 0.0022 - uEye.w * 0.12), 24.0);
  float fade = exp(-length(vPos - uEye.xyz) * 0.0022);
  vec3 beam = mix(vec3(0.16, 0.85, 1.0), vec3(1.0, 0.45, 0.2), smoothstep(0.55, 0.95, altitude));
  c = vec3(0.0, 0.015, 0.03) + beam * ((grid * 0.45 + contour * 0.9) * fade + sweep * 0.6 + sun * 0.07);
  c *= 0.88 + 0.12 * sin(gl_FragCoord.y * 1.57);
  oColour = finish(c);

#else
  // two scales of grain on the flat, and grain smeared into bedding planes on cliffs
  vec4 broad = texture(uNoise, vPos.xz * 0.0045);
  vec4 fine = texels(vPos.xz, 0.021);
  // the beds are tilted and buckled, or every slope in the world lines up into plaid
  vec2 bed = vec2((vPos.x + vPos.z) * 0.06, vPos.y + vPos.x * 0.12 - vPos.z * 0.07 + broad.g * 26.0);
  float bedding = texels(bed, 0.019).g;
  float steep = smoothstep(0.32, 0.6, light.b);
  float grain = (mix(fine.g * 0.65 + fine.r * 0.35, bedding, steep) - 0.5) * 1.9;
  float drift = broad.r - 0.5;
  float detail = uGround.x;

#if STYLE == 2                                            // a survey sheet, draped
  vec3 paper = mix(vec3(0.90, 0.87, 0.76), vec3(0.80, 0.84, 0.68), smoothstep(0.75, 0.35, altitude));
  paper = mix(paper, vec3(0.70, 0.82, 0.86), step(altitude, uWorld.y));
  paper *= 0.80 + 0.22 * sun + 0.06 * grain;
  float minor = line(vPos.y - uWorld.z, 6.0, 0.35), major = line(vPos.y - uWorld.z, 30.0, 0.9);
  c = mix(paper, vec3(0.52, 0.30, 0.16), max(minor * 0.45, major * 0.85));
  c = mix(c, vec3(0.25, 0.40, 0.55), max(line(vPos.x, 100.0, 0.4), line(vPos.z, 100.0, 0.4)) * 0.35);
  oColour = finish(mix(c, PAPER, vAir.a));

#else
  // the noise moves the boundaries between kinds of ground, instead of tinting them
  vec4 ground = texture(uRamp, vec2(altitude + (grain * 0.10 + drift * 0.09) * detail,
                                    light.b + (grain * 0.22 + drift * 0.10) * detail));
  vec3 lit = uLampColour.rgb * sun + uAmbient.rgb * (sky * sky * 0.85 + 0.15);

#if STYLE == 3                                            // an engraving, air and all
  float tone = luma(lit) * (0.55 + 0.45 * ground.a + 0.25 * grain) + ground.a * 0.15;
  tone = mix(tone, luma(vAir.rgb), vAir.a);
  float gap = ruling(vPos);
  oColour = finish(engrave(tone, vPos.y / gap + grain * 0.35, (vPos.x + vPos.z) / (gap * 2.0) + grain * 0.35));

#else
  vec4 skin = texture(uSkin, uv);
  vec3 photo = skin.rgb;
#if STYLE == 4                                            // the machine remembers
  c = photo * (0.45 + 0.75 * luma(lit));
#else
  c = ground.rgb * (1.0 + (grain * 1.05 + drift * 0.35) * detail);
  c *= 1.0 + (light.a - 0.5) * 0.9;                       // worn ridges catch light, hollows hold dirt

  // the photograph leaks back in: its greens as moisture, its luminance as residue
  float moist = clamp((photo.g - max(photo.r, photo.b)) * 3.0, 0.0, 1.0) * uGround.y * (1.0 - ground.a);
  c = mix(c, vec3(0.25, 0.37, 0.19), moist * 0.55);
  c *= mix(1.0, 0.62 + luma(photo) * 0.8, uGround.z);

  // water leaves its mark where it has run, and rain darkens everything
  float wear = skin.a * step(uWorld.y, altitude);
  c *= 1.0 - wear * 0.32 * (1.0 - ground.a * 0.7);
  c *= 1.0 - uWorld.w * 0.28 * (1.0 - ground.a);

#ifdef GLITCH                                             // datamosh: blocks swap channels
  vec2 block = floor(vec2(vPos.x * 0.05, vPos.z * 0.08 + uEye.w * 0.5));
  vec4 r = texture(uNoise, block * 0.0137);
  if (fract(r.a * 7.0 + r.g * 3.0) < uGround.w) c = c.gbr + (r.r - 0.5) * 0.4;
#endif

  c *= lit;
  c += uLampColour.rgb * ground.a * max(sun - 0.6, 0.0) * 0.35;                // snow glare

#if GLOW == 1                                             // windows, on the built and level parts
  bool wall = light.b > 0.35;                             // windows there, street lamps here
  vec2 street = wall ? vec2(vPos.x + vPos.z, vPos.y) * 0.5 : vPos.xz * 0.35;
  vec2 pane = step(wall ? 0.4 : 0.75, fract(street));
  float lamp = step(wall ? 0.80 : 0.86, textureLod(uNoise, (floor(street) + 0.5) / 256.0, 0.0).a) * pane.x * pane.y;
  c += uGlow * lamp * (0.12 + 0.75 * uSun.w) * step(uWorld.y + 0.01, altitude);
#elif GLOW == 2                                           // the gullies run hot
  float heat = wear * (0.7 + 0.3 * sin(uEye.w * 0.7 + broad.r * 20.0));
  float crack = smoothstep(0.42, 0.75, heat + (fine.b - 0.5) * 0.35);
  c = mix(c, uGlow * (0.6 + crack), crack * 0.9);
#elif GLOW == 3                                           // slopes fluoresce
  c += uGlow * smoothstep(0.2, 0.7, light.b) * (0.10 + 0.22 * uSun.w) * (0.6 + 0.8 * fine.r);
#endif
#endif
  oColour = finish(mix(c, vAir.rgb, vAir.a));
#endif
#endif
#endif
#endif
}
