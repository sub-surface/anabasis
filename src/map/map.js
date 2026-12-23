// The survey of a place that was never anywhere: after Fontcuberta, who fed
// paintings to software built to read maps, here is the map, going back the other
// way. This file is the part that touches the page; the reading of the ground is
// in places.js, contours.js and sheet.js, which do not, and which arrive later.

import './map.css'
import { SIZE } from '../world/world.js'
import { SIDE } from '../world/heightfield.js'
import { el, save } from '../ui/dom.js'
import { fileName } from '../capture/name.js'

export const params = [
  { id: 'mm', tab: 'view', type: 'toggle', label: 'minimap', value: true, key: 'KeyM' },
  { id: 'sheet', tab: 'view', type: 'toggle', label: 'survey sheet', value: false, key: 'KeyG', local: true },
]

const RASTER = 512
const TRACK = 1024                 // points kept
const STRIDE = 4                   // world units between them
// how near, on the ground, is "having arrived"
const REACH = { summit: 45, pass: 40, bay: 60, headland: 50, lake: 55, island: 75, plain: 60 }
const QUIET = 7000                 // ms between two names
const REST = 1200                  // ms between two surveys: a live picture never settles for long

let findPlaces, worldName, survey, relief, layout, arrow, INK, paint, svg
let atlas
const unpack = () => atlas ??= import('./atlas.js').then(m => {
  ({ findPlaces, worldName, survey, relief, layout, arrow, INK, paint, svg } = m)
})

const idle = globalThis.requestIdleCallback ?? (fn => setTimeout(fn, 1))
const canvas = (width = 1, height = 1) => el('canvas', { width, height })

export function createMap(context) {
  const { store, world, camera, ui } = context
  const { values: v } = store
  const places = []
  context.places = places

  context.title = ''               // for whoever wants to caption the place
  let chart = null, seed = null, pending = false, surveyed = false
  let callAfter = 0, surveyAt = 0
  const visited = new Set()

  // --- the walked line, a ring of (x, z); NaN marks a jump ---
  const track = new Float32Array(TRACK * 2)
  let head = 0, count = 0, lastX = NaN, lastZ = NaN, walked = 0

  function push(x, z) {
    track[head * 2] = x
    track[head * 2 + 1] = z
    head = (head + 1) % TRACK
    if (count < TRACK) count++
    walked++
  }

  // --- minimap: the picture, the ground as surveyed, and where you are ---
  const mini = document.getElementById('minimap')
  const picture = mini.querySelector('canvas')
  const ground = canvas(384, 384)
  ground.className = 'map-ground'
  const wedge = el('b')
  const layer = el('div.map-you', {}, wedge)
  mini.replaceChildren(picture, ground, layer)
  mini.title = 'survey sheet (G)'
  let miniX = NaN, miniY = NaN, miniTurn = NaN

  function drawGround() {
    const data = read()
    const g = ground.getContext('2d')
    g.drawImage(tints(data), 0, 0, ground.width, ground.height)
    const k = ground.width / (data.n - 1)
    const stroke = (lines, style, width) => {
      g.strokeStyle = style
      g.lineWidth = width
      g.beginPath()
      for (const l of lines) {
        g.moveTo(l[0] * k, l[1] * k)
        for (let i = 2; i < l.length; i += 2) g.lineTo(l[i] * k, l[i + 1] * k)
      }
      g.stroke()
    }
    for (const level of data.levels) if (level.index || data.levels.length < 8) stroke(level.lines, INK.brown, 1.2)
    stroke(data.coast, INK.coast, 2)
  }

  mini.addEventListener('click', () => store.set('sheet', true))

  // --- the survey itself, out of the way of the frame ---
  const read = () => chart ??= survey(world.field, SIDE, v.water / 100, world.scale)

  function tints(data) {
    if (!data.tints) {
      data.tints = canvas(RASTER, RASTER)
      data.tints.getContext('2d').putImageData(new ImageData(relief(data, RASTER), RASTER, RASTER), 0, 0)
    }
    return data.tints
  }

  function resurvey() {
    surveyed = true
    surveyAt = performance.now()
    chart = null
    // filled in place: others may hold the array
    places.length = 0
    places.push(...findPlaces(world.field, SIDE, v.water / 100, world.seed, world.scale))
    context.title = worldName(world.seed)
    read()
    // tinting is the dear part and nobody is waiting on it: another slice
    if (v.sheet) draw()
    else idle(drawGround, { timeout: 2000 })
  }

  // one pending survey at a time; a slider being dragged must not starve it
  function queue() {
    if (pending) return
    pending = true
    setTimeout(() => idle(async () => {
      await unpack()
      pending = false
      if (world.settled) resurvey()      // if not, 'settled' will ask again
    }, { timeout: 800 }), Math.max(180, surveyAt + REST - performance.now()))
  }
  world.on('settled', queue)
  store.on(['water', 'relief'], queue)

  world.on('source', () => {
    picture.width = world.picture.width
    picture.height = world.picture.height
    picture.getContext('2d').drawImage(world.picture, 0, 0)
    // the land is the picture's central square
    const { width: w, height: h } = picture, side = Math.min(w, h)
    ground.style.left = `${(w - side) / 2 / w * 100}%`
    ground.style.top = `${(h - side) / 2 / h * 100}%`
    ground.style.width = `${side / w * 100}%`
    ground.style.height = `${side / h * 100}%`
    miniX = NaN
    if (world.seed === seed) return       // the same country, seen again
    seed = world.seed
    context.title = ''
    places.length = 0
    visited.clear()
    head = count = 0
    lastX = NaN
    walked++
  })

  // --- the sheet ---
  const page = canvas(), trail = canvas()
  const here = el('i.sheet-here')
  const hereLayer = el('div.map-you', {}, here)
  const paper = el('div.sheet-paper', {}, page, trail, hereLayer)
  const button = (label, onclick) => el('button', { type: 'button', textContent: label, onclick })
  // the toast is under the sheet, so the button itself answers
  const say = (b, text) => {
    const label = b.dataset.label ??= b.textContent
    b.textContent = text
    setTimeout(() => { b.textContent = label }, 1600)
  }
  const tools = el('div.sheet-tools', {}, button('save svg', saveSvg), button('save png', savePng), button('close', () => store.set('sheet', false)))
  const overlay = el('div.sheet', { hidden: true, role: 'dialog', ariaLabel: 'survey sheet' }, paper, tools)
  document.body.append(overlay)
  let sheet = null, drawnWalk = -1

  const portrait = () => innerWidth < innerHeight
  const compose = () => layout({
    chart: read(), places, title: context.title, portrait: portrait(),
    date: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }),
  })

  function draw() {
    sheet = compose()
    const fit = Math.min((innerWidth - 20) / sheet.width, (innerHeight - 66) / sheet.height)
    const ratio = Math.min(devicePixelRatio || 1, 2)
    paper.style.width = `${sheet.width * fit}px`
    paper.style.height = `${sheet.height * fit}px`
    for (const c of [page, trail]) {
      c.width = Math.round(sheet.width * fit * ratio)
      c.height = Math.round(sheet.height * fit * ratio)
    }
    const g = page.getContext('2d')
    g.scale(page.width / sheet.width, page.height / sheet.height)
    paint(g, sheet, tints(read()))
    drawGround()
    drawnWalk = -1
    hereX = NaN
  }

  const DASH = [6, 4], SOLID = []

  function drawTrail() {
    const { map, width, height } = sheet
    const g = trail.getContext('2d')
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.clearRect(0, 0, trail.width, trail.height)
    g.scale(trail.width / width, trail.height / height)
    g.strokeStyle = INK.red
    g.lineWidth = 2
    g.setLineDash(DASH)
    g.beginPath()
    let down = false
    for (let i = 0; i < count; i++) {
      const j = (head - count + i + TRACK) % TRACK
      const x = track[j * 2]
      if (x !== x) { down = false; continue }          // NaN: a jump
      const px = map.x + (x / SIZE + 0.5) * map.size, py = map.y + (track[j * 2 + 1] / SIZE + 0.5) * map.size
      if (down) g.lineTo(px, py)
      else g.moveTo(px, py)
      down = true
    }
    g.stroke()
    g.setLineDash(SOLID)
  }

  /** The track as display-list paths, for the printed sheet. */
  function trackPaths({ map }) {
    const runs = []
    let run = []
    for (let i = 0; i < count; i++) {
      const j = (head - count + i + TRACK) % TRACK
      const x = track[j * 2], z = track[j * 2 + 1]
      if (Number.isNaN(x)) {
        run = []
        continue
      }
      if (!run.length) runs.push(run)
      run.push(map.x + (x / SIZE + 0.5) * map.size, map.y + (z / SIZE + 0.5) * map.size)
    }
    return { t: 'path', lines: runs.filter(r => r.length > 2), stroke: INK.red, width: 2, dash: [6, 4] }
  }

  const onMap = a => Math.min(1, Math.max(0, a / SIZE + 0.5))
  let hereX = NaN, hereZ = NaN, hereYaw = NaN

  function live() {
    if (!sheet) return
    if (drawnWalk !== walked) {
      drawnWalk = walked
      drawTrail()
    }
    const x = camera.eye[0], z = camera.eye[2], yaw = camera.yaw
    if (Math.abs(x - hereX) < 0.3 && Math.abs(z - hereZ) < 0.3 && Math.abs(yaw - hereYaw) < 0.01) return
    hereX = x
    hereZ = z
    hereYaw = yaw
    const { map, width, height } = sheet
    hereLayer.style.transform = `translate(${(map.x + onMap(x) * map.size) / width * 100}%, ${(map.y + onMap(z) * map.size) / height * 100}%)`
    here.style.transform = `rotate(${Math.PI - yaw}rad)`
  }

  /** The sheet as it stands, with the walk and where you are on it. */
  function printed() {
    const out = compose()
    const { map } = out
    const you = arrow(map.x + onMap(camera.eye[0]) * map.size, map.y + onMap(camera.eye[2]) * map.size, camera.yaw)
    out.items.push(trackPaths(out), { t: 'path', lines: [you], stroke: INK.paper, width: 1.5, fill: INK.red })
    return out
  }

  function saveSvg(e) {
    const doc = svg(printed(), tints(read()).toDataURL('image/png'), context.title)
    save(new Blob([doc], { type: 'image/svg+xml' }), fileName(context, '-sheet.svg'))
    say(e.target, 'saved')
  }

  function savePng({ target }) {
    const out = printed()
    const c = canvas(out.width * 2, out.height * 2)
    const g = c.getContext('2d')
    g.scale(2, 2)
    paint(g, out, tints(read()))
    c.toBlob(blob => {
      if (!blob) return say(target, 'would not print')
      save(blob, fileName(context, '-sheet.png'))
      say(target, 'saved')
    })
  }

  overlay.addEventListener('click', e => { if (!tools.contains(e.target)) store.set('sheet', false) })
  addEventListener('keydown', e => { if (e.code === 'Escape' && v.sheet) store.set('sheet', false) })
  addEventListener('resize', () => { if (v.sheet && sheet) draw() })
  store.on('sheet', async on => {
    overlay.hidden = !on
    if (!on) return
    await unpack()
    if (!v.sheet) return
    // asked for before the idle survey got round to it
    if (!surveyed || (world.settled && !places.length)) resurvey()
    else draw()
  })
  store.on('mm', on => { mini.hidden = !on }, true)

  // --- a name, the first time you come to it ---
  const callName = el('b'), callNote = el('small')
  const call = el('div.map-call', { ariaLive: 'polite' }, callName, callNote)
  document.getElementById('ui').append(call)

  function announce(x, z) {
    const now = performance.now()
    if (now < callAfter || v.sheet || v.iso || ui.hidden) return
    for (let i = 0; i < places.length; i++) {
      const p = places[i]
      const dx = p.x - x, dz = p.z - z, reach = REACH[p.kind]
      if (dx * dx + dz * dz > reach * reach || visited.has(p.name)) continue
      visited.add(p.name)
      callAfter = now + QUIET
      callName.textContent = p.name
      callNote.textContent = p.kind === 'bay' || p.kind === 'lake' ? p.kind : `${p.kind}, ${Math.round(p.altitude)} m`
      call.classList.remove('show')
      void call.offsetWidth                 // restart the animation
      call.classList.add('show')
      return
    }
  }

  return {
    places,
    update() {
      const x = camera.eye[0], z = camera.eye[2]
      // the diorama view stands outside the world: it has walked nowhere
      if (!v.iso && x > -SIZE / 2 && x < SIZE / 2 && z > -SIZE / 2 && z < SIZE / 2) {
        const dx = x - lastX, dz = z - lastZ, d = dx * dx + dz * dz
        if (!(d < STRIDE * STRIDE)) {
          if (d > 1600) push(NaN, NaN)
          push(x, z)
          lastX = x
          lastZ = z
        }
        announce(x, z)
      }
      if (v.sheet) live()
      if (!v.mm) return
      const w = picture.width, h = picture.height, side = w < h ? w : h
      const px = Math.round((onMap(x) - 0.5) * side / w * 1000 + 500) / 10
      const py = Math.round((onMap(z) - 0.5) * side / h * 1000 + 500) / 10
      const turn = Math.round((Math.PI - camera.yaw) * 50) / 50
      if (px !== miniX || py !== miniY) {
        miniX = px
        miniY = py
        layer.style.transform = `translate(${px}%, ${py}%)`
      }
      if (turn !== miniTurn) {
        miniTurn = turn
        wedge.style.transform = `rotate(${turn}rad)`
      }
    },
  }
}
