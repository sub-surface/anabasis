// The rows of the parameter table that belong to the core. Each feature module
// exports its own `params`, and they are all concatenated here.
//
// Order matters twice: it is the order things appear in the panel, and the order
// a permalink applies them. Weather sets the fog slider, so it comes before it.

import { biomeOptions } from './world/biomes.js'
import { weathers } from './render/atmosphere.js'
import { params as sky } from './render/sky.js'
import { params as water } from './render/water.js'
import { params as flora } from './render/flora.js'
import { params as weather } from './render/weather.js'
import { params as march } from './march/march.js'
import { params as map } from './map/map.js'
import { params as audio } from './audio/audio.js'
import { params as sources } from './sources/sources.js'
import { params as capture } from './capture/capture.js'

const percent = v => `${Math.round(v)}%`

/** 14:24 from the time-of-day slider, whose ends are both midnight. */
export function clockTime(tod) {
  const minutes = Math.round(tod / 100 * 1440) % 1440
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}

export const tabs = ['world', 'sky', 'view', 'sound', 'capture']

export const rows = [
  // --- world ---
  { id: 'biome', tab: 'world', type: 'select', label: 'biome', value: 'alpine', options: biomeOptions, random: biomeOptions.map(([k]) => k) },
  { id: 'relief', tab: 'world', type: 'range', label: 'relief', min: 0, max: 100, value: 50, format: v => (v * 0.11).toFixed(1), random: [35, 85] },
  { id: 'water', tab: 'world', type: 'range', label: 'sea level', min: 0, max: 100, value: 24, legacy: 38, random: [8, 45] },
  { id: 'age', tab: 'world', type: 'range', label: 'age', min: 0, max: 100, value: 45, legacy: 0, random: [20, 90], hint: 'how long rain has been falling on it' },
  { id: 'coast', tab: 'world', type: 'range', label: 'coastline', min: 0, max: 100, value: 60, legacy: 0, random: [30, 90], hint: '0 cuts the world out as a square slab; higher makes it an island' },
  { id: 'curve', tab: 'world', type: 'select', label: 'relief curve', value: 0, options: [[0, 'linear'], [1, 'eroded'], [2, 'terraced'], [3, 'ridged']], random: [0, 0, 1, 2, 3] },
  ...flora,
  { id: 'detail', tab: 'world', group: 'surface', type: 'range', label: 'surface detail', min: 0, max: 100, value: 55, random: [40, 80] },
  { id: 'snow', tab: 'world', group: 'surface', type: 'range', label: 'snow line', min: 0, max: 100, value: 66, legacy: 72, random: [50, 95] },
  { id: 'soften', tab: 'world', group: 'surface', type: 'range', label: 'soften', min: 0, max: 100, value: 24, legacy: 30, hint: 'how much of the picture’s fine detail is ironed out before it becomes land' },
  { id: 'eco', tab: 'world', group: 'surface', type: 'range', label: 'ecology', min: 0, max: 100, value: 50, random: [0, 100], hint: 'greens in the picture come back as moisture' },
  { id: 'tint', tab: 'world', group: 'surface', type: 'toggle', label: 'photo residue', value: true },
  { id: 'glitch', tab: 'world', group: 'surface', type: 'range', label: 'glitch', min: 0, max: 100, value: 0 },
  ...water,

  // --- sky ---
  { id: 'tod', tab: 'sky', type: 'range', label: 'time of day', min: 0, max: 100, step: 0.1, value: 33, format: clockTime, random: [0, 100] },
  { id: 'cycle', tab: 'sky', type: 'toggle', label: 'let time pass', value: false, key: 'KeyT' },
  { id: 'pace', tab: 'sky', type: 'range', label: 'pace', min: 1, max: 100, value: 25 },
  { id: 'weather', tab: 'sky', type: 'select', label: 'weather', value: 'clear', legacy: 'fog', options: Object.keys(weathers).map(k => [k, k]), random: ['clear', 'clear', 'fog', 'rain', 'snow', 'storm'] },
  { id: 'fog', tab: 'sky', type: 'range', label: 'fog', min: 0, max: 100, value: 11 },
  { id: 'haze', tab: 'sky', type: 'range', label: 'aerial haze', min: 0, max: 100, value: 60, random: [30, 90] },
  ...sky,
  ...weather,

  // --- view ---
  { id: 'style', tab: 'view', type: 'select', label: 'render style', value: 'solid', options: [['solid', 'solid'], ['scan', 'wireframe scan'], ['contour', 'contour map'], ['engraving', 'engraving'], ['photograph', 'the photograph']] },
  { id: 'display', tab: 'view', type: 'select', label: 'display', value: 'screen', options: [['screen', 'plain'], ['crt', 'television'], ['handheld', 'handheld'], ['cga', 'cga'], ['amber', 'amber terminal'], ['onebit', 'one bit']] },
  { id: 'focal', tab: 'view', type: 'range', label: 'focal length', min: 14, max: 180, value: 20, format: v => `${Math.round(v)}mm` },
  { id: 'iso', tab: 'view', type: 'toggle', label: 'isometric diorama', value: false, key: 'KeyI' },
  { id: 'drift', tab: 'view', type: 'toggle', label: 'cinematic drift', value: false, key: 'KeyC' },
  ...march,
  ...map,
  { id: 'snap', tab: 'view', group: 'machine', type: 'range', label: 'vertex wobble', min: 20, max: 200, value: 90, format: v => v >= 200 ? 'off' : `${Math.round(v * 4)} lines`, hint: 'vertices snap to a raster this coarse' },
  { id: 'mesh', tab: 'view', group: 'machine', type: 'select', label: 'mesh', value: 256, options: [[64, '64²'], [128, '128²'], [256, '256²'], [512, '512²']] },
  { id: 'mirror', tab: 'view', group: 'machine', type: 'toggle', label: 'reflections', value: true },
  { id: 'res', tab: 'view', group: 'machine', type: 'range', label: 'live resolution', min: 25, max: 100, value: 50, format: percent },
  { id: 'govern', tab: 'view', group: 'machine', type: 'toggle', label: 'hold the frame rate', value: true, local: true, hint: 'drop resolution when the machine cannot keep up' },
  { id: 'stats', tab: 'view', group: 'machine', type: 'toggle', label: 'statistics', value: false, local: true, key: 'KeyP' },

  ...audio,
  ...sources,
  ...capture,
]
