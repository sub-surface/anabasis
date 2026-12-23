import { test } from 'node:test'
import assert from 'node:assert/strict'
import { erode, talus, HARDEST } from '../src/world/erosion.js'
import { blur, coast } from '../src/world/heightfield.js'
import { prng } from '../src/math.js'

const side = 129

/** A small island of the kind the program makes: blurred noise, far too spiky. */
function island() {
  const random = prng(7)
  const field = blur(Float32Array.from({ length: side * side }, random), 2.4, side)
  for (let i = 0; i < field.length; i++) field[i] = Math.min(1, Math.max(0, (field[i] - 0.5) * 4 + 0.5))
  coast(field, 0.6, side)
  return field
}

function run(age, seed = 1, field = island()) {
  const wear = new Float32Array(side * side)
  for (const _ of erode(field, wear, { age, seed, side })) { /* to the end */ }
  return { field, wear }
}

const unit = a => a.every(v => v >= 0 && v <= 1)

function steepest(field) {
  let most = 0
  for (let z = 0; z < side; z++) {
    for (let x = 0; x < side; x++) {
      const i = z * side + x
      if (x < side - 1) most = Math.max(most, Math.abs(field[i + 1] - field[i]))
      if (z < side - 1) most = Math.max(most, Math.abs(field[i + side] - field[i]))
    }
  }
  return most
}

test('the same seed wears the same way, another seed does not', () => {
  const a = run(0.45, 3), b = run(0.45, 3), c = run(0.45, 4)
  assert.deepEqual(a.field, b.field)
  assert.deepEqual(a.wear, b.wear)
  assert.notDeepEqual(a.field, c.field)
})

test('altitude and wear stay in [0, 1], whatever goes in', () => {
  const slab = new Float32Array(side * side).fill(1)
  const cliffs = Float32Array.from(island(), h => Math.floor(h * 4) / 4)
  const blown = Float32Array.from(island(), h => Math.min(1, h * 1.6))      // clipped highlights
  for (const field of [island(), blown, slab, cliffs, new Float32Array(side * side)]) {
    const out = run(1, 1, field)
    assert.ok(unit(out.field) && unit(out.wear))
  }
})

test('nothing is left standing much steeper than talus', () => {
  assert.ok(steepest(island()) > 2 * talus(0.45) * HARDEST, 'the input is spiky')
  // below that, a young land still keeps some of the picture's cliffs
  for (const age of [0.2, 0.45, 1]) assert.ok(steepest(run(age).field) < talus(age) * HARDEST * 1.2)
})

test('no pits: from every cell there is a way down to the border', () => {
  const { field } = run(0.45)
  for (let z = 1; z < side - 1; z++) {
    for (let x = 1; x < side - 1; x++) {
      const i = z * side + x
      const lowest = Math.min(...[-side - 1, -side, -side + 1, -1, 1, side - 1, side, side + 1].map(d => field[i + d]))
      assert.ok(lowest <= field[i] + 1e-7, `pit at ${x}, ${z}`)
    }
  }
})

test('wear is a network: a few cells are wet, most are not', () => {
  const { wear } = run(0.45)
  const share = where => wear.filter(where).length / wear.length
  assert.ok(share(w => w > 0.75) > 0.005 && share(w => w > 0.75) < 0.15)
  assert.ok(share(w => w < 0.2) > 0.5)
})

test('the older the land, the more it has changed', () => {
  const before = island()
  let last = 0
  for (const age of [0.05, 0.2, 0.45, 1]) {
    const { field } = run(age)
    const change = field.reduce((sum, h, i) => sum + Math.abs(h - before[i]), 0) / field.length
    assert.ok(change > last, `age ${age}: ${change} after ${last}`)
    last = change
  }
})

test('yields along the way and finishes in good time', () => {
  const field = island(), wear = new Float32Array(side * side)
  const start = performance.now()
  let yields = 0
  for (const _ of erode(field, wear, { age: 1, seed: 1, side })) yields++
  assert.ok(yields > 10)
  assert.ok(performance.now() - start < 3000)
})
