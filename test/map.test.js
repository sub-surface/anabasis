import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findPlaces } from '../src/map/places.js'
import { createNamer, worldName, acceptable } from '../src/map/names.js'
import { isoline, simplify, niceInterval } from '../src/map/contours.js'
import { survey, relief, layout, placeLabels } from '../src/map/sheet.js'
import { svg } from '../src/map/paint.js'
import { prng } from '../src/math.js'
import { blur, coast } from '../src/world/heightfield.js'

const SIDE = 129
const make = fn => Float32Array.from({ length: SIDE * SIDE }, (_, i) => fn(i % SIDE / (SIDE - 1), Math.floor(i / SIDE) / (SIDE - 1)))
const bump = (u, v, cu, cv, r, h) => h * Math.exp(-((u - cu) ** 2 + (v - cv) ** 2) / (r * r))
const noisy = (seed, side = SIDE, sigma = 4) => {
  const random = prng(seed)
  const f = blur(Float32Array.from({ length: side * side }, random), sigma, side)
  let lo = 1, hi = 0
  for (const h of f) { lo = Math.min(lo, h); hi = Math.max(hi, h) }
  for (let i = 0; i < f.length; i++) f[i] = (f[i] - lo) / (hi - lo)
  coast(f, 0.6, side)
  return f
}

test('two hills and a moat: summits, the pass between, an island and a lake', () => {
  const field = make((u, v) =>
    bump(u, v, 0.3, 0.45, 0.14, 0.8) + bump(u, v, 0.62, 0.45, 0.13, 0.65) +
    bump(u, v, 0.85, 0.85, 0.06, 0.6) - bump(u, v, 0.3, 0.45, 0.06, 0.75))
  const places = findPlaces(field, SIDE, 0.2, 7, 100)
  const of = kind => places.filter(p => p.kind === kind)
  assert.ok(of('summit').length >= 2)
  assert.equal(of('lake').length, 1)
  assert.ok(Math.hypot(of('lake')[0].x + 160, of('lake')[0].z + 40) < 30)
  assert.ok(of('island').length >= 1 || of('summit').some(p => p.x > 200))
  assert.ok(of('pass').length >= 1 && of('pass')[0].x > -100 && of('pass')[0].x < 100)
  assert.equal(of('lake')[0].altitude, 0)
  assert.ok(places.every(p => p.altitude >= 0 && p.altitude < 100))
})

test('places are few, spaced, named once, and the same every time', () => {
  const field = noisy(3)
  const a = findPlaces(field, SIDE, 0.3, 11, 200)
  assert.deepEqual(a, findPlaces(field, SIDE, 0.3, 11, 200))
  assert.ok(a.length >= 8 && a.length <= 20, `${a.length}`)
  assert.equal(new Set(a.map(p => p.name)).size, a.length)
  for (const p of a) {
    assert.ok(Math.abs(p.x) < 400 && Math.abs(p.z) < 400)
    for (const q of a) if (q !== p) assert.ok(Math.hypot(p.x - q.x, p.z - q.z) >= 55)
  }
})

test('a notched mesa and a rock offshore: plain, bay, headland, island', () => {
  const field = make((u, v) => {
    const mesa = u > 0.15 && u < 0.7 && v > 0.15 && v < 0.85
    const notch = u > 0.4 && u < 0.7 && v > 0.42 && v < 0.58
    const spit = u >= 0.7 && u < 0.86 && v > 0.19 && v < 0.23
    const rock = Math.hypot(u - 0.85, v - 0.7) < 0.06
    return (mesa && !notch) || spit || rock ? 0.6 : 0.05
  })
  const places = findPlaces(field, SIDE, 0.2, 3, 100)
  const kinds = new Set(places.map(p => p.kind))
  for (const kind of ['plain', 'bay', 'headland', 'island']) assert.ok(kinds.has(kind), `no ${kind} in ${[...kinds]}`)
  const bay = places.find(p => p.kind === 'bay')
  assert.ok(Math.abs(bay.z) < 70 && bay.x > -80 && bay.x < 160, `bay at ${bay.x}, ${bay.z}`)
})

test('degenerate grounds do not break the surveyor', () => {
  for (const field of [make(() => 0), make(() => 0.9), make(() => 0.24), make((u, v) => bump(u, v, 0.5, 0.5, 0.2, 1))]) {
    findPlaces(field, SIDE, 0.24, 1, 220)
    for (const scale of [0, 220]) {
      const chart = survey(field, SIDE, 0.24, scale)
      assert.ok(chart.levels.length <= 60)
      const sheet = layout({ chart, places: [], title: 'Nowhere', date: 'today' })
      assert.ok(!svg(sheet, 'data:,', 'x').includes('NaN'))
    }
  }
})

test('names are stable where the place is, unique, and never real or rude', () => {
  const name = createNamer(5), again = createNamer(5)
  const seen = new Set()
  for (let i = 0; i < 600; i++) {
    const n = name('island', i * 60, 0)
    assert.ok(!seen.has(n), n)
    assert.ok(acceptable(n.toLowerCase()), n)
    assert.match(n, /^[A-Z][a-z]{3,9}$/)
    seen.add(n)
  }
  assert.equal(again('island', 0, 0), createNamer(5)('island', 4, -3))
  assert.notEqual(createNamer(6)('island', 0, 0), createNamer(5)('island', 0, 0))
  assert.ok(!acceptable('tarsus'))
  assert.equal(worldName(9), worldName(9))
  assert.notEqual(worldName(9), worldName(10))
})

// every line must close on itself or run from border to border
function watertight(lines, n) {
  const edge = (x, y) => x === 0 || y === 0 || x === n - 1 || y === n - 1
  for (const l of lines) {
    const closed = l[0] === l.at(-2) && l[1] === l.at(-1)
    if (!closed) assert.ok(edge(l[0], l[1]) && edge(l.at(-2), l.at(-1)), `loose end ${l.slice(0, 2)} ${l.slice(-2)}`)
  }
}

test('contours are watertight, even with saddles and plateaus on the level', () => {
  const n = 33
  const random = prng(4)
  const grids = [
    Float32Array.from({ length: n * n }, random),
    Float32Array.from({ length: n * n }, (_, i) => (i % n + Math.floor(i / n)) % 2),
    Float32Array.from({ length: n * n }, () => Math.floor(random() * 3) / 2),
  ]
  for (const g of grids) {
    for (const level of [0, 0.25, 0.5, 0.75]) {
      for (const tolerance of [0, 0.4]) watertight(isoline(g, n, level, tolerance), n)
    }
  }
})

test('a cone gives one ring; a slope gives one straight line, simplified to its ends', () => {
  const n = 33
  const cone = Float32Array.from({ length: n * n }, (_, i) => 20 - Math.hypot(i % n - 16, Math.floor(i / n) - 16))
  const [ring, ...rest] = isoline(cone, n, 10)
  assert.equal(rest.length, 0)
  for (let i = 0; i < ring.length; i += 2) assert.ok(Math.abs(Math.hypot(ring[i] - 16, ring[i + 1] - 16) - 10) < 0.1)
  const slope = Float32Array.from({ length: n * n }, (_, i) => i % n)
  assert.deepEqual(isoline(slope, n, 7.5, 0.1).map(l => l.length), [4])
  assert.deepEqual(simplify([0, 0, 1, 0.01, 2, 0], 0.1), [0, 0, 2, 0])
  assert.deepEqual([niceInterval(170), niceInterval(30), niceInterval(0), niceInterval(900)], [10, 2, 1, 50])
})

test('labels never overlap and never leave the neat line', () => {
  const random = prng(8)
  const kinds = ['summit', 'bay', 'plain', 'headland']
  const points = Array.from({ length: 24 }, (_, i) => ({ name: 'Cape Thrakaseia', kind: kinds[i % 4], x: random() * 900, y: random() * 900, altitude: 120 }))
  const labels = placeLabels(points, [0, 0, 900, 900]).filter(Boolean)
  assert.ok(labels.length > 16)
  for (const { box } of labels) {
    assert.ok(box[0] >= 0 && box[1] >= 0 && box[2] <= 900 && box[3] <= 900)
    for (const { box: other } of labels) {
      if (other !== box) assert.ok(!(box[0] < other[2] && other[0] < box[2] && box[1] < other[3] && other[1] < box[3]))
    }
  }
})

test('the sheet prints as self-contained SVG, and the work fits an idle slice', () => {
  const field = noisy(12, 513, 14)
  findPlaces(field, 513, 0.3, 1, 220)                  // warm up the compiler
  let best = Infinity, places, chart
  for (let i = 0; i < 3; i++) {
    const start = performance.now()
    places = findPlaces(field, 513, 0.3, 1, 220)
    chart = survey(field, 513, 0.3, 220)
    best = Math.min(best, performance.now() - start)
  }
  console.log(`findPlaces + contours at 513: ${best.toFixed(1)} ms`)
  assert.ok(best < 250, 'generous, for a busy machine')
  assert.equal(relief(chart, 64).length, 64 * 64 * 4)
  for (const portrait of [false, true]) {
    const doc = svg(layout({ chart, places, title: 'A & B', date: '1 May 1950', portrait }), 'data:image/png;base64,AA==', 'A & B')
    assert.match(doc, /^<\?xml.*\n<svg /)
    assert.ok(doc.includes('A &amp; B') && doc.includes('no ground truth exists'))
    assert.ok(!/NaN|undefined|null|Infinity/.test(doc))
  }
})
