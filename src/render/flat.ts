import { BARE_LINEAR, buildTintTable, toSrgb, LUT_SIZE } from '../color/film'
import { fromByte, type Snapshot } from '../sim/codec'
import { MAX_THICKNESS } from '../sim/oxide'
import { Cover, type Plate } from '../sim/plate'
import type { BenchLayout, Prop, Rect } from '../app/layout'
import { reflection } from '../app/light'
import type { Ground, Held, PlateHandle, PlateView, Stage } from './stage'

interface FlatPlate extends PlateHandle {
  image: HTMLCanvasElement
}

const COVER_COLOURS: Record<number, [number, number, number]> = {
  [Cover.groove]: [72, 74, 76],
  [Cover.clay]: [143, 117, 97],
  [Cover.cracked]: [116, 94, 76],
  [Cover.brass]: [168, 135, 74],
}

const table = buildTintTable()
const palette = Uint8ClampedArray.from({ length: LUT_SIZE * 3 }, (_, i) => toSrgb(BARE_LINEAR[i % 3] * table[i]) * 255)

export class Flat implements Stage {
  readonly renderer = 'Canvas 2D fallback'
  private readonly ctx: CanvasRenderingContext2D
  private size = { width: 0, height: 0 }
  private slots: BenchLayout | null = null

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!
  }

  layout(width: number, height: number, layout: BenchLayout): void {
    this.canvas.width = width
    this.canvas.height = height
    this.size = { width, height }
    this.slots = layout
  }

  ground(kind: Ground): void {
    this.ctx.fillStyle = { bench: '#3A4341', gallery: '#1F4456', window: '#16242C' }[kind]
    this.ctx.fillRect(0, 0, this.size.width, this.size.height)
    if (kind !== 'bench') return
    this.ctx.fillStyle = '#21546D'
    this.ctx.fillRect(0, 0, this.size.width, this.slots!.wall.h)
  }

  shadow(rect: Rect): void {
    this.ctx.fillStyle = 'rgb(0 0 0 / 0.35)'
    this.ctx.fillRect(rect.x + 8, rect.y + 10, rect.w, rect.h)
  }

  nail(x: number, y: number): void {
    this.ctx.fillStyle = '#B8924A'
    this.ctx.beginPath()
    this.ctx.arc(x, y, 4, 0, Math.PI * 2)
    this.ctx.fill()
  }

  prop(prop: Prop, held: Held | null): void {
    const slot = this.slots!.slots[prop]
    const [x, y] = held ? held.tip : [slot.x, slot.y]
    this.ctx.fillStyle = '#A8874A'
    this.ctx.beginPath()
    this.ctx.arc(x, y, held ? 7 : 16 * slot.scale, 0, Math.PI * 2)
    this.ctx.fill()
  }

  reflect(): void {}

  glow(): void {}

  plate(handle: PlateHandle, view: PlateView): void {
    const { rect } = view
    const { image } = handle as FlatPlate
    this.ctx.drawImage(image, rect.x, rect.y, rect.w, rect.h)
    const shine = this.ctx.createLinearGradient(rect.x, rect.y, rect.x + rect.w, rect.y + rect.h * 0.6)
    const centre = 0.5 + reflection(view.lean).sheen
    for (const [at, alpha] of [[centre - 0.18, 0], [centre, 0.3], [centre + 0.18, 0]]) {
      shine.addColorStop(Math.min(1, Math.max(0, at)), `rgb(233 238 240 / ${alpha})`)
    }
    this.ctx.fillStyle = shine
    this.ctx.fillRect(rect.x, rect.y, rect.w, rect.h)
    if (!view.drop) return
    this.ctx.fillStyle = 'rgb(233 238 240 / 0.8)'
    this.ctx.beginPath()
    this.ctx.arc(rect.x + view.drop[0], rect.y + view.drop[1], view.drop[2], 0, Math.PI * 2)
    this.ctx.fill()
  }

  flame(nozzle: [number, number], contact: [number, number], _time: number, pressure: number): void {
    this.ctx.strokeStyle = `rgb(58 123 213 / ${pressure * 0.85})`
    this.ctx.lineWidth = 7
    this.ctx.lineCap = 'round'
    this.ctx.beginPath()
    this.ctx.moveTo(...nozzle)
    this.ctx.lineTo(...contact)
    this.ctx.stroke()
  }

  textures(width: number, height: number): PlateHandle {
    const image = document.createElement('canvas')
    image.width = width
    image.height = height
    return { width, height, image } as FlatPlate
  }

  discard(): void {}

  upload(handle: PlateHandle, plate: Plate): void {
    this.fill(handle as FlatPlate, (i) => plate.thickness[i], plate.cover)
  }

  uploadSnapshot(handle: PlateHandle, snapshot: Snapshot): void {
    this.fill(handle as FlatPlate, (i) => fromByte(snapshot.thickness[i]), snapshot.cover)
  }

  picture(handle: PlateHandle, longSide: number): HTMLCanvasElement {
    const scale = longSide / Math.max(handle.width, handle.height)
    const out = document.createElement('canvas')
    out.width = Math.round(handle.width * scale)
    out.height = Math.round(handle.height * scale)
    out.getContext('2d')!.drawImage((handle as FlatPlate).image, 0, 0, out.width, out.height)
    return out
  }

  finish(): void {}

  private fill(target: FlatPlate, thickness: (i: number) => number, cover: Uint8Array): void {
    const ctx = target.image.getContext('2d')!
    const image = ctx.createImageData(target.width, target.height)
    for (let i = 0; i < cover.length; i++) {
      const step = Math.round((thickness(i) / MAX_THICKNESS) * (LUT_SIZE - 1)) * 3
      const solid = COVER_COLOURS[cover[i]]
      image.data.set(solid ?? palette.subarray(step, step + 3), i * 4)
      image.data[i * 4 + 3] = 255
    }
    ctx.putImageData(image, 0, 0)
  }
}
