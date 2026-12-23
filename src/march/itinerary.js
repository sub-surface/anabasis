// The words of the itinerary. Xenophon counts in parasangs and in stages.

const PARASANG = 160             // world units: the island is five across
const STAGE = 2                  // parasangs in a day's march
const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']

/** The compass point faced at `yaw`. North is -z, the top of the map. */
export function bearing(yaw) {
  const turns = Math.atan2(Math.sin(yaw), -Math.cos(yaw)) / (Math.PI * 2)
  return POINTS[Math.round(turns * 8 + 8) % 8]
}

export function itinerary(altitude, yaw, travelled) {
  const parasangs = travelled / PARASANG
  return `${Math.round(altitude)} m · ${bearing(yaw)} · ${parasangs.toFixed(1)} parasangs · stage ${1 + Math.floor(parasangs / STAGE)}`
}
