// The field as a 16-bit greyscale PNG, which a canvas cannot write: it stops at 8.

import { SIDE } from '../world/heightfield.js'

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1
  return n
})

function chunk(type, data) {
  const out = new Uint8Array(data.length + 12)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
  out.set(data, 8)
  let c = -1
  for (let i = 4; i < out.length - 4; i++) c = CRC[(c ^ out[i]) & 255] ^ c >>> 8
  view.setUint32(out.length - 4, ~c >>> 0)
  return out
}

/** `field` holds side x side values in [0, 1], first row at the top. */
export async function heightmap(field, side = SIDE) {
  const header = new DataView(new ArrayBuffer(13))
  header.setUint32(0, side)
  header.setUint32(4, side)
  header.setUint8(8, 16)                  // bit depth; colour type 0 (grey) and the rest are zero
  // each row is a filter byte (none) and big-endian samples
  const raw = new DataView(new ArrayBuffer(side * (1 + side * 2)))
  for (let y = 0, o = 0; y < side; y++) {
    o++
    for (let x = 0; x < side; x++, o += 2) {
      raw.setUint16(o, Math.round(Math.min(1, Math.max(0, field[y * side + x])) * 65535))
    }
  }
  const zipped = new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))
  const data = new Uint8Array(await new Response(zipped).arrayBuffer())
  return new Blob([
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', new Uint8Array(header.buffer)), chunk('IDAT', data), chunk('IEND', new Uint8Array(0)),
  ], { type: 'image/png' })
}
