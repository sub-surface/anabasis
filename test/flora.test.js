import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FLOATS, build, place, props, rulesFor } from '../src/render/props.js'
import { CELLS, SIDE } from '../src/world/heightfield.js'
import { SIZE } from '../src/world/world.js'
import { biomes } from '../src/world/biomes.js'

// a ramp from sea floor to summit, gentle on the west half and a cliff face in one band
const field = new Float32Array(SIDE * SIDE)
for (let z = 0; z < SIDE; z++) {
  for (let x = 0; x < SIDE; x++) field[z * SIDE + x] = x / CELLS * 0.6 + (z > 250 && z < 262 ? (z - 250) * 0.04 : z >= 262 ? 0.48 : 0)
}
const land = o => ({ seed: 1234, biome: 'alpine', density: 50, field, tint: null, scale: 220, sea: 0.24, line: 0.66, ...o })
const each = (groups, fn) => {
  for (const { rule, data } of groups) {
    for (let i = 0; i < data.length; i += 4) fn(rule, data[i], data[i + 1], data[i + 2])
  }
}
const count = groups => groups.reduce((n, g) => n + g.data.length / 4, 0)
const height = (x, z) => field[Math.round((z / SIZE + 0.5) * CELLS) * SIDE + Math.round((x / SIZE + 0.5) * CELLS)]

test('the same world always grows the same things', () => {
  for (const biome of Object.keys(biomes)) {
    assert.deepEqual(place(land({ biome })).map(g => [...g.data]), place(land({ biome })).map(g => [...g.data]), biome)
  }
  assert.notDeepEqual([...place(land())[0].data], [...place(land({ seed: 99 }))[0].data])
})

test('nothing grows outside its altitude or on a cliff', () => {
  for (const biome of Object.keys(biomes)) {
    each(place(land({ biome })), (rule, x, z, size) => {
      const y = (height(x, z) - 0.24) * 220
      assert.ok(size > 0, `${rule.prop} has no height`)
      assert.ok(!(z > -5 && z < 3), `${rule.prop} stands on the cliff at z ${z}`)
      // the singular things choose their own ground
      if (rule.cell === 12 && rule.p === 0.3) return
      assert.ok(y >= rule.y[0] - 0.01 && y <= rule.y[1] + 0.01, `${rule.prop} at height ${y}`)
      assert.ok((height(x, z) - 0.24) / 0.42 <= rule.line + 0.01, `${rule.prop} above its line`)
      if (rule.water) assert.ok(size <= -y + 0.01, `${rule.prop} breaks the surface`)
    })
  }
})

test('density scales the count, and zero means nothing at all', () => {
  assert.equal(count(place(land({ density: 0 }))), 0)
  const few = count(place(land({ density: 20 }))), some = count(place(land())), many = count(place(land({ density: 100 })))
  assert.ok(few > 0 && some > few * 1.5 && many > some * 1.3, `${few} ${some} ${many}`)
})

test('no biome exceeds the instance budget, and chunk runs cover each group', () => {
  const flat = new Float32Array(SIDE * SIDE).fill(0.3)
  for (const biome of Object.keys(biomes)) {
    const groups = place(land({ biome, density: 100, field: flat }))
    assert.ok(count(groups) <= 12500, `${biome}: ${count(groups)}`)
    for (const g of groups) assert.equal(g.start.at(-1), g.data.length / 4)
  }
})

test('the march leaves few traces, the moon none', () => {
  const finds = ['stele', 'spears', 'toppled']
  const flat = new Float32Array(SIDE * SIDE).fill(0.4)
  const found = biome => place(land({ biome, field: flat })).filter(g => finds.includes(g.rule.prop)).reduce((n, g) => n + g.data.length / 4, 0)
  assert.ok(found('desert') <= 3)
  assert.equal(found('lunar'), 0)
  assert.equal(count(place(land({ biome: 'lunar', field: flat })).filter(g => g.rule.prop === 'lander')), 1)
})

/** The triangle soup a mesh stands for. */
const soup = (name, far) => {
  const { vertices, indices } = build(name, far)
  return [...indices].map(i => vertices.subarray(i * FLOATS, (i + 1) * FLOATS))
}

test('every mesh is whole triangles with unit normals, standing near y = 0', () => {
  for (const name of props) {
    for (const far of [false, true]) {
      const corners = soup(name, far)
      assert.ok(corners.length && corners.length % 3 === 0, name)
      for (const v of corners) {
        assert.ok(Math.abs(Math.hypot(v[3], v[4], v[5]) - 1) < 1e-3, `${name} normal`)
        assert.ok(v[1] > -0.7 && v[1] < 1.35, `${name} height ${v[1]}`)
      }
    }
  }
  for (const biome of Object.keys(biomes)) for (const r of rulesFor(biome)) assert.ok(props.includes(r.prop), r.prop)
})

test('every cut-out faces the eye, or culling would swallow it', () => {
  for (const name of props) {
    const v = soup(name, true)
    for (let i = 0; i < v.length; i += 3) {
      const [a, b, c] = v.slice(i, i + 3)
      if (a[9] !== 4) continue
      assert.ok((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0, name)
    }
  }
})

test('solids face outwards', () => {
  // a closed surface wound counter-clockwise from outside encloses positive volume
  for (const name of ['boulder', 'sharp']) {
    const v = soup(name, false)
    let volume = 0
    for (let i = 0; i < v.length; i += 3) {
      const [a, b, c] = v.slice(i, i + 3)
      volume += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])
    }
    assert.ok(volume > 0, name)
  }
})
