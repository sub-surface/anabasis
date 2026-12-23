// Things that stand on the ground: what is where is decided in props.js when the
// land changes; here it is culled by chunk and drawn, a call or so per kind.
//
// Instances in view are streamed into a texture, not an instanced attribute, so
// that one vertex shader can serve two kinds of draw. Close meshes are instanced.
// Distant cut-outs are a triangle or two each, and an instance that small costs
// more to start than to draw, so their mesh is repeated in the buffer instead and
// one plain draw covers the lot.

import { UNITS, program, texture } from './gl.js'
import { CHUNKS, SIZE } from '../world/world.js'
import { biomes } from '../world/biomes.js'
import { boxInFrustum } from '../math.js'
import vert from './glsl/flora.vert.glsl'
import frag from './glsl/flora.frag.glsl'

export const params = [
  { id: 'flora', tab: 'world', type: 'range', label: 'growth', min: 0, max: 100, value: 50, legacy: 0, random: [20, 80] },
]

const TILE = SIZE / CHUNKS
const ROW = 512                      // instances per row of the instance texture
const CARD = 8                       // far meshes this small are batched, not instanced
const LOOSE = 24                     // how far a prop may stick out of its chunk's box

export function createFlora({ gl, store, world }) {
  const { values: v } = store
  const shader = program(gl, vert, frag)
  const vao = gl.createVertexArray()
  const vertices = gl.createBuffer(), indices = gl.createBuffer()
  const instances = texture(gl, UNITS.uInstances, { filter: gl.NEAREST })

  // the props are a sixth of all the code there is, and nothing can stand
  // on ground that is still moving: fetch them while it settles
  let FLOATS, build, place
  import('./props.js').then(m => {
    ({ FLOATS, build, place } = m)
    describe()
  })

  function describe() {
    gl.bindVertexArray(vao)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices)
    gl.bindBuffer(gl.ARRAY_BUFFER, vertices)
    const stride = FLOATS * 4
    for (const [at, size, offset] of [[0, 3, 0], [1, 3, 12], [2, 3, 24], [3, 2, 36]]) {
      gl.enableVertexAttribArray(at)
      gl.vertexAttribPointer(at, size, gl.FLOAT, false, stride, offset)
    }
    gl.bindVertexArray(null)
  }

  let groups = []                    // from place(), plus this biome's mesh ranges
  let stream = new Float32Array(0)   // x, z, height, yaw of what is in view, this pass
  let stale = true
  let version = -1, scale = 0        // the ground the cached heights were taken from
  const dirty = () => { stale = true }
  world.on('settled', dirty)
  // water, snow and relief change what may grow where
  store.on(['biome', 'flora', 'water', 'snow', 'relief'], dirty)

  // meshes never change, so each is built once
  const built = new Map()
  function mesh(prop, far) {
    const key = far ? `${prop} far` : prop
    if (!built.has(key)) built.set(key, build(prop, far))
    return built.get(key)
  }

  /** One vertex and one index buffer for the current groups, and each group's place in them. */
  function pack() {
    const batched = g => g.meshes[1].indices.length <= CARD * 3
    let floats = 0, shorts = 0
    for (const g of groups) {
      g.meshes.forEach((m, lod) => {
        if (lod === 1 && batched(g)) floats += m.indices.length * FLOATS * (g.data.length / 4)
        else {
          floats += m.vertices.length
          shorts += m.indices.length
        }
      })
    }
    const points = new Float32Array(floats), corners = new Uint16Array(shorts)
    let p = 0, c = 0
    // indexed meshes first, so that 16 bits can reach them
    for (const g of groups) {
      g.draw = g.meshes.map((m, lod) => {
        if (lod === 1 && batched(g)) return null
        const base = p / FLOATS, first = c
        points.set(m.vertices, p)
        p += m.vertices.length
        for (const i of m.indices) corners[c++] = base + i
        return { first: first * 2, count: m.indices.length, per: 0 }
      })
    }
    for (const g of groups) {
      const count = g.data.length / 4
      if (g.draw[1]) continue
      const { vertices: from, indices: order } = g.meshes[1]
      g.draw[1] = { first: p / FLOATS, count: order.length, per: order.length }
      if (!count) continue
      const start = p, end = p + order.length * FLOATS * count
      for (const i of order) for (let k = 0; k < FLOATS; k++) points[p++] = from[i * FLOATS + k]
      // double what is there until every instance has its copy
      for (; p < end; p = Math.min(end, p + (p - start))) points.copyWithin(p, start, start + Math.min(p - start, end - p))
    }
    return { points, corners }
  }

  /** Lay the world out again, and load the meshes this biome needs. */
  function rebuild() {
    stale = false
    version = world.fieldVersion
    scale = world.scale
    groups = place({
      seed: world.seed, biome: v.biome, density: v.flora, field: world.field, tint: world.tint.data,
      scale, sea: v.water / 100, line: v.snow / 100,
    })
    let total = 0
    for (const g of groups) {
      const count = g.data.length / 4
      total += count
      g.meshes = [mesh(g.rule.prop, false), mesh(g.rule.prop, true)]
      g.offset = new Int32Array(2)
      g.visible = new Int32Array(2)
      // heights as of now, only to skip what is off screen
      g.height = new Float32Array(count)
      for (let i = 0; i < count; i++) g.height[i] = world.groundAt(g.data[i * 4], g.data[i * 4 + 1])
    }
    const { points, corners } = pack()
    gl.bindVertexArray(vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, vertices)
    gl.bufferData(gl.ARRAY_BUFFER, points, gl.STATIC_DRAW)
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, corners, gl.STATIC_DRAW)
    gl.bindVertexArray(null)

    const rows = Math.max(1, Math.ceil(total / ROW))
    stream = new Float32Array(rows * ROW * 4)
    gl.activeTexture(gl.TEXTURE0 + UNITS.uInstances)
    gl.bindTexture(gl.TEXTURE_2D, instances)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, ROW, rows, 0, gl.RGBA, gl.FLOAT, null)
  }

  // chunks, nearest first; reused every frame
  const order = Array.from({ length: CHUNKS * CHUNKS }, (_, i) => i)
  const distance = new Float32Array(CHUNKS * CHUNKS)
  const seen = new Uint8Array(CHUNKS * CHUNKS)
  const nearest = (a, b) => distance[a] - distance[b]

  function cull(f) {
    const { bounds, waterY } = world
    for (let i = 0; i < order.length; i++) {
      const x = (i % CHUNKS) * TILE - SIZE / 2, z = Math.floor(i / CHUNKS) * TILE - SIZE / 2
      const lo = (bounds[i * 2] - 0.5) * world.scale, hi = (bounds[i * 2 + 1] - 0.5) * world.scale
      const dx = Math.max(x - f.eye[0], 0, f.eye[0] - x - TILE)
      const dz = Math.max(z - f.eye[2], 0, f.eye[2] - z - TILE)
      const dy = Math.max(lo - f.eye[1], 0, f.eye[1] - hi)
      distance[i] = f.ortho ? 0 : Math.hypot(dx, dy, dz)
      // only the shore is near enough to the sea to be seen in it
      seen[i] = (!f.mirror || (lo < waterY + 14 && hi > waterY - 2))
        && boxInFrustum(f.planes, x - LOOSE, lo - 4, z - LOOSE, x + TILE + LOOSE, hi + 50, z + TILE + LOOSE) ? 1 : 0
    }
    order.sort(nearest)
  }

  /** Is a ball about this instance inside the four side planes? */
  function inView(planes, x, y, z, r) {
    for (let p = 0; p < 16; p += 4) {
      const a = planes[p], b = planes[p + 1], c = planes[p + 2]
      // unnormalised planes: |a|+|b|+|c| is never less than the length of the normal
      if (a * x + b * y + c * z + planes[p + 3] < -r * (Math.abs(a) + Math.abs(b) + Math.abs(c))) return false
    }
    return true
  }

  /** Copy the visible instances into `stream`, a near run and a far run per group. */
  function gather(f) {
    // cached heights are wrong while the ground moves, and in the mirrored world
    const exact = !f.mirror && version === world.fieldVersion && scale === world.scale
    let n = 0
    for (const g of groups) {
      const { rule, data, start, height } = g
      // in the diorama small things would be specks; in the sea only big ones read
      const skip = (f.mirror && !rule.big) || (f.ortho && rule.view < 250)
      for (let lod = 0; lod < 2; lod++) {
        g.offset[lod] = n / 4
        if (!skip) {
          for (const c of order) {
            // a reflection that far off is a few broken pixels
            if (!seen[c] || distance[c] > (f.mirror ? Math.min(rule.view, 300) : rule.view)) continue
            const far = f.mirror || f.ortho || (!f.still && distance[c] > rule.near) ? 1 : 0
            if (far !== lod) continue
            for (let i = start[c], end = start[c + 1]; i < end; i++) {
              const x = data[i * 4], z = data[i * 4 + 1], size = data[i * 4 + 2]
              if (exact && !inView(f.planes, x, height[i] + size * 0.5, z, size * 2 + 2)) continue
              stream[n++] = x
              stream[n++] = z
              stream[n++] = size
              stream[n++] = data[i * 4 + 3]
            }
          }
        }
        g.visible[lod] = n / 4 - g.offset[lod]
      }
    }
    return n / 4
  }

  return {
    draw(f) {
      if (!v.flora || !place) return
      if (stale) rebuild()
      cull(f)
      const total = gather(f)
      if (!total) return

      const b = biomes[v.biome]
      const u = shader.use()
      gl.uniform4f(u.uSnow, b.snow[0], b.snow[1], b.snow[2], v.snow / 100)
      gl.uniform1f(u.uSnowing, v.weather === 'snow' ? f.air.rain : 0)
      gl.uniform1i(u.uInk, v.style === 'scan' ? 1 : v.style === 'engraving' || v.style === 'contour' ? 2 : 0)
      gl.activeTexture(gl.TEXTURE0 + UNITS.uInstances)
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, ROW, Math.ceil(total / ROW), gl.RGBA, gl.FLOAT, stream)

      gl.bindVertexArray(vao)
      for (let lod = 0; lod < 2; lod++) {
        for (const g of groups) {
          const count = g.visible[lod]
          if (!count) continue
          const { rule } = g, { first, count: corners, per } = g.draw[lod]
          gl.uniform3f(u.uRule, rule.view, rule.water ? 1 : 0, rule.sink)
          gl.uniform3fv(u.uTint, rule.tint)
          gl.uniform3i(u.uFetch, g.offset[lod], first, per)
          if (per) gl.drawArrays(gl.TRIANGLES, first, per * count)
          else gl.drawElementsInstanced(gl.TRIANGLES, corners, gl.UNSIGNED_SHORT, first, count)
          f.stats.triangles += corners / 3 * count
          f.stats.draws++
        }
      }
      gl.bindVertexArray(null)
    },
  }
}
