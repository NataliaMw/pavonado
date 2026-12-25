export const AMBIENT = 22
export const MAX_THICKNESS = 200
export const REFERENCE_SECONDS = 2.2
export const GROWTH_ORDER = 5
export const COLOURING_FLOOR = 180
export const SECOND_ORDER_FROM = 131
const SECOND_ORDER_PACE = 0.12

export const TEMPER_STEPS = [
  { name: 'light straw', celsius: 205, nm: 82, target: '#D8C27A' },
  { name: 'dark straw', celsius: 225, nm: 91, target: '#B88A3E' },
  { name: 'brown', celsius: 260, nm: 102, target: '#8A5A32' },
  { name: 'purple', celsius: 282, nm: 114, target: '#6E3F6B' },
  { name: 'dark blue', celsius: 310, nm: 123, target: '#23346F' },
  { name: 'light blue', celsius: 335, nm: 131, target: '#6F93B5' },
] as const

const CURVE: readonly (readonly [number, number])[] = [
  [COLOURING_FLOOR, 0],
  ...TEMPER_STEPS.map((step) => [step.celsius, step.nm] as const),
  [380, 156],
  [460, 180],
]

const TABLE_TOP = 480

function interpolate(celsius: number): number {
  if (celsius <= CURVE[0][0]) return 0
  for (let i = 1; i < CURVE.length; i++) {
    const [t1, d1] = CURVE[i]
    if (celsius <= t1) {
      const [t0, d0] = CURVE[i - 1]
      return d0 + ((d1 - d0) * (celsius - t0)) / (t1 - t0)
    }
  }
  return CURVE[CURVE.length - 1][1]
}

export const REFERENCE_POWER = Float64Array.from({ length: TABLE_TOP + 1 }, (_, t) => interpolate(t) ** GROWTH_ORDER)

export function grow(thickness: number, celsius: number, seconds: number): number {
  if (celsius <= COLOURING_FLOOR) return thickness
  const reference = REFERENCE_POWER[celsius >= TABLE_TOP ? TABLE_TOP : celsius | 0]
  const squared = thickness * thickness
  const gained = squared * squared * thickness + (reference * seconds) / REFERENCE_SECONDS
  const free = gained ** (1 / GROWTH_ORDER)
  const knee = Math.max(thickness, SECOND_ORDER_FROM)
  const next = free <= knee ? free : knee + (free - knee) * SECOND_ORDER_PACE
  return next > MAX_THICKNESS ? MAX_THICKNESS : next > thickness ? next : thickness
}
