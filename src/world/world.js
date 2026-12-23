// The world as the rest of the program sees it: a field of altitudes, the ghost of
// the picture it came from, and a few questions you can ask about the ground.
//
// The live field always eases towards a target. Loading a picture, dragging a
// slider and eroding for ten thousand years are all just "the target changed", so
// the land melts from one state to the next and none of them needs its own code.

import { CELLS, SIDE, sample } from './heightfield.js'
import { approach, hashBytes } from '../math.js'

export const SIZE = 800                 // world units along one edge
export const CHUNKS = 8                 // the field is drawn and culled as CHUNKS x CHUNKS tiles

const SETTLED = 2e-4                    // about 4cm at default relief
const CHUNK_CELLS = CELLS / CHUNKS

export function createWorld(store) {
  const { values: v } = store
  const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
  const listeners = { source: [], settled: [] }
  const emit = type => { for (const fn of listeners[type]) fn(world) }

  let target = null, targetWear = null
  let requested = 0, answered = 0, settling = false, finished = false
  let live = false

  // the picture is only ever needed cropped to a square, at the field's resolution
  const crop = new OffscreenCanvas(SIDE, SIDE)
  const cropCtx = crop.getContext('2d', { willReadFrequently: true })

  const world = {
    /** altitudes in [0, 1], SIDE x SIDE. The land starts as sea floor and rises. */
    field: new Float32Array(SIDE * SIDE),
    /** how much water has run over each cell, [0, 1], SIDE x SIDE */
    wear: new Float32Array(SIDE * SIDE),
    /** the cropped picture, SIDE x SIDE RGBA */
    tint: new ImageData(SIDE, SIDE),
    /** the whole picture, scaled down; what the machine was fed, before it forgot */
    picture: new OffscreenCanvas(1, 1),
    /** min and max altitude of each chunk, for culling: [lo, hi] x CHUNKS^2 */
    bounds: new Float32Array(CHUNKS * CHUNKS * 2),
    /** bumped whenever field/wear or tint change, so textures know to refresh */
    fieldVersion: 0,
    tintVersion: 0,
    /** a hash of the picture: same picture, same names, same trees */
    seed: 0,
    /** true once erosion has finished and the ground has stopped moving */
    settled: false,
    /** true while the worker owes an answer; live sources wait, or it never catches up */
    get busy() { return answered !== requested },

    /** world units per unit of altitude */
    get scale() { return v.relief * 4.4 },
    /** world Y of the sea */
    get waterY() { return (v.water / 100 - 0.5) * world.scale },

    /** 'source': a new picture went in. 'settled': the ground stopped moving. */
    on(type, fn) { listeners[type].push(fn) },

    /** world Y of the ground at (x, z), ignoring the sea */
    groundAt(x, z) {
      return (sample(world.field, (x / SIZE + 0.5) * CELLS, (z / SIZE + 0.5) * CELLS) - 0.5) * world.scale
    },
    /** unit surface normal at (x, z), written into `out` */
    normalAt(x, z, out) {
      const e = SIZE / CELLS
      const nx = world.groundAt(x - e, z) - world.groundAt(x + e, z)
      const nz = world.groundAt(x, z - e) - world.groundAt(x, z + e)
      const l = Math.hypot(nx, 2 * e, nz)
      out[0] = nx / l; out[1] = 2 * e / l; out[2] = nz / l
      return out
    },

    /**
     * Feed the machine a picture (anything drawImage accepts, with its dimensions).
     * `live` is for sources that change many times a second: it skips erosion.
     */
    feed(image, width, height, opts = {}) {
      const side = Math.min(width, height)
      cropCtx.clearRect(0, 0, SIDE, SIDE)
      cropCtx.drawImage(image, (width - side) / 2, (height - side) / 2, side, side, 0, 0, SIDE, SIDE)
      world.tint = cropCtx.getImageData(0, 0, SIDE, SIDE)
      world.tintVersion++

      const k = Math.min(1, 512 / Math.max(width, height))
      const w = Math.max(1, Math.round(width * k)), h = Math.max(1, Math.round(height * k))
      if (world.picture.width !== w || world.picture.height !== h) world.picture = new OffscreenCanvas(w, h)
      world.picture.getContext('2d').drawImage(image, 0, 0, w, h)

      live = Boolean(opts.live)
      if (!live) world.seed = opts.seed ?? hashBytes(world.tint.data)
      request(world.tint.data.slice().buffer)
      emit('source')
    },

    /** Ease the ground towards its target. Returns true if it moved. */
    update(dt) {
      if (!settling) return false
      const { field, wear } = world
      const k = approach(dt, live ? 0.08 : 0.35)
      let worst = 0
      for (let i = 0; i < field.length; i++) {
        const d = target[i] - field[i]
        field[i] += d * k
        wear[i] += (targetWear[i] - wear[i]) * k
        const a = d < 0 ? -d : d
        if (a > worst) worst = a
      }
      if (worst < SETTLED) {
        field.set(target)
        wear.set(targetWear)
        settling = false
      }
      measure()
      world.fieldVersion++
      if (!settling && finished) {
        world.settled = true
        emit('settled')
      }
      return true
    },
  }

  function request(rgba) {
    worker.postMessage({
      id: ++requested, rgba, seed: world.seed,
      curve: v.curve, coast: v.coast / 100, soften: v.soften / 10,
      age: live ? 0 : v.age / 100,
    }, rgba ? [rgba] : [])
  }

  worker.onmessage = ({ data }) => {
    answered = data.id
    if (data.id !== requested) return
    target = data.field
    targetWear = data.wear
    settling = true
    finished = data.done
    world.settled = false
  }
  worker.onerror = e => { throw new Error(`terrain worker: ${e.message}`) }

  function measure() {
    for (let cz = 0; cz < CHUNKS; cz++) {
      for (let cx = 0; cx < CHUNKS; cx++) {
        let lo = Infinity, hi = -Infinity
        // inclusive: neighbouring chunks share their border samples
        for (let z = cz * CHUNK_CELLS; z <= (cz + 1) * CHUNK_CELLS; z++) {
          const row = z * SIDE
          for (let x = cx * CHUNK_CELLS; x <= (cx + 1) * CHUNK_CELLS; x++) {
            const h = world.field[row + x]
            if (h < lo) lo = h
            if (h > hi) hi = h
          }
        }
        const i = (cz * CHUNKS + cx) * 2
        world.bounds[i] = lo
        world.bounds[i + 1] = hi
      }
    }
  }

  store.on(['curve', 'coast', 'age'], () => { if (requested) request() })
  // softening happens before everything else, so it needs the picture again
  store.on('soften', () => { if (requested) request(world.tint.data.slice().buffer) })
  return world
}
