import { LiveryDocument, createCanvas, ctx2d } from '../doc/document'
import type { LayerMask, LayerSource, PixelLayer, Rect, TextData, XForm } from '../doc/types'
import type { HistoryEntry } from './history'
import type { StripeData } from './stripes'
import { crop } from './pixels'
import { corners, gridXf, isIdentityPlacement, normDeg, rasterSource, renderSource, tidyXf, translation, xfMatrix, type Rendered } from './layerSource'

// Free Transform for pixel layers: move, scale, rotate, skew, flip. The layer's original is
// kept (a logo's file, or the layer's own pixels the first time it is transformed) and every
// preview is rendered from it onto the pixel grid, so no number of transforms loses quality.
// Enter keeps the result; Esc puts the layer back.

/** Bounds of the pixels with alpha above `min`, or null if there are none. */
export function alphaBounds(c: HTMLCanvasElement, min = 2): Rect | null {
  const { width: w, height: h } = c
  const data = ctx2d(c, true).getImageData(0, 0, w, h).data
  let x0 = w
  let y0 = h
  let x1 = -1
  let y1 = -1
  for (let y = 0; y < h; y++) {
    let row = y * w * 4 + 3
    let any = false
    for (let x = 0; x < w; x++, row += 4) {
      if (data[row] > min) {
        any = true
        if (x < x0) x0 = x
        if (x > x1) x1 = x
      }
    }
    if (any) {
      if (y < y0) y0 = y
      y1 = y
    }
  }
  if (x1 < 0) return null
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
}

/** The fields of a pixel layer a transform changes. */
export interface LayerSnap {
  canvas: HTMLCanvasElement
  x: number
  y: number
  textData: TextData | undefined
  source: LayerSource | undefined
  mask: LayerMask | undefined
  stripes?: StripeData
}

export function snapLayer(l: PixelLayer): LayerSnap {
  return { canvas: l.canvas, x: l.x, y: l.y, textData: l.textData, source: l.source, mask: l.mask, stripes: l.stripes }
}

export function applySnap(l: PixelLayer, s: LayerSnap): void {
  l.canvas = s.canvas
  l.x = s.x
  l.y = s.y
  l.textData = s.textData
  l.source = s.source
  l.mask = s.mask
  l.stripes = s.stripes
}

export function identityXf(w: number, h: number, x = 0, y = 0): XForm {
  return { tx: x + w / 2, ty: y + h / 2, sx: 1, sy: 1, rot: 0, skew: 0 }
}

export function sameShape(a: XForm, b: XForm): boolean {
  return a.sx === b.sx && a.sy === b.sy && a.rot === b.rot && a.skew === b.skew
}

export function sameXf(a: XForm, b: XForm): boolean {
  return sameShape(a, b) && a.tx === b.tx && a.ty === b.ty
}

/**
 * Projects a logo wrapped on the car for a 2D placement: the pixels and the source with its
 * 3D anchor moved to match. Set by the editor; null when no matching model is loaded.
 */
export type DecalProjector = (source: LayerSource, xf: XForm) => { canvas: HTMLCanvasElement; x: number; y: number; source: LayerSource } | null

let projector: DecalProjector | null = null

export function setDecalProjector(p: DecalProjector | null): void {
  projector = p
}

/** Renders a source at a placement: flat, or wrapped on the car. */
export function renderPlaced(source: LayerSource, doc: LiveryDocument, xf: XForm = source.xf): { r: Rendered; source: LayerSource } {
  const clip = { x: 0, y: 0, w: doc.width, h: doc.height }
  if (source.decal) {
    const p = projector?.(source, xf)
    if (p) return { r: { canvas: p.canvas, x: p.x, y: p.y, clipped: false }, source: p.source }
    // No car to wrap it on: drawn flat until a matching model is loaded.
    const r = renderSource(source, clip, xf)
    return { r, source: { ...source, xf, clipped: r.clipped, decal: { ...source.decal, stale: true } } }
  }
  const r = renderSource(source, clip, xf)
  const same = r.clipped === !!source.clipped && xf === source.xf
  return { r, source: same ? source : { ...source, xf, clipped: r.clipped } }
}

/** Renders a source into a layer (canvas, position and the source itself). */
export function renderInto(layer: PixelLayer, source: LayerSource, doc: LiveryDocument): void {
  const { r, source: s } = renderPlaced(source, doc)
  layer.canvas = r.canvas
  layer.x = r.x
  layer.y = r.y
  layer.source = s
}

/**
 * Moves a mask by the change from one placement to another. A whole-pixel move shifts it;
 * anything else resamples it once from the mask as it was when the transform started.
 */
export function transformMask(m: LayerMask, delta: DOMMatrix, doc: LiveryDocument): LayerMask {
  const { a, b, c, d, e, f } = delta
  if (a === 1 && b === 0 && c === 0 && d === 1 && Number.isInteger(e) && Number.isInteger(f)) {
    if (!e && !f) return m
    return { ...m, x: m.x + e, y: m.y + f }
  }
  if (m.defaultColor >= 128) {
    // Outside the mask's canvas it shows the layer: keep that, inside the document.
    const out = createCanvas(doc.width, doc.height)
    const g = ctx2d(out)
    g.fillStyle = '#fff'
    g.fillRect(0, 0, doc.width, doc.height)
    g.setTransform(delta)
    g.globalCompositeOperation = 'destination-out'
    g.fillRect(m.x, m.y, m.canvas.width, m.canvas.height)
    g.globalCompositeOperation = 'source-over'
    g.imageSmoothingQuality = 'high'
    g.drawImage(m.canvas, m.x, m.y)
    return { ...m, canvas: out, x: 0, y: 0 }
  }
  const pts = [
    [m.x, m.y],
    [m.x + m.canvas.width, m.y],
    [m.x + m.canvas.width, m.y + m.canvas.height],
    [m.x, m.y + m.canvas.height]
  ].map(([x, y]) => delta.transformPoint(new DOMPoint(x, y)))
  let x0 = Math.floor(Math.min(...pts.map((p) => p.x)))
  let y0 = Math.floor(Math.min(...pts.map((p) => p.y)))
  let x1 = Math.ceil(Math.max(...pts.map((p) => p.x)))
  let y1 = Math.ceil(Math.max(...pts.map((p) => p.y)))
  x0 = Math.max(x0, -doc.width)
  y0 = Math.max(y0, -doc.height)
  x1 = Math.min(x1, doc.width * 2)
  y1 = Math.min(y1, doc.height * 2)
  const out = createCanvas(Math.max(1, x1 - x0), Math.max(1, y1 - y0))
  const g = ctx2d(out)
  g.imageSmoothingQuality = 'high'
  g.setTransform(translation(-x0, -y0).multiply(delta))
  g.drawImage(m.canvas, m.x, m.y)
  return { ...m, canvas: out, x: x0, y: y0 }
}

export class TransformSession {
  /** The original: a logo's file, or the layer's pixels cropped to their bounds. */
  readonly source: LayerSource
  /** True when the source was made from the layer's pixels by this session. */
  readonly fresh: boolean
  readonly empty: boolean
  readonly xf0: XForm
  /** Absolute placement: center in document pixels, scale, rotation and skew in degrees. */
  xf: XForm
  /** Reference point (pivot), in fractions of the box from its center: -0.5..0.5 on each side. */
  ref: [number, number] = [0, 0]
  readonly orig: LayerSnap
  private shown: { xf: XForm; clipped: boolean } | null = null
  /** A wrapped logo's source as last projected, with its anchor moved. */
  private projected: LayerSource | null = null

  constructor(
    readonly doc: LiveryDocument,
    readonly layer: PixelLayer
  ) {
    this.orig = snapLayer(layer)
    if (layer.source) {
      this.source = layer.source
      this.fresh = false
      this.empty = false
    } else if (layer.textData) {
      // Type keeps its whole box, so it can be set again at the same placement.
      this.source = rasterSource(layer.canvas, layer.name, false, undefined, identityXf(layer.canvas.width, layer.canvas.height, layer.x, layer.y))
      this.fresh = true
      this.empty = false
    } else {
      // Every pixel with any alpha belongs to the original.
      const b = alphaBounds(layer.canvas, 0)
      this.empty = !b
      const r = b ?? { x: 0, y: 0, w: layer.canvas.width, h: layer.canvas.height }
      this.source = rasterSource(crop(layer.canvas, r), layer.name, false, undefined, identityXf(r.w, r.h, layer.x + r.x, layer.y + r.y))
      this.fresh = true
    }
    this.xf0 = { ...this.source.xf }
    this.xf = { ...this.xf0 }
    this.shown = { xf: { ...this.xf0 }, clipped: !!this.source.clipped }
  }

  get w(): number {
    return this.source.width
  }

  get h(): number {
    return this.source.height
  }

  matrix(xf: XForm = this.xf): DOMMatrix {
    return xfMatrix(xf, this.w, this.h)
  }

  /** Corners as drawn (on the pixel grid), in document space: top-left, top-right, bottom-right, bottom-left. */
  corners(): [number, number][] {
    return corners(gridXf(this.xf, this.w, this.h), this.w, this.h)
  }

  /** A point of the box, given in fractions from its center (-0.5..0.5), in document space. */
  boxPoint(fx: number, fy: number, xf: XForm = this.xf): [number, number] {
    const p = this.matrix(xf).transformPoint(new DOMPoint(this.w * (0.5 + fx), this.h * (0.5 + fy)))
    return [p.x, p.y]
  }

  pivot(): [number, number] {
    return this.boxPoint(this.ref[0], this.ref[1])
  }

  /** Document point to fractions of the box from its center. */
  toFrac(x: number, y: number, xf: XForm = this.xf): [number, number] {
    const p = this.matrix(xf).inverse().transformPoint(new DOMPoint(x, y))
    return [p.x / this.w - 0.5, p.y / this.h - 0.5]
  }

  inside(x: number, y: number): boolean {
    const [fx, fy] = this.toFrac(x, y)
    return Math.abs(fx) <= 0.5 && Math.abs(fy) <= 0.5
  }

  /** Moves the box so that its point (fx, fy) sits at (px, py). */
  keep(fx: number, fy: number, px: number, py: number): void {
    const [qx, qy] = this.boxPoint(fx, fy)
    this.xf.tx += px - qx
    this.xf.ty += py - qy
  }

  /** Size of the box in document pixels along its own axes. */
  size(): { w: number; h: number } {
    return { w: Math.abs(this.xf.sx) * this.w, h: Math.abs(this.xf.sy) * this.h }
  }

  /** True when the box's sides run along the pixel grid. */
  axisAligned(): boolean {
    return this.xf.skew === 0 && Math.abs(normDeg(this.xf.rot)) % 90 === 0
  }

  /** Mirrors the box in document space about its center. */
  flip(axis: 'h' | 'v'): void {
    const xf = this.xf
    xf.rot = normDeg(-xf.rot)
    xf.skew = -xf.skew
    if (axis === 'h') xf.sx = -xf.sx
    else xf.sy = -xf.sy
  }

  /** Renders the current placement into the layer. */
  preview(): void {
    this.xf = tidyXf(this.xf)
    const xf = this.xf
    const l = this.layer
    const shown = this.shown
    if (this.source.decal) {
      // Wrapped on the car: every placement is projected again.
      const p = renderPlaced(this.source, this.doc, xf)
      l.canvas = p.r.canvas
      l.x = p.r.x
      l.y = p.r.y
      this.projected = p.source
      this.shown = { xf: { ...xf }, clipped: false }
      this.updateMask()
      return
    }
    // A whole-pixel move only shifts what is already rendered.
    if (shown && !shown.clipped && sameShape(shown.xf, xf)) {
      const dx = xf.tx - shown.xf.tx
      const dy = xf.ty - shown.xf.ty
      if (Number.isInteger(dx) && Number.isInteger(dy)) {
        l.x += dx
        l.y += dy
        this.shown = { xf: { ...xf }, clipped: false }
        this.updateMask()
        this.updateText()
        return
      }
    }
    const r = renderSource(this.source, { x: 0, y: 0, w: this.doc.width, h: this.doc.height }, xf)
    l.canvas = r.canvas
    l.x = r.x
    l.y = r.y
    this.shown = { xf: { ...xf }, clipped: r.clipped }
    this.updateMask()
    this.updateText()
  }

  private updateText(): void {
    // The source is the text as set, so the type stays editable at any placement.
    this.layer.textData = this.orig.textData
  }

  private updateMask(): void {
    const m = this.orig.mask
    if (!m) return
    const grid = (xf: XForm): DOMMatrix => this.matrix(gridXf(xf, this.w, this.h))
    const delta = grid(this.xf).multiply(grid(this.xf0).inverse())
    // Round off float noise so a plain move stays a shift.
    for (const k of ['a', 'b', 'c', 'd', 'e', 'f'] as const) {
      const v = delta[k]
      const r = Math.round(v)
      if (Math.abs(v - r) < 1e-9) delta[k] = r
    }
    this.layer.mask = transformMask(m, delta, this.doc)
  }

  cancel(): void {
    applySnap(this.layer, this.orig)
  }

  /** True when the placement differs from where it started. */
  get changed(): boolean {
    return !sameXf(tidyXf(this.xf), tidyXf(this.xf0))
  }

  commit(notify: () => void): HistoryEntry | null {
    if (!this.changed || this.empty) {
      this.cancel()
      return null
    }
    const layer = this.layer
    const xf = tidyXf(this.xf)
    const move = sameShape(xf, this.xf0)
    const dx = xf.tx - this.xf0.tx
    const dy = xf.ty - this.xf0.ty
    if (this.fresh && move && Number.isInteger(dx) && Number.isInteger(dy)) {
      // A whole-pixel move of plain pixels keeps them as they are.
      applySnap(layer, this.orig)
      layer.x += dx
      layer.y += dy
      this.xf = xf
      this.updateMask()
    } else {
      this.xf = xf
      this.preview()
      const kept: LayerSource = this.source.decal && this.projected ? { ...this.projected, xf } : { ...this.source, xf, clipped: this.shown?.clipped ?? false }
      // A transformed layer back at 100% and on whole pixels is plain pixels again.
      layer.source = !kept.placed && isIdentityPlacement(kept) && !kept.clipped ? undefined : kept
      if (layer.psdExtra && !kept.placed && !move) layer.psdExtra.__pixelsEdited = true
    }
    const before = { ...this.orig }
    const after = snapLayer(layer)
    return {
      label: move ? 'Move' : 'Free Transform',
      bytes: after.canvas.width * after.canvas.height * 4,
      undo: () => {
        applySnap(layer, before)
        notify()
      },
      redo: () => {
        applySnap(layer, after)
        notify()
      }
    }
  }
}
