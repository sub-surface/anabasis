// The sea, and what stands in for it in worlds that have none.

import { program } from './gl.js'
import { approach } from '../math.js'
import { biomes } from '../world/biomes.js'
import waterVert from './glsl/water.vert.glsl'
import waterFrag from './glsl/water.frag.glsl'

export const params = [
  { id: 'swell', tab: 'world', group: 'surface', type: 'range', label: 'wave height',
    min: 0, max: 200, value: 100, random: [50, 150] },
]

// Which surface the shader is built for. The ids are the shader's.
const SEA = 0, CORAL = 1, LAVA = 2, BRINE = 3, DUST = 4, OIL = 5

// swell: how much it moves    murk: how fast the bed is lost with depth
// mirror: share of the reflection that survives    colours: which of the biome's to use
const sea = { kind: SEA, swell: 1, murk: 0.09, mirror: 1, colours: ['water', 'shallow'] }
const kinds = {
  coral: { ...sea, kind: CORAL, swell: 0.7, murk: 0.045 },
  volcanic: { ...sea, kind: LAVA, swell: 0, mirror: 0 },
  saltflat: { ...sea, kind: BRINE, swell: 0.06, colours: ['bed', 'snow'] },
  lunar: { ...sea, kind: DUST, swell: 0, mirror: 0, colours: ['shore', 'high'] },
  toxic: { ...sea, kind: OIL, swell: 0.3, murk: 0.3, mirror: 0.6 },
  megastructure: { ...sea, swell: 0.18, murk: 0.22, mirror: 1.5 },
}

export function createWater({ gl, store, air }) {
  const { values: v } = store
  // built as they are first needed: most visits only ever see one or two
  const programs = []
  function build(key) {
    const defines = `#define KIND ${key >> 4}\n` + (key & 1 ? '#define RAIN\n' : '') + (key & 2 ? '#define ICE\n' : '')
      + (key & 4 ? '#define ENGRAVED\n' : '') + (key & 8 ? '#define CHARTED\n' : '')
    return program(gl, waterVert, defines + waterFrag)
  }
  const empty = gl.createVertexArray()
  // how far the surface has been carried by the wind: integrated, because
  // wind * time would jump whenever the weather changed the wind
  const flow = new Float32Array(2)
  let freeze = 0, biome = ''

  return {
    update(f) {
      flow[0] += air.wind[0] * f.dt
      flow[1] += air.wind[1] * f.dt
      const target = v.weather === 'snow' || v.biome === 'tundra' ? 1 : 0
      // weather freezes the sea over a few seconds; another world arrives as it is
      if (biome !== v.biome) freeze = target
      else freeze += (target - freeze) * approach(f.dt, 2)
      biome = v.biome
    },

    draw(f) {
      if (f.mirror || v.style === 'scan') return
      const kind = kinds[v.biome] ?? sea
      const colours = biomes[v.biome]
      const ice = freeze < 0.005 ? 0 : freeze
      // the air's `rain` is precipitation of either sort, and snow makes no rings
      const rain = v.weather === 'snow' ? 0 : air.rain
      const key = v.style === 'contour' ? 8      // on a chart all seas are one
        : kind.kind << 4 | (v.style === 'engraving' ? 4 : 0) | (ice > 0 ? 2 : 0) | (rain > 0.01 ? 1 : 0)
      const u = (programs[key] ??= build(key)).use()
      gl.uniform3fv(u.uDeep, colours[kind.colours[0]])
      gl.uniform3fv(u.uShallow, colours[kind.colours[1]])
      gl.uniform4f(u.uSurface, kind.swell * v.swell / 100, kind.murk,
        f.reflecting ? kind.mirror : 0, ice)
      gl.uniform3f(u.uFlow, flow[0], flow[1], rain)
      gl.bindVertexArray(empty)
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
      gl.disable(gl.CULL_FACE)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      gl.enable(gl.CULL_FACE)
      gl.disable(gl.BLEND)
      f.stats.draws++
    },
  }
}
