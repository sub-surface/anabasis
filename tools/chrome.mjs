// Drive a headless Chrome over the DevTools protocol, with no dependencies. We talk
// through a pipe rather than a port, because Chrome quits when its pipe closes: however
// this process dies, it cannot leave a browser behind.

import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const CANDIDATES = [
  process.env.CHROME,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
]

const sleep = ms => new Promise(r => setTimeout(r, ms))

async function poll(fn, timeout, what) {
  const end = Date.now() + timeout
  for (;;) {
    const v = await fn()
    if (v) return v
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`)
    await sleep(50)
  }
}

/**
 * @param {{width?: number, height?: number, software?: boolean, touch?: boolean}} [opts]
 *   software: rasterise on the CPU (SwiftShader) - a repeatable stand-in for a slow GPU
 */
export async function launch(opts = {}) {
  const { width = 1280, height = 720, software = false, touch = false } = opts
  const bin = CANDIDATES.find(p => p && existsSync(p))
  if (!bin) throw new Error('no Chrome found; set $CHROME')

  const profile = mkdtempSync(join(tmpdir(), 'anabasis-chrome-'))
  const args = [
    '--headless=new', '--remote-debugging-pipe', `--user-data-dir=${profile}`,
    `--window-size=${width},${height}`, '--hide-scrollbars', '--mute-audio',
    '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--autoplay-policy=no-user-gesture-required',
    '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream',
    '--ignore-gpu-blocklist', '--enable-gpu',
    // Windows puts a browser nobody is looking at on its slow cores, at random: no way to measure
    '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    '--disable-features=UseEcoQoSForBackgroundProcess',
  ]
  if (software) args.push('--use-angle=swiftshader', '--enable-unsafe-swiftshader')
  const proc = spawn(bin, [...args, 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] })
  const [, , , toChrome, fromChrome] = proc.stdio

  let nextId = 1
  const pending = new Map()
  /** everything the page complained about: exceptions, console errors, failed requests */
  const errors = []
  const logs = []
  const requests = new Map()
  /** what the page has saved, once it is all there: { name, file } */
  const downloads = [], names = new Map(), landing = join(profile, 'landed')
  function receive(m) {
    if (m.id) {
      const p = pending.get(m.id)
      pending.delete(m.id)
      if (m.error) p.fail(new Error(`${p.method}: ${m.error.message}`))
      else p.ok(m.result)
      return
    }
    const p = m.params
    if (m.method === 'Runtime.exceptionThrown') {
      errors.push(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text)
    } else if (m.method === 'Runtime.consoleAPICalled') {
      const text = p.args.map(a => a.value ?? a.description ?? '').join(' ')
      logs.push(`${p.type}: ${text}`)
      if (p.type === 'error' || p.type === 'warning') errors.push(`console.${p.type}: ${text}`)
    } else if (m.method === 'Log.entryAdded' && /error|warning/.test(p.entry.level)) {
      // this is where WebGL complains. Reading pixels back stalls the GPU; we know, we asked
      if (!p.entry.text.includes('ReadPixels')) errors.push(`${p.entry.text} ${p.entry.url ?? ''}`)
    } else if (m.method === 'Network.responseReceived') {
      requests.set(p.requestId, { url: p.response.url, status: p.response.status, bytes: 0 })
    } else if (m.method === 'Network.loadingFinished') {
      const r = requests.get(p.requestId)
      if (r) r.bytes = p.encodedDataLength
    } else if (m.method === 'Browser.downloadWillBegin') {
      names.set(p.guid, p.suggestedFilename)
    } else if (m.method === 'Browser.downloadProgress' && p.state === 'completed') {
      downloads.push({ name: names.get(p.guid), file: join(landing, p.guid) })
    }
  }
  // messages are JSON with a zero byte after each; one may arrive in many chunks
  let chunks = []
  fromChrome.on('data', data => {
    for (let end; (end = data.indexOf(0)) >= 0; data = data.subarray(end + 1)) {
      chunks.push(data.subarray(0, end))
      receive(JSON.parse(Buffer.concat(chunks).toString()))
      chunks = []
    }
    chunks.push(data)
  })
  toChrome.on('error', () => {})              // it is gone; `exit` says so below
  proc.once('exit', () => {
    for (const p of pending.values()) p.fail(new Error(`${p.method}: Chrome went away`))
    pending.clear()
  })
  const send = (method, params = {}, sessionId) => new Promise((ok, fail) => {
    const id = nextId++
    pending.set(id, { ok, fail, method })
    toChrome.write(JSON.stringify({ id, method, params, sessionId }) + '\0')
  })

  await send('Browser.setDownloadBehavior', { behavior: 'allowAndName', downloadPath: landing, eventsEnabled: true })
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' })
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
  const cdp = (method, params) => send(method, params, sessionId)
  await Promise.all(['Page', 'Runtime', 'Log', 'Network'].map(d => cdp(`${d}.enable`)))
  await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: touch })
  if (touch) await cdp('Emulation.setTouchEmulationEnabled', { enabled: true })

  const page = {
    errors, logs, requests, downloads, cdp, sleep,
    goto: url => cdp('Page.navigate', { url }),
    /** evaluate an expression (or a function, called with JSON-able args) in the page */
    async eval(code, ...args) {
      const expression = typeof code === 'function'
        ? `(${code})(${args.map(a => JSON.stringify(a)).join(',')})` : code
      const r = await cdp('Runtime.evaluate',
        { expression, awaitPromise: true, returnByValue: true, userGesture: true })
      if (r.exceptionDetails) {
        throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
      }
      return r.result.value
    },
    waitFor: (code, timeout = 15000) => poll(() => page.eval(code).catch(() => false), timeout, code),
    async screenshot(file) {
      const { data } = await cdp('Page.captureScreenshot', { format: 'png' })
      writeFileSync(file, Buffer.from(data, 'base64'))
    },
    async key(code, holdMs = 50) {
      const key = code.startsWith('Key') ? code.slice(3).toLowerCase() : code
      const windowsVirtualKeyCode = code.startsWith('Key') ? code.charCodeAt(3) : { Escape: 27, Space: 32, Tab: 9, Enter: 13 }[code]
      await cdp('Input.dispatchKeyEvent', { type: 'keyDown', code, key, windowsVirtualKeyCode })
      await sleep(holdMs)
      await cdp('Input.dispatchKeyEvent', { type: 'keyUp', code, key, windowsVirtualKeyCode })
    },
    async drag(x0, y0, x1, y1, steps = 10) {
      const ev = (type, x, y, buttons) =>
        cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1 })
      await ev('mousePressed', x0, y0, 1)
      for (let i = 1; i <= steps; i++) {
        await ev('mouseMoved', x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps, 1)
      }
      await ev('mouseReleased', x1, y1, 0)
    },
    click: (x, y) => page.drag(x, y, x, y, 1),
    async close() {
      // nothing in the profile is worth a polite goodbye, which takes Chrome seconds
      if (proc.exitCode === null && proc.signalCode === null) {
        const gone = new Promise(r => proc.once('exit', r))
        proc.kill()
        await gone
      }
      // its helpers hold their files a while longer on Windows. (rm's own maxRetries starts
      // over in every subfolder, and can take a minute)
      for (let tries = 0; ; tries++) {
        try { return await rm(profile, { recursive: true, force: true }) } catch {
          if (tries === 100) return console.warn(`could not remove ${profile}`)
          await sleep(100)
        }
      }
    },
  }
  return page
}
