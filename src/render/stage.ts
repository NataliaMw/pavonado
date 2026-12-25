import type { Snapshot } from '../sim/codec'
import type { Plate } from '../sim/plate'
import type { BenchLayout, Prop, Rect } from '../app/layout'

export interface PlateHandle {
  width: number
  height: number
}

export interface PlateView {
  rect: Rect
  depth: number
  tilt: number
  lean: [number, number]
  time: number
  thermal?: number
  replay?: number
  dim?: number
  drop?: [number, number, number, number]
  flame?: [number, number, number]
}

export interface Held {
  tip: [number, number]
  height: number
}

export type Ground = 'bench' | 'gallery' | 'window'

export interface Stage {
  readonly renderer: string
  layout(width: number, height: number, layout: BenchLayout): void
  ground(kind: Ground, dim?: number): void
  shadow(rect: Rect, lift: number): void
  nail(x: number, y: number, hung: number, lit: number): void
  prop(prop: Prop, held: Held | null, state: { dim?: number; raised?: boolean; inked?: boolean }): void
  reflect(prop: Prop, held: Held, plate: Rect): void
  plate(handle: PlateHandle, view: PlateView): void
  glow(at: [number, number], radius: number, strength: number): void
  flame(nozzle: [number, number], contact: [number, number], time: number, pressure: number, scale: number, flicker: number): void
  textures(width: number, height: number): PlateHandle
  discard(handle: PlateHandle): void
  upload(handle: PlateHandle, plate: Plate): void
  uploadSnapshot(handle: PlateHandle, snapshot: Snapshot, rise?: { data: Uint8Array; scale: number }): void
  picture(handle: PlateHandle, longSide: number): HTMLCanvasElement
  finish(): void
}
