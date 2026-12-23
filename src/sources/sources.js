// Where pictures come from, and how a world travels.
//
// Every picture, whatever its door, ends in `show`. A picture of your own goes in
// the permalink as `w` (the picture itself, see codec.js); a found one goes by
// name; the painting goes without saying.

import './sources.css'
import { decode, encode, seedOf } from './codec.js'
import { memory } from './memory.js'
import { taken } from '../ui/dom.js'

const PAINTING = './default-source.webp'
const KEEP = 1024                     // longest side of anything we hold on to

const FOUND = [
  ['fingerprint', 'a thumb, misread'],
  ['page', 'a page nobody read'],
  ['face', 'somebody, probably'],
  ['radar', 'radar, no contacts'],
  ['circuit', 'a board, switched off'],
  ['voice', 'one word, spoken'],
  ['testcard', 'please stand by'],
  ['lamp', 'static under a lamp'],
]

export const params = [
  { id: 'write', tab: 'world', group: 'sources', type: 'action', label: 'write a word', hint: 'a word becomes a mountain range' },
  { id: 'draw', tab: 'world', group: 'sources', type: 'action', label: 'draw the land', hint: 'light raises, dark lowers' },
  { id: 'camera', tab: 'world', group: 'sources', type: 'action', label: 'live camera', hint: 'your camera as terrain. nothing leaves this machine' },
  { id: 'found', tab: 'world', group: 'sources', type: 'select', label: 'found images', value: 'painting', local: true,
    options: [['painting', 'the painting'], ...FOUND, ['yours', 'yours']] },
  { id: 'forget', tab: 'world', group: 'sources', type: 'action', label: 'forget the picture', hint: 'clear the remembered picture and go back to the painting' },
]

// loaded on first use; most visits never need them
const TOOLS = {
  write: () => import('./word.js'),
  draw: () => import('./draw.js'),
  camera: () => import('./camera.js'),
}

export function createSources({ world, store, ui }) {
  const file = document.getElementById('file')
  let asked = 0               // counts choices, so that slow ones can tell they are stale
  let origin = 'painting'     // 'painting' | 'found' | 'yours'
  let link = null             // `w` for the picture shown, made when first needed
  let tool = null, toolName = null
  let naming = false          // true while we move the select ourselves

  function show(image, from, { code = null, seed = code } = {}) {
    origin = from
    link = code
    if (from !== 'found') select(from)
    // whatever travels must grow the same trees at the other end, so it is seeded
    // by what travels: the code, or the name (canvases differ between browsers)
    world.feed(image, image.width, image.height, seed ? { seed: seedOf(seed) } : {})
  }

  /** Move the select without it counting as a choice. */
  function select(name) {
    naming = true
    store.set('found', name)
    naming = false
  }

  /** The address described the old world; left there, a reload would bring it back. */
  const moveOn = () => { if (location.hash) history.replaceState(null, '', location.pathname + location.search) }

  /** A picture of the user's own, finished: show it, and remember it. */
  function settle(image, keepTool = false) {
    const mine = ++asked
    if (!keepTool) stopTool()
    const code = encode(square(image, 384), 384)
    show(image, 'yours', { code })
    moveOn()
    const copy = shrink(image)
    copy.convertToBlob({ type: 'image/webp', quality: 0.9 })
      .then(blob => { if (mine === asked) memory.put({ blob, code }) })
      .catch(() => {})
  }

  /**
   * A frame of something still changing: no erosion, nothing remembered. False if
   * the worker is still on the last one, because only the newest answer counts.
   */
  function live(image) {
    if (world.busy) return false
    moveOn()
    origin = 'yours'
    link = null
    select('yours')
    world.feed(image, image.width, image.height, { live: true })
    return true
  }

  async function painting() {
    const mine = ++asked
    try {
      const image = await load(await (await fetch(PAINTING)).blob())
      if (mine === asked) show(image, 'painting')
      image.close()
    } catch {
      ui.toast('the painting did not arrive')
    }
  }

  async function found(name) {
    const mine = ++asked
    const { draw } = await import('./found.js')
    if (mine !== asked) return
    show(draw(name), 'found', { seed: name })
  }

  async function open(blob) {
    const mine = ++asked
    try {
      if (blob.type && !blob.type.startsWith('image/')) throw new Error('not a picture')
      const image = await load(blob)
      if (mine === asked) settle(image)
      image.close()
    } catch {
      ui.toast('could not read that as a picture')
      if (!world.tintVersion) painting()
    }
  }

  async function fetchPicture(url) {
    const mine = ++asked
    ui.toast('fetching the picture')
    let blob
    try {
      const response = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(20000) })
      if (!response.ok) throw new Error(response.statusText)
      blob = await response.blob()
    } catch {
      return ui.toast('that site will not hand the picture over. save it, then drop the file', 6000)
    }
    if (mine !== asked) return
    if (!blob.type.startsWith('image/')) return ui.toast('that address is a page, not a picture')
    open(blob)
  }

  /** Whatever a drop or a paste carried, if it is a picture or the address of one. */
  function accept(data) {
    const dropped = data.files[0]
    if (dropped) return open(dropped)
    const text = (data.getData('text/uri-list') || data.getData('text/plain'))
      .split('\n').map(s => s.trim()).find(s => s && !s.startsWith('#'))
    if (!text) return
    if (/^(https?:\/\/|data:image\/)\S+$/i.test(text)) return fetchPicture(text)
    ui.toast('that is not a picture')
  }

  // --- tools: the word, the brush, the camera. one at a time ---

  function stopTool() {
    tool?.close()
    tool = toolName = null
  }

  /** Put the tool away, keeping what it made. */
  function finishTool() {
    const result = tool?.result()
    stopTool()
    if (result) settle(result)
  }

  async function toggle(name) {
    const again = toolName === name
    finishTool()
    if (again) return
    toolName = name
    const mine = asked
    const { openTool } = await TOOLS[name]()
    // something else was chosen while the code was on its way
    if (mine !== asked || toolName !== name || tool) return
    document.getElementById('hint').hidden = true
    tool = openTool({ world, ui, live, settle: image => settle(image, true), done: finishTool })
  }
  for (const name of Object.keys(TOOLS)) store.def(name).run = () => toggle(name)

  // --- the doors ---

  file.addEventListener('change', () => {
    if (file.files[0]) open(file.files[0])
    file.value = ''                   // so the same file can be chosen twice
  })
  document.getElementById('hint').addEventListener('click', () => file.click())

  const frame = document.body.appendChild(document.createElement('div'))
  frame.className = 'drop-frame'
  frame.hidden = true
  let depth = 0                       // enter and leave fire for every element crossed
  const carries = e => e.dataTransfer.types.some(t => t === 'Files' || t === 'text/uri-list')
  addEventListener('dragenter', e => { if (carries(e)) { depth++; frame.hidden = false } })
  addEventListener('dragleave', e => { if (carries(e) && --depth <= 0) { depth = 0; frame.hidden = true } })
  addEventListener('dragend', () => { depth = 0; frame.hidden = true })
  addEventListener('dragover', e => e.preventDefault())
  addEventListener('drop', e => {
    e.preventDefault()
    depth = 0
    frame.hidden = true
    accept(e.dataTransfer)
  })
  addEventListener('paste', e => {
    if (taken(e)) return
    e.preventDefault()
    accept(e.clipboardData)
  })
  addEventListener('pagehide', stopTool)

  // --- travelling and remembering ---

  /** The painting or a found image, by name. */
  function pick(name) {
    stopTool()
    if (name === 'painting') painting()
    else found(name)
  }
  store.on('found', name => {
    if (naming || name === 'yours') return
    moveOn()
    if (name === 'painting') memory.clear()
    else memory.put({ found: name })
    pick(name)
  })
  const yours = document.querySelector('#found option[value=yours]')
  yours.disabled = yours.hidden = true    // it only ever reports, it cannot be chosen

  store.def('forget').run = () => {
    stopTool()
    moveOn()
    memory.clear()
    painting()
    ui.toast('the machine forgets')
  }

  store.extra('w',
    () => origin === 'yours' ? (link ??= encode(world.tint.data, world.tint.width)) : null,
    code => {
      if (code === link) return           // hashchange applies the whole link again
      const picture = decode(code)
      if (!picture) return ui.toast('the picture in that link is damaged')
      asked++
      stopTool()
      const canvas = new OffscreenCanvas(picture.side, picture.side)
      canvas.getContext('2d').putImageData(new ImageData(picture.rgba, picture.side), 0, 0)
      show(canvas, 'yours', { code })
      sharpen(code)
    })
  store.extra('found',
    () => origin === 'found' ? store.values.found : null,
    name => {
      // the link is being read: the same choice, but the address stays
      if (name === 'yours' || !store.def('found').options.some(([o]) => o === name)) return
      if (origin === 'found' && store.values.found === name) return
      select(name)
      pick(name)
    })

  /** Reloading your own link: you still have the picture the code was made from. */
  async function sharpen(code) {
    const mine = asked
    const record = await memory.get()
    if (record?.code !== code) return
    const image = await load(record.blob)
    if (mine === asked && link === code) show(image, 'yours', { code })
    image.close()
  }

  async function recall() {
    if (asked) return                     // the link got there first
    // a link says everything about its world, down to meaning the painting by silence
    const record = location.hash.length > 1 ? null : await memory.get()
    if (asked || origin !== 'painting') return   // an impatient user did, meanwhile
    if (record?.found) return store.set('found', record.found)
    if (!record?.blob) return painting()
    try {
      const image = await load(record.blob)
      if (!asked && origin === 'painting') show(image, 'yours', { code: record.code })
      image.close()
    } catch {
      painting()
    }
  }
  // after the caller has applied the link, which outranks anything remembered
  queueMicrotask(recall)

  return { choose: () => file.click() }
}

/**
 * Decode a picture at no more than KEEP pixels a side, upright. The element is only
 * asked for its size; createImageBitmap does the heavy work off the main thread.
 */
async function load(blob) {
  const url = URL.createObjectURL(blob)
  try {
    const probe = new Image()
    await new Promise((ok, fail) => {
      probe.onload = ok
      probe.onerror = fail
      probe.src = url
    })
    const k = Math.min(1, KEEP / Math.max(probe.naturalWidth, probe.naturalHeight))
    return await createImageBitmap(blob, {
      imageOrientation: 'from-image',
      resizeWidth: Math.max(1, Math.round(probe.naturalWidth * k)),
      resizeHeight: Math.max(1, Math.round(probe.naturalHeight * k)),
      resizeQuality: 'high',
    })
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** The centre square, as world.feed will crop it, as RGBA bytes. */
function square(image, size) {
  const ctx = new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true })
  const side = Math.min(image.width, image.height)
  ctx.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, size, size)
  return ctx.getImageData(0, 0, size, size).data
}

/** A copy no larger than KEEP. Taken at once: the original may be closed or redrawn. */
function shrink(image) {
  const k = Math.min(1, KEEP / Math.max(image.width, image.height))
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(image.width * k)), Math.max(1, Math.round(image.height * k)))
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas
}
