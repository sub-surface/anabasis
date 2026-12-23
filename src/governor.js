// Trades quality for frame rate: first the sea's reflections, which nobody misses
// while they are struggling to steer, then pixels. The look survives fewer pixels far
// better than it survives fewer frames.

import { clamp } from './math.js'

const SLOW = 1 / 48, FAST = 1 / 57            // seconds per frame

export function createGovernor(store) {
  const { values: v } = store
  let scale = v.res / 100, late = 0, early = 0
  store.on('res', r => { scale = r / 100 })

  const governor = {
    /** false once the machine has shown it cannot afford the reflection pass */
    reflections: true,
    /** The fraction of full resolution to draw this frame at, given how long the last one took. */
    next(dt) {
      const ceiling = v.res / 100
      if (!v.govern) return scale = ceiling
      if (dt > 0.25) return scale              // the tab was asleep, which is not our fault
      late = dt > SLOW ? late + 1 : Math.max(0, late - 2)
      early = dt < FAST ? early + 1 : 0
      if (late > 20) {
        if (governor.reflections) governor.reflections = false
        else scale = Math.max(0.2, scale * 0.88)
        late = 0
      } else if (early > 240) {
        scale *= 1.06                          // creep back up, and be slow about it
        early = 0
      }
      return scale = clamp(scale, 0.2, ceiling)
    },
  }
  // asking for reflections again, or turning the governor off, is asking for them
  store.on(['mirror', 'govern'], () => { governor.reflections = true })
  return governor
}
