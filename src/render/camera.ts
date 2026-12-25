export interface Camera {
  width: number
  height: number
  distance: number
  tilt: number
}

export const camera = (width: number, height: number, tilt: number): Camera => ({
  width,
  height,
  distance: Math.max(width, height) * 1.9,
  tilt,
})

export function screenToPlane(c: Camera, sx: number, sy: number, z: number): [number, number] {
  const s = Math.sin(c.tilt)
  const k = Math.cos(c.tilt)
  const x = sx - c.width / 2
  const y = sy - c.height / 2
  const position = [c.width / 2, c.height / 2 + c.distance * s, c.distance * k]
  const direction = [x, -s * c.distance + k * y, -k * c.distance - s * y]
  const t = (z - position[2]) / direction[2]
  return [position[0] + direction[0] * t, position[1] + direction[1] * t]
}

export function planeToScreen(c: Camera, x: number, y: number, z: number): [number, number] {
  const s = Math.sin(c.tilt)
  const k = Math.cos(c.tilt)
  const dx = x - c.width / 2
  const dy = y - (c.height / 2 + c.distance * s)
  const dz = z - c.distance * k
  const depth = -s * dy - k * dz
  return [
    c.width / 2 + (dx * c.distance) / depth,
    c.height / 2 + ((k * dy - s * dz) * c.distance) / depth,
  ]
}
