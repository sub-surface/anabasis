// The print: the place as a gallery would hang it, after Fontcuberta's Orogenesis.
// The landscape on a wide paper margin, and under it, set small, what it was and
// what it was made from.

import { clockTime } from '../controls.js'
import { biomeOptions } from '../world/biomes.js'
import { fit, photograph } from './frame.js'
import { fileName, placeTitle } from './name.js'

const PAPER = '#f2efe8', INK = '#24221e', PENCIL = '#6f6a60'
const SERIF = '"EB Garamond", "Iowan Old Style", "Palatino Linotype", Palatino, Garamond, Georgia, serif'

export async function makePrint(context) {
  const { renderer, store: { values: v }, world, ui } = context
  ui.toast('making a print', 20000)

  // the sheet is measured in units of a 3000px print and shrinks with the plate
  const [plate] = fit(renderer.gl, 2520, 1680)
  const image = await photograph(context, plate, Math.round(plate * 2 / 3), { dof: v.dof, oversample: 2 })
  const u = image.width / 2520
  const px = n => Math.round(n * u)
  const side = px(240), top = px(230), foot = px(640)

  const sheet = document.createElement('canvas')
  sheet.width = image.width + 2 * side
  sheet.height = top + image.height + foot
  const g = sheet.getContext('2d')
  g.fillStyle = PAPER
  g.fillRect(0, 0, sheet.width, sheet.height)
  g.drawImage(image, side, top)
  image.width = image.height = 0          // give the pixels back now, not at the next collection

  const bottom = top + Math.round(px(1680))
  const biome = biomeOptions.find(([id]) => id === v.biome)?.[1] ?? v.biome

  const line = (text, y, size, colour, style = '', spacing = 0) => {
    g.font = `${style} ${px(size)}px ${SERIF}`
    g.letterSpacing = `${px(spacing)}px`    // ignored where unsupported, which only tightens it
    g.fillStyle = colour
    g.fillText(text, side, y, px(1800))
  }
  g.textBaseline = 'alphabetic'
  line(placeTitle(context), bottom + px(128), 66, INK, 'italic')
  line('after an untitled picture', bottom + px(200), 44, PENCIL)
  line(`${biome}  ·  ${clockTime(v.tod)}`, bottom + px(264), 44, PENCIL)
  line('ANABASIS', bottom + px(396), 28, PENCIL, '', 12)

  thumbnail(g, world.picture, sheet.width - side, bottom + px(80), px(316), px)

  const blob = await new Promise(r => sheet.toBlob(r))
  const size = `${sheet.width} x ${sheet.height}`
  sheet.width = sheet.height = 0
  if (!blob) throw new Error('the browser could not encode it')
  ui.toast(`print ${size}`)
  return [blob, fileName(context, '-print.png')]
}

/** The source photograph, its right edge flush with the plate's. */
function thumbnail(g, picture, right, top, height, px) {
  if (picture.width < 2) return
  const k = Math.min(height / picture.height, px(520) / picture.width)
  const w = Math.round(picture.width * k), h = Math.round(picture.height * k)
  g.imageSmoothingQuality = 'high'
  g.drawImage(picture, right - w, top, w, h)
  g.strokeStyle = 'rgba(36, 34, 30, 0.25)'
  g.lineWidth = Math.max(1, px(2))
  g.strokeRect(right - w, top, w, h)
}
