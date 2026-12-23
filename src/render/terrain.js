// The ground: textures baked from the field, one instanced draw for every visible
// chunk, and the walls where the world has been cut out of nothing.

import { FULLSCREEN, UNITS, program, texture } from './gl.js'
import { CELLS, SIDE } from '../world/heightfield.js'
import { CHUNKS, SIZE } from '../world/world.js'
import { biomes } from '../world/biomes.js'
import { boxInFrustum, clamp, lerp, smoothstep } from '../math.js'
import terrainVert from './glsl/terrain.vert.glsl'
import terrainFrag from './glsl/terrain.frag.glsl'
import skirtVert from './glsl/skirt.vert.glsl'
import lightFrag from './glsl/light.frag.glsl'
import noiseFrag from './glsl/noise.frag.glsl'

const LEVELS = 3                                   // mesh densities: full, half, quarter
const COLUMN = 8
const NOISE = 256, RAMP_W = 256, RAMP_H = 32
const QUAD_PIXELS = 7                              // a quad smaller than this on screen is wasted
const GLOW = { megastructure: 1, volcanic: 2, toxic: 3 }
const STYLES = ['solid', 'scan', 'contour', 'engraving', 'photograph']

export function createTerrain(gl, store, world) {
  const { values: v } = store
  // the shader for exactly what is on screen, and one like it for the cut faces
  const programs = new Map()
  function shader(cut) {
    const style = STYLES.indexOf(v.style), glow = GLOW[v.biome] ?? 0, glitch = v.glitch > 0 ? 1 : 0
    const key = style << 4 | glow << 2 | glitch << 1 | cut
    if (!programs.has(key)) {
      const defines = `#define STYLE ${style}\n#define GLOW ${glow}\n${glitch ? '#define GLITCH\n' : ''}${cut ? '#define SKIRT\n' : ''}`
      programs.set(key, program(gl, cut ? skirtVert : terrainVert, defines + terrainFrag))
    }
    return programs.get(key)
  }
  shader(0)                          // so that they compile while the picture loads
  shader(1)
  const light = program(gl, FULLSCREEN, lightFrag)

  texture(gl, UNITS.uHeight, { filter: gl.NEAREST })
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R32F, SIDE, SIDE)
  texture(gl, UNITS.uField)
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R16F, SIDE, SIDE)
  texture(gl, UNITS.uSkin)
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, SIDE, SIDE)
  texture(gl, UNITS.uRamp)
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, RAMP_W, RAMP_H)
  const lightTexture = texture(gl, UNITS.uLight)
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, SIDE, SIDE)
  const lightTarget = gl.createFramebuffer()
  gl.bindFramebuffer(gl.FRAMEBUFFER, lightTarget)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, lightTexture, 0)
  drawNoise(gl)

  // --- mesh: one index buffer per level of detail, end to end, shared by every chunk ---
  const empty = gl.createVertexArray()
  const mesh = gl.createVertexArray()
  const indices = gl.createBuffer(), chunkBuffer = gl.createBuffer()
  gl.bindVertexArray(mesh)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices)
  gl.bindBuffer(gl.ARRAY_BUFFER, chunkBuffer)
  gl.bufferData(gl.ARRAY_BUFFER, LEVELS * CHUNKS * CHUNKS * 4, gl.DYNAMIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribDivisor(0, 1)
  gl.bindVertexArray(null)

  /** [{ quads, first, count }], finest first */
  let levels = []
  store.on('mesh', cells => {
    const list = []
    levels = []
    for (let l = 0; l < LEVELS; l++) {
      const quads = Math.max(2, (cells / CHUNKS) >> l), side = quads + 1, first = list.length
      // walk narrow columns, not whole rows, so a row's vertices are still in the GPU's
      // post-transform cache when the next row wants them
      for (let i = 0; i < quads * quads; i++) {
        const column = Math.floor(i / (quads * COLUMN)) * COLUMN, width = Math.min(COLUMN, quads - column)
        const j = i - column * quads
        const x = column + j % width, z = Math.floor(j / width)
        const a = z * side + x, b = a + 1, c = a + side, d = c + 1
        // alternate the diagonal, so ridges do not all lean the same way
        if ((x + z) & 1) list.push(a, c, b, b, c, d)
        else list.push(a, c, d, a, d, b)
      }
      levels.push({ quads, first, count: list.length - first })
    }
    gl.bindVertexArray(mesh)
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(list), gl.STATIC_DRAW)
    gl.bindVertexArray(null)
  }, true)

  // --- ramp: the biome, snow line and shoreline boiled down to a lookup table ---
  const ramp = new Uint8Array(RAMP_W * RAMP_H * 4)
  let rampStale = true
  store.on(['biome', 'snow', 'water', 'relief'], () => { rampStale = true })

  function bakeRamp() {
    const b = biomes[v.biome], sea = v.water / 100, line = v.snow / 100
    const c = [0, 0, 0]
    const blend = (to, t) => { for (let i = 0; i < 3; i++) c[i] = lerp(c[i], to[i], t) }
    for (let y = 0; y < RAMP_H; y++) {
      const slope = y / (RAMP_H - 1), cliff = smoothstep(0.20, 0.52, slope)
      for (let x = 0; x < RAMP_W; x++) {
        const h = x / (RAMP_W - 1), above = h - sea
        c[0] = b.low[0]; c[1] = b.low[1]; c[2] = b.low[2]
        // the bands stretch between the sea and the snow, so moving either moves them all
        const t = clamp(above / Math.max(line - sea, 0.05), 0, 1.4)
        blend(b.mid, smoothstep(0.15, 0.50, t))
        blend(b.high, smoothstep(0.55, 0.95, t))
        blend(b.shore, (1 - smoothstep(0.012, 0.05, above)) * (1 - cliff))
        const snow = smoothstep(line, line + 0.09, h) * (1 - smoothstep(0.26, 0.55, slope))
        blend(b.rock, cliff * 0.88)
        blend(b.snow, snow)
        blend(b.bed, smoothstep(0, -0.03, above))
        const i = (y * RAMP_W + x) * 4
        ramp[i] = c[0] * 255
        ramp[i + 1] = c[1] * 255
        ramp[i + 2] = c[2] * 255
        ramp[i + 3] = snow * 255
      }
    }
    gl.activeTexture(gl.TEXTURE0 + UNITS.uRamp)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, RAMP_W, RAMP_H, gl.RGBA, gl.UNSIGNED_BYTE, ramp)
    rampStale = false
  }

  // --- textures that follow the field ---
  const skin = new Uint8Array(SIDE * SIDE * 4)
  let fieldVersion = -1, tintVersion = -1
  // light direction and relief of the last bake; doubles, so that relief compares equal to itself
  const bakedFor = new Float64Array(4)
  // The lightmap is rebaked in bands, a few rows a frame, as many as the machine can
  // spare. `shapeLeft` rows still need everything; `sunLeft` need only the shadow.
  let row = 0, sunLeft = 0, shapeLeft = 0, budget = 64

  function refresh(f) {
    if (rampStale) bakeRamp()
    const moved = fieldVersion !== world.fieldVersion
    if (moved || tintVersion !== world.tintVersion) {
      if (tintVersion !== world.tintVersion) skin.set(world.tint.data)
      for (let i = 0; i < world.wear.length; i++) skin[i * 4 + 3] = world.wear[i] * 255
      gl.activeTexture(gl.TEXTURE0 + UNITS.uSkin)
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SIDE, SIDE, gl.RGBA, gl.UNSIGNED_BYTE, skin)
      tintVersion = world.tintVersion
    }
    if (moved) {
      fieldVersion = world.fieldVersion
      gl.activeTexture(gl.TEXTURE0 + UNITS.uHeight)
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SIDE, SIDE, gl.RED, gl.FLOAT, world.field)
      gl.activeTexture(gl.TEXTURE0 + UNITS.uField)
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SIDE, SIDE, gl.RED, gl.FLOAT, world.field)
      shapeLeft = SIDE
    }
    const { lamp } = f.air
    const turned = Math.abs(lamp[0] - bakedFor[0]) + Math.abs(lamp[1] - bakedFor[1]) + Math.abs(lamp[2] - bakedFor[2])
    if (world.scale !== bakedFor[3]) shapeLeft = SIDE
    if (turned > 0.006 || shapeLeft === SIDE) {
      sunLeft = SIDE
      bakedFor.set(lamp)
      bakedFor[3] = world.scale
    }
    if (f.dt < 1 / 50) budget = Math.min(SIDE, budget * 2)
    else if (f.dt > 1 / 40) budget = Math.max(8, budget >> 1)
    if (sunLeft > 0) bakeLight(f.still ? SIDE : budget)
  }

  /** Rebake the next `rows` rows of the lightmap, wrapping round. */
  function bakeLight(rows) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, lightTarget)
    gl.viewport(0, 0, SIDE, SIDE)
    gl.enable(gl.SCISSOR_TEST)
    gl.disable(gl.DEPTH_TEST)
    gl.bindVertexArray(empty)
    const u = light.use()
    while (rows > 0 && sunLeft > 0) {
      const shape = shapeLeft > 0
      const n = Math.min(rows, SIDE - row, shape ? shapeLeft : sunLeft)
      gl.uniform1i(u.uShape, shape ? 1 : 0)
      gl.colorMask(true, shape, shape, shape)
      gl.scissor(0, row, SIDE, n)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      row = (row + n) % SIDE
      rows -= n
      sunLeft -= n
      shapeLeft = Math.max(0, shapeLeft - n)
    }
    gl.colorMask(true, true, true, true)
    gl.disable(gl.SCISSOR_TEST)
    gl.enable(gl.DEPTH_TEST)
  }

  // --- drawing ---
  const visible = new Uint8Array(LEVELS * CHUNKS * CHUNKS * 4)    // x, z, coarser edges, unused
  const visibleCount = new Int32Array(LEVELS)
  const order = Array.from({ length: CHUNKS * CHUNKS }, (_, i) => i)
  const distance = new Float32Array(CHUNKS * CHUNKS)
  const level = new Uint8Array(CHUNKS * CHUNKS)
  const nearest = (a, b) => distance[a] - distance[b]
  const tile = SIZE / CHUNKS

  /** Pick a level of detail for every chunk, then list those in view, front to back. */
  function cull(f, pixelsPerUnit) {
    for (let i = 0; i < order.length; i++) {
      const x = Math.max(0, Math.abs(((i % CHUNKS) + 0.5) * tile - SIZE / 2 - f.eye[0]) - tile / 2)
      const z = Math.max(0, Math.abs((Math.floor(i / CHUNKS) + 0.5) * tile - SIZE / 2 - f.eye[2]) - tile / 2)
      const y = Math.max(0, f.eye[1] - (world.bounds[i * 2 + 1] - 0.5) * world.scale)
      distance[i] = Math.hypot(x, y, z)
      // coarsen while a quad would still be under QUAD_PIXELS across
      const size = SIZE / (levels[0].quads * CHUNKS) * (f.ortho ? pixelsPerUnit : pixelsPerUnit / Math.max(distance[i], 1))
      const want = Math.floor(Math.log2(QUAD_PIXELS / size)) + (f.mirror ? 1 : 0)
      level[i] = f.still ? 0 : want < 0 ? 0 : want >= LEVELS ? LEVELS - 1 : want
    }
    // neighbours may differ by one level at most, or the stitching would need more cases
    for (let pass = 1; pass < LEVELS; pass++) {
      for (let i = 0; i < level.length; i++) {
        const x = i % CHUNKS
        let most = level[i]
        if (x > 0) most = Math.min(most, level[i - 1] + 1)
        if (x < CHUNKS - 1) most = Math.min(most, level[i + 1] + 1)
        if (i >= CHUNKS) most = Math.min(most, level[i - CHUNKS] + 1)
        if (i < level.length - CHUNKS) most = Math.min(most, level[i + CHUNKS] + 1)
        level[i] = most
      }
    }
    order.sort(nearest)
    visibleCount.fill(0)
    for (const i of order) {
      const cx = i % CHUNKS, cz = Math.floor(i / CHUNKS), l = level[i]
      const x = cx * tile - SIZE / 2, z = cz * tile - SIZE / 2
      const hi = (world.bounds[i * 2 + 1] - 0.5) * world.scale
      if (f.mirror && hi < world.waterY) continue
      if (!boxInFrustum(f.planes, x, (world.bounds[i * 2] - 0.5) * world.scale, z, x + tile, hi, z + tile)) continue
      const at = (l * CHUNKS * CHUNKS + visibleCount[l]++) * 4
      visible[at] = cx
      visible[at + 1] = cz
      visible[at + 2] = (cz > 0 && level[i - CHUNKS] > l ? 1 : 0)
        | (cz < CHUNKS - 1 && level[i + CHUNKS] > l ? 2 : 0)
        | (cx > 0 && level[i - 1] > l ? 4 : 0)
        | (cx < CHUNKS - 1 && level[i + 1] > l ? 8 : 0)
    }
  }

  function look(u) {
    gl.uniform4f(u.uGround, v.detail / 100, v.eco / 100, v.tint ? 0.75 : 0, v.glitch / 200)
    gl.uniform3fv(u.uGlow, biomes[v.biome].glow)
  }

  return {
    refresh,
    draw(f) {
      cull(f, f.height * 0.5 * f.proj[5])
      gl.bindVertexArray(mesh)
      gl.bindBuffer(gl.ARRAY_BUFFER, chunkBuffer)
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, visible)
      const u = shader(0).use()
      look(u)
      for (let l = 0; l < LEVELS; l++) {
        const n = visibleCount[l], { quads, first, count } = levels[l]
        if (!n) continue
        gl.uniform1i(u.uQuads, quads)
        gl.uniform1i(u.uStride, CELLS / (quads * CHUNKS))
        gl.vertexAttribIPointer(0, 3, gl.UNSIGNED_BYTE, 4, l * CHUNKS * CHUNKS * 4)
        gl.drawElementsInstanced(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, first * 2, n)
        f.stats.triangles += count / 3 * n
        f.stats.draws++
      }

      if (f.mirror) return
      const s = shader(1).use()
      const across = levels[0].quads * CHUNKS
      gl.bindVertexArray(empty)
      gl.uniform1i(s.uQuads, across)
      gl.uniform1i(s.uStride, CELLS / across)
      look(s)
      gl.disable(gl.CULL_FACE)
      gl.drawArrays(gl.TRIANGLES, 0, across * 4 * 6)
      gl.enable(gl.CULL_FACE)
      f.stats.triangles += across * 8
      f.stats.draws++
    },
  }
}

function drawNoise(gl) {
  const t = texture(gl, UNITS.uNoise, { min: gl.LINEAR_MIPMAP_NEAREST, wrap: gl.REPEAT })
  gl.texStorage2D(gl.TEXTURE_2D, 1 + Math.log2(NOISE), gl.RGBA8, NOISE, NOISE)
  const fbo = gl.createFramebuffer()
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0)
  gl.viewport(0, 0, NOISE, NOISE)
  const p = program(gl, FULLSCREEN, noiseFrag)
  p.use()
  gl.disable(gl.DEPTH_TEST)
  gl.drawArrays(gl.TRIANGLES, 0, 3)
  gl.generateMipmap(gl.TEXTURE_2D)
  gl.deleteFramebuffer(fbo)
  gl.deleteProgram(p.id)
}
