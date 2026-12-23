// Terrain is shaped off the main thread: luminance -> blur -> curve -> coast ->
// erosion. Requests are numbered and only the newest matters; erosion is a
// generator, so a long run can be abandoned between steps and can show its work.

import { SIDE, luminance, blur, curves, coast } from './heightfield.js'
import { erode } from './erosion.js'

let base = null         // blurred luminance of the current source
let latest = 0

const breathe = () => new Promise(r => setTimeout(r))

function post(id, field, wear, done) {
  const f = field.slice(), w = wear.slice()
  self.postMessage({ id, field: f, wear: w, done }, [f.buffer, w.buffer])
}

self.onmessage = async ({ data }) => {
  const { id, rgba, curve, coast: shore, age, soften, seed } = data
  latest = id
  if (rgba) base = blur(luminance(new Uint8ClampedArray(rgba)), soften)

  const field = base.slice(), bend = curves[curve]
  for (let i = 0; i < field.length; i++) field[i] = bend(field[i])     // `from` with a function is fifty times slower
  coast(field, shore)
  const wear = new Float32Array(SIDE * SIDE)

  if (age > 0) {
    for (const _ of erode(field, wear, { age, seed, side: SIDE })) {
      post(id, field, wear, false)
      await breathe()
      if (latest !== id) return
    }
  }
  post(id, field, wear, true)
}
