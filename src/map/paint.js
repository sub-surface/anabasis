// The two presses the sheet's display list can go through: a 2D context and SVG.

const anchor = { start: 'left', middle: 'center', end: 'right' }
// letter spacing trails the last letter, which would push centred words off centre
const shift = i => i.x + (i.anchor === 'middle' ? i.spacing / 2 : i.anchor === 'end' ? i.spacing : 0)
const font = i => `${i.italic ? 'italic ' : ''}${i.size}px ${i.font}`

/** Draw a sheet on `ctx`, whose transform already maps page units to pixels. */
export function paint(ctx, sheet, picture) {
  ctx.lineJoin = ctx.lineCap = 'round'
  for (const i of sheet.items) {
    ctx.save()
    ctx.globalAlpha = i.opacity ?? 1
    if (i.t === 'image') {
      ctx.drawImage(picture, i.x, i.y, i.w, i.h)
    } else if (i.t === 'rect') {
      if (i.fill) { ctx.fillStyle = i.fill; ctx.fillRect(i.x, i.y, i.w, i.h) }
      if (i.stroke) { ctx.strokeStyle = i.stroke; ctx.lineWidth = i.width; ctx.strokeRect(i.x, i.y, i.w, i.h) }
    } else if (i.t === 'path') {
      ctx.beginPath()
      for (const l of i.lines) {
        ctx.moveTo(l[0], l[1])
        for (let k = 2; k < l.length; k += 2) ctx.lineTo(l[k], l[k + 1])
      }
      if (i.fill) { ctx.fillStyle = i.fill; ctx.fill() }
      if (i.stroke) {
        ctx.strokeStyle = i.stroke
        ctx.lineWidth = i.width
        if (i.dash) ctx.setLineDash(i.dash)
        ctx.stroke()
      }
    } else {
      ctx.font = font(i)
      ctx.letterSpacing = `${i.spacing}px`
      ctx.textAlign = anchor[i.anchor]
      let x = shift(i), y = i.y
      if (i.rotate) {
        const [px, py] = i.pivot ?? [i.x, i.y]
        ctx.translate(px, py)
        ctx.rotate(i.rotate * Math.PI / 180)
        x -= px
        y -= py
      }
      if (i.halo) {
        ctx.strokeStyle = i.halo
        ctx.lineWidth = 3.5
        ctx.strokeText(i.s, x, y)
      }
      ctx.fillStyle = i.fill
      ctx.fillText(i.s, x, y)
    }
    ctx.restore()
  }
}

const escape = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const num = v => Math.round(v * 100) / 100
const attributes = o => Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== false)
  .map(([k, v]) => ` ${k}="${escape(v)}"`).join('')

function element(i, picture) {
  const opacity = i.opacity
  if (i.t === 'image') {
    return `<image${attributes({ x: i.x, y: i.y, width: i.w, height: i.h, preserveAspectRatio: 'none', href: picture, 'xlink:href': picture })}/>`
  }
  if (i.t === 'rect') {
    return `<rect${attributes({ x: num(i.x), y: num(i.y), width: num(i.w), height: num(i.h), fill: i.fill ?? 'none', stroke: i.stroke, 'stroke-width': i.stroke && i.width })}/>`
  }
  if (i.t === 'path') {
    const d = i.lines.map(l => `M${Array.from(l, num).join(' ')}`).join('')
    if (!d) return ''
    return `<path${attributes({ d, fill: i.fill ?? 'none', stroke: i.stroke, 'stroke-width': i.stroke && num(i.width), 'stroke-dasharray': i.dash?.join(' '), 'stroke-linejoin': 'round', 'stroke-linecap': 'round', opacity })}/>`
  }
  const [px, py] = i.pivot ?? [i.x, i.y]
  return `<text${attributes({
    x: num(shift(i)), y: num(i.y), 'font-family': i.font.replaceAll('"', '\''), 'font-size': num(i.size),
    'font-style': i.italic && 'italic', 'letter-spacing': i.spacing ? num(i.spacing) : null,
    'text-anchor': i.anchor, fill: i.fill, opacity,
    stroke: i.halo, 'stroke-width': i.halo && 3.5, 'stroke-linejoin': i.halo && 'round', 'paint-order': i.halo && 'stroke',
    transform: i.rotate && `rotate(${num(i.rotate)} ${num(px)} ${num(py)})`,
  })}>${escape(i.s)}</text>`
}

/** A self-contained SVG document; `picture` is the raster as a data URI. */
export function svg(sheet, picture, title) {
  const { width, height, items } = sheet
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<title>${escape(title)}</title>
${items.map(i => element(i, picture)).join('\n')}
</svg>
`
}
