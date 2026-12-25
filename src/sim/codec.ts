import { MAX_THICKNESS } from './oxide'
import type { Plate } from './plate'

export interface Snapshot {
  width: number
  height: number
  thickness: Uint8Array
  cover: Uint8Array
  grain: Uint8Array
  order?: Uint8Array
}

export interface EncodedSnapshot {
  width: number
  height: number
  thickness: string
  cover: string
  grain: string
  order?: string
}

export const toByte = (nm: number) => Math.round((Math.min(nm, MAX_THICKNESS) / MAX_THICKNESS) * 255)
export const fromByte = (byte: number) => (byte / 255) * MAX_THICKNESS

export function halve<T extends Float32Array | Uint8Array>(
  source: T,
  width: number,
  height: number,
  map: (value: number) => number = (v) => v,
): Uint8Array {
  const w = width >> 1
  const h = height >> 1
  const out = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) out[y * w + x] = map(source[y * 2 * width + x * 2])
  }
  return out
}

export function snapshot(plate: Plate): Snapshot {
  const { width, height } = plate
  return {
    width: width >> 1,
    height: height >> 1,
    thickness: halve(plate.thickness, width, height, toByte),
    cover: halve(plate.cover, width, height),
    grain: halve(plate.grain, width, height),
    order: halve(plate.born, width, height, (born) => (born ? 1 + Math.round((born / plate.clock) * 254) : 0)),
  }
}

export function packRuns(data: Uint8Array): string {
  const bytes: number[] = []
  for (let i = 0; i < data.length; ) {
    let run = 1
    while (run < 255 && data[i + run] === data[i]) run++
    bytes.push(run, data[i])
    i += run
  }
  let text = ''
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.slice(i, i + 8192))
  return btoa(text)
}

export function unpackRuns(packed: string, length: number): Uint8Array {
  const text = atob(packed)
  const out = new Uint8Array(length)
  let at = 0
  for (let i = 0; i + 1 < text.length; i += 2) {
    const run = text.charCodeAt(i)
    out.fill(text.charCodeAt(i + 1), at, at + run)
    at += run
  }
  if (at !== length) throw new Error('Saved plate is damaged')
  return out
}

export const encode = (s: Snapshot): EncodedSnapshot => ({
  width: s.width,
  height: s.height,
  thickness: packRuns(s.thickness),
  cover: packRuns(s.cover),
  grain: packRuns(s.grain),
  ...(s.order && { order: packRuns(s.order) }),
})

export const decode = (e: EncodedSnapshot): Snapshot => ({
  width: e.width,
  height: e.height,
  thickness: unpackRuns(e.thickness, e.width * e.height),
  cover: unpackRuns(e.cover, e.width * e.height),
  grain: unpackRuns(e.grain, e.width * e.height),
  ...(e.order && { order: unpackRuns(e.order, e.width * e.height) }),
})
