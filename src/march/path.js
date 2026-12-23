// The way up. A* over a coarse grid where steepness and water are expensive but
// never forbidden, so there is a route across any world; then smoothed, and walked
// by arc length, so whoever follows it cannot get stuck.

import { HALF, heightAt, lift, summit } from './ground.js'

export const GRID = 97
const CELL = HALF * 2 / (GRID - 1)
const SPACING = 3                 // between points of the finished route

const at = i => i * CELL - HALF
const index = (x) => Math.round((Math.min(HALF, Math.max(-HALF, x)) + HALF) / CELL)

/** Cost per unit of ground covered, going from height `a` to height `b`. */
function effort(a, b, dist, sea) {
  const slope = Math.abs(b - a) / dist
  let cost = 1 + slope * slope * 6
  if (slope > 1.19) cost += 20                // past 50 degrees: only if there is no other way
  if (b > a) cost += slope                    // all else equal, the gentler climb
  if (b < sea) cost += b < sea - 3 ? 8 : 3    // swim if you must, wade if it saves a climb
  return cost
}

/** How steeply the ground around each cell rises above it: walls close by, no view. */
function crowding(heights) {
  const out = new Float32Array(GRID * GRID)
  for (let z = 1; z < GRID - 1; z++) {
    for (let x = 1; x < GRID - 1; x++) {
      const c = z * GRID + x
      let sum = 0
      for (let j = -GRID; j <= GRID; j += GRID) for (let i = -1; i <= 1; i++) sum += Math.max(0, heights[c + j + i] - heights[c])
      out[c] = sum / (8 * CELL)
    }
  }
  return out
}

/** Grid cells from `start` to `goal`, as indices z * GRID + x. */
export function astar(heights, start, goal, sea) {
  const n = GRID * GRID
  const cost = new Float64Array(n).fill(Infinity), from = new Int32Array(n).fill(-1)
  const done = new Uint8Array(n), hemmed = crowding(heights)
  const heap = []                              // [priority, cell], a binary min-heap
  const push = (p, c) => {
    let i = heap.push([p, c]) - 1
    for (let up = (i - 1) >> 1; i && heap[up][0] > p; i = up, up = (i - 1) >> 1) heap[i] = heap[up]
    heap[i] = [p, c]
  }
  const pop = () => {
    const top = heap[0][1], last = heap.pop()
    if (heap.length) {
      let i = 0
      for (let c = 1; c < heap.length; i = c, c = 2 * i + 1) {
        if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++
        if (heap[c][0] >= last[0]) break
        heap[i] = heap[c]
      }
      heap[i] = last
    }
    return top
  }
  const gx = goal % GRID, gz = goal / GRID | 0
  cost[start] = 0
  push(0, start)
  while (heap.length) {
    const c = pop()
    if (c === goal) break
    if (done[c]) continue
    done[c] = 1
    const x = c % GRID, z = c / GRID | 0
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const nx = x + i, nz = z + j
        if ((!i && !j) || nx < 0 || nz < 0 || nx >= GRID || nz >= GRID) continue
        const next = nz * GRID + nx, dist = (i && j ? Math.SQRT2 : 1) * CELL
        // prefer the open: spurs and plains over the floors of clefts
        const g = cost[c] + dist * (effort(heights[c], heights[next], dist, sea) + hemmed[next] * 3)
        if (g >= cost[next]) continue
        cost[next] = g
        from[next] = c
        push(g + Math.hypot(gx - nx, gz - nz) * CELL, next)
      }
    }
  }
  const path = []
  for (let c = goal; c >= 0; c = from[c]) path.push(c)
  return path.reverse()
}

/** The direction from a summit with the most open water in it. */
export function seaward(field, scale, peak, sea) {
  let best = -Infinity, yaw = 0
  for (let k = 0; k < 32; k++) {
    const a = k / 32 * Math.PI * 2, sx = Math.sin(a), sz = Math.cos(a)
    let horizon = -Infinity, score = 0
    for (let t = 8; t <= 640; t += 8) {
      const x = peak.x + sx * t, z = peak.z + sz * t
      const out = Math.abs(x) > HALF || Math.abs(z) > HALF
      const h = out ? sea : heightAt(field, scale, x, z)
      const elevation = (Math.max(h, sea) - peak.y - 2) / t
      // only what can actually be seen counts, and nearer water fills more of the view
      if (elevation >= horizon) {
        if (h <= sea) score += 1 / (1 + t / 300)
        horizon = elevation
      }
    }
    if (score > best) { best = score; yaw = a }
  }
  return yaw
}

/**
 * A walkable route from (x, z) to the summit of the tallest massif.
 * @returns {{points: Float32Array, count: number, length: number, peak, seaYaw: number}}
 *   points are x, z pairs, SPACING apart along the way (the last may be closer)
 */
export function planMarch(field, scale, sea, x, z) {
  const heights = new Float32Array(GRID * GRID)
  for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) heights[j * GRID + i] = heightAt(field, scale, at(i), at(j))
  const peak = summit(field, scale)
  const cells = astar(heights, index(z) * GRID + index(x), index(peak.z) * GRID + index(peak.x), sea)

  // corners of the grid path, with the true ends in place of the nearest cells
  const px = cells.map(c => at(c % GRID)), pz = cells.map(c => at(c / GRID | 0))
  px[0] = x; pz[0] = z
  if (cells.length < 2) { px.push(peak.x); pz.push(peak.z) }
  px[px.length - 1] = peak.x; pz[pz.length - 1] = peak.z
  // the eight-way staircase becomes a path
  for (let pass = 0; pass < 16; pass++) {
    for (let i = 1; i < px.length - 1; i++) {
      px[i] = (px[i - 1] + 2 * px[i] + px[i + 1]) / 4
      pz[i] = (pz[i - 1] + 2 * pz[i] + pz[i + 1]) / 4
    }
  }

  // resample evenly, so arc length is just an index
  const out = [px[0], pz[0]]
  let carry = 0, length = 0
  for (let i = 1; i < px.length; i++) {
    const ax = px[i - 1], az = pz[i - 1], d = Math.hypot(px[i] - ax, pz[i] - az)
    let t = SPACING - carry
    for (; t <= d; t += SPACING) {
      out.push(ax + (px[i] - ax) * t / d, az + (pz[i] - az) * t / d)
      length += SPACING
    }
    carry = d - (t - SPACING)
  }
  if (carry > 1e-3) { out.push(peak.x, peak.z); length += carry }
  return { points: Float32Array.from(out), count: out.length / 2, length, peak, seaYaw: seaward(field, scale, peak, sea) }
}

/** The point `s` units along a route, written into out[0] (x) and out[1] (z). */
export function alongRoute(route, s, out) {
  const { points, count, length } = route
  const t = Math.min(length, Math.max(0, s))
  const i = Math.min(count - 2, Math.floor(t / SPACING))
  if (i < 0) { out[0] = points[0]; out[1] = points[1]; return out }
  const span = i === count - 2 ? length - i * SPACING : SPACING
  const f = span > 0 ? Math.min(1, (t - i * SPACING) / span) : 1
  out[0] = points[2 * i] + (points[2 * i + 2] - points[2 * i]) * f
  out[1] = points[2 * i + 1] + (points[2 * i + 3] - points[2 * i + 1]) * f
  return out
}

/**
 * How high to carry the eye at each point of a route, settled once: never below
 * `footing` anywhere near, and with no kinks, so that nothing can jitter.
 */
export function profile(route, footing) {
  const floor = new Float32Array(route.count), p = [0, 0]
  for (let i = 0; i < route.count; i++) {
    let most = -Infinity
    // finely: a needle of rock can stand between two points of the route
    for (let d = -1.5; d <= 1.5; d += 0.25) {
      alongRoute(route, i * SPACING + d, p)
      most = Math.max(most, footing(p[0], p[1]))
    }
    floor[i] = most
  }
  return lift(floor, 3)
}

/** A profile read `s` units along its route. */
export function along(route, heights, s) {
  const i = Math.max(0, Math.min(route.count - 1, Math.min(route.length, s) / SPACING))
  const a = Math.floor(i), b = Math.min(route.count - 1, a + 1)
  return heights[a] + (heights[b] - heights[a]) * (i - a)
}
