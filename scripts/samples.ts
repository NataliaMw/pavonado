import { writeFileSync } from 'node:fs'
import { deflateSync, crc32 } from 'node:zlib'
import { snapshot, encode, type Snapshot, fromByte } from '../src/sim/codec'
import { BARE_LINEAR, oxideColour, toSrgb } from '../src/color/film'
import { beetle, guayas, hummingbird } from './recipes'

function png(file: string, s: Snapshot) {
  const { width, height } = s
  const raw = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      const colour = s.cover[i] === 1 ? BARE_LINEAR.map((v) => v * 0.25) : oxideColour(fromByte(s.thickness[i]))
      colour.forEach((v, c) => (raw[y * (width * 3 + 1) + 1 + x * 3 + c] = toSrgb(v) * 255))
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc32(body), body.length + 4)
    return out
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2, 0, 0, 0], 8)
  writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]))
}

const preview = process.env.PREVIEW_DIR
const plates = [
  { id: 'hummingbird', name: 'THROAT', build: hummingbird },
  { id: 'beetle', name: 'WING CASE', build: beetle },
  { id: 'guayas', name: 'GUAYAS', build: guayas },
]
  .filter(({ id }) => !process.env.ONLY || id === process.env.ONLY)
  .map(({ id, name, build }) => {
  const s = snapshot(build())
  if (preview) png(`${preview}/${id}.png`, s)
  return { id, name, ...encode(s) }
})

if (!process.env.ONLY) writeFileSync('src/samples/data.json', JSON.stringify(plates))
console.log(plates.map((p) => `${p.id} ${p.thickness.length}`).join('\n'))
