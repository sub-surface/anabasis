// The three things everybody needs from the page. No dependencies, so that anything may
// import it, the tests included.

/** el('button.primary', { onclick }, 'text', child...) */
export function el(spec, props = {}, ...children) {
  const [tag, ...classes] = spec.split('.')
  const node = Object.assign(document.createElement(tag), props)
  if (classes.length) node.className = classes.join(' ')
  node.append(...children)
  return node
}

/**
 * Is this key (or paste) meant for the control that has focus? Always, if one can type
 * in it; otherwise only the few keys such a control uses itself.
 */
export function taken(e) {
  const at = document.activeElement
  if (!at) return false
  return at.matches('input:not([type=range],[type=checkbox]), textarea, select')
    || (at.matches('input, button, summary') && /^(Space|Enter|Arrow)/.test(e.code))
}

/** Hand the visitor a file. */
export function save(blob, name) {
  const href = URL.createObjectURL(blob)
  el('a', { href, download: name }).click()
  setTimeout(() => URL.revokeObjectURL(href), 10000)
}
