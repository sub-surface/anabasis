// Keys, mouse, fingers and gamepad, boiled down to one intent per frame. Events
// only write down what was asked; the camera decides what it means.

import { clamp } from '../math.js'
import { deadZone } from './body.js'
import { taken } from '../ui/dom.js'

const DRAG = 0.004          // radians per pixel
const STICK = 60            // pixels of thumb travel for full speed
const PAD_LOOK = 2.4        // radians per second at full tilt

/** key code -> [slot in intent.move, direction]; the slots are side, forward, lift */
export const MOVES = {
  KeyD: [0, 1], ArrowRight: [0, 1], KeyA: [0, -1], ArrowLeft: [0, -1],
  KeyW: [1, 1], ArrowUp: [1, 1], KeyS: [1, -1], ArrowDown: [1, -1],
  KeyE: [2, 1], KeyQ: [2, -1],
}

export function createInput(canvas, store) {
  const { values: v } = store
  const intent = {
    /** [side, forward, lift], each -1 to 1 */
    move: new Float64Array(3),
    run: false, jump: false,
    /** radians of yaw and pitch asked for since the last read */
    lookX: 0, lookY: 0,
    /** true while the hand is on the camera */
    moved: false, looked: false,
    /** true while a mouse button or a looking finger is down */
    held: false,
  }
  const keys = new Set(), touches = new Map()
  const stick = new Float64Array(2), tilt = new Float64Array(2)
  let pendingX = 0, pendingY = 0, pads = false

  const zoom = factor => store.set('focal', Math.round(v.focal * factor * 10) / 10)
  const look = (dx, dy) => { pendingX -= dx * DRAG; pendingY -= dy * DRAG }

  // --- keys, by physical position, so layouts and modifiers never stick one down ---
  addEventListener('keydown', e => {
    // a chord belongs to the browser, and may eat the keyup of anything held
    if (e.ctrlKey || e.metaKey) return keys.clear()
    if (!taken(e)) keys.add(e.code)
  })
  addEventListener('keyup', e => keys.delete(e.code))
  addEventListener('blur', () => { keys.clear(); touches.clear() })

  // --- mouse and touch ---
  let dragging = false
  canvas.addEventListener('pointerdown', e => {
    canvas.setPointerCapture(e.pointerId)
    if (e.pointerType !== 'touch') { dragging = true; return }
    const left = e.clientX < innerWidth / 2
    const t = { x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, kind: left && !v.iso ? 'stick' : 'look' }
    // a second finger on the same side (anywhere, in the diorama) makes a pinch
    for (const other of touches.values()) {
      if (v.iso || (other.x0 < innerWidth / 2) === left) t.kind = other.kind = 'pinch'
    }
    touches.set(e.pointerId, t)
  })
  const release = e => {
    if (e.pointerType !== 'touch') dragging = false
    touches.delete(e.pointerId)
  }
  canvas.addEventListener('pointerup', release)
  canvas.addEventListener('pointercancel', release)

  /** distance between the two pinching fingers, or 0 */
  function spread() {
    let a = null
    for (const t of touches.values()) {
      if (t.kind !== 'pinch') continue
      if (a) return Math.hypot(a.x - t.x, a.y - t.y)
      a = t
    }
    return 0
  }

  canvas.addEventListener('pointermove', e => {
    if (e.pointerType !== 'touch') {
      if (dragging || document.pointerLockElement === canvas) look(e.movementX, e.movementY)
      return
    }
    const t = touches.get(e.pointerId)
    if (!t) return
    const before = t.kind === 'pinch' ? spread() : 0
    const dx = e.clientX - t.x, dy = e.clientY - t.y
    t.x = e.clientX
    t.y = e.clientY
    if (t.kind === 'look') look(dx, dy)
    else if (before > 10) zoom(spread() / before)
  })

  canvas.addEventListener('dblclick', () => {
    // refused if asked again too soon after Esc; nothing to be done about that
    canvas.requestPointerLock?.()?.catch?.(() => {})
  })
  canvas.addEventListener('wheel', e => {
    e.preventDefault()
    const pixels = e.deltaY * (e.deltaMode === 1 ? 33 : 1)
    zoom(Math.exp(-clamp(pixels, -200, 200) * 0.0009))
  }, { passive: false })

  addEventListener('gamepadconnected', () => { pads = true })

  function gamepad(dt) {
    // asking for pads allocates, so only once one has announced itself
    for (const pad of navigator.getGamepads()) {
      if (!pad || pad.mapping !== 'standard') continue
      const { axes, buttons } = pad
      deadZone(axes[0], axes[1], 0.18, tilt)
      intent.move[0] += tilt[0]
      intent.move[1] -= tilt[1]
      deadZone(axes[2], axes[3], 0.18, tilt)
      intent.lookX -= tilt[0] * PAD_LOOK * dt
      intent.lookY -= tilt[1] * PAD_LOOK * 0.7 * dt
      const lift = buttons[7].value - buttons[6].value
      if (Math.abs(lift) > 0.08) intent.move[2] += lift
      intent.run ||= buttons[5].pressed || buttons[10].pressed
      intent.jump ||= buttons[0].pressed
      return
    }
  }

  function press(code) {
    const m = MOVES[code]
    if (m) intent.move[m[0]] += m[1]
  }

  /** A thumb on the left is a stick; a finger on the right is looking. */
  function finger(t) {
    if (t.kind === 'look') intent.held = true
    if (t.kind !== 'stick') return
    deadZone((t.x - t.x0) / STICK, (t.y - t.y0) / STICK, 0.12, stick)
    intent.move[0] += stick[0]
    intent.move[1] -= stick[1]
  }

  return {
    /** Gather the frame's intent. The same object every time. */
    read(dt) {
      const { move } = intent
      move.fill(0)
      // iterating allocates, so only when there is something held
      if (keys.size) keys.forEach(press)
      intent.run = keys.has('ShiftLeft') || keys.has('ShiftRight')
      intent.jump = keys.has('Space')
      intent.lookX = intent.lookY = 0
      intent.held = dragging
      if (touches.size) touches.forEach(finger)

      if (pads) gamepad(dt)
      for (let i = 0; i < 3; i++) move[i] = clamp(move[i], -1, 1)

      intent.moved = move[0] !== 0 || move[1] !== 0 || move[2] !== 0
      // drags are smoothed by handing them out over a few frames
      const k = 1 - Math.exp(-dt / 0.035)
      intent.lookX += pendingX * k
      intent.lookY += pendingY * k
      intent.looked = intent.held || intent.lookX * intent.lookX + intent.lookY * intent.lookY > 1e-8
      pendingX *= 1 - k
      pendingY *= 1 - k
      return intent
    },
  }
}
