// Moving pictures: what you see as you see it, or one turn round the island.

import { el, save } from '../ui/dom.js'
import { fileName } from './name.js'

const FPS = 30
const FRAMES = 8 * FPS                    // one revolution
const RADIUS = 470, HEIGHT = 215, PITCH = -0.45    // stands off far enough to read as an island
const LENS = 2 * Math.atan(12 / 22)       // wide enough to hold the island whatever the live lens is

export function createFilm(context, mime) {
  const { canvas, store, camera, renderer } = context
  let take = null

  function label(id, text) {
    const button = document.getElementById(id)
    if (!button) return
    button.dataset.idle ??= button.textContent
    button.textContent = text ?? button.dataset.idle
  }

  function orbit(phase) {
    const a = phase * 2 * Math.PI
    camera.eye[0] = Math.cos(a) * RADIUS
    camera.eye[1] = HEIGHT
    camera.eye[2] = Math.sin(a) * RADIUS
    camera.yaw = Math.atan2(-Math.cos(a), -Math.sin(a))
    camera.pitch = PITCH
    camera.roll = 0
    camera.fov = LENS
  }

  function start(turntable) {
    const before = {
      govern: store.values.govern, iso: store.values.iso, cycle: store.values.cycle,
      eye: Float32Array.from(camera.eye), yaw: camera.yaw, pitch: camera.pitch, roll: camera.roll, fov: camera.fov,
      hold: camera.hold,
    }
    // a governor changing the source size mid-take would make the pixels swim
    store.set('govern', false)
    if (turntable) {
      store.set('iso', false)
      store.set('cycle', false)
      camera.hold = true
      camera.ortho = false
      orbit(0)
    }
    renderer.scale = store.values.res / 100
    renderer.render(0)

    // whole multiples of the live pixels keep them square
    const k = Math.ceil(1280 / canvas.width)
    const screen = document.createElement('canvas')
    screen.width = canvas.width * k & ~1
    screen.height = canvas.height * k & ~1
    const g = screen.getContext('2d')
    g.imageSmoothingEnabled = false
    g.drawImage(canvas, 0, 0, screen.width, screen.height)
    if (turntable) orbit(1 / FRAMES)

    // the turntable asks for each step round itself; a busy encoder may still drop some
    const stream = screen.captureStream(turntable ? 0 : 60)
    const video = stream.getVideoTracks()[0]
    for (const track of context.audioStream?.getAudioTracks() ?? []) stream.addTrack(track.clone())
    const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 16e6 })
    const chunks = []
    recorder.ondataavailable = e => chunks.push(e.data)

    const badge = el('div.rec')
    document.body.append(badge)

    recorder.onstop = () => {
      for (const track of stream.getTracks()) track.stop()
      save(new Blob(chunks, { type: mime }), fileName(context, `${turntable ? '-turntable' : ''}.${mime.includes('mp4') ? 'mp4' : 'webm'}`))
    }
    recorder.start(1000)
    const now = performance.now()
    take = {
      turntable, before, screen, g, recorder, badge, epoch: renderer.frame.time, began: now, seconds: -1,
      // Firefox asks for frames on the stream, the others on the track
      source: video.requestFrame ? video : stream,
      frame: 1, due: now + 1000 / FPS,      // the stream opened on frame 0
    }
    label(turntable ? 'turntable' : 'film', 'stop recording')
  }

  function stop() {
    if (!take) return
    const { turntable, before, recorder, badge } = take
    take = null
    // the encoder runs behind: stopping at once loses the last frames
    setTimeout(() => recorder.stop(), 250)
    badge.remove()
    store.set('govern', before.govern)
    if (turntable) {
      camera.eye.set(before.eye)
      camera.yaw = before.yaw
      camera.pitch = before.pitch
      camera.roll = before.roll
      camera.fov = before.fov
      camera.hold = before.hold
      store.set('iso', before.iso)
      store.set('cycle', before.cycle)
    }
    label('film')
    label('turntable')
  }

  return {
    get recording() { return take !== null },
    toggle(turntable) {
      if (take) stop()
      else start(turntable)
    },

    /** Runs straight after the render, so the canvas still holds the frame. */
    update(f) {
      if (!take) return
      const { turntable, screen, g, badge } = take
      const now = performance.now()
      // waves and drifting cloud cannot loop, so hold them; frozen rain would look worse
      if (turntable && f.air.rain === 0) f.time = take.epoch
      const seconds = (turntable ? take.frame / FPS : (now - take.began) / 1000) | 0
      if (seconds !== take.seconds) {
        take.seconds = seconds
        badge.textContent = `rec ${seconds / 60 | 0}:${String(seconds % 60).padStart(2, '0')}`
      }
      if (turntable && now < take.due) return
      g.drawImage(canvas, 0, 0, screen.width, screen.height)
      if (!turntable) return
      take.source.requestFrame()
      // a slow page takes longer over the turn rather than jumping ahead
      take.due = Math.max(take.due + 1000 / FPS, now)
      // frame FRAMES is frame 0 again, so stop before drawing it
      if (++take.frame === FRAMES) return stop()
      orbit(take.frame / FRAMES)
    },
  }
}
