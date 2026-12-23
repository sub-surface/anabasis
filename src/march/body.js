// How a body moves: in the air and on foot. Pure but for the body it is handed;
// `ground(x, z)` is the only thing it knows about the world. Nothing allocates.

import { approach, clamp } from '../math.js'

export const EYE = 1.9
export const CLEARANCE = 3          // in flight, over land and sea
const FLY = 60, FLY_FAST = 180
const WALK = 9, RUN = 22
const GRAVITY = 30, JUMP = 10
const STEEP = 1.19                  // tan 50 degrees
const WADE = 0.3, CHEST = 1.4
const PROBE = 1.5                   // half the width over which a slope is felt

export function createBody() {
  return { vel: new Float64Array(3), grounded: false, walked: 0 }
}

/**
 * Flight. `wish` is a velocity direction in world space, length at most 1.
 * The eye is eased above the ground ahead of it, and never allowed into it.
 */
export function fly(body, eye, wish, fast, dt, ground, sea) {
  const v = body.vel, top = fast ? FLY_FAST : FLY
  const moving = wish[0] || wish[1] || wish[2]
  const k = approach(dt, moving ? 0.18 : 0.25)
  for (let i = 0; i < 3; i++) {
    v[i] += (wish[i] * top - v[i]) * k
    eye[i] += v[i] * dt
  }
  const here = Math.max(ground(eye[0], eye[2]), sea)
  const ahead = Math.max(here, ground(eye[0] + v[0] * 0.25, eye[2] + v[2] * 0.25))
  const want = ahead + CLEARANCE
  if (eye[1] < want) {
    eye[1] += (want - eye[1]) * approach(dt, 0.12)
    if (v[1] < 0) v[1] *= 1 - approach(dt, 0.05)
  }
  eye[1] = Math.max(eye[1], here + CLEARANCE * 0.7)
  body.grounded = false
}

/** On foot. `wish` is horizontal (x, z in wish[0], wish[2]), length at most 1. */
export function walk(body, eye, wish, run, jump, dt, ground, sea) {
  // short steps, so that no frame rate can carry anyone through a wall
  const n = Math.max(1, Math.ceil(dt / 0.02))
  for (let i = 0; i < n; i++) step(body, eye, wish, run, jump, dt / n, ground, sea)
}

function step(body, eye, wish, run, jump, dt, ground, sea) {
  const v = body.vel
  const x = eye[0], z = eye[2]
  const floor = ground(x, z)
  const depth = sea - floor
  const feet = eye[1] - EYE
  const floating = depth > CHEST && feet < sea - CHEST + 0.3
  // uphill direction and steepness
  const gx = (ground(x + PROBE, z) - ground(x - PROBE, z)) / (2 * PROBE)
  const gz = (ground(x, z + PROBE) - ground(x, z - PROBE)) / (2 * PROBE)
  const slope = Math.hypot(gx, gz)
  const sliding = body.grounded && !floating && slope > STEEP

  let pace = run ? RUN : WALK
  if (floating) pace *= 0.4
  else if (depth > WADE && feet < sea) pace *= 0.55
  const length = Math.hypot(wish[0], wish[2])
  if (length > 0 && body.grounded) {
    const climb = (gx * wish[0] + gz * wish[2]) / length
    if (climb > 0) pace /= 1 + 1.2 * climb
  }
  const k = approach(dt, body.grounded || floating ? 0.12 : 0.6)
  v[0] += (wish[0] * pace - v[0]) * k
  v[2] += (wish[2] * pace - v[2]) * k

  if (sliding) {
    // no purchase going up, and gravity has its say going down
    const ux = gx / slope, uz = gz / slope
    const up = v[0] * ux + v[2] * uz
    if (up > 0) { v[0] -= ux * up; v[2] -= uz * up }
    const slip = Math.min(1, slope - STEEP + 0.4) * GRAVITY * dt
    v[0] -= ux * slip
    v[2] -= uz * slip
  }

  // a wall is a rise too steep to step up: keep only what runs along its face
  let nx = x + v[0] * dt, nz = z + v[2] * dt
  if (wall(ground, feet, x, z, nx, nz)) {
    const ax = ground(nx + PROBE, nz) - ground(nx - PROBE, nz)
    const az = ground(nx, nz + PROBE) - ground(nx, nz - PROBE)
    const steepness = Math.hypot(ax, az) || 1
    const into = Math.max(0, (v[0] * ax + v[2] * az) / steepness)
    v[0] -= ax / steepness * into
    v[2] -= az / steepness * into
    nx = x + v[0] * dt
    nz = z + v[2] * dt
    if (wall(ground, feet, x, z, nx, nz)) { nx = x; nz = z; v[0] = v[2] = 0 }
  }
  body.walked += Math.hypot(nx - x, nz - z)
  eye[0] = nx
  eye[2] = nz

  const under = ground(nx, nz)
  if (floating) {
    // buoyancy: the head stays just above the water
    v[1] += ((sea + 0.5 - eye[1]) * 12 - v[1] * 5) * dt
  } else {
    if (jump && body.grounded && !sliding) { v[1] = JUMP; body.grounded = false }
    v[1] -= GRAVITY * dt
    // a long fall slows near the ground (or water), so that it ends softly
    const height = Math.max(0, feet - Math.max(under, sea - CHEST))
    v[1] = Math.max(v[1], -(6 + height * 2.5), -45)
  }
  eye[1] += v[1] * dt

  const rest = under + EYE
  // stay on the ground over its small drops, instead of hopping down every slope
  const stick = body.grounded && v[1] <= 0 && eye[1] - rest < Math.hypot(nx - x, nz - z) * 2.5 + 0.05
  body.grounded = eye[1] <= rest || (stick && sea - under <= CHEST)
  if (body.grounded) {
    eye[1] = rest
    v[1] = 0
  }
}

/** Would going from (x, z) to (nx, nz) walk into something too tall and steep? */
function wall(ground, feet, x, z, nx, nz) {
  const run = Math.hypot(nx - x, nz - z)
  if (run === 0) return false
  // look a body's width ahead as well, so the eye never touches the face
  const k = 1 + 0.6 / run
  const near = ground(nx, nz) - feet, far = ground(x + (nx - x) * k, z + (nz - z) * k) - feet
  return (near > 0.02 && near > run * STEEP + 0.02) || (far > 1 && far > (run + 0.6) * STEEP && near > ground(x, z) - feet)
}

/** Turn angle `a` towards `b` the short way round, covering the fraction `k`. */
export function turn(a, b, k) {
  const d = b - a
  return a + (d - Math.PI * 2 * Math.round(d / (Math.PI * 2))) * k
}

/** A radial dead zone: nothing inside it, and no jump at its edge. Writes into out. */
export function deadZone(x, y, zone, out) {
  const r = Math.hypot(x, y)
  const k = r <= zone ? 0 : clamp((r - zone) / (1 - zone), 0, 1) / r
  out[0] = x * k
  out[1] = y * k
  return out
}
