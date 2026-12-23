// The ground. There is no vertex buffer: a vertex knows its place from its index and
// its chunk, and its altitude from one texel. Neighbouring chunks derive a shared
// vertex from the same integers, so the seams are exact.

uniform sampler2D uHeight;
uniform int uQuads;              // quads along one edge of a chunk
uniform int uStride;             // field samples per quad

layout(location = 0) in uvec3 aChunk;       // x, z, and which edges meet a coarser chunk

out vec3 vPos;
out vec4 vAir;

void main() {
  int side = uQuads + 1;
  ivec2 local = ivec2(gl_VertexID % side, gl_VertexID / side);

  // along an edge shared with a coarser chunk, every other vertex has no partner on
  // the far side. Fold it onto one that does, and there is no seam to crack open
  int edges = int(aChunk.z);
  if (((edges & 1) != 0 && local.y == 0) || ((edges & 2) != 0 && local.y == uQuads)) local.x &= ~1;
  if (((edges & 4) != 0 && local.x == 0) || ((edges & 8) != 0 && local.x == uQuads)) local.y &= ~1;

  ivec2 cell = (ivec2(aChunk.xy) * uQuads + local) * uStride;
  float h = texelFetch(uHeight, cell, 0).r;
  vPos = vec3((float(cell.x) / CELLS - 0.5) * WORLD, (h - 0.5) * uWorld.x, (float(cell.y) / CELLS - 0.5) * WORLD);
  vAir = airTo(vPos);
  gl_Position = project(vPos);
}
