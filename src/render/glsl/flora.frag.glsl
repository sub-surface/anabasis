// Everything was decided per vertex.

in vec3 vColour;
out vec4 oColour;

void main() {
  oColour = finish(vColour);
}
