// Marching squares, joined into lines. Each crossing is identified by the grid edge
// it lies on - an integer, not a coordinate - so neighbouring cells agree by
// construction: every line either closes on itself or ends on the border.

// cell corners are a b over d c; edges are 0 top, 1 right, 2 bottom, 3 left
const SEGMENTS = [[], [3, 0], [0, 1], [3, 1], [1, 2], null, [0, 2], [3, 2],
  [2, 3], [2, 0], null, [2, 1], [1, 3], [1, 0], [0, 3], []]

// scratch shared by every call, and left clean: a megabyte per contour level is
// most of the cost of drawing a sheet
let links = new Int32Array(0), seen = new Uint8Array(0)

/**
 * Lines where `field` (n x n) crosses `level`, in grid units, as flat [x, y, ...]
 * arrays. A closed line repeats its first point at the end.
 */
export function isoline(field, n, level, tolerance = 0) {
  if (seen.length < n * n * 2) {
    seen = new Uint8Array(n * n * 2)
    links = new Int32Array(n * n * 4).fill(-1)          // two neighbours for each edge id
  }
  const used = []
  const link = (a, b) => {
    if (links[a * 2] < 0) { links[a * 2] = b; used.push(a) } else links[a * 2 + 1] = b
  }
  const join = (a, b) => { link(a, b); link(b, a) }

  for (let z = 0; z < n - 1; z++) {
    for (let x = 0; x < n - 1; x++) {
      const i = z * n + x
      const a = field[i], b = field[i + 1], c = field[i + n + 1], d = field[i + n]
      const code = (a > level) | (b > level) << 1 | (c > level) << 2 | (d > level) << 3
      if (code === 0 || code === 15) continue
      const top = i * 2, left = i * 2 + 1, bottom = (i + n) * 2, right = (i + 1) * 2 + 1
      if (code === 5 || code === 10) {
        // a saddle: the middle of the cell decides which corners are joined
        const joined = ((a + b + c + d) / 4 > level) === (code === 5)
        join(top, joined ? right : left)
        join(bottom, joined ? left : right)
      } else {
        const [from, to] = SEGMENTS[code]
        join(from === 0 ? top : from === 1 ? right : from === 2 ? bottom : left, to === 0 ? top : to === 1 ? right : to === 2 ? bottom : left)
      }
    }
  }

  const point = (e, out) => {
    const i = e >> 1, x = i % n, y = (i - x) / n
    const t = (level - field[i]) / (field[i + (e & 1 ? n : 1)] - field[i])
    out.push(e & 1 ? x : x + t, e & 1 ? y + t : y)
  }
  const trace = start => {
    const line = []
    let from = -1, at = start
    while (at >= 0 && !seen[at]) {
      seen[at] = 1
      point(at, line)
      const next = links[at * 2] !== from ? links[at * 2] : links[at * 2 + 1]
      from = at
      at = next
    }
    if (at === start) point(start, line)
    return tolerance > 0 ? simplify(line, tolerance) : line
  }

  const lines = []
  // open lines first, from their ends; whatever is left is a loop
  for (const e of used) if (!seen[e] && links[e * 2 + 1] < 0) lines.push(trace(e))
  for (const e of used) if (!seen[e]) lines.push(trace(e))
  for (const e of used) {
    links[e * 2] = links[e * 2 + 1] = -1
    seen[e] = 0
  }
  return lines
}

/** Douglas-Peucker over a flat [x, y, ...] array. The two ends always survive. */
export function simplify(line, tolerance) {
  const count = line.length / 2
  if (count < 3) return line
  const keep = new Uint8Array(count)
  keep[0] = keep[count - 1] = 1
  const stack = [0, count - 1]
  while (stack.length) {
    const b = stack.pop(), a = stack.pop()
    const ax = line[a * 2], ay = line[a * 2 + 1]
    const dx = line[b * 2] - ax, dy = line[b * 2 + 1] - ay
    const length = Math.hypot(dx, dy)
    let worst = -1, far = tolerance
    for (let i = a + 1; i < b; i++) {
      const px = line[i * 2] - ax, py = line[i * 2 + 1] - ay
      // a closed loop starts with both ends in one place: measure from the point
      const d = length < 1e-9 ? Math.hypot(px, py) : Math.abs(px * dy - py * dx) / length
      if (d > far) { far = d; worst = i }
    }
    if (worst < 0) continue
    keep[worst] = 1
    stack.push(a, worst, worst, b)
  }
  const out = []
  for (let i = 0; i < count; i++) if (keep[i]) out.push(line[i * 2], line[i * 2 + 1])
  return out
}

/** The contour interval a surveyor would pick: 1, 2 or 5 times a power of ten. */
export function niceInterval(relief, lines = 18) {
  const raw = Math.max(relief / lines, 1)
  const power = 10 ** Math.floor(Math.log10(raw))
  return power * (raw / power <= 1 ? 1 : raw / power <= 2 ? 2 : raw / power <= 5 ? 5 : 10)
}
