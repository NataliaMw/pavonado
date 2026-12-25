export interface Spring {
  x: number
  y: number
  vx: number
  vy: number
}

const STIFFNESS = 420
const DAMPING = 34
const LARGEST_STEP = 1 / 120

export const rest = (x: number, y: number): Spring => ({ x, y, vx: 0, vy: 0 })

export function follow(spring: Spring, x: number, y: number, seconds: number): Spring {
  const next = { ...spring }
  const steps = Math.ceil(seconds / LARGEST_STEP)
  const dt = steps ? seconds / steps : 0
  for (let i = 0; i < steps; i++) {
    next.vx += ((x - next.x) * STIFFNESS - next.vx * DAMPING) * dt
    next.vy += ((y - next.y) * STIFFNESS - next.vy * DAMPING) * dt
    next.x += next.vx * dt
    next.y += next.vy * dt
  }
  return next
}
