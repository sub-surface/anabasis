// What the place sounds like. Only the switch lives here; the synthesiser is
// fetched the first time somebody turns sound on, so silence costs nothing.

export const params = [
  { id: 'sound', tab: 'sound', type: 'toggle', label: 'sound', value: false, local: true, key: 'KeyN' },
  { id: 'volume', tab: 'sound', type: 'range', label: 'volume', min: 0, max: 100, value: 70, local: true },
  { id: 'voice', tab: 'sound', type: 'range', label: 'voice of the picture', min: 0, max: 100, value: 50, hint: 'how loud the picture speaks over the weather' },
]

export function createAudio(context) {
  const { store, ui } = context
  const { values: v } = store
  let ctx, synth, loading, sleep

  function apply() {
    const on = v.sound && !document.hidden
    clearTimeout(sleep)
    synth?.level(on ? (v.volume / 100) ** 2 : 0)
    // let the fade finish before stopping the clock, or it clicks
    if (!on) {
      sleep = setTimeout(() => ctx?.suspend(), 800)
      return
    }
    // browsers want a gesture first; wake() below is waiting for one
    if (navigator.userActivation?.hasBeenActive === false) return
    ctx ??= new AudioContext()
    ctx.resume()
    loading ??= import('./synth.js').then(m => {
      synth = m.createSynth(ctx, context)
      apply()
    }).catch(e => {
      loading = null
      ui.toast('no sound: ' + e.message)
    })
  }

  // a permalink can ask for sound before anyone has touched the page
  const wake = () => { if (v.sound && ctx?.state !== 'running') apply() }
  addEventListener('pointerup', wake)
  addEventListener('keydown', wake)
  document.addEventListener('visibilitychange', apply)
  store.on(['sound', 'volume'], apply)

  Object.defineProperty(context, 'audioStream', { get: () => v.sound ? synth?.stream : undefined })

  return { update() { if (v.sound) synth?.update() } }
}
