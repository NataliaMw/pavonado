import { AMBIENT, COLOURING_FLOOR, grow } from './oxide'
import { HeatField, emptyBox, include, isEmpty } from './heat'

export const STEP = 1 / 30
export const DIFFUSIVITY = 440
export const FLAME = { sigma: 27, power: 1500, ceiling: 500 }
const SOAK_SECONDS = 1.3
const AIR_COOLING = 0.16
const SINK_COOLING = 28
const RAG_COOLING = 9
const GROOVE_LINK = 0.002
const CLAY_LEAK = 0.07
const QUIET = 1.5
const CLAY_COOKS_AT = 90

export const Cover = { bare: 0, groove: 1, clay: 2, brass: 3, cracked: 4 } as const

export interface Point {
  x: number
  y: number
}

export class Plate {
  readonly heat: HeatField
  readonly thickness: Float32Array
  readonly soak: Float32Array
  readonly cover: Uint8Array
  readonly grain: Uint8Array
  coloured = 0
  changed = { cover: true, grain: true }

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.heat = new HeatField(width, height)
    this.thickness = new Float32Array(width * height)
    this.soak = new Float32Array(width * height)
    this.cover = new Uint8Array(width * height)
    this.grain = new Uint8Array(width * height)
  }

  celsiusAt(x: number, y: number): number {
    return AMBIENT + this.heat.rise[this.index(x, y)]
  }

  index(x: number, y: number): number {
    const cx = Math.min(this.width - 1, Math.max(0, Math.round(x)))
    const cy = Math.min(this.height - 1, Math.max(0, Math.round(y)))
    return cy * this.width + cx
  }

  get warm(): boolean {
    return !isEmpty(this.heat.box)
  }

  torch(at: Point, seconds: number, strength = 1): void {
    const { sigma, power, ceiling } = FLAME
    const reach = sigma * 3
    this.visit(at, reach, (i, distance2) => {
      const shape = Math.exp(-distance2 / (2 * sigma * sigma))
      const covered = this.cover[i] === Cover.clay || this.cover[i] === Cover.cracked ? CLAY_LEAK : 1
      const headroom = Math.max(0, 1 - (this.heat.rise[i] + this.soak[i]) / ceiling)
      this.soak[i] += power * strength * shape * covered * headroom * seconds
    })
    this.wake(at, reach)
  }

  wetRag(at: Point, radius: number, seconds: number): void {
    const keep = Math.exp(-RAG_COOLING * seconds)
    this.visit(at, radius, (i) => {
      this.heat.rise[i] *= keep
      this.soak[i] *= keep
      if (this.cover[i] === Cover.clay || this.cover[i] === Cover.cracked) this.setCover(i, Cover.bare)
    })
  }

  grind(at: Point, radius: number, angle: number): void {
    const turns = ((angle / Math.PI) % 1 + 1) % 1
    const byte = Math.round(turns * 255)
    this.visit(at, radius, (i) => {
      this.thickness[i] = 0
      this.grain[i] = byte
      if (this.cover[i] === Cover.clay || this.cover[i] === Cover.cracked) this.setCover(i, Cover.bare)
    })
    this.changed.grain = true
  }

  paintClay(from: Point, to: Point, radius: number): void {
    this.along(from, to, (p) =>
      this.visit(p, radius, (i) => {
        if (this.cover[i] === Cover.bare) this.setCover(i, Cover.clay)
      }),
    )
  }

  engrave(from: Point, to: Point, radius = 3): void {
    this.along(from, to, (p) =>
      this.visit(p, radius, (i) => {
        this.setCover(i, Cover.groove)
        this.cut(i)
      }),
    )
  }

  toggleSink(at: Point, halfWidth: number, halfHeight: number): void {
    const hit = this.cover[this.index(at.x, at.y)] === Cover.brass
    if (hit) {
      this.removeSinkAt(this.index(at.x, at.y))
      return
    }
    for (let y = Math.round(at.y - halfHeight); y <= at.y + halfHeight; y++) {
      for (let x = Math.round(at.x - halfWidth); x <= at.x + halfWidth; x++) {
        if (x < 0 || y < 0 || x >= this.width || y >= this.height) continue
        const i = y * this.width + x
        if (this.cover[i] !== Cover.groove) this.setCover(i, Cover.brass)
      }
    }
  }

  step(seconds = STEP): void {
    this.heat.diffuse(DIFFUSIVITY * seconds)
    this.settle(seconds)
  }

  relink(): void {
    const { width, height, cover, heat } = this
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x
        const here = cover[i] === Cover.groove
        heat.linkX[i] = x === width - 1 ? 0 : here || cover[i + 1] === Cover.groove ? GROOVE_LINK : 1
        heat.linkY[i] = y === height - 1 ? 0 : here || cover[i + width] === Cover.groove ? GROOVE_LINK : 1
      }
    }
    heat.invalidate()
    this.changed.cover = true
  }

  private settle(seconds: number): void {
    const { heat, thickness, cover, width, soak } = this
    const { rise, box } = heat
    if (isEmpty(box)) return
    const air = Math.exp(-AIR_COOLING * seconds)
    const sink = Math.exp(-SINK_COOLING * seconds)
    const release = 1 - Math.exp(-seconds / SOAK_SECONDS)
    const next = emptyBox()
    for (let y = box.y0; y <= box.y1; y++) {
      let first = -1
      let last = -1
      for (let x = box.x0, i = y * width + box.x0; x <= box.x1; x++, i++) {
        const kind = cover[i]
        const arriving = soak[i] * release
        const value = (rise[i] + arriving) * (kind === Cover.brass ? sink : air)
        soak[i] -= arriving
        if (value < QUIET && soak[i] < QUIET) {
          rise[i] = 0
          soak[i] = 0
          continue
        }
        rise[i] = value
        if (first < 0) first = x
        last = x
        if (kind === Cover.clay && value > CLAY_COOKS_AT) this.setCover(i, Cover.cracked)
        if (kind === Cover.bare && value + AMBIENT > COLOURING_FLOOR) {
          const before = thickness[i]
          const after = grow(before, value + AMBIENT, seconds)
          if (after > before) {
            thickness[i] = after
            this.coloured++
          }
        }
      }
      if (first >= 0) include(next, first, y, last, y)
    }
    heat.box = next
  }

  private cut(i: number): void {
    const { width, height, heat } = this
    const x = i % width
    const y = (i / width) | 0
    if (x < width - 1) heat.linkX[i] = GROOVE_LINK
    if (x > 0) heat.linkX[i - 1] = GROOVE_LINK
    if (y < height - 1) heat.linkY[i] = GROOVE_LINK
    if (y > 0) heat.linkY[i - width] = GROOVE_LINK
    heat.invalidate()
  }

  private setCover(i: number, kind: number): void {
    this.cover[i] = kind
    this.changed.cover = true
  }

  private removeSinkAt(start: number): void {
    const stack = [start]
    while (stack.length) {
      const i = stack.pop()!
      if (this.cover[i] !== Cover.brass) continue
      this.setCover(i, Cover.bare)
      const x = i % this.width
      if (x > 0) stack.push(i - 1)
      if (x < this.width - 1) stack.push(i + 1)
      if (i >= this.width) stack.push(i - this.width)
      if (i < this.cover.length - this.width) stack.push(i + this.width)
    }
  }

  private wake(at: Point, reach: number): void {
    include(
      this.heat.box,
      Math.max(0, Math.floor(at.x - reach)),
      Math.max(0, Math.floor(at.y - reach)),
      Math.min(this.width - 1, Math.ceil(at.x + reach)),
      Math.min(this.height - 1, Math.ceil(at.y + reach)),
    )
  }

  private visit(at: Point, radius: number, apply: (index: number, distance2: number) => void): void {
    const y0 = Math.max(0, Math.floor(at.y - radius))
    const y1 = Math.min(this.height - 1, Math.ceil(at.y + radius))
    const x0 = Math.max(0, Math.floor(at.x - radius))
    const x1 = Math.min(this.width - 1, Math.ceil(at.x + radius))
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const distance2 = (x - at.x) ** 2 + (y - at.y) ** 2
        if (distance2 <= radius * radius) apply(y * this.width + x, distance2)
      }
    }
  }

  private along(from: Point, to: Point, apply: (p: Point) => void): void {
    const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y)))
    for (let s = 0; s <= steps; s++) {
      apply({ x: from.x + ((to.x - from.x) * s) / steps, y: from.y + ((to.y - from.y) * s) / steps })
    }
  }
}

export function engraveFirstGroove(plate: Plate): void {
  const { width, height } = plate
  const at = (t: number): Point => ({
    x: width * (0.66 - 0.075 * Math.sin(Math.PI * t)),
    y: height * (0.14 + 0.72 * t),
  })
  for (let s = 0; s < 40; s++) plate.engrave(at(s / 40), at((s + 1) / 40))
}
