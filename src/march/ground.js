// Questions about the ground that walking, picking and planning all ask. Pure:
// a field of altitudes and a scale in, world units out. Allocates nothing.

import { CELLS, SIDE, sample } from '../world/heightfield.js'
import { SIZE } from '../world/world.js'

export const HALF = SIZE / 2

/** World Y of the field itself; edge values continue beyond the square. */
export function heightAt(field, scale, x, z) {
  return (sample(field, (x / SIZE + 0.5) * CELLS, (z / SIZE + 0.5) * CELLS) - 0.5) * scale
}

/** What is left beyond the slab: its walls, and a long way down. */
export const bedrock = scale => -0.5 * scale - 34

/** Like heightAt, but outside the square there is no ground, only sea or nothing. */
export function landAt(field, scale, x, z) {
  return x < -HALF || x > HALF || z < -HALF || z > HALF ? bedrock(scale) : heightAt(field, scale, x, z)
}

/**
 * The floor under a body: the higher of the field and the mesh drawn from it. A
 * coarse mesh skips samples, so in a hollow the picture sits above the data.
 * `stride` is field samples per quad; the triangles match the ones in terrain.js.
 */
export function surfaceAt(field, scale, stride, x, z) {
  if (x < -HALF || x > HALF || z < -HALF || z > HALF) return bedrock(scale)
  const gx = (x / SIZE + 0.5) * CELLS, gz = (z / SIZE + 0.5) * CELLS
  const last = CELLS / stride - 1
  const qx = Math.min(last, Math.floor(gx / stride)), qz = Math.min(last, Math.floor(gz / stride))
  const fx = gx / stride - qx, fz = gz / stride - qz
  const i = qz * stride * SIDE + qx * stride
  const a = field[i], b = field[i + stride], c = field[i + stride * SIDE], d = field[i + stride * SIDE + stride]
  let h
  if ((qx + qz) & 1) h = fx + fz < 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz)
  else h = fz > fx ? a + (c - a) * fz + (d - c) * fx : a + (b - a) * fx + (d - b) * fz
  return (Math.max(h, sample(field, gx, gz)) - 0.5) * scale
}

/**
 * The summit of the tallest massif, not merely the tallest spike: the highest
 * point of a smoothed copy, then up to the true top nearby. Kept off the very edge,
 * where a slab's cut face would stand for a mountain.
 */
export function summit(field, scale) {
  const step = 16, reach = HALF - 40
  let best = -Infinity, bx = 0, bz = 0
  for (let z = -reach; z <= reach; z += step) {
    for (let x = -reach; x <= reach; x += step) {
      let sum = 0
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) sum += heightAt(field, scale, x + i * step, z + j * step)
      if (sum > best) { best = sum; bx = x; bz = z }
    }
  }
  let y = heightAt(field, scale, bx, bz), px = bx, pz = bz
  for (let z = bz - 24; z <= bz + 24; z += 4) {
    for (let x = bx - 24; x <= bx + 24; x += 4) {
      const h = heightAt(field, scale, x, z)
      if (h > y) { y = h; px = x; pz = z }
    }
  }
  return { x: px, y, z: pz }
}

/**
 * The middle of the high ground around a summit: what the eye takes for the
 * mountain. A table mountain's highest sample may be one of its corners.
 */
export function massif(field, scale, sea, peak) {
  const high = sea + (peak.y - sea) * 0.6
  let sx = 0, sz = 0, sum = 0
  for (let z = peak.z - 144; z <= peak.z + 144; z += 16) {
    for (let x = peak.x - 144; x <= peak.x + 144; x += 16) {
      const w = landAt(field, scale, x, z) - high
      if (w > 0) { sx += x * w; sz += z * w; sum += w }
    }
  }
  return sum ? { x: (peak.x + sx / sum) / 2, z: (peak.z + sz / sum) / 2 } : peak
}

/**
 * Raise a line until it clears `floor` everywhere, without kinks: each sample takes
 * the highest floor nearby, and the result is averaged over the same reach, which
 * cannot take any sample below its own floor.
 */
export function lift(floor, reach) {
  const n = floor.length, high = new Float32Array(n), out = new Float32Array(n)
  const clampi = i => Math.min(n - 1, Math.max(0, i))
  for (let i = 0; i < n; i++) {
    let m = -Infinity
    for (let k = -reach; k <= reach; k++) m = Math.max(m, floor[clampi(i + k)])
    high[i] = m
  }
  for (let i = 0; i < n; i++) {
    let sum = 0
    for (let k = -reach; k <= reach; k++) sum += high[clampi(i + k)]
    out[i] = sum / (2 * reach + 1)
  }
  return out
}

/**
 * How far to arc above a straight flight so as to clear what lies under it, at
 * even steps along the way: a tent over every obstacle, pegged down at both ends.
 * @param need  height missing at each step (zero or less where there is room)
 */
export function arc(need, out = new Float32Array(need.length)) {
  const n = need.length - 1
  for (let i = 0; i <= n; i++) {
    let most = 0
    for (let j = 1; j < n; j++) most = Math.max(most, need[j] * Math.min(i / j, (n - i) / (n - j)))
    out[i] = most
  }
  return out
}
