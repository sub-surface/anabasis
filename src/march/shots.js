// The cinematic. Every shot is the same thing: a line through the air and a point
// to look at. Heights are settled when the shot is planned, so it cannot find a
// mountain in its way halfway through.

import { HALF, landAt, lift, summit } from './ground.js'
import { pickShore } from './shore.js'
import { planMarch, alongRoute } from './path.js'
import { SIDE } from '../world/heightfield.js'

export const SAMPLES = 128
export const SHOTS = ['pass', 'orbit', 'ridge']

/**
 * @param kind    one of SHOTS
 * @param random  a seeded generator, so a world always films itself the same way
 * @returns {{kind, points: Float32Array, look: Float32Array, duration: number}}
 *   points: SAMPLES triples along the flight; look: x, y, z of what it watches
 */
export function planShot(kind, random, field, scale, seaLevel) {
  const sea = (seaLevel - 0.5) * scale
  const peak = summit(field, scale)
  const xs = new Float32Array(SAMPLES), zs = new Float32Array(SAMPLES), floor = new Float32Array(SAMPLES)
  const way = random() < 0.5 ? -1 : 1
  let clearance = 14, speed = 14, aim = peak, drop = 10

  if (kind === 'orbit') {
    const radius = 150 + random() * 110, start = random() * Math.PI * 2, arc = way * (0.9 + random() * 0.6)
    for (let i = 0; i < SAMPLES; i++) {
      const a = start + arc * i / (SAMPLES - 1)
      xs[i] = peak.x + Math.sin(a) * radius
      zs[i] = peak.z + Math.cos(a) * radius
    }
    // one height for the whole arc if it can be had: a calm circle, not a roller coaster
    clearance = 24
    drop = 30
    speed = 12
  } else if (kind === 'pass') {
    // across the face of the shore view, low over the water
    const from = pickShore(field, SIDE, seaLevel, scale)
    const rx = -Math.cos(from.yaw) * way, rz = Math.sin(from.yaw) * way
    for (let i = 0; i < SAMPLES; i++) {
      const t = (i / (SAMPLES - 1) - 0.5) * 220
      xs[i] = from.x + rx * t
      zs[i] = from.z + rz * t
    }
    clearance = 6
    drop = 20
    speed = 11
  } else {
    // up the line the march would take, well above it
    const a = random() * Math.PI * 2
    const route = planMarch(field, scale, sea, Math.sin(a) * HALF, Math.cos(a) * HALF)
    const p = [0, 0]
    for (let i = 0; i < SAMPLES; i++) {
      alongRoute(route, route.length * (0.15 + 0.7 * i / (SAMPLES - 1)), p)
      xs[i] = p[0]
      zs[i] = p[1]
    }
    clearance = 18
    drop = 6
    speed = 13
  }

  // the floor under a sample covers the ground half way to each neighbour, finely
  for (let i = 0; i < SAMPLES; i++) {
    const a = Math.max(0, i - 1), b = Math.min(SAMPLES - 1, i + 1)
    let most = sea
    for (let k = -8; k <= 8; k++) {
      const j = k < 0 ? a : b, f = Math.abs(k) / 16
      most = Math.max(most, landAt(field, scale, xs[i] + (xs[j] - xs[i]) * f, zs[i] + (zs[j] - zs[i]) * f))
    }
    floor[i] = most + clearance
  }
  if (kind === 'orbit') {
    const top = floor.reduce((a, b) => Math.max(a, b))
    floor.fill(Math.max(top, sea + (peak.y - sea) * 0.55))
  }
  const ys = lift(floor, 8)

  const points = new Float32Array(SAMPLES * 3)
  let length = 0
  for (let i = 0; i < SAMPLES; i++) {
    points.set([xs[i], ys[i], zs[i]], i * 3)
    if (i) length += Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1], zs[i] - zs[i - 1])
  }
  const look = Float32Array.of(aim.x, Math.max(aim.y - drop, sea), aim.z)
  return { kind, points, look, duration: Math.min(40, Math.max(14, length / speed)) }
}
