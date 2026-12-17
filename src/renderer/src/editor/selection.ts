import { createCanvas, ctx2d } from '../doc/document'
import type { Rect } from '../doc/types'

// Selections. Marquee and lasso shapes stay as vector paths while they are only added
// together; anything else (magic wand, colour range, UV islands, subtract, intersect,
// feather, grow, shrink) turns the selection into a pixel mask, as GIMP and Krita keep it.
// The mask's alpha is the selection (255 selected, between for feathered edges).

export type SelMode = 'replace' | 'add' | 'subtract' | 'intersect'

export interface SelShape {
  type: 'rect' | 'ellipse' | 'poly'
  x: number
  y: number
  w: number
  h: number
  /** Polygon points in document space (lasso), for type 'poly'. */
  points?: [number, number][]
}

export function normRect(x0: number, y0: number, x1: number, y1: number): Rect {
  return { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) }
}

export function polyShape(points: [number, number][]): SelShape {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const [x, y] of points) {
    x0 = Math.min(x0, x)
    y0 = Math.min(y0, y)
    x1 = Math.max(x1, x)
    y1 = Math.max(y1, y)
  }
  return { type: 'poly', x: x0, y: y0, w: x1 - x0, h: y1 - y0, points }
}

function addShape(p: Path2D, s: SelShape): void {
  if (s.type === 'rect') p.rect(s.x, s.y, s.w, s.h)
  else if (s.type === 'ellipse') {
    p.moveTo(s.x + s.w, s.y + s.h / 2)
    p.ellipse(s.x + s.w / 2, s.y + s.h / 2, s.w / 2, s.h / 2, 0, 0, Math.PI * 2)
  } else if (s.points && s.points.length > 2) {
    p.moveTo(s.points[0][0], s.points[0][1])
    for (let i = 1; i < s.points.length; i++) p.lineTo(s.points[i][0], s.points[i][1])
    p.closePath()
  }
}

export class Selection {
  private maskCache: HTMLCanvasElement | null = null
  private outlineCache: Path2D | null = null
  private boundsCache: Rect | null = null

  constructor(
    readonly docW: number,
    readonly docH: number,
    readonly shapes: SelShape[] = [],
    readonly inverted = false,
    /** Pixel selection (alpha). When set, `shapes` is unused. */
    readonly raster: HTMLCanvasElement | null = null
  ) {}

  get isRaster(): boolean {
    return !!this.raster
  }

  static all(w: number, h: number): Selection {
    return new Selection(w, h, [{ type: 'rect', x: 0, y: 0, w, h }])
  }

  static fromMask(w: number, h: number, mask: HTMLCanvasElement): Selection {
    return new Selection(w, h, [], false, mask)
  }

  /** Combines a shape with this selection. Adding shapes keeps it a vector path. */
  with(shape: SelShape, mode: SelMode): Selection {
    if (mode === 'replace') return new Selection(this.docW, this.docH, [shape])
    if (mode === 'add' && !this.inverted && !this.raster) return new Selection(this.docW, this.docH, [...this.shapes, shape])
    const m = createCanvas(this.docW, this.docH)
    const g = ctx2d(m)
    g.fillStyle = '#fff'
    const p = new Path2D()
    addShape(p, shape)
    g.fill(p)
    return this.combine(m, mode)
  }

  /** Combines a pixel mask (alpha) with this selection. */
  combine(mask: HTMLCanvasElement, mode: SelMode): Selection {
    if (mode === 'replace') return Selection.fromMask(this.docW, this.docH, mask)
    const out = createCanvas(this.docW, this.docH)
    const g = ctx2d(out)
    g.drawImage(this.mask(), 0, 0)
    g.globalCompositeOperation = mode === 'add' ? 'source-over' : mode === 'subtract' ? 'destination-out' : 'destination-in'
    g.drawImage(mask, 0, 0)
    return Selection.fromMask(this.docW, this.docH, out)
  }

  invert(): Selection {
    if (!this.raster) return new Selection(this.docW, this.docH, this.shapes, !this.inverted)
    const out = createCanvas(this.docW, this.docH)
    const g = ctx2d(out)
    g.fillStyle = '#fff'
    g.fillRect(0, 0, this.docW, this.docH)
    g.globalCompositeOperation = 'destination-out'
    g.drawImage(this.raster, 0, 0)
    return Selection.fromMask(this.docW, this.docH, out)
  }

  private vectorPath(): Path2D {
    const p = new Path2D()
    for (const s of this.shapes) addShape(p, s)
    return p
  }

  /** Outline for drawing the marching ants, in document space. */
  outline(): Path2D {
    if (!this.outlineCache) this.outlineCache = this.raster ? maskOutline(this.raster) : this.vectorPath()
    return this.outlineCache
  }

  /** True when `clip` can be used (vector selections); pixel selections go through `mask`. */
  get canClip(): boolean {
    return !this.raster
  }

  /** Clips a context whose transform maps document space. Vector selections only. */
  clip(g: CanvasRenderingContext2D): void {
    if (this.raster) throw new Error('A pixel selection has no clip path: use mask()')
    const p = new Path2D()
    if (this.inverted) {
      p.rect(-1e5, -1e5, 2e5, 2e5)
      for (const s of this.shapes) addShape(p, s)
      g.clip(p, 'evenodd')
    } else {
      for (const s of this.shapes) addShape(p, s)
      g.clip(p, 'nonzero')
    }
  }

  bounds(): Rect {
    if (this.boundsCache) return this.boundsCache
    let r: Rect
    if (this.raster) r = alphaBox(this.raster) ?? { x: 0, y: 0, w: 0, h: 0 }
    else if (this.inverted || !this.shapes.length) r = { x: 0, y: 0, w: this.docW, h: this.docH }
    else {
      let x0 = Infinity
      let y0 = Infinity
      let x1 = -Infinity
      let y1 = -Infinity
      for (const s of this.shapes) {
        x0 = Math.min(x0, s.x)
        y0 = Math.min(y0, s.y)
        x1 = Math.max(x1, s.x + s.w)
        y1 = Math.max(y1, s.y + s.h)
      }
      const x = Math.max(0, Math.floor(x0))
      const y = Math.max(0, Math.floor(y0))
      r = { x, y, w: Math.max(0, Math.min(this.docW, Math.ceil(x1)) - x), h: Math.max(0, Math.min(this.docH, Math.ceil(y1)) - y) }
    }
    this.boundsCache = r
    return r
  }

  /** Alpha mask of the selection over the document (cached: don't draw into it). */
  mask(): HTMLCanvasElement {
    if (this.raster) return this.raster
    if (this.maskCache) return this.maskCache
    const c = createCanvas(this.docW, this.docH)
    const g = ctx2d(c)
    g.save()
    this.clip(g)
    g.fillStyle = '#fff'
    g.fillRect(0, 0, this.docW, this.docH)
    g.restore()
    this.maskCache = c
    return c
  }

  isEmpty(): boolean {
    if (this.raster) {
      const b = this.bounds()
      return b.w < 1 || b.h < 1
    }
    return !this.inverted && this.shapes.every((s) => s.w < 1 || s.h < 1)
  }
}

/** Bounding box of the non-transparent pixels, or null. */
export function alphaBox(c: HTMLCanvasElement): Rect | null {
  const { width: w, height: h } = c
  const d = ctx2d(c, true).getImageData(0, 0, w, h).data
  let x0 = w
  let y0 = h
  let x1 = -1
  let y1 = -1
  for (let y = 0; y < h; y++) {
    const row = y * w * 4
    for (let x = 0; x < w; x++) {
      if (d[row + x * 4 + 3] > 0) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        y1 = y
      }
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
}

/**
 * The edges between selected and unselected pixels (alpha at 50%) as one path of
 * horizontal and vertical runs. Very busy masks are traced at a lower resolution.
 */
export function maskOutline(mask: HTMLCanvasElement): Path2D {
  let src = mask
  let k = 1
  for (;;) {
    const p = traceEdges(src, k, 400_000)
    if (p) return p
    k *= 2
    src = createCanvas(Math.ceil(mask.width / k), Math.ceil(mask.height / k))
    const g = ctx2d(src)
    g.imageSmoothingEnabled = true
    g.drawImage(mask, 0, 0, src.width, src.height)
  }
}

function traceEdges(c: HTMLCanvasElement, scale: number, limit: number): Path2D | null {
  const w = c.width
  const h = c.height
  const d = ctx2d(c, true).getImageData(0, 0, w, h).data
  const inside = new Uint8Array(w * h)
  for (let i = 0, j = 3; i < inside.length; i++, j += 4) inside[i] = d[j] >= 128 ? 1 : 0
  const p = new Path2D()
  let n = 0
  // Horizontal edges, between row y-1 and row y.
  for (let y = 0; y <= h; y++) {
    let x = 0
    while (x < w) {
      const a = y > 0 ? inside[(y - 1) * w + x] : 0
      const b = y < h ? inside[y * w + x] : 0
      if (a === b) {
        x++
        continue
      }
      const x0 = x
      while (x < w && (y > 0 ? inside[(y - 1) * w + x] : 0) !== (y < h ? inside[y * w + x] : 0)) x++
      p.moveTo(x0 * scale, y * scale)
      p.lineTo(x * scale, y * scale)
      if (++n > limit) return null
    }
  }
  // Vertical edges, between column x-1 and column x.
  for (let x = 0; x <= w; x++) {
    let y = 0
    while (y < h) {
      const a = x > 0 ? inside[y * w + x - 1] : 0
      const b = x < w ? inside[y * w + x] : 0
      if (a === b) {
        y++
        continue
      }
      const y0 = y
      while (y < h && (x > 0 ? inside[y * w + x - 1] : 0) !== (x < w ? inside[y * w + x] : 0)) y++
      p.moveTo(x * scale, y0 * scale)
      p.lineTo(x * scale, y * scale)
      if (++n > limit) return null
    }
  }
  return p
}

/** Blurs a mask's alpha (feather). The radius is about where the edge fades out. */
export function featherMask(mask: HTMLCanvasElement, radius: number): HTMLCanvasElement {
  const out = createCanvas(mask.width, mask.height)
  const g = ctx2d(out)
  g.filter = `blur(${Math.max(0.1, radius / 2)}px)`
  g.drawImage(mask, 0, 0)
  g.filter = 'none'
  return out
}

/** Sets alpha to 255 at or above the cut and 0 below it. */
export function thresholdMask(mask: HTMLCanvasElement, cut: number): HTMLCanvasElement {
  const out = createCanvas(mask.width, mask.height)
  const g = ctx2d(out, true)
  const img = ctx2d(mask, true).getImageData(0, 0, mask.width, mask.height)
  const d = img.data
  for (let i = 0; i < d.length; i += 4) {
    const v = d[i + 3] >= cut ? 255 : 0
    d[i] = d[i + 1] = d[i + 2] = 255
    d[i + 3] = v
  }
  g.putImageData(img, 0, 0)
  return out
}

/** Grows (positive) or shrinks (negative) a mask by about `px` pixels, with rounded corners. */
export function growMask(mask: HTMLCanvasElement, px: number): HTMLCanvasElement {
  if (!px) return mask
  const blurred = featherMask(mask, Math.abs(px))
  // A Gaussian with sigma px/2 is down to 2.3% at px from a straight edge.
  return thresholdMask(blurred, px > 0 ? 6 : 250)
}

export function borderMask(mask: HTMLCanvasElement, width: number): HTMLCanvasElement {
  const outer = growMask(mask, Math.ceil(width / 2))
  const inner = growMask(mask, -Math.floor(width / 2))
  const g = ctx2d(outer)
  g.globalCompositeOperation = 'destination-out'
  g.drawImage(inner, 0, 0)
  g.globalCompositeOperation = 'source-over'
  return outer
}

export function smoothMask(mask: HTMLCanvasElement, radius: number): HTMLCanvasElement {
  return thresholdMask(featherMask(mask, radius), 128)
}
