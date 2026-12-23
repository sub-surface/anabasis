// Decides what is drawn, in what order, at what size. The layers do the drawing.

import { UNITS, FULLSCREEN, createContext, program, target } from './gl.js'
import { createAtmosphere } from './atmosphere.js'
import { createTerrain } from './terrain.js'
import { createSky } from './sky.js'
import { createWater } from './water.js'
import { createFlora } from './flora.js'
import { createWeather } from './weather.js'
import { clipBelow, frustumPlanes, invert, multiply, orthographic, perspective, viewMatrix } from '../math.js'
import displayFrag from './glsl/display.frag.glsl'

const FRAME_FLOATS = 16 * 2 + 4 * 11
/** What the frame is shown on: its number in display.frag, and how many lines it had. */
const DISPLAYS = {
  screen: { kind: 0, lines: 0 },                          // the page itself
  crt: { kind: 1, lines: 240, fine: true },               // its shadow mask needs real pixels to be drawn on
  handheld: { kind: 2, lines: 144 },
  cga: { kind: 3, lines: 200 },
  amber: { kind: 4, lines: 350 },
  onebit: { kind: 5, lines: 342 },
}

export function createRenderer(canvas, store, world, camera) {
  const gl = createContext(canvas)
  const { values: v } = store

  // First of all, because a std140 block counts as used by every shader that declares
  // it: until a buffer is bound here, nothing at all can be drawn
  const blocks = [gl.createBuffer(), gl.createBuffer()]    // main view, mirrored view
  for (const b of blocks) {
    gl.bindBuffer(gl.UNIFORM_BUFFER, b)
    gl.bufferData(gl.UNIFORM_BUFFER, FRAME_FLOATS * 4, gl.DYNAMIC_DRAW)
  }
  gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, blocks[0])

  const air = createAtmosphere(store)
  const terrain = createTerrain(gl, store, world)
  const context = { gl, store, world, camera, air }
  // opaque things front to back, then the sky behind them, then what you see through
  const layers = [terrain, createFlora(context), createSky(context), createWater(context), createWeather(context)]

  const frameTarget = target(gl, UNITS.uScene, { depth: UNITS.uDepth })
  const mirrorTarget = target(gl, UNITS.uMirror, { depth: true })
  const display = program(gl, FULLSCREEN, displayFrag)
  const empty = gl.createVertexArray()

  const block = new Float32Array(FRAME_FLOATS)
  let end = 0                                             // how much of it is filled
  const push = (xyz, w) => {
    block.set(xyz, end)
    block[end + 3] = w
    end += 4
  }

  gl.enable(gl.DEPTH_TEST)
  gl.depthFunc(gl.LEQUAL)
  gl.enable(gl.CULL_FACE)

  /** One object, reused forever: what a layer may want to know about this frame. */
  const f = {
    time: 0, dt: 0,
    /** internal size, before it is scaled up to the page */
    width: 0, height: 0,
    eye: new Float32Array(3),
    view: new Float32Array(16), proj: new Float32Array(16),
    viewProj: new Float32Array(16), inverse: new Float32Array(16),
    planes: new Float32Array(24),
    ortho: false,
    /** true while drawing the world upside down for the sea to reflect */
    mirror: false,
    /** whether the sea has a reflection to show this frame */
    reflecting: false,
    /** true for a one-off high quality frame: take your time */
    still: false,
    /** false to leave vertices where they are, whatever the control says */
    snap: true,
    air,
    stats: { triangles: 0, draws: 0 },
  }

  function aim(mirror) {
    const [x, y, z] = camera.eye
    const aspect = f.width / f.height
    viewMatrix(f.view, x, y, z, camera.yaw, camera.pitch, camera.roll)
    if (mirror) {
      // reflect the world through the plane y = sea: view * S, where S flips y about it
      const m = f.view, s = 2 * world.waterY
      for (let i = 0; i < 4; i++) {
        m[12 + i] += m[4 + i] * s
        m[4 + i] = -m[4 + i]
      }
    }
    if (camera.ortho) orthographic(f.proj, camera.span * aspect, camera.span, 1, 6000)
    else perspective(f.proj, camera.fov, aspect, 0.5, 5000)
    if (mirror) clipBelow(f.proj, f.view, world.waterY)
    multiply(f.viewProj, f.proj, f.view)
    invert(f.inverse, f.viewProj)
    frustumPlanes(f.planes, f.viewProj)
    f.eye[0] = x
    f.eye[1] = mirror ? 2 * world.waterY - y : y
    f.eye[2] = z
    f.mirror = mirror
    f.ortho = camera.ortho
  }

  function upload(buffer) {
    block.set(f.viewProj, 0)
    block.set(f.inverse, 16)
    end = 32
    push(f.eye, f.time)
    push(air.sun, air.night)
    push(air.lamp, f.snap && v.snap < 200 ? v.snap * 4 : 0)
    push(air.lampColour, air.flash)
    push(air.ambient, v.haze / 100)
    push(air.fog, camera.ortho ? 0 : v.fog / 100 * 1.4)
    push(air.zenith, air.cloud)
    push(air.horizon, camera.ortho ? 1 : 0)
    block[end++] = world.scale
    block[end++] = v.water / 100
    block[end++] = world.waterY
    block[end++] = air.wet
    block[end++] = air.wind[0]
    block[end++] = air.wind[1]
    block[end++] = air.rain
    block[end++] = f.mirror ? 1 : 0
    block[end++] = f.width
    block[end++] = f.height
    block[end++] = 1 / f.width
    block[end++] = 1 / f.height
    gl.bindBuffer(gl.UNIFORM_BUFFER, buffer)
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, block)
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, buffer)
  }

  function drawInto(fbo, width, height) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
    gl.viewport(0, 0, width, height)
    gl.clear(gl.DEPTH_BUFFER_BIT)          // the sky covers every pixel the ground does not
    for (const layer of layers) layer.draw(f)
  }

  /** Draw one frame `width` x `height` pixels, onto a canvas `outWidth` x `outHeight`. */
  function draw(width, height, outWidth, outHeight, reflections) {
    f.width = width
    f.height = height
    f.stats.triangles = f.stats.draws = 0
    if (canvas.width !== outWidth || canvas.height !== outHeight) {
      canvas.width = outWidth
      canvas.height = outHeight
    }
    // the light bake needs the uniform block, but not the view
    aim(false)
    upload(blocks[0])
    terrain.refresh(f)

    f.reflecting = reflections && v.mirror && !camera.ortho && v.style !== 'scan' && camera.eye[1] > world.waterY
      && v.biome !== 'volcanic' && v.biome !== 'lunar'      // neither lava nor dust is a mirror
    if (f.reflecting) {
      const w = Math.max(1, width >> 1), h = Math.max(1, height >> 1)
      mirrorTarget.resize(w, h)
      aim(true)
      upload(blocks[1])
      gl.frontFace(gl.CW)
      drawInto(mirrorTarget.fbo, w, h)
      gl.frontFace(gl.CCW)
      aim(false)
      gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, blocks[0])
    }

    const { kind } = DISPLAYS[v.display]
    if (!kind) {
      drawInto(null, width, height)
      return
    }
    frameTarget.resize(width, height)
    drawInto(frameTarget.fbo, width, height)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, outWidth, outHeight)
    const u = display.use()
    gl.uniform1i(u.uDisplay, kind)
    gl.uniform2f(u.uSource, width, height)
    gl.bindVertexArray(empty)
    gl.disable(gl.DEPTH_TEST)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.enable(gl.DEPTH_TEST)
  }

  return {
    gl, air, stats: f.stats, frame: f,
    /** Fraction of the page's resolution being drawn; the frame governor lowers it under load. */
    scale: 0.5,
    /** The governor may also take the reflections away. */
    reflections: true,

    render(dt) {
      f.dt = dt
      f.time += dt
      f.still = false
      air.update(dt)
      for (const layer of layers) layer.update?.(f)
      // an old display brings its own resolution, rounded so that a pixel stays square
      const { lines, fine } = DISPLAYS[v.display]
      const scale = lines ? 1 / Math.max(1, Math.round(innerHeight / lines)) : this.scale
      const w = Math.max(1, Math.round(innerWidth * scale)), h = Math.max(1, Math.round(innerHeight * scale))
      draw(w, h, fine ? innerWidth : w, fine ? innerHeight : h, this.reflections)
    },

    /**
     * Render one still at any size and return the canvas holding it. The pixels are
     * only good until the current task ends: copy them out before you await anything.
     * On an old display the canvas comes back at that display's own, smaller, size.
     */
    still(width, height, snap = true) {
      f.still = true
      f.snap = snap
      f.dt = 0
      const { lines, fine } = DISPLAYS[v.display]
      const k = lines ? Math.max(1, Math.round(height / lines)) : 1
      const w = Math.round(width / k), h = Math.round(height / k)
      draw(w, h, fine ? width : w, fine ? height : h, true)
      f.still = false
      f.snap = true
      return canvas
    },
  }
}
