// What stands on the ground, and where. Pure data and arithmetic, no GL, so the
// placement rules can be tested in node.
//
// Every mesh is authored one unit tall, standing on y = 0; an instance's size is its
// height in world units. Vertices are eleven floats:
//   position 3, normal 3, colour 3, glow (0 none, 1 steady, 2 blinking, 3 windows,
//   4 a flat cut-out that turns to face the eye), sway

import { CELLS, SIDE } from '../world/heightfield.js'
import { CHUNKS, SIZE } from '../world/world.js'
import { clamp, prng } from '../math.js'

export const FLOATS = 11

// --- geometry ---------------------------------------------------------------

/** Vertices being collected; `glow` and `sway` apply to whatever is added next. */
let out = [], glow = 0, sway = 0

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = a => {
  const l = Math.hypot(a[0], a[1], a[2])
  return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : null
}
const rgb = hex => [(hex >> 16) / 255, (hex >> 8 & 255) / 255, (hex & 255) / 255]

/** One flat triangle, counter-clockwise from outside. `up` lights leaves as if they faced the sky. */
function tri(a, b, c, colour, up = false) {
  let n = unit(cross(sub(b, a), sub(c, a)))
  if (!n) return
  if (up) n = unit([n[0] * 0.4, Math.abs(n[1]) * 0.4 + 0.8, n[2] * 0.4])
  const k = typeof colour === 'function' ? colour(n) : colour
  for (const p of [a, b, c]) {
    out.push(p[0], p[1], p[2], n[0], n[1], n[2], k[0], k[1], k[2], glow, sway * Math.max(p[1], 0) ** 2)
  }
}

const quad = (a, b, c, d, colour, up) => { tri(a, b, c, colour, up); tri(a, c, d, colour, up) }

/** Both sides of a leaf, blade or flag: culling stays on for everything else. */
function leaf(a, b, c, colour) {
  tri(a, b, c, colour, true)
  tri(a, c, b, colour, true)
}

/**
 * A tapered prism along a path of [x, y, z, radius] points: trunks, cones, columns,
 * pipes, mushroom caps and boxes are all this. A radius of zero makes a point.
 */
function tube(path, sides, colour, { cap = false, base = false, turn = 0, sx = 1, sz = 1 } = {}) {
  const rings = path.map((p, i) => {
    const d = unit(sub(path[Math.min(i + 1, path.length - 1)], path[Math.max(i - 1, 0)])) ?? [0, 1, 0]
    // any perpendicular will do, as long as neighbouring rings agree on it
    const u = unit(cross(d, Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [0, -1, 0]))
    const v = cross(u, d)
    return Array.from({ length: sides }, (_, j) => {
      const a = turn + j / sides * 2 * Math.PI
      const c = Math.cos(a) * p[3] * sx, s = Math.sin(a) * p[3] * sz
      return [p[0] + u[0] * c + v[0] * s, p[1] + u[1] * c + v[1] * s, p[2] + u[2] * c + v[2] * s]
    })
  })
  for (let i = 0; i + 1 < rings.length; i++) {
    const a = rings[i], b = rings[i + 1]
    const k = Array.isArray(colour[0]) ? colour[i % colour.length] : colour
    for (let j = 0; j < sides; j++) {
      const n = (j + 1) % sides
      tri(a[j], b[j], a[n], k)
      tri(a[n], b[j], b[n], k)
    }
  }
  const flat = Array.isArray(colour[0]) ? colour[0] : colour
  const lid = (ring, p, top) => {
    for (let j = 0; j < sides; j++) {
      const n = (j + 1) % sides
      if (top) tri(p, ring[n], ring[j], flat)
      else tri(p, ring[j], ring[n], flat)
    }
  }
  if (cap) lid(rings.at(-1), path.at(-1).slice(0, 3), true)
  if (base) lid(rings[0], path[0].slice(0, 3), false)
}

const T = (1 + Math.sqrt(5)) / 2
const ICO = [[-1, T, 0], [1, T, 0], [-1, -T, 0], [1, -T, 0], [0, -1, T], [0, 1, T],
  [0, -1, -T], [0, 1, -T], [T, 0, -1], [T, 0, 1], [-T, 0, -1], [-T, 0, 1]].map(unit)
const ICO_FACES = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6,
  7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1]
const OCT = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]
const OCT_FACES = [0, 2, 4, 4, 2, 1, 1, 2, 5, 5, 2, 0, 4, 3, 0, 1, 3, 4, 5, 3, 1, 0, 3, 5]

/** A jittered icosahedron (or octahedron, far away): rocks and tree crowns. */
function lump([x, y, z], [rx, ry, rz], colour, { jitter = 0.25, seed = 1, coarse = false, mottle = 0, keel = 1 } = {}) {
  const random = prng(seed)
  const points = (coarse ? OCT : ICO).map(p => {
    const k = 1 + (random() - 0.5) * 2 * jitter
    // a boulder is broad underneath: `keel` flattens the lower half
    return [x + p[0] * rx * k, y + p[1] * ry * k * (p[1] < 0 ? keel : 1), z + p[2] * rz * k]
  })
  const faces = coarse ? OCT_FACES : ICO_FACES
  for (let i = 0; i < faces.length; i += 3) {
    const k = 1 + (random() - 0.5) * mottle
    const shade = typeof colour === 'function' ? n => colour(n).map(c => c * k) : colour.map(c => c * k)
    tri(points[faces[i]], points[faces[i + 1]], points[faces[i + 2]], shade)
  }
}

/**
 * Distance is drawn with cut-outs: flat shapes of one to four triangles that the
 * vertex shader turns to face the eye. Points are [x, y] pairs of a convex outline.
 */
function card(colour, ...points) {
  const was = glow
  glow = 4
  for (let i = 2; i < points.length; i++) {
    const a = points[0]
    let b = points[i - 1], c = points[i]
    // wound either way in the list; seen from the front it must turn left
    if ((b[0] - a[0]) * (c[1] - a[1]) < (b[1] - a[1]) * (c[0] - a[0])) [b, c] = [c, b]
    tri([...a, 0], [...b, 0], [...c, 0], colour)
  }
  glow = was
}
const stem = (colour, w, h, x = 0) => card(colour, [-w, -0.05], [w, -0.05], [x, h])

const at = (angle, r, y) => [Math.cos(angle) * r, y, Math.sin(angle) * r]
const TAU = Math.PI * 2

// --- the props --------------------------------------------------------------
// Each takes `far`, true for the version drawn at a distance.

const BARK = rgb(0x5a4030), PALE = rgb(0xc9c4b4), CHAR = rgb(0x1c1718), DEAD = rgb(0x8d8272)
const STONE = rgb(0xc8c8c8), BRONZE = rgb(0x9a7a3a), MARBLE = rgb(0xcfc8b4), RUST = rgb(0x8a4a2c)
const STEEL = rgb(0x6c7078), DARK = rgb(0x33363e), WINDOW = rgb(0xffd890)

const meshes = {
  conifer(far) {
    const greens = [rgb(0x2b4029), rgb(0x35492c), rgb(0x43552f)]
    sway = 0.6
    if (far) {
      card(greens[1], [-0.23, 0.08], [0.23, 0.08], [0, 1])
      return
    }
    sway = 0
    tube([[0, -0.05, 0, 0.035], [0, 0.3, 0, 0.025]], 4, BARK)
    sway = 0.6
    const tiers = [[0.14, 0.5, 0.25], [0.34, 0.68, 0.205], [0.52, 0.85, 0.155], [0.7, 1, 0.105]]
    tiers.forEach(([lo, hi, r], i) => tube([[0, lo, 0, r], [0, hi, 0, 0]], 6, greens[i % 3], { base: true, turn: i * 0.9 }))
  },

  broadleaf(far) {
    const greens = [rgb(0x3d5f2e), rgb(0x537436), rgb(0x6d863c)]
    if (far) {
      stem(BARK, 0.07, 0.6)
      sway = 0.5
      card(greens[1], [-0.35, 0.5], [-0.12, 0.2], [0.24, 0.26], [0.36, 0.62], [0.05, 1], [-0.27, 0.84])
      return
    }
    tube([[0, -0.05, 0, 0.055], [0.01, 0.3, 0, 0.035], [-0.02, 0.55, 0.01, 0.02]], 5, BARK)
    sway = 0.5
    lump([0, 0.75, 0], [0.24, 0.25, 0.24], greens[1], { seed: 3, jitter: 0.25, mottle: 0.35 })
    lump([0.2, 0.57, 0.07], [0.2, 0.15, 0.19], greens[0], { seed: 5, jitter: 0.3, mottle: 0.3 })
    lump([-0.19, 0.55, -0.11], [0.19, 0.15, 0.18], greens[2], { seed: 8, jitter: 0.3, mottle: 0.3 })
    // loose sprays of leaf, so the outline is not a polyhedron's
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4, y = 0.5 + (i % 5) * 0.085, r = i % 5 === 4 ? 0.22 : 0.37
      leaf(at(a - 0.45, r * 0.55, y), at(a, r, y + 0.01), at(a + 0.1, r * 0.6, y + 0.12), greens[i % 3])
    }
  },

  palm(far) {
    const trunk = [rgb(0x8a6c48), rgb(0x76583a)]
    if (far) {
      card(trunk[1], [-0.045, -0.05], [0.045, -0.05], [0.2, 0.86])
      sway = 0.45
      const k = rgb(0x4a843e)
      card(k, [0.2, 0.9], [-0.28, 0.66], [0.02, 0.99])
      card(k, [0.2, 0.9], [0.68, 0.64], [0.4, 0.98])
      card(k, [0.04, 0.9], [0.36, 0.86], [0.2, 1.06])
      return
    }
    tube([[0, -0.05, 0, 0.045], [0.04, 0.3, 0, 0.032], [0.12, 0.6, 0, 0.028], [0.22, 0.85, 0, 0.024]], 5, trunk)
    const top = [0.22, 0.85, 0], fronds = 8
    sway = 0.45
    for (let i = 0; i < fronds; i++) {
      const a = i / fronds * TAU + 0.3, green = i & 1 ? rgb(0x3f7a3a) : rgb(0x589244)
      const mid = add(top, at(a, 0.24, 0.1 - (i % 3) * 0.04)), tip = add(top, at(a, 0.45, -0.12 - (i % 3) * 0.05))
      const l = add(mid, at(a + Math.PI / 2, 0.085, -0.04)), r = add(mid, at(a - Math.PI / 2, 0.085, -0.04))
      leaf(top, l, mid, green)
      leaf(top, mid, r, green)
      leaf(l, tip, mid, green)
      leaf(mid, tip, r, green)
    }
  },

  saguaro(far) {
    const skin = rgb(0x668a52), sides = 7
    if (far) {
      card(skin, [-0.07, -0.05], [0.07, -0.05], [0.07, 0.95], [-0.07, 0.95])
      card(skin, [0.06, 0.4], [0.27, 0.48], [0.25, 0.76], [0.19, 0.5])
      card(skin, [-0.06, 0.55], [-0.17, 0.64], [-0.22, 0.87], [-0.24, 0.55])
      return
    }
    tube([[0, -0.05, 0, 0.075], [0, 0.5, 0, 0.085], [0, 0.93, 0, 0.07], [0, 1, 0, 0]], sides, skin)
    tube([[0.05, 0.4, 0, 0.045], [0.23, 0.45, 0, 0.05], [0.24, 0.7, 0, 0.048], [0.24, 0.76, 0, 0]], 6, skin)
    tube([[-0.05, 0.52, 0, 0.04], [-0.2, 0.57, 0, 0.042], [-0.21, 0.82, 0, 0.04], [-0.21, 0.87, 0, 0]], 6, skin)
  },

  thornbush(far) {
    if (far) return card(rgb(0x827040), [-0.6, 0.55], [0, 0], [0.6, 0.55], [0, 0.85])
    const random = prng(11), n = 16
    sway = 0.3
    for (let i = 0; i < n; i++) {
      const a = i * 2.4, tip = at(a, 0.35 + random() * 0.55, 0.3 + random() * 0.7)
      leaf(at(a + 1.6, 0.09, 0), tip, at(a - 1.6, 0.09, 0), i % 3 ? rgb(0x7a6a42) : rgb(0x93834e))
    }
  },

  hoodoo(far) {
    // hard beds stand proud of soft ones, and the whole thing leans with the wind
    const bands = [rgb(0xb8764c), rgb(0xcf9460), rgb(0x9c5a3e), rgb(0xc4845a), rgb(0xa86446)]
    const profile = [[0, -0.08, 0.25], [0.01, 0.16, 0.18], [0, 0.2, 0.2], [-0.02, 0.4, 0.14], [-0.01, 0.45, 0.17],
      [0.02, 0.66, 0.11], [0.05, 0.69, 0.15], [0.07, 0.8, 0.14], [0.06, 0.84, 0.09], [0.08, 0.93, 0.1], [0.09, 1, 0.03]]
    tube(profile.map(([x, y, r]) => [x, y, 0, r]), far ? 4 : 6, bands, { cap: true, sz: 0.75, turn: 0.5 })
    if (!far) tube([[-0.3, -0.06, 0.1, 0.12], [-0.27, 0.22, 0.1, 0.085], [-0.28, 0.27, 0.1, 0.11], [-0.26, 0.46, 0.1, 0.03]], 5, bands, { cap: true })
  },

  drum(far) {
    const sides = far ? 6 : 12
    const ring = [rgb(0xd8c8a0), rgb(0xc2b088)]
    tube([[-0.9, 0.25, 0, 0.55], [-0.3, 0.3, 0, 0.55], [-0.27, 0.31, 0, 0.5], [-0.24, 0.3, 0, 0.55], [0.75, 0.2, 0, 0.55]], sides, ring, { cap: true, base: true })
  },

  boulder(far) {
    if (far) card(STONE, [-0.68, 0], [0.68, 0], [0.45, 0.55], [-0.2, 0.75])
    else lump([0, 0.12, 0], [0.7, 0.55, 0.62], STONE, { seed: 21, jitter: 0.28, keel: 0.45 })
  },

  sharp(far) {
    if (far) card(STONE, [-0.66, 0], [0.62, 0], [0.12, 0.95])
    else lump([0, 0.25, 0], [0.65, 0.7, 0.55], STONE, { seed: 4, jitter: 0.55 })
  },

  cairn(far) {
    const stones = [[0.17, 0.42, 0.2], [0.47, 0.32, 0.14], [0.69, 0.23, 0.11], [0.88, 0.14, 0.11]]
    stones.forEach(([y, r, h], i) => lump([(i % 2) * 0.05, y, 0], [r, h, r * 0.9], STONE, { seed: 30 + i, jitter: 0.2, coarse: far }))
  },

  birch(far) {
    if (far) {
      stem(PALE, 0.05, 0.6)
      sway = 0.7
      card(rgb(0x9c8c38), [-0.45, 0.72], [0, 0.55], [0.45, 0.74], [0, 0.98])
      return
    }
    const random = prng(7)
    for (let i = 0; i < 3; i++) {
      const a = i * 2.2, top = at(a, 0.22 + random() * 0.14, 0.6 + random() * 0.28)
      const k = i ? rgb(0x8a8436) : rgb(0xa8923a)
      sway = 0.25
      tube([[...at(a, 0.05, -0.05), 0.035], [...at(a, top[0] ? 0.09 : 0, 0.35), 0.024], [...top, 0.012]], 3, PALE)
      sway = 0.7
      lump(top, [0.24, 0.13, 0.24], k, { seed: i + 1, jitter: 0.45, mottle: 0.45 })
      // twigs with the last leaves on
      for (let j = 0; j < 4; j++) {
        const b = a + j * 1.7, from = [top[0], top[1] - 0.08 * j, top[2]]
        leaf(from, add(from, at(b, 0.28, 0.03)), add(from, at(b + 0.6, 0.18, 0.11)), k)
      }
    }
  },

  menhir(far) {
    const k = [rgb(0xb4b8b8), rgb(0xa0a4a6)]
    tube([[0, -0.08, 0, 0.2], [0.02, 0.35, 0, 0.21], [0.05, 0.78, 0, 0.15], [0.07, 1, 0, 0.06]], far ? 4 : 5, k, { cap: true, sz: 0.55, turn: 0.4 })
  },

  basalt(far) {
    // a honeycomb broken off at different heights
    const columns = [[0, 0, 1], [0.21, 0.02, 0.76], [-0.1, 0.18, 0.62], [-0.11, -0.19, 0.84], [0.11, -0.19, 0.46],
      [0.1, 0.2, 0.33], [-0.22, -0.01, 0.24]]
    columns.slice(0, far ? 4 : 7).forEach(([x, z, h], i) => {
      const r = far ? 0.15 : 0.125
      tube([[x, -0.2, z, r], [x, h, z, r]], far ? 4 : 6, i & 1 ? rgb(0x2e282c) : rgb(0x252024), { turn: 0.52 })
      // the broken face on top catches the light
      tube([[x, h, z, r], [x + 0.01, h + 0.025, z, r * 0.7]], far ? 4 : 6, rgb(0x54464a), { cap: true, turn: 0.52 })
    })
  },

  charred(far) {
    if (far) return stem(CHAR, 0.08, 1)
    tube([[0, -0.05, 0, 0.08], [0.03, 0.4, 0, 0.055], [-0.02, 0.75, 0.01, 0.04], [0.02, 1, 0, 0]], 5, CHAR)
    tube([[0.02, 0.45, 0, 0.03], [0.22, 0.68, 0.05, 0]], 3, CHAR)
    tube([[0, 0.62, 0, 0.025], [-0.18, 0.78, -0.08, 0]], 3, CHAR)
  },

  deadTree(far) {
    if (far) {
      stem(DEAD, 0.07, 0.92)
      card(DEAD, [0, 0.33], [0.36, 0.78], [0, 0.43])
      card(DEAD, [0, 0.6], [0, 0.52], [-0.27, 0.9])
      return
    }
    tube([[0, -0.05, 0, 0.07], [0.02, 0.35, 0.01, 0.045], [-0.03, 0.65, 0, 0.03], [0.01, 0.92, 0, 0.005]], 5, DEAD)
    sway = 0.12
    tube([[0.01, 0.36, 0, 0.028], [0.24, 0.55, 0.05, 0.016], [0.36, 0.78, 0.06, 0]], 3, DEAD)
    tube([[-0.02, 0.55, 0, 0.025], [-0.22, 0.68, -0.08, 0.012], [-0.26, 0.9, -0.1, 0]], 3, DEAD)
    tube([[-0.02, 0.68, 0, 0.018], [0.14, 0.86, -0.14, 0]], 3, DEAD)
    tube([[0.24, 0.55, 0.05, 0.012], [0.42, 0.57, 0.14, 0]], 3, DEAD)
  },

  reeds(far) {
    const random = prng(17), n = far ? 4 : 13
    sway = 1.6
    for (let i = 0; i < n; i++) {
      const a = i * 2.4, foot = at(a, 0.04 + random() * 0.3, -0.05), tip = add(foot, at(a, random() * 0.22, 0.65 + random() * 0.4))
      const w = at(a + 1.57, far ? 0.07 : 0.026, 0)
      leaf(add(foot, w, -1), add(foot, w), tip, i % 3 ? rgb(0x78863e) : rgb(0xa29c58))
      if (!far && i % 4 === 0) tube([[...add(tip, [0, -0.16, 0]), 0.024], [...add(tip, [0, 0.02, 0]), 0.024]], 3, rgb(0x6a4628), { cap: true })
    }
  },

  fern(far) {
    if (far) return card(rgb(0x588438), [-0.9, 0.2], [0, 0], [0.9, 0.2], [0, 0.95])
    const n = 8
    sway = 0.5
    for (let i = 0; i < n; i++) {
      const a = i / n * TAU + (i % 2) * 0.2, green = i & 1 ? rgb(0x4c7c32) : rgb(0x689440)
      const mid = at(a, 0.5, 0.75 + (i % 3) * 0.12), tip = at(a, 1.05, 0.3)
      const l = add(mid, at(a + 1.57, 0.2, -0.1)), r = add(mid, at(a - 1.57, 0.2, -0.1))
      leaf([0, 0, 0], l, mid, green)
      leaf([0, 0, 0], mid, r, green)
      leaf(l, tip, mid, green)
      leaf(mid, tip, r, green)
    }
  },

  mossy(far) {
    const moss = n => n[1] > 0.55 ? rgb(0x5c7a32) : n[1] > 0.2 ? rgb(0x687050) : rgb(0x6e6c60)
    if (far) card(rgb(0x66724a), [-0.72, 0], [0.72, 0], [0.4, 0.62], [-0.35, 0.68])
    else lump([0, 0.1, 0], [0.75, 0.55, 0.65], moss, { seed: 9, jitter: 0.22, keel: 0.4, mottle: 0.3 })
  },

  coral(far) {
    const pinks = [rgb(0xff6a72), rgb(0xff9a4c), rgb(0xd8589c)]
    sway = 0.15
    for (let i = 0; i < (far ? 3 : 6); i++) {
      const a = i * 2.4, k = pinks[i % 3], mid = at(a, 0.18 + (i % 2) * 0.08, 0.4 + (i % 3) * 0.1)
      tube([[0, -0.05, 0, 0.085], [...mid, 0.055]], 3, k)
      tube([[...mid, 0.055], [...add(mid, at(a + 0.5, 0.12, 0.45)), 0.02]], 3, k, { cap: true })
      if (!far) tube([[...mid, 0.04], [...add(mid, at(a - 1.2, 0.2, 0.22)), 0.015]], 3, k, { cap: true })
    }
  },

  fan(far) {
    const n = far ? 4 : 9, k = rgb(0xb64cb0), pale = rgb(0xe070b8)
    sway = 0.35
    tube([[0, -0.05, 0, 0.05], [0, 0.25, 0, 0.03]], 3, k)
    const rim = i => {
      const a = 0.25 + i / n * (Math.PI - 0.5), r = 0.72 + (i & 1) * 0.08
      return [-Math.cos(a) * r, 0.18 + Math.sin(a) * r, 0]
    }
    for (let i = 0; i < n; i++) leaf([0, 0.18, 0], rim(i + 1), rim(i), i & 1 ? pale : k)
  },

  crystal(far) {
    const spikes = [[0, 0, 0, 0, 1, 0.14], [0.14, 0.04, 0.34, 0.06, 0.62, 0.1], [-0.12, 0.1, -0.34, 0.16, 0.55, 0.09],
      [0.02, -0.14, 0.1, -0.36, 0.48, 0.09], [-0.1, -0.06, -0.3, -0.2, 0.34, 0.07]]
    spikes.slice(0, far ? 2 : 5).forEach(([x, z, lx, lz, h, r], i) =>
      tube([[x, -0.1, z, r], [x + lx * 0.8, h * 0.78, z + lz * 0.8, r * 0.9], [x + lx, h, z + lz, 0]], far ? 3 : 6,
        i & 1 ? rgb(0xf4ece4) : rgb(0xe2c8cc)))
  },

  ribs(far) {
    const bone = rgb(0xe8dfc8)
    tube([[-1.9, 0.02, 0, 0.05], [-0.8, 0.14, 0, 0.09], [0.8, 0.12, 0, 0.08], [1.6, 0.06, 0, 0.05]], far ? 3 : 5, bone, { cap: true, base: true })
    for (let i = 0; i < 7; i += far ? 2 : 1) {
      const x = -1 + i * 0.33, k = 1 - ((i - 2.5) / 5.5) ** 2
      for (const s of [-1, 1]) {
        tube([[x, 0.1, s * 0.05, 0.055], [x + 0.03, 0.45 * k, s * 0.55 * k, 0.045], [x + 0.08, 0.85 * k, s * 0.5 * k, 0.03],
          [x + 0.12, 1.05 * k, s * 0.2 * k, 0]], far ? 3 : 4, bone)
      }
    }
    // and the skull, a little way off from the neck
    lump([2.05, 0.24, 0.08], [0.42, 0.34, 0.34], bone, { seed: 2, jitter: 0.12, coarse: far })
    tube([[2.3, 0.2, 0.08, 0.2], [2.72, 0.09, 0.1, 0.09]], far ? 4 : 5, bone, { cap: true })
    for (const s of [-1, 1]) {
      lump([2.2, 0.34, 0.08 + s * 0.24], [0.11, 0.1, 0.09], CHAR, { coarse: true, jitter: 0 })
      tube([[1.95, 0.45, 0.08 + s * 0.2, 0.08], [1.8, 0.66, 0.08 + s * 0.46, 0.05], [2.0, 0.82, 0.08 + s * 0.56, 0]], 3, bone)
    }
  },

  lander() {
    const gold = rgb(0xc49a48), foil = rgb(0x9a7434), white = rgb(0xc8c8cc)
    tube([[0, 0.24, 0, 0.36], [0, 0.5, 0, 0.36]], 8, gold, { cap: true, base: true, turn: 0.39 })
    tube([[0, 0.5, 0, 0.25], [0, 0.66, 0, 0.29], [0, 0.86, 0, 0.17]], 6, white, { cap: true })
    tube([[0, 0.1, 0, 0.14], [0, 0.24, 0, 0.07]], 6, DARK)
    for (let i = 0; i < 4; i++) {
      const a = i * TAU / 4, pad = at(a, 0.66, 0)
      tube([[...at(a, 0.33, 0.44), 0.022], [...add(pad, [0, 0.04, 0]), 0.02]], 4, foil)
      tube([[...at(a, 0.33, 0.25), 0.014], [...at(a, 0.55, 0.14), 0.014]], 3, foil)
      tube([[pad[0], -0.01, pad[2], 0.1], [pad[0], 0.035, pad[2], 0.06]], 8, foil, { cap: true })
    }
    tube([[0.1, 0.86, 0, 0.008], [0.12, 1, 0, 0.008]], 3, white)
    tube([[0.12, 0.99, 0, 0.03], [0.125, 1.03, 0, 0.11]], 8, white, { cap: true })
    // the flag, on its stiffened pole, a few paces out
    tube([[1.25, -0.05, 0.5, 0.012], [1.25, 0.82, 0.5, 0.012]], 4, white, { cap: true })
    const red = rgb(0xc83c34)
    for (let i = 0; i < 4; i++) {
      const hi = 0.81 - i * 0.065, lo = hi - 0.065, k = i & 1 ? rgb(0xe8e8e8) : red
      leaf([1.25, lo, 0.5], [1.68, lo, 0.53], [1.68, hi, 0.53], k)
      leaf([1.25, lo, 0.5], [1.68, hi, 0.53], [1.25, hi, 0.5], k)
    }
  },

  slab(far) {
    const k = rgb(0x4c4f59)
    tube([[0, -0.1, 0, 0.2], [0, 0.82, 0, 0.19]], 4, k, { cap: true, turn: Math.PI / 4, sz: 0.55 })
    tube([[0.04, 0.82, 0, 0.11], [0.04, 1, 0, 0.11]], 4, DARK, { cap: true, turn: Math.PI / 4, sz: 0.55 })
    // lit floors: thin strips standing just proud of the two broad faces
    glow = 3
    const zf = 0.2 * 0.55 * Math.SQRT1_2 + 0.002, random = prng(41)
    for (let i = 0; i < (far ? 5 : 13); i++) {
      const y = far ? 0.14 + i * 0.14 : 0.08 + i * 0.056
      const x0 = -0.11 + random() * 0.1, x1 = x0 + 0.04 + random() * 0.08, h = far ? 0.026 : 0.014
      for (const s of [1, -1]) {
        quad([x0 * s, y, zf * s], [x1 * s, y, zf * s], [x1 * s, y + h, zf * s], [x0 * s, y + h, zf * s], WINDOW)
      }
    }
  },

  gantry(far) {
    const sides = far ? 3 : 4
    for (const x of [-0.55, 0.55]) {
      tube([[x, -0.05, 0, 0.055], [x, 0.9, 0, 0.04]], sides, RUST, { turn: 0.78 })
      if (!far) tube([[x, 0.62, 0, 0.022], [x * 0.55, 0.88, 0, 0.022]], 3, RUST)
    }
    tube([[-0.75, 0.92, 0, 0.055], [0.95, 0.92, 0, 0.055]], 4, RUST, { cap: true, base: true, turn: 0.78 })
    if (far) return
    tube([[0.3, 0.87, 0, 0.012], [0.3, 0.5, 0, 0.012]], 3, DARK)
    tube([[0.3, 0.5, 0, 0.07], [0.3, 0.38, 0, 0.07]], 4, DARK, { cap: true, base: true, turn: 0.78 })
  },

  mast(far) {
    tube([[0, -0.03, 0, 0.022], [0, 0.97, 0, 0.007]], far ? 3 : 4, STEEL)
    for (const [y, w] of far ? [[0.8, 0.07]] : [[0.55, 0.11], [0.72, 0.085], [0.88, 0.055]]) {
      tube([[-w, y, 0, 0.005], [w, y, 0, 0.005]], 3, STEEL)
    }
    glow = 2
    lump([0, 0.98, 0], [0.022, 0.022, 0.022], rgb(0xff3428), { coarse: true, jitter: 0 })
  },

  pipe(far) {
    const sides = far ? 5 : 9
    tube([[-1.7, 0.62, 0, 0.3], [-0.1, 0.62, 0, 0.3], [-0.1, 0.62, 0, 0.37], [0.1, 0.62, 0, 0.37], [0.1, 0.62, 0, 0.3], [1.7, 0.62, 0, 0.3]],
      sides, [RUST, DARK, DARK, DARK, RUST], { cap: true, base: true })
    for (const x of [-1.2, 1.2]) tube([[x, -0.2, 0, 0.14], [x, 0.4, 0, 0.1]], 4, DARK, { turn: 0.78 })
  },

  fungus(far) {
    const stalk = rgb(0xb89ca4), gill = rgb(0xff4ac0), flesh = rgb(0x7a2450)
    sway = 0.18
    tube([[0, -0.05, 0, 0.09], [0.06, 0.32, 0, 0.05], [0.03, 0.62, 0, 0.038], [0.04, 0.8, 0, 0.05]], far ? 3 : 6, stalk)
    const sides = far ? 5 : 9
    // the rim and the gills under the cap are what glow
    glow = 1
    tube([[0.04, 0.73, 0, 0.36], [0.04, 0.775, 0, 0.37]], sides, gill)
    const rim = i => add([0.04, 0.73, 0], at(i / sides / 2 * TAU, 0.36, 0))
    for (let i = 0; i < sides * 2; i++) tri([0.04, 0.755, 0], rim(i), rim(i + 1), i & 1 ? gill : flesh)
    glow = 0
    tube([[0.04, 0.775, 0, 0.37], [0.04, 0.92, 0, 0.23], [0.04, 1, 0, 0]], sides, flesh)
  },

  barrel(far) {
    const k = [rgb(0x7c8a30), rgb(0x2c2a24), rgb(0x8c7a2c), rgb(0x2c2a24), rgb(0x7c8a30)]
    tube([[-0.1, -0.12, 0, 0.3], [0.02, 0.18, 0, 0.3], [0.05, 0.25, 0, 0.32], [0.17, 0.55, 0, 0.32], [0.2, 0.62, 0, 0.3], [0.32, 0.9, 0, 0.3]],
      far ? 5 : 10, k, { cap: true })
    glow = 1
    if (!far) tube([[0.33, 0.905, 0, 0.13], [0.335, 0.92, 0, 0.1]], 7, rgb(0xa8d820), { cap: true })
  },

  pylon(far) {
    const legs = [[1, 1], [-1, 1], [-1, -1], [1, -1]]
    const corner = (i, y) => [legs[i][0] * (0.17 - 0.13 * y), y, legs[i][1] * (0.17 - 0.13 * y)]
    for (let i = 0; i < 4; i++) {
      tube([[...corner(i, -0.04), 0.013], [...corner(i, 1), 0.008]], 3, DARK)
      if (far) continue
      for (const y of [0, 0.3, 0.58]) tube([[...corner(i, y), 0.007], [...corner((i + 1) % 4, y + 0.26), 0.007]], 3, DARK)
    }
    for (const [y, w] of [[0.8, 0.34], [0.95, 0.24]]) tube([[-w, y, 0, 0.012], [w, y - 0.02, 0, 0.012]], 3, DARK)
  },

  // --- what the march left behind ---

  stele(far) {
    tube([[0, -0.05, 0, 0.3], [0, 0.07, 0, 0.29]], 4, MARBLE, { cap: true, turn: 0.785, sz: 0.6 })
    tube([[0, 0.07, 0, 0.21], [0.005, 0.85, 0, 0.18]], 4, MARBLE, { turn: 0.785, sz: 0.3 })
    tube([[0.005, 0.85, 0, 0.18], [0.01, 0.94, 0, 0.12], [0.01, 1, 0, 0]], 4, MARBLE, { turn: 0.785, sz: 0.3 })
    if (far) return
    // eight lines of an inscription nobody will read
    for (let i = 0; i < 8; i++) {
      const y = 0.72 - i * 0.065, w = 0.085 - (i === 7 ? 0.04 : (i % 3) * 0.008), z = 0.048
      quad([-0.085, y, z], [w, y, z], [w, y + 0.018, z], [-0.085, y + 0.018, z], rgb(0x6a6050))
    }
  },

  spears(far) {
    for (let i = 0; i < 7; i += far ? 2 : 1) {
      const x = (i - 3) * 0.17, lean = Math.sin(i * 2.7) * 0.11, h = 0.86 + Math.sin(i * 4.1) * 0.1
      const top = [x + lean, h, lean * 0.6]
      tube([[x, -0.05, 0, 0.014], [...top, 0.012]], 3, rgb(0x6c5034))
      tube([[...top, 0.012], [x + lean * 1.04, h + 0.05, lean * 0.62, 0.035], [x + lean * 1.12, h + 0.17, lean * 0.66, 0]], 4, BRONZE)
    }
    sway = 0.2
    const red = rgb(0x9c2c24)
    leaf([0, 0.74, 0], [0.34, 0.66, 0.05], [0.0, 0.56, 0], red)
  },

  toppled(far) {
    const sides = far ? 5 : 10, k = [MARBLE, rgb(0xb8b09c)]
    tube([[-1.3, -0.05, 0, 0.3], [-1.3, 0.12, 0, 0.3]], 4, MARBLE, { cap: true, turn: 0.785 })
    tube([[-1.3, 0.12, 0, 0.19], [-1.3, 0.62, 0.01, 0.17]], sides, MARBLE, { cap: true })
    tube([[-0.85, 0.14, 0.02, 0.17], [-0.2, 0.13, 0.08, 0.17]], sides, k, { cap: true, base: true })
    tube([[-0.08, 0.12, 0.14, 0.17], [0.55, 0.1, 0.3, 0.165]], sides, k, { cap: true, base: true })
    tube([[0.75, 0.05, 0.3, 0.16], [1.3, 0.11, 0.34, 0.16]], sides, k, { cap: true, base: true })
    tube([[1.45, 0.0, 0.55, 0.1], [1.45, 0.17, 0.55, 0.27]], 4, MARBLE, { cap: true, turn: 0.4 })
  },
}

/**
 * One prop at one level of detail. Corners that agree in every attribute (the two
 * halves of a flat quad, the hub of a lid) are stored once and indexed.
 */
export function build(name, far) {
  out = []
  glow = sway = 0
  meshes[name](far)
  const seen = new Map(), vertices = [], indices = []
  for (let i = 0; i < out.length; i += FLOATS) {
    const v = out.slice(i, i + FLOATS)
    const key = v.map(x => Math.round(x * 1000)).join()
    if (!seen.has(key)) {
      seen.set(key, vertices.length / FLOATS)
      vertices.push(...v)
    }
    indices.push(seen.get(key))
  }
  return { vertices: new Float32Array(vertices), indices: new Uint16Array(indices) }
}

export const props = Object.keys(meshes)

// --- where they stand -------------------------------------------------------
// prop     which mesh
// cell     spacing of the jittered grid, world units
// p        chance a cell is occupied at density 50
// size     height, world units
// y        allowed height of the ground above the sea, world units (negative: under it)
// line     highest allowed fraction of the way from the sea to the snow line
// slope    highest allowed slope, 0 flat to 1 vertical
// clump    [wavelength, threshold]: only where a noise field exceeds the threshold
// green    how strongly the picture's greens attract it
// thin     how much rarer and shorter it gets towards `line`
// view     how far away it is still drawn; `big` props also reflect in the sea
// tint     multiplies the mesh colour;  sink  how deep it digs in on a slope

const DEFAULTS = {
  cell: 12, p: 0.3, size: [3, 6], y: [0.8, 1e4], line: 9, slope: 0.3, clump: null,
  green: 0, thin: 0, view: 220, near: 70, big: false, water: false, tint: [1, 1, 1], sink: 0.4, max: 2500,
}
const rule = (prop, o) => ({ ...DEFAULTS, ...o, prop })
const tree = { big: true, view: 1100, near: 65, green: 1 }
const landmark = { big: true, view: 900, near: 110 }

const table = {
  alpine: [
    rule('conifer', { ...tree, cell: 4.3, p: 0.82, size: [5, 12], line: 0.82, thin: 0.6, slope: 0.42, clump: [90, 0.46], max: 7500 }),
    rule('boulder', { sink: 0.8, cell: 13, p: 0.22, size: [1.2, 4.5], slope: 0.6, tint: rgb(0x8c877c), view: 420 }),
    rule('cairn', { cell: 75, p: 0.25, size: [2.4, 3.4], slope: 0.35, tint: rgb(0x9a948a), view: 320 }),
  ],
  desert: [
    rule('saguaro', { big: true, view: 900, near: 75, cell: 13, p: 0.34, size: [4, 10], slope: 0.36, y: [3, 1e4], clump: [120, 0.42], green: 1 }),
    rule('thornbush', { cell: 6, p: 0.24, size: [0.9, 2.2], slope: 0.42, clump: [60, 0.42], green: 1.5, view: 170, sink: 0.2 }),
    rule('hoodoo', { ...landmark, cell: 24, p: 0.55, size: [7, 20], slope: 0.6, clump: [130, 0.56], sink: 1 }),
    rule('drum', { cell: 100, p: 0.35, size: [2.2, 3.2], slope: 0.25, view: 380 }),
  ],
  tundra: [
    rule('birch', { cell: 4.6, p: 0.48, size: [1.6, 3.6], line: 0.75, thin: 0.4, slope: 0.45, clump: [55, 0.5], green: 1.5, view: 420, near: 55, max: 6000 }),
    rule('menhir', { ...landmark, cell: 40, p: 0.35, size: [4, 9], slope: 0.35, clump: [150, 0.46] }),
    rule('boulder', { sink: 0.8, cell: 12, p: 0.22, size: [0.8, 5], slope: 0.55, tint: rgb(0x8a8e90), view: 420 }),
  ],
  volcanic: [
    rule('basalt', { ...landmark, cell: 8, p: 0.6, size: [3, 13], slope: 0.68, clump: [75, 0.6], sink: 1.2 }),
    rule('charred', { big: true, cell: 9, p: 0.3, size: [3, 9], slope: 0.5, clump: [100, 0.45], green: 1, view: 600 }),
    rule('sharp', { sink: 0.8, cell: 12, p: 0.22, size: [0.8, 3.5], slope: 0.65, tint: rgb(0x4a3c3a), view: 300 }),
  ],
  verdant: [
    rule('broadleaf', { ...tree, cell: 5.6, p: 0.75, size: [4.5, 11], line: 0.85, thin: 0.35, slope: 0.4, y: [1.6, 1e4], clump: [85, 0.45], max: 5500 }),
    rule('reeds', { cell: 3.5, p: 0.75, size: [1.3, 2.8], y: [-0.6, 1.8], slope: 0.25, clump: [40, 0.45], view: 180, near: 50 }),
    rule('fern', { cell: 4.6, p: 0.3, size: [0.7, 1.5], y: [1, 1e4], line: 0.8, slope: 0.38, clump: [45, 0.5], green: 1.5, view: 100, near: 45, sink: 0.2 }),
    rule('mossy', { sink: 0.8, cell: 13, p: 0.22, size: [0.8, 3.4], y: [0, 1e4], slope: 0.6, view: 300 }),
  ],
  coral: [
    rule('palm', { ...tree, cell: 6, p: 0.55, size: [6, 12], y: [0.6, 14], slope: 0.4, clump: [70, 0.42], green: 0.5 }),
    rule('coral', { water: true, cell: 4, p: 0.55, size: [1.8, 4.5], y: [-12, -1.2], slope: 0.6, clump: [55, 0.48], view: 240, near: 70, max: 3500 }),
    rule('fan', { water: true, cell: 5, p: 0.35, size: [1.8, 4.5], y: [-14, -1.4], slope: 0.6, clump: [65, 0.48], view: 220, near: 70 }),
    rule('fern', { cell: 5, p: 0.26, size: [0.8, 1.8], y: [2, 1e4], slope: 0.5, clump: [45, 0.52], green: 1.5, view: 130, near: 45, tint: [1.05, 1.1, 0.9] }),
    rule('boulder', { sink: 0.8, cell: 16, p: 0.2, size: [0.8, 2.8], y: [-2, 4], slope: 0.55, tint: rgb(0xc8ac90), view: 300 }),
  ],
  saltflat: [
    rule('crystal', { cell: 7, p: 0.3, size: [0.8, 3.8], slope: 0.3, y: [0.1, 1e4], clump: [60, 0.55], view: 300, tint: [1.3, 1.3, 1.32] }),
    rule('deadTree', { big: true, cell: 22, p: 0.3, size: [4, 9], slope: 0.3, green: 2, view: 700 }),
  ],
  lunar: [
    rule('sharp', { sink: 0.8, cell: 9, p: 0.24, size: [0.6, 3], slope: 0.65, tint: rgb(0x8a8a90), view: 280, clump: [70, 0.42] }),
    rule('sharp', { sink: 0.8, ...landmark, cell: 36, p: 0.3, size: [3.5, 9], slope: 0.55, tint: rgb(0x74747c) }),
  ],
  megastructure: [
    rule('slab', { ...landmark, cell: 17, p: 0.6, size: [14, 52], slope: 0.4, clump: [130, 0.56], sink: 1.2 }),
    rule('gantry', { ...landmark, cell: 30, p: 0.35, size: [7, 14], slope: 0.36, view: 700 }),
    rule('mast', { ...landmark, cell: 42, p: 0.4, size: [18, 40], slope: 0.5 }),
    rule('pipe', { cell: 17, p: 0.3, size: [2.2, 3.6], slope: 0.28, clump: [110, 0.46], view: 420, sink: 0.6 }),
  ],
  toxic: [
    rule('fungus', { ...tree, green: 1, cell: 6, p: 0.55, size: [2.5, 12], slope: 0.42, y: [0.6, 1e4], clump: [65, 0.54] }),
    rule('barrel', { cell: 13, p: 0.22, size: [1.6, 2.8], slope: 0.45, y: [-0.6, 18], clump: [80, 0.45], view: 260 }),
    rule('pylon', { ...landmark, cell: 55, p: 0.4, size: [18, 32], slope: 0.45 }),
  ],
}

/** Traces of an army that walked through here. Never on the moon. */
const relics = [
  rule('stele', { ...landmark, size: [4.5, 5.5] }),
  rule('spears', { ...landmark, size: [4.5, 5] }),
  rule('toppled', { ...landmark, size: [3, 3.6], sink: 0.15 }),
  rule('cairn', { ...landmark, size: [3, 4], tint: rgb(0xb0a894) }),
]
/** The one large thing a biome may hold. */
const wonders = {
  lunar: rule('lander', { ...landmark, size: [7, 7], sink: 0.1 }),
  saltflat: rule('ribs', { ...landmark, size: [8, 11], sink: 0.5, tint: [1.25, 1.25, 1.22] }),
}

/** The rules of a biome: its own props first, then the singular things. */
export const rulesFor = biome => [...table[biome], ...(biome in wonders ? [wonders[biome]] : []),
  ...(biome === 'lunar' ? [] : relics)]

// --- placement --------------------------------------------------------------

/** A number in [0, 1) that depends only on its arguments. */
function hash(a, b, c) {
  let h = Math.imul(a ^ Math.imul(b + 0x9e3779b9, 0x85ebca6b), 0xc2b2ae35) ^ Math.imul(c + 0x27d4eb2f, 0x165667b1)
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d)
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39)
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296
}

/** Value noise: what makes stands, groves and clearings. */
function noise(seed, x, z) {
  const ix = Math.floor(x), iz = Math.floor(z)
  let fx = x - ix, fz = z - iz
  fx *= fx * (3 - 2 * fx)
  fz *= fz * (3 - 2 * fz)
  const a = hash(seed, ix, iz), b = hash(seed, ix + 1, iz), c = hash(seed, ix, iz + 1), d = hash(seed, ix + 1, iz + 1)
  return a + (b - a) * fx + (c - a + (a - b - c + d) * fx) * fz
}

const CELL = SIZE / CELLS
const chunkOf = v => clamp(Math.floor((v / SIZE + 0.5) * CHUNKS), 0, CHUNKS - 1)

/** Height above the sea and slope (1 - normal.y) of the ground at (x, z), into `g`. */
function probe(land, x, z, g) {
  const { field, scale, sea } = land
  const cx = clamp(Math.round((x / SIZE + 0.5) * CELLS), 2, CELLS - 2)
  const cz = clamp(Math.round((z / SIZE + 0.5) * CELLS), 2, CELLS - 2)
  const i = cz * SIDE + cx
  const dx = (field[i + 2] - field[i - 2]) * scale / (4 * CELL)
  const dz = (field[i + 2 * SIDE] - field[i - 2 * SIDE]) * scale / (4 * CELL)
  g.altitude = field[i]
  g.y = (field[i] - sea) * scale
  g.slope = 1 - 1 / Math.sqrt(1 + dx * dx + dz * dz)
  g.cell = i
}

/** How green the picture was here, 0 to 1: the same reading the terrain shader takes. */
function greenness(tint, i) {
  if (!tint) return 0
  const j = i * 4
  return clamp((tint[j + 1] - Math.max(tint[j], tint[j + 2])) / 255 * 4, 0, 1)
}

/**
 * Apply one rule, appending [x, z, size, yaw] to `list`. A cell's fate depends only
 * on the seed, the rule and the cell, so turning density up only ever adds things.
 */
function scatter(r, id, land, list) {
  const n = Math.floor(SIZE / r.cell), g = {}
  const chance = r.p * land.density / 50
  const most = chance * (1 + r.green * 2.5)
  const lineSpan = Math.max(land.line - land.sea, 0.05)
  for (let iz = 0; iz < n; iz++) {
    for (let ix = 0; ix < n; ix++) {
      const roll = hash(id, ix, iz)
      if (roll >= most) continue                      // cheapest rejection first
      const x = ((ix + 0.1 + 0.8 * hash(id + 1, ix, iz)) / n - 0.5) * SIZE
      const z = ((iz + 0.1 + 0.8 * hash(id + 2, ix, iz)) / n - 0.5) * SIZE
      probe(land, x, z, g)
      if (g.y < r.y[0] || g.y > r.y[1] || g.slope > r.slope) continue
      const t = (g.altitude - land.sea) / lineSpan
      if (t > r.line) continue
      const moist = r.green ? greenness(land.tint, g.cell) * r.green : 0
      const high = r.thin ? r.thin * clamp(t / r.line, 0, 1) : 0
      let here = chance * (1 + moist * 2.5) * (1 - high * 0.7)
      let heart = 1
      if (r.clump) {
        const [wave, threshold] = r.clump
        const v = noise(id + 3, x / wave, z / wave) * 0.75 + noise(id + 4, x / wave * 3, z / wave * 3) * 0.25
        // a soft edge to each stand, with smaller members around it
        heart = clamp((v + moist * 0.25 - threshold) * 9, 0, 1)
        here *= heart
      }
      if (roll >= here) continue
      const u = hash(id + 5, ix, iz)
      let size = r.size[0] + (r.size[1] - r.size[0]) * u * u
      size *= (1 - high * 0.45) * (0.7 + 0.3 * heart)
      if (r.water) size = Math.min(size, -g.y * 0.85)  // nothing on the reef breaks the surface
      list.push(x, z, size, hash(id + 6, ix, iz) * TAU)
    }
  }
}

/**
 * How uneven the ground is `radius` out from (x, z). A find in a pit is never seen,
 * and one balanced on a crest hangs its ends in the air.
 */
function uneven(land, x, z, y, radius) {
  const g = {}
  let sum = 0
  for (let k = 0; k < 8; k++) {
    probe(land, x + Math.cos(k * TAU / 8) * radius, z + Math.sin(k * TAU / 8) * radius, g)
    sum += Math.abs(g.y - y)
  }
  return sum / 8
}

/** The best of a few hundred random spots: flat, dry, open ground. False if there is none. */
function site(land, random, r, list) {
  const g = {}
  let best = null, score = Infinity
  for (let i = 0; i < 300; i++) {
    const x = (random() - 0.5) * SIZE * 0.8, z = (random() - 0.5) * SIZE * 0.8
    probe(land, x, z, g)
    if (g.y < 2 || g.slope > 0.3) continue
    const s = g.slope + uneven(land, x, z, g.y, r.size[1] * 1.6) * 0.06
    if (s < score) { score = s; best = [x, z] }
  }
  if (!best) return false
  list.push(best[0], best[1], r.size[0] + (r.size[1] - r.size[0]) * random(), random() * TAU)
  return true
}

/** `list` without whatever stands within `radius` of any site. */
function clearOf(list, sites, radius) {
  const kept = []
  for (let i = 0; i < list.length; i += 4) {
    if (sites.some(s => Math.hypot(list[i] - s[0], list[i + 1] - s[1]) < radius)) continue
    kept.push(list[i], list[i + 1], list[i + 2], list[i + 3])
  }
  return kept
}

/** Reorder instances by chunk, so that a chunk is one contiguous run. */
function group(list, max) {
  const total = list.length / 4, keep = Math.min(total, max), start = new Int32Array(CHUNKS * CHUNKS + 1)
  const chunk = new Uint8Array(total).fill(255)
  for (let i = 0; i < total; i++) {
    // thin evenly over the whole map if a rule overflows its budget
    if (Math.floor((i + 1) * keep / total) === Math.floor(i * keep / total)) continue
    chunk[i] = chunkOf(list[i * 4 + 1]) * CHUNKS + chunkOf(list[i * 4])
    start[chunk[i] + 1]++
  }
  for (let c = 0; c < CHUNKS * CHUNKS; c++) start[c + 1] += start[c]
  const data = new Float32Array(keep * 4), next = start.slice()
  for (let i = 0; i < total; i++) {
    if (chunk[i] === 255) continue
    const to = next[chunk[i]]++ * 4
    for (let k = 0; k < 4; k++) data[to + k] = list[i * 4 + k]
  }
  return { data, start }
}

/**
 * Everything that stands in this world, as one group per rule of rulesFor(biome).
 * land: { seed, biome, density 0..100, field, tint (RGBA or null), scale, sea, line }
 * with sea and line in altitude units.
 */
export function place(land) {
  const rules = rulesFor(land.biome)
  const lists = rules.map(() => [])
  if (land.density > 0) {
    const own = table[land.biome].length
    for (let i = 0; i < own; i++) scatter(rules[i], (land.seed + Math.imul(i + 1, 7919)) | 0, land, lists[i])
    const random = prng(land.seed ^ 0x5e1ec7)
    let next = own
    const wonder = wonders[land.biome]
    if (wonder) site(land, random, wonder, lists[next++])
    if (land.biome !== 'lunar') {
      // two or three finds in a whole world, each of a different kind
      const finds = 2 + Math.floor(random() * 2), first = Math.floor(random() * relics.length)
      for (let i = 0; i < finds; i++) {
        const k = (first + i) % relics.length
        site(land, random, relics[k], lists[next + k])
      }
    }
  }
  // a find stands in its own clearing
  const own = table[land.biome].length, sites = lists.slice(own).filter(l => l.length)
  for (let i = 0; i < own; i++) lists[i] = clearOf(lists[i], sites, 13)
  return rules.map((r, i) => ({ rule: r, ...group(lists[i], r.max) }))
}
