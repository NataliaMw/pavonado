import { MAX_THICKNESS, TEMPER_STEPS } from '../sim/oxide'

export type Rgb = [number, number, number]

const BARE_STEEL = '#B9BCBD'
const SECOND_ORDER: [number, string][] = [
  [137, '#8FB3A2'],
  [144, '#B9AE72'],
  [151, '#97787A'],
  [164, '#62656A'],
  [200, '#4E5054'],
]
const FILM = { n: 3.2, k: 0.197, dispersion: -1 }
const STEEL = { n: 3.48, k: 1.85, slope: -0.528 }
const SATURATION_GAIN = 2.33
const SECOND_ORDER_FROM = 132

type Complex = [number, number]

const lobe = (x: number, mean: number, left: number, right: number) =>
  Math.exp(-0.5 * ((x - mean) / (x < mean ? left : right)) ** 2)

const matching = (l: number): Rgb => [
  1.056 * lobe(l, 599.8, 37.9, 31) + 0.362 * lobe(l, 442, 16, 26.7) - 0.065 * lobe(l, 501.1, 20.4, 26.2),
  0.821 * lobe(l, 568.8, 46.9, 40.5) + 0.286 * lobe(l, 530.9, 16.3, 31.1),
  1.217 * lobe(l, 437, 11.8, 36) + 0.681 * lobe(l, 459, 26, 13.8),
]

const WAVELENGTHS = Array.from({ length: 35 }, (_, i) => 390 + i * 10)

const multiply = (a: Complex, b: Complex): Complex => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]]
const divide = (a: Complex, b: Complex): Complex => {
  const q = b[0] * b[0] + b[1] * b[1]
  return [(a[0] * b[0] + a[1] * b[1]) / q, (a[1] * b[0] - a[0] * b[1]) / q]
}
const add = (a: Complex, b: Complex): Complex => [a[0] + b[0], a[1] + b[1]]
const subtract = (a: Complex, b: Complex): Complex => [a[0] - b[0], a[1] - b[1]]

function reflectance(wavelength: number, nm: number): number {
  const film: Complex = [FILM.n + FILM.dispersion * (1e5 / (wavelength * wavelength) - 0.33), FILM.k]
  const steel: Complex = [STEEL.n, STEEL.k + (STEEL.slope * (wavelength - 550)) / 340]
  const outer = divide(subtract([1, 0], film), add([1, 0], film))
  const inner = divide(subtract(film, steel), add(film, steel))
  const phase = multiply([(4 * Math.PI * nm) / wavelength, 0], film)
  const decay = Math.exp(-phase[1])
  const travelled = multiply(inner, [decay * Math.cos(phase[0]), decay * Math.sin(phase[0])])
  const r = divide(add(outer, travelled), add([1, 0], multiply(outer, travelled)))
  return r[0] * r[0] + r[1] * r[1]
}

const NORMALISER = WAVELENGTHS.reduce<Rgb>(
  (sum, l) => matching(l).map((v, i) => sum[i] + v) as Rgb,
  [0, 0, 0],
)

function filmRgb(nm: number): Rgb {
  const xyz: Rgb = [0, 0, 0]
  for (const l of WAVELENGTHS) {
    const r = reflectance(l, nm)
    matching(l).forEach((v, i) => (xyz[i] += v * r))
  }
  const x = (xyz[0] / NORMALISER[0]) * 0.9505
  const y = xyz[1] / NORMALISER[1]
  const z = (xyz[2] / NORMALISER[2]) * 1.089
  return [
    3.2406 * x - 1.5372 * y - 0.4986 * z,
    -0.9689 * x + 1.8758 * y + 0.0415 * z,
    0.0557 * x - 0.204 * y + 1.057 * z,
  ]
}

export const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
export const toSrgb = (v: number) => {
  const c = Math.min(1, Math.max(0, v))
  return c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055
}
export const hexToRgb = (hex: string): Rgb =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as Rgb
export const hexToLinear = (hex: string): Rgb => hexToRgb(hex).map(toLinear) as Rgb

export const luminance = (c: Rgb) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]

const bare = hexToLinear(BARE_STEEL)
const substrate = filmRgb(0)

function interference(nm: number): Rgb {
  return filmRgb(nm).map((v, i) => bare[i] * Math.max(0, v / substrate[i]) ** SATURATION_GAIN) as Rgb
}

const brightnessKnots: [number, number][] = [
  ...TEMPER_STEPS.map((s): [number, number] => [
    s.nm,
    luminance(hexToLinear(s.target)) / luminance(interference(s.nm)),
  ]),
  [MAX_THICKNESS, 1],
]

function brightness(nm: number): number {
  const i = brightnessKnots.findIndex(([d]) => d >= nm)
  if (i === 0) return brightnessKnots[0][1]
  if (i < 0) return 1
  const [d0, g0] = brightnessKnots[i - 1]
  const [d1, g1] = brightnessKnots[i]
  return g0 + ((g1 - g0) * (nm - d0)) / (d1 - d0)
}

const FAINT_FROM = 56
const FIRST_STEP = TEMPER_STEPS[0].nm

const smooth = (from: number, to: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)))
  return t * t * (3 - 2 * t)
}

function calibrated(nm: number): Rgb {
  return interference(nm).map((v) => v * brightness(nm)) as Rgb
}

export function oxideColour(nm: number): Rgb {
  const straw = calibrated(FIRST_STEP)
  const onset = smooth(FAINT_FROM, FIRST_STEP, nm)
  const film = nm < FIRST_STEP ? (bare.map((v, i) => v + (straw[i] - v) * onset) as Rgb) : calibrated(nm)
  return secondOrder(film, nm)
}

function secondOrder(film: Rgb, nm: number): Rgb {
  if (nm <= SECOND_ORDER_FROM) return film.map((v) => Math.min(1, v)) as Rgb
  let from = SECOND_ORDER_FROM
  let colour = calibrated(SECOND_ORDER_FROM)
  for (const [to, hex] of SECOND_ORDER) {
    const next = hexToLinear(hex)
    if (nm <= to) return colour.map((v, i) => v + (next[i] - v) * smooth(from, to, nm)) as Rgb
    from = to
    colour = next
  }
  return colour
}

export const LUT_SIZE = 256

export function buildTintTable(): Float32Array {
  const table = new Float32Array(LUT_SIZE * 3)
  for (let i = 0; i < LUT_SIZE; i++) {
    const colour = oxideColour((i / (LUT_SIZE - 1)) * MAX_THICKNESS)
    colour.forEach((v, c) => (table[i * 3 + c] = v / bare[c]))
  }
  return table
}

export const BARE_LINEAR = bare

export function hue([r, g, b]: Rgb): number {
  const max = Math.max(r, g, b)
  const chroma = max - Math.min(r, g, b)
  if (!chroma) return 0
  const h = max === r ? ((g - b) / chroma) % 6 : max === g ? (b - r) / chroma + 2 : (r - g) / chroma + 4
  return (h * 60 + 360) % 360
}
