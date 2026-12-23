// Once in a long while something very large comes up for air. A humped back rolls
// forward out of the sea, blows, shows its tail and goes. Whatever is below the
// waterline is hidden by the water, which has already written its depth.

uniform vec4 uWhale;             // xyz at sea level, w seconds since it surfaced
uniform float uHeading;

out vec3 vColour;

const int ALONG = 10, ROUND = 7;
const int BACK = ALONG * ROUND * 6, FLUKE = 6;

vec3 back(int i, int j, float age) {
  float u = float(i) / float(ALONG);                   // tail 0 to head 1
  float a = float(j) / float(ROUND) * 3.14159;
  float girth = sin(3.14159 * pow(u, 0.75)) * 0.92 + 0.08;
  float x = (u - 0.5) * 20.0;
  // the roll: the head shows first, then the arch travels back towards the tail
  float crest = 0.9 - age * 0.2;
  float lift = -3.6 + 4.4 * sin(clamp(age / 5.0, 0.0, 1.0) * 3.14159) - (u - crest) * (u - crest) * 6.0;
  float fin = smoothstep(0.1, 0.0, abs(u - 0.36)) * step(abs(a - 1.5708), 0.3) * 1.2;
  return vec3(cos(a) * girth * 2.7, lift + sin(a) * girth * 2.4 + fin, x + age * 1.6);
}

void main() {
  float age = uWhale.w;
  int v = gl_VertexID;
  vec3 local, colour = vec3(0.035, 0.045, 0.06);
  if (v < BACK) {
    int quad = v / 6, c = v % 6;
    int i = quad % ALONG, j = quad / ALONG;
    ivec2 o[6] = ivec2[6](ivec2(0, 0), ivec2(1, 0), ivec2(0, 1), ivec2(0, 1), ivec2(1, 0), ivec2(1, 1));
    local = back(i + o[c].x, j + o[c].y, age);
    colour *= 0.6 + 0.9 * sin((float(j) + 0.5) / float(ROUND) * 3.14159);
  } else {
    float side = v < BACK + 3 ? -1.0 : 1.0;
    int c = (v - BACK) % 3;
    float up = -5.0 + 8.5 * sin(clamp((age - 3.6) / 3.2, 0.0, 1.0) * 3.14159);
    local = c == 0 ? vec3(0.0, up - 2.6, -9.0) : c == 1 ? vec3(side * 0.5, up, -10.2) : vec3(side * 4.2, up + 1.1, -11.6);
  }
  float ch = cos(uHeading), sh = sin(uHeading);
  vec3 p = uWhale.xyz + vec3(ch * local.x + sh * local.z, local.y, -sh * local.x + ch * local.z);
  vec4 air = airTo(p);
  colour *= 0.5 + uAmbient.rgb + uLampColour.rgb * 0.7;
  // thinner air than it should have: a find has to be findable
  vColour = mix(colour, air.rgb, air.a * 0.6);
  gl_Position = project(p);
}
