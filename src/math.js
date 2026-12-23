// Scalars, a seeded PRNG, and the handful of 4x4 operations a camera needs.
// Matrices are column-major Float32Arrays, written in place: nothing here
// allocates, because all of it runs every frame.

export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x))
export const lerp = (a, b, t) => a + (b - a) * t
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}

/** Frame-rate independent approach factor: covers `1 - 1/e` of the gap in `tau` seconds. */
export const approach = (dt, tau) => 1 - Math.exp(-dt / tau)

/** mulberry32: a small, fast, seedable generator. Returns a function giving [0, 1). */
export function prng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6D2B79F5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** FNV-1a over any array of bytes. */
export function hashBytes(bytes, seed = 0x811c9dc5) {
  let h = seed >>> 0
  for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 0x01000193)
  return h >>> 0
}

export function perspective(out, fovY, aspect, near, far) {
  const f = 1 / Math.tan(fovY / 2)
  out.fill(0)
  out[0] = f / aspect
  out[5] = f
  out[10] = (far + near) / (near - far)
  out[11] = -1
  out[14] = 2 * far * near / (near - far)
}

export function orthographic(out, halfWidth, halfHeight, near, far) {
  out.fill(0)
  out[0] = 1 / halfWidth
  out[5] = 1 / halfHeight
  out[10] = 2 / (near - far)
  out[14] = (far + near) / (near - far)
  out[15] = 1
}

/** View matrix for an eye at (x,y,z) looking along `yaw`/`pitch`, rolled by `roll`. */
export function viewMatrix(out, x, y, z, yaw, pitch, roll = 0) {
  const sy = Math.sin(yaw), cy = Math.cos(yaw)
  const sp = Math.sin(pitch), cp = Math.cos(pitch)
  const sr = Math.sin(roll), cr = Math.cos(roll)
  // forward f = (sy cp, sp, cy cp); right r = f x up; up u = r x f
  const fx = sy * cp, fy = sp, fz = cy * cp
  let rx = -cy, ry = 0, rz = sy
  let ux = -sy * sp, uy = cp, uz = -cy * sp
  if (roll !== 0) {
    const ax = rx * cr + ux * sr, ay = ry * cr + uy * sr, az = rz * cr + uz * sr
    ux = ux * cr - rx * sr; uy = uy * cr - ry * sr; uz = uz * cr - rz * sr
    rx = ax; ry = ay; rz = az
  }
  out[0] = rx; out[4] = ry; out[8] = rz; out[12] = -(rx * x + ry * y + rz * z)
  out[1] = ux; out[5] = uy; out[9] = uz; out[13] = -(ux * x + uy * y + uz * z)
  out[2] = -fx; out[6] = -fy; out[10] = -fz; out[14] = fx * x + fy * y + fz * z
  out[3] = 0; out[7] = 0; out[11] = 0; out[15] = 1
}

/** out = a * b. `out` must not alias either operand. */
export function multiply(out, a, b) {
  for (let c = 0; c < 16; c += 4) {
    const b0 = b[c], b1 = b[c + 1], b2 = b[c + 2], b3 = b[c + 3]
    for (let r = 0; r < 4; r++) {
      out[c + r] = a[r] * b0 + a[4 + r] * b1 + a[8 + r] * b2 + a[12 + r] * b3
    }
  }
}

/** General inverse. Returns false (and leaves `out` alone) if `m` is singular. */
export function invert(out, m) {
  const [a, b, c, d, e, f, g, h, i, j, k, l, n, o, p, q] = m
  const t0 = a * f - b * e, t1 = a * g - c * e, t2 = a * h - d * e
  const t3 = b * g - c * f, t4 = b * h - d * f, t5 = c * h - d * g
  const s0 = i * o - j * n, s1 = i * p - k * n, s2 = i * q - l * n
  const s3 = j * p - k * o, s4 = j * q - l * o, s5 = k * q - l * p
  const det = t0 * s5 - t1 * s4 + t2 * s3 + t3 * s2 - t4 * s1 + t5 * s0
  if (!det) return false
  const v = 1 / det
  out[0] = (f * s5 - g * s4 + h * s3) * v
  out[1] = (c * s4 - b * s5 - d * s3) * v
  out[2] = (o * t5 - p * t4 + q * t3) * v
  out[3] = (k * t4 - j * t5 - l * t3) * v
  out[4] = (g * s2 - e * s5 - h * s1) * v
  out[5] = (a * s5 - c * s2 + d * s1) * v
  out[6] = (p * t2 - n * t5 - q * t1) * v
  out[7] = (i * t5 - k * t2 + l * t1) * v
  out[8] = (e * s4 - f * s2 + h * s0) * v
  out[9] = (b * s2 - a * s4 - d * s0) * v
  out[10] = (n * t4 - o * t2 + q * t0) * v
  out[11] = (j * t2 - i * t4 - l * t0) * v
  out[12] = (f * s1 - e * s3 - g * s0) * v
  out[13] = (a * s3 - b * s1 + c * s0) * v
  out[14] = (o * t1 - n * t3 - p * t0) * v
  out[15] = (i * t3 - j * t1 + k * t0) * v
  return true
}

/**
 * Tilt a projection's near plane onto the horizontal plane y = `level`, keeping what
 * is above it (Lengyel's oblique frustum). `view` is the view matrix it goes with.
 */
export function clipBelow(proj, view, level) {
  // the plane (0, 1, 0, -level) in view space: inverse-transpose of the view, whose
  // upper 3x3 is orthogonal, so its second column is the rotated normal
  const a = view[4], b = view[5], c = view[6]
  const d = -(level + a * view[12] + b * view[13] + c * view[14])
  // the clip-space corner opposite the plane, back in view space
  const x = (Math.sign(a) + proj[8]) / proj[0]
  const y = (Math.sign(b) + proj[9]) / proj[5]
  const w = (1 + proj[10]) / proj[14]
  const k = 2 / (a * x + b * y - c + d * w)
  proj[2] = a * k
  proj[6] = b * k
  proj[10] = c * k + 1
  proj[14] = d * k
}

/** The six clip planes of a view-projection matrix, as 24 floats (a, b, c, d) x 6. */
export function frustumPlanes(out, m) {
  for (let i = 0; i < 6; i++) {
    const row = i >> 1, sign = i & 1 ? -1 : 1
    for (let c = 0; c < 4; c++) out[i * 4 + c] = m[c * 4 + 3] + sign * m[c * 4 + row]
  }
}

/** Conservative: true unless the box is entirely outside one plane. */
export function boxInFrustum(planes, x0, y0, z0, x1, y1, z1) {
  for (let i = 0; i < 24; i += 4) {
    const a = planes[i], b = planes[i + 1], c = planes[i + 2]
    // test the corner furthest along the plane's normal
    if (a * (a > 0 ? x1 : x0) + b * (b > 0 ? y1 : y0) + c * (c > 0 ? z1 : z0) + planes[i + 3] < 0) {
      return false
    }
  }
  return true
}
