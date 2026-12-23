// Added on top of a sky that is already 15-bit, in whole 15-bit steps.

in vec3 vLight;
out vec4 oColour;

void main() {
  oColour = vec4(floor(vLight * 31.0 + 0.5) / 31.0, 1.0);
}
