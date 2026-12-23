// Everything that falls, drifts or flies. The motion is all in the vertex shaders,
// a function of the particle's number and the time; this file only says how many,
// where the box is, and when lightning strikes.

import { program } from './gl.js'
import { createLife } from './life.js'
import { SIDE, CELLS } from '../world/heightfield.js'
import { SIZE } from '../world/world.js'
import { clamp, prng, smoothstep } from '../math.js'
import precipVert from './glsl/weather-precip.vert.glsl'
import motesVert from './glsl/weather-motes.vert.glsl'
import boltVert from './glsl/weather-bolt.vert.glsl'
import particleFrag from './glsl/weather-particle.frag.glsl'

export const params = [
  { id: 'motes', tab: 'sky', type: 'toggle', label: 'drifting air', value: true, legacy: false },
  { id: 'life', tab: 'world', type: 'toggle', label: 'wildlife', value: true, legacy: false },
]

// biome -> [behaviour in weather-motes.vert, how many]
const MOTES = {
  volcanic: [1, 1600], toxic: [2, 1100], desert: [3, 3200],
  verdant: [4, 1800], tundra: [5, 1200], megastructure: [6, 25 * 48],
}
const BOLT_VERTICES = (40 + 6 * 10) * 6
const BOLT_SECONDS = 0.22, FLASH_SECONDS = 0.45
const CANDIDATES = 96            // places considered for a strike

/** The brightness of a strike `age` seconds old: one hit, a dip, a second, gone. */
function envelope(age) {
  if (age >= FLASH_SECONDS) return 0
  if (age < 0.07) return 1 - age * 6
  if (age < 0.12) return 0.15
  const tail = (FLASH_SECONDS - age) / (FLASH_SECONDS - 0.12)
  return 0.85 * tail * tail
}

export function createWeather(context) {
  const { gl, store, world, camera, air } = context
  const { values: v } = store
  const precip = program(gl, precipVert, particleFrag)
  const motes = program(gl, motesVert, particleFrag)
  const bolt = program(gl, boltVert, particleFrag)
  const empty = gl.createVertexArray()
  const life = createLife(context)
  const calm = matchMedia('(prefers-reduced-motion: reduce)')

  const drift = new Float64Array(2)
  let snow = v.weather === 'snow'

  // --- lightning ---
  let random = prng(1), seeded = -1
  let wait = 2, age = 1e3, visible = false, strength = 0, seed = 0
  const top = new Float32Array(3), foot = new Float32Array(3)

  /** A high place to hit, half the time one you are looking at. */
  function aim() {
    const facing = random() < 0.5
    // past this the storm's own fog swallows the hill, and the bolt ends in mid air
    const horizon = 170
    let best = -1
    for (let i = 0; i < CANDIDATES; i++) {
      const cx = Math.floor(random() * SIDE), cz = Math.floor(random() * SIDE)
      const x = (cx / CELLS - 0.5) * SIZE, z = (cz / CELLS - 0.5) * SIZE
      const h = world.field[cz * SIDE + cx]
      let score = h * h * h * h * (0.3 + random())
      const dx = x - camera.eye[0], dz = z - camera.eye[2], away = Math.hypot(dx, dz)
      if (away > horizon) score *= horizon / away * 0.2
      if (facing) {
        const ahead = (dx * Math.sin(camera.yaw) + dz * Math.cos(camera.yaw)) / (away || 1)
        if (ahead < 0.8 || away < 90) score *= 0.001
      }
      if (score > best) {
        best = score
        foot[0] = x
        foot[2] = z
      }
    }
    foot[1] = Math.max(world.groundAt(foot[0], foot[2]), world.waterY)
    top[0] = foot[0] + (random() - 0.5) * 110
    top[1] = Math.max(foot[1] + 230, world.waterY + world.scale * 0.5 + 170)
    top[2] = foot[2] + (random() - 0.5) * 110
  }

  function lightning(dt) {
    if (seeded !== world.seed) random = prng((seeded = world.seed) ^ 0x51a7)
    age += dt
    const stormy = v.weather === 'storm' && v.biome !== 'lunar' && air.rain > 0.6
    if (stormy && (wait -= dt) <= 0) {
      wait = 3 + random() * 7
      age = 0
      seed = random() * 100
      // some of them stay up in the cloud: light, no bolt, no thunder to speak of
      visible = random() < 0.7
      strength = visible ? 1 : 0.35 + random() * 0.25
      if (visible) {
        aim()
        air.strike.count++
        air.strike.x = foot[0]
        air.strike.z = foot[2]
      }
    }
    if (!calm.matches) air.flash = strength * envelope(age)
    // no flicker for those who asked for none: one soft swell and away
    else air.flash = age < 0.8 ? 0.25 * strength * Math.sin(age / 0.8 * Math.PI) : 0
  }

  // --- drawing ---
  function blend(on) {
    if (on) {
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      gl.disable(gl.CULL_FACE)
      gl.depthMask(false)
    } else {
      gl.disable(gl.BLEND)
      gl.enable(gl.CULL_FACE)
      gl.depthMask(true)
    }
  }

  function tint(u) {
    const scan = v.style === 'scan'
    gl.uniform3f(u.uTint, 0, scan ? 0.9 : 0, scan ? 1 : 0)
  }

  function drawPrecipitation(f) {
    if (air.rain < 0.02 || v.biome === 'lunar') return
    const u = precip.use()
    const amount = Math.min(1, air.rain)
    let drops, splashes = 0
    if (f.ortho) {
      // over the model and nowhere else
      const low = world.waterY
      gl.uniform3f(u.uOrigin, -SIZE / 2, low, -SIZE / 2)
      gl.uniform3f(u.uBox, SIZE, world.scale * 0.6 + 60, SIZE)
      drops = Math.round((snow ? 3200 : 2600) * amount)
    } else {
      const wide = snow ? 60 : 70, tall = 44, lead = wide * 0.3
      const x = camera.eye[0] + Math.sin(camera.yaw) * lead, z = camera.eye[2] + Math.cos(camera.yaw) * lead
      const y = camera.eye[1] + Math.sin(camera.pitch) * lead
      gl.uniform3f(u.uOrigin, x - wide / 2, y - tall / 2, z - wide / 2)
      gl.uniform3f(u.uBox, wide, tall, wide)
      drops = Math.round((snow ? 7000 : 4400) * amount * amount)
      // nothing splashes if you are far above it all
      if (!snow && camera.eye[1] - Math.max(world.groundAt(camera.eye[0], camera.eye[2]), world.waterY) < 45) {
        splashes = Math.round(420 * amount)
      }
    }
    gl.uniform2f(u.uDrift, drift[0], drift[1])
    gl.uniform1i(u.uDrops, drops)
    gl.uniform1i(u.uSnow, snow ? 1 : 0)
    tint(u)
    if (snow) gl.drawArrays(gl.POINTS, 0, drops)
    else gl.drawArrays(gl.LINES, 0, (drops + splashes) * 2)
    f.stats.draws++
  }

  function drawMotes(f) {
    const kind = MOTES[v.biome]
    if (!v.motes || !kind || f.ortho || v.style === 'scan') return
    const amount = 1 - smoothstep(0.02, 0.3, air.rain)
    if (amount <= 0) return
    const [behaviour, n] = kind
    const u = motes.use()
    const lead = 24
    gl.uniform3f(u.uCentre,
      camera.eye[0] + Math.sin(camera.yaw) * lead, camera.eye[1],
      camera.eye[2] + Math.cos(camera.yaw) * lead)
    gl.uniform2f(u.uDrift, drift[0], drift[1])
    gl.uniform1i(u.uKind, behaviour)
    gl.uniform1i(u.uCount, n)
    gl.uniform1f(u.uAmount, amount)
    gl.drawArrays(gl.TRIANGLES, 0, n * 6)
    f.stats.triangles += n * 2
    f.stats.draws++
  }

  function drawBolt(f) {
    if (!visible || age >= BOLT_SECONDS) return
    const u = bolt.use()
    gl.uniform3fv(u.uTop, top)
    gl.uniform3fv(u.uFoot, foot)
    gl.uniform1f(u.uSeed, seed)
    gl.uniform1f(u.uBright, calm.matches ? 0.7 : clamp(envelope(age) * 1.4, 0.55, 1))
    tint(u)
    gl.drawArraysInstanced(gl.TRIANGLES, 0, BOLT_VERTICES, 2)
    f.stats.triangles += BOLT_VERTICES / 3 * 2
    f.stats.draws++
  }

  return {
    update(f) {
      if (v.weather === 'snow') snow = true
      else if (v.weather === 'rain' || v.weather === 'storm') snow = false
      // integrated, not wind x time: the wind changes, and the air must not jump
      drift[0] += air.wind[0] * f.dt
      drift[1] += air.wind[1] * f.dt
      lightning(f.dt)
      life.update(f)
    },
    draw(f) {
      life.draw(f)
      if (f.mirror) return
      gl.bindVertexArray(empty)
      blend(true)
      drawMotes(f)
      drawPrecipitation(f)
      drawBolt(f)
      blend(false)
    },
  }
}
