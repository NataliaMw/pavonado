import type { Plate } from './plate'

export interface Drop {
  x: number
  y: number
  vx: number
  vy: number
  size: number
  agitation: number
}

export const BOILS_AT = 100
export const FLASHES_AT = 230
export const DROP_SIZE = 17

export type DropState = 'sits' | 'dances' | 'vanishes'

export const dropState = (celsius: number): DropState =>
  celsius < BOILS_AT ? 'sits' : celsius < FLASHES_AT ? 'dances' : 'vanishes'

export const newDrop = (x: number, y: number): Drop => ({ x, y, vx: 0, vy: 0, size: DROP_SIZE, agitation: 0 })

export function stepDrop(drop: Drop, plate: Plate, seconds: number, random: () => number): Drop | null {
  const celsius = plate.celsiusAt(drop.x, drop.y)
  const state = dropState(celsius)
  if (state === 'sits') return { ...drop, vx: 0, vy: 0, agitation: 0 }
  const rate = state === 'vanishes' ? DROP_SIZE / 0.45 : 1.2 + (7 * (celsius - BOILS_AT)) / (FLASHES_AT - BOILS_AT)
  const size = drop.size - rate * seconds
  if (size < 3) return null
  const reach = drop.size
  const downhillX = plate.celsiusAt(drop.x - reach, drop.y) - plate.celsiusAt(drop.x + reach, drop.y)
  const downhillY = plate.celsiusAt(drop.x, drop.y - reach) - plate.celsiusAt(drop.x, drop.y + reach)
  const vx = drop.vx * 0.94 + (downhillX * 4 + (random() - 0.5) * 900) * seconds
  const vy = drop.vy * 0.94 + (downhillY * 4 + (random() - 0.5) * 900) * seconds
  const x = Math.min(plate.width - size, Math.max(size, drop.x + vx * seconds))
  const y = Math.min(plate.height - size, Math.max(size, drop.y + vy * seconds))
  return { x, y, vx, vy, size, agitation: state === 'vanishes' ? 1 : 0.55 }
}
