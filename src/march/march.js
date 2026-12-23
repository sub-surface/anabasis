// The march inland: its controls, its itinerary, and what is said at the top.
// The walking itself is camera.js, which leans on the other files here.

import './march.css'
import { itinerary } from './itinerary.js'
import { EYE } from './body.js'
import { el, taken } from '../ui/dom.js'

export const params = [
  { id: 'walk', tab: 'view', type: 'toggle', label: 'on foot', value: false, key: 'KeyV' },
  // no `key`: Space is the march only in the air, and jumps on foot
  { id: 'march', tab: 'view', type: 'toggle', label: 'march inland', value: false, hint: 'Space, when flying' },
  { id: 'home', tab: 'view', type: 'action', label: 'return to the shore', key: 'KeyB' },
  { id: 'itinerary', tab: 'view', type: 'toggle', label: 'itinerary', value: true },
]

export function createMarch({ store, world, camera, ui }) {
  const { values: v } = store
  store.def('home').run = () => camera.home()

  addEventListener('keydown', e => {
    if (e.code !== 'Space' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || v.walk || taken(e)) return
    e.preventDefault()
    store.toggle('march')
    ui.toast(`march inland ${v.march ? 'on' : 'off'}`, 1200)
  })
  document.getElementById('keymap').append(
    el('dt', {}, 'Space'), el('dd', {}, 'march inland; jump, on foot'))

  const readout = el('div', { id: 'readout', hidden: true })
  const caption = el('div', { id: 'thalatta' },
    el('p', {}, 'thalatta! thalatta!'),
    el('small', {}, 'the sea! the sea! (iv.7)'))
  caption.setAttribute('role', 'status')
  document.getElementById('ui').append(readout, caption)

  let hint = document.getElementById('hint')
  let due = 0, shown = '', hailed = false, timer = 0
  const hail = on => {
    clearTimeout(timer)
    caption.classList.toggle('show', on)
    if (on) timer = setTimeout(hail, 9000, false)
  }
  store.on('march', () => { hailed = false; hail(false) })

  return {
    update(f) {
      if (camera.arrived && !hailed) {
        hailed = true
        hail(true)
      }
      due -= f.dt
      if (due > 0) return
      due = 0.25
      const on = v.itinerary && !v.iso && (v.walk || v.march)
      if (readout.hidden === on) readout.hidden = !on
      if (!on) return
      // the first-visit hint sits where the itinerary goes, and has done its work
      if (hint) { hint.hidden = true; hint = null }
      const { eye } = camera
      // where the feet are, mid-jump or afloat included
      const feet = eye[1] - EYE
      const text = itinerary(Math.max(0, feet - world.waterY), camera.yaw, camera.travelled)
      if (text !== shown) readout.textContent = shown = text
    },
  }
}
