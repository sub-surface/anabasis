// The parts of the sound that are only arithmetic, so that they can be tested.

export const HARMONICS = 32

/**
 * One row of the picture, read as a waveform: the strength of its first 32 spatial
 * frequencies, written into `out[1..32]`, scaled so the fundamental leads and the
 * picture colours what is above it. Returns the row's mean brightness, 0 to 1.
 * Phases are thrown away, so that two tables can be crossfaded without cancelling.
 */
export function rowHarmonics(rgba, side, row, out) {
  const at = row * side * 4
  let mean = 0
  for (let x = 0; x < side; x++) mean += luma(rgba, at + x * 4)
  mean /= side

  let most = 0
  for (let k = 1; k <= HARMONICS; k++) {
    // rotate a unit phasor instead of calling sin and cos for every pixel
    const c = Math.cos(2 * Math.PI * k / side), s = Math.sin(2 * Math.PI * k / side)
    let re = 0, im = 0, x = 1, y = 0
    for (let i = 0; i < side; i++) {
      const l = luma(rgba, at + i * 4) - mean
      re += l * x
      im += l * y
      const nx = x * c - y * s
      y = x * s + y * c
      x = nx
    }
    out[k] = Math.hypot(re, im) / side
    if (out[k] > most) most = out[k]
  }
  // a nearly flat row has nothing to say: do not amplify its noise into a chord
  const norm = 1 / Math.max(most, 0.02)
  for (let k = 1; k <= HARMONICS; k++) out[k] *= norm * 0.8
  out[0] = 0
  out[1] = 1
  return mean
}

const luma = (p, i) => (p[i] * 0.299 + p[i + 1] * 0.587 + p[i + 2] * 0.114) / 255

// just ratios over the root, so that nothing beats against anything; no semitones or tritones
const MODES = {
  aeolian: [1, 9 / 8, 6 / 5, 3 / 2, 9 / 5],
  dorian: [1, 9 / 8, 6 / 5, 3 / 2, 5 / 3],
  suspended: [1, 9 / 8, 4 / 3, 3 / 2, 16 / 9],
  pentatonic: [1, 6 / 5, 4 / 3, 3 / 2, 9 / 5],
}

/** The key a picture is in: a root between D2 and B2 and one of a few dark modes. */
export function pickTuning(seed) {
  const names = Object.keys(MODES)
  const name = names[(seed >>> 8) % names.length]
  return { name, root: 440 * 2 ** ((38 + (seed >>> 0) % 10 - 69) / 12), ratios: MODES[name] }
}

/** Seconds from flash to sound. Three times real, or a world this small would never make you wait. */
export const thunderDelay = distance => Math.min(distance / 340 * 3, 8)

// wave, from Hz, to Hz, note seconds, notes, note spacing, loudness, filter Hz, gap min, gap max
const CALLS = {
  cricket: ['sine', 4400, 4400, 0.025, 4, 0.05, 0.035, 4400, 1, 3],
  bird: ['sine', 2100, 3100, 0.09, 3, 0.17, 0.05, 2600, 5, 14],
  gull: ['sawtooth', 1500, 950, 0.3, 3, 0.42, 0.06, 1600, 7, 18],
  relay: ['square', 1900, 1900, 0.008, 2, 0.11, 0.05, 2400, 2, 9],
  bubble: ['sine', 110, 340, 0.09, 5, 0.16, 0.12, 500, 2, 6],
  creak: ['sawtooth', 38, 56, 0.6, 1, 0, 0.3, 620, 6, 16],
}

/** Who is calling, if anyone. */
export function callFor(biome, night) {
  const dark = night > 0.5
  const name = {
    verdant: dark ? 'cricket' : 'bird',
    alpine: dark ? null : 'bird',
    desert: dark ? 'cricket' : null,
    coral: dark ? null : 'gull',
    tundra: 'creak',
    volcanic: 'bubble',
    toxic: 'bubble',
    megastructure: 'relay',
  }[biome]
  return name ? CALLS[name] : null
}
