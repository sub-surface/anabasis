import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CELLS, SIDE, blur, coast } from '../src/world/heightfield.js'
import { prng } from '../src/math.js'
import { HALF, arc, heightAt, lift, surfaceAt, summit } from '../src/march/ground.js'
import { pickShore } from '../src/march/shore.js'
import { along, alongRoute, planMarch, profile } from '../src/march/path.js'
import { SHOTS, planShot } from '../src/march/shots.js'
import { CLEARANCE, EYE, createBody, deadZone, fly, turn, walk } from '../src/march/body.js'
import { MOVES } from '../src/march/input.js'
import { bearing, itinerary } from '../src/march/itinerary.js'

/** A few soft mountains on a noisy floor, sunk at the edges as the worker would. */
function island(seed, shore = 0.6) {
  const random = prng(seed)
  const field = new Float32Array(SIDE * SIDE)
  const hills = Array.from({ length: 7 }, () => [random() * 0.7 + 0.15, random() * 0.7 + 0.15, random() * 0.12 + 0.05, random() * 0.7 + 0.2])
  for (let z = 0; z < SIDE; z++) {
    for (let x = 0; x < SIDE; x++) {
      let h = 0.1
      for (const [hx, hz, r, a] of hills) h = Math.max(h, a * Math.exp(-(((x / CELLS - hx) ** 2 + (z / CELLS - hz) ** 2) / r ** 2)))
      field[z * SIDE + x] = h + (random() - 0.5) * 0.03
    }
  }
  const out = blur(field, 2)
  coast(out, shore)
  return out
}

const SCALE = 220
const worlds = []
for (const seed of [1, 2, 3]) for (const shore of [0, 0.6, 1]) worlds.push({ name: `seed ${seed} coast ${shore}`, field: island(seed, shore) })

test('the march can begin: just offshore, low, facing the mountain, nothing in the way', () => {
  for (const { name, field } of worlds) {
    for (const level of [0.08, 0.24, 0.45]) {
      const sea = (level - 0.5) * SCALE
      const p = pickShore(field, SIDE, level, SCALE)
      const at = `${name} sea ${level}`
      assert.ok(heightAt(field, SCALE, p.x, p.z) < sea || Math.abs(p.x) > HALF || Math.abs(p.z) > HALF, `${at}: afloat`)
      assert.ok(Math.abs(p.y - sea - 7) < 1e-6, `${at}: low over the water`)
      const d = Math.hypot(p.peak.x - p.x, p.peak.z - p.z)
      const off = turn(0, Math.atan2(p.peak.x - p.x, p.peak.z - p.z) - p.yaw, 1)
      assert.ok(Math.abs(off) < 0.6, `${at}: the peak is in frame (${off})`)
      assert.ok((p.peak.y - p.y) / d < 0.6, `${at}: and not above it`)
      for (let a = -0.4; a <= 0.4; a += 0.1) {
        for (let t = 0; t <= 120; t += 4) {
          const x = p.x + Math.sin(p.yaw + a) * t, z = p.z + Math.cos(p.yaw + a) * t
          if (Math.abs(x) > HALF || Math.abs(z) > HALF) continue
          assert.ok(heightAt(field, SCALE, x, z) < p.y + 4, `${at}: clear at ${t}`)
        }
      }
    }
  }
})

test('there is always somewhere to start, even with no sea or no land', () => {
  const flat = new Float32Array(SIDE * SIDE).fill(0.3)
  for (const [field, level] of [[flat, 0], [flat, 1], [island(4, 0), 0], [island(4), 1]]) {
    const p = pickShore(field, SIDE, level, SCALE)
    assert.ok([p.x, p.y, p.z, p.yaw, p.pitch].every(Number.isFinite))
    assert.ok(p.y >= heightAt(field, SCALE, p.x, p.z) || Math.abs(p.x) > HALF || Math.abs(p.z) > HALF)
  }
})

test('a route leads from anywhere to the summit, in even steps', () => {
  const p = [0, 0], q = [0, 0]
  for (const { name, field } of worlds) {
    const sea = -0.26 * SCALE, peak = summit(field, SCALE)
    for (const [x, z] of [[-390, -390], [0, 380], [900, -20], [peak.x, peak.z]]) {
      const route = planMarch(field, SCALE, sea, x, z)
      alongRoute(route, 0, p)
      assert.deepEqual(p.map(Math.round), [x, z].map(Math.round), `${name}: starts where you are`)
      alongRoute(route, route.length, p)
      assert.ok(Math.hypot(p[0] - peak.x, p[1] - peak.z) < 1, `${name}: ends on top`)
      for (let s = 0; s < route.length; s += 1) {
        alongRoute(route, s, p)
        alongRoute(route, s + 1, q)
        assert.ok(Math.hypot(q[0] - p[0], q[1] - p[1]) <= 1.01, `${name}: no jumps at ${s}`)
      }
    }
  }
})

test('the route goes round a wall when it can, and over it when it cannot', () => {
  const field = new Float32Array(SIDE * SIDE).fill(0.5)
  const wall = end => {
    for (let z = 0; z < end; z++) for (let x = 250; x < 262; x++) field[z * SIDE + x] = 0.9
  }
  for (let z = 200; z < 312; z++) for (let x = 400; x < 500; x++) field[z * SIDE + x] = 1
  const crossing = () => {
    const route = planMarch(field, SCALE, -100, -300, 0), p = [0, 0]
    for (let s = 0; s <= route.length; s += 2) if (alongRoute(route, s, p)[0] >= 0) return p[1]
  }
  wall(400)
  assert.ok(crossing() > 200, 'round the end of it')
  wall(SIDE)
  assert.ok(Math.abs(crossing()) < HALF, 'still gets there')
})

test('the drawn mesh is never above the floor a body stands on', () => {
  const field = island(5)
  for (const stride of [1, 2, 8]) {
    for (let k = 0; k < 500; k++) {
      const x = (k * 37.77) % 800 - 400, z = (k * 91.13) % 800 - 400
      assert.ok(surfaceAt(field, SCALE, stride, x, z) >= heightAt(field, SCALE, x, z) - 1e-4)
    }
  }
})

test('cinematic shots never pass through the ground', () => {
  for (const { name, field } of worlds.slice(0, 4)) {
    const random = prng(9)
    for (const kind of [...SHOTS, ...SHOTS]) {
      const shot = planShot(kind, random, field, SCALE, 0.24)
      for (let i = 0; i < shot.points.length; i += 3) {
        const [x, y, z] = shot.points.subarray(i, i + 3)
        const under = Math.abs(x) > HALF || Math.abs(z) > HALF ? -999 : heightAt(field, SCALE, x, z)
        assert.ok(y > Math.max(under, -0.26 * SCALE) + 3, `${name} ${kind}`)
      }
    }
  }
})

test('lifting a line never lowers any part of it below its floor', () => {
  const random = prng(2), floor = Float32Array.from({ length: 100 }, () => random() * 50)
  lift(floor, 6).forEach((y, i) => assert.ok(y >= floor[i] - 1e-4))
})

const DT = [1 / 30, 1 / 60, 1 / 144, 0.05]

test('walking covers the same ground at any frame rate', () => {
  const flat = () => 0
  const ran = DT.map(dt => {
    const body = createBody(), eye = [0, EYE, 0]
    for (let t = 0; t < 3 - 1e-9; t += dt) walk(body, eye, [1, 0, 0], false, false, dt, flat, -10)
    return eye[0]
  })
  for (const d of ran) assert.ok(Math.abs(d - ran[1]) < 0.6, `${ran}`)
})

test('a cliff stops a walker, a hill slows one, and nothing is walked through', () => {
  for (const dt of DT) {
    const cliff = x => (x > 5 ? 20 : 0)
    const body = createBody(), eye = [0, EYE, 0]
    for (let i = 0; i < 200; i++) walk(body, eye, [1, 0, 0], true, false, dt, cliff, -10)
    assert.ok(eye[0] < 5 && Math.abs(eye[1] - EYE) < 1e-6, `${eye}`)
  }
  const speed = ground => {
    const body = createBody(), eye = [0, ground(0) + EYE, 0]
    for (let i = 0; i < 120; i++) walk(body, eye, [1, 0, 0], false, false, 1 / 60, ground, -1000)
    return eye[0]
  }
  assert.ok(speed(x => x * 0.6) < speed(() => 0) * 0.75)
})

test('steep ground slides a walker down it', () => {
  const ground = x => x * 2, body = createBody(), eye = [0, EYE, 0]
  for (let i = 0; i < 120; i++) walk(body, eye, [1, 0, 0], false, false, 1 / 60, ground, -1000)
  assert.ok(eye[0] < -1)
})

test('falling lands softly, jumping comes back, deep water floats', () => {
  const flat = () => 0
  const body = createBody(), eye = [0, 200, 0]
  let impact = 0
  for (let i = 0; i < 900 && !body.grounded; i++) {
    impact = -body.vel[1]
    walk(body, eye, [0, 0, 0], false, false, 1 / 60, flat, -10)
  }
  assert.ok(body.grounded && impact < 12, `${impact}`)
  let top = 0
  for (let i = 0; i < 90; i++) {
    walk(body, eye, [0, 0, 0], false, i === 0, 1 / 60, flat, -10)
    top = Math.max(top, eye[1] - EYE)
  }
  assert.ok(top > 1 && top < 2.5 && body.grounded, `${top}`)

  const swimmer = createBody(), head = [0, 30, 0]
  for (let i = 0; i < 900; i++) walk(swimmer, head, [1, 0, 0], false, false, 1 / 60, () => -20, 0)
  assert.ok(Math.abs(head[1] - 0.5) < 0.2 && head[0] > 20, `${head}`)
})

test('flight keeps clear of land and sea, even diving flat out', () => {
  const hill = (x) => (x > 50 ? (x - 50) * 3 : -20)
  for (const dt of DT) {
    const body = createBody(), eye = [0, 40, 0]
    for (let t = 0; t < 4; t += dt) {
      fly(body, eye, [0.8, -0.6, 0], true, dt, hill, 0)
      const clear = eye[1] - Math.max(hill(eye[0]), 0)
      assert.ok(clear >= CLEARANCE * 0.7 - 1e-6, `${clear}`)
    }
  }
})

test('sticks have dead zones without a jump at the edge', () => {
  const out = [0, 0]
  assert.deepEqual(deadZone(0.1, 0.1, 0.18, out), [0, 0])
  assert.ok(deadZone(0.19, 0, 0.18, out)[0] < 0.02)
  assert.equal(deadZone(1, 0, 0.18, out)[0], 1)
})

test('the itinerary reads in parasangs, with north at the top of the map', () => {
  assert.equal(bearing(Math.PI), 'N')
  assert.equal(bearing(0), 'S')
  assert.equal(bearing(Math.PI / 2), 'E')
  assert.equal(itinerary(41.6, Math.PI, 208), '42 m · N · 1.3 parasangs · stage 1')
})

test('the march is carried above the ground along its whole length', () => {
  const field = island(6, 0.6)
  const footing = (x, z) => heightAt(field, SCALE, x, z) + EYE
  const route = planMarch(field, SCALE, -57, -390, 390), heights = profile(route, footing), p = [0, 0]
  for (let s = 0; s <= route.length; s += 0.25) {
    alongRoute(route, s, p)
    assert.ok(along(route, heights, s) > footing(p[0], p[1]) - 0.8, `at ${s}`)
  }
})

test('W is forward, D is to the right, E is up', () => {
  assert.deepEqual([MOVES.KeyD, MOVES.KeyW, MOVES.KeyE], [[0, 1], [1, 1], [2, 1]])
})

test('a walker meeting a face at a slant slides along it', () => {
  const face = (x, z) => (x + z > 5 ? 30 : 0)
  const body = createBody(), eye = [0, EYE, 0]
  for (let i = 0; i < 240; i++) walk(body, eye, [1, 0, 0], false, false, 1 / 60, face, -10)
  assert.ok(eye[0] + eye[2] <= 5 && eye[0] - eye[2] > 10, `${eye}`)
})

test('a flight arcs over what is in the way, starting and ending where it should', () => {
  const need = Float32Array.from({ length: 65 }, (_, i) => (i === 10 ? 30 : i === 40 ? 50 : -5))
  const up = arc(need)
  assert.ok(up[0] === 0 && up[64] === 0 && up[10] >= 30 && up[40] >= 50)
  for (let i = 1; i < 65; i++) assert.ok(Math.abs(up[i] - up[i - 1]) <= 3.1, `no steps: ${i}`)
})
