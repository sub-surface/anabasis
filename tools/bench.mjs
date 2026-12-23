// What does a frame cost?
//
//   node tools/bench.mjs <url> [--software] [--set id=value]...
//
// requestAnimationFrame is taken away from the page before it loads and its frames
// are stepped by hand, each followed by a one-pixel readback that blocks until the
// GPU has really finished. So there is no vsync to hide behind and no queue to hide in.
//
// The GPU runs at 4K so that shading, not overhead, is what gets measured. --software
// rasterises on the CPU at 960x540: slow, repeatable, and a different set of prejudices
// (texture fetches dear, arithmetic cheap).

import { launch } from './chrome.mjs'

const args = process.argv.slice(2)
const software = args.includes('--software')
const url = args.find(a => a.startsWith('http'))
const sets = args.filter((a, i) => args[i - 1] === '--set').map(s => s.split('='))

const page = await launch({ width: software ? 1920 : 3840, height: software ? 1080 : 2160, software })
await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `(${() => {
  let queue = [], auto = true
  const real = requestAnimationFrame.bind(window)
  window.requestAnimationFrame = f => queue.push(f)
  const step = () => { const q = queue; queue = []; for (const f of q) f(performance.now()) }
  real(function pump() { if (auto) step(); real(pump) })
  window.costOf = n => {
    const { gl } = anabasis.renderer, px = new Uint8Array(4), times = []
    const sync = () => { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px) }
    auto = false
    sync()
    for (let i = 0; i < n; i++) {
      const start = performance.now()
      step()
      sync()
      times.push(performance.now() - start)
    }
    auto = true
    return times.sort((a, b) => a - b)
  }
}})()` })
await page.goto(url)
await page.waitFor('window.anabasis?.world.settled', 60000)
await page.eval((s, res) => {
  const { store } = anabasis
  store.set('govern', false)
  store.set('res', res)
  for (const [id, v] of s) store.set(id, v)
}, sets, software ? 50 : 100)

const poses = {
  shore: [-60, 10, 420, Math.PI - 0.12, 0.02],
  aerial: [300, 130, 0, -Math.PI / 2, -0.32],
  valley: [20, 5, 60, 2.6, 0.1],
}
for (const [name, pose] of [...Object.entries(poses), ['diorama', null]]) {
  await page.eval(p => {
    const { camera, store } = anabasis
    store.set('iso', !p)
    camera.hold = p
    if (p) {
      camera.ortho = false
      camera.eye.set(p.slice(0, 3));
      [camera.yaw, camera.pitch] = p.slice(3)
    }
  }, pose)
  await page.sleep(1500)
  const t = await page.eval(n => costOf(n), software ? 40 : 300)
  const at = q => t[Math.floor(q * (t.length - 1))].toFixed(2).padStart(7)
  const { triangles, draws } = await page.eval('anabasis.renderer.stats')
  console.log(`${name.padEnd(8)} p10${at(0.1)}  median${at(0.5)}  p90${at(0.9)} ms   ${draws} draws, ${(triangles / 1000).toFixed(0)}k triangles`)
}
if (page.errors.length) console.error(page.errors.join('\n'))
await page.close()
