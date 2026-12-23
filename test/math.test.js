import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as m from '../src/math.js'

const mat = () => new Float32Array(16)
const apply = (a, [x, y, z, w = 1]) => [0, 1, 2, 3].map(r => a[r] * x + a[4 + r] * y + a[8 + r] * z + a[12 + r] * w)
const close = (a, b, eps = 1e-3) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < eps, `${a} vs ${b}`))

function camera(yaw = 0.7, pitch = -0.3) {
  const view = mat(), proj = mat(), vp = mat()
  m.viewMatrix(view, 10, 20, 30, yaw, pitch)
  m.perspective(proj, 1.1, 1.5, 0.5, 1000)
  m.multiply(vp, proj, view)
  return { view, proj, vp }
}

test('the view looks along (sin yaw cos pitch, sin pitch, cos yaw cos pitch)', () => {
  const { view } = camera()
  const d = [Math.sin(0.7) * Math.cos(-0.3), Math.sin(-0.3), Math.cos(0.7) * Math.cos(-0.3)]
  close(apply(view, [10, 20, 30]), [0, 0, 0, 1])
  close(apply(view, [10 + d[0] * 5, 20 + d[1] * 5, 30 + d[2] * 5]), [0, 0, -5, 1])
})

test('inverse undoes', () => {
  const { vp } = camera(), inv = mat(), id = mat()
  assert.ok(m.invert(inv, vp))
  m.multiply(id, vp, inv)
  close([...id], [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], 2e-2)
  assert.equal(m.invert(inv, mat()), false)
})

test('culling never drops a box that contains a visible point', () => {
  const planes = new Float32Array(24), random = m.prng(1)
  const { vp } = camera()
  m.frustumPlanes(planes, vp)
  for (let i = 0; i < 2000; i++) {
    const p = [0, 1, 2].map(() => (random() - 0.5) * 600)
    const c = apply(vp, p)
    const inside = c[3] > 0 && [0, 1, 2].every(k => Math.abs(c[k]) <= c[3])
    if (inside) assert.ok(m.boxInFrustum(planes, p[0] - 1, p[1] - 1, p[2] - 1, p[0] + 1, p[1] + 1, p[2] + 1))
  }
  assert.equal(m.boxInFrustum(planes, 10, 20, -500, 11, 21, -499), false, 'behind the eye')
})

test('the oblique near plane lies on the water', () => {
  const { view, proj } = camera(0.7, 0.2), vp = mat()
  m.clipBelow(proj, view, 5)
  m.multiply(vp, proj, view)
  const depth = p => { const c = apply(vp, p); return c[2] / c[3] }
  close([depth([60, 5, 90]), depth([40, 5, 120])], [-1, -1])
  assert.ok(depth([60, 40, 90]) > -1, 'above is kept')
  assert.ok(depth([60, -40, 90]) < -1, 'below is clipped')
})

test('prng is deterministic and roughly uniform', () => {
  const a = m.prng(42), b = m.prng(42)
  let sum = 0
  for (let i = 0; i < 1e4; i++) {
    const x = a()
    assert.equal(x, b())
    assert.ok(x >= 0 && x < 1)
    sum += x
  }
  assert.ok(Math.abs(sum / 1e4 - 0.5) < 0.02)
})
