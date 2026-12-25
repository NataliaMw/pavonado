const FONT = '800 {size}px Overpass'

function struckMask(text: string, width: number, height: number, size: number): Float32Array {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.font = FONT.replace('{size}', String(size))
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.letterSpacing = `${size * 0.08}px`
  ctx.filter = 'blur(0.6px)'
  ctx.fillStyle = '#fff'
  ctx.fillText(text, width / 2 + size * 0.04, height / 2 + size * 0.07, width * 0.9)
  const { data } = ctx.getImageData(0, 0, width, height)
  return Float32Array.from({ length: width * height }, (_, i) => data[i * 4 + 3] / 255)
}

const fract = (v: number) => v - Math.floor(v)
const speckle = (x: number, y: number) => fract(Math.sin(x * 12.9898 + y * 78.233) * 43758.5453)

export function brassTag(text: string, width: number, height: number, pressed: boolean): HTMLCanvasElement {
  const ratio = Math.min(devicePixelRatio || 1, 2)
  const w = Math.max(1, Math.round(width * ratio))
  const h = Math.max(1, Math.round(height * ratio))
  const size = Math.round(Math.min(h * 0.5, (w / (text.length + 1)) * 1.45))
  const mask = struckMask(text, w, h, size)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  const image = ctx.createImageData(w, h)
  const radius = h * 0.16
  const offset = Math.max(1, Math.round(ratio))
  const depth = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : mask[y * w + x])
  for (let y = 0; y < h; y++) {
    const streak = speckle(0, y)
    for (let x = 0; x < w; x++) {
      const dx = Math.max(radius - x, x - (w - 1 - radius), 0)
      const dy = Math.max(radius - y, y - (h - 1 - radius), 0)
      const out = Math.hypot(dx, dy) - radius
      if (out > 0.5) continue
      const edge = Math.max(0, 1 + out / (2.2 * ratio))
      const facing = y < h / 2 || x < radius ? 1 : -1
      const reflect = 0.9 + 0.35 * Math.exp(-(((x / w - 0.28 + (y / h) * 0.12) / 0.2) ** 2))
      const brushed = 1 + (streak - 0.5) * 0.14 + (speckle(x >> 2, y) - 0.5) * 0.06
      let light = reflect * brushed + edge * facing * 0.38 - (pressed ? 0.3 : 0)
      const ink = depth(x, y)
      const rim = ink - depth(x - offset, y - offset)
      light = light * (1 - ink * 0.82) - Math.max(rim, 0) * 0.25 + Math.max(-rim, 0) * 0.55
      const i = (y * w + x) * 4
      image.data[i] = 172 * light
      image.data[i + 1] = 138 * light
      image.data[i + 2] = 78 * light
      image.data[i + 3] = 255 * Math.min(1, 0.5 - out)
    }
  }
  ctx.putImageData(image, 0, 0)
  return canvas
}
