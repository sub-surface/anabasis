// Things that fly, and one that swims. Birds circle the high places; what kind
// depends on the biome, how many on the hour and the weather.

import { program } from './gl.js'
import { SIDE, CELLS } from '../world/heightfield.js'
import { SIZE } from '../world/world.js'
import { prng } from '../math.js'
import birdVert from './glsl/life-bird.vert.glsl'
import lifeFrag from './glsl/life.frag.glsl'
import whaleVert from './glsl/life-whale.vert.glsl'
import sprayVert from './glsl/life-spray.vert.glsl'
import particleFrag from './glsl/weather-particle.frag.glsl'

// flocks, birds a flock, wingspan, plumage, speed, wingbeat, share of time gliding,
// looseness, height over the peak, width of the circle
const SONGBIRDS = { flocks: 3, birds: 26, span: 4, colour: [0.10, 0.09, 0.09], speed: 16, flap: 13, glide: 0.3, loose: 1, height: 26, radius: 90 }
const KINDS = {
  coral: { ...SONGBIRDS, birds: 22, span: 5, colour: [0.95, 0.95, 0.92], height: 14, speed: 12, flap: 8, glide: 0.6, radius: 70 },
  toxic: { ...SONGBIRDS, birds: 30, span: 2.6, colour: [0.05, 0.02, 0.05], speed: 20, flap: 20, glide: 0.05, loose: 1.5, height: 14, radius: 45, night: true },
  desert: { ...SONGBIRDS, flocks: 1, birds: 2, span: 8, colour: [0.09, 0.05, 0.04], speed: 11, flap: 5, glide: 0.92, loose: 1.4, height: 55, radius: 70 },
  megastructure: { ...SONGBIRDS, flocks: 4, birds: 5, span: 3, colour: [0.16, 0.17, 0.2], speed: 14, loose: 0.8, height: 20, radius: 80, drone: true, night: true },
  volcanic: { ...SONGBIRDS, flocks: 2, birds: 14 },
  lunar: null,
}
// where there is a sea big and cold or clear enough for something to live in it
const SEAS = { alpine: true, tundra: true, coral: true, verdant: true }
const EPOCH = 45                 // seconds: at most one surfacing in each
const BREACH = 7                 // seconds it lasts

export function createLife({ gl, store, world, camera, air }) {
  const { values: v } = store
  const birds = program(gl, birdVert, lifeFrag)
  const whale = program(gl, whaleVert, lifeFrag)
  const spray = program(gl, sprayVert, particleFrag)
  const empty = gl.createVertexArray()

  // the four highest places that are well apart: x, altitude, z
  const peaks = new Float32Array(12)
  let count = 0
  const roost = new Float32Array(16)

  /** Look over a coarse grid of the field; cheap enough to do whenever it settles. */
  function survey() {
    const step = 16
    count = 0
    while (count < 4) {
      let best = -1, bx = 0, bz = 0
      for (let j = step; j < SIDE - step; j += step) {
        for (let i = step; i < SIDE - step; i += step) {
          const h = world.field[j * SIDE + i]
          if (h <= best) continue
          const x = (i / CELLS - 0.5) * SIZE, z = (j / CELLS - 0.5) * SIZE
          let near = false
          for (let p = 0; p < count; p++) near ||= Math.hypot(x - peaks[p * 3], z - peaks[p * 3 + 2]) < 210
          if (!near) { best = h; bx = x; bz = z }
        }
      }
      if (best < 0) return
      peaks.set([bx, best, bz], count++ * 3)
    }
  }
  world.on('settled', survey)

  const surfacing = new Float32Array(4)          // x, y, z, seconds since
  let heading = 0, epoch = -1, up = false

  /** Every so often, somewhere offshore and in front of you. */
  function breach(time) {
    const now = Math.floor(time / EPOCH)
    if (now !== epoch) {
      epoch = now
      up = false
      const random = prng(world.seed + now * 2654435761)
      if (random() > 0.3) return
      for (let tries = 0; tries < 40 && !up; tries++) {
        const bearing = camera.yaw + (random() - 0.5) * 1.1, away = 110 + random() * 240
        const x = camera.eye[0] + Math.sin(bearing) * away, z = camera.eye[2] + Math.cos(bearing) * away
        const outside = Math.abs(x) > SIZE / 2 || Math.abs(z) > SIZE / 2
        if (!outside && world.groundAt(x, z) > world.waterY - 7) continue
        surfacing[0] = x
        surfacing[2] = z
        // broadside, more or less: end on it would be only a lump
        heading = bearing + 1.571 * (random() < 0.5 ? 1 : -1) + (random() - 0.5)
        up = true
      }
    }
    surfacing[1] = world.waterY
    surfacing[3] = time - epoch * EPOCH - 4
  }

  function drawBirds(f) {
    const kind = v.biome in KINDS ? KINDS[v.biome] : SONGBIRDS
    if (!kind) return
    // birds roost at night and sit out a storm; bats and machines have other habits
    const awake = (kind.night ? 1 : 1 - air.night) * (1 - 0.8 * air.rain)
    if (awake < 0.05) return
    const flocks = Math.min(kind.flocks, count)
    // each picture gets flocks of its own size, but a pair of vultures is a pair
    const size = kind.birds < 6 ? kind.birds : Math.min(40, kind.birds * (0.6 + (world.seed & 31) / 40))
    const per = Math.round(size * awake)
    if (!flocks || !per) return
    for (let i = 0; i < flocks; i++) {
      roost[i * 4] = peaks[i * 3]
      roost[i * 4 + 1] = Math.max((peaks[i * 3 + 1] - 0.5) * world.scale, world.waterY) + kind.height
      roost[i * 4 + 2] = peaks[i * 3 + 2]
      roost[i * 4 + 3] = kind.radius * (0.7 + 0.2 * i)
    }
    const u = birds.use()
    gl.uniform3f(u.uTint, 0, v.style === 'scan' ? 0.9 : 0, v.style === 'scan' ? 1 : 0)
    gl.uniform1i(u.uDrone, kind.drone ? 1 : 0)
    gl.uniform4f(u.uLook, kind.colour[0], kind.colour[1], kind.colour[2], kind.span)
    gl.uniform4f(u.uHabit, kind.speed, kind.flap, kind.glide, kind.loose)
    gl.uniform4fv(u.uFlock, roost)
    gl.uniform1i(u.uPer, per)
    gl.uniform1f(u.uSeed, (world.seed % 1000) * 4)
    gl.drawArrays(gl.TRIANGLES, 0, per * flocks * 12)
    f.stats.triangles += per * flocks * 4
    f.stats.draws++
  }

  function drawWhale(f) {
    if (!up || surfacing[3] < 0 || surfacing[3] > BREACH) return
    let u = whale.use()
    gl.uniform4fv(u.uWhale, surfacing)
    gl.uniform1f(u.uHeading, heading)
    gl.uniform3f(u.uTint, 0, 0, 0)
    gl.drawArrays(gl.TRIANGLES, 0, 10 * 7 * 6 + 6)
    u = spray.use()
    gl.uniform4fv(u.uWhale, surfacing)
    gl.uniform1f(u.uHeading, heading)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.depthMask(false)
    gl.drawArrays(gl.TRIANGLES, 0, 70 * 6)
    gl.depthMask(true)
    gl.disable(gl.BLEND)
    f.stats.triangles += 282
    f.stats.draws += 2
  }

  return {
    update(f) {
      if (!count && world.settled) survey()
      if (v.life && SEAS[v.biome] && v.style !== 'scan' && !camera.ortho) return breach(f.time)
      up = false
      epoch = -1
    },
    draw(f) {
      if (!v.life) return
      gl.bindVertexArray(empty)
      gl.disable(gl.CULL_FACE)
      drawBirds(f)
      if (!f.mirror) drawWhale(f)
      gl.enable(gl.CULL_FACE)
    },
  }
}
