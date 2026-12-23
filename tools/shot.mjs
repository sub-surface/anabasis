// Look at the running app without opening a window.
//
//   node tools/shot.mjs <url> <out.png> [--size 1280x720] [--wait ms] [--set id=value]...
//                       [--eval code] [--look x,y,z,yaw,pitch] [--ui] [--touch]
//
// Waits for the ground to settle, applies --set through the parameter store, then
// screenshots. Exits 1 if the page logged a single error or warning.

import { launch } from './chrome.mjs'

const args = process.argv.slice(2)
const flag = name => { const i = args.indexOf(name); return i < 0 ? null : args.splice(i, 2)[1] }
const has = name => { const i = args.indexOf(name); return i >= 0 && Boolean(args.splice(i, 1)) }
const sets = []
for (let s; (s = flag('--set'));) sets.push(s.split('='))
const [width, height] = (flag('--size') ?? '1280x720').split('x').map(Number)
const wait = Number(flag('--wait') ?? 600), code = flag('--eval'), look = flag('--look')
const ui = has('--ui'), touch = has('--touch')
const [url, out] = args

const page = await launch({ width, height, touch })
await page.goto(url)
const settled = 'window.anabasis?.world.settled'
await page.waitFor(settled, 90000).catch(async e => {
  console.error(e.message, page.errors)
  await page.close()
  process.exit(1)
})
await page.eval(s => { for (const [id, v] of s) anabasis.store.set(id, v) }, sets)
if (look) await page.eval(l => {
  const { camera } = anabasis
  camera.eye.set(l.slice(0, 3))
  if (l.length > 3) [camera.yaw, camera.pitch] = l.slice(3)
}, look.split(',').map(Number))
if (!ui) await page.eval(() => anabasis.ui.hide(true))
await page.sleep(300)
await page.waitFor(settled, 90000)
if (code) console.log(await page.eval(code))
await page.sleep(wait)
if (out) await page.screenshot(out)
if (page.errors.length) console.error(page.errors.join('\n'))
await page.close()
process.exit(page.errors.length ? 1 : 0)
