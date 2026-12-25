import { describe, expect, it } from 'vitest'
import { decode, encode, snapshot } from '../src/sim/codec'
import { Cover, Plate, STEP, engraveFirstGroove, turnPlate } from '../src/sim/plate'

const SIZE = 512
const MID = 256

const burn = (plate: Plate, seconds: number, x = MID, y = MID) => {
  for (let t = 0; t < seconds; t += STEP) {
    plate.torch({ x, y }, STEP)
    plate.step()
  }
}
const at = (plate: Plate, x: number, y = MID) => plate.thickness[y * plate.width + x]

describe('groove under a close flame', () => {
  it('keeps the far side bare with the flame 10 cells away', () => {
    const plate = new Plate(SIZE, SIZE)
    const groove = MID + 10
    plate.engrave({ x: groove, y: 0 }, { x: groove, y: SIZE - 1 })
    burn(plate, 5)
    for (let t = 0; t < 5; t += STEP) plate.step()
    expect(at(plate, groove + 5)).toBe(0)
    expect(at(plate, groove + 20)).toBe(0)
    expect(at(plate, MID - 30)).toBeGreaterThan(80)
  })

  it('keeps two sides unequal near the lower end of the first groove', () => {
    const plate = new Plate(SIZE, SIZE)
    engraveFirstGroove(plate)
    const y = Math.round(SIZE * 0.74)
    let groove = 0
    for (let x = 250; x < SIZE; x++) if (plate.cover[y * SIZE + x] === Cover.groove) { groove = x; break }
    burn(plate, 3, groove - 12, y)
    expect(plate.celsiusAt(groove - 40, y)).toBeGreaterThan(plate.celsiusAt(groove + 34, y) * 2)
  })

  it('still heats both sides when the flame sits on the groove', () => {
    const plate = new Plate(SIZE, SIZE)
    plate.engrave({ x: MID, y: 0 }, { x: MID, y: SIZE - 1 })
    burn(plate, 3)
    expect(at(plate, MID - 15)).toBeGreaterThan(0)
    expect(at(plate, MID + 15)).toBeGreaterThan(0)
  })
})

describe('overheating', () => {
  it('leaves a held spot short of grey for eight seconds and past it by eighteen', () => {
    const plate = new Plate(SIZE, SIZE)
    burn(plate, 8)
    expect(at(plate, MID)).toBeLessThan(137)
    burn(plate, 10)
    expect(at(plate, MID)).toBeGreaterThan(145)
  })
})

describe('grinding', () => {
  it('feathers the rim instead of cutting a hard edge', () => {
    const plate = new Plate(SIZE, SIZE)
    plate.thickness.fill(100)
    plate.grind({ x: MID, y: MID }, 30, 0)
    expect(at(plate, MID)).toBe(0)
    expect(at(plate, MID + 23)).toBeGreaterThan(5)
    expect(at(plate, MID + 23)).toBeLessThan(95)
    expect(at(plate, MID + 31)).toBe(100)
  })
})

describe('turning the plate', () => {
  it('keeps every colour and the groove', () => {
    const plate = new Plate(400, 660)
    engraveFirstGroove(plate)
    burn(plate, 2, 150, 300)
    const turned = turnPlate(plate)
    expect([turned.width, turned.height]).toEqual([660, 400])
    expect(turned.thickness.reduce((a, b) => a + b)).toBeCloseTo(plate.thickness.reduce((a, b) => a + b), 0)
    expect(turned.cover.filter((c) => c === Cover.groove).length).toBe(plate.cover.filter((c) => c === Cover.groove).length)
    const back = turnPlate(turnPlate(turnPlate(turned)))
    expect(back.thickness).toEqual(plate.thickness)
  })
})

describe('growth order', () => {
  it('remembers which spot was painted first, through saving', () => {
    const plate = new Plate(SIZE, SIZE)
    burn(plate, 2, 100, MID)
    burn(plate, 2, 400, MID)
    const shot = decode(encode(snapshot(plate)))
    const order = (x: number) => shot.order![(MID >> 1) * shot.width + (x >> 1)]
    expect(order(100)).toBeGreaterThan(0)
    expect(order(400)).toBeGreaterThan(order(100))
  })
})
