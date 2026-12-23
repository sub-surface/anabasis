import { test } from 'node:test'
import assert from 'node:assert/strict'
import { crc32, inflateSync } from 'node:zlib'
import { SIDE } from '../src/world/heightfield.js'
import { BASE, WIDTH, stl } from '../src/capture/stl.js'
import { heightmap } from '../src/capture/heightmap.js'

const field = fn => Float32Array.from({ length: SIDE * SIDE }, (_, i) => fn(i % SIDE, i / SIDE | 0))

function read(buffer) {
  const v = new DataView(buffer), count = v.getUint32(80, true)
  assert.equal(buffer.byteLength, 84 + count * 50)
  return Array.from({ length: count }, (_, t) => {
    const at = i => v.getFloat32(84 + t * 50 + i * 4, true)
    return { normal: [at(0), at(1), at(2)], points: [0, 1, 2].map(k => [at(3 + k * 3), at(4 + k * 3), at(5 + k * 3)]) }
  })
}

// bumpy, with sea in places, and one tall peak off centre towards the picture's top right
const land = field((x, y) => x === 400 && y === 100 ? 1 : 0.5 + 0.2 * Math.sin(x / 17) * Math.cos(y / 23))
const scale = 220, waterY = -20

test('the STL is a closed, outward facing solid of the right size', () => {
  const triangles = read(stl(land, scale, waterY))
  const edges = new Map()
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  let volume = 0, peak = [0, 0, 0]
  for (const { normal, points: [a, b, c] } of triangles) {
    for (const p of [a, b, c]) {
      for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k], p[k])
        hi[k] = Math.max(hi[k], p[k])
      }
      if (p[2] > peak[2]) peak = p
    }
    for (const [p, q] of [[a, b], [b, c], [c, a]]) edges.set(`${p}>${q}`, (edges.get(`${p}>${q}`) ?? 0) + 1)
    const u = b.map((x, k) => x - a[k]), v = c.map((x, k) => x - a[k])
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
    const length = Math.hypot(...n)
    assert.ok(length > 0, 'no degenerate triangles')
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(n[k] / length - normal[k]) < 1e-4, 'normal agrees with winding')
    volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) +
      a[2] * (b[0] * c[1] - b[1] * c[0])) / 6
  }
  // every edge once in each direction: closed, manifold and consistently wound
  for (const [edge, n] of edges) {
    assert.equal(n, 1, edge)
    assert.equal(edges.get(edge.split('>').reverse().join('>')), 1, `unpaired ${edge}`)
  }
  assert.ok(volume > WIDTH * WIDTH * BASE * 0.9, `outward, so positive volume: ${volume}`)
  assert.ok(volume < WIDTH * WIDTH * hi[2])
  assert.deepEqual([hi[0] - lo[0], hi[1] - lo[1], lo[2]], [WIDTH, WIDTH, 0])
  assert.ok(Math.abs(hi[2] - (BASE + (0.5 * scale - waterY) * WIDTH / 800)) < 1e-4, 'vertical scale as on screen')
  assert.ok(peak[0] > 0 && peak[1] > 0, 'top right of the picture is north east, not mirrored')
})

test('the sea is a flat plane and the base is never thinner than asked', () => {
  const triangles = read(stl(field(() => 0), scale, waterY))
  const heights = new Set(triangles.flatMap(t => t.points.map(p => p[2])))
  assert.deepEqual([...heights].sort(), [0, BASE])
})

test('the heightmap is a 16-bit greyscale PNG that round-trips', async () => {
  const known = field((x, y) => ((x + y * SIDE) % 65536) / 65535)
  const png = Buffer.from(await (await heightmap(known)).arrayBuffer())
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10])
  const chunks = []
  for (let o = 8; o < png.length;) {
    const n = png.readUInt32BE(o)
    assert.equal(png.readUInt32BE(o + 8 + n), crc32(png.subarray(o + 4, o + 8 + n)), 'chunk CRC')
    chunks.push([png.toString('latin1', o + 4, o + 8), png.subarray(o + 8, o + 8 + n)])
    o += 12 + n
  }
  assert.deepEqual(chunks.map(c => c[0]), ['IHDR', 'IDAT', 'IEND'])
  const header = chunks[0][1]
  assert.deepEqual([header.readUInt32BE(0), header.readUInt32BE(4)], [SIDE, SIDE])
  assert.deepEqual([...header.subarray(8)], [16, 0, 0, 0, 0])
  const raw = inflateSync(chunks[1][1])
  assert.equal(raw.length, SIDE * (1 + SIDE * 2))
  for (let y = 0; y < SIDE; y++) {
    assert.equal(raw[y * (1 + SIDE * 2)], 0)
    for (let x = 0; x < SIDE; x++) {
      assert.equal(raw.readUInt16BE(y * (1 + SIDE * 2) + 1 + x * 2), (x + y * SIDE) % 65536)
    }
  }
})
