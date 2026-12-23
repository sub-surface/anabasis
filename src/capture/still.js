// A frame to keep: the photograph, and whatever you asked to have stamped on it.

import { SIZE } from '../world/world.js'
import { photograph } from './frame.js'
import { fileName } from './name.js'

export async function takeStill(context) {
  const { store: { values: v }, ui } = context
  const k = v.cap / 100
  const canvas = await photograph(context, Math.round(innerWidth * k), Math.round(innerHeight * k), { dof: v.dof })
  if (v.mmExport) stampMap(canvas, context)
  if (v.wm) stampMark(canvas)
  const blob = await new Promise(r => canvas.toBlob(r))
  if (!blob) throw new Error('the browser could not encode it')
  ui.toast(`${canvas.width} x ${canvas.height}`)
  return [blob, fileName(context, '.png')]
}

/** The picture the machine was fed, bottom right, with where you stand on it. */
function stampMap(canvas, { world, camera }) {
  const { picture } = world
  if (picture.width < 2) return
  const g = canvas.getContext('2d')
  const pad = Math.round(canvas.height * 0.025), line = Math.max(1, Math.round(canvas.height / 720))
  let h = canvas.height * 0.16, w = h * picture.width / picture.height
  const k = Math.min(1, canvas.width * 0.3 / w)
  w = Math.round(w * k)
  h = Math.round(h * k)
  const x = canvas.width - pad - w, y = canvas.height - pad - h
  g.drawImage(picture, x, y, w, h)
  g.strokeStyle = '#d8d4c8'
  g.lineWidth = line
  g.strokeRect(x - line / 2, y - line / 2, w + line, h + line)
  // the world is the centre square of the picture
  const side = Math.min(w, h)
  const at = (eye, span) => (span - side) / 2 + Math.min(1, Math.max(0, eye / SIZE + 0.5)) * side
  g.fillStyle = '#ff5a3c'
  g.beginPath()
  g.arc(x + at(camera.eye[0], w), y + at(camera.eye[2], h), 3 * line + 1, 0, 2 * Math.PI)
  g.fill()
}

/** The wordmark, bottom left, as the original stamped it. */
function stampMark(canvas) {
  const g = canvas.getContext('2d')
  const h = canvas.height
  const pad = Math.round(h * 0.025), big = Math.round(h * 0.042), small = Math.round(h * 0.016)
  g.save()
  g.textBaseline = 'bottom'
  g.shadowColor = 'rgba(0,0,0,0.6)'
  g.shadowBlur = Math.round(h * 0.01)
  g.font = `${small}px "Courier New", monospace`
  g.fillStyle = 'rgba(255,255,255,0.7)'
  g.fillText('ANABASIS.SUBSURFACES.NET', pad, h - pad)
  g.font = `bold ${big}px "Courier New", monospace`
  g.fillStyle = 'rgba(255,255,255,0.92)'
  g.fillText('A N A B A S I S', pad, h - pad - small - Math.round(h * 0.008))
  g.restore()
}
