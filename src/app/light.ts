export interface Light {
  shift: [number, number]
  sheen: number
}

export const WINDOW_TOP = -0.76
export const WINDOW_BOTTOM = 0.4
export const SPAN = { x: 1.5, y: 0.9 }

const clamp = (v: number) => Math.min(1, Math.max(-1, v))

export function reflection(lean: [number, number]): Light {
  const x = clamp(lean[0])
  const y = clamp(lean[1])
  return { shift: [x * 0.8, -0.12 + y * 0.34], sheen: -0.1 + x * 0.36 + y * 0.04 }
}

export function windowCover(light: Light): number {
  const top = light.shift[1] - SPAN.y / 2
  const bottom = light.shift[1] + SPAN.y / 2
  return Math.max(0, Math.min(bottom, WINDOW_BOTTOM) - Math.max(top, WINDOW_TOP)) / SPAN.y
}
