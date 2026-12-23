// The interface, generated from the parameter table. Nothing in here knows what any
// particular control does.

import { tabs } from '../controls.js'
import { el, taken } from './dom.js'

const $ = id => document.getElementById(id)

export function createUI(store) {
  const panel = $('panel'), body = $('dock-body')
  let toastTimer = 0

  const ui = {
    /** Say something briefly. */
    toast(text, ms = 2600) {
      const t = $('toast')
      t.textContent = text
      t.classList.add('show')
      clearTimeout(toastTimer)
      toastTimer = setTimeout(() => t.classList.remove('show'), ms)
    },
    hidden: false,
    hide(on = !ui.hidden) {
      ui.hidden = on
      $('ui').classList.toggle('ui-hidden', on)
      $('hideui').textContent = on ? 'show ui' : 'hide ui'
    },
  }

  // --- tabs and controls ---
  const pages = new Map(), groups = new Map()
  const strip = el('div.tabs', { role: 'tablist' })
  body.append(strip)
  for (const name of tabs) {
    if (!store.rows.some(r => r.tab === name)) continue
    const page = el('div.tab-panel', { hidden: pages.size > 0 })
    const tab = el('button.tab', { type: 'button', textContent: name, onclick: () => show(name) })
    tab.setAttribute('role', 'tab')
    strip.append(tab)
    body.append(page)
    pages.set(name, { page, tab })
  }
  function show(name) {
    for (const [key, { page, tab }] of pages) {
      page.hidden = key !== name
      tab.classList.toggle('active', key === name)
      tab.setAttribute('aria-selected', key === name)
    }
  }
  show(tabs[0])

  for (const row of store.rows) {
    if (!row.tab) continue
    let parent = pages.get(row.tab).page
    if (row.group) {
      const key = `${row.tab}/${row.group}`
      if (!groups.has(key)) {
        const fold = el('details.group', {}, el('summary', { textContent: row.group }))
        parent.append(fold)
        groups.set(key, fold)
      }
      parent = groups.get(key)
    }
    parent.append(control(store, row))
  }

  // --- keys: any row may claim one ---
  addEventListener('keydown', e => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || taken(e)) return
    if (e.code === 'KeyH') return ui.hide()
    const row = store.rows.find(r => r.key === e.code)
    if (!row) return
    if (row.type === 'action') return row.run?.()
    store.toggle(row.id)
    ui.toast(`${row.label} ${store.values[row.id] ? 'on' : 'off'}`, 1200)
  })
  // a control that keeps focus would swallow the arrow keys you are walking with
  document.addEventListener('pointerup', () => {
    if (document.activeElement?.matches('input[type=range], button, summary')) document.activeElement.blur()
  })
  document.addEventListener('change', e => {
    if (e.target.matches('select, input[type=checkbox]')) e.target.blur()
  })

  // --- fixed furniture ---
  const fold = on => $('dock-toggle').setAttribute('aria-expanded', !panel.classList.toggle('collapsed', on))
  $('dock-toggle').addEventListener('click', () => fold())
  // on a phone the panel is half the world: start with it folded away
  if (matchMedia('(max-width: 720px)').matches) fold(true)
  $('hideui').addEventListener('click', () => ui.hide())
  $('about-toggle').addEventListener('click', () => { $('about').hidden = !$('about').hidden })
  const about = document.querySelectorAll('.atab')
  for (const tab of about) {
    tab.addEventListener('click', () => {
      for (const t of about) t.classList.toggle('active', t === tab)
      for (const p of document.querySelectorAll('.atab-panel')) p.hidden = p.dataset.apanel !== tab.dataset.atab
    })
  }
  $('keymap').append(...store.rows.filter(r => r.key).flatMap(r =>
    [el('dt', { textContent: r.key.replace('Key', '') }), el('dd', { textContent: r.label })]))
  return ui
}

function control(store, row) {
  const { id, type, label, hint = '' } = row
  if (type === 'action') {
    return el('button.primary', { id, type: 'button', textContent: label, title: hint, onclick: () => row.run?.() })
  }
  const name = el('span.ctl-name', {}, label)
  let input
  if (type === 'range') {
    const readout = el('em')
    name.append(readout)
    input = el('input', { type, min: row.min, max: row.max, step: row.step ?? 1 })
    input.addEventListener('input', () => store.set(id, input.valueAsNumber))
    const format = row.format ?? (v => String(Math.round(v)))
    store.on(id, v => {
      input.value = v
      input.style.setProperty('--at', `${(v - row.min) / (row.max - row.min) * 100}%`)
      readout.textContent = format(v)
    }, true)
  } else if (type === 'toggle') {
    input = el('input', { type: 'checkbox' })
    input.addEventListener('change', () => store.set(id, input.checked))
    store.on(id, v => { input.checked = v }, true)
  } else {
    input = el('select', {}, ...row.options.map(([value, text]) => el('option', { value, textContent: text })))
    input.addEventListener('change', () => store.set(id, input.value))
    store.on(id, v => { input.value = v }, true)
  }
  input.id = id
  return el(type === 'toggle' ? 'label.ctl.ctl-row' : 'label.ctl', { title: hint }, name, input)
}
