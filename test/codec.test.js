import { test } from 'node:test'
import assert from 'node:assert/strict'
import { encode, decode } from '../src/sources/codec.js'
import { prng } from '../src/math.js'

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

/** hills, a hard edge and some grain: easy and hard things for a DCT */
function picture(side, seed = 1) {
  const random = prng(seed), rgba = new Uint8ClampedArray(side * side * 4)
  for (let z = 0; z < side; z++) {
    for (let x = 0; x < side; x++) {
      const u = x / side, v = z / side
      const h = 110 + 70 * Math.sin(u * 7) * Math.cos(v * 5) + (u > v ? 40 : -20) + random() * 20
      rgba.set([h + 20, h, h - 30, 255], (z * side + x) * 4)
    }
  }
  return rgba
}

/** PSNR of luminance, the reference box-filtered to the decoded size */
function psnr(source, side, out) {
  let error = 0
  const lum = (d, i) => d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114
  for (let z = 0; z < out.side; z++) {
    for (let x = 0; x < out.side; x++) {
      const sx = Math.floor((x + 0.5) * side / out.side), sz = Math.floor((z + 0.5) * side / out.side)
      error += (lum(source, (sz * side + sx) * 4) - lum(out.rgba, (z * out.side + x) * 4)) ** 2
    }
  }
  return 10 * Math.log10(255 ** 2 / (error / out.side ** 2))
}

test('a picture survives the link', () => {
  const rgba = picture(513)
  const text = encode(rgba, 513)
  assert.match(text, /^1[A-Za-z0-9_-]+$/)
  assert.ok(text.length <= 1500, `${text.length} characters`)
  const out = decode(text)
  assert.equal(out.rgba.length, out.side * out.side * 4)
  assert.ok(psnr(rgba, 513, out) > 24, `${psnr(rgba, 513, out)} dB`)
})

test('noise, flat and tiny pictures stay within budget', () => {
  const random = prng(7)
  const noise = Uint8ClampedArray.from({ length: 256 * 256 * 4 }, () => random() * 256)
  assert.ok(encode(noise, 256).length <= 1500)
  for (const [side, value] of [[1, 0], [64, 255], [513, 128]]) {
    const out = decode(encode(new Uint8ClampedArray(side * side * 4).fill(value), side))
    assert.ok(Math.abs(out.rgba[0] - value) <= 1)
  }
})

test('encoding is deterministic', () => {
  assert.equal(encode(picture(128), 128), encode(picture(128), 128))
})

test('garbage and damage decode to null, quickly', () => {
  const good = encode(picture(128), 128)
  const start = performance.now()
  for (const bad of ['', '1', '2abc', 'hello', '1%%%%%%%%%%', '1' + 'A'.repeat(1e6), null, undefined, 42]) {
    assert.equal(decode(bad), null)
  }
  const random = prng(3)
  const letters = n => Array.from({ length: n }, () => ALPHABET[Math.floor(random() * 64)]).join('')
  for (let i = 0; i < 3000; i++) assert.equal(decode('1' + letters(Math.floor(random() * 2000))), null)
  for (let n = 0; n < good.length; n++) assert.equal(decode(good.slice(0, n)), null)
  for (let i = 1; i < good.length; i += 7) {
    const other = ALPHABET[(ALPHABET.indexOf(good[i]) + 1 + Math.floor(random() * 63)) % 64]
    const out = decode(good.slice(0, i) + other + good.slice(i + 1))
    // the last character has spare bits; a change in those is refused as non-canonical
    assert.equal(out, null, `flip at ${i}`)
  }
  assert.ok(performance.now() - start < 5000)
})
