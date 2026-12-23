// Found images: eight small pictures of things that are not landscapes, each
// drawn from a seed so that everyone who asks by name gets the same one.

import { clamp, hashBytes, prng, smoothstep } from '../math.js'

const S = 512

export function draw(name) {
  const canvas = new OffscreenCanvas(S, S)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const random = prng(hashBytes(new TextEncoder().encode(name)))
  pictures[name](ctx, random, noise(random))
  return canvas
}

/** Value noise in [0, 1], one lattice per picture. */
function noise(random) {
  const lattice = Float32Array.from({ length: 256 * 256 }, random)
  const at = (x, y) => lattice[(y & 255) * 256 + (x & 255)]
  return (x, y) => {
    const x0 = Math.floor(x), y0 = Math.floor(y)
    const fx = smoothstep(0, 1, x - x0), fy = smoothstep(0, 1, y - y0)
    const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * fx
    const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * fx
    return a + (b - a) * fy
  }
}

/** Fill the canvas from `colour(x, y)`, which returns [r, g, b]. */
function pixels(ctx, colour) {
  const image = ctx.createImageData(S, S)
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4, [r, g, b] = colour(x, y)
      image.data[i] = r; image.data[i + 1] = g; image.data[i + 2] = b; image.data[i + 3] = 255
    }
  }
  ctx.putImageData(image, 0, 0)
}

const grey = v => [v, v, v]

const pictures = {
  fingerprint(ctx, random, n) {
    pixels(ctx, (x, y) => {
      const u = (x - 256) / 180, v = (y - 270) / 220
      const bend = n(x / 70, y / 70) * 3 + n(x / 24, y / 24)
      // rings round a core that drifts, with one delta low on the left
      const core = Math.hypot(u * 1.2 + 0.1 * Math.sin(v * 4), v + 0.12)
      const delta = Math.atan2(v - 0.55, u + 0.55)
      const ridge = 0.5 + 0.5 * Math.sin(core * 40 + delta * 2 + bend * 2.4)
      const pad = 1 - smoothstep(0.75, 1.15, Math.hypot(u, v) + n(x / 40, y / 40) * 0.2)
      const ink = pad * smoothstep(0.25, 0.75, ridge) * (0.7 + 0.3 * n(x / 9, y / 9))
      return [36 + ink * 205, 30 + ink * 185, 34 + ink * 165]
    })
  },

  page(ctx, random) {
    ctx.fillStyle = '#d9d2c0'
    ctx.fillRect(0, 0, S, S)
    ctx.fillStyle = '#2a2420'
    ctx.fillRect(96, 70, 200, 22)                       // a heading
    ctx.fillRect(84, 120, 46, 52)                       // a drop capital
    for (let line = 0; line < 14; line++) {
      const y = 122 + line * 23
      let x = line < 3 ? 140 : 84
      const end = line % 7 === 6 ? 250 : 428
      while (x < end) {
        for (let letters = 2 + random() * 6 | 0; letters > 0 && x < end; letters--, x += 10) {
          const tall = random() < 0.2
          ctx.fillRect(x, y - (tall ? 4 : 0), 8, tall ? 15 : 11)
        }
        x += 12
      }
    }
  },

  face(ctx, random, n) {
    const blob = (u, v, cx, cy, rx, ry) => Math.exp(-(((u - cx) / rx) ** 2 + ((v - cy) / ry) ** 2))
    pixels(ctx, (x, y) => {
      const u = (x - 256) / 256, v = (y - 256) / 256
      const head = 1 - smoothstep(0.7, 1.25, Math.hypot(u / 0.54, (v + 0.02) / 0.72))
      let h = 30 + head * 150 + blob(u, v, 0, 0.95, 0.7, 0.25) * 90
      h -= blob(u, v, -0.22, -0.15, 0.12, 0.07) * 120 + blob(u, v, 0.22, -0.15, 0.12, 0.07) * 120
      h += blob(u, v, 0, 0.06, 0.07, 0.24) * 70 + blob(u, v, 0, -0.28, 0.45, 0.08) * 35
      h -= blob(u, v, 0, 0.38, 0.2, 0.045) * 100
      h -= head * blob(u, v, 0, -0.68, 0.55, 0.18) * 120   // hair
      h += (n(x / 46, y / 46) - 0.5) * 50 + (n(x / 12, y / 12) - 0.5) * 16
      return [h * 1.08, h * 0.95, h * 0.88]
    })
  },

  radar(ctx, random, n) {
    const blips = Array.from({ length: 6 }, () => [random() * 6.283, 50 + random() * 150])
      .map(([a, r]) => [256 + Math.cos(a) * r, 256 + Math.sin(a) * r])
    pixels(ctx, (x, y) => {
      const dx = x - 256, dy = y - 256, r = Math.hypot(dx, dy)
      const behind = ((0.7 - Math.atan2(dy, dx)) / 6.283 + 1) % 1
      let h = r > 236 ? 14 : 30 + 150 * Math.exp(-behind * 4) + n(x / 6, y / 6) * 30
      if (r < 244 && (Math.abs(r % 58 - 29) > 26 || Math.abs(dx) < 3 || Math.abs(dy) < 3)) h += 55
      if (r >= 236 && r < 250) h = 170
      for (const [bx, by] of blips) h += 160 * Math.exp(-((x - bx) ** 2 + (y - by) ** 2) / 90)
      return [h * 0.45, h, h * 0.55]
    })
  },

  circuit(ctx, random) {
    ctx.fillStyle = '#14301f'
    ctx.fillRect(0, 0, S, S)
    const at = () => 40 + (random() * 27 | 0) * 16
    ctx.strokeStyle = '#8fbf7a'
    ctx.lineWidth = 6
    ctx.fillStyle = '#e0c978'
    for (let i = 0; i < 70; i++) {
      // every track leaves straight, turns once through 45 degrees, and ends on a pad
      let x = at(), y = at()
      const run = (random() * 8 - 4 | 0) * 16, turn = (random() * 6 - 3 | 0) * 16, across = i & 1
      ctx.beginPath()
      ctx.moveTo(x, y)
      across ? x += run : y += run
      ctx.lineTo(x, y)
      x += turn
      y += Math.abs(turn) * (random() < 0.5 ? -1 : 1)
      ctx.lineTo(x, y)
      ctx.stroke()
      ctx.fillRect(x - 6, y - 6, 12, 12)
    }
    for (let i = 0; i < 6; i++) {
      const x = 70 + (i % 3) * 140 + random() * 40, y = 90 + (i / 3 | 0) * 210 + random() * 60
      const w = 44 + random() * 60, h = 36 + random() * 50
      ctx.fillStyle = '#d8d4c8'
      for (let p = 6; p < w - 4; p += 12) ctx.fillRect(x + p, y - 9, 6, h + 18)
      ctx.fillStyle = '#62666e'
      ctx.fillRect(x, y, w, h)
      ctx.fillStyle = '#14301f'
      ctx.fillRect(x + 7, y + 7, 9, 9)
    }
  },

  voice(ctx, random, n) {
    // five takes of the same utterance, stacked
    const syllables = Array.from({ length: 4 }, (_, i) => [0.2 + i * 0.2 + random() * 0.08, 0.035 + random() * 0.05, 0.4 + random() * 0.6])
    pixels(ctx, (x, y) => {
      const u = x / S, take = Math.floor((y - 56) / 80)
      if (take < 0 || take > 4) return [18, 14, 26]
      let loud = 0.04
      for (const [at, width, level] of syllables) loud += level * Math.exp(-(((u - at - (n(take * 3, at * 9) - 0.5) * 0.08) / width) ** 2))
      const swing = loud * (0.35 + 0.65 * n(x / 5, take * 11)) * 46
      const k = 1 - smoothstep(swing * 0.4, swing + 3, Math.abs(y - 96 - take * 80))
      return [18 + k * 232, 14 + k * 170, 26 + k * 120]
    })
  },

  testcard(ctx) {
    ctx.fillStyle = '#555'
    ctx.fillRect(0, 0, S, S)
    ctx.strokeStyle = '#ddd'
    ctx.lineWidth = 3
    for (let p = 16; p < S; p += 48) {
      ctx.strokeRect(p, -4, 0, S + 8)
      ctx.strokeRect(-4, p, S + 8, 0)
    }
    ctx.save()
    ctx.beginPath()
    ctx.arc(256, 256, 190, 0, 6.283)
    ctx.clip()
    const bars = ['#ebebeb', '#d8d820', '#20d0d0', '#20c030', '#c030b0', '#c02820', '#2030b0', '#101010']
    bars.forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(66 + i * 47.5, 66, 48, 200) })
    for (let i = 0; i < 6; i++) { ctx.fillStyle = `rgb(${i * 50}, ${i * 50}, ${i * 50})`; ctx.fillRect(66 + i * 63.4, 266, 64, 70) }
    for (let i = 0; i < 32; i++) { ctx.fillStyle = i & 1 ? '#eee' : '#111'; ctx.fillRect(66 + i * 12, 336, 12, 40) }
    ctx.fillStyle = '#111'
    ctx.fillRect(66, 376, 380, 80)
    ctx.restore()
    ctx.lineWidth = 8
    ctx.beginPath()
    ctx.arc(256, 256, 190, 0, 6.283)
    ctx.stroke()
  },

  lamp(ctx, random, n) {
    pixels(ctx, (x, y) => {
      // the lamp, its cone falling away below it, and the snow of a bad night
      const lamp = Math.exp(-((x - 256) ** 2 + (y - 120) ** 2) / 1400)
      const fall = clamp((y - 120) / 330, 0, 1)
      const cone = (1 - smoothstep(0.5, 1.2, Math.abs(x - 256) / (20 + fall * 200))) * fall * (1 - fall * 0.4)
      const pool = Math.exp(-(((x - 256) / 150) ** 2 + ((y - 410) / 50) ** 2))
      const post = Math.abs(x - 256) < 4 && y > 120 && y < 410 ? 90 : 0
      const h = 18 + lamp * 230 + cone * 100 + pool * 90 + post + (random() - 0.5) * 90 + (n(x / 60, y / 60) - 0.5) * 50
      return [h * 1.05, h * 0.92 + lamp * 10, h * 0.65 + (1 - cone - lamp) * 22]
    })
  },
}
