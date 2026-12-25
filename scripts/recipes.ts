import { Plate, STEP, type Point } from '../src/sim/plate'

const S = 512
const P = (x: number, y: number): Point => ({ x: x * S, y: y * S })

function wait(plate: Plate, seconds: number) {
  for (let t = 0; t < seconds; t += STEP) plate.step()
}

function quench(plate: Plate) {
  plate.heat.rise.fill(0)
  plate.soak.fill(0)
}

function touch(plate: Plate, at: Point, seconds: number, strength = 1) {
  for (let t = 0; t < seconds; t += STEP) {
    plate.torch(at, STEP, strength)
    plate.step()
  }
  wait(plate, 1.6)
  quench(plate)
}

function drag(plate: Plate, path: Point[], cellsPerSecond: number, strength = 1) {
  for (let i = 1; i < path.length; i++) {
    const from = path[i - 1]
    const to = path[i]
    const seconds = Math.hypot(to.x - from.x, to.y - from.y) / cellsPerSecond
    for (let t = 0; t < seconds; t += STEP) {
      const k = t / seconds
      plate.torch({ x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k }, STEP, strength)
      plate.step()
    }
  }
}

function curve(plate: Plate, at: (t: number) => Point, radius = 3, pieces = 80) {
  for (let i = 0; i < pieces; i++) plate.engrave(at(i / pieces), at((i + 1) / pieces), radius)
}

const bezier = (a: Point, b: Point, c: Point, d: Point) => (t: number): Point => {
  const u = 1 - t
  return {
    x: u * u * u * a.x + 3 * u * u * t * b.x + 3 * u * t * t * c.x + t * t * t * d.x,
    y: u * u * u * a.y + 3 * u * u * t * b.y + 3 * u * t * t * c.y + t * t * t * d.y,
  }
}

export function hummingbird(): Plate {
  const plate = new Plate(S, S)
  const left = bezier(P(0.5, 0.06), P(0.0, 0.18), P(0.08, 0.66), P(0.5, 0.96))
  const right = bezier(P(0.5, 0.06), P(1.0, 0.18), P(0.92, 0.66), P(0.5, 0.96))
  const halfWidth = (y: number) => {
    let half = 0
    for (let t = 0; t <= 1; t += 0.004) if (Math.abs(left(t).y / S - y) < 0.012) half = Math.max(half, 0.5 - left(t).x / S)
    return half
  }
  curve(plate, left, 4)
  curve(plate, right, 4)
  const radius = 0.066
  const scales: Point[] = []
  for (let row = 0; row < 12; row++) {
    const y = 0.11 + row * radius
    for (let k = -5; k <= 5; k++) {
      const x = 0.5 + (k + (row % 2 ? 0.5 : 0)) * radius * 2
      if (Math.abs(x - 0.5) > halfWidth(y) - 0.015) continue
      const arc = (i: number) => ({ x: x + radius * Math.cos((i / 24) * Math.PI), y: y + radius * Math.sin((i / 24) * Math.PI) })
      for (let i = 0; i < 24; i++) {
        const from = arc(i)
        const to = arc(i + 1)
        if (Math.abs(to.x - 0.5) < halfWidth(to.y) && Math.abs(from.x - 0.5) < halfWidth(from.y)) plate.engrave(P(from.x, from.y), P(to.x, to.y), 2)
      }
      scales.push(P(x, y + radius * 0.5))
    }
  }
  for (const at of scales) {
    const dx = at.x / S - 0.5
    const dy = at.y / S - 0.5
    const heart = Math.max(0, 1 - Math.hypot(dx * 2.6, dy * 1.9))
    const flicker = Math.abs(Math.sin(at.x * 0.37 + at.y * 0.91))
    touch(plate, at, 0.66 + 0.95 * heart + 0.24 * flicker)
  }
  return plate
}

export function beetle(): Plate {
  const plate = new Plate(S, S)
  const wing = (side: number) => bezier(P(0.5 + side * 0.006, 0.36), P(0.5 + side * 0.31, 0.34), P(0.5 + side * 0.24, 0.8), P(0.5 + side * 0.006, 0.93))
  const line = (points: [number, number][], radius: number) => {
    for (let i = 1; i < points.length; i++) plate.engrave(P(...points[i - 1]), P(...points[i]), radius)
  }
  for (const side of [-1, 1]) {
    const x = (dx: number) => 0.5 + side * dx
    curve(plate, wing(side), 4)
    line([[x(0.006), 0.36], [x(0.006), 0.93]], 2)
    for (const inset of [0.34, 0.67]) {
      curve(plate, bezier(P(x(inset * 0.09), 0.39), P(x(inset * 0.31), 0.41), P(x(inset * 0.25), 0.76), P(x(inset * 0.05), 0.87)), 2)
    }
    curve(plate, bezier(P(x(0.02), 0.34), P(x(0.2), 0.34), P(x(0.19), 0.23), P(x(0.075), 0.215)), 3)
    curve(plate, bezier(P(x(0.075), 0.215), P(x(0.115), 0.19), P(x(0.1), 0.125), P(x(0.01), 0.125)), 3)
    line([[x(0.055), 0.14], [x(0.11), 0.085], [x(0.19), 0.075], [x(0.235), 0.035]], 3)
    line([[x(0.18), 0.3], [x(0.27), 0.27], [x(0.31), 0.18], [x(0.355), 0.17]], 4)
    line([[x(0.222), 0.5], [x(0.33), 0.5], [x(0.37), 0.59], [x(0.42), 0.6]], 4)
    line([[x(0.185), 0.68], [x(0.3), 0.75], [x(0.31), 0.87], [x(0.36), 0.91]], 4)
  }
  quench(plate)
  for (const side of [-1, 1]) {
    const lane = (w: number, top: number, bottom: number) => [P(0.5 + side * w * 0.8, top), P(0.5 + side * w, 0.52), P(0.5 + side * w * 0.9, 0.68), P(0.5 + side * w * 0.45, bottom)]
    drag(plate, lane(0.036, 0.41, 0.85), 60)
    wait(plate, 1); quench(plate)
    drag(plate, lane(0.098, 0.42, 0.8), 92)
    wait(plate, 1); quench(plate)
    drag(plate, lane(0.168, 0.44, 0.73), 135)
    wait(plate, 1); quench(plate)
    touch(plate, P(0.5 + side * 0.075, 0.285), 1.15)
    touch(plate, P(0.5 + side * 0.035, 0.175), 0.85)
  }
  return plate
}

export function guayas(): Plate {
  const plate = new Plate(S, S)
  const line = (points: [number, number][], radius = 3) => {
    for (let i = 1; i < points.length; i++) plate.engrave(P(...points[i - 1]), P(...points[i]), radius)
  }
  const hill = (x: number) => 0.62 - 0.21 * Math.exp(-(((x - 0.28) / 0.21) ** 2))
  curve(plate, (t) => P(-0.02 + 1.04 * t, hill(-0.02 + 1.04 * t)), 3, 200)
  curve(plate, (t) => P(-0.02 + 1.04 * t, 0.66 + 0.003 * Math.sin(t * 9)), 3)
  const foot = hill(0.28)
  line([[0.25, foot], [0.262, foot - 0.17], [0.298, foot - 0.17], [0.31, foot]])
  line([[0.24, foot - 0.17], [0.32, foot - 0.17]])
  line([[0.264, foot - 0.17], [0.264, foot - 0.215], [0.296, foot - 0.215], [0.296, foot - 0.17]])
  line([[0.256, foot - 0.215], [0.28, foot - 0.25], [0.304, foot - 0.215], [0.256, foot - 0.215]])
  line([[0.28, foot - 0.25], [0.28, foot - 0.285]], 2)
  for (const level of [0.058, 0.115]) line([[0.253 + level * 0.06, foot - level], [0.307 - level * 0.06, foot - level]], 2)
  const houses: [number, number][] = [[0.075, 0.585], [0.165, 0.548], [0.245, 0.515], [0.345, 0.53], [0.425, 0.578], [0.19, 0.615], [0.305, 0.6], [0.53, 0.615], [0.63, 0.612], [0.75, 0.615], [0.86, 0.605]]
  for (const [x, y] of houses) {
    line([[x - 0.033, y + 0.03], [x - 0.033, y - 0.018], [x, y - 0.048], [x + 0.033, y - 0.018], [x + 0.033, y + 0.03], [x - 0.033, y + 0.03]], 2)
    line([[x - 0.033, y - 0.018], [x + 0.033, y - 0.018]], 2)
  }
  curve(plate, (t) => P(0.72 + 0.062 * Math.cos(t * Math.PI * 2), 0.3 + 0.062 * Math.sin(t * Math.PI * 2)), 3)
  quench(plate)
  const stroke = (y: number, speed: number, from = -0.02, to = 1.02, strength = 1) => {
    drag(plate, [P(from, y), P(to, y)], speed, strength)
    wait(plate, 1.3)
    quench(plate)
  }
  stroke(0.02, 40)
  stroke(0.1, 62)
  stroke(0.175, 120, -0.02, 0.62)
  stroke(0.23, 160, 0.4, 1.02)
  stroke(0.37, 190, 0.45, 1.02)
  stroke(0.45, 215, 0.55, 1.02)
  touch(plate, P(0.72, 0.3), 0.9)
  for (const [i, [x, y]] of houses.entries()) touch(plate, P(x, y + 0.006), [0.75, 1.5, 0.95, 2.2][i % 4])
  touch(plate, P(0.28, foot - 0.08), 0.85)
  touch(plate, P(0.28, foot - 0.19), 1.3)
  stroke(0.7, 112)
  stroke(0.775, 128, 0.05, 0.42)
  stroke(0.85, 122, 0.55, 0.96)
  stroke(0.93, 96, 0.18, 0.8)
  stroke(0.74, 120, 0.52, 0.86)
  stroke(0.805, 100, -0.02, 0.4)
  stroke(0.83, 135, 0.6, 1.02)
  stroke(0.89, 88, 0.08, 0.92)
  stroke(0.99, 48)
  return plate
}
