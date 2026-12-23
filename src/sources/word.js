// Write a word; get a mountain range that spells it.

import { el } from '../ui/dom.js'
import { panel } from './panel.js'
import { prng, hashBytes } from '../math.js'

const SIDE = 384
const SPAN = SIDE * 0.76              // the coast sinks whatever is near the edges
const FONT = 'bold 100px Arial, Helvetica, sans-serif'

export function openTool({ live, settle, done }) {
  const canvas = new OffscreenCanvas(SIDE, SIDE)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const input = el('input.tool-text', { type: 'text', maxLength: 40, placeholder: 'a word', spellcheck: false, autocomplete: 'off' })
  input.setAttribute('aria-label', 'a word to raise')
  const box = panel('write a word', done, input)
  let soon = 0, later = 0, unsettled = false

  input.addEventListener('input', () => {
    clearTimeout(later)
    if (!input.value.trim()) return
    unsettled = true
    // coalesce fast typing; then, once the hand rests, let the rain at it
    soon ||= setTimeout(show, 90)
    later = setTimeout(() => {
      clearTimeout(soon)
      soon = 0
      unsettled = false
      raise(ctx, input.value)
      settle(canvas)
    }, 1200)
  })
  function show() {
    raise(ctx, input.value)
    soon = live(canvas) ? 0 : setTimeout(show, 30)
  }
  input.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === 'Escape') done() })
  input.focus()

  return {
    result() {
      if (!unsettled) return null
      raise(ctx, input.value)
      return canvas
    },
    close() {
      clearTimeout(soon)
      clearTimeout(later)
      box.remove()
    },
  }
}

/** The fewest-wasted-space way to set the words on up to four lines. */
function layout(ctx, words) {
  let best = { size: 0, lines: [] }
  for (let n = 1; n <= Math.min(4, words.length); n++) {
    const want = words.join(' ').length / n
    const lines = ['']
    for (const word of words) {
      const line = lines.at(-1)
      if (line && line.length + word.length / 2 > want && lines.length < n) lines.push(word)
      else lines[lines.length - 1] = line ? `${line} ${word}` : word
    }
    const widest = Math.max(...lines.map(l => ctx.measureText(l).width))
    const size = Math.min(100 * SPAN / widest, SPAN / lines.length)
    if (size > best.size) best = { size, lines }
  }
  return best
}

/**
 * White letters, then a distance transform: height climbs from each letter's edge
 * to its spine and dies away outside it, so strokes are ridges and not slabs.
 */
function raise(ctx, text) {
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, SIDE, SIDE)
  ctx.font = FONT
  const { size, lines } = layout(ctx, text.trim().split(/\s+/))
  ctx.font = FONT.replace('100px', `${size}px`)
  ctx.fillStyle = '#fff'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  lines.forEach((line, i) => ctx.fillText(line, SIDE / 2, SIDE / 2 + (i - (lines.length - 1) / 2) * size))

  const image = ctx.getImageData(0, 0, SIDE, SIDE), d = image.data
  const inside = distance(i => d[i * 4] < 128), outside = distance(i => d[i * 4] >= 128)
  const spine = Math.max(2, size * 0.07), foot = Math.max(3, size * 0.09)
  const noise = grain(hashBytes(new TextEncoder().encode(text)))
  for (let i = 0; i < SIDE * SIDE; i++) {
    const h = inside[i] > 0 ? 0.5 + 0.5 * Math.min(1, inside[i] / spine) : 0.5 * Math.exp(-outside[i] / foot)
    const v = 40 + 200 * h + noise(i % SIDE, i / SIDE | 0) * (50 - 30 * h)
    d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v
  }
  ctx.putImageData(image, 0, 0)
}

/** Two-pass chamfer distance from every pixel to the nearest one where `seed` holds. */
function distance(seed) {
  const out = new Float32Array(SIDE * SIDE)
  for (let i = 0; i < out.length; i++) out[i] = seed(i) ? 0 : 1e6
  for (const way of [1, -1]) {
    for (let k = 0; k < out.length; k++) {
      const i = way > 0 ? k : out.length - 1 - k
      const x = i % SIDE, px = x - way, nx = x + way, up = i - way * SIDE
      let d = out[i]
      if (px >= 0 && px < SIDE) d = Math.min(d, out[i - way] + 1)
      if (up >= 0 && up < out.length) {
        d = Math.min(d, out[up] + 1)
        if (px >= 0 && px < SIDE) d = Math.min(d, out[up - way] + 1.41)
        if (nx >= 0 && nx < SIDE) d = Math.min(d, out[up + way] + 1.41)
      }
      out[i] = d
    }
  }
  return out
}

/** Faint value noise, [-0.5, 0.5], so the plain between letters is not a billiard table. */
function grain(seed) {
  const random = prng(seed), lattice = Float32Array.from({ length: 64 * 64 }, () => random() - 0.5)
  const at = (x, y) => lattice[(y & 63) * 64 + (x & 63)]
  const octave = (x, y) => {
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0
    const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * fx
    const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * fx
    return a + (b - a) * fy
  }
  return (x, y) => octave(x / 24, y / 24) + octave(x / 7 + 19, y / 7 + 7) * 0.4
}
