import type {
  LayerEffectsInfo,
  LayerEffectStroke,
  LayerEffectGradientOverlay,
  LayerEffectPatternOverlay,
  LayerEffectShadow,
  LayerEffectInnerGlow,
  LayerEffectSatin,
  LayerEffectBevel,
  BlendMode
} from 'ag-psd'
import { createCanvas, ctx2d } from './document'
import { colorToRgb } from '../io/psdImport'
import { compositeOp } from './blend'
import { edgeDistances, bevelShading, mergeStops, type BevelParams } from './effectsMath'

export interface Placed {
  canvas: HTMLCanvasElement
  x: number
  y: number
}

function rgba(c: { r: number; g: number; b: number }, a = 1): string {
  return `rgba(${c.r},${c.g},${c.b},${a})`
}

const on = (e: { enabled?: boolean } | undefined): boolean => !!e && e.enabled !== false

export function hasRenderableEffects(fx: LayerEffectsInfo | undefined): boolean {
  if (!fx || fx.disabled) return false
  return (
    !!fx.solidFill?.some(on) ||
    !!fx.stroke?.some(on) ||
    on(fx.patternOverlay) ||
    !!fx.gradientOverlay?.some(on) ||
    !!fx.dropShadow?.some(on) ||
    !!fx.innerShadow?.some(on) ||
    on(fx.outerGlow) ||
    on(fx.innerGlow) ||
    on(fx.satin) ||
    on(fx.bevel)
  )
}

function px(v: { value: number } | undefined, fallback = 0): number {
  return v ? v.value : fallback
}

/** Silhouette of `src` filled with one color. */
function silhouette(src: HTMLCanvasElement, color: string): HTMLCanvasElement {
  const c = createCanvas(src.width, src.height)
  const g = ctx2d(c)
  g.drawImage(src, 0, 0)
  g.globalCompositeOperation = 'source-in'
  g.fillStyle = color
  g.fillRect(0, 0, c.width, c.height)
  return c
}

/** Everything outside the shape, filled with one color. */
function inverse(shape: HTMLCanvasElement, color: string): HTMLCanvasElement {
  const c = createCanvas(shape.width, shape.height)
  const g = ctx2d(c)
  g.fillStyle = color
  g.fillRect(0, 0, c.width, c.height)
  g.globalCompositeOperation = 'destination-out'
  g.drawImage(shape, 0, 0)
  return c
}

/** Draws `shape` at offsets on circles up to radius r (a cheap morphological dilation). */
function dilateInto(g: CanvasRenderingContext2D, shape: CanvasImageSource, ox: number, oy: number, r: number): void {
  if (r <= 0) {
    g.drawImage(shape, ox, oy)
    return
  }
  const rings = Math.max(1, Math.ceil(r / 3))
  for (let ring = 1; ring <= rings; ring++) {
    const rr = (r * ring) / rings
    const steps = Math.max(8, Math.min(64, Math.ceil(rr * 2.2)))
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2
      g.drawImage(shape, ox + Math.cos(a) * rr, oy + Math.sin(a) * rr)
    }
  }
  g.drawImage(shape, ox, oy)
}

/** A copy of `src` grown by `r` px, then blurred by `blur` px, then moved by (dx, dy). */
function spreadBlur(src: HTMLCanvasElement, r: number, blur: number, dx = 0, dy = 0): HTMLCanvasElement {
  let s = src
  if (r > 0.5) {
    s = createCanvas(src.width, src.height)
    dilateInto(ctx2d(s), src, 0, 0, r)
  }
  const out = createCanvas(src.width, src.height)
  const g = ctx2d(out)
  g.filter = blur > 0.25 ? `blur(${blur / 2}px)` : 'none'
  g.drawImage(s, dx, dy)
  return out
}

function clipTo(c: HTMLCanvasElement, shape: HTMLCanvasElement): HTMLCanvasElement {
  const g = ctx2d(c)
  g.save()
  g.filter = 'none'
  g.globalCompositeOperation = 'destination-in'
  g.drawImage(shape, 0, 0)
  g.restore()
  return c
}

/** Draws `src` onto `dst` with a Photoshop blend mode and opacity. */
function blendOnto(dst: HTMLCanvasElement, src: HTMLCanvasElement, blend: string | undefined, opacity: number): void {
  const g = ctx2d(dst)
  g.save()
  g.globalAlpha = Math.min(1, Math.max(0, opacity))
  g.globalCompositeOperation = compositeOp((blend ?? 'normal') as BlendMode)
  g.drawImage(src, 0, 0)
  g.restore()
}

function lightOffset(angleDeg: number | undefined, distance: number, fallback = 120): [number, number] {
  const a = ((angleDeg ?? fallback) * Math.PI) / 180
  // The shadow falls away from the light.
  return [-Math.cos(a) * distance, Math.sin(a) * distance]
}

interface Box {
  x: number
  y: number
  w: number
  h: number
}

function alphaBounds(c: HTMLCanvasElement): Box {
  const { width: w, height: h } = c
  const d = ctx2d(c, true).getImageData(0, 0, w, h).data
  let x0 = w
  let y0 = h
  let x1 = -1
  let y1 = -1
  for (let y = 0; y < h; y++) {
    const row = y * w * 4
    for (let x = 0; x < w; x++) {
      if (d[row + x * 4 + 3] > 8) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
    }
  }
  if (x1 < 0) return { x: 0, y: 0, w, h }
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
}

type Painter = (g: CanvasRenderingContext2D, w: number, h: number) => void

interface GradientSpec {
  gradient?: LayerEffectGradientOverlay['gradient']
  type?: string
  angle?: number
  scale?: number
  reverse?: boolean
  offset?: { x: number; y: number }
}

/** Paints a Photoshop gradient (linear, radial, angle, reflected or diamond) across `box`. */
function gradientPainter(spec: GradientSpec, box: Box): Painter | null {
  const grad = spec.gradient as { type?: string; colorStops?: { color: unknown; location: number }[]; opacityStops?: { opacity: number; location: number }[] } | undefined
  if (!grad || grad.type === 'noise' || !grad.colorStops?.length) return null
  let stops = mergeStops(grad.colorStops, grad.opacityStops, (c) => colorToRgb(c as never))
  if (spec.reverse) stops = stops.map((s) => ({ ...s, location: 1 - s.location })).reverse()
  const style = spec.type ?? 'linear'
  const a = ((spec.angle ?? 90) * Math.PI) / 180
  const scale = (spec.scale ?? 100) / 100
  const cx = box.x + box.w / 2 + ((spec.offset?.x ?? 0) / 100) * box.w
  const cy = box.y + box.h / 2 + ((spec.offset?.y ?? 0) / 100) * box.h
  const ux = Math.cos(a)
  const uy = -Math.sin(a)
  const half = (Math.abs(ux) * box.w * 0.5 + Math.abs(uy) * box.h * 0.5) * scale
  const css = (s: { color: string; opacity: number }): string => {
    const v = parseInt(s.color.slice(1), 16)
    return `rgba(${(v >> 16) & 255},${(v >> 8) & 255},${v & 255},${s.opacity})`
  }
  const add = (cg: CanvasGradient, map: (t: number) => number = (t) => t): CanvasGradient => {
    for (const s of stops) cg.addColorStop(Math.min(1, Math.max(0, map(s.location))), css(s))
    return cg
  }
  return (g, w, h) => {
    if (style === 'radial') {
      g.fillStyle = add(g.createRadialGradient(cx, cy, 0, cx, cy, Math.max(1, Math.hypot(box.w, box.h) * 0.5 * scale)))
      g.fillRect(0, 0, w, h)
    } else if (style === 'angle') {
      // Photoshop's angle gradient sweeps clockwise from the angle.
      const cg = g.createConicGradient(-a, cx, cy)
      for (const s of stops) cg.addColorStop(Math.min(1, Math.max(0, 1 - s.location)), css(s))
      g.fillStyle = cg
      g.fillRect(0, 0, w, h)
    } else if (style === 'reflected') {
      const cg = g.createLinearGradient(cx - ux * half, cy - uy * half, cx + ux * half, cy + uy * half)
      for (const s of stops) {
        cg.addColorStop(0.5 + s.location * 0.5, css(s))
        cg.addColorStop(0.5 - s.location * 0.5, css(s))
      }
      g.fillStyle = cg
      g.fillRect(0, 0, w, h)
    } else if (style === 'diamond') {
      // Four linear ramps meeting at the center, each kept to its quarter.
      const r = Math.max(1, Math.max(box.w, box.h) * 0.5 * scale)
      for (let q = 0; q < 4; q++) {
        const qa = a + (q * Math.PI) / 2
        const dx = Math.cos(qa + Math.PI / 4)
        const dy = -Math.sin(qa + Math.PI / 4)
        g.save()
        g.beginPath()
        const far = Math.hypot(w, h) * 2
        g.moveTo(cx, cy)
        g.lineTo(cx + Math.cos(qa) * far, cy - Math.sin(qa) * far)
        g.lineTo(cx + Math.cos(qa + Math.PI / 2) * far, cy - Math.sin(qa + Math.PI / 2) * far)
        g.closePath()
        g.clip()
        g.fillStyle = add(g.createLinearGradient(cx, cy, cx + dx * r, cy + dy * r))
        g.fillRect(0, 0, w, h)
        g.restore()
      }
    } else {
      g.fillStyle = add(g.createLinearGradient(cx - ux * half, cy - uy * half, cx + ux * half, cy + uy * half))
      g.fillRect(0, 0, w, h)
    }
  }
}

/** Paints a tiled pattern, its origin at (ox, oy) in the frame. */
function patternPainter(pat: HTMLCanvasElement, scalePct: number | undefined, angle: number | undefined, ox: number, oy: number): Painter {
  return (g, w, h) => {
    const p = g.createPattern(pat, 'repeat')
    if (!p) return
    const s = Math.max(0.01, (scalePct ?? 100) / 100)
    p.setTransform(new DOMMatrix().translate(ox, oy).rotate(-(angle ?? 0)).scale(s, s))
    g.fillStyle = p
    g.fillRect(0, 0, w, h)
  }
}

/** How far the effects reach past the layer's pixels. */
function effectsPad(fx: LayerEffectsInfo): number {
  let p = 0
  for (const s of fx.stroke ?? []) {
    if (!on(s)) continue
    const size = Math.max(1, px(s.size, 3))
    const pos = s.position ?? 'outside'
    p = Math.max(p, pos === 'outside' ? size : pos === 'center' ? size / 2 : 0)
  }
  for (const d of fx.dropShadow ?? []) {
    if (!on(d)) continue
    p = Math.max(p, px(d.distance, 5) + px(d.size, 5) * 1.5 + 2)
  }
  if (on(fx.outerGlow)) p = Math.max(p, px(fx.outerGlow!.size, 10) * 1.5)
  if (on(fx.bevel)) {
    const st = fx.bevel!.style ?? 'inner bevel'
    const size = px(fx.bevel!.size, 5)
    if (st === 'outer bevel') p = Math.max(p, size + px(fx.bevel!.soften, 0))
    else if (st === 'emboss' || st === 'pillow emboss') p = Math.max(p, size / 2 + px(fx.bevel!.soften, 0))
  }
  return Math.ceil(p) + 2
}

/** The ring a stroke covers, as alpha in the frame. */
function strokeRing(shape: HTMLCanvasElement, s: LayerEffectStroke): HTMLCanvasElement {
  const size = Math.max(1, px(s.size, 3))
  const pos = s.position ?? 'outside'
  const outR = pos === 'outside' ? size : pos === 'center' ? size / 2 : 0
  const inR = pos === 'inside' ? size : pos === 'center' ? size / 2 : 0
  const { width: w, height: h } = shape
  const sil = silhouette(shape, '#000')
  const ring = createCanvas(w, h)
  const rg = ctx2d(ring)
  if (outR > 0) {
    dilateInto(rg, sil, 0, 0, outR)
    rg.globalCompositeOperation = 'destination-out'
    rg.drawImage(shape, 0, 0)
  }
  if (inR > 0) {
    // Inside: the shape minus its erosion.
    const inv = inverse(shape, '#000')
    const grown = createCanvas(w, h)
    const gg = ctx2d(grown)
    dilateInto(gg, inv, 0, 0, inR)
    gg.globalCompositeOperation = 'destination-in'
    gg.drawImage(sil, 0, 0)
    rg.globalCompositeOperation = 'source-over'
    rg.drawImage(grown, 0, 0)
  }
  return ring
}

function paintInto(mask: HTMLCanvasElement, paint: Painter): HTMLCanvasElement {
  const c = createCanvas(mask.width, mask.height)
  const g = ctx2d(c)
  paint(g, c.width, c.height)
  return clipTo(c, mask)
}

function innerShadow(shape: HTMLCanvasElement, d: LayerEffectShadow): HTMLCanvasElement {
  const size = px(d.size, 5)
  const choke = Math.min(100, Math.max(0, px(d.choke, 0))) / 100
  const [dx, dy] = lightOffset(d.angle, px(d.distance, 5))
  const inv = inverse(shape, rgba(colorToRgb(d.color)))
  // Room for the offset and blur outside the frame's edge: the frame edge counts as outside.
  return clipTo(spreadBlur(inv, size * choke, size * (1 - choke), dx, dy), shape)
}

function innerGlow(shape: HTMLCanvasElement, gl: LayerEffectInnerGlow): HTMLCanvasElement {
  const size = px(gl.size, 5)
  const choke = Math.min(100, Math.max(0, px(gl.choke, 0))) / 100
  const color = rgba(gl.color ? colorToRgb(gl.color) : { r: 255, g: 255, b: 190 })
  const edge = spreadBlur(inverse(shape, color), size * choke, size * (1 - choke))
  if (gl.source !== 'center') return clipTo(edge, shape)
  // Center: strongest in the middle, fading toward the edges.
  const c = silhouette(shape, color)
  const g = ctx2d(c)
  g.globalCompositeOperation = 'destination-out'
  g.drawImage(edge, 0, 0)
  return c
}

function satin(shape: HTMLCanvasElement, s: LayerEffectSatin): HTMLCanvasElement {
  const size = px(s.size, 14)
  const [dx, dy] = lightOffset(s.angle, px(s.distance, 11), 19)
  const sil = silhouette(shape, rgba(s.color ? colorToRgb(s.color) : { r: 0, g: 0, b: 0 }))
  const c = createCanvas(shape.width, shape.height)
  const g = ctx2d(c)
  g.filter = size > 0.25 ? `blur(${size / 2}px)` : 'none'
  g.drawImage(sil, dx, dy)
  g.globalCompositeOperation = 'xor'
  g.drawImage(sil, -dx, -dy)
  g.filter = 'none'
  if (s.invert) {
    const inv = silhouette(shape, rgba(s.color ? colorToRgb(s.color) : { r: 0, g: 0, b: 0 }))
    const ig = ctx2d(inv)
    ig.globalCompositeOperation = 'destination-out'
    ig.drawImage(c, 0, 0)
    return inv
  }
  return clipTo(c, shape)
}

/** Bevel and Emboss: highlight and shadow canvases for the frame. */
function bevel(shape: HTMLCanvasElement, ring: HTMLCanvasElement | null, b: LayerEffectBevel): { hi: HTMLCanvasElement; sh: HTMLCanvasElement } | null {
  const { width: w, height: h } = shape
  if (w * h > 36_000_000) return null
  const style = b.style ?? 'inner bevel'
  // Stroke Emboss bevels the stroke's outline; with no stroke it does nothing (as in Photoshop).
  let src = shape
  if (style === 'stroke emboss') {
    if (!ring) return null
    src = createCanvas(w, h)
    const g = ctx2d(src)
    g.drawImage(shape, 0, 0)
    g.drawImage(ring, 0, 0)
  }
  const size = Math.max(1, px(b.size, 5))
  const alpha = ctx2d(src, true).getImageData(0, 0, w, h).data
  const { inside, outside } = edgeDistances(alpha, w, h, 4, size * 2)
  const params: BevelParams = {
    style: style === 'stroke emboss' ? 'inner bevel' : style,
    technique: b.technique ?? 'smooth',
    size,
    depth: b.strength ?? 100,
    up: b.direction !== 'down',
    angle: b.angle ?? 120,
    altitude: b.altitude ?? 30
  }
  const { highlight, shadow } = bevelShading(inside, outside, w, h, params)
  const make = (amount: Uint8ClampedArray, color: { r: number; g: number; b: number }): HTMLCanvasElement => {
    const c = createCanvas(w, h)
    const img = new ImageData(w, h)
    const d = img.data
    for (let i = 0; i < w * h; i++) {
      const j = i * 4
      d[j] = color.r
      d[j + 1] = color.g
      d[j + 2] = color.b
      d[j + 3] = amount[i]
    }
    ctx2d(c).putImageData(img, 0, 0)
    const soften = px(b.soften, 0)
    let out = c
    if (soften > 0.25) out = spreadBlur(c, 0, soften * 2)
    // Inner bevels stay on the layer; outer bevels stay off it; embosses use both sides.
    if (params.style === 'inner bevel') clipTo(out, src)
    else if (params.style === 'outer bevel') {
      const g = ctx2d(out)
      g.globalCompositeOperation = 'destination-out'
      g.drawImage(src, 0, 0)
    }
    return out
  }
  return {
    hi: make(highlight, b.highlightColor ? colorToRgb(b.highlightColor) : { r: 255, g: 255, b: 255 }),
    sh: make(shadow, b.shadowColor ? colorToRgb(b.shadowColor) : { r: 0, g: 0, b: 0 })
  }
}

export interface EffectsContext {
  /** Fill Opacity: fades the layer's own pixels but not its effects (0..1). */
  fillOpacity?: number
}

/**
 * Applies Photoshop's layer styles: Bevel and Emboss, Stroke (color, gradient or pattern),
 * Inner Shadow, Inner Glow, Satin, Color, Gradient and Pattern Overlay, Outer Glow and Drop
 * Shadow, stacked in Photoshop's order. Returns a new canvas; `content` is not modified.
 */
export function applyEffects(content: Placed, fx: LayerEffectsInfo, patterns: Map<string, HTMLCanvasElement>, ctx: EffectsContext = {}): Placed {
  const pad = effectsPad(fx)
  const W = content.canvas.width + pad * 2
  const H = content.canvas.height + pad * 2
  const fx0 = content.x - pad
  const fy0 = content.y - pad

  // The layer's shape at full strength, and its pixels at the fill opacity.
  const shape = createCanvas(W, H)
  ctx2d(shape).drawImage(content.canvas, pad, pad)
  const body = createCanvas(W, H)
  {
    const g = ctx2d(body)
    g.globalAlpha = Math.min(1, Math.max(0, ctx.fillOpacity ?? 1))
    g.drawImage(content.canvas, pad, pad)
  }
  let box: Box | null = null
  const bounds = (): Box => (box ??= alphaBounds(shape))

  // Interior effects, bottom up: Pattern, Gradient and Color Overlay, then Satin, Inner Glow and
  // Inner Shadow. The first of several of one kind is the top one, as in Photoshop's list.
  const po: LayerEffectPatternOverlay | undefined = fx.patternOverlay
  if (on(po) && po!.pattern) {
    const pat = patterns.get(po!.pattern.id)
    if (pat) {
      // Linked with the layer: the pattern moves with it; otherwise it is fixed to the document.
      const ox = (po!.align ? pad : -fx0) + (po!.phase?.x ?? 0)
      const oy = (po!.align ? pad : -fy0) + (po!.phase?.y ?? 0)
      blendOnto(body, paintInto(shape, patternPainter(pat, po!.scale, po!.angle, ox, oy)), po!.blendMode, po!.opacity ?? 1)
    }
  }
  for (const go of [...(fx.gradientOverlay ?? [])].reverse()) {
    if (!on(go)) continue
    const p = gradientPainter(go, bounds())
    if (p) blendOnto(body, paintInto(shape, p), go.blendMode, go.opacity ?? 1)
  }
  for (const f of [...(fx.solidFill ?? [])].reverse()) {
    if (!on(f)) continue
    const c = colorToRgb(f.color)
    blendOnto(
      body,
      paintInto(shape, (g, w, h) => {
        g.fillStyle = rgba(c)
        g.fillRect(0, 0, w, h)
      }),
      f.blendMode,
      f.opacity ?? 1
    )
  }
  if (on(fx.satin)) blendOnto(body, satin(shape, fx.satin!), fx.satin!.blendMode ?? 'multiply', fx.satin!.opacity ?? 0.5)
  if (on(fx.innerGlow)) blendOnto(body, innerGlow(shape, fx.innerGlow!), fx.innerGlow!.blendMode ?? 'screen', fx.innerGlow!.opacity ?? 0.75)
  for (const d of [...(fx.innerShadow ?? [])].reverse()) {
    if (!on(d)) continue
    blendOnto(body, innerShadow(shape, d), d.blendMode ?? 'multiply', d.opacity ?? 0.75)
  }

  // Strokes: around the shape, filled with a color, gradient or pattern.
  let firstRing: HTMLCanvasElement | null = null
  const outline = createCanvas(W, H)
  ctx2d(outline).drawImage(shape, 0, 0)
  for (const s of [...(fx.stroke ?? [])].reverse()) {
    if (!on(s)) continue
    const ring = strokeRing(shape, s)
    firstRing ??= ring
    let paint: Painter
    if (s.fillType === 'gradient' && s.gradient) {
      const gs = s.gradient as unknown as GradientSpec['gradient']
      const sp = s as unknown as { type?: string; angle?: number; scale?: number; reverse?: boolean }
      paint = gradientPainter({ gradient: gs, type: sp.type, angle: sp.angle, scale: sp.scale, reverse: sp.reverse }, alphaBounds(ring)) ?? (() => {})
    } else if (s.fillType === 'pattern' && s.pattern && patterns.get(s.pattern.id)) {
      const sp = s as unknown as { scale?: number; angle?: number }
      paint = patternPainter(patterns.get(s.pattern.id)!, sp.scale, sp.angle, -fx0, -fy0)
    } else {
      const c = rgba(colorToRgb(s.color))
      paint = (g, w, h) => {
        g.fillStyle = c
        g.fillRect(0, 0, w, h)
      }
    }
    blendOnto(body, paintInto(ring, paint), s.blendMode, s.opacity ?? 1)
    ctx2d(outline).drawImage(ring, 0, 0)
  }

  // Bevel and Emboss lights and shades the top of everything above.
  if (on(fx.bevel)) {
    const b = fx.bevel!
    const lit = bevel(shape, firstRing, b)
    if (lit) {
      blendOnto(body, lit.sh, b.shadowBlendMode ?? 'multiply', b.shadowOpacity ?? 0.75)
      blendOnto(body, lit.hi, b.highlightBlendMode ?? 'screen', b.highlightOpacity ?? 0.75)
    }
  }

  // Behind the layer: Drop Shadow at the bottom, then Outer Glow.
  const behindNeeded = !!fx.dropShadow?.some(on) || on(fx.outerGlow)
  if (!behindNeeded) return { canvas: body, x: fx0, y: fy0 }
  const out = createCanvas(W, H)
  for (const d of [...(fx.dropShadow ?? [])].reverse()) {
    if (!on(d)) continue
    const size = px(d.size, 5)
    const spread = Math.min(100, Math.max(0, px(d.choke, 0))) / 100
    const [dx, dy] = lightOffset(d.angle, px(d.distance, 5))
    const sh = spreadBlur(silhouette(outline, rgba(colorToRgb(d.color))), size * spread, size * (1 - spread), dx, dy)
    if (d.layerConceals !== false && (ctx.fillOpacity ?? 1) < 1) {
      // "Layer knocks out drop shadow": a faded layer doesn't show its shadow through itself.
      const g = ctx2d(sh)
      g.globalCompositeOperation = 'destination-out'
      g.drawImage(outline, 0, 0)
    }
    blendOnto(out, sh, d.blendMode ?? 'multiply', d.opacity ?? 0.75)
  }
  const glow = fx.outerGlow
  if (on(glow)) {
    const size = Math.max(1, px(glow!.size, 10))
    const spread = Math.max(0, Math.min(100, px(glow!.choke, 0))) / 100
    const sil = silhouette(outline, rgba(glow!.color ? colorToRgb(glow!.color) : { r: 255, g: 255, b: 190 }))
    blendOnto(out, spreadBlur(sil, size * spread, size * (1 - spread)), glow!.blendMode ?? 'screen', glow!.opacity ?? 0.75)
  }
  ctx2d(out).drawImage(body, 0, 0)
  return { canvas: out, x: fx0, y: fy0 }
}
