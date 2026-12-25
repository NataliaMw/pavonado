import { halve, snapshot, type Snapshot } from '../sim/codec'
import type { Plate } from '../sim/plate'

export interface Frame {
  plate: Snapshot
  heat: Uint8Array
}

export const HEAT_SCALE = 3
const CAPACITY = 240
const FIRST_INTERVAL = 0.2

export class Recorder {
  frames: Frame[] = []
  private interval = FIRST_INTERVAL
  private waited = 0

  record(plate: Plate, seconds: number): void {
    this.waited += seconds
    if (this.waited < this.interval) return
    this.waited = 0
    this.capture(plate)
  }

  capture(plate: Plate): void {
    const half = halve(plate.heat.rise, plate.width, plate.height, (rise) => Math.min(255, rise / HEAT_SCALE))
    this.frames.push({ plate: snapshot(plate), heat: halve(half, plate.width >> 1, plate.height >> 1) })
    if (this.frames.length > CAPACITY) this.thin()
  }

  clear(): void {
    this.frames = []
    this.interval = FIRST_INTERVAL
    this.waited = 0
  }

  private thin(): void {
    this.frames = this.frames.filter((_, i) => i % 2 === 0 || i === this.frames.length - 1)
    this.interval *= 2
  }
}
