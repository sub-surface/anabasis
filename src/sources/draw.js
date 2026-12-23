// Painting on the photograph: light raises the land, dark lowers it.

import { el } from '../ui/dom.js'
import { panel } from './panel.js'

const SIDE = 384

export function openTool({ world, live, done }) {
  const canvas = el('canvas.tool-paint', { width: SIDE, height: SIDE })
  canvas.setAttribute('aria-label', 'paint the land')
  const ctx = canvas.getContext('2d')
  // start from what the world was made of
  const tint = new OffscreenCanvas(world.tint.width, world.tint.height)
  tint.getContext('2d').putImageData(world.tint, 0, 0)
  ctx.drawImage(tint, 0, 0, SIDE, SIDE)

  let tone = 255, dirty = false, touched = false, at = null, frame = 0

  const tones = [['raise', 255], ['lower', 0]].map(([name, value]) => {
    const button = el('button.tool-key', { type: 'button', textContent: name, onclick: () => pick(value) })
    button.dataset.tone = value
    return button
  })
  function pick(value) {
    tone = value
    for (const b of tones) b.setAttribute('aria-pressed', Number(b.dataset.tone) === tone)
  }
  pick(tone)

  const slider = (name, min, max, value) => {
    const input = el('input', { type: 'range', min, max, value })
    return [input, el('label.ctl', {}, el('span.ctl-name', {}, name), input)]
  }
  const [size, sizeRow] = slider('size', 6, 90, 32)
  const [strength, strengthRow] = slider('strength', 5, 100, 40)
  const blank = el('button.tool-key', { type: 'button', textContent: 'blank', onclick: () => {
    ctx.fillStyle = 'rgb(72, 72, 72)'       // a plain just clear of the sea
    ctx.fillRect(0, 0, SIDE, SIDE)
    changed()
  } })
  const box = panel('draw the land', done, canvas, el('div.tool-row', {}, ...tones, blank), sizeRow, strengthRow)
  box.classList.add('side')             // tall, so it stands clear of the land

  function changed() {
    dirty = touched = true
    frame ||= requestAnimationFrame(feed)
  }
  // once per answer from the terrain worker, and the last stroke always gets there
  function feed() {
    frame = 0
    if (!dirty) return
    if (live(canvas)) dirty = false
    else frame = requestAnimationFrame(feed)
  }

  function dab(x, y, value) {
    const r = Number(size.value), a = Number(strength.value) / 100 * 0.3
    const soft = ctx.createRadialGradient(x, y, 0, x, y, r)
    soft.addColorStop(0, `rgba(${value}, ${value}, ${value}, ${a})`)
    soft.addColorStop(1, `rgba(${value}, ${value}, ${value}, 0)`)
    ctx.fillStyle = soft
    ctx.fillRect(x - r, y - r, r * 2, r * 2)
  }

  /** Dabs evenly spaced along the stroke, however fast the hand moved. */
  function stroke(e) {
    const rect = canvas.getBoundingClientRect()
    const x = (e.clientX - rect.left) / rect.width * SIDE, y = (e.clientY - rect.top) / rect.height * SIDE
    const value = e.buttons & 2 ? 255 - tone : tone
    const from = at ?? { x, y }
    const steps = Math.max(1, Math.ceil(Math.hypot(x - from.x, y - from.y) / (size.value / 4)))
    for (let i = 1; i <= steps; i++) dab(from.x + (x - from.x) * i / steps, from.y + (y - from.y) * i / steps, value)
    at = { x, y }
    changed()
  }

  canvas.addEventListener('pointerdown', e => {
    if (!e.isPrimary) return
    canvas.setPointerCapture(e.pointerId)
    at = null
    stroke(e)
  })
  canvas.addEventListener('pointermove', e => { if (e.isPrimary && canvas.hasPointerCapture(e.pointerId)) stroke(e) })
  canvas.addEventListener('contextmenu', e => e.preventDefault())
  const escape = e => { if (e.key === 'Escape') done() }
  addEventListener('keydown', escape)

  return {
    result: () => touched ? canvas : null,
    close() {
      cancelAnimationFrame(frame)
      removeEventListener('keydown', escape)
      box.remove()
    },
  }
}
