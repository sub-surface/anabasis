in vec3 vColour;
out vec4 oColour;

uniform vec3 uTint;              // zero for natural colour

void main() {
  oColour = finish(uTint.g > 0.0 ? uTint : vColour);
}
