// Every falling and drifting thing. Output is premultiplied, so one blend function
// serves both: alpha 0 with colour adds light, anything else covers.

in vec2 vCorner;                 // -1..1 across the quad
in vec4 vColour;
flat in int vShape;              // 0 hard  1 soft square  2 turning point, vCorner its cos and sin
flat in float vGlow;             // 0 covers, 1 adds light
out vec4 oColour;

void main() {
  float a = vColour.a;
  if (vShape == 1) a *= clamp((1.0 - max(abs(vCorner.x), abs(vCorner.y))) * 2.5, 0.0, 1.0);
  if (vShape == 2) {
    vec2 q = mat2(vCorner.x, -vCorner.y, vCorner.y, vCorner.x) * (gl_PointCoord * 2.0 - 1.0);
    a *= step(max(abs(q.x), abs(q.y)), abs(vCorner.y) > 0.01 ? 0.74 : 1.0);
  }
  vec3 c = finish(vColour.rgb).rgb;
  oColour = vec4(c * a, a * (1.0 - vGlow));
}
