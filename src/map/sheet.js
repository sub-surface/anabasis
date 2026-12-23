// The survey sheet, as data. `survey` reads the ground into lines, `relief` tints
// and shades it, `layout` sets the page out as a flat list of rectangles, paths,
// words and one picture. paint.js turns that list into a canvas or an SVG, so the
// two can never disagree. Pure: nothing here touches the page.

import { blur, sample } from '../world/heightfield.js'
import { isoline, niceInterval } from './contours.js'
import { smooth, distance, EXTENT } from './places.js'

export const INK = {
  paper: '#ece3c8', black: '#2b241b', brown: '#8d5a2e', index: '#70411c', blue: '#2f6182',
  coast: '#245373', red: '#b5301f', grid: '#6d6350',
}
export const SERIF = '"Times New Roman", "Liberation Serif", Times, serif'
export const MONO = '"Courier New", Courier, monospace'

const WATERY = { bay: true, lake: true }

/** Contours, coast and ripples, in grid units of a GRID x GRID copy of the field. */
export function survey(field, side, sea, scale) {
  const { h, n } = smooth(field, side)
  let top = sea
  for (let i = 0; i < h.length; i++) if (h[i] > top) top = h[i]
  const peak = (top - sea) * scale
  const interval = niceInterval(peak)
  const levels = []
  // a flat world (relief 0) has no contours, and must not have infinitely many
  for (let k = 1; scale > 0 && k * interval < peak && k <= 60; k++) {
    const altitude = k * interval
    levels.push({ altitude, index: k % 5 === 0, lines: isoline(h, n, sea + altitude / scale, 0.3) })
  }
  const water = new Uint8Array(n * n)
  for (let i = 0; i < water.length; i++) water[i] = h[i] > sea ? 0 : 1
  const off = blur(distance(water, n), 1.2, n)
  return {
    n, h, sea, scale, interval, levels,
    coast: isoline(h, n, sea, 0.25),
    ripples: [1.8, 4.2, 7.6].map(d => isoline(off, n, d, 0.3)),
  }
}

const LAND = [[212, 213, 170], [231, 224, 188], [236, 221, 184], [227, 204, 164], [219, 190, 154], [236, 230, 214]]
const SEA = [[190, 212, 208], [175, 202, 204], [160, 190, 198], [146, 179, 191]]

/** Hypsometric and bathymetric tints under a north-west light, as RGBA bytes. */
export function relief(chart, size) {
  const { n, h, sea, scale } = chart
  const out = new Uint8ClampedArray(size * size * 4)
  let top = sea + 1e-6
  for (let i = 0; i < h.length; i++) if (h[i] > top) top = h[i]
  const k = (n - 1) / (size - 1)
  const floor = blur(h, 6, n)
  const run = 2 * EXTENT / (n - 1)
  for (let y = 0, o = 0; y < size; y++) {
    for (let x = 0; x < size; x++, o += 4) {
      const gx = x * k, gz = y * k
      const a = sample(h, gx, gz, n)
      // paper has a tooth; a flat fill looks like a screen
      const grain = ((Math.imul(x, 374761393) ^ Math.imul(y, 668265263)) >>> 7 & 7) - 3.5
      let tone, light = 1
      if (a > sea) {
        tone = LAND[scale ? Math.min(LAND.length - 1, Math.floor((a - sea) / (top - sea) * LAND.length)) : 1]
        const dx = (sample(h, gx + 1, gz, n) - sample(h, gx - 1, gz, n)) * scale / run
        const dz = (sample(h, gx, gz + 1, n) - sample(h, gx, gz - 1, n)) * scale / run
        // lambert against a sun in the north-west, printed in a few flat tones
        const lambert = (dx * 0.5 + dz * 0.5 + 0.707) / Math.hypot(dx, dz, 1)
        light = 1 + Math.round(Math.max(-0.3, Math.min(0.14, (lambert - 0.707) * 0.38)) * 32) / 32
      } else {
        tone = SEA[Math.min(SEA.length - 1, Math.max(0, Math.floor((sea - sample(floor, gx, gz, n)) / Math.max(sea, 0.01) * SEA.length)))]
      }
      out[o] = tone[0] * light + grain
      out[o + 1] = tone[1] * light + grain
      // shadows lean cool, as overprinted grey-violet did
      out[o + 2] = tone[2] * (light < 1 ? light * 0.7 + 0.3 : light) + grain
      out[o + 3] = 255
    }
  }
  return out
}

// --- the page ---

// generous widths for serif capitals: better a gap than a collision
export const measure = (text, size, spacing = 0) => text.length * (size * 0.69 + spacing)

const overlaps = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]
const free = (box, boxes, frame) => box[0] >= frame[0] && box[1] >= frame[1] &&
  box[2] <= frame[2] && box[3] <= frame[3] && !boxes.some(other => overlaps(box, other))

/**
 * Set names beside their places without collisions. `points` are
 * { name, kind, x, y, altitude } in page units, most important first; returns one
 * label (or null, if there is honestly no room) for each.
 */
export function placeLabels(points, frame, size = 16, boxes = []) {
  for (const p of points) {
    if (!WATERY[p.kind] && p.kind !== 'island' && p.kind !== 'plain') boxes.push([p.x - 7, p.y - 7, p.x + 7, p.y + 7])
  }
  return points.map(p => {
    const area = WATERY[p.kind] || p.kind === 'island' || p.kind === 'plain'
    const height = p.kind === 'summit' || p.kind === 'pass' ? String(Math.round(p.altitude)) : ''
    for (const s of [size, size * 0.85, size * 0.72]) {
      const spacing = s * (area ? 0.3 : 0.16)
      const words = p.name.toUpperCase()
      // a long name may also break after its kind word, as an engraver would
      const split = /^(.+ OF|CAPE|LAKE|MT) (.+)$/.exec(words)
      for (const lines of split ? [[words], [split[1], split[2]]] : [[words]]) {
        const w = Math.max(...lines.map(l => measure(l, s, spacing)))
        const tall = lines.length * s * 1.15 + (height ? s * 0.95 : 0)
        const spots = area
          ? [[-w / 2, -tall / 2], [-w / 2, -tall - 4], [-w / 2, 4], [-w / 2 - w * 0.3, -tall / 2], [-w / 2 + w * 0.3, -tall / 2], [-w / 2, -tall * 2], [-w / 2, tall]]
          : [[10, -s * 0.65], [-w - 10, -s * 0.65], [-w / 2, -tall - 9], [-w / 2, 9], [8, -tall - 3], [8, 5], [-w - 8, -tall - 3], [-w - 8, 5]]
        for (const [dx, dy] of spots) {
          // area names may be nudged back inside the neat line
          const x = area ? Math.max(frame[0], Math.min(frame[2] - w, p.x + dx)) : p.x + dx
          const y = area ? Math.max(frame[1], Math.min(frame[3] - tall, p.y + dy)) : p.y + dy
          const box = [x, y, x + w, y + tall]
          if (!free(box, boxes, frame)) continue
          boxes.push(box)
          return { lines, x: x + w / 2, y, size: s, spacing, height, box, water: Boolean(WATERY[p.kind]) }
        }
      }
    }
    return null
  })
}

/** Where to write an index contour's altitude: straight stretches, spaced out, out of the way. */
function contourLabels(levels, toPage, frame, boxes) {
  const out = []
  for (const level of levels) {
    if (!level.index && levels.length > 4) continue
    const text = String(level.altitude)
    const wide = measure(text, 12) + 6
    for (const line of level.lines) {
      let walked = 130
      for (let i = 2; i < line.length; i += 2) {
        const [x0, y0] = toPage(line[i - 2], line[i - 1]), [x1, y1] = toPage(line[i], line[i + 1])
        const run = Math.hypot(x1 - x0, y1 - y0)
        walked += run
        if (walked < 260 || run < wide * 0.55) continue
        const x = (x0 + x1) / 2, y = (y0 + y1) / 2
        const box = [x - wide / 2, y - wide / 2, x + wide / 2, y + wide / 2]
        if (!free(box, boxes, frame)) continue
        boxes.push(box)
        walked = 0
        let angle = Math.atan2(y1 - y0, x1 - x0) * 180 / Math.PI
        if (angle > 90) angle -= 180
        if (angle < -90) angle += 180
        out.push({ text, x, y, angle })
      }
    }
  }
  return out
}

const rect = (x, y, w, h, fill, stroke, width = 1) => ({ t: 'rect', x, y, w, h, fill, stroke, width })
const path = (lines, stroke, width, more) => ({ t: 'path', lines, stroke, width, ...more })
const text = (x, y, s, size, more) => ({ t: 'text', x, y, s, size, fill: INK.black, anchor: 'start', spacing: 0, font: SERIF, italic: false, ...more })
const triangle = (x, y, r) => [x, y - r, x + r * 0.87, y + r / 2, x - r * 0.87, y + r / 2, x, y - r]
const gorge = (x, y) => [[x - 6, y - 7, x - 2, y - 3, x - 2, y + 3, x - 6, y + 7], [x + 6, y - 7, x + 2, y - 3, x + 2, y + 3, x + 6, y + 7]]

/** The position symbol: an arrowhead, apex forward. yaw 0 looks south (+z) on the sheet. */
export function arrow(x, y, yaw, r = 11) {
  const fx = Math.sin(yaw), fy = Math.cos(yaw)
  const at = (along, across) => [x + fx * along * r - fy * across * r, y + fy * along * r + fx * across * r]
  return [...at(1.2, 0), ...at(-0.8, 0.75), ...at(-0.35, 0), ...at(-0.8, -0.75), ...at(1.2, 0)]
}

export const PAGES = {
  landscape: { width: 1400, height: 1000, map: { x: 55, y: 50, size: 900 } },
  portrait: { width: 760, height: 1420, map: { x: 45, y: 45, size: 670 } },
}

/**
 * @param {object} data { chart, places, title, date, portrait }
 * @returns {{width, height, map: {x, y, size}, items: object[]}}
 */
export function layout({ chart, places, title, date, portrait }) {
  const page = portrait ? PAGES.portrait : PAGES.landscape
  const { width, height, map } = page
  const { x: mx, y: my, size } = map
  const k = size / (chart.n - 1)
  const toPage = (gx, gz) => [mx + gx * k, my + gz * k]
  const lines = list => list.map(line => line.map((v, i) => (i & 1 ? my : mx) + v * k))
  const items = [rect(0, 0, width, height, INK.paper), rect(14, 14, width - 28, height - 28, null, INK.black, 0.8),
    { t: 'image', x: mx, y: my, w: size, h: size }]

  // contours under water lines, water lines under the grid, everything under the names
  const thin = chart.levels.filter(l => !l.index).flatMap(l => lines(l.lines))
  const heavy = chart.levels.filter(l => l.index).flatMap(l => lines(l.lines))
  items.push(path(thin, INK.brown, 0.75), path(heavy, INK.index, 1.8))
  chart.ripples.forEach((r, i) => items.push(path(lines(r), INK.blue, 0.8 - i * 0.12, { opacity: 0.75 - i * 0.22 })))
  items.push(path(lines(chart.coast), INK.coast, 1.7))

  // grid, neat line, coordinates
  const grid = [], ticks = []
  for (let i = 0; i <= 8; i++) {
    const at = i / 8 * size
    if (i > 0 && i < 8) grid.push([mx + at, my, mx + at, my + size], [mx, my + at, mx + size, my + at])
    const label = String(i * 100).padStart(3, '0')
    ticks.push([mx + at, my - 6, mx + at, my], [mx + at, my + size, mx + at, my + size + 6],
      [mx - 6, my + at, mx, my + at], [mx + size, my + at, mx + size + 6, my + at])
    const east = { font: MONO, anchor: 'middle' }
    items.push(text(mx + at, my - 11, label, 11, east), text(mx + at, my + size + 17, label, 11, east))
    const north = String((8 - i) * 100).padStart(3, '0')
    items.push(text(mx - 10, my + at + 3.5, north, 11, { font: MONO, anchor: 'end' }),
      text(mx + size + 10, my + at + 3.5, north, 11, { font: MONO }))
  }
  items.push(path(grid, INK.grid, 0.5, { opacity: 0.45 }), path(ticks, INK.black, 0.8),
    rect(mx, my, size, size, null, INK.black, 0.8), rect(mx - 6, my - 6, size + 12, size + 12, null, INK.black, 2.2))

  // places
  const points = places.map(p => ({ ...p, x: mx + (p.x / EXTENT + 0.5) * size, y: my + (p.z / EXTENT + 0.5) * size }))
  const frame = [mx + 5, my + 5, mx + size - 5, my + size - 5]
  const boxes = []
  const cut = section(chart, places)
  if (cut) {
    const y = my + cut.row * k
    boxes.push([mx, y - 9, mx + 22, y + 9], [mx + size - 22, y - 9, mx + size, y + 9])
    items.push(path([[mx, y, mx + size, y]], INK.black, 0.7, { dash: [12, 4, 2, 4], opacity: 0.7 }))
    for (const [x, letter] of [[mx + 11, 'A'], [mx + size - 11, 'B']]) {
      items.push(text(x, y - 4, letter, 15, { anchor: 'middle', halo: INK.paper }))
    }
  }
  const labels = placeLabels(points, frame, portrait ? 16.5 : 17, boxes)
  const halo = { halo: INK.paper }
  for (const c of contourLabels(chart.levels, toPage, frame, boxes)) {
    items.push(text(c.x, c.y + 4, c.text, 12, { anchor: 'middle', fill: INK.index, rotate: c.angle, pivot: [c.x, c.y], italic: true, ...halo }))
  }
  for (const p of points) {
    if (p.kind === 'summit') {
      items.push(path([triangle(p.x, p.y, 6)], INK.black, 1.2, { fill: INK.paper }), path([[p.x - 0.8, p.y, p.x + 0.8, p.y]], INK.black, 1.6))
    } else if (p.kind === 'pass') {
      items.push(path(gorge(p.x, p.y), INK.black, 1.4))
    } else if (p.kind === 'headland') {
      items.push(path([[p.x - 2.5, p.y, p.x, p.y - 2.5, p.x + 2.5, p.y, p.x, p.y + 2.5, p.x - 2.5, p.y]], INK.black, 1, { fill: INK.black }))
    }
  }
  for (const l of labels) {
    if (!l) continue
    const style = { anchor: 'middle', spacing: l.spacing, italic: l.water, fill: l.water ? INK.coast : INK.black, ...halo }
    l.lines.forEach((s, i) => items.push(text(l.x, l.y + l.size * (0.9 + i * 1.15), s, l.size, style)))
    if (l.height) items.push(text(l.x, l.y + l.size * (0.85 + l.lines.length * 1.15), l.height, l.size * 0.75, { anchor: 'middle', italic: true, ...halo }))
  }

  margin(items, { page, chart, places, title, date, portrait, cut })
  return { width, height, map, items }
}

/** Where to cut the section: west to east through the highest summit. */
function section(chart, places) {
  const { n, h, scale } = chart
  if (!scale || !chart.levels.length) return null
  let high = null
  for (const p of places) if (p.kind === 'summit' && (!high || p.altitude > high.altitude)) high = p
  if (!high) return null
  const row = Math.round((high.z / EXTENT + 0.5) * (n - 1))
  return { row, name: high.name, heights: Array.from({ length: n }, (_, i) => (h[row * n + i] - chart.sea) * scale) }
}

/** The section drawn as a silhouette standing in its sea, in a box `wide` x `tall`. */
function profile(items, cut, x, y, wide, tall) {
  const top = Math.max(...cut.heights), low = Math.min(0, ...cut.heights)
  const up = tall / (top - low)
  const level = y + top * up
  const ground = cut.heights.flatMap((m, i) => [x + i / (cut.heights.length - 1) * wide, level - m * up])
  items.push(rect(x, level, wide, -low * up, SEA[0].reduce((hex, c) => hex + c.toString(16).padStart(2, '0'), '#'), null),
    path([[...ground, x + wide, y + tall, x, y + tall]], null, 0, { fill: '#d9c49a' }),
    path([ground], INK.index, 1.3), path([[x, level, x + wide, level]], INK.coast, 0.8),
    path([[x, y, x, y + tall], [x + wide, y, x + wide, y + tall]], INK.black, 0.6),
    text(x, y - 6, 'A', 13), text(x + wide, y - 6, 'B', 13, { anchor: 'end' }),
    text(x + wide / 2, y - 6, `section through ${cut.name}`, 13, { anchor: 'middle', italic: true }),
    text(x + wide / 2, y + tall + 15, `vertical exaggeration \u00d7 ${(up * EXTENT / wide).toFixed(1)}`, 10, { anchor: 'middle', font: MONO }))
}

/** Break a title into lines no wider than `wide`. */
function wrap(words, size, spacing, wide) {
  const out = []
  for (const word of words.split(' ')) {
    const last = out.at(-1)
    if (last !== undefined && measure(`${last} ${word}`, size, spacing) <= wide) out[out.length - 1] = `${last} ${word}`
    else out.push(word)
  }
  return out
}

/** Everything outside the neat line: title, scale, north, key and gazetteer. */
function margin(items, { page, chart, places, title, date, portrait, cut }) {
  const { map, width, height } = page
  // two columns below the map, or one beside it
  const column = portrait ? 320 : 370
  const left = portrait ? map.x : map.x + map.size + 40
  const top = portrait ? map.y + map.size + 52 : map.y
  const mid = left + column / 2
  const centred = { anchor: 'middle' }
  let y = top

  const size = 27
  for (const line of wrap(title.toUpperCase(), size, 4, column)) {
    y += size * 1.15
    items.push(text(mid, y, line, size, { ...centred, spacing: 4 }))
  }
  y += 16
  items.push(path([[mid - 70, y, mid + 70, y]], INK.black, 1.4), path([[mid - 50, y + 4, mid + 50, y + 4]], INK.black, 0.6))
  y += 26
  items.push(text(mid, y, 'surveyed from a photograph;', 16, { ...centred, italic: true }),
    text(mid, y + 19, 'no ground truth exists', 16, { ...centred, italic: true }))
  y += 46

  // scale bar: 200 metres in four checks
  const bar = 200 / EXTENT * map.size
  const bx = mid - bar / 2
  for (let i = 0; i < 4; i++) items.push(rect(bx + i * bar / 4, y, bar / 4, 6, i % 2 ? INK.paper : INK.black, INK.black, 0.8))
  for (const [i, m] of [[0, '0'], [2, '100'], [4, '200 m']]) items.push(text(bx + i * bar / 4, y - 5, m, 11, { ...centred, font: MONO }))
  y += 24
  items.push(text(mid, y, chart.levels.length ? `contour interval ${chart.interval} metres` : 'no relief to contour', 12, { ...centred, font: MONO }),
    text(mid, y + 16, 'heights in metres above the sea', 12, { ...centred, font: MONO }))
  y += 40

  // the key
  const keys = [
    ['contour', x => [path([[x, -4, x + 30, -4]], INK.brown, 0.75)]],
    ['index contour', x => [path([[x, -4, x + 30, -4]], INK.index, 1.8)]],
    ['coast and water lines', x => [path([[x, -8, x + 30, -8]], INK.coast, 1.7), path([[x, -4, x + 30, -4]], INK.blue, 0.8), path([[x, 0, x + 30, 0]], INK.blue, 0.6)]],
    ['summit, spot height', x => [path([triangle(x + 15, -4, 6)], INK.black, 1.2)]],
    ['pass', x => [path(gorge(x + 15, -4), INK.black, 1.4)]],
    ['your track', x => [path([[x, -4, x + 30, -4]], INK.red, 2, { dash: [6, 4] })]],
    ['you, and your heading', x => [path([arrow(x + 15, -4, Math.PI / 2, 8)], INK.paper, 1, { fill: INK.red })]],
  ]
  keys.forEach(([name, draw], i) => {
    const rowY = y + i * 19
    for (const item of draw(left + 56)) {
      items.push({ ...item, lines: item.lines.map(l => l.map((v, j) => j & 1 ? v + rowY : v)) })
    }
    items.push(text(left + 102, rowY, name, 14))
  })
  y += keys.length * 19 + 20

  // portrait puts the gazetteer in a second column, level with the title
  const gx = portrait ? left + column + 30 : left
  let gy = portrait ? top + 20 : y
  items.push(text(gx + column / 2, gy, 'GAZETTEER', 13, { ...centred, spacing: 4 }), path([[gx, gy + 7, gx + column, gy + 7]], INK.black, 0.6))
  gy += 25
  // the section takes the foot of the sheet
  const floor = height - (portrait ? 215 : 228)
  const step = Math.min(portrait ? 23 : 19, (floor - gy) / Math.max(1, places.length - 1))
  places.forEach((p, i) => {
    const at = gy + i * step
    const figure = WATERY[p.kind] ? p.kind : `${p.kind} ${Math.round(p.altitude)}`
    items.push(text(gx, at, p.name, 14, { italic: Boolean(WATERY[p.kind]), fill: WATERY[p.kind] ? INK.coast : INK.black }),
      text(gx + column, at, figure, 11, { anchor: 'end', font: MONO }))
  })

  // north: beside the key, where the column has room
  const ax = left + column - 18
  const ay = y - keys.length * 19 + 22
  items.push(path([[ax, ay - 34, ax + 8, ay + 4, ax, ay - 4, ax, ay - 34]], INK.black, 1, { fill: INK.black }),
    path([[ax, ay - 34, ax - 8, ay + 4, ax, ay - 4]], INK.black, 1),
    path([[ax, ay - 4, ax, ay + 22]], INK.black, 0.8),
    text(ax, ay - 40, 'N', 15, centred))

  const foot = portrait ? height - 24 : map.y + map.size
  const [from, to] = portrait ? [map.x, width - map.x] : [left, left + column]
  if (cut) profile(items, cut, from, portrait ? height - 170 : foot - 150, to - from, portrait ? 110 : 88)
  items.push(text(from, foot, 'ANABASIS, sheet I of I', 11, { font: MONO }),
    text(to, foot, `compiled ${date}`, 11, { font: MONO, anchor: 'end' }))
}
