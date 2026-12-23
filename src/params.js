// Every knob in the program is one row in a table. The panel, the permalink, the
// randomiser and the presets are all generated from those rows, so adding a
// control means adding a row and reading `store.values.<id>`. There is no fifth
// place to forget.
//
// A row:
//   id       unique; also the name used in permalinks, so never rename one
//   type     'range' | 'select' | 'toggle' | 'action'
//   label    what the panel shows
//   tab      which panel tab it lives on; `group` folds it under a heading there
//   value    the default
//   min, max, step            for ranges
//   options  [[value, label]] for selects
//   format   (value) => string for a range's readout
//   random   [lo, hi] for ranges, or a list of values, if the dice may touch it
//   legacy   the value a pre-2.0 permalink implies, where that is not the default
//   run      () => void, for actions
//   key      KeyboardEvent.code that toggles it (toggles) or runs it (actions)
//   local    true to keep it out of permalinks (it describes the machine, not the world)
//   hint     tooltip text

/** Order of the values in the original, positional permalinks. Frozen. */
const LEGACY_ORDER = ['relief', 'water', 'fog', 'tod', 'biome', 'weather', 'curve', 'detail',
  'haze', 'eco', 'glitch', 'snow', 'snap', 'res', 'focal', 'tint', 'dof', 'iso', 'mm']

export function createStore(rows) {
  const defs = new Map()
  const values = {}
  const listeners = new Map()
  /** Extra permalink fields that are not controls (the camera, the world itself). */
  const extras = new Map()

  for (const row of rows) {
    if (defs.has(row.id)) throw new Error(`duplicate parameter "${row.id}"`)
    defs.set(row.id, row)
    if (row.type !== 'action') values[row.id] = row.value
  }

  /** Force an untrusted value into the row's domain; undefined if it has no place there. */
  function coerce(def, v) {
    if (def.type === 'toggle') return v === true || v === 1 || v === '1' || v === 'true'
    if (def.type === 'select') return def.options.find(([o]) => String(o) === String(v))?.[0]
    const n = v === '' || v === null ? NaN : Number(v)
    return Number.isFinite(n) ? Math.min(def.max, Math.max(def.min, n)) : undefined
  }

  function set(id, value) {
    const def = defs.get(id)
    if (!def || def.type === 'action') return
    const v = coerce(def, value)
    if (v === undefined || v === values[id]) return
    values[id] = v
    for (const fn of listeners.get(id) ?? []) fn(v, id)
  }

  return {
    /** Read these directly, every frame if you like. Write through set(). */
    values,
    rows: [...defs.values()],
    def: id => defs.get(id),
    set,
    toggle: id => set(id, !values[id]),

    /** Call `fn(value, id)` when any of `ids` changes. Pass `now` to also call it once immediately. */
    on(ids, fn, now = false) {
      for (const id of [ids].flat()) {
        if (!defs.has(id)) throw new Error(`no parameter "${id}"`)
        if (!listeners.has(id)) listeners.set(id, [])
        listeners.get(id).push(fn)
        if (now) fn(values[id], id)
      }
    },

    reset() {
      for (const def of defs.values()) set(def.id, def.value)
    },

    randomise(random = Math.random) {
      for (const { id, type, random: r, step = 1 } of defs.values()) {
        if (!r) continue
        if (type === 'range') set(id, Math.round((r[0] + random() * (r[1] - r[0])) / step) * step)
        else set(id, r[Math.floor(random() * r.length)])
      }
    },

    /** Register a non-control permalink field: `write()` gives a string or null, `read(string)` applies one. */
    extra(key, write, read) { extras.set(key, { write, read }) },

    /** The permalink fragment: only what differs from the defaults, `id=value` joined by `&`. */
    serialise() {
      const out = []
      for (const def of defs.values()) {
        if (def.type === 'action' || def.local || values[def.id] === def.value) continue
        const v = values[def.id]
        out.push(`${def.id}=${encodeURIComponent(def.type === 'toggle' ? +v : v)}`)
      }
      for (const [key, { write }] of extras) {
        const v = write()
        if (v) out.push(`${key}=${v}`)
      }
      return out.join('&')
    },

    /** Apply a permalink fragment, in either the current or the original positional format. */
    deserialise(hash) {
      const s = hash.replace(/^#/, '')
      if (!s) return
      if (!s.includes('=')) {
        for (const def of defs.values()) if ('legacy' in def) set(def.id, def.legacy)
        s.split(',').slice(0, LEGACY_ORDER.length).forEach((v, i) => set(LEGACY_ORDER[i], decode(v)))
        return
      }
      for (const pair of s.split('&')) {
        const eq = pair.indexOf('=')
        const key = pair.slice(0, eq), v = pair.slice(eq + 1)
        if (extras.has(key)) extras.get(key).read(v)
        else set(key, decode(v))
      }
    },
  }
}

/** decodeURIComponent throws on malformed input, and a mangled link should not kill the page. */
function decode(s) {
  try { return decodeURIComponent(s) } catch { return s }
}
