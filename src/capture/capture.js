// Taking things home from the place.
// Only the wiring lives here; each exporter is fetched the first time it is asked for.

import { save } from '../ui/dom.js'

export const params = [
  { id: 'cap', tab: 'capture', type: 'range', label: 'capture resolution', min: 25, max: 300, value: 100, format: v => `${Math.round(v)}%`, local: true },
  { id: 'dof', tab: 'capture', type: 'toggle', label: 'depth of field', value: false },
  { id: 'mmExport', tab: 'capture', type: 'toggle', label: 'minimap in export', value: false, legacy: true },
  { id: 'wm', tab: 'capture', type: 'toggle', label: 'watermark export', value: false },
  { id: 'shot', tab: 'capture', type: 'action', label: 'capture frame', key: 'KeyF' },
  { id: 'print', tab: 'capture', type: 'action', label: 'make a print' },
  { id: 'film', tab: 'capture', type: 'action', label: 'record film', key: 'KeyR' },
  { id: 'turntable', tab: 'capture', type: 'action', label: 'record turntable' },
  { id: 'stl', tab: 'capture', group: 'objects', type: 'action', label: 'export for 3d printing' },
  { id: 'heightmap', tab: 'capture', group: 'objects', type: 'action', label: 'export heightmap' },
]

const FILMS = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']

export function createCapture(context) {
  const { store, world, ui } = context
  let busy = false, film = null

  // one job at a time: they all borrow the same canvas and camera
  function action(id, job) {
    store.def(id).run = async () => {
      if (busy) return
      if (film?.recording && id !== 'film' && id !== 'turntable') return ui.toast('stop recording first')
      busy = true
      try {
        await job()
      } catch (e) {
        console.error(e)
        ui.toast(`that did not work: ${e.message}`, 5000)
      } finally {
        busy = false
      }
    }
  }

  action('shot', async () => save(...await (await import('./still.js')).takeStill(context)))
  action('print', async () => save(...await (await import('./print.js')).makePrint(context)))
  action('stl', async () => {
    const [{ stl }, { fileName }] = await Promise.all([import('./stl.js'), import('./name.js')])
    save(new Blob([stl(world.field, world.scale, world.waterY)], { type: 'model/stl' }), fileName(context, '-terrain.stl'))
  })
  action('heightmap', async () => {
    const [{ heightmap }, { fileName }] = await Promise.all([import('./heightmap.js'), import('./name.js')])
    save(await heightmap(world.field), fileName(context, '-heightmap.png'))
  })

  const mime = globalThis.MediaRecorder && HTMLCanvasElement.prototype.captureStream &&
    FILMS.find(t => MediaRecorder.isTypeSupported(t))
  for (const id of ['film', 'turntable']) {
    if (!mime) {
      document.getElementById(id)?.remove()
      continue
    }
    action(id, async () => {
      film ??= (await import('./film.js')).createFilm(context, mime)
      film.toggle(id === 'turntable')
    })
  }

  return { update: f => film?.update(f) }
}
