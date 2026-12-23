// The land as a solid you can hold: a binary STL, closed on every side, in
// millimetres with z up. Pure, so that node can check it.

import { SIDE } from '../world/heightfield.js'
import { SIZE } from '../world/world.js'

export const WIDTH = 120                  // mm along each side
export const BASE = 3                     // mm of solid under the sea
const N = 256                             // quads along one side
const STEP = (SIDE - 1) / N

/** `field` is the world's SIDE x SIDE altitudes; `scale` and `waterY` are the world's. */
export function stl(field, scale, waterY) {
  const mm = WIDTH / SIZE
  const points = []                       // x, y, z triples
  const point = (x, y, z) => points.push(x, y, z) / 3 - 1
  // x east, y north (the top of the picture), z up: a rotation of the world, not a mirror
  const at = i => i / N * WIDTH - WIDTH / 2
  for (let j = 0; j <= N; j++) {
    for (let i = 0; i <= N; i++) {
      const ground = (field[j * STEP * SIDE + i * STEP] - 0.5) * scale
      point(at(i), -at(j), BASE + (Math.max(ground, waterY) - waterY) * mm)
    }
  }

  const triangles = []
  const top = (i, j) => j * (N + 1) + i
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const a = top(i, j), b = top(i, j + 1), c = top(i + 1, j), d = top(i + 1, j + 1)
      triangles.push(a, b, c, c, b, d)
    }
  }
  // the rim, walked anticlockwise seen from above
  const rim = []
  for (let i = 0; i < N; i++) rim.push(top(i, N))
  for (let j = N; j > 0; j--) rim.push(top(N, j))
  for (let i = N; i > 0; i--) rim.push(top(i, 0))
  for (let j = 0; j < N; j++) rim.push(top(0, j))
  const floor = rim.map(i => point(points[i * 3], points[i * 3 + 1], 0))
  // the floor is a fan over the same rim points, so that no edge is left hanging
  const centre = point(0, 0, 0)
  for (let k = 0; k < rim.length; k++) {
    const m = (k + 1) % rim.length
    triangles.push(floor[k], floor[m], rim[k], rim[k], floor[m], rim[m])
    triangles.push(centre, floor[m], floor[k])
  }

  const count = triangles.length / 3
  const out = new DataView(new ArrayBuffer(84 + count * 50))
  out.setUint32(80, count, true)
  const p = new Float32Array(9)
  for (let t = 0, o = 84; t < count; t++, o += 50) {
    for (let k = 0; k < 9; k++) p[k] = points[triangles[t * 3 + (k / 3 | 0)] * 3 + k % 3]
    const ux = p[3] - p[0], uy = p[4] - p[1], uz = p[5] - p[2]
    const vx = p[6] - p[0], vy = p[7] - p[1], vz = p[8] - p[2]
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    const l = Math.hypot(nx, ny, nz) || 1
    out.setFloat32(o, nx / l, true)
    out.setFloat32(o + 4, ny / l, true)
    out.setFloat32(o + 8, nz / l, true)
    for (let k = 0; k < 9; k++) out.setFloat32(o + 12 + k * 4, p[k], true)
  }
  return out.buffer
}
