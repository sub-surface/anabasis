// Turn every knob to every stop and listen for complaints.
//
//   node tools/smoke.mjs <url>
//
// Exits 1 if the page logs a single error or warning, if any combination leaves the
// screen blank, if an export does not land on disk, if an old link stops opening, or if
// switching everything back and forth leaks GPU objects.

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { launch } from './chrome.mjs'

const url = process.argv[2]
let failures = 0
const check = (ok, what) => {
  if (!ok) failures++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
}

const page = await launch({ width: 640, height: 360 })
const settled = () => page.waitFor('window.anabasis?.world.settled', 90000)
/** Complaints since the last time we asked. */
const complaints = () => page.errors.splice(0)
const clean = what => {
  const e = complaints()
  check(!e.length, what + (e.length ? `\n     ${[...new Set(e)].slice(0, 5).join('\n     ')}` : ''))
}

/** Render a few frames, then say how much the picture varies: 0 is a blank screen. */
const variety = () => page.eval(async () => {
  for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame)
  const w = 160, h = 90, c = anabasis.renderer.still(w, h)
  const probe = new OffscreenCanvas(w, h).getContext('2d')
  probe.drawImage(c, 0, 0, w, h)
  const d = probe.getImageData(0, 0, w, h).data
  let sum = 0, squares = 0
  for (let i = 1; i < d.length; i += 4) { sum += d[i]; squares += d[i] * d[i] }
  const n = d.length / 4
  return Math.sqrt(squares / n - (sum / n) ** 2)
})
const set = (id, v) => page.eval((id, v) => anabasis.store.set(id, v), id, v)

await page.goto(url)
await settled()
clean('loads quietly')

const rows = await page.eval(() => anabasis.store.rows.map(({ id, type, min, max, options, value, tab }) =>
  ({ id, type, min, max, value, tab, options: options?.map(o => o[0]) })))
check(rows.every(r => r.type === 'action' || r.tab), 'every control has a place in the panel')

const turnEveryKnob = async () => {
  for (const r of rows) {
    const stops = r.type === 'range' ? [r.min, r.max] : r.type === 'toggle' ? [!r.value, r.value] : r.options ?? []
    for (const stop of stops) {
      await set(r.id, stop)
      await page.sleep(60)
    }
    if (r.type !== 'action') await set(r.id, r.value)
  }
}
await turnEveryKnob()
await settled()
clean('every control, at every stop')

// the first pass may build things lazily; a second must leave nothing behind
await page.eval(() => {
  const gl = WebGL2RenderingContext.prototype
  window.objects = 0
  for (const kind of ['Texture', 'Buffer', 'Framebuffer', 'Renderbuffer', 'VertexArray', 'Program']) {
    for (const [verb, n] of [['create', 1], ['delete', -1]]) {
      const real = gl[verb + kind]
      gl[verb + kind] = function (...args) { window.objects += n; return real.apply(this, args) }
    }
  }
})
await turnEveryKnob()
await settled()
const left = await page.eval('window.objects')
check(left === 0, `twice over leaves no GPU objects behind (${left})`)

const biomes = rows.find(r => r.id === 'biome').options
const styles = rows.find(r => r.id === 'style').options
const displays = rows.find(r => r.id === 'display').options
const blank = []
for (const biome of biomes) {
  await set('biome', biome)
  for (const style of styles) {
    await set('style', style)
    if (await variety() < 2) blank.push(`${biome}/${style}`)
  }
}
await set('style', 'solid')
for (const display of displays) {
  await set('display', display)
  if (await variety() < 2) blank.push(display)
}
await set('display', 'screen')
check(!blank.length, `every biome in every style, and every display${blank.length ? `: blank in ${blank.join(', ')}` : ''}`)
clean('and none of them complained')

await page.eval(async () => {
  for (let i = 0; i < 25; i++) {
    anabasis.store.randomise()
    await new Promise(r => setTimeout(r, 80))
  }
})
await settled()
clean('25 throws of the dice')

// every way of getting about, watching that nobody ever goes under
const travels = async (what, keys, ms, floor) => {
  const { moved, least } = await page.eval(async (keys, ms) => {
    const { camera: { eye }, world } = anabasis
    const press = type => keys.forEach(code => dispatchEvent(new KeyboardEvent(type, { code })))
    const from = [...eye], end = performance.now() + ms
    let least = Infinity
    press('keydown')
    while (performance.now() < end) {
      await new Promise(requestAnimationFrame)
      least = Math.min(least, eye[1] - world.groundAt(eye[0], eye[2]))
    }
    press('keyup')
    return { moved: Math.hypot(...from.map((p, i) => eye[i] - p)), least }
  }, keys, ms)
  check(moved > 5 && least > floor, `${what}: ${moved.toFixed(0)} units, never closer to the ground than ${least.toFixed(1)}`)
}
await page.eval(() => { anabasis.store.reset(); anabasis.store.def('home').run() })
await settled()
await page.sleep(5500)
await travels('flying', ['KeyW', 'ShiftLeft'], 3000, 2)
// the keyboard belongs to the world, except while somebody is writing
const strayed = await page.eval(() => {
  document.getElementById('relief').focus()
  return [...anabasis.camera.eye]
})
await page.key('KeyW', 600)
check(await page.eval(from => Math.hypot(...from.map((p, i) => p - anabasis.camera.eye[i])) > 5, strayed), 'WASD works with a slider in focus')
await page.eval(() => { document.activeElement.blur(); document.getElementById('write').click() })
await page.waitFor('document.activeElement?.matches(".tool-text")')
const files = page.downloads.length
for (const code of ['KeyF', 'KeyR', 'KeyH', 'KeyI', 'KeyV', 'Space']) await page.key(code)
await page.sleep(500)
check(page.downloads.length === files && await page.eval(() => !document.querySelector('.rec') && !document.querySelector('.ui-hidden')
  && !anabasis.store.values.iso && !anabasis.store.values.walk && !anabasis.store.values.march), 'and writing a word presses no buttons')
await page.eval(() => { document.querySelector('.tool-done').click(); anabasis.store.def('forget').run() })
await settled()
await set('march', true)
await travels('the march', [], 6000, 1.2)
check(await page.eval('/parasangs/.test(document.getElementById("readout").textContent)'), 'the itinerary is kept')
await set('walk', true)
await travels('on foot', ['KeyW'], 4000, 1.2)
await set('drift', true)
await travels('the cinematic', [], 6000, 2)
await page.eval(() => anabasis.store.def('home').run())
clean('and quietly travelled')

// press every button that makes a file, and look at the file
const lands = async (what, press, type, magic, least) => {
  const before = page.downloads.length
  await page.eval(press)
  for (let i = 0; i < 600 && page.downloads.length === before; i++) await page.sleep(100)
  const landed = page.downloads[before]
  if (!landed) return check(false, `${what}: nothing landed`)
  const bytes = readFileSync(landed.file)
  check(landed.name.endsWith(type) && bytes.length > least && bytes.subarray(0, 200).includes(magic),
    `${what}: ${landed.name}, ${bytes.length >> 10} KB`)
}
const run = id => `anabasis.store.def('${id}').run()`
await page.eval(() => anabasis.store.reset())
await settled()
await page.waitFor('anabasis.title', 30000)
await lands('still', run('shot'), '.png', 'PNG', 1e4)
await set('dof', true)
await lands('still through a lens', run('shot'), '.png', 'PNG', 1e4)
await set('dof', false)
await lands('print', run('print'), '-print.png', 'PNG', 1e5)
await lands('heightmap', run('heightmap'), '-heightmap.png', 'PNG', 1e5)
await lands('solid', run('stl'), '.stl', Buffer.from([0]), 1e6)
await lands('film', `${run('film')}.then(() => new Promise(r => setTimeout(r, 1500))).then(() => ${run('film')})`, '.webm', 'webm', 1e4)
await set('sheet', true)
for (const [i, type, magic] of [[0, '.svg', '<svg'], [1, '.png', 'PNG']]) {
  await lands('survey sheet', `document.querySelectorAll('.sheet-tools button')[${i}].click()`, type, magic, 1e5)
}
await set('sheet', false)
clean('and nothing complained')

for (const [what, hash, test] of [
  ['a link from the original site', '#80,12,22,42,desert,fog,1,55,60,50,0,72,90,50,20,1,0,1,1',
    'anabasis.store.values.biome === "desert" && anabasis.store.values.iso === true && anabasis.store.values.age === 0'],
  ['a current link', '#biome=coral&tod=70&relief=30', 'anabasis.store.values.biome === "coral" && anabasis.store.values.tod === 70'],
  ['a mangled link', '#biome=%E0%A4%A&w=!!!&cam=NaN,,x&relief=1e999&=&&', 'anabasis.world.settled'],
]) {
  await page.goto('about:blank')
  await page.goto(url + hash)
  await settled()
  check(await page.eval(test), what)
  clean(`${what}, quietly`)
}

// a link must bring back exactly the world it was copied from
for (let i = 0; i < 5; i++) {
  const link = await page.eval(() => { anabasis.store.randomise(); return anabasis.store.serialise() })
  await page.goto('about:blank')
  await page.goto(`${url}#${link}`)
  await settled()
  const again = await page.eval(() => anabasis.store.serialise())
  check(link === again, `a random world survives its link${link === again ? '' : `\n     sent ${link}\n     got  ${again}`}`)
}
clean('and quietly')

// the other doors: a file, the brush, the camera; and being remembered
await page.goto('about:blank')
await page.goto(url)
await settled()
const painting = await page.eval('anabasis.world.seed')
const { root } = await page.cdp('DOM.getDocument')
const { nodeId } = await page.cdp('DOM.querySelector', { nodeId: root.nodeId, selector: '#file' })
await page.cdp('DOM.setFileInputFiles', { nodeId, files: [fileURLToPath(new URL('../public/og.png', import.meta.url))] })
await page.waitFor(`anabasis.world.seed !== ${painting}`)
await settled()
const chosen = await page.eval('anabasis.world.seed')
await page.sleep(500)
await page.goto('about:blank')
await page.goto(url)
await settled()
check(await page.eval('anabasis.world.seed') === chosen, 'a chosen file is still there after a reload')
for (const tool of ['camera', 'draw']) {
  const before = await page.eval(tool => {
    document.getElementById(tool).click()
    return anabasis.world.tintVersion
  }, tool)
  await page.waitFor('!!document.querySelector(".tool")')
  if (tool === 'draw') {
    const [x, y] = await page.eval(() => {
      const r = document.querySelector('.tool-paint').getBoundingClientRect()
      return [r.x + r.width / 2, r.y + r.height / 2]
    })
    await page.drag(x - 60, y - 40, x + 60, y + 40, 20)
  }
  await page.sleep(2000)
  const fed = await page.eval('anabasis.world.tintVersion') - before
  await page.eval(() => document.querySelector('.tool-done').click())
  check(fed > 1 && await page.eval('!document.querySelector(".tool")'), `${tool}: the land followed ${fed} times`)
}
await settled()
await page.eval(() => anabasis.store.def('forget').run())
await page.waitFor(`anabasis.world.seed === ${painting}`)
clean('and all of it forgotten')

// a picture of your own travels inside its link: write a word, open the link as a stranger would
await page.goto(url)
await settled()
await page.eval(() => anabasis.store.def('write').run())
await page.waitFor('!!document.querySelector(".tool-text")')
await page.eval(() => {
  const input = document.querySelector('.tool-text')
  input.value = 'thalatta'
  input.dispatchEvent(new Event('input'))
})
await page.sleep(1500)
await settled()
await page.click(...await page.eval(() => {
  const r = document.querySelector('.tool-done').getBoundingClientRect()
  return [r.x + r.width / 2, r.y + r.height / 2]
}))
await page.sleep(300)
await settled()
const survey = () => page.eval(() => ({ seed: anabasis.world.seed, field: [...anabasis.world.field].filter((_, i) => i % 97 === 0), link: anabasis.store.serialise() }))
const mine = await survey()
await page.eval(() => anabasis.store.def('forget').run())
await page.sleep(500)
await page.goto('about:blank')
await page.goto(`${url}#${mine.link}`)
await page.sleep(500)
await settled()
const theirs = await survey()
const apart = Math.sqrt(mine.field.reduce((s, h, i) => s + (h - theirs.field[i]) ** 2, 0) / mine.field.length)
check(mine.seed === theirs.seed && mine.link === theirs.link, `a word travels in ${mine.link.length} characters, with its seed`)
check(apart < 0.05, `and the ground at the other end is the same (${(apart * 100).toFixed(1)}% off)`)
clean('quietly')

console.log(failures ? `\n${failures} failed` : '\nall good')
await page.close()
process.exit(failures ? 1 : 0)
