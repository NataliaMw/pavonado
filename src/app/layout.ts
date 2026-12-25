export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export const TOOLS = ['torch', 'rag', 'engraver', 'clay', 'brass', 'stone', 'water'] as const
export type Tool = (typeof TOOLS)[number]

export const TOOL_LABELS: Record<Tool, string> = {
  torch: 'TORCH',
  rag: 'RAG',
  engraver: 'CUT',
  clay: 'CLAY',
  brass: 'BRASS',
  stone: 'STONE',
  water: 'WATER',
}

export interface ToolSlot {
  x: number
  y: number
  scale: number
  hit: Rect
  tag: Rect
}

export interface BenchLayout {
  narrow: boolean
  unit: number
  plate: Rect
  slots: Record<Tool, ToolSlot>
  reference: Rect
  nav: Rect[]
}

export function fit(box: Rect, aspect: number): Rect {
  const w = Math.min(box.w, box.h * aspect)
  const h = w / aspect
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h }
}

export const isNarrow = (width: number, height: number) => width < 700 && height > width

export function plateBox(width: number, height: number, hasReference: boolean): Rect {
  if (isNarrow(width, height)) {
    const top = hasReference ? 158 : 58
    return { x: 12, y: top, w: width - 24, h: height - top - 128 }
  }
  const size = Math.min(height * 0.72, width * 0.56)
  const centre = Math.max(width * 0.4, 150 + size / 2)
  return { x: centre - size / 2, y: (height - size) / 2 + height * 0.012, w: size, h: size }
}

const WIDE_SLOTS: Record<Tool, [number, number, number]> = {
  torch: [0.42, 0.13, 1.4],
  rag: [0.25, 0.4, 1.18],
  engraver: [0.73, 0.4, 1.18],
  clay: [0.25, 0.62, 1.15],
  brass: [0.73, 0.62, 1.12],
  stone: [0.25, 0.84, 1.15],
  water: [0.73, 0.84, 1.15],
}

export function benchLayout(width: number, height: number, aspect: number, hasReference: boolean): BenchLayout {
  const narrow = isNarrow(width, height)
  const plate = fit(plateBox(width, height, hasReference), aspect)
  return narrow ? narrowLayout(width, height, plate) : wideLayout(width, height, plate, hasReference)
}

function narrowLayout(width: number, height: number, plate: Rect): BenchLayout {
  const step = (width - 8) / TOOLS.length
  const slots = {} as Record<Tool, ToolSlot>
  TOOLS.forEach((tool, i) => {
    const x = 4 + step * (i + 0.5)
    const y = height - 66
    slots[tool] = {
      x,
      y,
      scale: tool === 'torch' || tool === 'brass' || tool === 'stone' ? 0.37 : 0.43,
      hit: { x: x - step / 2, y: y - 46, w: step, h: 72 },
      tag: { x: x - step / 2 + 2, y: height - 34, w: step - 4, h: 24 },
    }
  })
  const nav = [0, 1, 2, 3].map((i) => ({ x: 12 + i * 70, y: 12, w: 64, h: 32 }))
  return { narrow: true, unit: 0.6, plate, slots, reference: { x: width - 104, y: 54, w: 92, h: 92 }, nav }
}

function wideLayout(width: number, height: number, plate: Rect, hasReference: boolean): BenchLayout {
  const unit = Math.min(width / 1440, height / 900)
  const left = plate.x + plate.w + 24 * unit
  const span = width - left - 16 * unit
  const size = Math.min(236 * unit, span * 0.62)
  const reference = { x: left + (span - size) / 2, y: 46 * unit, w: size, h: size }
  const top = hasReference ? reference.y + size + 34 * unit : 40 * unit
  const slots = {} as Record<Tool, ToolSlot>
  for (const tool of TOOLS) {
    const [fx, fy, scale] = WIDE_SLOTS[tool]
    const x = left + span * fx
    const y = top + (height - top - 24 * unit) * fy
    const s = scale * unit * Math.min(1, span / (400 * unit)) * (hasReference ? 0.88 : 1)
    slots[tool] = {
      x,
      y,
      scale: s,
      hit: { x: x - 62 * s, y: y - 50 * s, w: 124 * s, h: 100 * s },
      tag: { x: x - 48 * unit, y: y + 44 * s, w: 96 * unit, h: 28 * unit },
    }
  }
  const nav = [0, 1, 2, 3].map((i) => ({ x: 28 * unit, y: plate.y + i * 58 * unit, w: 104 * unit, h: 40 * unit }))
  return { narrow: false, unit, plate, slots, reference, nav }
}
