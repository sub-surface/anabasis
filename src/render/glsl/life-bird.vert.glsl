// Flocks without any flocking: each bird follows its flock's looping path, at its
// own place in it, with its own wobble and wingbeat. Four triangles each: two for
// the body, one a wing, hinged here.

uniform vec4 uFlock[4];          // xyz what they circle, w how wide
uniform int uPer;                // birds a flock
uniform vec4 uLook;              // rgb plumage, w wingspan
uniform vec4 uHabit;             // x speed, y flap rate, z how much of the time they glide, w looseness
uniform float uSeed;
uniform int uDrone;

out vec3 vColour;

void main() {
  int bird = gl_VertexID / 12;
  vec4 flock = uFlock[bird / uPer];
  uint seed = uint(uSeed) + uint(bird / uPer);
  vec4 f = hash4(seed * 101u + 7u), h = hash4(seed * 977u + uint(bird % uPer) * 13u);
  // the path: a loose figure about the peak, its two axes never quite in step
  float w = uHabit.x / flock.w * (f.x < 0.5 ? -1.0 : 1.0);
  float t = uEye.w * w + f.y * 6.283 - (h.x - 0.5) * 0.35 * uHabit.w;
  vec3 r = vec3(flock.w, 9.0 + f.z * 8.0, flock.w * (0.55 + 0.4 * f.w));
  vec3 k = vec3(1.0, 1.7, 1.31);
  vec3 p = flock.xyz + r * sin(k * t + vec3(0.0, f.z * 6.0, 1.57));
  vec3 way = r * k * cos(k * t + vec3(0.0, f.z * 6.0, 1.57)) * sign(w);

  vec3 ahead = normalize(way);
  vec3 right = normalize(vec3(-ahead.z, 0.0, ahead.x));
  vec3 up = cross(right, ahead);
  float s = uEye.w * (0.5 + h.w) + h.y * 30.0;
  vec3 place = (h.yzw - 0.5) * vec3(26.0, 9.0, 24.0) * uHabit.w;
  place += vec3(sin(s), sin(s * 1.3), cos(s * 0.7)) * 1.6 * uHabit.w;
  p += right * place.x + up * place.y + ahead * place.z;

  // wings beat in bouts; between them they are held a little raised
  float bout = smoothstep(uHabit.z * 2.0 - 1.0 - 0.2, uHabit.z * 2.0 - 1.0 + 0.2, sin(uEye.w * (0.4 + h.x * 0.3) + h.z * 20.0));
  float wing = mix(0.16, sin(uEye.w * uHabit.y * (0.85 + 0.3 * h.w) + h.x * 30.0) * 0.85, bout);

  bool diorama = uHorizon.w > 0.5;
  float span = uLook.w * (0.85 + 0.3 * h.z) * (diorama ? 2.8 : 1.0);
  // a silhouette under a few pixels is a speck of dirt: let far birds be a little too big
  float rows = uScreen.y * 0.5 * length(vec3(uViewProj[0][1], uViewProj[1][1], uViewProj[2][1]));
  if (!diorama) span *= clamp(9.0 * (uViewProj * vec4(p, 1.0)).w / (rows * span), 1.0, 2.8);
  int v = gl_VertexID % 12;
  vec3 l;                        // right, up, ahead, in wingspans
  if (v < 6) {
    vec3 body[4] = vec3[4](vec3(0.0, 0.0, 0.34), vec3(-0.07, 0.0, 0.0), vec3(0.07, 0.0, 0.0), vec3(0.0, 0.0, -0.30));
    int order[6] = int[6](0, 1, 2, 2, 1, 3);
    l = body[order[v]];
  } else {
    float side = v < 9 ? -1.0 : 1.0;
    int c = (v - 6) % 3;
    if (c == 0) l = vec3(side * 0.04, 0.0, 0.14);
    else if (c == 1) l = vec3(side * 0.04, 0.0, -0.08);
    else l = vec3(side * cos(wing) * 0.5, sin(wing) * 0.5, -0.11);
  }
  vec3 colour = uLook.rgb;
  // pale birds have dark wingtips, which is all that shows of them against a bright sky
  if (colour.g > 0.5 && v >= 6 && (v - 6) % 3 == 2) colour *= 0.15;
  if (uDrone == 1) {
    // a flat cross of rotors round a square body, and one lamp that blinks
    if (v >= 6) {
      float side = v < 9 ? -1.0 : 1.0;
      int c = (v - 6) % 3;
      l = c == 0 ? vec3(side * 0.5, 0.05, 0.22) : c == 1 ? vec3(side * 0.5, 0.05, -0.22) : vec3(-side * 0.08, 0.0, 0.0);
    } else {
      l *= vec3(2.6, 1.0, 0.7);
      l.y -= 0.06;
    }
  }
  vec3 world = p + (right * l.x + up * l.y + ahead * l.z) * span;
  vec4 air = airTo(world);
  // silhouettes: lit only a little, so they stay dark against the sky
  colour *= 0.35 + uAmbient.rgb * 0.7 + uLampColour.rgb * 0.45;
  vColour = mix(colour, air.rgb, air.a);
  gl_Position = project(world);
  if (uDrone == 1 && v < 6 && fract(uEye.w * 0.8 + h.x) < 0.16) vColour = vec3(1.0, 0.2, 0.12);
}
