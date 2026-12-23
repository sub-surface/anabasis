// The cut faces of the world: four walls from the ground (or, in the diorama, the
// sea) down to bedrock. Shares terrain.frag, which draws strata on them.

uniform sampler2D uHeight;
uniform int uQuads;              // quads along one edge of the whole world
uniform int uStride;

out vec3 vPos;
out vec4 vAir;

void main() {
  int quad = gl_VertexID / 6, corner = gl_VertexID % 6;
  int wall = quad / uQuads;
  int along = (quad % uQuads + ((corner == 1 || corner == 2 || corner == 4) ? 1 : 0)) * uStride;
  bool top = corner == 0 || corner == 1 || corner == 3;
  int far = int(CELLS);
  ivec2 cell = wall == 0 ? ivec2(along, far) : wall == 1 ? ivec2(far, far - along)
             : wall == 2 ? ivec2(far - along, 0) : ivec2(0, along);
  float y = (texelFetch(uHeight, cell, 0).r - 0.5) * uWorld.x;
  if (uHorizon.w > 0.5) y = max(y, uWorld.z);
  if (!top) y = -0.5 * uWorld.x - 34.0;
  vPos = vec3((float(cell.x) / CELLS - 0.5) * WORLD, y, (float(cell.y) / CELLS - 0.5) * WORLD);
  vAir = airTo(vPos);
  gl_Position = project(vPos);
}
