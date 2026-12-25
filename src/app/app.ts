import samplesJson from '../samples/data.json'
import { camera, screenToPlane } from '../render/camera'
import { Flat } from '../render/flat'
import { BENCH_TILT, PLATE_DEPTH, Scene, benchPlate } from '../render/scene'
import type { PlateHandle, PlateView, Stage } from '../render/stage'
import { decode, snapshot, type Snapshot } from '../sim/codec'
import { newDrop, stepDrop, dropState, type Drop } from '../sim/drop'
import { Cover, Plate, STEP, engraveFirstGroove, type Point } from '../sim/plate'
import { Sound } from './audio'
import { follow, rest, type Spring } from './spring'
import { TOOLS, TOOL_LABELS, benchLayout, fit, isNarrow, plateBox, type BenchLayout, type Rect, type Tool } from './layout'
import { HEAT_SCALE, Recorder } from './replay'
import { RACK_CAPACITY, loadRack, restore, saveRack } from './storage'
import { brassTag } from './tags'

type Room = 'bench' | 'lifted' | 'rack'

interface Sample {
  name: string
  plate: Snapshot
}

const SAMPLES: Sample[] = samplesJson.map((s) => ({ name: s.name, plate: decode(s) }))
const TOUCH_OFFSET = 56
const REPLAY_SECONDS = 9
const RADIUS = { rag: 34, stone: 26, clay: 15, sinkWidth: 52, sinkHeight: 16 }

export class App {
  private readonly scene: Stage
  private readonly sound = new Sound()
  private readonly recorder = new Recorder()
  private readonly reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
  private plate: Plate
  private textures: PlateHandle
  private layout!: BenchLayout
  private slab!: Rect
  private room: Room = 'bench'
  private tool: Tool = 'torch'
  private reference: number | null = null
  private rack: Snapshot[] = loadRack()
  private hung: PlateHandle[] = []
  private samples: PlateHandle[] = []
  private viewing: { textures: PlateHandle; saved: number | null } | null = null
  private replay: { textures: PlateHandle; elapsed: number; frame: number } | null = null
  private drop: Drop | null = null
  private cursor: Point = { x: 0, y: 0 }
  private flame: Spring = rest(0, 0)
  private pressure = 0
  private active = false
  private hovering = false
  private offset = 0
  private stroke: Point | null = null
  private strokeAngle = 0
  private lean: [number, number] = [0, 0]
  private leanTarget: [number, number] = [0, 0]
  private keys = new Set<string>()
  private last = performance.now()
  private owed = 0
  private time = 0
  private dirty = true
  readonly frames: number[] = []
  readonly work: number[] = []

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly tags: HTMLElement,
    private readonly status: HTMLElement,
  ) {
    const scene: Stage = Scene.create(canvas) ?? new Flat(canvas)
    this.scene = scene
    const size = plateBox(innerWidth, innerHeight, false)
    this.plate = freshPlate(isNarrow(innerWidth, innerHeight) ? size.w / size.h : 1)
    this.textures = scene.textures(this.plate.width, this.plate.height)
    this.samples = SAMPLES.map((s) => this.hang(s.plate))
    this.hung = this.rack.map((s) => this.hang(s))
    this.listen()
    this.resize()
    this.cursor = { x: this.layout.plate.x + this.layout.plate.w * 0.45, y: this.layout.plate.y + this.layout.plate.h * 0.5 }
    this.flame = rest(this.cursor.x, this.cursor.y)
    Object.assign(window, { pavonado: this.probe() })
    requestAnimationFrame(this.tick)
  }

  private probe() {
    return {
      renderer: this.scene.renderer,
      frames: this.frames,
      work: this.work,
      plate: () => this.plate,
      layout: () => this.layout,
      profile: () => {
        const clock = (run: () => void) => {
          const from = performance.now()
          for (let i = 0; i < 20; i++) run()
          return (performance.now() - from) / 20
        }
        const at = { x: this.plate.width / 2, y: this.plate.height / 2 }
        for (let i = 0; i < 180; i++) {
          this.plate.torch(at, STEP)
          this.plate.step()
        }
        const simulate = clock(() => this.plate.step())
        const draw = clock(() => {
          this.drawBench()
          this.scene.finish()
        })
        return { simulate, draw, box: { ...this.plate.heat.box } }
      },
      advance: (seconds: number, at?: Point) => {
        for (let t = 0; t < seconds; t += STEP) {
          if (at) this.plate.torch(this.toCell(at), STEP)
          this.plate.step()
          this.recorder.record(this.plate, STEP)
        }
        this.dirty = true
      },
    }
  }

  private hang(shot: Snapshot): PlateHandle {
    const textures = this.scene.textures(shot.width, shot.height)
    this.scene.uploadSnapshot(textures, shot)
    return textures
  }

  private resize = (): void => {
    const width = innerWidth
    const height = innerHeight
    const aspect = this.plate.width / this.plate.height
    this.layout = benchLayout(width, height, aspect, this.reference !== null)
    this.slab = benchPlate(this.layout.plate, width, height)
    this.scene.layout(width, height, this.layout, this.slab)
    this.buildTags()
    this.dirty = true
  }

  private buildTags(): void {
    this.tags.replaceChildren()
    const { layout } = this
    const nav = (i: number, text: string, label: string, run: () => void, pressed?: boolean) =>
      this.button(layout.nav[i], text, label, run, pressed)
    if (this.room === 'bench') {
      nav(0, 'HANG', 'Hang this plate on the rack and take a fresh one (H)', () => this.hangCurrent())
      nav(1, 'LIFT', 'Lift the plate to the window (L)', () => this.lift())
      nav(2, 'RACK', 'Open the wall rack and samples (W)', () => this.go('rack'))
      nav(3, this.sound.muted ? 'MUTED' : 'SOUND', 'Toggle sound (M)', () => this.toggleSound(), !this.sound.muted)
      TOOLS.forEach((tool, i) => {
        const slot = layout.slots[tool]
        const label = `${TOOL_LABELS[tool]} (${i + 1})`
        const choose = () => this.choose(tool)
        const pressed = tool === this.tool
        this.button(slot.tag, TOOL_LABELS[tool], label, choose, pressed)
        const hit = this.button(slot.hit, '', label, choose)
        hit.tabIndex = -1
        hit.setAttribute('aria-hidden', 'true')
      })
    } else if (this.room === 'lifted') {
      nav(0, 'BACK', 'Back to the bench (Escape)', () => this.go('bench'))
      nav(1, 'EXPORT', 'Save a PNG of this plate (E)', () => this.export())
      if (this.viewing) {
        if (this.viewing.saved !== null) {
          nav(2, 'TO BENCH', 'Put this plate back on the bench', () => this.takeDown(this.viewing!.saved!))
          nav(3, 'DISCARD', 'Remove this plate from the rack', () => this.discard(this.viewing!.saved!))
        }
      } else {
        nav(2, 'REPLAY', 'Replay the heat of this session (R)', () => this.startReplay())
        nav(3, this.sound.muted ? 'MUTED' : 'SOUND', 'Toggle sound (M)', () => this.toggleSound(), !this.sound.muted)
      }
    } else {
      nav(0, 'BACK', 'Back to the bench (Escape)', () => this.go('bench'))
      this.rackCells().forEach((cell, i) => {
        const sample = i < SAMPLES.length
        const saved = i - SAMPLES.length
        if (!sample && saved >= this.rack.length) return
        const open = sample ? () => this.compare(i) : () => this.view(saved)
        const name = sample ? SAMPLES[i].name : `PLATE ${saved + 1}`
        const label = sample ? `Hang the ${name} sample beside your plate` : `Look at saved plate ${saved + 1}`
        const tagWidth = Math.min(cell.w, 140)
        this.button({ x: cell.x + (cell.w - tagWidth) / 2, y: cell.y + cell.h + 8, w: tagWidth, h: layout.narrow ? 24 : 30 }, name, label, open)
        const hit = this.button(cell, '', label, open)
        hit.tabIndex = -1
        hit.setAttribute('aria-hidden', 'true')
      })
    }
    if (this.room === 'bench' && this.reference !== null) {
      const { reference } = layout
      const name = SAMPLES[this.reference].name
      this.button(reference, '', `Take down the ${name} sample`, () => this.compare(null))
      if (!layout.narrow) {
        this.button({ x: reference.x + reference.w / 2 - 62, y: reference.y + reference.h + 6, w: 124, h: 24 }, name, `Take down the ${name} sample`, () => this.compare(null)).tabIndex = -1
      }
    }
  }

  private button(rect: Rect, text: string, label: string, run: () => void, pressed?: boolean): HTMLButtonElement {
    const button = document.createElement('button')
    button.type = 'button'
    button.setAttribute('aria-label', label)
    button.title = label
    if (pressed !== undefined) button.setAttribute('aria-pressed', String(pressed))
    Object.assign(button.style, { left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.w}px`, height: `${rect.h}px` })
    if (text) button.append(brassTag(text, rect.w, rect.h, pressed === true))
    button.addEventListener('click', run)
    this.tags.append(button)
    return button
  }

  private announce(message: string): void {
    this.status.textContent = message
  }

  private go(room: Room): void {
    this.room = room
    this.active = false
    this.stopReplay()
    if (room !== 'lifted') this.viewing = null
    this.lean = this.leanTarget = [0, 0]
    this.buildTags()
    this.dirty = true
    this.announce(room === 'bench' ? 'At the bench' : room === 'lifted' ? 'Plate lifted to the window' : 'Wall rack')
  }

  private lift(): void {
    const motion = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> }
    void motion.requestPermission?.().catch(() => undefined)
    this.recorder.capture(this.plate)
    this.go('lifted')
  }

  private choose(tool: Tool): void {
    this.tool = tool
    this.buildTags()
    this.dirty = true
    this.announce(`${TOOL_LABELS[tool]} in hand`)
    this.canvas.focus({ preventScroll: true })
  }

  private toggleSound(): void {
    this.sound.toggle()
    this.buildTags()
  }

  private compare(sample: number | null): void {
    this.reference = sample
    this.room = 'bench'
    this.viewing = null
    this.resize()
    this.announce(sample === null ? 'Sample taken down' : `${SAMPLES[sample].name} sample hung beside your plate`)
  }

  private hangCurrent(): void {
    if (!hasWork(this.plate)) {
      this.announce('This plate is still bare')
      return
    }
    if (this.rack.length >= RACK_CAPACITY) {
      this.go('rack')
      this.announce('The rack is full. Discard a plate first.')
      return
    }
    const shot = snapshot(this.plate)
    if (!saveRack([...this.rack, shot])) {
      this.announce('This browser would not store the plate')
      return
    }
    this.rack.push(shot)
    this.hung.push(this.hang(shot))
    this.replacePlate(freshPlate(this.plate.width / this.plate.height))
    this.announce('Plate hung on the rack. Fresh plate on the bench.')
  }

  private replacePlate(plate: Plate): void {
    this.scene.discard(this.textures)
    this.plate = plate
    this.textures = this.scene.textures(plate.width, plate.height)
    this.drop = null
    this.recorder.clear()
    this.resize()
  }

  private view(saved: number): void {
    this.viewing = { textures: this.hung[saved], saved }
    this.go('lifted')
  }

  private takeDown(saved: number): void {
    const shot = this.rack[saved]
    const current = hasWork(this.plate) ? snapshot(this.plate) : null
    const next = this.rack.filter((_, i) => i !== saved)
    if (current) next.push(current)
    if (!saveRack(next)) return this.announce('This browser would not store the plate')
    this.rack = next
    this.scene.discard(this.hung.splice(saved, 1)[0])
    if (current) this.hung.push(this.hang(current))
    this.viewing = null
    this.room = 'bench'
    this.replacePlate(restore(shot))
  }

  private discard(saved: number): void {
    const next = this.rack.filter((_, i) => i !== saved)
    if (!saveRack(next)) return
    this.rack = next
    this.scene.discard(this.hung.splice(saved, 1)[0])
    this.go('rack')
  }

  private export(): void {
    const textures = this.viewing?.textures ?? this.textures
    if (!this.viewing) this.scene.upload(this.textures, this.plate)
    this.scene.picture(textures, 2048).toBlob((blob) => {
      if (!blob) return
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = 'pavonado-plate.png'
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 4000)
      this.announce('PNG saved')
    }, 'image/png')
  }

  private startReplay(): void {
    if (this.recorder.frames.length < 2) return this.announce('Nothing to replay yet')
    this.stopReplay()
    const { width, height } = this.recorder.frames[0].plate
    this.replay = { textures: this.scene.textures(width, height), elapsed: 0, frame: -1 }
    this.announce('Replaying the heat')
  }

  private stopReplay(): void {
    if (this.replay) this.scene.discard(this.replay.textures)
    this.replay = null
    this.dirty = true
  }

  private listen(): void {
    addEventListener('resize', this.resize)
    addEventListener('keydown', this.keyDown)
    addEventListener('keyup', (e) => {
      this.keys.delete(e.key)
      if (e.key === ' ' || e.key === 'Enter') this.release()
    })
    addEventListener('blur', () => {
      this.keys.clear()
      this.release()
    })
    this.canvas.addEventListener('pointerdown', this.pointerDown)
    this.canvas.addEventListener('pointermove', this.pointerMove)
    this.canvas.addEventListener('pointerup', () => this.release())
    this.canvas.addEventListener('pointercancel', () => this.release())
    this.canvas.addEventListener('pointerleave', () => (this.hovering = false))
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault())
    addEventListener('deviceorientation', (e) => {
      if (e.gamma === null || e.beta === null) return
      this.leanTarget = [clamp(e.gamma / 35, -1, 1), clamp((e.beta - 40) / 35, -1, 1)]
    })
  }

  private keyDown = (e: KeyboardEvent): void => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const onButton = e.target instanceof HTMLButtonElement
    const key = e.key.toLowerCase()
    if ((e.key === ' ' || e.key === 'Enter') && !onButton) {
      e.preventDefault()
      if (this.room === 'bench' && !e.repeat) this.press()
      if (this.room === 'lifted' && !e.repeat) this.sound.ring()
    } else if (e.key.startsWith('Arrow')) {
      e.preventDefault()
      this.keys.add(e.key)
      this.keys[e.shiftKey ? 'add' : 'delete']('Shift')
      this.hovering = true
      this.offset = 0
    } else if (e.key === 'Escape' && this.room !== 'bench') this.go('bench')
    else if (key === 'm') this.toggleSound()
    else if (this.room === 'bench') {
      const tool = TOOLS[Number(e.key) - 1]
      if (tool) this.choose(tool)
      else if (key === 'l') this.lift()
      else if (key === 'w') this.go('rack')
      else if (key === 'h') this.hangCurrent()
    } else if (this.room === 'lifted') {
      if (key === 'r' && !this.viewing) this.startReplay()
      else if (key === 'e') this.export()
    }
  }

  private pointerDown = (e: PointerEvent): void => {
    if (e.button !== 0) return
    this.canvas.setPointerCapture(e.pointerId)
    this.canvas.focus({ preventScroll: true })
    this.offset = e.pointerType === 'touch' || this.layout.narrow ? TOUCH_OFFSET : 0
    this.cursor = { x: e.clientX, y: e.clientY - this.offset }
    this.hovering = true
    if (this.room === 'lifted') {
      if (inside(this.liftedRect(), e.clientX, e.clientY)) this.sound.ring()
      this.pointerMove(e)
      return
    }
    if (this.room !== 'bench') return
    this.flame = rest(this.cursor.x, this.cursor.y)
    if (this.overPlate(this.cursor)) this.press()
  }

  private pointerMove = (e: PointerEvent): void => {
    this.hovering = true
    if (!this.active) this.offset = e.pointerType === 'touch' || this.layout.narrow ? TOUCH_OFFSET : 0
    this.cursor = { x: e.clientX, y: e.clientY - this.offset }
    const { plate } = this.layout
    const nx = (e.clientX - plate.x - plate.w / 2) / plate.w
    const ny = (e.clientY - plate.y - plate.h / 2) / plate.h
    if (this.room === 'lifted') {
      this.leanTarget = [clamp((e.clientX / innerWidth - 0.5) * 2, -1, 1), clamp((e.clientY / innerHeight - 0.5) * 2, -1, 1)]
    } else {
      const reach = Math.max(Math.abs(nx), Math.abs(ny))
      const weight = clamp((reach - 0.32) / 0.3, 0, 1)
      this.leanTarget = [clamp(nx, -1, 1) * weight, clamp(ny, -1, 1) * weight]
    }
  }

  private press(): void {
    this.active = true
    this.stroke = null
    const at = this.toCell(this.cursor)
    if (this.tool === 'brass') this.plate.toggleSink(at, RADIUS.sinkWidth, RADIUS.sinkHeight)
    if (this.tool === 'water') this.drop = newDrop(at.x, at.y)
    this.dirty = true
  }

  private release(): void {
    this.active = false
    this.stroke = null
  }

  private overPlate(at: Point): boolean {
    return inside(this.layout.plate, at.x, at.y, 14)
  }

  private toCell(at: Point): Point {
    const cam = camera(innerWidth, innerHeight, BENCH_TILT)
    const [x, y] = screenToPlane(cam, at.x, at.y, PLATE_DEPTH)
    return {
      x: ((x - this.slab.x) / this.slab.w) * this.plate.width,
      y: ((y - this.slab.y) / this.slab.h) * this.plate.height,
    }
  }

  private moveCursorByKeys(seconds: number): void {
    const speed = (this.keys.has('Shift') ? 460 : 170) * seconds
    const dx = Number(this.keys.has('ArrowRight')) - Number(this.keys.has('ArrowLeft'))
    const dy = Number(this.keys.has('ArrowDown')) - Number(this.keys.has('ArrowUp'))
    if (!dx && !dy) return
    const { plate } = this.layout
    this.cursor = {
      x: clamp(this.cursor.x + dx * speed, plate.x, plate.x + plate.w),
      y: clamp(this.cursor.y + dy * speed, plate.y, plate.y + plate.h),
    }
    this.dirty = true
  }

  private applyTool(seconds: number): void {
    const at = this.toCell(this.cursor)
    const from = this.stroke ?? at
    const travelled = Math.hypot(at.x - from.x, at.y - from.y)
    if (travelled > 1.5) this.strokeAngle = Math.atan2(at.y - from.y, at.x - from.x)
    switch (this.tool) {
      case 'torch':
        this.plate.torch(this.toCell(this.flame), seconds)
        break
      case 'rag':
        this.plate.wetRag(at, RADIUS.rag, seconds)
        break
      case 'engraver':
        this.plate.engrave(from, at)
        break
      case 'clay':
        this.plate.paintClay(from, at, RADIUS.clay)
        break
      case 'stone':
        this.plate.grind(at, RADIUS.stone, this.stroke && travelled > 0.2 ? this.strokeAngle : 0.8)
        break
    }
    this.stroke = at
  }

  private simulate(seconds: number): void {
    this.owed = Math.min(this.owed + seconds, STEP * 2)
    while (this.owed >= STEP) {
      this.owed -= STEP
      const working = this.active && this.room === 'bench'
      if (working) this.applyTool(STEP)
      if (!this.plate.warm && !working && !this.drop) continue
      const before = this.drop
      this.plate.step()
      if (this.drop) this.drop = stepDrop(this.drop, this.plate, STEP, Math.random)
      this.sound.quench(this.sizzle(before))
      this.recorder.record(this.plate, STEP)
      this.dirty = true
    }
  }

  private sizzle(drop: Drop | null): number {
    const rag = this.active && this.tool === 'rag' ? clamp((this.plate.celsiusAt(this.toCell(this.cursor).x, this.toCell(this.cursor).y) - 70) / 160, 0, 1) : 0
    const water = drop && dropState(this.plate.celsiusAt(drop.x, drop.y)) !== 'sits' ? 0.7 : 0
    return Math.max(rag, water)
  }

  private animate(seconds: number): void {
    const flaming = this.active && this.tool === 'torch' && this.room === 'bench'
    this.pressure = clamp(this.pressure + (flaming ? seconds * 9 : -seconds * 14), 0, 1)
    this.flame = this.reducedMotion.matches
      ? rest(this.cursor.x, this.cursor.y)
      : follow(this.flame, this.cursor.x, this.cursor.y, seconds)
    this.sound.torch(this.pressure, Math.hypot(this.cursor.x - this.flame.x, this.cursor.y - this.flame.y))
    const ease = this.reducedMotion.matches ? 1 : Math.min(1, seconds * 7)
    const next: [number, number] = [
      this.lean[0] + (this.leanTarget[0] - this.lean[0]) * ease,
      this.lean[1] + (this.leanTarget[1] - this.lean[1]) * ease,
    ]
    if (Math.hypot(next[0] - this.lean[0], next[1] - this.lean[1]) > 0.0004) this.dirty = true
    this.lean = next
  }

  private tick = (now: number): void => {
    const elapsed = (now - this.last) / 1000
    this.last = now
    const seconds = Math.min(elapsed, 0.1)
    this.time += seconds
    this.frames.push(elapsed * 1000)
    if (this.frames.length > 600) this.frames.shift()
    const started = performance.now()
    this.moveCursorByKeys(seconds)
    this.simulate(seconds)
    this.animate(seconds)
    this.draw(seconds)
    this.work.push(performance.now() - started)
    if (this.work.length > 600) this.work.shift()
    requestAnimationFrame(this.tick)
  }

  private draw(seconds: number): void {
    const animated = this.pressure > 0 || this.hovering || this.drop !== null || this.replay !== null
    if (!this.dirty && !animated) return
    this.dirty = false
    if (this.room === 'bench') this.drawBench()
    else if (this.room === 'lifted') this.drawLifted(seconds)
    else this.drawRack()
  }

  private plateView(rect: Rect, extra: Partial<PlateView> = {}): PlateView {
    return { rect, depth: 0, tilt: 0, lean: [0, 0], window: [0, 0], time: this.time, ...extra }
  }

  private dropUniform(rect: Rect): [number, number, number, number] | undefined {
    if (!this.drop) return
    const scale = rect.w / this.plate.width
    return [this.drop.x * scale, this.drop.y * scale, this.drop.size * scale, this.reducedMotion.matches ? 0 : this.drop.agitation]
  }

  private drawBench(): void {
    const { scene, layout } = this
    scene.upload(this.textures, this.plate)
    scene.background('bench')
    scene.plate(this.textures, {
      rect: this.slab,
      depth: PLATE_DEPTH,
      tilt: BENCH_TILT,
      lean: [this.lean[0] * 0.25, this.lean[1] * 0.25],
      window: [-this.lean[0] * 0.3, -this.lean[1] * 0.3],
      time: this.time,
      drop: this.dropUniform(this.slab),
    })
    if (this.reference !== null) {
      const frame = fit(layout.reference, 1)
      scene.plate(this.samples[this.reference], this.plateView(frame, { window: [-0.3 - this.lean[0] * 0.3, -0.36 - this.lean[1] * 0.3] }))
    }
    const onPlate = this.hovering && this.overPlate(this.cursor)
    const flameScale = layout.narrow ? 0.72 : Math.max(0.7, layout.unit * 1.1)
    const contact: [number, number] = [this.flame.x, this.flame.y]
    const nozzle: [number, number] = [contact[0] + 50 * flameScale, contact[1] - 46 * flameScale]
    for (const tool of TOOLS) if (tool !== this.tool) scene.tool(tool, null)
    if (!onPlate) {
      scene.tool(this.tool, null)
      return
    }
    if (this.tool === 'torch') {
      if (this.pressure > 0) scene.flame(nozzle, contact, this.time, this.pressure, flameScale, this.reducedMotion.matches ? 0 : 1)
      scene.tool('torch', { tip: nozzle, height: 34 * flameScale })
    } else {
      const tip: [number, number] = [this.cursor.x, this.cursor.y]
      scene.tool(this.tool, { tip, height: this.active ? 6 : 30 })
    }
  }

  private liftedRect(): Rect {
    const margin = this.layout.narrow ? 12 : 56
    const top = this.layout.narrow ? 60 : 36
    const left = this.layout.narrow ? margin : 170 * this.layout.unit
    const box = { x: left, y: top, w: innerWidth - left - margin, h: innerHeight - top - 36 }
    const textures = this.viewing?.textures ?? this.textures
    return fit(box, textures.width / textures.height)
  }

  private drawLifted(seconds: number): void {
    const rect = this.liftedRect()
    const view = this.plateView(rect, { lean: this.lean, window: [-this.lean[0] * 0.55, -this.lean[1] * 0.55] })
    this.scene.background('wall')
    if (this.replay) {
      const { frames } = this.recorder
      this.replay.elapsed += seconds
      const index = Math.min(frames.length - 1, Math.floor((this.replay.elapsed / REPLAY_SECONDS) * frames.length))
      if (index !== this.replay.frame) {
        this.replay.frame = index
        const frame = frames[index]
        this.scene.uploadSnapshot(this.replay.textures, frame.plate, { data: frame.heat, scale: HEAT_SCALE })
      }
      this.scene.plate(this.replay.textures, { ...view, thermal: 1 })
      if (this.replay.elapsed > REPLAY_SECONDS + 1.5) this.stopReplay()
      return
    }
    if (this.viewing) {
      this.scene.plate(this.viewing.textures, view)
      return
    }
    this.scene.upload(this.textures, this.plate)
    this.scene.plate(this.textures, { ...view, drop: this.dropUniform(rect) })
  }

  private rackCells(): Rect[] {
    const narrow = this.layout.narrow
    const columns = narrow ? 3 : 4
    const rows = narrow ? 4 : 3
    const top = narrow ? 66 : 48
    const left = narrow ? 0 : 150 * this.layout.unit
    const right = narrow ? 0 : 40 * this.layout.unit
    const room = innerWidth - left - right
    const pitch = (innerHeight - top - 12) / rows
    const side = Math.min(room / columns - (narrow ? 14 : 48), pitch - (narrow ? 50 : 68))
    const spread = Math.min(room, columns * (side + (narrow ? 14 : 110)))
    const gap = spread / columns
    return Array.from({ length: SAMPLES.length + RACK_CAPACITY }, (_, i) => {
      const slot = i < SAMPLES.length ? i : i - SAMPLES.length + columns
      const column = slot % columns
      return {
        x: left + (room - spread) / 2 + column * gap + (gap - side) / 2,
        y: top + Math.floor(slot / columns) * pitch,
        w: side,
        h: side,
      }
    })
  }

  private drawRack(): void {
    this.scene.background('wall')
    const cells = this.rackCells()
    this.scene.fittings(cells, SAMPLES.length + this.hung.length)
    ;[...this.samples, ...this.hung].forEach((textures, i) => {
      this.scene.plate(textures, this.plateView(fit(cells[i], textures.width / textures.height), { window: [-0.34 - this.lean[0] * 0.2, -0.4 - this.lean[1] * 0.2] }))
    })
  }
}

const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v))

const inside = (r: Rect, x: number, y: number, slack = 0) =>
  x >= r.x - slack && x <= r.x + r.w + slack && y >= r.y - slack && y <= r.y + r.h + slack

function freshPlate(aspect: number): Plate {
  const cells = 512 * 512
  const width = Math.round(Math.sqrt(cells * aspect) / 4) * 4
  const height = Math.round(cells / width / 4) * 4
  const plate = new Plate(width, height)
  engraveFirstGroove(plate)
  return plate
}

function hasWork(plate: Plate): boolean {
  return plate.coloured > 0 || plate.thickness.some((d) => d > 0) || plate.cover.some((c) => c === Cover.clay)
}
