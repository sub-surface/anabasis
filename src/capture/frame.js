// One photograph of the place, at any size, as a 2D canvas of our own.

import { viewMatrix } from '../math.js'
import { SIZE } from '../world/world.js'

const SAMPLES = 40
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5))

/** The largest size of the same shape that this GPU will render, margins included. */
export function fit(gl, width, height, margin = 0) {
  // the area cap matters too: past it browsers silently hand out a smaller drawing buffer
  const side = Math.min(8192, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), gl.getParameter(gl.MAX_TEXTURE_SIZE),
    ...gl.getParameter(gl.MAX_VIEWPORT_DIMS)) - 2 * margin
  const k = Math.min(1, side / width, side / height, Math.sqrt(32e6 / (width * height)))
  return [Math.floor(width * k), Math.floor(height * k)]
}

/** Distance to whatever is in the middle of the frame, land or sea. */
export function focusDistance({ camera, world }) {
  const { eye, yaw, pitch } = camera
  const dx = Math.sin(yaw) * Math.cos(pitch), dy = Math.sin(pitch), dz = Math.cos(yaw) * Math.cos(pitch)
  for (let t = 2; t < 1500; t += Math.max(0.5, t * 0.01)) {
    const x = eye[0] + dx * t, z = eye[2] + dz * t
    const inside = Math.abs(x) <= SIZE / 2 && Math.abs(z) <= SIZE / 2
    const ground = inside ? Math.max(world.groundAt(x, z), world.waterY) : world.waterY
    if (eye[1] + dy * t <= ground) return t
  }
  return 300                              // nothing but sky: focus on the middle distance
}

function still(renderer, width, height, snap) {
  const canvas = renderer.still(width, height, snap)
  // (an old display hands back a canvas at its own size: that is not a failure)
  const { drawingBufferWidth: w, drawingBufferHeight: h } = renderer.gl
  if (w !== canvas.width || h !== canvas.height) throw new Error(`this GPU cannot draw ${width} x ${height}`)
  return canvas
}

function blank(width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

/**
 * `dof` takes the picture through a lens. `oversample` draws it that many times
 * larger and scales down, which is all the antialiasing a plain frame needs.
 * The old displays get neither: their pixels and patterns are the picture.
 */
export async function photograph(context, width, height, { dof = false, oversample = 1 } = {}) {
  const { renderer, camera, store } = context
  const plain = store.values.display === 'screen'
  const lens = dof && plain && !camera.ortho       // parallel rays have no aperture
  let [w, h] = fit(renderer.gl, width, height)
  const out = blank(w, h)
  const paper = out.getContext('2d')
  if (lens) {
    paper.putImageData(await expose(context, w, h), 0, 0)
    return out
  }
  if (plain && oversample > 1) [w, h] = fit(renderer.gl, out.width * oversample, out.height * oversample)
  try {
    const frame = still(renderer, w, h)
    paper.imageSmoothingEnabled = frame.width > out.width       // enlarging keeps hard pixels
    paper.imageSmoothingQuality = 'high'
    paper.drawImage(frame, 0, 0, out.width, out.height)
  } finally {
    renderer.render(0)                    // or the oversized frame is what reaches the screen
  }
  return out
}

/**
 * Depth of field the way SGI did it, with an accumulation buffer: average many
 * frames, each seen from a different point on the lens, all agreeing on the focal
 * plane. Agreeing means an off-axis frustum, which we get by drawing a margin and
 * reading a window that moves against the eye. The window moves in whole pixels:
 * the rounding left over antialiases the edges, and the moving window walks each
 * pixel through the dither matrix, so the average comes out clean.
 */
async function expose(context, width, height) {
  const { renderer, camera, ui } = context
  const { gl, frame } = renderer
  const focus = focusDistance(context)
  // wide enough to see, narrow enough that the ground at your feet survives it
  const aperture = Math.min(focus * 0.006, 1.4)
  const perPixel = 2 * Math.tan(camera.fov / 2) / height
  const margin = Math.ceil(aperture / focus / perPixel) + 1
  const [w, h] = fit(gl, width, height, margin)
  const W = w + 2 * margin, H = h + 2 * margin

  const eye = Float32Array.from(camera.eye)
  const { yaw, pitch, roll, fov, hold } = camera
  const view = new Float32Array(16)
  viewMatrix(view, 0, 0, 0, yaw, pitch, roll)
  const sum = new Float32Array(w * h * 3)
  const pixels = new Uint8Array(w * h * 4)
  const epoch = frame.time

  camera.hold = true
  try {
    for (let i = 0; i < SAMPLES;) {
      ui.toast(`exposing ${Math.round(i / SAMPLES * 100)}%`, 8000)
      await new Promise(r => setTimeout(r))
      const live = frame.time, began = performance.now()
      frame.time = epoch                  // the sea must hold still for the whole exposure
      camera.fov = 2 * Math.atan(perPixel * H / 2)
      camera.yaw = yaw
      camera.pitch = pitch
      try {
        do {
          const r = aperture * Math.sqrt((i + 0.5) / SAMPLES), a = i * GOLDEN_ANGLE
          const dx = r * Math.cos(a), dy = r * Math.sin(a)
          // view rows 0 and 1 are the camera's right and up
          for (let k = 0; k < 3; k++) camera.eye[k] = eye[k] + view[k * 4] * dx + view[k * 4 + 1] * dy
          still(renderer, W, H, false)    // vertex snap through a moving lens is only blur
          gl.readPixels(margin - Math.round(dx / focus / perPixel), margin - Math.round(dy / focus / perPixel),
            w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
          for (let p = 0, q = 0; p < sum.length; p += 3, q += 4) {
            sum[p] += pixels[q]
            sum[p + 1] += pixels[q + 1]
            sum[p + 2] += pixels[q + 2]
          }
          i++
        } while (i < SAMPLES && performance.now() - began < 80)
      } finally {
        camera.eye.set(eye)
        camera.fov = fov
        frame.time = live
        renderer.render(0)
      }
    }
  } finally {
    camera.hold = hold
  }

  const image = new ImageData(w, h), data = image.data
  for (let y = 0; y < h; y++) {
    let p = (h - 1 - y) * w * 3           // GL counts rows from the bottom
    for (let q = y * w * 4, end = q + w * 4; q < end; q += 4, p += 3) {
      data[q] = sum[p] / SAMPLES
      data[q + 1] = sum[p + 1] / SAMPLES
      data[q + 2] = sum[p + 2] / SAMPLES
      data[q + 3] = 255
    }
  }
  return image
}
