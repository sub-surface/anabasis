// The sky: air, clouds, sun, moon, stars, and what else goes on up there.

import { FULLSCREEN, program } from './gl.js'
import common from './glsl/sky-common.glsl'
import skyFrag from './glsl/sky.frag.glsl'
import starsVert from './glsl/sky-stars.vert.glsl'
import starsFrag from './glsl/sky-stars.frag.glsl'
import { clamp, lerp, smoothstep } from '../math.js'

export const params = []

const STARS = 2600
/** The galaxy's axis in star space: both shaders need it. */
const GALAXY = 'const vec3 GALAXY = vec3(0.8111, 0.4867, 0.3244);\n'
/** Noon, night, and no air at all. */
const KINDS = ['', '#define NIGHT', '#define AIRLESS']
/** The stars' pole: north (-z), 37 degrees up. */
const POLE = [0, 0.6, -0.8]
const AURORAL = new Set(['tundra', 'alpine'])
const METEOR_EVERY = 9, METEOR_LASTS = 0.9    // seconds

/** A repeatable number in [0, 1) for the k-th of something. */
const chance = k => {
  const x = Math.sin(k * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}

/** Rotation by `angle` about POLE, column-major. */
function turn(out, angle) {
  const [x, y, z] = POLE, c = Math.cos(angle), s = Math.sin(angle), t = 1 - c
  out[0] = t * x * x + c; out[1] = t * x * y + s * z; out[2] = t * x * z - s * y
  out[3] = t * x * y - s * z; out[4] = t * y * y + c; out[5] = t * y * z + s * x
  out[6] = t * x * z + s * y; out[7] = t * y * z - s * x; out[8] = t * z * z + c
}

export function createSky({ gl, store, world, air }) {
  const variant = define => program(gl, FULLSCREEN, `${define}\n${common}\n${GALAXY}${skyFrag}`)
  // all four compile with the page, so that dusk does not stall a frame
  const skies = KINDS.map(d => variant(d))
  const backdrop = variant('#define BACKDROP')
  let engraved = null           // the same three skies in ink, once somebody wants them
  const stars = program(gl, common + '\n' + GALAXY + starsVert, starsFrag)
  const empty = gl.createVertexArray()
  const celestial = new Float32Array(9)
  const drift = new Float32Array(2)
  // every picture has its own weather to begin with, and always the same. a live one
  // keeps the seed it had, and the clouds sail on
  let seed = null
  world.on('source', () => {
    if (seed === world.seed) return
    seed = world.seed
    drift[0] = world.seed % 9973 / 9973
    drift[1] = world.seed % 7919 / 7919
  })
  const head = new Float32Array(3), tail = new Float32Array(3)
  let meteor = 0

  /** Every few seconds, perhaps, something burns up. */
  function shoot(time) {
    const k = Math.floor(time / METEOR_EVERY)
    const age = (time - k * METEOR_EVERY - chance(k) * (METEOR_EVERY - METEOR_LASTS)) / METEOR_LASTS
    meteor = 0
    if (age < 0 || age > 1 || chance(k + 0.5) < 0.35) return
    const az = chance(k + 0.1) * 2 * Math.PI, fall = chance(k + 0.2) - 0.5
    const y = 0.35 + 0.4 * chance(k + 0.3)
    for (let end = 0; end < 2; end++) {
      const out = end ? tail : head
      const along = Math.max(0, age - end * 0.3) * 0.3
      const a = az + along * fall * 2.4
      const h = y - along * 0.7
      const flat = Math.sqrt(1 - h * h)
      out[0] = flat * Math.sin(a)
      out[1] = h
      out[2] = flat * Math.cos(a)
    }
    meteor = Math.sin(age * Math.PI)
  }

  return {
    update(f) {
      // integrated, not wind * time, so that a change of weather does not teleport the clouds
      drift[0] = (drift[0] + air.wind[0] * f.dt * 0.00035) % 1
      drift[1] = (drift[1] + air.wind[1] * f.dt * 0.00035) % 1
      shoot(f.time)
    },

    draw(f) {
      const { values: v } = store
      gl.bindVertexArray(empty)
      f.stats.draws++
      const inked = v.style === 'engraving'
      if (f.ortho || v.style === 'scan' || v.style === 'contour') {
        const u = backdrop.use()
        gl.uniform1i(u.uSheet, v.style === 'scan' ? 1 : inked || v.style === 'contour' ? 2 : 0)
        gl.drawArrays(gl.TRIANGLES, 0, 3)
        return
      }

      const airless = v.biome === 'lunar'
      const starry = airless || air.night > 0.4
      const sunHeight = air.sun[1]
      turn(celestial, v.tod / 100 * 2 * Math.PI)
      // the sun swells and reddens as it sinks
      const low = 1 - smoothstep(0.02, 0.36, sunHeight)
      const golden = airless ? 0 : Math.exp(-(((sunHeight - 0.03) / 0.17) ** 2))

      // a uniform a variant does not use is simply not there, and setting it does nothing
      if (inked) engraved ??= KINDS.map(d => variant(`#define ENGRAVED\n${d}`))
      const [noon, dark, black] = inked ? engraved : skies
      const u = (airless ? black : air.night > 0 ? dark : noon).use()
      gl.uniform4f(u.uDisc, lerp(1.6, 2.6, low), lerp(1.48, 1.05, low), lerp(1.15, 0.22, low), lerp(0.030, 0.043, low))
      gl.uniform1f(u.uGolden, golden)
      gl.uniform1f(u.uRisen, smoothstep(-0.09, 0, sunHeight))
      gl.uniform2fv(u.uDrift, drift)
      gl.uniformMatrix3fv(u.uCelestial, false, celestial)
      // one phase per picture, somewhere between gibbous and crescent
      const phase = ((world.seed % 997) / 997 < 0.5 ? -1 : 1) * (0.9 + (world.seed % 101) / 101)
      gl.uniform3f(u.uPhase, Math.sin(phase), 0.12, Math.cos(phase))
      gl.uniform4f(u.uMeteor, head[0], head[1], head[2], starry ? meteor : 0)
      gl.uniform3fv(u.uTail, tail)
      const clear = 1 - smoothstep(0.35, 0.75, air.cloud)
      gl.uniform1f(u.uAurora, AURORAL.has(v.biome) ? smoothstep(0.6, 1, air.night) * clear : 0)
      // wet air, rain mostly over, sun up but not high
      gl.uniform1f(u.uRainbow, clamp(air.wet, 0, 1) * (1 - smoothstep(0.3, 0.72, air.rain)) *
        smoothstep(0.02, 0.12, sunHeight) * (1 - smoothstep(0.5, 0.68, sunHeight)))
      // the mirror pass winds the other way round, which would cull the whole sky
      gl.disable(gl.CULL_FACE)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      gl.enable(gl.CULL_FACE)

      if (!starry) return
      const s = stars.use()
      gl.uniform1i(s.uAirless, airless ? 1 : 0)
      gl.uniform2fv(s.uDrift, drift)
      gl.uniformMatrix3fv(s.uCelestial, false, celestial)
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ONE, gl.ONE)
      gl.drawArrays(gl.POINTS, 0, STARS)
      gl.blendFunc(gl.ONE, gl.ZERO)
      gl.disable(gl.BLEND)
      f.stats.draws++
    },
  }
}
