// Reads a field the way a surveyor would read the ground: where it stands highest,
// where it can be crossed, how the sea cuts into it. Pure, and coarse on purpose:
// a place is something you could name from a day's walk away.

import { SIDE, blur } from '../world/heightfield.js'
import { createNamer } from './names.js'

export const EXTENT = 800                 // world units across, as world.SIZE (which drags in a worker)
const GRID = 129
const CHART = 257

const QUOTA = { summit: 8, pass: 2, bay: 3, headland: 3, lake: 3, island: 3, plain: 2 }
const APART = 62                          // world units between any two names
const APART_KIND = 105                    // and between two of a kind
const MOST = 20

/** Every step-th sample of a 2^n + 1 field, so that no more than `most` remain a side. */
export function downsample(field, side, most) {
  const step = Math.max(1, Math.round((side - 1) / (most - 1)))
  const n = (side - 1) / step + 1
  const out = new Float32Array(n * n)
  for (let z = 0; z < n; z++) {
    for (let x = 0; x < n; x++) out[z * n + x] = field[z * step * side + x * step]
  }
  return { data: out, n, step }
}

/**
 * The ground as the sheet draws it. Coasts, islands and lakes must be read from
 * this and nothing else, or a name lands in water the map shows as open sea.
 */
export function smooth(field, side) {
  const { data, n } = downsample(field, side, CHART)
  return { h: blur(data, n > 129 ? 1.1 : 0.6, n), n }
}

/** 4-connected components of cells where mask == want: a label per cell, and sizes. */
function components(mask, n, want) {
  const label = new Int32Array(n * n).fill(-1), stack = new Int32Array(n * n)
  const list = []
  for (let start = 0; start < n * n; start++) {
    if (mask[start] !== want || label[start] >= 0) continue
    const id = list.length
    const c = { size: 0, border: false, sx: 0, sz: 0, cells: [] }
    let top = 0
    stack[top++] = start
    label[start] = id
    while (top) {
      const i = stack[--top], x = i % n, z = (i - x) / n
      c.size++
      c.sx += x
      c.sz += z
      c.cells.push(i)
      if (x === 0 || z === 0 || x === n - 1 || z === n - 1) c.border = true
      for (let k = 0; k < 4; k++) {
        const j = k === 0 ? (x > 0 ? i - 1 : -1) : k === 1 ? (x < n - 1 ? i + 1 : -1)
          : k === 2 ? (z > 0 ? i - n : -1) : (z < n - 1 ? i + n : -1)
        if (j >= 0 && label[j] < 0 && mask[j] === want) {
          label[j] = id
          stack[top++] = j
        }
      }
    }
    list.push(c)
  }
  return { label, list }
}

/** Approximate distance, in cells, from each set cell to the nearest unset one (3-4 chamfer). */
export function distance(mask, n) {
  const d = new Float32Array(n * n)
  for (let i = 0; i < d.length; i++) d[i] = mask[i] ? 1e6 : 0
  const relax = (i, x, z, dx, dz, w) => {
    const u = x + dx, v = z + dz
    if (u < 0 || v < 0 || u >= n || v >= n) return
    const t = d[v * n + u] + w
    if (t < d[i]) d[i] = t
  }
  for (let z = 0; z < n; z++) {
    for (let x = 0; x < n; x++) {
      const i = z * n + x
      if (!d[i]) continue
      relax(i, x, z, -1, 0, 1); relax(i, x, z, 0, -1, 1); relax(i, x, z, -1, -1, 1.4); relax(i, x, z, 1, -1, 1.4)
    }
  }
  for (let z = n - 1; z >= 0; z--) {
    for (let x = n - 1; x >= 0; x--) {
      const i = z * n + x
      if (!d[i]) continue
      relax(i, x, z, 1, 0, 1); relax(i, x, z, 0, 1, 1); relax(i, x, z, 1, 1, 1.4); relax(i, x, z, -1, 1, 1.4)
    }
  }
  return d
}

/**
 * Topographic prominence by flooding downwards: cells are added from highest to
 * lowest, and when two peaks' territories touch, the lower peak has found its
 * saddle. One pass gives both the summits and the passes.
 */
function prominence(h, n, sea) {
  const order = []
  for (let i = 0; i < h.length; i++) if (h[i] > sea) order.push(i)
  order.sort((a, b) => h[b] - h[a] || a - b)

  const parent = new Int32Array(h.length).fill(-1)
  const find = i => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]]
    return i
  }
  const summits = [], saddles = []
  for (const i of order) {
    const x = i % n, z = (i - x) / n
    parent[i] = i
    let root = i
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const u = x + dx, v = z + dz, j = v * n + u
        if (u < 0 || v < 0 || u >= n || v >= n || j === i || parent[j] < 0) continue
        const other = find(j)
        if (other === root) continue
        // a component is rooted at its highest cell
        const high = h[other] > h[root] || (h[other] === h[root] && other < root) ? other : root
        const low = high === other ? root : other
        if (low !== i) {
          summits.push({ i: low, rise: h[low] - h[i] })
          saddles.push({ i, rise: h[low] - h[i] })
        }
        parent[low] = high
        root = high
      }
    }
  }
  // what never merged is the top of its own island
  for (const i of order) if (find(i) === i) summits.push({ i, rise: h[i] - sea })
  return { summits, saddles }
}

/**
 * @param {Float32Array} field altitudes, side x side
 * @param {number} seaLevel in field units
 * @param {number} scale world units (metres, on the sheet) per field unit
 * @returns {{name, kind, x, z, altitude}[]} most important first
 */
export function findPlaces(field, side = SIDE, seaLevel = 0.24, seed = 0, scale = 1) {
  const { data, n, step } = downsample(field, side, GRID)
  const h = blur(data, n > 64 ? 1 : 0.5, n)
  const land = new Uint8Array(n * n)
  let top = seaLevel
  for (let i = 0; i < h.length; i++) {
    land[i] = h[i] > seaLevel ? 1 : 0
    if (h[i] > top) top = h[i]
  }
  const range = top - seaLevel
  const cell = EXTENT / (n - 1), unit = n / GRID       // thresholds are written for GRID
  const found = []
  // cell i of a grid `m` wide; its altitude is read at cell `peak` of the same grid
  const add = (kind, i, score, m = n, peak = i) => {
    const x = i % m, z = (i - x) / m
    const edge = (m - 1) / 64, last = m - 1 - edge
    if (x < edge || z < edge || x > last || z > last) return
    const at = v => v / (m - 1) * EXTENT - EXTENT / 2
    const fine = (side - 1) / (m - 1)
    found.push({ kind, i: z / (m - 1) * 1e3 + x / (m - 1), x: at(x), z: at(z), gx: Math.round(peak % m * fine), gz: Math.round(Math.floor(peak / m) * fine), score })
  }
  const nearest = (cells, cx, cz, w) => {
    let best = cells[0], far = Infinity
    for (const i of cells) {
      const d = (i % w - cx) ** 2 + (Math.floor(i / w) - cz) ** 2
      if (d < far) { far = d; best = i }
    }
    return best
  }

  if (range > 1e-3 && scale > 0) {             // a flat world has no summits
    const { summits, saddles } = prominence(h, n, seaLevel)
    let highest = null
    for (const s of summits) if (!highest || h[s.i] > h[highest.i]) highest = s
    for (const s of summits) {
      const share = s.rise / range
      if (s === highest) add('summit', s.i, 2)
      else if (share > 0.05) add('summit', s.i, 0.3 + share * 0.5 + (h[s.i] - seaLevel) / range * 0.3)
    }
    for (const s of saddles) {
      const share = s.rise / range
      if (share > 0.08 && h[s.i] - seaLevel > range * 0.12) add('pass', s.i, 0.55 + share * 0.4)
    }
  }

  // islands and lakes are questions of topology, so they are asked of the sheet's own grid
  const chart = smooth(field, side)
  const w = chart.n, big = (w / GRID) ** 2
  const soil = new Uint8Array(w * w)
  for (let i = 0; i < soil.length; i++) soil[i] = chart.h[i] > seaLevel ? 1 : 0
  const grounds = components(soil, w, 1)
  let main = null
  for (const c of grounds.list) if (!main || c.size > main.size) main = c
  for (const c of grounds.list) {
    if (c === main || c.size < 6 * big) continue
    let peak = c.cells[0]
    for (const i of c.cells) if (chart.h[i] > chart.h[peak]) peak = i
    let score = 0.55 + Math.min(0.4, c.size / (w * w) * 8)
    // a rock and the top of the rock are one place, and it is called an island
    if (c.size < w * w * 0.03) {
      const id = grounds.label[c.cells[0]]
      for (let k = found.length - 1; k >= 0; k--) {
        const p = found[k]
        const at = v => Math.round((v / EXTENT + 0.5) * (w - 1))
        if (p.kind !== 'summit' || grounds.label[at(p.z) * w + at(p.x)] !== id) continue
        score = Math.max(score, p.score)
        found.splice(k, 1)
      }
    }
    add('island', nearest(c.cells, c.sx / c.size, c.sz / c.size, w), score, w, peak)
  }
  for (const c of components(soil, w, 0).list) {
    if (c.border || c.size < 5 * big) continue
    add('lake', nearest(c.cells, c.sx / c.size, c.sz / c.size, w), 0.6 + Math.min(0.4, c.size / (w * w) * 20), w)
  }
  const waters = components(land, n, 0)

  // a bay is water that sees mostly land, a headland land that sees mostly water
  const share = blur(Float32Array.from(land), 5 * unit, n)
  for (let z = 4; z < n - 4; z++) {
    for (let x = 4; x < n - 4; x++) {
      const i = z * n + x
      if (land[i] === land[i - 1] && land[i] === land[i + 1] && land[i] === land[i - n] && land[i] === land[i + n]) continue
      if (land[i]) {
        if (share[i] < 0.34) add('headland', i, 0.45 + (0.34 - share[i]))
      } else if (share[i] > 0.62 && waters.list[waters.label[i]].border) {
        add('bay', i, 0.45 + (share[i] - 0.62))
      }
    }
  }

  // plains: the middle of the largest stretches that hardly rise or fall
  const flat = new Uint8Array(n * n)
  const gentle = Math.max(range * 0.07, 1e-4)
  for (let z = 1; z < n - 1; z++) {
    for (let x = 1; x < n - 1; x++) {
      const i = z * n + x
      flat[i] = land[i] && Math.abs(h[i + 1] - h[i - 1]) < gentle && Math.abs(h[i + n] - h[i - n]) < gentle ? 1 : 0
    }
  }
  const room = distance(flat, n)
  for (const c of components(flat, n, 1).list) {
    let best = c.cells[0]
    for (const i of c.cells) if (room[i] > room[best]) best = i
    if (room[best] >= 3.5 * unit) add('plain', best, 0.38 + Math.min(0.35, room[best] / n * 3))
  }

  // the most telling first, and no crowding
  found.sort((a, b) => b.score - a.score || a.i - b.i)
  const chosen = [], count = {}
  for (const p of found) {
    if (chosen.length >= MOST) break
    if ((count[p.kind] ?? 0) >= QUOTA[p.kind]) continue
    if (chosen.some(q => Math.hypot(p.x - q.x, p.z - q.z) < (p.kind === q.kind ? APART_KIND : APART))) continue
    count[p.kind] = (count[p.kind] ?? 0) + 1
    chosen.push(p)
  }

  const name = createNamer(seed)
  return chosen.map(({ kind, x, z, gx, gz }) => {
    // the coarse grid finds the hill; the field itself says exactly where its top is
    if (kind === 'summit') {
      const cx = gx, cz = gz
      for (let v = Math.max(0, cz - step); v <= Math.min(side - 1, cz + step); v++) {
        for (let u = Math.max(0, cx - step); u <= Math.min(side - 1, cx + step); u++) {
          if (field[v * side + u] > field[gz * side + gx]) { gx = u; gz = v }
        }
      }
      x = gx / (side - 1) * EXTENT - EXTENT / 2
      z = gz / (side - 1) * EXTENT - EXTENT / 2
    }
    const height = kind === 'lake' || kind === 'bay' ? 0 : field[gz * side + gx] - seaLevel
    return { name: name(kind, x, z), kind, x, z, altitude: Math.max(0, height * scale) }
  })
}
