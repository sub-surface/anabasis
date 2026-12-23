// Time of day, biome and weather in; light, air and sky colours out. This is the
// only place that decides what colour the light is.

import { biomes } from '../world/biomes.js'
import { approach, clamp, lerp, smoothstep } from '../math.js'

const DAWN = [1.00, 0.62, 0.36], NOON = [1.00, 0.95, 0.86], MOON = [0.50, 0.62, 0.90]
// day for night: blue and legible, the way a film would shoot it
const NIGHT_SKY = [0.030, 0.048, 0.110], NIGHT_FOG = [0.085, 0.115, 0.190]
const GOLD_FOG = [0.80, 0.58, 0.44]

/** What each weather does. `fog` is where the fog slider goes when you pick it. */
export const weathers = {
  clear: { fog: 8, cloud: 0.25, rain: 0, wind: 0.5, sun: 1.0 },
  fog: { fog: 30, cloud: 0.55, rain: 0, wind: 0.3, sun: 0.85 },
  rain: { fog: 44, cloud: 0.9, rain: 0.7, wind: 1.0, sun: 0.45 },
  snow: { fog: 36, cloud: 0.85, rain: 0.6, wind: 0.6, sun: 0.6 },
  storm: { fog: 54, cloud: 1.0, rain: 1.0, wind: 2.2, sun: 0.28 },
}

const mix3 = (out, a, b, t) => {
  for (let i = 0; i < 3; i++) out[i] = lerp(a[i], b[i], t)
  return out
}

export function createAtmosphere(store) {
  const { values: v } = store
  const air = {
    /** towards the sun, and towards whichever of sun and moon is up */
    sun: new Float32Array(3), lamp: new Float32Array(3),
    lampColour: new Float32Array(3), ambient: new Float32Array(3),
    fog: new Float32Array(3), zenith: new Float32Array(3), horizon: new Float32Array(3),
    night: 0, cloud: 0, rain: 0, sunlight: 1,
    /** wind velocity, world units per second */
    wind: new Float32Array([6, 2]),
    /** 0 dry to 1 soaked; lags the rain */
    wet: 0,
    /** 0 to 1; weather sets it, everything that can see the sky shows it */
    flash: 0,
    /** the last lightning strike: `count` goes up by one each time, x and z say where */
    strike: { count: 0, x: 0, z: 0 },
  }

  air.update = dt => {
    if (v.cycle) store.set('tod', (v.tod + dt * v.pace * 0.02) % 100)
    const biome = biomes[v.biome], weather = weathers[v.weather]

    // weather rolls in; it does not switch
    const k = approach(dt, 1.5)
    air.cloud += (weather.cloud - air.cloud) * k
    air.rain += (weather.rain - air.rain) * k
    air.sunlight += (weather.sun - air.sunlight) * k
    // quick to wet, slow to dry: long enough for a rainbow
    const soaking = air.rain > 0.2 && v.weather !== 'snow'
    air.wet += ((soaking ? 1 : 0) - air.wet) * approach(dt, soaking ? 6 : 25)
    air.wind[0] += (weather.wind * 11 - air.wind[0]) * k
    air.wind[1] += (weather.wind * 4 - air.wind[1]) * k

    // midnight at 0 and 100, noon at 50; the sun's path leans south so shadows never vanish
    const a = (v.tod / 100 - 0.25) * 2 * Math.PI
    const s = Math.sin(a)
    const len = Math.hypot(Math.cos(a), s, 0.35)
    air.sun[0] = Math.cos(a) / len
    air.sun[1] = s / len
    air.sun[2] = 0.35 / len

    const day = smoothstep(-0.22, 0.14, s)
    const golden = Math.exp(-(((s - 0.04) / 0.17) ** 2))
    const up = s >= 0 ? 1 : -1
    air.night = 1 - day
    air.lamp[0] = air.sun[0] * up
    air.lamp[1] = air.sun[1] * up
    air.lamp[2] = up > 0 ? air.sun[2] : air.sun[2] * 0.6

    // both lights fade to nothing at the horizon, so swapping between them is invisible
    const strength = smoothstep(0, 0.16, Math.abs(s)) * air.sunlight
    if (up > 0) mix3(air.lampColour, NOON, DAWN, clamp(golden * 1.15, 0, 1))
    else air.lampColour.set(MOON)
    const power = up > 0 ? lerp(0.95, 1.1, golden) : 0.72
    for (let i = 0; i < 3; i++) air.lampColour[i] *= power * strength

    const airless = v.biome === 'lunar'
    mix3(air.zenith, NIGHT_SKY, biome.sky, day)
    mix3(air.horizon, NIGHT_FOG, biome.horizon, day)
    mix3(air.fog, NIGHT_FOG, biome.mist, day)
    if (!airless) {
      // the warmth stays near the ground, where the light has come furthest
      mix3(air.horizon, air.horizon, DAWN, golden * 0.38)
      mix3(air.fog, air.fog, GOLD_FOG, golden * 0.42)
    }
    // cloud drains the sky towards the colour of the fog
    const grey = air.cloud * 0.55 * (airless ? 0 : 1)
    const gloom = lerp(1, 0.62, clamp(1 - air.sunlight, 0, 1))
    mix3(air.zenith, air.zenith, air.fog, grey)
    mix3(air.horizon, air.horizon, air.fog, grey)
    for (let i = 0; i < 3; i++) {
      air.zenith[i] *= gloom
      air.horizon[i] *= gloom
      air.fog[i] *= gloom
      const sky = (air.zenith[i] + air.horizon[i]) * 0.5
      air.ambient[i] = airless ? 0.10 : 0.16 + sky * 0.52 + air.night * NIGHT_FOG[i] * 0.5
    }
  }

  return air
}
