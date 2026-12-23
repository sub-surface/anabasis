// The camera as terrain. The frames go to a canvas on this machine and nowhere else.

import { el } from '../ui/dom.js'
import { panel } from './panel.js'

const SIDE = 256
const EVERY = 83                      // ms, about twelve a second

const excuses = {
  NotAllowedError: 'the camera was refused',
  NotFoundError: 'there is no camera here',
  NotReadableError: 'the camera is busy elsewhere',
}

export function openTool({ ui, live, done }) {
  const video = el('video.tool-video', { muted: true, playsInline: true })
  const box = panel('live camera', done, video, el('div.tool-note', {}, 'nothing leaves this machine'))
  const button = document.getElementById('camera')
  const label = button.textContent
  button.textContent = 'stop camera'

  const canvas = new OffscreenCanvas(SIDE, SIDE)
  const ctx = canvas.getContext('2d')
  let stream = null, timer = 0, frames = 0, closed = false

  function frame() {
    const { videoWidth: w, videoHeight: h } = video
    if (!w) return
    const side = Math.min(w, h)
    // mirrored, so that leaning left moves the mountain left
    ctx.setTransform(-1, 0, 0, 1, SIDE, 0)
    ctx.drawImage(video, (w - side) / 2, (h - side) / 2, side, side, 0, 0, SIDE, SIDE)
    frames++
    live(canvas)
  }

  async function start() {
    if (!navigator.mediaDevices) throw new Error('insecure')
    stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 320 }, height: { ideal: 240 } } })
    // stopped before permission was even given
    if (closed) return release()
    stream.getTracks()[0].addEventListener('ended', done)
    video.srcObject = stream
    await video.play()
    if (!closed) timer = setInterval(frame, EVERY)
  }
  const release = () => stream?.getTracks().forEach(t => t.stop())

  start().catch(e => {
    if (closed) return
    ui.toast(excuses[e.name] ?? (e.message === 'insecure' ? 'a camera needs a secure page' : 'the camera would not start'), 5000)
    done()
  })

  return {
    result: () => frames ? canvas : null,
    close() {
      closed = true
      clearInterval(timer)
      release()
      video.srcObject = null
      button.textContent = label
      box.remove()
    },
  }
}
