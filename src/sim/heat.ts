export interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}

export const emptyBox = (): Box => ({ x0: 1e9, y0: 1e9, x1: -1, y1: -1 })

export function include(box: Box, x0: number, y0: number, x1: number, y1: number): void {
  if (x0 < box.x0) box.x0 = x0
  if (y0 < box.y0) box.y0 = y0
  if (x1 > box.x1) box.x1 = x1
  if (y1 > box.y1) box.y1 = y1
}

export const isEmpty = (box: Box) => box.x1 < box.x0

const MARGIN = 14
const NEGLIGIBLE = 1e-6

export class HeatField {
  readonly rise: Float32Array
  readonly linkX: Float32Array
  readonly linkY: Float32Array
  box: Box = emptyBox()
  private readonly rowInverse: Float32Array
  private readonly rowNext: Float32Array
  private readonly rowPrevious: Float32Array
  private readonly columnInverse: Float32Array
  private readonly columnNext: Float32Array
  private readonly columnPrevious: Float32Array
  private factored = -1

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    const n = width * height
    this.rise = new Float32Array(n)
    this.linkX = new Float32Array(n).fill(1)
    this.linkY = new Float32Array(n).fill(1)
    this.rowInverse = new Float32Array(n)
    this.rowNext = new Float32Array(n)
    this.rowPrevious = new Float32Array(n)
    this.columnInverse = new Float32Array(n)
    this.columnNext = new Float32Array(n)
    this.columnPrevious = new Float32Array(n)
    for (let y = 0; y < height; y++) this.linkX[y * width + width - 1] = 0
    this.linkY.fill(0, n - width)
  }

  diffuse(spread: number): void {
    if (isEmpty(this.box)) return
    if (spread !== this.factored) this.factor(spread)
    const x0 = Math.max(0, this.box.x0 - MARGIN)
    const y0 = Math.max(0, this.box.y0 - MARGIN)
    const x1 = Math.min(this.width - 1, this.box.x1 + MARGIN)
    const y1 = Math.min(this.height - 1, this.box.y1 + MARGIN)
    this.sweepRows(x0, y0, x1, y1)
    this.sweepColumns(x0, y0, x1, y1)
    this.box = { x0, y0, x1, y1 }
  }

  invalidate(): void {
    this.factored = -1
  }

  private factor(spread: number): void {
    const { width, height, linkX, linkY } = this
    const n = width * height
    for (let i = 0; i < n; i++) {
      const left = i % width === 0 ? 0 : spread * linkX[i - 1]
      const right = spread * linkX[i]
      const carried = i % width === 0 ? 0 : left * this.rowNext[i - 1]
      this.rowInverse[i] = 1 / (1 + left + right - carried)
      this.rowNext[i] = right * this.rowInverse[i]
      this.rowPrevious[i] = left * this.rowInverse[i]
    }
    for (let i = 0; i < n; i++) {
      const above = i < width ? 0 : spread * linkY[i - width]
      const below = i < n - width && i < width * (height - 1) ? spread * linkY[i] : 0
      const carried = i < width ? 0 : above * this.columnNext[i - width]
      this.columnInverse[i] = 1 / (1 + above + below - carried)
      this.columnNext[i] = below * this.columnInverse[i]
      this.columnPrevious[i] = above * this.columnInverse[i]
    }
    this.factored = spread
  }

  private sweepRows(x0: number, y0: number, x1: number, y1: number): void {
    const { rise, rowInverse, rowNext, rowPrevious, width } = this
    for (let y = y0; y <= y1; y++) {
      const start = y * width + x0
      const end = y * width + x1
      let carried = 0
      for (let i = start; i <= end; i++) {
        carried = rise[i] * rowInverse[i] + rowPrevious[i] * carried
        if (carried < NEGLIGIBLE) carried = 0
        rise[i] = carried
      }
      for (let i = end - 1; i >= start; i--) {
        carried = rise[i] + rowNext[i] * carried
        rise[i] = carried
      }
    }
  }

  private sweepColumns(x0: number, y0: number, x1: number, y1: number): void {
    const { rise, columnInverse, columnNext, columnPrevious, width } = this
    const span = x1 - x0
    for (let i = y0 * width + x0, end = i + span; i <= end; i++) rise[i] *= columnInverse[i]
    for (let y = y0 + 1; y <= y1; y++) {
      for (let i = y * width + x0, end = i + span; i <= end; i++) {
        const value = rise[i] * columnInverse[i] + columnPrevious[i] * rise[i - width]
        rise[i] = value < NEGLIGIBLE ? 0 : value
      }
    }
    for (let y = y1 - 1; y >= y0; y--) {
      for (let i = y * width + x0, end = i + span; i <= end; i++) rise[i] += columnNext[i] * rise[i + width]
    }
  }
}
