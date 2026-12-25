import samplesJson from '../samples/data.json'
import { camera, screenToPlane } from '../render/camera'
import { Flat } from '../render/flat'
import { BENCH_TILT, PLATE_DEPTH, Scene, benchPlate } from '../render/scene'
import type { PlateHandle, PlateView, Stage } from '../render/stage'
import { decode, snapshot, type Snapshot } from '../sim/codec'
import { newDrop, stepDrop, dropState, type Drop } from '../sim/drop'
import { Cover, Plate, STEP, engraveFirstGroove, turnPlate, type Point } from '../sim/plate'
import { Sound } from './audio'
import { follow, rest, type Spring } from './spring'
import { PROPS, TOOLS, TOOL_LABELS, benchLayout, fit, isNarrow, plateBox, type BenchLayout, type Rect, type Tool } from './layout'
import { HEAT_SCALE, Recorder } from './replay'
import { RACK_CAPACITY, loadRack, restore, saveRack } from './storage'
import { control, type Control } from './tags'

type Room = 'bench' | 'lifted' | 'rack'

interface Sample {
  name: string
  plate: Snapshot
}

const SAMPLES: Sample[] = samplesJson.map((s) => ({ name: s.name, plate: decode(s) }))
const TOUCH_OFFSET = 56
const REPLAY_SECONDS = 9
const GALLERY_REPLAY_SECONDS = 7
const EDGE = { inner: 12, outer: 20 }
const DRAG_THRESHOLD = 8
const RADIUS = { rag: 34, stone: 30, clay: 15, sinkWidth: 52, sinkHeight: 16 }

interface Drag {
  from: Point
  by: Point
  moved: boolean
}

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
  private drag: Drag | null = null
  private selected: number | null = null
  private selectedFor = 0
  private scroll = 0
  private panning: { from: number; scroll: number; moved: boolean } | null = null
  private dim = 0
  private noteTimer = 0
  private over: 'edge' | 'wall' | null = null
  readonly frames: number[] = []
  readonly work: number[] = []

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly tags: HTMLElement,
    private readonly status: HTMLElement,
    private readonly note: HTMLElement,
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
    this.say('Hold the flame on the steel', 9000)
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
    this.turnToFit(isNarrow(width, height))
    const aspect = this.plate.width / this.plate.height
    this.layout = benchLayout(width, height, aspect, this.reference !== null)
    this.slab = benchPlate(this.layout.plate, width, height)
    this.scene.layout(width, height, this.layout)
    this.buildControls()
    this.dirty = true
  }

  private turnToFit(portrait: boolean): void {
    const { width, height } = this.plate
    const turns = portrait && width > height ? 1 : !portrait && height > width ? 3 : 0
    if (!turns) return
    let plate = this.plate
    for (let i = 0; i < turns; i++) plate = turnPlate(plate)
    this.scene.discard(this.textures)
    this.plate = plate
    this.textures = this.scene.textures(plate.width, plate.height)
    this.drop = null
    this.recorder.clear()
  }

  private buildControls(): void {
    this.tags.replaceChildren()
    this.tags.dataset.room = this.room
    const { layout } = this
    const add = (spec: Control) => {
      const button = control(spec)
      this.tags.append(button)
      return button
    }
    if (this.room === 'bench') {
      TOOLS.forEach((tool, i) => {
        const slot = layout.slots[tool]
        add({ rect: slot.hit, tag: slot.tag, text: `${TOOL_LABELS[tool]} · ${i + 1}`, label: `${TOOL_LABELS[tool]} (${i + 1})`, pressed: tool === this.tool, run: () => this.choose(tool) })
      })
      const bell = layout.slots.bell
      add({ rect: bell.hit, tag: bell.tag, text: this.sound.muted ? 'Ring for sound · M' : 'Hush · M', label: 'Toggle sound (M)', pressed: !this.sound.muted, run: () => this.toggleSound() })
      add({ rect: { x: 0, y: 0, w: layout.wall.w, h: layout.wall.h }, label: 'Open the wall rack (W)', run: () => this.go('rack'), tag: { x: layout.wall.w - 170, y: layout.wall.h / 2 - 11, w: 160, h: 22 }, text: layout.narrow ? '' : 'The wall · W' })
      const { plate } = layout
      add({ rect: { x: plate.x, y: plate.y + plate.h - 4, w: plate.w, h: 14 }, keysOnly: true, label: 'Lift the plate to the window (L)', run: () => this.lift() })
      add({ rect: { x: plate.x, y: plate.y - 7, w: plate.w, h: 14 }, keysOnly: true, label: 'Hang this plate on the wall and take a fresh one (H)', run: () => this.hangCurrent() })
      if (this.reference !== null) {
        const { reference } = layout
        const name = SAMPLES[this.reference].name
        add({ rect: reference, tag: { x: reference.x + reference.w / 2 - 80, y: reference.y + reference.h - 26, w: 160, h: 22 }, text: `Take down ${name.toLowerCase()}`, label: `Take down the ${name} sample`, run: () => this.compare(null) })
      }
      return
    }
    const words: [string, string, () => void][] = []
    if (this.room === 'rack') words.push(['Back to the bench', 'Back to the bench (Escape)', () => this.go('bench')])
    else if (this.viewing) {
      words.push(['Back', 'Back to the bench (Escape)', () => this.go('bench')])
      words.push(['Keep a picture', 'Save a PNG of this plate (E)', () => this.export()])
      const { saved } = this.viewing
      if (saved !== null) {
        words.push(['Onto the bench', 'Put this plate back on the bench', () => this.takeDown(saved)])
        words.push(['Melt it down', 'Remove this plate from the rack', () => this.discard(saved)])
      }
    } else {
      words.push(['Set it down', 'Back to the bench (Escape)', () => this.go('bench')])
      words.push(['Replay the heat', 'Replay the heat of this session (R)', () => this.startReplay()])
      words.push(['Keep a picture', 'Save a PNG of this plate (E)', () => this.export()])
    }
    const wide = Math.min(160, (innerWidth - 16) / words.length)
    words.forEach(([text, label, run], i) =>
      add({ rect: { x: innerWidth / 2 + (i - words.length / 2) * wide, y: innerHeight - 34, w: wide, h: 28 }, text, label, run }),
    )
    if (this.room === 'rack') this.placeGallery(add)
  }

  private placeGallery(add: (spec: Control) => HTMLButtonElement): void {
    this.gallery().forEach(({ rect, sample, saved }, i) => {
      const name = sample !== null ? SAMPLES[sample].name : `Plate ${saved! + 1}`
      const label = sample !== null ? `Hang the ${name} sample beside your plate` : `Look at saved plate ${saved! + 1}`
      const button = add({
        rect,
        label,
        keysOnly: true,
        run: () => this.open(i),
        focus: (on) => on && this.select(i),
      })
      button.addEventListener('focus', () => this.reveal(i))
    })
  }

  private open(index: number): void {
    const item = this.gallery()[index]
    if (!item) return
    if (item.sample !== null) this.compare(item.sample)
    else this.view(item.saved!)
  }

  private select(index: number | null): void {
    if (index === this.selected) return
    this.selected = index
    this.selectedFor = 0
    this.dirty = true
  }

  private say(message: string, milliseconds = 3200): void {
    this.note.textContent = message
    this.note.classList.add('shown')
    clearTimeout(this.noteTimer)
    this.noteTimer = window.setTimeout(() => this.note.classList.remove('shown'), milliseconds)
  }

  private announce(message: string): void {
    this.status.textContent = message
  }

  private go(room: Room): void {
    this.room = room
    this.active = false
    this.drag = null
    this.over = null
    this.panning = null
    this.scroll = 0
    this.selected = null
    this.selectedFor = 0
    this.note.classList.remove('shown')
    this.canvas.style.cursor = ''
    this.stopReplay()
    if (room !== 'lifted') this.viewing = null
    this.lean = this.leanTarget = [0, 0]
    this.buildControls()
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
    this.buildControls()
    this.dirty = true
    this.announce(`${TOOL_LABELS[tool]} in hand`)
    this.canvas.focus({ preventScroll: true })
    if (this.layout.narrow) this.say(TOOL_LABELS[tool], 1400)
  }

  private toggleSound(): void {
    this.sound.toggle()
    this.buildControls()
    this.dirty = true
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
      this.say('This plate is still bare')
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
    this.say('Hung on the wall. Fresh steel.')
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
      this.say('PNG saved')
    }, 'image/png')
  }

  private startReplay(): void {
    if (this.recorder.frames.length < 2) {
      this.say('Nothing to replay yet')
      return this.announce('Nothing to replay yet')
    }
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
    this.canvas.addEventListener('pointerup', this.pointerUp)
    this.canvas.addEventListener('pointercancel', () => {
      this.drag = this.panning = null
      this.release()
    })
    this.canvas.addEventListener('pointerleave', () => (this.hovering = false))
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault())
    addEventListener('wheel', (e) => this.room === 'rack' && this.pan(this.scroll + e.deltaX + e.deltaY), { passive: true })
    addEventListener('pointerdown', () => document.body.classList.remove('keyboard'))
    addEventListener('deviceorientation', (e) => {
      if (e.gamma === null || e.beta === null) return
      this.leanTarget = [clamp(e.gamma / 35, -1, 1), clamp((e.beta - 40) / 35, -1, 1)]
    })
  }

  private keyDown = (e: KeyboardEvent): void => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    if (e.key === 'Tab') document.body.classList.add('keyboard')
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
    if (this.room === 'rack') {
      this.panning = { from: this.layout.narrow ? e.clientY : e.clientX, scroll: this.scroll, moved: false }
      this.select(this.pick(e.clientX, e.clientY))
      return
    }
    if (this.onEdge(e.clientX, e.clientY)) {
      this.drag = { from: { x: e.clientX, y: e.clientY }, by: { x: 0, y: 0 }, moved: false }
      return
    }
    this.flame = rest(this.cursor.x, this.cursor.y)
    if (this.overPlate(this.cursor)) this.press()
  }

  private pointerMove = (e: PointerEvent): void => {
    this.hovering = true
    this.dirty = true
    if (!this.active) this.offset = e.pointerType === 'touch' || this.layout.narrow ? TOUCH_OFFSET : 0
    this.cursor = { x: e.clientX, y: e.clientY - this.offset }
    const across = (e.clientX / innerWidth - 0.5) * 2
    const down = (e.clientY / innerHeight - 0.5) * 2
    if (this.drag) {
      this.drag.by = { x: e.clientX - this.drag.from.x, y: e.clientY - this.drag.from.y }
      this.drag.moved ||= Math.hypot(this.drag.by.x, this.drag.by.y) > DRAG_THRESHOLD
      this.canvas.style.cursor = 'grabbing'
      return
    }
    if (this.room === 'rack') {
      this.leanTarget = [clamp(across, -1, 1), clamp(down, -1, 1)]
      if (this.panning) {
        const along = (this.layout.narrow ? e.clientY : e.clientX) - this.panning.from
        this.panning.moved ||= Math.abs(along) > DRAG_THRESHOLD
        if (this.panning.moved) this.pan(this.panning.scroll - along)
      }
      const picked = this.pick(e.clientX, e.clientY)
      this.canvas.style.cursor = picked === null ? '' : 'pointer'
      if (picked !== null) this.select(picked)
      return
    }
    if (this.room === 'lifted') {
      this.leanTarget = [clamp(across, -1, 1), clamp(down, -1, 1)]
      return
    }
    this.leanTarget = [clamp(across, -1, 1) * 0.45, clamp(down, -1, 1) * 0.3]
    const over = !this.active && this.onEdge(e.clientX, e.clientY) ? 'edge' : null
    if (over !== this.over) {
      this.over = over
      this.canvas.style.cursor = over ? 'grab' : ''
      if (over) this.say('Tap the edge to lift it to the window, or drag it up to the wall', 4000)
    }
  }

  private pointerUp = (e: PointerEvent): void => {
    if (this.panning) {
      const { moved } = this.panning
      this.panning = null
      const picked = this.pick(e.clientX, e.clientY)
      if (!moved && picked !== null) this.open(picked)
      return
    }
    if (this.drag) {
      const { moved } = this.drag
      this.drag = null
      this.canvas.style.cursor = ''
      this.dirty = true
      if (!moved) this.lift()
      else if (e.clientY < this.layout.wall.h + 36) this.hangCurrent()
      return
    }
    this.release()
  }

  private onEdge(x: number, y: number): boolean {
    const { plate } = this.layout
    const core = { x: plate.x + EDGE.inner, y: plate.y + EDGE.inner, w: plate.w - EDGE.inner * 2, h: plate.h - EDGE.inner * 2 }
    return inside(plate, x, y, EDGE.outer) && !inside(core, x, y)
  }

  private press(): void {
    this.active = true
    this.note.classList.remove('shown')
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
        this.plate.grind(at, RADIUS.stone, this.stroke && travelled > 0.2 ? this.strokeAngle : 0.8, travelled > 0.2 ? 1 : 0.35)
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
    const lit = flaming ? 1 : 0
    const dim = this.reducedMotion.matches ? lit : this.dim + (lit - this.dim) * Math.min(1, seconds * 6)
    if (Math.abs(dim - this.dim) > 0.002) this.dirty = true
    this.dim = Math.abs(dim) < 0.004 ? 0 : dim
    if (this.room === 'rack' && this.selected !== null) {
      this.selectedFor += seconds
      this.dirty = true
    }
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
    const animated = this.pressure > 0 || this.drop !== null || this.replay !== null
    if (!this.dirty && !animated) return
    this.dirty = false
    if (this.room === 'bench') this.drawBench()
    else if (this.room === 'lifted') this.drawLifted(seconds)
    else this.drawRack()
  }

  private plateView(rect: Rect, extra: Partial<PlateView> = {}): PlateView {
    return { rect, depth: 0, tilt: 0, lean: this.lean, time: this.time, ...extra }
  }

  private dropUniform(rect: Rect): [number, number, number, number] | undefined {
    if (!this.drop) return
    const scale = rect.w / this.plate.width
    return [this.drop.x * scale, this.drop.y * scale, this.drop.size * scale, this.reducedMotion.matches ? 0 : this.drop.agitation]
  }

  private drawWall(dim: number): void {
    const { scene, layout } = this
    const hung = [...this.samples, ...this.hung]
    const target = this.drag?.moved ? Math.min(hung.length, layout.nails.length - 1) : -1
    layout.nails.forEach((cell, i) => {
      const textures = hung[i]
      scene.nail(cell.x + cell.w / 2, cell.y - cell.w * 0.1, textures ? cell.w : 0, i === target ? 1 : 0)
      if (!textures) return
      const rect = fit(cell, textures.width / textures.height)
      scene.shadow(rect, 0)
      scene.plate(textures, this.plateView(rect, { dim }))
    })
  }

  private draggedSlab(): { rect: Rect; lift: number } {
    if (!this.drag?.moved) return { rect: this.slab, lift: 0 }
    const { by, from } = this.drag
    const reach = Math.max(1, from.y - this.layout.wall.h)
    const toward = clamp(-by.y / reach, 0, 1)
    const scale = 1 - 0.72 * toward * toward
    const w = this.slab.w * scale
    const h = this.slab.h * scale
    const held = { x: from.x + by.x, y: from.y + by.y }
    const grabbed = { x: (from.x - this.slab.x) / this.slab.w, y: (from.y - this.slab.y) / this.slab.h }
    return { rect: { x: held.x - grabbed.x * w, y: held.y - grabbed.y * h, w, h }, lift: 34 }
  }

  private drawBench(): void {
    const { scene, layout, dim } = this
    scene.upload(this.textures, this.plate)
    scene.ground('bench', dim)
    this.drawWall(dim)
    const flameScale = layout.narrow ? 0.8 : Math.max(0.8, layout.unit * 1.25)
    const contact: [number, number] = [this.flame.x, this.flame.y]
    const nozzle: [number, number] = [contact[0] + 54 * flameScale, contact[1] - 50 * flameScale]
    const flicker = this.reducedMotion.matches ? 0 : 1
    const burning = this.pressure > 0 ? this.pressure * (0.92 + 0.08 * Math.sin(this.time * 23) * flicker) : 0
    if (burning) scene.glow(contact, 520 * flameScale, burning)
    if (this.reference !== null) {
      const frame = fit(layout.reference, 1)
      scene.shadow(frame, 4)
      scene.plate(this.samples[this.reference], this.plateView(frame, { dim }))
    }
    const onPlate = this.hovering && !this.drag && this.overPlate(this.cursor) && !this.over
    for (const prop of PROPS) {
      if (prop === 'bell') scene.prop(prop, null, { dim, inked: this.sound.muted })
      else if (prop !== this.tool) scene.prop(prop, null, { dim })
      else if (!onPlate) scene.prop(prop, null, { dim, raised: true })
    }
    const { rect, lift } = this.draggedSlab()
    const [x, y] = this.slabPoint(contact)
    const shadowRect = lift ? rect : layout.plate
    scene.shadow(shadowRect, lift)
    scene.plate(this.textures, {
      rect,
      depth: PLATE_DEPTH,
      tilt: BENCH_TILT,
      lean: this.lean,
      time: this.time,
      drop: this.dropUniform(rect),
      flame: burning ? [x - rect.x, y - rect.y, burning] : undefined,
      dim,
    })
    if (burning) scene.glow(contact, 260 * flameScale, burning * 0.3)
    if (!onPlate) return
    if (this.tool === 'torch') {
      const held = { tip: nozzle, height: 34 * flameScale }
      scene.reflect('torch', held, layout.plate)
      if (this.pressure > 0) scene.flame(nozzle, contact, this.time, this.pressure, flameScale, flicker)
      scene.prop('torch', held, {})
    } else {
      const held = { tip: [this.cursor.x, this.cursor.y] as [number, number], height: this.active ? 6 : 30 }
      scene.reflect(this.tool, held, layout.plate)
      scene.prop(this.tool, held, {})
    }
  }

  private slabPoint(at: [number, number]): [number, number] {
    return screenToPlane(camera(innerWidth, innerHeight, BENCH_TILT), at[0], at[1], PLATE_DEPTH)
  }

  private liftedRect(): Rect {
    const margin = this.layout.narrow ? 8 : 40
    const box = { x: margin, y: 14, w: innerWidth - margin * 2, h: innerHeight - 58 }
    const textures = this.viewing?.textures ?? this.textures
    return fit(box, textures.width / textures.height)
  }

  private drawLifted(seconds: number): void {
    const rect = this.liftedRect()
    const view = this.plateView(rect)
    this.scene.ground('window')
    this.scene.shadow(rect, 22)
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

  private gallery(): { rect: Rect; textures: PlateHandle; sample: number | null; saved: number | null }[] {
    const items = [
      ...this.samples.map((textures, i) => ({ textures, sample: i as number | null, saved: null as number | null })),
      ...this.hung.map((textures, i) => ({ textures, sample: null as number | null, saved: i as number | null })),
    ]
    const narrow = this.layout.narrow
    const size = narrow ? Math.min(innerWidth - 56, 330) : Math.min(innerHeight * 0.62, (innerWidth - 130) / 3.3)
    const gap = narrow ? 40 : Math.max(28, size * 0.09)
    const total = items.length * size + (items.length - 1) * gap
    const start = narrow ? 34 : Math.max(48, (innerWidth - total) / 2)
    return items.map((item, i) => {
      const along = start + i * (size + gap) - this.scroll
      const cell = narrow
        ? { x: (innerWidth - size) / 2, y: along, w: size, h: size }
        : { x: along, y: (innerHeight - size) / 2 - 10, w: size, h: size }
      return { ...item, rect: fit(cell, item.textures.width / item.textures.height) }
    })
  }

  private pick(x: number, y: number): number | null {
    const found = this.gallery().findIndex(({ rect }) => inside(rect, x, y))
    return found < 0 ? null : found
  }

  private pan(to: number): void {
    const items = this.gallery()
    const last = items[items.length - 1].rect
    const end = this.layout.narrow ? last.y + last.h + this.scroll - innerHeight + 60 : last.x + last.w + this.scroll - innerWidth + 48
    const next = clamp(to, 0, Math.max(0, end))
    if (next === this.scroll) return
    this.scroll = next
    this.dirty = true
    this.buildScrollTargets()
  }

  private buildScrollTargets(): void {
    const items = this.gallery()
    this.tags.querySelectorAll<HTMLButtonElement>('button.keys-only').forEach((button, i) => {
      button.style.left = `${items[i].rect.x}px`
      button.style.top = `${items[i].rect.y}px`
    })
  }

  private reveal(index: number): void {
    const { rect } = this.gallery()[index]
    const start = this.layout.narrow ? rect.y : rect.x
    const size = this.layout.narrow ? rect.h : rect.w
    const room = this.layout.narrow ? innerHeight - 60 : innerWidth
    if (start < 20) this.pan(this.scroll + start - 34)
    else if (start + size > room - 20) this.pan(this.scroll + start + size - room + 48)
  }

  private drawRack(): void {
    this.scene.ground('gallery')
    const phase = (this.selectedFor % (GALLERY_REPLAY_SECONDS + 2.5)) / GALLERY_REPLAY_SECONDS
    this.gallery().forEach(({ rect, textures }, i) => {
      if (rect.x > innerWidth || rect.x + rect.w < 0 || rect.y > innerHeight || rect.y + rect.h < 0) return
      const chosen = i === this.selected
      const lifted = chosen ? { ...rect, y: rect.y - 8 } : rect
      this.scene.nail(lifted.x + lifted.w / 2, lifted.y - lifted.w * 0.085, lifted.w * 0.8, 0)
      this.scene.shadow(lifted, chosen ? 16 : 3)
      const replay = chosen && !this.reducedMotion.matches && phase < 1.15 ? phase * 1.12 : undefined
      this.scene.plate(textures, this.plateView(lifted, { replay }))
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
