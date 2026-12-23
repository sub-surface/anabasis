// A picture small enough to live in a URL, keeping only what the machine keeps.
// Luminance is the terrain, so it gets 96x96; colour is only a tint, so it gets
// 12x12. Both are whole-image DCTs (no blocks, so no lattice of cliffs),
// quantised and squeezed through an adaptive binary range coder.
//
//   '1' base64url(q, lastDiagonal, check x3, range coded coefficients)
//
// The decoder is handed strangers' strings: every loop in it is bounded by a
// constant, and anything it did not itself write comes back null.

import { hashBytes } from '../math.js'

const VERSION = '1'
const LUMA = 96, CHROMA = 12
const OUT = 256                       // side of the decoded picture
const TARGET = 1500                   // characters
const HEADER = 5
const stepOf = q => 2 ** (q / 8)      // quantiser step, in DCT units
const CHROMA_STEP = 1.3               // colour can be coarser than land

/** Orthonormal DCT-II basis for n points, evaluated on a grid of `size` points. */
function basis(n, size) {
  const out = new Float64Array(n * size)
  for (let k = 0; k < n; k++) {
    const a = Math.sqrt((k ? 2 : 1) / n)
    for (let x = 0; x < size; x++) out[k * size + x] = a * Math.cos(Math.PI * (2 * x + 1) * k / (2 * size))
  }
  return out
}

/** The same linear map, a `to` x `from` matrix, along both axes of a square. */
function separable(src, from, to, m) {
  const half = new Float64Array(from * to), out = new Float64Array(to * to)
  for (let y = 0; y < from; y++) {
    for (let i = 0; i < to; i++) {
      let s = 0
      for (let j = 0; j < from; j++) s += src[y * from + j] * m[i * from + j]
      half[y * to + i] = s
    }
  }
  for (let i = 0; i < to; i++) {
    for (let j = 0; j < from; j++) {
      const w = m[i * from + j]
      for (let x = 0; x < to; x++) out[i * to + x] += half[j * to + x] * w
    }
  }
  return out
}

const forward = (plane, n) => separable(plane, n, n, basis(n, n))
const inverse = (coeffs, n, size) => {
  const b = basis(n, size)
  // transposed: each output point is a row, each frequency a column
  const m = Float64Array.from({ length: size * n }, (_, i) => b[(i % n) * size + Math.floor(i / n)])
  return separable(coeffs, n, size, m)
}

/** Box-average RGBA down to n x n luminance and colour difference planes. */
function downsample(rgba, side, n) {
  const y = new Float64Array(n * n), cb = new Float64Array(n * n), cr = new Float64Array(n * n)
  const edge = i => Math.floor(i * side / n)
  for (let v = 0; v < n; v++) {
    for (let u = 0; u < n; u++) {
      const x1 = Math.max(edge(u) + 1, edge(u + 1)), z1 = Math.max(edge(v) + 1, edge(v + 1))
      let r = 0, g = 0, b = 0
      for (let z = edge(v); z < z1; z++) {
        for (let x = edge(u); x < x1; x++) {
          const i = (z * side + x) * 4
          r += rgba[i]; g += rgba[i + 1]; b += rgba[i + 2]
        }
      }
      const count = (x1 - edge(u)) * (z1 - edge(v)), i = v * n + u
      r /= count; g /= count; b /= count
      y[i] = r * 0.299 + g * 0.587 + b * 0.114
      cb[i] = b - y[i]
      cr[i] = r - y[i]
    }
  }
  return [y, cb, cr]
}

// --- entropy coding ---
// A binary range coder after LZMA's: integers only, so every engine agrees.
// `bit(context, value)` codes `value` when writing and ignores it when reading;
// both return the bit, so one walk over the coefficients serves both directions.

const CONTEXTS = 512
const TOP = 2 ** 24

const model = () => new Uint16Array(CONTEXTS).fill(2048)
const adapt = (p, c, bit) => { p[c] += bit ? -(p[c] >> 4) : (4096 - p[c]) >> 4 }

function writer() {
  const p = model(), out = []
  let low = 0, range = 0xffffffff, cache = 0, pending = 1
  function shift() {
    if (low < 0xff000000 || low >= 2 ** 32) {
      const carry = low >= 2 ** 32 ? 1 : 0
      for (let byte = cache; pending; pending--, byte = 0xff) out.push((byte + carry) & 0xff)
      cache = Math.floor(low / TOP) & 0xff
    }
    pending++
    low = (low % TOP) * 256
  }
  return {
    bit(c, value) {
      const bound = (range >>> 12) * p[c]
      if (value) { low += bound; range -= bound } else range = bound
      adapt(p, c, value)
      while (range < TOP) { range *= 256; shift() }
      return value ? 1 : 0
    },
    finish() {
      for (let i = 0; i < 5; i++) shift()
      // the first byte is always zero, and the reader invents trailing zeros
      let end = out.length
      while (end > 1 && !out[end - 1]) end--
      return out.slice(1, end)
    },
  }
}

function reader(bytes) {
  const p = model()
  let at = 0, range = 0xffffffff, code = 0
  const next = () => at < bytes.length ? bytes[at++] : 0
  for (let i = 0; i < 4; i++) code = code * 256 + next()
  return {
    bit(c) {
      const bound = (range >>> 12) * p[c]
      const bit = code < bound ? 0 : 1
      if (bit) { code -= bound; range -= bound } else range = bound
      adapt(p, c, bit)
      while (range < TOP) { range *= 256; code = (code * 256 + next()) % 2 ** 32 }
      return bit
    },
  }
}

// context slots
const ZERO = 0          // 12 bands x 4 neighbourhoods
const SIGN = 48
const MORE = 49         // 4 neighbourhoods x 16 places
const ESCAPE = 113
const RAW = 143
const CHROMA_AT = 256   // chroma keeps its own statistics

/** Exp-Golomb for the rare huge magnitude. */
function escape(bit, base, x) {
  let length = 0
  while (length < 14 && bit(base + ESCAPE + length, (x + 1) >>> (length + 1) > 0)) length++
  let y = 1
  for (let k = length - 1; k >= 0; k--) y = y * 2 + bit(base + ESCAPE + 15 + k, (x + 1) >>> k & 1)
  return y - 1
}

/** A plain byte, most significant bit first. */
function byte(bit, x) {
  let y = 0
  for (let k = 7; k >= 0; k--) y = y * 2 + bit(RAW + k, x >>> k & 1)
  return y
}

/** Code the AC coefficients of an n x n plane in place, diagonal by diagonal. */
function walk(bit, base, q, n, last) {
  q[0] = 0                                        // the mean travels separately
  const size = (u, v) => u < 0 || v < 0 ? 0 : Math.abs(q[v * n + u])
  for (let d = 1; d <= Math.min(last, 2 * n - 2); d++) {
    const band = Math.min(11, Math.floor(Math.log2(d) * 2))
    for (let u = Math.max(0, d - n + 1); u <= Math.min(d, n - 1); u++) {
      const v = d - u, i = v * n + u
      // neighbours on earlier diagonals are already known to both ends
      const near = Math.min(3, size(u - 1, v) + size(u, v - 1) + (size(u - 2, v) + size(u, v - 2) + size(u - 1, v - 1) > 1))
      if (!bit(base + ZERO + band * 4 + near, q[i] !== 0)) continue
      const negative = bit(base + SIGN, q[i] < 0)
      const want = Math.abs(q[i])
      let m = 1
      while (m < 15 && bit(base + MORE + near * 16 + m, want > m)) m++
      if (m === 15) m += escape(bit, base, want - 15)
      q[i] = negative ? -m : m
    }
  }
}

// --- the string ---

const toText = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const fromText = text => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))

function check(q, last, payload) {
  const h = hashBytes(payload, hashBytes([VERSION.charCodeAt(0), q, last]))
  return [h >>> 16 & 255, h >>> 8 & 255, h & 255]
}

/** Toward zero a little: a zero costs far fewer bits than it saves in error. */
const quantise = (coeffs, step) => Int32Array.from(coeffs, c => Math.sign(c) * Math.floor(Math.abs(c) / step + 0.35))

function pack(planes, q) {
  const [y, cb, cr] = planes.map((c, i) => quantise(c, stepOf(q) * (i ? CHROMA_STEP : 1)))
  let last = 0
  for (const [plane, n] of [[y, LUMA], [cb, CHROMA], [cr, CHROMA]]) {
    for (let i = 1; i < plane.length; i++) if (plane[i]) last = Math.max(last, i % n + Math.floor(i / n))
  }
  const w = writer()
  // the means, as whole grey levels
  byte(w.bit, clampByte(planes[0][0] / LUMA))
  byte(w.bit, clampByte(planes[1][0] / CHROMA / 2 + 128))
  byte(w.bit, clampByte(planes[2][0] / CHROMA / 2 + 128))
  walk(w.bit, 0, y, LUMA, last)
  walk(w.bit, CHROMA_AT, cb, CHROMA, last)
  walk(w.bit, CHROMA_AT, cr, CHROMA, last)
  const payload = w.finish()
  return VERSION + toText([q, last, ...check(q, last, payload), ...payload])
}

const clampByte = x => Math.max(0, Math.min(255, Math.round(x)))

/** Square RGBA of any side to a base64url string of at most about TARGET characters. */
export function encode(rgba, side) {
  const [y, cb, cr] = downsample(rgba, side, LUMA)
  const shrink = plane => {
    const out = new Float64Array(CHROMA * CHROMA), k = LUMA / CHROMA
    for (let i = 0; i < plane.length; i++) out[Math.floor(i / LUMA / k) * CHROMA + Math.floor(i % LUMA / k)] += plane[i] / (k * k)
    return out
  }
  const planes = [forward(y, LUMA), forward(shrink(cb), CHROMA), forward(shrink(cr), CHROMA)]
  // the finest quantiser that fits
  let lo = 0, hi = 127, best = null
  while (lo <= hi) {
    const q = (lo + hi) >> 1
    const text = pack(planes, q)
    if (text.length <= TARGET) { best = text; hi = q - 1 } else lo = q + 1
  }
  return best ?? pack(planes, 127)
}

/** The inverse of encode: `{ rgba, side }`, or null for anything else. */
export function decode(text) {
  if (typeof text !== 'string' || text.length > 4000 || text[0] !== VERSION) return null
  const body = text.slice(1)
  if (!/^[A-Za-z0-9_-]{8,}$/.test(body) || body.length % 4 === 1) return null
  const bytes = fromText(body)
  if (toText(bytes) !== body) return null
  const [q, last] = bytes, payload = bytes.subarray(HEADER)
  if (q > 127 || check(q, last, payload).some((c, i) => c !== bytes[2 + i])) return null

  const r = reader(payload)
  const means = [byte(r.bit, 0), (byte(r.bit, 0) - 128) * 2, (byte(r.bit, 0) - 128) * 2]
  const planes = [LUMA, CHROMA, CHROMA].map((n, p) => {
    const levels = new Int32Array(n * n)
    walk(r.bit, p ? CHROMA_AT : 0, levels, n, last)
    const step = stepOf(q) * (p ? CHROMA_STEP : 1)
    const coeffs = Float64Array.from(levels, l => l * step)
    coeffs[0] = means[p] * n
    return inverse(coeffs, n, OUT)
  })

  const rgba = new Uint8ClampedArray(OUT * OUT * 4)
  for (let i = 0, j = 0; i < OUT * OUT; i++, j += 4) {
    const y = planes[0][i], b = y + planes[1][i], red = y + planes[2][i]
    rgba[j] = red
    rgba[j + 1] = (y - red * 0.299 - b * 0.114) / 0.587
    rgba[j + 2] = b
    rgba[j + 3] = 255
  }
  return { rgba, side: OUT }
}

/** The world's seed, from the form in which it travels, so both ends agree. */
export const seedOf = text => hashBytes(new TextEncoder().encode(text))
