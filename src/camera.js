// Where you stand, and what is moving you: your hand, your feet, the march inland,
// the cinematic, or the glide from one place to another.
//
// Whatever moves the camera, the renderer only ever reads these fields:
//   eye [x, y, z], yaw, pitch, roll, fov (radians, vertical), ortho, span
// Looking direction is (sin yaw cos pitch, sin pitch, cos yaw cos pitch).

import { approach, clamp, prng, smoothstep } from './math.js'
import { CELLS, SIDE } from './world/heightfield.js'
import { CHUNKS, SIZE } from './world/world.js'
import { createInput } from './march/input.js'
import { EYE, createBody, fly, turn, walk } from './march/body.js'
import { arc, bedrock, surfaceAt } from './march/ground.js'
import { pickShore } from './march/shore.js'
import { alongRoute, planMarch, profile, along } from './march/path.js'
import { SHOTS, SAMPLES, planShot } from './march/shots.js'

const RANGE = 1200               // how far from the middle one may fly
const PACE = 16                  // the march, world units a second
const WADING = 1.2               // the march never goes deeper than this
const ISO_YAW = -Math.PI * 0.75, ISO_PITCH = -Math.atan(Math.SQRT1_2), ISO_DISTANCE = 560 * Math.sqrt(3)
const ISO_RADIUS = SIZE / Math.SQRT2      // centre of the slab to a corner of it
const ISO_MARGIN = 0.88                   // of the frame, for the slab: 6% clear all round

/** Vertical field of view, in radians, of a focal length on a 24mm-high frame. */
const fieldOfView = mm => 2 * Math.atan(12 / mm)

export function createCamera(canvas, store, world) {
  const { values: v } = store
  const input = createInput(canvas, store)
  const body = createBody()
  const still = matchMedia('(prefers-reduced-motion: reduce)')
  const camera = {
    // offshore, low, looking inland; only seen until there is land to choose from
    eye: new Float32Array([-60, 10, 420]),
    yaw: Math.PI - 0.12, pitch: 0.02, roll: 0,
    fov: fieldOfView(v.focal), ortho: false, span: 500,
    hold: null,
    /** ground covered on foot or on the march, for the itinerary */
    travelled: 0,
    /** true while the march stands on the summit, turned to the sea */
    arrived: false,
    update,
    home,
  }
  const { eye } = camera

  const ground = (x, z) => surfaceAt(world.field, world.scale, CELLS / v.mesh, x, z)
  const floorAt = (x, z) => Math.max(ground(x, z), world.waterY)

  // what this file last wrote, so that a write from outside can be told apart
  const mine = new Float64Array(5)
  function remember() {
    mine[0] = eye[0]; mine[1] = eye[1]; mine[2] = eye[2]; mine[3] = camera.yaw; mine[4] = camera.pitch
  }
  remember()
  const moved = () => Math.abs(eye[0] - mine[0]) + Math.abs(eye[1] - mine[1]) + Math.abs(eye[2] - mine[2])
    + Math.abs(camera.yaw - mine[3]) + Math.abs(camera.pitch - mine[4]) > 1e-3

  let focal = v.focal
  let bob = 0
  let opening = true             // still to choose, or still arriving at, the first view
  let chosen = null              // where the opening or the way home leads
  let unmoved = true             // still there: nothing worth putting in a link
  let rising = 0

  /** Hand the camera back: whatever was steering stops. */
  function release() {
    opening = unmoved = false
    glide.on = false
    store.set('march', false)
    store.set('drift', false)
  }

  // --- the diorama turns about its centre; the place you stood is kept for later ---
  const diorama = { on: false, yaw: ISO_YAW, pitch: ISO_PITCH, spin: 0, free: new Float64Array(5) }

  /** Put the free camera somewhere, even while the diorama is in the way. */
  function place(x, y, z, yaw, pitch) {
    if (diorama.on) {
      const f = diorama.free
      f[0] = x; f[1] = y; f[2] = z; f[3] = yaw; f[4] = pitch
      return
    }
    eye[0] = x; eye[1] = y; eye[2] = z
    camera.yaw = yaw
    camera.pitch = pitch
    body.vel.fill(0)
    bob = 0
    remember()
  }

  function orbit(intent, dt) {
    if (!diorama.on) {
      diorama.free.set([eye[0], eye[1], eye[2], camera.yaw, camera.pitch])
      diorama.on = true
      diorama.yaw = ISO_YAW
      diorama.pitch = ISO_PITCH
      diorama.spin = 0
    }
    diorama.yaw += intent.lookX
    diorama.pitch = clamp(diorama.pitch + intent.lookY, -1.2, -0.3)
    // it remembers how fast it was being turned, and runs on when let go
    if (intent.held) diorama.spin += (intent.lookX / Math.max(dt, 1e-3) - diorama.spin) * approach(dt, 0.08)
    else {
      diorama.yaw += diorama.spin * dt
      diorama.spin *= Math.exp(-dt / 0.6)
    }
    frame()
  }

  /**
   * Stand so that the whole block is in the picture, whatever the shape of the
   * window: bedrock to the highest peak, at any turn, so it never breathes as it spins.
   * The focal length zooms from there; 20mm is the fit.
   */
  function frame() {
    const sp = Math.sin(diorama.pitch), cp = Math.cos(diorama.pitch)
    const sy = Math.sin(diorama.yaw), cy = Math.cos(diorama.yaw)
    // heights of the block in the picture, measured up the screen from its centre. A
    // peak stands higher there the further back it may be turned, so each chunk counts
    // at its own distance from the middle
    let top = world.waterY * cp - ISO_RADIUS * sp
    for (let z = 0; z < CHUNKS; z++) {
      for (let x = 0; x < CHUNKS; x++) {
        const far = Math.hypot(Math.max(Math.abs(x - CHUNKS / 2), Math.abs(x + 1 - CHUNKS / 2)),
          Math.max(Math.abs(z - CHUNKS / 2), Math.abs(z + 1 - CHUNKS / 2))) * SIZE / CHUNKS
        top = Math.max(top, (world.bounds[(z * CHUNKS + x) * 2 + 1] - 0.5) * world.scale * cp - far * sp)
      }
    }
    const bottom = bedrock(world.scale) * cp + ISO_RADIUS * sp
    const tall = (top - bottom) / 2
    camera.span = Math.max(tall, ISO_RADIUS * innerHeight / innerWidth) / ISO_MARGIN * 20 / focal
    // slide along the screen's up axis until the middle of the block is in the middle
    const rise = (top + bottom) / 2
    eye[0] = -sy * cp * ISO_DISTANCE - sy * sp * rise
    eye[1] = -sp * ISO_DISTANCE + cp * rise
    eye[2] = -cy * cp * ISO_DISTANCE - cy * sp * rise
    camera.yaw = diorama.yaw
    camera.pitch = diorama.pitch
  }

  // --- glides: an eased arc from here to there, over whatever is in between ---
  const STEPS = 128
  const need = new Float32Array(STEPS + 1)
  const glide = { on: false, t: 0, time: 1, lift: new Float32Array(STEPS + 1), push: false, from: new Float64Array(5), to: new Float64Array(5) }

  function startGlide(x, y, z, yaw, pitch, time, push = false) {
    const { from, to } = glide
    from[0] = eye[0]; from[1] = eye[1]; from[2] = eye[2]; from[3] = camera.yaw; from[4] = camera.pitch
    to[0] = x; to[1] = y; to[2] = z; to[3] = yaw; to[4] = pitch
    // sample finely: needles of rock are narrow
    const dx = x - from[0], dz = z - from[2], fine = Math.ceil(Math.hypot(dx, dz) / STEPS) * 2
    need.fill(0)
    for (let k = 0; k <= STEPS * fine; k++) {
      const s = k / (STEPS * fine), i = Math.round(s * STEPS)
      need[i] = Math.max(need[i], floorAt(from[0] + dx * s, from[2] + dz * s) + 4 - (from[1] + (y - from[1]) * s))
    }
    arc(need, glide.lift)
    glide.on = true
    glide.t = 0
    glide.time = time
    glide.push = push
  }

  function gliding(dt) {
    const { from, to } = glide
    glide.t = Math.min(glide.time, glide.t + dt)
    const u = glide.t / glide.time
    // a push-in only has to slow down; a journey eases at both ends
    const s = glide.push ? 1 - (1 - u) ** 3 : u * u * (3 - 2 * u)
    const x = from[0] + (to[0] - from[0]) * s, z = from[2] + (to[2] - from[2]) * s
    const at = Math.min(STEPS - 1, Math.floor(s * STEPS)), part = s * STEPS - at
    const y = from[1] + (to[1] - from[1]) * s + glide.lift[at] + (glide.lift[at + 1] - glide.lift[at]) * part
    eye[0] = x
    eye[2] = z
    eye[1] = Math.max(y, floorAt(x, z) + 3)
    camera.yaw = turn(from[3], to[3], s)
    camera.pitch = from[4] + (to[4] - from[4]) * s
    if (u === 1) glide.on = false
  }

  // --- the opening, and the way back to it ---
  const choose = () => pickShore(world.field, SIDE, v.water / 100, world.scale, chosen)

  function approachShore(first) {
    chosen = choose()
    const { x, y, z, yaw, pitch } = chosen
    if (first) {
      // begin a little further out, and drift in
      place(x - Math.sin(yaw) * 36, y + 5, z - Math.cos(yaw) * 36, yaw, pitch)
      if (diorama.on) return place(x, y, z, yaw, pitch)
    } else if (diorama.on) return place(x, y, z, yaw, pitch)
    startGlide(x, y, z, yaw, pitch, clamp(Math.hypot(x - eye[0], z - eye[2]) / 60, 4, 7), true)
  }

  world.on('settled', () => {
    march.stale = 0.01
    drift.shot = null
    if (!opening) return
    approachShore(!chosen)
    opening = false
  })
  world.on('source', () => { camera.travelled = 0 })

  function home() {
    for (const id of ['walk', 'march', 'drift', 'iso']) store.set(id, false)
    camera.travelled = 0
    chosen = null
    chosen = choose()
    const { x, y, z, yaw, pitch } = chosen
    // leave the diorama here, not next frame, so that the glide starts where you stood
    if (diorama.on) leaveDiorama()
    startGlide(x, y, z, yaw, pitch, clamp(Math.hypot(x - eye[0], z - eye[2]) / 120, 2, 5))
    opening = false
    unmoved = true
  }

  function leaveDiorama() {
    const f = diorama.free
    diorama.on = false
    place(f[0], f[1], f[2], f[3], f[4])
  }

  // --- the march inland ---
  const march = {
    route: null, heights: null, s: 0, clock: 0, waited: 0, stale: 0, summit: 0,
    offset: 0, yaw: 0, pitch: 0, lookX: 0, lookY: 0,
  }
  const here = [0, 0], ahead = [0, 0]

  /** Eye height at a point of the march: on the ground, or wading. */
  const footing = (x, z) => Math.max(ground(x, z), world.waterY - WADING) + EYE

  function setOut() {
    march.route = planMarch(world.field, world.scale, world.waterY, eye[0], eye[2])
    march.s = march.stale = march.summit = 0
    march.heights = profile(march.route, footing)
    march.offset = eye[1] - march.heights[0]  // come down from wherever you were, gently
    march.yaw = camera.yaw
    march.pitch = camera.pitch
  }

  function marching(intent, dt) {
    march.waited += dt
    if (march.stale > 0) {
      march.stale -= dt
      if (march.stale <= 0) march.route = null
    }
    if (!march.route) {
      // wait for the land, though not for ever: a live picture never settles
      if (!world.fieldVersion || !(world.settled || march.waited > 6)) return
      setOut()
    }
    const { route } = march
    march.clock += dt
    const { heights } = march
    const before = march.s
    // a steady pace over the ground, not over the map: slower where it rears up
    const slope = (along(route, heights, before + 4) - along(route, heights, before - 4)) / 8
    const pace = PACE * Math.max(0.35, 1 / Math.hypot(1, slope))
    march.s = Math.min(route.length, before + pace * smoothstep(0, 2.5, march.clock) * dt)
    camera.travelled += march.s - before

    alongRoute(route, march.s, here)
    const x = here[0], z = here[1]
    march.offset *= Math.exp(-dt / 1.4)
    eye[0] = x
    eye[2] = z
    eye[1] = Math.max(along(route, heights, march.s) + march.offset, footing(x, z) - 0.6)

    const atTop = march.s >= route.length
    let yaw = march.yaw, pitch, ease = 1.1
    if (atTop) {
      march.summit += dt
      // a moment to arrive, then round to the sea
      if (march.summit > 1) yaw = route.seaYaw
      pitch = -clamp((route.peak.y - world.waterY) / 900, 0.03, 0.2)
      ease = 2
    } else {
      alongRoute(route, march.s + 40, ahead)
      const dx = ahead[0] - x, dz = ahead[1] - z, d = Math.hypot(dx, dz)
      if (d > 4) yaw = Math.atan2(dx, dz)
      pitch = clamp(Math.atan2(along(route, heights, march.s + 30) - eye[1], 30) * 0.6, -0.3, 0.3)
      // now and then, up at where all this is going
      const phase = march.clock % 17
      const glance = phase > 10 && phase < 15 ? Math.sin((phase - 10) / 5 * Math.PI) ** 2 : 0
      const px = route.peak.x - x, pz = route.peak.z - z, far = Math.hypot(px, pz)
      if (glance && far > 60) {
        yaw = turn(yaw, Math.atan2(px, pz), glance * 0.85)
        pitch += (clamp(Math.atan2(route.peak.y - eye[1], far), -0.2, 0.5) - pitch) * glance
      }
    }
    // never whip round, however sharp the path
    const step = turn(march.yaw, yaw, approach(dt, ease)) - march.yaw
    march.yaw += clamp(step, -0.7 * dt, 0.7 * dt)
    march.pitch += (pitch - march.pitch) * approach(dt, 0.8)

    // you may look about without stopping; the gaze finds the road again
    const back = intent.looked ? 1 : Math.exp(-dt / 1.5)
    march.lookX = march.lookX * back + intent.lookX
    march.lookY = clamp(march.lookY * back + intent.lookY, -1, 1)
    camera.yaw = march.yaw + march.lookX
    camera.pitch = clamp(march.pitch + march.lookY, -1.4, 1.4)
    camera.arrived = atTop && march.summit > 2 && Math.abs(turn(0, route.seaYaw - march.yaw, 1)) < 0.25
  }

  store.on('march', on => {
    camera.arrived = false
    if (!on) return
    store.set('drift', false)
    store.set('iso', false)
    opening = unmoved = false
    glide.on = false
    camera.travelled = 0
    march.route = null
    march.clock = march.waited = march.stale = march.lookX = march.lookY = 0
  })

  // --- the cinematic ---
  const drift = { shot: null, t: 0, count: 0, random: null, rate: 0 }

  store.on('drift', on => {
    if (!on) return
    store.set('march', false)
    store.set('iso', false)
    opening = unmoved = false
    glide.on = false
    drift.shot = null
    drift.count = drift.rate = 0
    drift.random = prng(world.seed)
  })

  function drifting(dt) {
    if (!world.fieldVersion) return
    const pace = still.matches ? 0.6 : 1
    if (!drift.shot) {
      drift.shot = planShot(SHOTS[drift.count++ % SHOTS.length], drift.random, world.field, world.scale, v.water / 100)
      drift.t = 0
      const [x, y, z] = drift.shot.points, [lx, ly, lz] = drift.shot.look
      const d = Math.hypot(x - eye[0], y - eye[1], z - eye[2])
      startGlide(x, y, z, Math.atan2(lx - x, lz - z), Math.atan2(ly - y, Math.hypot(lx - x, lz - z)),
        clamp(d / 45, 4, 11) / pace)
    }
    const yaw = camera.yaw
    if (glide.on) gliding(dt)
    else {
      const { points, look, duration } = drift.shot
      drift.t += dt * pace
      const u = Math.min(1, drift.t / duration)
      const s = u * u * (3 - 2 * u) * (SAMPLES - 1)
      const i = Math.min(SAMPLES - 2, Math.floor(s)) * 3, f = s - i / 3
      for (let k = 0; k < 3; k++) eye[k] = points[i + k] + (points[i + k + 3] - points[i + k]) * f
      eye[1] = Math.max(eye[1], floorAt(eye[0], eye[2]) + 3)
      const dx = look[0] - eye[0], dz = look[2] - eye[2], k = approach(dt, 1.2)
      camera.yaw = turn(camera.yaw, Math.atan2(dx, dz), k)
      camera.pitch += (Math.atan2(look[1] - eye[1], Math.hypot(dx, dz)) - camera.pitch) * k
      if (u === 1) drift.shot = null
    }
    drift.rate += (turn(0, camera.yaw - yaw, 1) / Math.max(dt, 1e-3) - drift.rate) * approach(dt, 0.8)
  }

  // --- by hand ---
  const wish = new Float64Array(3)

  function steer(intent, dt) {
    camera.yaw += intent.lookX
    camera.pitch = clamp(camera.pitch + intent.lookY, -1.4, 1.4)
    if (glide.on) return gliding(dt)
    const side = intent.move[0], forward = intent.move[1], lift = intent.move[2]
    const sy = Math.sin(camera.yaw), cy = Math.cos(camera.yaw)
    if (v.walk) {
      wish[0] = sy * forward - cy * side
      wish[1] = 0
      wish[2] = cy * forward + sy * side
    } else {
      const cp = Math.cos(camera.pitch)
      wish[0] = sy * cp * forward - cy * side
      wish[1] = Math.sin(camera.pitch) * forward + lift
      wish[2] = cy * cp * forward + sy * side
    }
    const l = Math.hypot(wish[0], wish[1], wish[2])
    if (l > 1) for (let i = 0; i < 3; i++) wish[i] /= l

    if (!v.walk) {
      fly(body, eye, wish, intent.run, dt, ground, world.waterY)
      // far enough out to see the island whole, not so far as to lose it
      eye[0] = clamp(eye[0], -RANGE, RANGE)
      eye[1] = Math.min(eye[1], RANGE)
      eye[2] = clamp(eye[2], -RANGE, RANGE)
      return
    }

    eye[1] -= bob
    const before = body.walked
    walk(body, eye, wish, intent.run, intent.jump, dt, ground, world.waterY)
    const stride = body.walked - before
    camera.travelled += stride
    // a dip at each footfall, only under way and only on firm ground
    const weight = body.grounded && !still.matches ? Math.min(1, stride / Math.max(dt, 1e-3) / 9) : 0
    bob += ((Math.abs(Math.sin(body.walked * 0.7)) - 0.6) * 0.16 * weight - bob) * approach(dt, 0.05)
    eye[1] += bob
  }

  store.on('walk', on => {
    bob = 0
    body.vel[1] = 0
    body.grounded = false
    if (!on) return
    store.set('drift', false)
    opening = unmoved = false
    glide.on = false
  })
  store.on(['water', 'relief', 'mesh'], () => {
    march.stale = 0.3
    drift.shot = null
  })

  function update(dt) {
    if (camera.hold) return               // something else is steering: a benchmark, a recording
    camera.ortho = v.iso
    if (!diorama.on && moved()) {
      release()
      body.vel.fill(0)
      bob = 0
    }

    const intent = input.read(dt)
    focal += (v.focal - focal) * approach(dt, 0.12)

    // until the ground settles, choose from the shape it is taking
    if (opening && !chosen && world.fieldVersion) {
      rising += dt
      if (rising > 0.7) approachShore(true)
    }

    if (v.iso) orbit(intent, dt)
    else {
      if (diorama.on) leaveDiorama()
      camera.fov = fieldOfView(focal)
      // a hand on the controls takes over at once; a look alone ends only the cinematic
      if (intent.moved || (intent.looked && (v.drift || glide.on))) release()
      else if (intent.looked || (v.walk && intent.jump)) opening = unmoved = false

      if (v.march) marching(intent, dt)
      else if (v.drift) drifting(dt)
      else if (opening && !chosen) camera.yaw += intent.lookX
      else steer(intent, dt)
    }

    const bank = v.drift && !still.matches && !v.iso ? clamp(-drift.rate * 0.2, -0.04, 0.04) : 0
    camera.roll += (bank - camera.roll) * approach(dt, 0.6)
    remember()
  }

  // --- the permalink ---
  store.extra('cam', () => {
    if (unmoved) return null
    const f = diorama.on ? diorama.free : mine
    return [f[0].toFixed(1), f[1].toFixed(1), f[2].toFixed(1), f[3].toFixed(3), f[4].toFixed(3)].join(',')
  }, text => {
    const n = text.split(',').map(s => s.trim() === '' ? NaN : Number(s))
    if (n.length !== 5 || !n.every(Number.isFinite)) return
    opening = unmoved = false
    glide.on = false
    place(clamp(n[0], -2000, 2000), clamp(n[1], -500, 2000), clamp(n[2], -2000, 2000),
      turn(0, n[3], 1), clamp(n[4], -1.4, 1.4))
  })
  return camera
}
