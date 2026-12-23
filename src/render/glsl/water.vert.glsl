// One quad: as wide as the world in the diorama, out to the horizon otherwise.

out vec3 vPos;
flat out vec3 vParallel;    // towards the eye, which in the diorama is the same everywhere

void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  bool diorama = uHorizon.w > 0.5;
  vPos.xz = corner * (diorama ? WORLD * 0.5 : 6000.0) + (diorama ? vec2(0.0) : uEye.xz);
  vPos.y = uWorld.z;
  vec4 near = uInverse * vec4(0.0, 0.0, -1.0, 1.0), far = uInverse * vec4(0.0, 0.0, 1.0, 1.0);
  vParallel = normalize(near.xyz / near.w - far.xyz / far.w);
  gl_Position = uViewProj * vec4(vPos, 1.0);
}
