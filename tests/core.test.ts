import { describe, expect, it } from 'vitest'
import { BARE_LINEAR, hexToRgb, hue, oxideColour, toSrgb, type Rgb } from '../src/color/film'
import { decode, encode, snapshot } from '../src/sim/codec'
import { restore } from '../src/app/storage'
import { BOILS_AT, FLASHES_AT, dropState, newDrop, stepDrop } from '../src/sim/drop'
import { TEMPER_STEPS, grow } from '../src/sim/oxide'
import { Plate, STEP, engraveFirstGroove } from '../src/sim/plate'
import { reflection, windowCover } from '../src/app/light'
import { follow, rest } from '../src/app/spring'
import { camera, planeToScreen, screenToPlane } from '../src/render/camera'
import { PROPS, benchLayout } from '../src/app/layout'

const SIZE = 512
const CENTRE = 256

const burn = (plate: Plate, seconds: number, x = CENTRE, y = CENTRE) => {
  for (let t = 0; t < seconds; t += STEP) {
    plate.torch({ x, y }, STEP)
    plate.step()
  }
}
const wait = (plate: Plate, seconds: number) => {
  for (let t = 0; t < seconds; t += STEP) plate.step()
}
const at = (plate: Plate, x: number, y = CENTRE) => plate.thickness[y * plate.width + x]
const radius = (plate: Plate, nm: number = TEMPER_STEPS[0].nm) => {
  let r = 0
  for (let x = CENTRE; x < SIZE; x++) if (at(plate, x) >= nm) r = x - CENTRE
  return r
}
const srgb = (nm: number) => oxideColour(nm).map(toSrgb) as Rgb
const hueGap = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180)

describe('oxide law', () => {
  const hold = (celsius: number, seconds: number) => {
    let thickness = 0
    for (let t = 0; t < seconds; t += STEP) thickness = grow(thickness, celsius, STEP)
    return thickness
  }

  it('gives a low temperature held much longer a later colour than a short touch', () => {
    expect(hold(225, 1)).toBeLessThan(TEMPER_STEPS[2].nm)
    expect(hold(225, 30)).toBeGreaterThan(TEMPER_STEPS[2].nm)
  })

  it('never thins', () => {
    const thick = hold(310, 3)
    expect(grow(thick, 200, 10)).toBeGreaterThanOrEqual(thick)
    expect(grow(thick, 20, 10)).toBe(thick)
  })
})

describe('interference colour', () => {
  it('matches the temper chart hue within 20 degrees at every saturated step', () => {
    const measured = TEMPER_STEPS.map((step) => ({
      name: step.name,
      nm: step.nm,
      hue: Math.round(hue(srgb(step.nm))),
      target: Math.round(hue(hexToRgb(step.target))),
    }))
    console.table(measured)
    for (const step of measured) expect(hueGap(step.hue, step.target)).toBeLessThanOrEqual(20)
  })

  it('leaves bare steel bare', () => {
    oxideColour(0).forEach((v, i) => expect(v).toBeCloseTo(BARE_LINEAR[i], 3))
  })
})

describe('the plate', () => {
  it('rings one spot with straw, brown, purple and blue from the outside in', () => {
    const plate = new Plate(SIZE, SIZE)
    burn(plate, 3.2)
    wait(plate, 4)
    const radii = [0, 2, 3, 4].map((i) => radius(plate, TEMPER_STEPS[i].nm))
    expect(radii[0]).toBeGreaterThan(radii[1])
    expect(radii[1]).toBeGreaterThan(radii[2])
    expect(radii[2]).toBeGreaterThan(radii[3])
    expect(radii[3]).toBeGreaterThan(0)
  })

  it('keeps colouring outward for over a second after the flame lifts, then stops, and never goes back', () => {
    const plate = new Plate(SIZE, SIZE)
    burn(plate, 1.5)
    const radii = [radius(plate, 70)]
    const ticks = Math.round(8 / STEP)
    const second = Math.round(1 / STEP)
    let previous = plate.thickness.slice()
    let thinned = 0
    for (let tick = 1; tick <= ticks; tick++) {
      plate.step()
      for (let i = 0; i < previous.length; i++) if (plate.thickness[i] < previous[i]) thinned++
      previous = plate.thickness.slice()
      radii.push(radius(plate, 70))
    }
    const final = radii[ticks]
    expect(thinned).toBe(0)
    expect(final).toBeGreaterThan(radii[0])
    expect(radii.findIndex((r) => r === final) * STEP).toBeGreaterThanOrEqual(1)
    expect(radii[ticks - second * 2]).toBe(final)
    console.log('radius after lift, per half second', radii.filter((_, i) => i % Math.round(second / 2) === 0).join(' '))
  })

  it('is stopped by a groove while the open side colours', () => {
    const plate = new Plate(SIZE, SIZE)
    const groove = CENTRE + 40
    plate.engrave({ x: groove, y: 0 }, { x: groove, y: SIZE - 1 })
    burn(plate, 5)
    wait(plate, 5)
    expect(at(plate, groove + 10)).toBe(0)
    expect(at(plate, CENTRE - 50)).toBeGreaterThanOrEqual(TEMPER_STEPS[0].nm)
  })

  it('returns to bare only under the grinding stone, which leaves its own grain', () => {
    const plate = new Plate(SIZE, SIZE)
    burn(plate, 3)
    plate.grind({ x: CENTRE, y: CENTRE }, 10, Math.PI / 4)
    expect(at(plate, CENTRE)).toBe(0)
    expect(plate.grain[CENTRE * SIZE + CENTRE]).toBeGreaterThan(0)
    expect(plate.grain[(CENTRE - 8) * SIZE + CENTRE]).not.toBe(plate.grain[(CENTRE + 8) * SIZE + CENTRE + 4])
    expect(at(plate, CENTRE + 20)).toBeGreaterThan(0)
  })

  it('does not colour under clay', () => {
    const plate = new Plate(SIZE, SIZE)
    plate.paintClay({ x: CENTRE, y: CENTRE }, { x: CENTRE, y: CENTRE }, 12)
    burn(plate, 3)
    expect(at(plate, CENTRE)).toBe(0)
  })

  it('stays cooler beside a brass block', () => {
    const open = new Plate(SIZE, SIZE)
    const sunk = new Plate(SIZE, SIZE)
    sunk.toggleSink({ x: CENTRE + 40, y: CENTRE }, 10, 50)
    burn(open, 3)
    burn(sunk, 3)
    expect(sunk.celsiusAt(CENTRE + 60, CENTRE)).toBeLessThan(open.celsiusAt(CENTRE + 60, CENTRE) - 20)
    sunk.toggleSink({ x: CENTRE + 40, y: CENTRE }, 10, 50)
    expect(sunk.cover.some((c) => c !== 0)).toBe(false)
  })

  it('is cooled by the wet rag without losing colour', () => {
    const plate = new Plate(SIZE, SIZE)
    burn(plate, 3)
    const colour = at(plate, CENTRE)
    for (let t = 0; t < 1; t += STEP) plate.wetRag({ x: CENTRE, y: CENTRE }, 60, STEP)
    expect(plate.celsiusAt(CENTRE, CENTRE)).toBeLessThan(40)
    expect(at(plate, CENTRE)).toBe(colour)
  })

  it('turns grey when badly overheated', () => {
    const plate = new Plate(SIZE, SIZE)
    burn(plate, 18)
    expect(at(plate, CENTRE)).toBeGreaterThan(145)
    expect(plate.celsiusAt(CENTRE, CENTRE)).toBeGreaterThan(330)
  })

  it('starts with one engraved groove', () => {
    const plate = new Plate(SIZE, SIZE)
    engraveFirstGroove(plate)
    expect(plate.cover.some((c) => c === 1)).toBe(true)
  })

  it('survives saving and loading', () => {
    const plate = new Plate(SIZE, SIZE)
    engraveFirstGroove(plate)
    burn(plate, 2)
    const shot = snapshot(plate)
    expect(decode(encode(shot))).toEqual(shot)
    const back = restore(shot)
    expect(at(back, CENTRE)).toBeCloseTo(at(plate, CENTRE), -1)
    expect(back.cover.some((c) => c === 1)).toBe(true)
    expect(back.heat.linkX.some((link) => link < 0.01)).toBe(true)
  })
})

describe('the water drop', () => {
  it('sits, dances or vanishes with the temperature under it', () => {
    expect(dropState(BOILS_AT - 1)).toBe('sits')
    expect(dropState(BOILS_AT + 1)).toBe('dances')
    expect(dropState(FLASHES_AT + 1)).toBe('vanishes')
  })

  it('stays on cold steel and is gone quickly on very hot steel', () => {
    const plate = new Plate(SIZE, SIZE)
    const cold = stepDrop(newDrop(CENTRE, CENTRE), plate, 5, () => 0.5)
    expect(cold?.size).toBe(newDrop(0, 0).size)
    burn(plate, 4)
    let drop: ReturnType<typeof newDrop> | null = newDrop(CENTRE, CENTRE)
    for (let t = 0; t < 1.5 && drop; t += STEP) drop = stepDrop(drop, plate, STEP, () => 0.5)
    expect(drop).toBeNull()
  })
})

describe('hands and screen', () => {
  it('keeps the flame spring stable on slow frames', () => {
    let spring = rest(0, 0)
    for (let i = 0; i < 40; i++) spring = follow(spring, 100, 50, 0.1)
    expect(spring.x).toBeCloseTo(100, 1)
    expect(spring.y).toBeCloseTo(50, 1)
  })

  it('maps the screen to the bench and back', () => {
    const view = camera(1440, 900, 0.27)
    const [x, y] = screenToPlane(view, 200, 700, 14)
    const [sx, sy] = planeToScreen(view, x, y, 14)
    expect(sx).toBeCloseTo(200, 5)
    expect(sy).toBeCloseTo(700, 5)
  })

  it('gives the plate most of the height and keeps the tools off it', () => {
    const layout = benchLayout(1440, 900, 1, false)
    expect(layout.plate.h / 900).toBeGreaterThan(0.84)
    for (const prop of PROPS) {
      const { hit } = layout.slots[prop]
      const apart = hit.x + hit.w <= layout.plate.x || hit.x >= layout.plate.x + layout.plate.w
      expect(apart, prop).toBe(true)
    }
  })

  it('keeps the window on at least a third of the steel at any tilt', () => {
    for (let x = -2; x <= 2; x += 0.25) {
      for (let y = -2; y <= 2; y += 0.25) {
        const light = reflection([x, y])
        expect(windowCover(light)).toBeGreaterThan(1 / 3)
        expect(Math.abs(light.sheen)).toBeLessThan(0.5)
      }
    }
  })

  it('keeps plate and tools inside the screen at both widths', () => {
    for (const [width, height, aspect] of [[1440, 900, 1], [390, 844, 0.62]]) {
      const layout = benchLayout(width, height, aspect, true)
      for (const rect of [layout.plate, layout.reference, ...PROPS.map((t) => layout.slots[t].tag), ...layout.nails]) {
        expect(rect.x).toBeGreaterThanOrEqual(0)
        expect(rect.x + rect.w).toBeLessThanOrEqual(width)
        expect(rect.y + rect.h).toBeLessThanOrEqual(height)
      }
    }
  })
})
