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
  const edge = (side: number) => bezier(P(0.5 + side * 0.012, 0.12), P(0.5 + side * 0.44, 0.1), P(0.5 + side * 0.42, 0.72), P(0.5 + side * 0.012, 0.93))
  for (const side of [-1, 1]) {
    curve(plate, edge(side), 4)
    curve(plate, bezier(P(0.5 + side * 0.012, 0.12), P(0.5 + side * 0.012, 0.4), P(0.5 + side * 0.012, 0.7), P(0.5 + side * 0.012, 0.93)), 3)
    for (const inset of [0.34, 0.66]) {
      curve(plate, bezier(P(0.5 + side * inset * 0.14, 0.17), P(0.5 + side * inset * 0.43, 0.19), P(0.5 + side * inset * 0.42, 0.68), P(0.5 + side * inset * 0.08, 0.85)), 3)
    }
  }
  quench(plate)
  for (const side of [-1, 1]) {
    const lane = (w: number, top: number, bottom: number) => [P(0.5 + side * w * 0.72, top), P(0.5 + side * w, 0.4), P(0.5 + side * w * 0.94, 0.58), P(0.5 + side * w * 0.5, bottom)]
    drag(plate, lane(0.052, 0.19, 0.83), 62)
    wait(plate, 1); quench(plate)
    drag(plate, lane(0.15, 0.23, 0.78), 96)
    wait(plate, 1); quench(plate)
    drag(plate, lane(0.262, 0.25, 0.71), 150)
    wait(plate, 1); quench(plate)
  }
  return plate
}

export function guayas(): Plate {
  const plate = new Plate(S, S)
  const skyline = (t: number) => {
    const x = -0.02 + 1.04 * t
    const hill = 0.17 * Math.exp(-(((x - 0.22) / 0.13) ** 2))
    const roofs = x > 0.44 ? 0.012 * (Math.floor(x * 31) % 3) + 0.008 * (Math.floor(x * 17) % 2) : 0
    return P(x, 0.535 - hill - roofs)
  }
  curve(plate, skyline, 3, 360)
  curve(plate, (t) => P(-0.02 + 1.04 * t, 0.605 + 0.003 * Math.sin(t * 9)), 3)
  const tower: [number, number][] = [[0.205, 0.365], [0.212, 0.29], [0.228, 0.29], [0.235, 0.365]]
  for (let i = 1; i < tower.length; i++) plate.engrave(P(...tower[i - 1]), P(...tower[i]), 2)
  curve(plate, (t) => P(0.69 + 0.052 * Math.cos(t * Math.PI * 2), 0.385 + 0.052 * Math.sin(t * Math.PI * 2)), 3)
  const stroke = (y: number, speed: number, from = -0.02, to = 1.02, strength = 1) => {
    drag(plate, [P(from, y), P(to, y)], speed, strength)
    wait(plate, 1.3)
    quench(plate)
  }
  stroke(0.02, 40)
  stroke(0.11, 62)
  stroke(0.19, 96)
  stroke(0.27, 130)
  stroke(0.33, 185)
  stroke(0.405, 205)
  touch(plate, P(0.69, 0.385), 0.8)
  for (const x of [0.1, 0.19, 0.28]) touch(plate, P(x, 0.51), 2.6)
  stroke(0.57, 66, 0.3)
  stroke(0.66, 112)
  stroke(0.745, 128, 0.05, 0.42)
  stroke(0.835, 122, 0.55, 0.96)
  stroke(0.93, 96, 0.18, 0.8)
  stroke(0.715, 120, 0.52, 0.86)
  stroke(0.77, 100, -0.02, 0.4)
  stroke(0.8, 135, 0.6, 1.02)
  stroke(0.87, 88, 0.08, 0.92)
  stroke(0.985, 48)
  return plate
}
