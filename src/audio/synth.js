// The whole soundscape, synthesised. Every node is built once, here, and afterwards
// only its parameters are scheduled: nothing to leak, nothing allocated per frame.
//
// Loudness ends in a soft ceiling that cannot exceed -6 dBFS, whatever goes in.

import { clamp, prng } from '../math.js'
import { SIZE } from '../world/world.js'
import { HARMONICS, rowHarmonics, pickTuning, thunderDelay, callFor } from './pure.js'

const CEILING = 0.48          // -6.4 dBFS
const STEP = 0.095            // seconds between control ticks

export function createSynth(ctx, { store, world, camera, air }) {
  const { values: v } = store
  const random = prng(world.seed ^ 0x5eed)
  let t = ctx.currentTime     // when this tick's changes take effect

  // --- nodes ---
  const to = (param, value, tau = 0.3) => param.setTargetAtTime(value, t, tau)
  const gain = (value, out) => {
    const n = ctx.createGain()
    n.gain.value = value
    if (out) n.connect(out)
    return n
  }
  const filter = (type, frequency, out, Q = 0.7) => {
    const n = ctx.createBiquadFilter()
    n.type = type
    n.frequency.value = frequency
    n.Q.value = Q
    n.connect(out)
    return n
  }
  const panner = out => {
    const n = ctx.createStereoPanner()
    n.connect(out)
    return n
  }
  const osc = (type, frequency, out) => {
    const n = ctx.createOscillator()
    n.type = type
    n.frequency.value = frequency
    n.connect(out)
    n.start()
    return n
  }
  const loop = (data, out, offset = 0) => {
    const n = ctx.createBufferSource()
    n.buffer = ctx.createBuffer(1, data.length, ctx.sampleRate)
    n.buffer.copyToChannel(data, 0)
    n.loop = true
    n.connect(out)
    n.start(0, offset)
    return n
  }

  // --- the end of the line: damping, glue, ceiling, volume ---
  const fade = gain(0, ctx.destination)
  const ceiling = ctx.createWaveShaper()
  ceiling.curve = Float32Array.from({ length: 1025 }, (_, i) => CEILING * Math.tanh((i / 512 - 1) / CEILING))
  ceiling.connect(fade)
  const comp = ctx.createDynamicsCompressor()
  comp.threshold.value = -12
  comp.ratio.value = 3
  comp.attack.value = 0.02
  comp.release.value = 0.4
  comp.connect(ceiling)
  const master = filter('lowpass', 18000, comp, 0)

  const noise = new Float32Array(ctx.sampleRate * 5.3 | 0)
  for (let i = 0; i < noise.length; i++) noise[i] = random() * 2 - 1
  const hiss = gain(1)                       // every noisy voice taps this one loop
  loop(noise, hiss)
  /** noise -> filter -> gain -> out */
  const band = (type, frequency, Q, out) => {
    const level = gain(0, out)
    const f = filter(type, frequency, level, Q)
    hiss.connect(f)
    return { f: f.frequency, g: level.gain }
  }

  // --- what the ear knows about where it is, refreshed every tick ---
  const here = { alt: 0, shore: 0, shorePan: 0, ridge: 0, above: 0 }
  const RADII = [8, 20, 40, 80, 150]
  function listen() {
    const [x, y, z] = camera.eye
    const rx = -Math.cos(camera.yaw), rz = Math.sin(camera.yaw)     // the listener's right
    const ground = world.groundAt(x, z), sea = world.waterY
    let ring = 0, wet = 0, side = 0, nearest = 1e4
    for (let a = 0; a < 8; a++) {
      const dx = Math.sin(a * Math.PI / 4), dz = Math.cos(a * Math.PI / 4)
      ring += world.groundAt(x + dx * 40, z + dz * 40) / 8
      for (const r of RADII) {
        const px = x + dx * r, pz = z + dz * r
        if (Math.abs(px) < SIZE / 2 && Math.abs(pz) < SIZE / 2 && world.groundAt(px, pz) > sea) continue
        wet += 1 / r
        side += (dx * rx + dz * rz) / r
        nearest = Math.min(nearest, r)
        break
      }
    }
    here.alt = clamp((y - sea) / (world.scale * 0.7 + 1), 0, 1)
    here.ridge = clamp((ground - ring) / 20, 0, 1)
    here.above = y - Math.max(ground, sea)
    here.shore = ground < sea ? 1 : Math.exp(-nearest / 70)
    here.shorePan = wet ? clamp(side / wet, -1, 1) * 0.8 : 0
  }

  // --- wind, or in vacuum the sound of your own suit ---
  function wind() {
    const pan = panner(master)
    const low = band('bandpass', 320, 0.8, pan)
    const high = band('bandpass', 1400, 1.2, pan)
    const howl = band('bandpass', 560, 22, pan)
    const p = random() * 6.3, q = random() * 6.3
    return vacuum => {
      const gust = 0.75 + 0.45 * Math.sin(t * 0.37 + p) * Math.sin(t * 0.13 + q) + 0.15 * Math.sin(t * 1.1 + q)
      const speed = clamp(Math.hypot(air.wind[0], air.wind[1]) / 26, 0, 1)
      const force = vacuum ? 0 : (0.12 + speed * 0.6 + here.alt * 0.3 + here.ridge * 0.2) * gust
      to(low.g, force * 0.5, 0.5)
      to(low.f, 220 + force * 320, 0.5)
      to(high.g, force * force * 0.16, 0.5)
      to(high.f, 900 + force * 1100, 0.5)
      to(howl.g, vacuum ? 0 : here.ridge * speed * gust * 1.6, 0.8)
      to(howl.f, 430 + gust * 190, 1.2)
      to(pan.pan, (-air.wind[0] * Math.cos(camera.yaw) + air.wind[1] * Math.sin(camera.yaw)) / 60, 1)
    }
  }

  function suit() {
    const breath = band('bandpass', 850, 1.4, master)
    const hum = gain(0, master)
    osc('sine', 55, hum)
    osc('sine', 110.2, gain(0.3, hum))
    let next = 0
    return vacuum => {
      to(hum.gain, vacuum ? 0.035 : 0, 1)
      if (!vacuum || t < next) return
      next = t + 4.6
      for (const [at, f, level] of [[0, 1000, 0.09], [2, 600, 0.06]]) {
        breath.f.setTargetAtTime(f, t + at, 0.2)
        breath.g.setTargetAtTime(level, t + at, 0.35)
        breath.g.setTargetAtTime(0, t + at + 1.2, 0.25)
      }
    }
  }

  // --- the sea, one wave at a time; lava where the sea is lava; ice where it is ice ---
  function sea() {
    const pan = panner(master)
    const level = gain(0, pan)
    const swell = gain(0.25, level)
    const tone = filter('lowpass', 500, swell)
    hiss.connect(tone)
    let next = 0
    return () => {
      const lava = v.biome === 'volcanic'
      const reach = here.shore * (1 - here.alt * 0.75)
      const size = { lunar: 0, tundra: 0.25, saltflat: 0.3, volcanic: 1.6 }[v.biome] ?? 0.8
      to(level.gain, reach * size, 0.8)
      to(pan.pan, here.shorePan, 0.8)
      if (t < next) return
      const period = 6 + random() * 5, peak = 0.5 + random() * 0.5
      next = t + period
      swell.gain.setTargetAtTime(lava ? 0.6 : peak, t, period * 0.14)
      swell.gain.setTargetAtTime(lava ? 0.45 : 0.14, t + period * 0.4, period * 0.18)
      tone.frequency.setTargetAtTime(lava ? 110 : 500 + peak * 1600, t, period * 0.15)
      tone.frequency.setTargetAtTime(lava ? 70 : 320, t + period * 0.4, period * 0.2)
    }
  }

  // --- rain: a wall of noise and separate drops; snow takes sound away ---
  function rain() {
    const low = filter('lowpass', 5500, master)
    const wall = band('highpass', 2200, 0.4, low)
    const drops = gain(0, master)
    const ticks = new Float32Array(ctx.sampleRate * 3.7 | 0)
    for (let n = 0; n < 130; n++) {
      const at = random() * (ticks.length - 400) | 0, loud = random() ** 3, ring = 0.2 + random() * 0.5
      for (let i = 0; i < 400; i++) ticks[at + i] += Math.sin(i * ring) * loud * Math.exp(-i / 60)
    }
    loop(ticks, drops)
    return vacuum => {
      const snow = v.weather === 'snow'
      const amount = vacuum || snow ? 0 : air.rain
      to(wall.g, amount * amount * 0.07, 1)
      to(drops.gain, amount * 0.22, 1)
      to(master.frequency, snow ? 900 : 18000, 2)
    }
  }

  // --- thunder: two voices, so that a second strike does not cut off the first ---
  function thunder() {
    const voices = [0, 1].map(() => {
      const pan = panner(master)
      return { pan: pan.pan, ...band('lowpass', 200, 0.5, pan) }
    })
    let seen = air.strike.count, last = t
    return vacuum => {
      // strikes that happened while the sound was off are not owed to anyone
      if (t - last > 1) seen = air.strike.count
      last = t
      if (air.strike.count === seen) return
      seen = air.strike.count
      if (vacuum) return
      const dx = air.strike.x - camera.eye[0], dz = air.strike.z - camera.eye[2]
      const distance = Math.hypot(dx, dz), near = Math.exp(-distance / 220)
      const at = t + thunderDelay(distance)
      const { g, f, pan } = voices[seen & 1]
      g.cancelScheduledValues(at)
      f.cancelScheduledValues(at)
      pan.setTargetAtTime((-dx * Math.cos(camera.yaw) + dz * Math.sin(camera.yaw)) / (distance + 1) * 0.7, t, 0.05)
      // the crack is only there if it was close
      f.setTargetAtTime(250 + 6000 * near * near, at, 0.005)
      g.setTargetAtTime(0.6 + near * 1.8, at, 0.004 + (1 - near) * 0.25)
      f.setTargetAtTime(130, at + 0.15, 0.6)
      for (let i = 1; i < 9; i++) {
        g.setTargetAtTime((0.3 + random()) * (1 - i / 9), at + i * (0.25 + (1 - near) * 0.2), 0.12)
      }
      g.setTargetAtTime(0, at + 3 + (1 - near) * 2, 0.7)
    }
  }

  // --- whatever lives here; sparse is the word ---
  function creatures() {
    const pan = panner(master)
    const env = gain(0, pan)
    const tone = filter('bandpass', 1000, env, 1.2)
    const voice = osc('sine', 440, tone)
    const drone = gain(0, master)
    osc('sawtooth', 41.2, filter('lowpass', 160, drone, 3))
    let next = t + 2
    return () => {
      to(drone.gain, v.biome === 'megastructure' ? 0.05 : 0, 2)
      const call = callFor(v.biome, air.night)
      if (t < next) return
      if (!call) { next = t + 2; return }
      const [wave, from, upto, length, notes, spacing, loud, centre, gapLo, gapHi] = call
      voice.type = wave
      tone.frequency.setValueAtTime(centre, t)
      pan.pan.setTargetAtTime(random() * 1.6 - 0.8, t, 0.01)
      const pitch = 0.9 + random() * 0.2, level = loud * (0.4 + random() * 0.6) * (1 - here.alt * 0.5)
      for (let i = 0; i < notes; i++) {
        const at = t + 0.03 + i * spacing
        voice.frequency.setValueAtTime(from * pitch, at)
        voice.frequency.exponentialRampToValueAtTime(upto * pitch, at + length)
        env.gain.setTargetAtTime(level, at, length * 0.15)
        env.gain.setTargetAtTime(0, at + length * 0.7, length * 0.15)
      }
      next = t + notes * spacing + gapLo + random() * (gapHi - gapLo)
    }
  }

  function footsteps() {
    const step = band('lowpass', 600, 1, master)
    let x = camera.eye[0], z = camera.eye[2], next = 0
    return vacuum => {
      const moved = Math.hypot(camera.eye[0] - x, camera.eye[2] - z)
      x = camera.eye[0]
      z = camera.eye[2]
      // a jump is a new place, not a stride
      if (t < next || moved < 1 || moved > 40 || here.above > 7) return
      next = t + (moved > 10 ? 0.32 : 0.48)
      step.f.setTargetAtTime(vacuum ? 180 : v.weather === 'snow' ? 2500 : 400 + random() * 500, t, 0.005)
      step.g.setTargetAtTime(vacuum ? 0.25 : 0.35, t, 0.008)
      step.g.setTargetAtTime(0, t + 0.04, 0.035)
    }
  }

  // --- the picture, read aloud ---
  // The row of the photograph you are standing on is the waveform of a slow chord.
  // Two banks of identical oscillators; a new row goes into the silent one and they
  // crossfade, which stays in phase because both were started and tuned together.
  function picture() {
    const level = gain(0, master)
    const room = ctx.createConvolver()
    room.buffer = impulse(4.5)
    room.connect(gain(0.9, level))
    const tone = filter('lowpass', 500, level, 0.3)
    tone.connect(room)

    const banks = [1, 0].map(on => {
      const out = gain(on, tone)
      // root, fifth, and a slow upper voice
      const oscs = [0.5, 0.3, 0.16].map(g => osc('sine', 110, gain(g, out)))
      return { out: out.gain, oscs }
    })
    const amps = new Float32Array(HARMONICS + 1), zero = new Float32Array(HARMONICS + 1)
    let front = 0, shown = '', changeAt = 0, noteAt = 0, seed, tuning

    function read(bank, row) {
      const bright = rowHarmonics(world.tint.data, world.tint.width, row, amps)
      const wave = ctx.createPeriodicWave(zero, amps)
      for (const o of bank.oscs) o.setPeriodicWave(wave)
      tone.frequency.setTargetAtTime(350 + bright * 1400, t, 2)
    }

    function retune() {
      seed = world.seed
      tuning = pickTuning(seed)
      for (const { oscs } of banks) {
        to(oscs[0].frequency, tuning.root, 1.5)
        to(oscs[1].frequency, tuning.root * 1.5, 1.5)
      }
      noteAt = 0
    }

    return () => {
      to(level.gain, (v.voice / 100) ** 1.5 * 0.2, 0.5)
      if (world.seed !== seed) retune()
      if (t >= noteAt) {
        noteAt = t + 14 + random() * 14
        const ratio = tuning.ratios[1 + (random() * (tuning.ratios.length - 1) | 0)]
        for (const { oscs } of banks) to(oscs[2].frequency, tuning.root * 2 * ratio, 2.5)
      }
      // every 8 world units is a different enough row; no faster than the crossfade
      const width = world.tint.width
      const row = Math.round(clamp(camera.eye[2] / SIZE + 0.5, 0, 1) * 100) * (width - 1) / 100 | 0
      const key = `${world.tintVersion}:${row}`
      if (key === shown || t < changeAt) return
      shown = key
      changeAt = t + 2
      front ^= 1
      read(banks[front], row)
      for (let i = 0; i < 2; i++) to(banks[i].out, i === front ? 1 : 0, 0.4)
    }
  }

  /** A long dark hall: decaying noise, duller as it goes, different in each ear. */
  function impulse(seconds) {
    const n = seconds * ctx.sampleRate | 0
    const buffer = ctx.createBuffer(2, n, ctx.sampleRate)
    for (let c = 0; c < 2; c++) {
      const data = buffer.getChannelData(c)
      let low = 0
      for (let i = 0; i < n; i++) {
        low += (random() * 2 - 1 - low) * (0.5 - 0.45 * i / n)
        data[i] = low * Math.exp(-5 * i / n) * Math.min(1, i / 400)
      }
    }
    return buffer
  }

  const parts = [wind(), suit(), sea(), rain(), thunder(), creatures(), footsteps(), picture()]
  let due = 0, tap

  return {
    /** call as often as you like; does its work ten times a second */
    update() {
      if (ctx.currentTime < due) return
      due = ctx.currentTime + STEP
      t = ctx.currentTime + 0.02
      listen()
      const vacuum = v.biome === 'lunar'
      for (const part of parts) part(vacuum)
    },
    /** everything you hear, for a film to record */
    get stream() {
      if (!tap) fade.connect(tap = ctx.createMediaStreamDestination())
      return tap.stream
    },
    /** master level, 0 to 1; always glides there */
    level(x) {
      fade.gain.setTargetAtTime(x, ctx.currentTime, 0.1)
    },
  }
}
