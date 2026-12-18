import type { LayerEffectsInfo, LayerEffectStroke, BlendMode } from 'ag-psd'
import { createCanvas, ctx2d } from './document'
import { colorToRgb } from '../io/psdImport'
import { compositeOp } from './blend'

export interface Placed {
  canvas: HTMLCanvasElement
  x: number
  y: number
}

function rgba(c: { r: number; g: number; b: number }, a = 1): string {
  return `rgba(${c.r},${c.g},${c.b},${a})`
}

export function hasRenderableEffects(fx: LayerEffectsInfo | undefined): boolean {
  if (!fx || fx.disabled) return false
  return (
    !!fx.solidFill?.some((f) => f.enabled !== false) ||
    !!fx.stroke?.some((s) => s.enabled !== false) ||
    !!(fx.patternOverlay && fx.patternOverlay.enabled !== false) ||
    !!fx.gradientOverlay?.some((g) => g.enabled !== false) ||
    !!fx.dropShadow?.some((d) => d.enabled !== false) ||
    !!(fx.outerGlow && fx.outerGlow.enabled !== false)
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
}

function renderStroke(content: Placed, s: LayerEffectStroke): Placed {
  const size = Math.max(1, px(s.size, 3))
  const pos = s.position ?? 'outside'
  const color = rgba(colorToRgb(s.color))
  const opacity = s.opacity ?? 1
  const outR = pos === 'outside' ? size : pos === 'center' ? size / 2 : 0
  const inR = pos === 'inside' ? size : pos === 'center' ? size / 2 : 0
  const pad = Math.ceil(outR) + 2
  const w = content.canvas.width + pad * 2
  const h = content.canvas.height + pad * 2
  const sil = silhouette(content.canvas, color)

  // Ring outside the shape.
  const ring = createCanvas(w, h)
  const rg = ctx2d(ring)
  if (outR > 0) {
    dilateInto(rg, sil, pad, pad, outR)
    rg.globalCompositeOperation = 'destination-out'
    rg.drawImage(content.canvas, pad, pad)
  }
  // Ring inside the shape: the shape minus its erosion.
  if (inR > 0) {
    const inv = createCanvas(w, h)
    const ig = ctx2d(inv)
    ig.fillStyle = color
    ig.fillRect(0, 0, w, h)
    ig.globalCompositeOperation = 'destination-out'
    ig.drawImage(content.canvas, pad, pad)
    const grown = createCanvas(w, h)
    const gg = ctx2d(grown)
    dilateInto(gg, inv, 0, 0, inR)
    gg.globalCompositeOperation = 'destination-in'
    gg.drawImage(sil, pad, pad)
    rg.globalCompositeOperation = 'source-over'
    rg.drawImage(grown, 0, 0)
  }

  const out = createCanvas(w, h)
  const og = ctx2d(out)
  og.drawImage(content.canvas, pad, pad)
  og.globalAlpha = opacity
  og.globalCompositeOperation = compositeOp(s.blendMode ?? 'normal')
  og.drawImage(ring, 0, 0)
  return { canvas: out, x: content.x - pad, y: content.y - pad }
}

function overlay(content: Placed, paint: (g: CanvasRenderingContext2D, w: number, h: number) => void, blend: BlendMode | undefined, opacity: number): void {
  const { canvas } = content
  const tmp = createCanvas(canvas.width, canvas.height)
  const tg = ctx2d(tmp)
  paint(tg, canvas.width, canvas.height)
  tg.globalCompositeOperation = 'destination-in'
  tg.drawImage(canvas, 0, 0)
  const g = ctx2d(canvas)
  g.save()
  g.globalAlpha = opacity
  const op = compositeOp(blend ?? 'normal')
  g.globalCompositeOperation = op === 'source-over' ? 'source-atop' : op
  g.drawImage(tmp, 0, 0)
  g.restore()
}

/**
 * Applies the layer effects Photoshop templates use (Color Overlay, Pattern Overlay, Gradient Overlay
 * as a two-color ramp, Stroke, Drop Shadow, Outer Glow). Returns a new canvas; `content` is not modified.
 */
export function applyEffects(content: Placed, fx: LayerEffectsInfo, patterns: Map<string, HTMLCanvasElement>): Placed {
  const copy = createCanvas(content.canvas.width, content.canvas.height)
  ctx2d(copy).drawImage(content.canvas, 0, 0)
  let cur: Placed = { canvas: copy, x: content.x, y: content.y }

  for (const g of fx.gradientOverlay ?? []) {
    if (g.enabled === false) continue
    const stops = (g.gradient as { colorStops?: { color: unknown; location: number }[] } | undefined)?.colorStops
    if (!stops || stops.length === 0) continue
    const angle = ((g.angle ?? 90) * Math.PI) / 180
    overlay(
      cur,
      (tg, w, h) => {
        const cx = w / 2
        const cy = h / 2
        const len = Math.abs(Math.cos(angle)) * w * 0.5 + Math.abs(Math.sin(angle)) * h * 0.5
        const grad = tg.createLinearGradient(cx - Math.cos(angle) * len, cy + Math.sin(angle) * len, cx + Math.cos(angle) * len, cy - Math.sin(angle) * len)
        for (const s of stops) grad.addColorStop(Math.min(1, Math.max(0, s.location > 1 ? s.location / 4096 : s.location)), rgba(colorToRgb(s.color as never)))
        tg.fillStyle = grad
        tg.fillRect(0, 0, w, h)
      },
      g.blendMode as BlendMode | undefined,
      g.opacity ?? 1
    )
  }

  const po = fx.patternOverlay
  if (po && po.enabled !== false && po.pattern) {
    const pat = patterns.get(po.pattern.id)
    if (pat) {
      overlay(
        cur,
        (tg, w, h) => {
          const p = tg.createPattern(pat, 'repeat')
          if (!p) return
          const scale = (po.scale ?? 100) / 100
          p.setTransform(new DOMMatrix().translate(-cur.x, -cur.y).scale(scale, scale))
          tg.fillStyle = p
          tg.fillRect(0, 0, w, h)
        },
        po.blendMode,
        po.opacity ?? 1
      )
    }
  }

  for (const f of fx.solidFill ?? []) {
    if (f.enabled === false) continue
    const c = colorToRgb(f.color)
    overlay(
      cur,
      (tg, w, h) => {
        tg.fillStyle = rgba(c)
        tg.fillRect(0, 0, w, h)
      },
      f.blendMode,
      f.opacity ?? 1
    )
  }

  for (const s of fx.stroke ?? []) {
    if (s.enabled === false) continue
    if (s.fillType && s.fillType !== 'color') continue
    cur = renderStroke(cur, s)
  }

  for (const d of fx.dropShadow ?? []) {
    if (d.enabled === false) continue
    const dist = px(d.distance, 5)
    const blur = px(d.size, 5)
    const ang = ((d.angle ?? 120) * Math.PI) / 180
    const dx = -Math.cos(ang) * dist
    const dy = Math.sin(ang) * dist
    const pad = Math.ceil(blur * 2 + dist) + 2
    const out = createCanvas(cur.canvas.width + pad * 2, cur.canvas.height + pad * 2)
    const og = ctx2d(out)
    const sil = silhouette(cur.canvas, rgba(colorToRgb(d.color)))
    og.save()
    og.globalAlpha = d.opacity ?? 0.75
    og.filter = blur > 0 ? `blur(${blur / 2}px)` : 'none'
    og.globalCompositeOperation = compositeOp(d.blendMode ?? 'multiply')
    og.drawImage(sil, pad + dx, pad + dy)
    og.restore()
    og.drawImage(cur.canvas, pad, pad)
    cur = { canvas: out, x: cur.x - pad, y: cur.y - pad }
  }

  // Outer Glow (a plain color glow; Photoshop's gradient and contour options are drawn as the color).
  const glow = fx.outerGlow
  if (glow && glow.enabled !== false) {
    const size = Math.max(1, px(glow.size, 10))
    const spread = Math.max(0, Math.min(100, px(glow.choke, 0))) / 100
    const pad = Math.ceil(size * 1.5) + 2
    const out = createCanvas(cur.canvas.width + pad * 2, cur.canvas.height + pad * 2)
    const og = ctx2d(out)
    const sil = silhouette(cur.canvas, rgba(glow.color ? colorToRgb(glow.color) : { r: 255, g: 255, b: 190 }))
    const halo = createCanvas(out.width, out.height)
    const hg = ctx2d(halo)
    dilateInto(hg, sil, pad, pad, size * spread)
    og.save()
    og.globalAlpha = glow.opacity ?? 0.75
    og.filter = `blur(${(size * (1 - spread)) / 2}px)`
    og.globalCompositeOperation = compositeOp(glow.blendMode ?? 'screen')
    og.drawImage(halo, 0, 0)
    og.restore()
    og.drawImage(cur.canvas, pad, pad)
    cur = { canvas: out, x: cur.x - pad, y: cur.y - pad }
  }
  return cur
}
