// The Fontcuberta gesture: a picture becomes nothing but a field of altitudes, and
// what it was a picture of is discarded. Pure functions over Float32Arrays, so they
// run the same in the page, in the worker and in the tests.
//
// A field is SIDE x SIDE samples on grid *corners*, 2^n + 1 of them, so any coarser
// power-of-two mesh lands exactly on samples and never has to interpolate.

export const CELLS = 512
export const SIDE = CELLS + 1

/** Rec. 601 luminance of SIDE x SIDE RGBA bytes, as [0, 1]. */
export function luminance(rgba, out = new Float32Array(SIDE * SIDE)) {
  for (let i = 0, j = 0; i < out.length; i++, j += 4) {
    out[i] = (rgba[j] * 0.299 + rgba[j + 1] * 0.587 + rgba[j + 2] * 0.114) / 255
  }
  return out
}

/** Separable Gaussian, clamped at the edges. */
export function blur(src, sigma, side = SIDE) {
  if (sigma <= 0) return Float32Array.from(src)
  const radius = Math.ceil(sigma * 3)
  const kernel = Float32Array.from({ length: radius * 2 + 1 },
    (_, i) => Math.exp(-((i - radius) ** 2) / (2 * sigma * sigma)))
  const total = kernel.reduce((a, b) => a + b)
  for (let i = 0; i < kernel.length; i++) kernel[i] /= total

  // each line is copied out with its ends drawn on, so that the inner loop has no edges
  const row = new Float32Array(side + radius * 2)
  const pass = (from, to, step, stride) => {
    for (let line = 0; line < side; line++) {
      const base = line * stride
      for (let i = 0; i < side; i++) row[i + radius] = from[base + i * step]
      row.fill(row[radius], 0, radius)
      row.fill(row[side + radius - 1], side + radius)
      for (let i = 0; i < side; i++) {
        let sum = 0
        for (let k = 0; k < kernel.length; k++) sum += row[i + k] * kernel[k]
        to[base + i * step] = sum
      }
    }
  }
  const tmp = new Float32Array(src.length), out = new Float32Array(src.length)
  pass(src, tmp, 1, side)
  pass(tmp, out, side, 1)
  return out
}

/** Relief algorithms: reshape raw luminance into terrain of a given character. In place. */
export const curves = {
  0: h => h,                                                    // linear
  1: h => h ** 1.7,                                             // eroded: valleys widen
  2: h => (Math.floor(h * 7) / 7) * 0.75 + h * 0.25,            // terraced: strata
  3: h => 1 - Math.abs(h * 2 - 1),                              // ridged: 1 - |2h - 1|
}

/**
 * Sink the borders so the world is an island and the march can start at the sea.
 * `amount` 0 leaves the original hard-edged slab; 1 rounds it off completely.
 */
export function coast(field, amount, side = SIDE) {
  if (amount <= 0) return
  // the rim always reaches the sea; how far in it starts to fall is what `amount` says
  const width = 0.05 + amount * 0.5, strength = Math.min(1, amount * 5)
  // a superellipse, x^4 + z^4: a square with its corners eased off
  const fourth = Float32Array.from({ length: side }, (_, i) => (i / (side - 1) * 2 - 1) ** 4)
  for (let z = 0; z < side; z++) {
    for (let x = 0; x < side; x++) {
      const r = Math.sqrt(Math.sqrt(fourth[x] + fourth[z]))
      // let the terrain itself perturb the shoreline, or it reads as a stencil
      const i = z * side + x
      const t = Math.min(1, Math.max(0, (1 - r) / width + (field[i] - 0.5) * 0.35 * amount))
      const keep = r >= 1 ? 0 : t * t * (3 - 2 * t)
      field[i] *= 1 - strength * (1 - keep)
    }
  }
}

/** Bilinear sample at grid coordinates (gx, gz) in [0, side - 1]; clamps outside. */
export function sample(field, gx, gz, side = SIDE) {
  const max = side - 1
  const x = gx < 0 ? 0 : gx > max ? max : gx, z = gz < 0 ? 0 : gz > max ? max : gz
  const x0 = Math.min(max - 1, Math.floor(x)), z0 = Math.min(max - 1, Math.floor(z))
  const fx = x - x0, fz = z - z0, i = z0 * side + x0
  const a = field[i] + (field[i + 1] - field[i]) * fx
  const b = field[i + side] + (field[i + side + 1] - field[i + side]) * fx
  return a + (b - a) * fz
}
