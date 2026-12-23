// Geological time. The blurred painting arrives as smooth stalagmites; this turns it
// into mountains. Three ideas, each O(cells):
//
//   talus    nothing stands steeper than rock can hold (a slope limit, not a simulation)
//   rivers   stream power incision: cells cut down towards where they drain, the more
//            water the faster. Solved implicitly, so big time steps are stable
//   silt     what the rivers cut, they drop again where the ground flattens
//
// Drop-by-drop particle erosion was the obvious alternative. It needs hundreds of
// thousands of drops to draw what drainage area gives exactly, it digs pits that have
// to be guarded against, and its tracks do not join up into a river network.

import { prng, clamp, lerp, smoothstep } from '../math.js'

const STEPS = 22                 // river steps at age 1
const CUT = 0.12                 // incision per step, per sqrt(cells drained)
const CELL_45 = 0.0071           // altitude per cell at 45 degrees, at default relief
const GULLY = 30, TRUNK = 900       // cells drained where wear begins, and where it is complete
const EPS = 1e-6                 // the fall given to flats, so that water always has somewhere to go
const BUCKETS = 1 << 16, PER_UNIT = 30000

/** Steepest slope, in altitude per cell, that rock holds after `age`: about 69 down to 45 degrees. */
export const talus = age => CELL_45 * lerp(2.6, 1, Math.sqrt(age))

/** How far above talus() the hardest rock may stand, as a factor. */
export const HARDEST = 1.35

/**
 * Wear `field` down in place, as `age` in (0, 1] worth of weather would.
 * Yields every few tens of milliseconds so the caller can show progress or give up.
 *
 * @param {Float32Array} field  altitudes in [0, 1], side x side
 * @param {Float32Array} wear   out: how much water has run over each cell, [0, 1]
 */
export function* erode(field, wear, { age, seed, side }) {
  const land = createLand(side, seed)
  const noise = createNoise(seed)
  const slope = new Float32Array(side * side)      // per cell: hard and soft rock
  for (let z = 0, i = 0; z < side; z++) {
    for (let x = 0; x < side; x++, i++) {
      const hardness = noise(x / 57, z / 57) * 0.65 + noise(x / 13, z / 13 + 40) * 0.35
      slope[i] = talus(age) * lerp(0.5, HARDEST, smoothstep(0.2, 0.8, hardness))
    }
  }

  roughen(field, noise, age, side)
  yield
  settle(field, slope, smoothstep(0, 0.15, age), land)
  // talus leaves clean cones, down which water runs in straight parallel lines
  pock(field, noise, age, side)
  yield

  // uplift, in effect: rivers may bite only so far below where the slopes settled, or
  // given time they would take the whole island down to the sea
  const bed = land.bed
  const depth = 0.04 + 0.09 * age
  for (let i = 0; i < field.length; i++) bed[i] = field[i] - depth

  const steps = age * STEPS
  for (let step = 0; step < steps; step++) {
    drain(field, land, step)
    const dt = Math.min(1, steps - step)
    incise(field, slope, CUT * dt, land)
    yield
    silt(field, dt, land)
    showWater(wear, field, land, age)
    yield
  }

  flatten(field, age, land)
  yield
  settle(field, slope, smoothstep(0, 0.15, age), land)
  yield
  soften(field, land.spare, side)
  // one last survey: fill whatever silt and slumping dammed, and map the water
  drain(field, land, STEPS)
  incise(field, slope, 0, land)
  yield
  disperse(land)
  showWater(wear, field, land, age)
}

/** Scratch memory for one run, so that no step allocates. */
function createLand(side, seed) {
  const n = side * side
  return {
    side, seed,
    order: new Int32Array(n),          // cells from the outlets upwards
    to: new Int32Array(n),             // where each cell drains; itself at an outlet
    area: new Float32Array(n),         // cells draining through, itself included
    water: new Float32Array(n),        // the surface with every pit filled
    load: new Float32Array(n),         // sediment in transit
    spare: new Float32Array(n),
    bed: new Float32Array(n),          // as deep as rivers may cut
    seen: new Uint8Array(n),
    next: new Int32Array(n),           // the queue: a list per bucket of altitude
    head: new Int32Array(BUCKETS),
    tail: new Int32Array(BUCKETS),
  }
}

/** Value noise in [0, 1], on a wrapping 256 x 256 lattice. */
function createNoise(seed) {
  const random = prng(seed ^ 0x5eed)
  const table = Float32Array.from({ length: 65536 }, random)
  return (u, v) => {
    // turned off the grid, or the lattice shows as plaid across every slope
    const x = u * 0.8 - v * 0.6, z = u * 0.6 + v * 0.8
    const x0 = Math.floor(x), z0 = Math.floor(z)
    let fx = x - x0, fz = z - z0
    fx *= fx * (3 - 2 * fx); fz *= fz * (3 - 2 * fz)
    const a = (z0 & 255) << 8, b = ((z0 + 1) & 255) << 8, c = x0 & 255, d = (x0 + 1) & 255
    const top = table[a | c] + (table[a | d] - table[a | c]) * fx
    const bottom = table[b | c] + (table[b | d] - table[b | c]) * fx
    return top + (bottom - top) * fz
  }
}

/**
 * Something for the water to catch on. The picture is pushed sideways a few cells, so
 * that smooth cones get crooked spurs, then creased with ridged noise.
 */
function roughen(field, noise, age, side) {
  const from = Float32Array.from(field), max = side - 1
  const amount = smoothstep(0, 0.35, age)
  for (let z = 0, i = 0; z < side; z++) {
    for (let x = 0; x < side; x++, i++) {
      // no displacement at the border, so an island stays an island
      const edge = Math.min(1, Math.min(x, z, max - x, max - z) / 16)
      const sx = clamp(x + (noise(x / 23, z / 23 + 80) + 0.5 * noise(x / 9, z / 9 + 120) - 0.75) * 14 * amount * edge, 0, max)
      const sz = clamp(z + (noise(x / 23 + 80, z / 23) + 0.5 * noise(x / 9 + 120, z / 9) - 0.75) * 14 * amount * edge, 0, max)
      const x0 = Math.min(max - 1, sx | 0), z0 = Math.min(max - 1, sz | 0), j = z0 * side + x0
      const fx = sx - x0, fz = sz - z0
      const a = from[j] + (from[j + 1] - from[j]) * fx
      const h = a + (from[j + side] + (from[j + side + 1] - from[j + side]) * fx - a) * fz

      let ridges = 0
      for (let wave = 44; wave > 5; wave /= 2) {
        ridges += (0.5 - Math.abs(noise(x / wave + wave, z / wave) * 2 - 1)) * wave
      }
      // nothing on the sea floor: it has to stay flat and stay put
      field[i] = clamp(h + ridges * 0.0011 * amount * smoothstep(0.02, 0.3, h), 0, 1)
    }
  }
}

/** Small bumps for the gullies to wander between. */
function pock(field, noise, age, side) {
  const amount = 0.0012 * smoothstep(0, 0.35, age)
  for (let z = 0, i = 0; z < side; z++) {
    for (let x = 0; x < side; x++, i++) {
      const bumps = (noise(x / 31, z / 31 + 31) - 0.5) * 22 + (noise(x / 15 + 7, z / 15) - 0.5) * 15 + (noise(x / 7, z / 7 + 7) - 0.5) * 7
      field[i] = clamp(field[i] + bumps * amount * smoothstep(0.02, 0.3, field[i]), 0, 1)
    }
  }
}

/**
 * Talus. The tallest surface under the land that respects `slope`, and the lowest one
 * over it, each found in two sweeps; a blend of the two respects it too, and keeps most of
 * the height: spires shed their tops and grow aprons.
 */
function settle(field, slope, amount, { side, spare, water }) {
  if (amount <= 0) return
  const under = spare, over = water
  for (let i = 0; i < field.length; i++) {
    under[i] = field[i]
    over[i] = -field[i]
  }
  limit(under, slope, side)
  limit(over, slope, side)
  for (let i = 0; i < field.length; i++) {
    field[i] += (under[i] * 0.4 - over[i] * 0.6 - field[i]) * amount
  }
}

/** Lower `h` until no cell stands more than slope x distance above another. */
function limit(h, slope, side) {
  for (const dir of [1, -1]) {
    // the second sweep is the first run backwards, neighbours mirrored
    const last = h.length - 1
    for (let z = 0; z < side; z++) {
      for (let x = 0; x < side; x++) {
        const i = dir > 0 ? z * side + x : last - (z * side + x)
        const s = slope[i]
        let v = h[i]
        if (x > 0) v = Math.min(v, h[i - dir] + s)
        if (z > 0) {
          const up = i - dir * side
          v = Math.min(v, h[up] + s)
          if (x > 0) v = Math.min(v, h[up - dir] + s * 1.414)
          if (x < side - 1) v = Math.min(v, h[up + dir] + s * 1.414)
          // knight's moves round off what would otherwise be octagonal pyramids
          if (x > 1) v = Math.min(v, h[up - 2 * dir] + s * 2.236)
          if (x < side - 2) v = Math.min(v, h[up + 2 * dir] + s * 2.236)
          if (z > 1) {
            if (x > 0) v = Math.min(v, h[up - dir * (side + 1)] + s * 2.236)
            if (x < side - 1) v = Math.min(v, h[up - dir * (side - 1)] + s * 2.236)
          }
        }
        h[i] = v
      }
    }
  }
}

/**
 * Where does the water go? A priority flood from the border visits cells from low to
 * high, raising pits to their spill point. Each drains to a lower cell already visited,
 * so `order` is a valid order to solve in, and one pass backwards sums drainage area.
 */
function drain(field, land, step) {
  const { side, order, to, area, water, seen, next, head, tail } = land
  head.fill(-1)
  seen.fill(0)
  const push = (i, level) => {
    water[i] = level
    seen[i] = 1
    const b = Math.min(BUCKETS - 1, level * PER_UNIT | 0)
    next[i] = -1
    if (head[b] < 0) head[b] = i
    else next[tail[b]] = i
    tail[b] = i
  }
  for (let k = 0; k < side; k++) {
    for (const i of [k, (side - 1) * side + k, k * side, k * side + side - 1]) {
      if (!seen[i]) push(i, field[i])
    }
  }

  // Steepest descent alone draws rivers along the eight grid directions. Weighing each
  // choice by luck, anew every step, lets them wander.
  const random = prng(land.seed + step * 7919)
  const luck = Float32Array.from({ length: 1024 }, () => 0.2 + 1.6 * random())
  let count = 0, steepest = 0

  const visit = (i, j, weight) => {
    if (!seen[j]) push(j, Math.max(field[j], water[i] + EPS))
    else if (seen[j] === 2) {
      const fall = (water[i] - water[j]) * weight * luck[(j * 37 + i) & 1023]
      if (fall > steepest) { steepest = fall; to[i] = j }
    }
  }

  for (let b = 0; b < BUCKETS; b++) {
    for (let i = head[b]; i >= 0; i = next[i]) {
      order[count++] = i
      seen[i] = 2
      to[i] = i
      steepest = 0
      const x = i % side, z = (i - x) / side
      const inner = x > 0 && z > 0 && x < side - 1 && z < side - 1
      if (x > 0) visit(i, i - 1, 1)
      if (x < side - 1) visit(i, i + 1, 1)
      if (z > 0) visit(i, i - side, 1)
      if (z < side - 1) visit(i, i + side, 1)
      if (inner) {
        visit(i, i - side - 1, 0.707)
        visit(i, i - side + 1, 0.707)
        visit(i, i + side - 1, 0.707)
        visit(i, i + side + 1, 0.707)
      } else to[i] = i                  // the border is where water leaves the world
    }
  }

  area.fill(1)
  for (let k = count - 1; k >= 0; k--) {
    const i = order[k]
    if (to[i] !== i) area[to[i]] += area[i]
  }
}

/**
 * Drainage area again, for the eye: shared among all the ways down, the steepest
 * getting most. It gathers into the same rivers, but does not comb every flat
 * hillside with parallel lines as single receivers on a grid do.
 */
function disperse({ side, order, area, water, next: rank }) {
  const offsets = [-side - 1, -side, -side + 1, -1, 1, side - 1, side, side + 1]
  const share = new Float64Array(8)
  for (let k = 0; k < order.length; k++) rank[order[k]] = k
  area.fill(1)
  for (let k = order.length - 1; k >= 0; k--) {
    const i = order[k], x = i % side
    if (x === 0 || x === side - 1 || i < side || i >= water.length - side) continue
    let total = 0
    for (let n = 0; n < 8; n++) {
      const j = i + offsets[n]
      const fall = rank[j] < k ? (water[i] - water[j]) * (n === 1 || n === 3 || n === 4 || n === 6 ? 1 : 0.707) : 0
      share[n] = fall * fall * fall * fall
      total += share[n]
    }
    if (total === 0) continue
    for (let n = 0; n < 8; n++) area[i + offsets[n]] += area[i] * share[n] / total
  }
}

/**
 * Stream power, dz/dt = -K sqrt(A) dz/dx, implicitly from the outlets up: each cell
 * moves towards its receiver's new height and can never overshoot it. A cell left
 * below its receiver is silted up to it, so no step can leave a pit.
 */
function incise(field, slope, cut, land) {
  const { side, order, to, area, load, bed } = land
  for (let k = 0; k < order.length; k++) {
    const i = order[k], r = to[i]
    load[i] = 0
    if (r === i) continue
    const base = field[r], h = field[i]
    if (h <= base) {
      field[i] = Math.min(1, base + EPS)
      continue
    }
    const run = (i - r) % side === 0 || Math.abs(i - r) === 1 ? 1 : 1.414
    const f = cut * Math.sqrt(area[i]) / run
    const worn = Math.max(Math.min((h + f * base) / (1 + f), base + slope[i] * run), Math.min(h, bed[i]))
    load[i] = h - worn
    field[i] = worn
  }
}

/**
 * Carry the spoil downhill. A river holds as much as its size and fall allow; the rest
 * settles, which is what flattens valley floors and fans out below the gullies.
 */
function silt(field, dt, land) {
  const { order, to, area, load } = land
  for (let k = order.length - 1; k >= 0; k--) {
    const i = order[k], r = to[i]
    if (r === i) continue
    const carry = Math.sqrt(area[i]) * (field[i] - field[r]) * 2
    if (load[i] > carry) {
      const dropped = Math.min((load[i] - carry) * 0.5, 0.004 * dt)
      field[i] = Math.min(1, field[i] + dropped)
      load[i] -= dropped
    }
    load[r] += load[i]
  }
}

/**
 * Valley floors. Rivers wander and take their banks with them: what stands only a
 * little above a big one, and near it, is brought most of the way down.
 */
function flatten(field, age, { side, area, spare, load }) {
  const bank = spare, rise = load.fill(3e-4), reach = 0.09 * age
  for (let i = 0; i < field.length; i++) bank[i] = area[i] > 180 ? field[i] : Infinity
  limit(bank, rise, side)
  for (let i = 0; i < field.length; i++) {
    const over = field[i] - bank[i]
    if (over > 0 && over < reach) field[i] = bank[i] + over * (over / reach) ** 2
  }
}

/** Drainage area on a log scale: open slopes 0, gullies faint, trunk rivers 1. */
function showWater(wear, field, { side, area }, age) {
  const full = Math.log(TRUNK / GULLY)
  const faded = smoothstep(0, 0.3, age)
  for (let i = 0; i < wear.length; i++) {
    const w = area[i] > GULLY ? Math.min(1, Math.log(area[i] / GULLY) / full) : 0
    // no rivers drawn across the flat floor of the sea
    wear[i] = w * faded * smoothstep(0.005, 0.05, field[i])
  }
  // widen: a river one cell across breaks up into dots when seen from the side
  for (let z = 1; z < side - 1; z++) {
    for (let i = z * side + 1, end = i + side - 2; i < end; i++) {
      const near = Math.max(wear[i + 1], wear[i + side]) * 0.93
      if (near > wear[i]) wear[i] = near
    }
  }
  for (let z = side - 2; z > 0; z--) {
    for (let x = side - 2, i = z * side + x; x > 0; x--, i--) {
      const near = Math.max(wear[i - 1], wear[i - side]) * 0.8
      if (near > wear[i]) wear[i] = near
    }
  }
}

/** A quarter of the way to the neighbours' mean: takes the grid's edge off the gullies. */
function soften(field, from, side) {
  from.set(field)
  for (let z = 1; z < side - 1; z++) {
    for (let i = z * side + 1, end = i + side - 2; i < end; i++) {
      field[i] += ((from[i - 1] + from[i + 1] + from[i - side] + from[i + side]) / 4 - from[i]) * 0.25
    }
  }
}
