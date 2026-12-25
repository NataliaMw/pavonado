import type { Snapshot } from '../sim/codec'
import type { Plate } from '../sim/plate'
import type { BenchLayout, Rect, Tool } from '../app/layout'

export interface PlateHandle {
  width: number
  height: number
}

export interface PlateView {
  rect: Rect
  depth: number
  tilt: number
  lean: [number, number]
  window: [number, number]
  time: number
  thermal?: number
  drop?: [number, number, number, number]
}

export interface Held {
  tip: [number, number]
  height: number
}

export interface Stage {
  readonly renderer: string
  layout(width: number, height: number, layout: BenchLayout, slab: Rect): void
  background(kind: 'bench' | 'wall'): void
  fittings(cells: Rect[], hung: number): void
  tool(tool: Tool, held: Held | null): void
  plate(handle: PlateHandle, view: PlateView): void
  flame(nozzle: [number, number], contact: [number, number], time: number, pressure: number, scale: number, flicker: number): void
  textures(width: number, height: number): PlateHandle
  discard(handle: PlateHandle): void
  upload(handle: PlateHandle, plate: Plate): void
  uploadSnapshot(handle: PlateHandle, snapshot: Snapshot, rise?: { data: Uint8Array; scale: number }): void
  picture(handle: PlateHandle, longSide: number): HTMLCanvasElement
  finish(): void
}
