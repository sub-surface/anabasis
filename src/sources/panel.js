// The small floating box the tools live in.

import { el } from '../ui/dom.js'

export function panel(title, done, ...children) {
  const close = el('button.tool-done', { type: 'button', textContent: 'done', onclick: done })
  const box = el('div.tool.panel', {}, el('div.tool-head', {}, el('span', {}, title), close), ...children)
  document.getElementById('ui').append(box)
  return box
}
