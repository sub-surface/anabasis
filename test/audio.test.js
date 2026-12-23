import { test } from 'node:test'
import assert from 'node:assert/strict'
import { HARMONICS, rowHarmonics, pickTuning, thunderDelay, callFor } from '../src/audio/pure.js'
import { params } from '../src/audio/audio.js'
import { biomeOptions } from '../src/world/biomes.js'

const SIDE = 129
function picture(shade) {
  const p = new Uint8ClampedArray(SIDE * SIDE * 4)
  for (let y = 0; y < SIDE; y++) {
    for (let x = 0; x < SIDE; x++) p.fill(shade(x, y), (y * SIDE + x) * 4, (y * SIDE + x) * 4 + 3)
  }
  return p
}
const read = (p, row) => {
  const out = new Float32Array(HARMONICS + 1)
  return { bright: rowHarmonics(p, SIDE, row, out), out }
}

test('a flat row is a pure tone', () => {
  const { out, bright } = read(picture(() => 128), 3)
  assert.ok(Math.abs(bright - 128 / 255) < 1e-3)
  assert.equal(out[1], 1)
  for (let k = 2; k <= HARMONICS; k++) assert.ok(out[k] < 1e-3)
})

test('stripes in the picture are a harmonic in the sound', () => {
  const p = picture((x, y) => y === 5 ? 128 + 100 * Math.sin(2 * Math.PI * 7 * x / SIDE) : 0)
  const { out } = read(p, 5)
  for (let k = 2; k <= HARMONICS; k++) {
    if (k === 7) assert.ok(out[k] > 0.2)
    else assert.ok(out[k] < 0.02, `harmonic ${k}`)
  }
})

test('any row gives finite, bounded amplitudes', () => {
  const p = picture((x, y) => (x * 7919 + y * 104729) % 256)
  for (const row of [0, 64, 128]) {
    for (const a of read(p, row).out) assert.ok(a >= 0 && a <= 1)
  }
})

test('a picture always gets the same key, low and consonant', () => {
  for (const seed of [0, 1, 12345, 0x7fffffff, 0xffffffff]) {
    const a = pickTuning(seed)
    assert.deepEqual(a, pickTuning(seed))
    assert.ok(a.root > 70 && a.root < 125)
    for (const r of a.ratios) {
      assert.ok(r >= 1 && r < 2)
      // nothing a semitone from the root or the fifth
      assert.ok(r === 1 || r === 1.5 || (r > 1.1 && Math.abs(Math.log2(r / 1.5)) > 0.1))
    }
  }
  assert.ok(new Set([0, 256, 512, 768].map(s => pickTuning(s).name)).size === 4)
})

test('thunder takes longer from further off, but not for ever', () => {
  assert.equal(thunderDelay(0), 0)
  assert.ok(thunderDelay(100) > 0.5)
  assert.ok(thunderDelay(400) > thunderDelay(100))
  assert.equal(thunderDelay(1e6), 8)
})

test('nobody calls on the moon, and every other call is well formed', () => {
  for (const [biome] of biomeOptions) {
    for (const night of [0, 1]) {
      const call = callFor(biome, night)
      if (biome === 'lunar') assert.equal(call, null)
      if (call) assert.equal(call.length, 10)
    }
  }
})

test('sound is off until asked for, and never travels in a link', () => {
  const sound = params.find(p => p.id === 'sound')
  assert.equal(sound.value, false)
  assert.ok(sound.local)
})
