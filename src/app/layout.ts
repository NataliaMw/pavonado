export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export const TOOLS = ['torch', 'rag', 'engraver', 'clay', 'brass', 'stone', 'water'] as const
export type Tool = (typeof TOOLS)[number]
export const PROPS = [...TOOLS, 'bell'] as const
export type Prop = (typeof PROPS)[number]

export const TOOL_LABELS: Record<Tool, string> = {
  torch: 'Torch',
  rag: 'Wet rag',
  engraver: 'Graver',
  clay: 'Clay',
  brass: 'Brass heat sink',
  stone: 'Grinding stone',
  water: 'Water drop',
}

export interface PropSlot {
  x: number
  y: number
  scale: number
  turn: number
  hit: Rect
  tag: Rect
}

export interface BenchLayout {
  narrow: boolean
  unit: number
  wall: Rect
  plate: Rect
  slots: Record<Prop, PropSlot>
  reference: Rect
  nails: Rect[]
}

export function fit(box: Rect, aspect: number): Rect {
  const w = Math.min(box.w, box.h * aspect)
  const h = w / aspect
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h }
}

export const isNarrow = (width: number, height: number) => width < 700 && height > width

export const wallHeight = (width: number, height: number) => (isNarrow(width, height) ? 72 : Math.round(height * 0.108))

export function plateBox(width: number, height: number, hasReference: boolean): Rect {
  const wall = wallHeight(width, height)
  if (isNarrow(width, height)) {
    const top = wall + (hasReference ? 126 : 12)
    return { x: 12, y: top, w: width - 24, h: height - top - 152 }
  }
  const size = Math.min(height * 0.843, width * 0.56)
  const centre = Math.max(width * 0.47, size / 2 + 180)
  return { x: centre - size / 2, y: wall + (height - wall - size) / 2, w: size, h: size }
}

const NAILS = 12

function nailRow(width: number, wall: number, narrow: boolean): Rect[] {
  const size = Math.round(wall * (narrow ? 0.54 : 0.66))
  const gap = narrow ? 10 : Math.round(size * 0.4)
  const count = Math.min(NAILS, Math.floor((width - 24) / (size + gap)))
  const left = (width - count * (size + gap) + gap) / 2
  return Array.from({ length: count }, (_, i) => ({ x: left + i * (size + gap), y: (wall - size) * 0.62, w: size, h: size }))
}

export function benchLayout(width: number, height: number, aspect: number, hasReference: boolean): BenchLayout {
  const narrow = isNarrow(width, height)
  const wallH = wallHeight(width, height)
  const plate = fit(plateBox(width, height, hasReference), aspect)
  const wall = { x: 0, y: 0, w: width, h: wallH }
  const nails = nailRow(width, wallH, narrow)
  const unit = narrow ? 0.6 : Math.min(width / 1440, height / 900)
  const base = { narrow, unit, wall, plate, nails }
  return narrow ? { ...base, ...narrowProps(width, height, wallH) } : { ...base, ...wideProps(width, height, plate, wallH, unit, hasReference) }
}

function slot(x: number, y: number, scale: number, turn: number, w: number, h: number, tagBelow: number, bounds: number): PropSlot {
  const hit = { x: x - (w * scale) / 2, y: y - (h * scale) / 2, w: w * scale, h: h * scale }
  const tag = { x: Math.min(bounds - 132, Math.max(4, x - 64)), y: y + tagBelow * scale, w: 128, h: 22 }
  return { x, y, scale, turn, hit, tag }
}

const SIZES: Record<Prop, [number, number]> = {
  torch: [170, 110],
  rag: [110, 90],
  engraver: [120, 90],
  clay: [95, 85],
  brass: [105, 90],
  stone: [120, 70],
  water: [100, 100],
  bell: [80, 80],
}

function narrowProps(width: number, height: number, wall: number) {
  const slots = {} as Record<Prop, PropSlot>
  const step = (width - 8) / 4
  PROPS.forEach((prop, i) => {
    const row = Math.floor(i / 4)
    const x = 4 + step * ((i % 4) + 0.5)
    const y = height - 98 + row * 62
    const scale = prop === 'torch' || prop === 'brass' || prop === 'stone' ? 0.45 : 0.5
    slots[prop] = slot(x, y, scale, 0, SIZES[prop][0], SIZES[prop][1], 26, width)
  })
  return { slots, reference: { x: width / 2 - 56, y: wall + 8, w: 112, h: 112 } }
}

function wideProps(width: number, height: number, plate: Rect, wall: number, unit: number, hasReference: boolean) {
  const left = plate.x
  const right = width - plate.x - plate.w
  const start = plate.x + plate.w
  const tall = height - wall
  const size = Math.min(right - 56 * unit, 260 * unit)
  const reference = { x: start + (right - size) / 2, y: wall + 26 * unit, w: size, h: size }
  const down = (f: number) => (hasReference ? wall + size + 44 * unit + (height - wall - size - 44 * unit) * f : wall + tall * f)
  const at = (prop: Prop, x: number, y: number, scale: number, turn: number) => {
    const fitted = scale * unit * Math.min(1, Math.max(0.62, left / (290 * unit)))
    return slot(x, y, fitted, turn, SIZES[prop][0], SIZES[prop][1], SIZES[prop][1] * 0.5, width)
  }
  const slots: Record<Prop, PropSlot> = {
    torch: at('torch', left * 0.46, wall + tall * 0.2, 1.45, -0.12),
    bell: at('bell', left * 0.68, wall + tall * 0.52, 1.0, 0),
    rag: at('rag', left * 0.4, wall + tall * 0.8, 1.45, 0.34),
    engraver: at('engraver', start + right * 0.34, down(0.16), 1.3, 0.5),
    water: at('water', start + right * 0.7, down(0.33), 1.15, 0),
    clay: at('clay', start + right * 0.3, down(0.52), 1.25, 0.2),
    brass: at('brass', start + right * 0.66, down(0.66), 1.2, -0.3),
    stone: at('stone', start + right * 0.4, down(0.86), 1.35, -0.22),
  }
  return { slots, reference }
}
