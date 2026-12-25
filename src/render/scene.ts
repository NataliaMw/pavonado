import { fromByte, type Snapshot } from '../sim/codec'
import type { Plate } from '../sim/plate'
import { emptyBox, type Box } from '../sim/heat'
import { BARE_LINEAR, LUT_SIZE, buildTintTable } from '../color/film'
import { PROPS, type BenchLayout, type Prop, type Rect } from '../app/layout'
import { reflection } from '../app/light'
import type { Ground, Held, PlateHandle, PlateView, Stage } from './stage'
import { camera, planeToScreen, screenToPlane, type Camera } from './camera'
import { Program, release, target, texture, type GL, type Target } from './gl'
import { PLATE_SHADER } from './plateShader'
import { BENCH_SHADER, ENVIRONMENT_SHADER, FLAME_SHADER, GLOW_SHADER, NAIL_SHADER, SHADOW_SHADER, SPRITE_SHADER, TOOL_SHADER, VIEW_SHADER } from './sceneShaders'

export const BENCH_TILT = 0.27
export const PLATE_DEPTH = 30
const MAX_RATIO = 1.5

interface PlateTextures extends PlateHandle {
  thickness: WebGLTexture
  rise: WebGLTexture
  cover: WebGLTexture
  grain: WebGLTexture
  order: WebGLTexture
  filled: Plate | null
  touched: Box
}

interface Sprite {
  object: Target
  shadow: Target
  rect: Rect
  tip: [number, number]
}

export function benchPlate(rect: Rect, width: number, height: number): Rect {
  const cam = camera(width, height, BENCH_TILT)
  const [left, middle] = screenToPlane(cam, rect.x, rect.y + rect.h / 2, PLATE_DEPTH)
  const [right] = screenToPlane(cam, rect.x + rect.w, rect.y + rect.h / 2, PLATE_DEPTH)
  const [, top] = screenToPlane(cam, rect.x + rect.w / 2, rect.y, PLATE_DEPTH)
  const [, bottom] = screenToPlane(cam, rect.x + rect.w / 2, rect.y + rect.h, PLATE_DEPTH)
  return { x: left, y: middle - (bottom - top) / 2, w: right - left, h: bottom - top }
}

const TIPS: Record<Prop, [number, number, number]> = {
  torch: [-52, 34, 22],
  engraver: [-47, 34, 4],
  rag: [0, 0, 8],
  clay: [-16, 8, 8],
  brass: [0, 0, 8],
  stone: [0, 0, 6],
  water: [-38, -36, 34],
  bell: [0, 0, 20],
}

type Name = 'plate' | 'bench' | 'tool' | 'sprite' | 'flame' | 'glow' | 'shadow' | 'nail' | 'view'

export class Scene implements Stage {
  readonly renderer: string
  private readonly gl: GL
  private readonly programs: Record<Name, Program>
  private readonly tint: WebGLTexture
  private readonly environment: Target
  private grounds = new Map<Ground, Target>()
  private rested = new Map<Prop, Sprite>()
  private carried = new Map<Prop, Sprite>()
  private view: Camera = camera(1, 1, BENCH_TILT)
  private ratio = 1
  private scratch = new Float32Array(0)

  static create(canvas: HTMLCanvasElement): Scene | null {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' })
    return gl ? new Scene(canvas, gl) : null
  }

  private constructor(
    private readonly canvas: HTMLCanvasElement,
    gl: GL,
  ) {
    this.gl = gl
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    this.renderer = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER))
    this.programs = {
      plate: new Program(gl, PLATE_SHADER),
      bench: new Program(gl, BENCH_SHADER),
      tool: new Program(gl, TOOL_SHADER),
      sprite: new Program(gl, SPRITE_SHADER),
      flame: new Program(gl, FLAME_SHADER),
      glow: new Program(gl, GLOW_SHADER),
      shadow: new Program(gl, SHADOW_SHADER),
      nail: new Program(gl, NAIL_SHADER),
      view: new Program(gl, VIEW_SHADER),
    }
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    this.tint = texture(gl, gl.LINEAR)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB16F, LUT_SIZE, 1, 0, gl.RGB, gl.FLOAT, buildTintTable())
    this.environment = this.bakeEnvironment(2048, 1024)
  }

  layout(width: number, height: number, layout: BenchLayout): void {
    const { gl } = this
    this.ratio = Math.min(devicePixelRatio || 1, MAX_RATIO)
    this.canvas.width = Math.round(width * this.ratio)
    this.canvas.height = Math.round(height * this.ratio)
    this.view = camera(width, height, BENCH_TILT)
    for (const t of this.grounds.values()) release(gl, t)
    for (const s of [...this.rested.values(), ...this.carried.values()]) {
      release(gl, s.object)
      release(gl, s.shadow)
    }
    this.grounds = new Map([
      ['bench', this.paintGround(layout, 0)],
      ['gallery', this.paintGround(layout, 1)],
      ['window', this.paintWindow()],
    ])
    this.rested = new Map(PROPS.map((prop) => [prop, this.paintProp(prop, layout, layout.slots[prop].turn)]))
    this.carried = new Map(PROPS.map((prop) => [prop, this.paintProp(prop, layout, 0)]))
  }

  ground(kind: Ground, dim = 0): void {
    const t = this.grounds.get(kind)
    if (!t) return
    this.toScreen()
    this.blit(t.texture, { x: 0, y: 0, w: this.view.width, h: this.view.height }, 1, 1 - 0.3 * dim)
  }

  shadow(rect: Rect, lift: number): void {
    this.toScreen()
    const reach = 26 + lift * 1.6
    for (const [drop, blur, strength] of [[10 + lift, 24 + lift, 0.5], [3 + lift * 0.2, 6 + lift * 0.3, 0.55]]) {
      const cast = [rect.x + drop * 0.8, rect.y + drop, rect.w, rect.h]
      this.quad(this.programs.shadow, { x: cast[0] - reach, y: cast[1] - reach, w: rect.w + reach * 2, h: rect.h + reach * 2 }, {
        uCast: cast,
        uBlur: blur,
        uStrength: strength,
      })
    }
  }

  nail(x: number, y: number, hung: number, lit: number): void {
    this.toScreen()
    const size = hung || lit ? 90 : 40
    this.quad(this.programs.nail, { x: x - size, y: y - size * 0.4, w: size * 2, h: size * 1.8 }, {
      uAt: [x, y],
      uSize: hung || 60,
      uHung: hung ? 1 : 0,
      uLit: lit,
    })
  }

  prop(prop: Prop, held: Held | null, { dim = 0, raised = false, inked = false }): void {
    const sprite = (held ? this.carried : this.rested).get(prop)
    if (!sprite) return
    this.toScreen()
    const { rect, tip } = sprite
    const tone = 1 - 0.3 * dim
    if (!held) {
      const lift = raised ? 9 : 0
      this.blit(sprite.shadow.texture, { ...rect, x: rect.x + lift * 0.7, y: rect.y + lift * 0.8 }, raised ? 0.75 : 1, 1)
      this.blit(sprite.object.texture, { ...rect, y: rect.y - lift }, 1, inked ? tone * 0.55 : raised ? tone * 1.12 : tone)
      return
    }
    const x = held.tip[0] - tip[0]
    const y = held.tip[1] - tip[1]
    const blur = held.height * 0.16
    for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const offset = { x: x + held.height * 0.55 + dx * blur, y: y + held.height * 0.65 + dy * blur }
      this.blit(sprite.shadow.texture, { ...rect, ...offset }, 0.11, 1)
    }
    this.blit(sprite.object.texture, { ...rect, x, y }, 1, tone)
  }

  reflect(prop: Prop, held: Held, plate: Rect): void {
    const sprite = this.carried.get(prop)
    if (!sprite) return
    this.toScreen()
    const { rect, tip } = sprite
    const x = held.tip[0] - tip[0]
    const axis = held.tip[1] + held.height * 0.9
    const y = 2 * axis - (held.tip[1] - tip[1]) - rect.h
    for (const [dy, alpha] of [[0, 0.11], [5, 0.06], [-5, 0.06]]) {
      this.blit(sprite.object.texture, { ...rect, x, y: y + dy }, alpha, 1, 0, plate)
    }
  }

  plate(handle: PlateHandle, view: PlateView): void {
    this.toScreen()
    this.drawPlate(handle as PlateTextures, view, this.view.width, this.view.height, this.ratio)
  }

  glow(at: [number, number], radius: number, strength: number): void {
    this.toScreen()
    this.quad(this.programs.glow, { x: at[0] - radius, y: at[1] - radius, w: radius * 2, h: radius * 2 }, {
      uAt: at,
      uRadius: radius,
      uStrength: strength,
    })
  }

  flame(nozzle: [number, number], contact: [number, number], time: number, pressure: number, scale: number, flicker: number): void {
    this.toScreen()
    const pad = 180 * scale
    const rect = {
      x: Math.min(nozzle[0], contact[0]) - pad,
      y: Math.min(nozzle[1], contact[1]) - pad,
      w: Math.abs(nozzle[0] - contact[0]) + pad * 2,
      h: Math.abs(nozzle[1] - contact[1]) + pad * 2,
    }
    this.quad(this.programs.flame, rect, {
      uNozzle: nozzle,
      uContact: contact,
      uTime: time,
      uPressure: pressure,
      uScale: scale,
      uFlicker: flicker,
    })
  }

  textures(width: number, height: number): PlateTextures {
    const { gl } = this
    const make = (filter: number, internal: number, format: number, type: number) => {
      const t = texture(gl, filter)
      gl.texImage2D(gl.TEXTURE_2D, 0, internal, width, height, 0, format, type, null)
      return t
    }
    const cover = make(gl.LINEAR, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    return {
      width,
      height,
      thickness: make(gl.LINEAR, gl.R16F, gl.RED, gl.FLOAT),
      rise: make(gl.LINEAR, gl.R16F, gl.RED, gl.FLOAT),
      cover,
      grain: make(gl.LINEAR, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE),
      order: make(gl.NEAREST, gl.R8, gl.RED, gl.UNSIGNED_BYTE),
      filled: null,
      touched: emptyBox(),
    }
  }

  discard(handle: PlateHandle): void {
    const t = handle as PlateTextures
    for (const each of [t.thickness, t.rise, t.cover, t.grain, t.order]) this.gl.deleteTexture(each)
  }

  upload(handle: PlateHandle, plate: Plate): void {
    const t = handle as PlateTextures
    const { gl } = this
    const { heat, soak, width, height } = plate
    if (this.scratch.length !== width * height) this.scratch = new Float32Array(width * height)
    const full = t.filled !== plate
    const now = full ? { x0: 0, y0: 0, x1: width - 1, y1: height - 1 } : heat.box
    const stale = full ? now : t.touched
    const x0 = Math.max(0, Math.min(now.x0, stale.x0))
    const y0 = Math.max(0, Math.min(now.y0, stale.y0))
    const x1 = Math.min(width - 1, Math.max(now.x1, stale.x1))
    const y1 = Math.min(height - 1, Math.max(now.y1, stale.y1))
    if (x1 >= x0 && y1 >= y0) {
      for (let y = y0; y <= y1; y++) {
        for (let i = y * width + x0, end = y * width + x1; i <= end; i++) this.scratch[i] = heat.rise[i] + soak[i] * 0.3
      }
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, width)
      for (const [handle, data] of [
        [t.thickness, plate.thickness],
        [t.rise, this.scratch],
      ] as const) {
        gl.bindTexture(gl.TEXTURE_2D, handle)
        gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1, gl.RED, gl.FLOAT, data, y0 * width + x0)
      }
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0)
    }
    t.touched = { ...heat.box }
    if (full || plate.changed.cover) this.writeCover(t, plate.cover)
    if (full || plate.changed.grain) this.write(t.grain, t, gl.RGBA, gl.UNSIGNED_BYTE, packGrain(plate.grain))
    t.filled = plate
    plate.changed.cover = false
    plate.changed.grain = false
  }

  uploadSnapshot(handle: PlateHandle, snapshot: Snapshot, rise?: { data: Uint8Array; scale: number }): void {
    const t = handle as PlateTextures
    const { gl } = this
    this.write(t.thickness, t, gl.RED, gl.FLOAT, Float32Array.from(snapshot.thickness, fromByte))
    const heat = new Float32Array(t.width * t.height)
    if (rise) {
      const w = t.width >> 1
      for (let i = 0; i < heat.length; i++) {
        const x = Math.min(w - 1, (i % t.width) >> 1)
        const y = Math.min((t.height >> 1) - 1, ((i / t.width) | 0) >> 1)
        heat[i] = rise.data[y * w + x] * rise.scale
      }
    }
    this.write(t.rise, t, gl.RED, gl.FLOAT, heat)
    this.writeCover(t, snapshot.cover)
    this.write(t.grain, t, gl.RGBA, gl.UNSIGNED_BYTE, packGrain(snapshot.grain))
    this.write(t.order, t, gl.RED, gl.UNSIGNED_BYTE, snapshot.order ?? new Uint8Array(t.width * t.height))
  }

  picture(handle: PlateHandle, longSide: number): HTMLCanvasElement {
    const textures = handle as PlateTextures
    const aspect = textures.width / textures.height
    const width = Math.round(aspect >= 1 ? longSide : longSide * aspect)
    const height = Math.round(aspect >= 1 ? longSide / aspect : longSide)
    const offscreen = target(this.gl, width, height)
    const rect = { x: 0, y: 0, w: width, h: height }
    this.into(offscreen, width, height, () =>
      this.drawPlate(textures, { rect, depth: 0, tilt: 0, lean: [0, 0], time: 0 }, width, height, 1),
    )
    const pixels = new Uint8ClampedArray(width * height * 4)
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, offscreen.framebuffer)
    this.gl.readPixels(0, 0, width, height, this.gl.RGBA, this.gl.UNSIGNED_BYTE, new Uint8Array(pixels.buffer))
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null)
    release(this.gl, offscreen)
    const flipped = new ImageData(width, height)
    for (let y = 0; y < height; y++) {
      flipped.data.set(pixels.subarray((height - 1 - y) * width * 4, (height - y) * width * 4), y * width * 4)
    }
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    canvas.getContext('2d')!.putImageData(flipped, 0, 0)
    return canvas
  }

  finish(): void {
    this.gl.finish()
  }

  private bakeEnvironment(width: number, height: number): Target {
    const { gl } = this
    const handle = texture(gl, gl.LINEAR)
    gl.texStorage2D(gl.TEXTURE_2D, Math.log2(width) + 1, gl.RGBA8, width, height)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    const framebuffer = gl.createFramebuffer()!
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, handle, 0)
    const baked = { framebuffer, texture: handle, width, height }
    const bake = new Program(gl, ENVIRONMENT_SHADER)
    this.into(baked, width, height, () => this.quad(bake, { x: 0, y: 0, w: width, h: height }, {}))
    gl.bindTexture(gl.TEXTURE_2D, handle)
    gl.generateMipmap(gl.TEXTURE_2D)
    return baked
  }

  private drawPlate(t: PlateTextures, view: PlateView, width: number, height: number, ratio: number): void {
    const cam = camera(width, height, view.tilt)
    const { rect, depth } = view
    const corners = [depth, 0].flatMap((z) => [
      planeToScreen(cam, rect.x, rect.y, z),
      planeToScreen(cam, rect.x + rect.w, rect.y, z),
      planeToScreen(cam, rect.x, rect.y + rect.h, z),
      planeToScreen(cam, rect.x + rect.w, rect.y + rect.h, z),
    ])
    const xs = corners.map((c) => c[0])
    const ys = corners.map((c) => c[1])
    const bounds = { x: Math.min(...xs) - 2, y: Math.min(...ys) - 2, w: Math.max(...xs) - Math.min(...xs) + 4, h: Math.max(...ys) - Math.min(...ys) + 4 }
    const light = reflection(view.lean)
    this.quad(
      this.programs.plate,
      bounds,
      {
        uCamera: [width, height, cam.distance, view.tilt],
        uPlate: [rect.x, rect.y, rect.w, rect.h],
        uDepth: depth,
        uCells: [t.width, t.height],
        uLight: [...light.shift, light.sheen],
        uBare: BARE_LINEAR,
        uDrop: view.drop ?? [0, 0, 0, 0],
        uFlame: view.flame ?? [0, 0, 0],
        uTime: view.time,
        uThermal: view.thermal ?? 0,
        uReplay: view.replay ?? -1,
        uDim: view.dim ?? 0,
        uPixel: 0.8 / ratio,
      },
      (program) => {
        program.sampler('uThickness', 0, t.thickness)
        program.sampler('uRise', 1, t.rise)
        program.sampler('uCover', 2, t.cover)
        program.sampler('uGrain', 3, t.grain)
        program.sampler('uTint', 4, this.tint)
        program.sampler('uRoom', 5, this.environment.texture)
        program.sampler('uOrder', 6, t.order)
      },
      [width, height],
    )
  }

  private paintGround(layout: BenchLayout, kind: number): Target {
    const { width, height, distance, tilt } = this.view
    const t = target(this.gl, this.canvas.width, this.canvas.height)
    const u = layout.unit
    const rings = [
      [layout.plate.x + layout.plate.w * 1.04, layout.plate.y + layout.plate.h * 0.97, 70, 0.9],
      [layout.slots.torch.x, layout.slots.torch.y + 30 * u, 92, layout.narrow ? 0 : 0.8],
      [width * 0.95, height * 0.22, 60, layout.narrow ? 0 : 0.55],
    ].map(([x, y, r, strength]) => {
      const [wx, wy] = screenToPlane(this.view, x, y, 0)
      return [wx / u, wy / u, r, strength]
    })
    this.into(t, width, height, () =>
      this.quad(this.programs.bench, { x: 0, y: 0, w: width, h: height }, {
        uCamera: [width, height, distance, tilt],
        'uRings[0]': rings[0],
        'uRings[1]': rings[1],
        'uRings[2]': rings[2],
        uUnit: layout.narrow ? 0.62 : u,
        uWall: layout.wall.h,
        uKind: kind,
      }, undefined, [width, height]),
    )
    return t
  }

  private paintWindow(): Target {
    const { width, height } = this.view
    const t = target(this.gl, this.canvas.width, this.canvas.height)
    this.into(t, width, height, () =>
      this.quad(this.programs.view, { x: 0, y: 0, w: width, h: height }, { uCamera: [width, height, 0, 0] }, (program) => program.sampler('uImage', 0, this.environment.texture), [width, height]),
    )
    return t
  }

  private paintProp(prop: Prop, layout: BenchLayout, turn: number): Sprite {
    const { width, height, distance, tilt } = this.view
    const slot = layout.slots[prop]
    const s = slot.scale
    const rect = { x: slot.x - 130 * s, y: slot.y - 120 * s, w: 280 * s, h: 250 * s }
    const centre = screenToPlane(this.view, slot.x, slot.y, 0)
    const tipLocal = TIPS[prop]
    const tipScreen = planeToScreen(this.view, centre[0] + tipLocal[0] * s, centre[1] + tipLocal[1] * s, tipLocal[2] * s)
    const paint = (shadow: number) => {
      const t = target(this.gl, Math.ceil(rect.w * this.ratio), Math.ceil(rect.h * this.ratio))
      this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, t.framebuffer)
      this.gl.viewport(0, 0, t.width, t.height)
      this.gl.clearColor(0, 0, 0, 0)
      this.gl.clear(this.gl.COLOR_BUFFER_BIT)
      this.gl.disable(this.gl.BLEND)
      this.programs.tool.use({
        uRect: [0, 0, rect.w, rect.h],
        uViewport: [rect.w, rect.h],
        uCamera: [width, height, distance, tilt],
        uKind: PROPS.indexOf(prop),
        uCentre: centre,
        uScale: s,
        uShadow: shadow,
        uTurn: turn,
        uOrigin: [rect.x, rect.y],
      })
      this.gl.drawArrays(this.gl.TRIANGLE_STRIP, 0, 4)
      this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null)
      return t
    }
    return { object: paint(0), shadow: paint(1), rect, tip: [tipScreen[0] - rect.x, tipScreen[1] - rect.y] }
  }

  private blit(image: WebGLTexture, rect: Rect, alpha: number, tone: number, flip = 1, clip?: Rect): void {
    this.quad(this.programs.sprite, rect, {
      uFlip: flip,
      uAlpha: alpha,
      uTone: tone,
      uClip: clip ? [clip.x, clip.y, clip.w, clip.h] : [0, 0, 0, 0],
    }, (program) => program.sampler('uImage', 0, image))
  }

  private toScreen(): void {
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null)
    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height)
  }

  private into(t: Target, width: number, height: number, draw: () => void): void {
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, t.framebuffer)
    this.gl.viewport(0, 0, t.width, t.height)
    const previous = this.view
    this.view = { ...previous, width, height }
    draw()
    this.view = previous
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null)
  }

  private quad(
    program: Program,
    rect: Rect,
    uniforms: Record<string, number | number[] | Float32Array>,
    bind?: (program: Program) => void,
    viewport: [number, number] = [this.view.width, this.view.height],
  ): void {
    const { gl } = this
    program.use({ uRect: [rect.x, rect.y, rect.w, rect.h], uViewport: viewport, uOrigin: [0, 0], ...uniforms })
    bind?.(program)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  private writeCover(t: PlateTextures, cover: Uint8Array): void {
    this.write(t.cover, t, this.gl.RGBA, this.gl.UNSIGNED_BYTE, splitCover(cover))
    this.gl.generateMipmap(this.gl.TEXTURE_2D)
  }

  private write(handle: WebGLTexture, t: PlateTextures, format: number, type: number, data: ArrayBufferView): void {
    this.gl.bindTexture(this.gl.TEXTURE_2D, handle)
    this.gl.texSubImage2D(this.gl.TEXTURE_2D, 0, 0, 0, t.width, t.height, format, type, data)
  }
}

export function splitCover(cover: Uint8Array): Uint8Array {
  const out = new Uint8Array(cover.length * 4)
  for (let i = 0; i < cover.length; i++) if (cover[i]) out[i * 4 + cover[i] - 1] = 255
  return out
}

const GRAIN = Array.from({ length: 256 }, (_, stored) => {
  const twice = (Math.max(stored - 1, 0) / 254) * Math.PI * 2
  return [Math.round(127.5 + 127 * Math.cos(twice)), Math.round(127.5 + 127 * Math.sin(twice)), stored ? 255 : 0, 255]
})

export function packGrain(grain: Uint8Array): Uint8Array {
  const out = new Uint8Array(grain.length * 4)
  for (let i = 0; i < grain.length; i++) out.set(GRAIN[grain[i]], i * 4)
  return out
}
