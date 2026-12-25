import { decode, encode, fromByte, type EncodedSnapshot, type Snapshot } from '../sim/codec'
import { Plate } from '../sim/plate'

const KEY = 'pavonado.rack'
export const RACK_CAPACITY = 8

export function loadRack(): Snapshot[] {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? '[]') as EncodedSnapshot[]
    return stored.map(decode)
  } catch {
    return []
  }
}

export function saveRack(plates: Snapshot[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(plates.map(encode)))
    return true
  } catch {
    return false
  }
}

export function restore(saved: Snapshot): Plate {
  const plate = new Plate(saved.width * 2, saved.height * 2)
  for (let y = 0; y < plate.height; y++) {
    for (let x = 0; x < plate.width; x++) {
      const left = x >> 1
      const top = y >> 1
      const right = Math.min(saved.width - 1, left + (x & 1))
      const bottom = Math.min(saved.height - 1, top + (y & 1))
      const corners = [
        top * saved.width + left,
        top * saved.width + right,
        bottom * saved.width + left,
        bottom * saved.width + right,
      ]
      const to = y * plate.width + x
      plate.thickness[to] = corners.reduce((sum, i) => sum + fromByte(saved.thickness[i]), 0) / 4
      const kind = corners.map((i) => saved.cover[i]).find((k, _, all) => all.filter((other) => other === k).length > 2)
      plate.cover[to] = kind ?? saved.cover[corners[0]]
      plate.grain[to] = saved.grain[corners[0]]
      plate.born[to] = saved.order ? saved.order[corners[0]] / 255 : 0
    }
  }
  plate.clock = 1
  plate.relink()
  plate.changed.grain = true
  return plate
}
