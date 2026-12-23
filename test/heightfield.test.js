import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SIDE, luminance, blur, coast, curves, sample } from '../src/world/heightfield.js'

test('luminance spans [0, 1] and ignores alpha', () => {
  const rgba = new Uint8ClampedArray(SIDE * SIDE * 4)
  rgba.set([255, 255, 255, 0], 4)
  const h = luminance(rgba)
  assert.equal(h[0], 0)
  assert.ok(Math.abs(h[1] - 1) < 1e-6)
})

test('blur keeps the mean and lowers the peak', () => {
  const side = 33, f = new Float32Array(side * side)
  f[16 * side + 16] = 1
  const g = blur(f, 2, side)
  const sum = a => a.reduce((x, y) => x + y, 0)
  assert.ok(Math.abs(sum(g) - 1) < 1e-4)
  assert.ok(g[16 * side + 16] < 0.1)
  assert.ok(Math.abs(g[16 * side + 13] - g[13 * side + 16]) < 1e-7, 'and is symmetric')
})

test('every relief curve maps [0, 1] into [0, 1]', () => {
  for (const f of Object.values(curves)) {
    for (let h = 0; h <= 1; h += 0.01) assert.ok(f(h) >= 0 && f(h) <= 1)
  }
})

test('coast drowns the border and spares the middle', () => {
  const side = 65, f = new Float32Array(side * side).fill(0.7)
  coast(f, 1, side)
  for (let i = 0; i < side; i++) assert.ok(f[i] < 1e-6 && f[i * side] < 1e-6)
  assert.ok(Math.abs(f[32 * side + 32] - 0.7) < 1e-6)
  const g = new Float32Array(side * side).fill(0.7)
  coast(g, 0, side)
  assert.ok(g.every(h => h === Math.fround(0.7)), 'and zero is the original hard-edged slab')
})

test('sample hits samples exactly, interpolates between, clamps outside', () => {
  const f = Float32Array.from([0, 1, 2, 3])
  assert.equal(sample(f, 1, 1, 2), 3)
  assert.equal(sample(f, 0.5, 0.5, 2), 1.5)
  assert.equal(sample(f, -9, 99, 2), 2)
})
