// ANABASIS - landscapes without memory.
// Feed the machine a picture; it forgets the picture and hallucinates the only kind
// of world it knows. After Joan Fontcuberta's Orogenesis.

import './ui/style.css'
import { createStore } from './params.js'
import { rows } from './controls.js'
import { weathers } from './render/atmosphere.js'
import { createWorld } from './world/world.js'
import { createCamera } from './camera.js'
import { createRenderer } from './render/renderer.js'
import { createGovernor } from './governor.js'
import { createStats } from './ui/stats.js'
import { createUI } from './ui/ui.js'
import { createMarch } from './march/march.js'
import { createMap } from './map/map.js'
import { createAudio } from './audio/audio.js'
import { createCapture } from './capture/capture.js'
import { createSources } from './sources/sources.js'

function boot() {
  const canvas = document.getElementById('scene')
  const store = createStore(rows)
  const ui = createUI(store)
  const world = createWorld(store)
  const camera = createCamera(canvas, store, world)
  const renderer = createRenderer(canvas, store, world, camera)
  const governor = createGovernor(store)
  const stats = createStats(renderer, store)

  // weather moves the fog slider; after that the slider is yours again
  store.on('weather', w => store.set('fog', weathers[w].fog))

  const context = { canvas, store, world, camera, renderer, ui, air: renderer.air }
  const features = [createMarch, createMap, createAudio, createCapture, createSources].map(f => f(context))
  const sources = features.at(-1)

  document.getElementById('import').addEventListener('click', () => sources.choose())
  document.getElementById('random').addEventListener('click', () => store.randomise())
  document.getElementById('share').addEventListener('click', async () => {
    const link = `${location.origin}${location.pathname}#${store.serialise()}`
    history.replaceState(null, '', link)
    try {
      await navigator.clipboard.writeText(link)
      ui.toast('link copied')
    } catch {
      ui.toast('the link is in the address bar')
    }
  })
  const restore = () => store.deserialise(location.hash)
  restore()
  addEventListener('hashchange', restore)

  // a lost context takes every texture with it; starting over is the honest repair
  canvas.addEventListener('webglcontextlost', e => e.preventDefault())
  canvas.addEventListener('webglcontextrestored', () => location.reload())

  let last = performance.now()
  requestAnimationFrame(function tick(now) {
    requestAnimationFrame(tick)
    const elapsed = (now - last) / 1000
    last = now
    const dt = Math.min(Math.max(elapsed, 0), 0.05)
    renderer.scale = governor.next(elapsed)
    renderer.reflections = governor.reflections
    const start = performance.now()
    world.update(Math.min(elapsed, 0.25))    // easing is stable at any step, so never let it lag
    camera.update(dt)
    stats.begin()
    renderer.render(dt)
    stats.end(performance.now() - start, elapsed)
    for (const feature of features) feature.update?.(renderer.frame)
  })

  // for the console, the tests and the benchmark
  window.anabasis = context
}

try {
  boot()
} catch (e) {
  document.getElementById('fatal').textContent = e.message
  document.getElementById('fatal').hidden = false
  throw e
}
