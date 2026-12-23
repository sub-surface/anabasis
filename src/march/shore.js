// Where to begin: just offshore and low over the water, the tallest massif ahead,
// nothing big in the way. This is the first thing anyone sees, so it is chosen by
// looking from every candidate rather than by rule of thumb.

import { HALF, landAt, massif, summit } from './ground.js'
import { SIDE } from '../world/heightfield.js'

const EYE = 7            // above the water, or above the ground where there is no water
const CLEAR = 120        // nothing may stand in the way this close
const OFFSET = 0.1       // the peak sits a little left of centre, clear of the panel

/**
 * @param field     altitudes in [0, 1], SIDE x SIDE
 * @param seaLevel  the sea, as an altitude in [0, 1]
 * @param scale     world units per unit altitude
 * @param near      an earlier answer, preferred when it is still about as good
 * @returns eye, yaw and pitch, and the peak they frame
 */
export function pickShore(field, side, seaLevel, scale, near = null) {
  if (side !== SIDE) throw new Error(`expected a ${SIDE} square field`)
  const sea = (seaLevel - 0.5) * scale
  const peak = summit(field, scale)
  const ground = (x, z) => landAt(field, scale, x, z)
  const aim = massif(field, scale, sea, peak)
  let best = null

  for (let z = -460; z <= 460; z += 20) {
    for (let x = -460; x <= 460; x += 20) {
      const dx = peak.x - x, dz = peak.z - z, d = Math.hypot(dx, dz)
      if (d < CLEAR + 20) continue
      const h = ground(x, z)
      const afloat = h < sea - 1
      const y = Math.max(h, sea) + EYE
      const rise = Math.max(peak.y - y, 0) / d          // tangent of the peak's elevation
      const yaw = Math.atan2(aim.x - x, aim.z - z) - OFFSET
      let score = afloat ? 3 : 0
      // a 20mm lens sees 0.6 up from centre: a quarter to a third of that is a mountain
      score += 2.5 * Math.exp(-(((rise - 0.24) / 0.12) ** 2))
      score -= d / 1500                                 // of two equals, the nearer
      score -= Math.max(0, Math.abs(x) - HALF, Math.abs(z) - HALF) / 100
      if (near) score += 0.8 * Math.exp(-((x - near.x) ** 2 + (z - near.z) ** 2) / 3600)
      // cheap tests are over: skip the looking if this one cannot win anyway
      if (best && score + 3.5 < best.score) continue

      // the foreground: sea, and nothing standing in it
      let wet = 0, block = 0
      for (let a = -0.6; a <= 0.61; a += 0.2) {
        const sx = Math.sin(yaw + a), sz = Math.cos(yaw + a)
        for (let t = 8; t <= CLEAR; t += 16) {
          const g = ground(x + sx * t, z + sz * t)
          if (g < sea) wet++
          block = Math.max(block, (g - (y - 4)) / (t + 20))
        }
      }
      score += wet / 49 * 1.5 - block * 25

      // the skyline: how much land stands in the frame
      let skyline = 0
      for (let a = -0.7; a <= 0.71; a += 0.175) {
        const sx = Math.sin(yaw + a), sz = Math.cos(yaw + a)
        let most = 0
        for (let t = CLEAR; t <= 600; t += 24) most = Math.max(most, (ground(x + sx * t, z + sz * t) - y) / t)
        skyline += Math.min(most, 0.35)
      }
      score += skyline / 9 * 4
      if (best && score < best.score) continue

      // no summit may run off the top of the frame, which comes lower towards the sides,
      // and nothing may stand taller in it than the mountain we came to see
      let over = 0, rival = 0
      for (let a = -0.8; a <= 0.81; a += 0.08) {
        const sx = Math.sin(yaw + a), sz = Math.cos(yaw + a), top = 0.62 * Math.cos(a)
        for (let t = 24; t <= 560; t += 12) {
          const up = (ground(x + sx * t, z + sz * t) - y) / t
          over = Math.max(over, up - top)
          rival = Math.max(rival, up - rise)
        }
      }
      score -= over * 6 + Math.min(rival, 0.3) * 12

      // and the peak itself must show over whatever is in front of it
      let hidden = 0
      for (let t = CLEAR; t < d - 30; t += 16) {
        hidden = Math.max(hidden, (ground(x + dx / d * t, z + dz / d * t) - y) / t - rise * 0.92)
      }
      score -= Math.min(2, hidden * 25)

      if (!best || score > best.score) {
        // a little upward, so the horizon rides just below the middle
        const pitch = Math.min(0.2, 0.03 + rise * 0.3)
        best = { x, y, z, yaw, pitch, score, peak }
      }
    }
  }
  return best
}
