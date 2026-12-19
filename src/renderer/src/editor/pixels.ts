import { LiveryDocument, createCanvas, ctx2d, unionRect, intersectRect } from '../doc/document'
import type { Layer, LayerMask, LayerSource, PixelLayer, Rect, TextData } from '../doc/types'
import type { HistoryEntry } from './history'
import type { StripeData } from './stripes'

// A pixel edit on a layer's pixels or its mask. The canvas is grown to cover the document
// first, the original is kept, and on commit only the changed rectangle goes to history.

export type EditWhich = 'pixels' | 'mask'

function maskToFull(mask: LayerMask, doc: LiveryDocument): HTMLCanvasElement {
  const c = createCanvas(doc.width, doc.height)
  const g = ctx2d(c)
  if (mask.defaultColor >= 128) {
    g.fillStyle = '#fff'
    g.fillRect(0, 0, doc.width, doc.height)
    g.clearRect(mask.x, mask.y, mask.canvas.width, mask.canvas.height)
  }
  g.drawImage(mask.canvas, mask.x, mask.y)
  return c
}

export function crop(src: HTMLCanvasElement, r: Rect): HTMLCanvasElement {
  const c = createCanvas(Math.max(1, r.w), Math.max(1, r.h))
  ctx2d(c).drawImage(src, -r.x, -r.y)
  return c
}

/**
 * Canvases that held an edit's starting pixels, kept for the next edit. A layer is usually as
 * big as the document (64 MB at 4096), and a new copy per brush stroke piled up on the GPU until
 * garbage collection got to it.
 */
const spareBases: HTMLCanvasElement[] = []
const SPARE_BASES = 2

function takeBase(src: HTMLCanvasElement): HTMLCanvasElement {
  const i = spareBases.findIndex((c) => c.width === src.width && c.height === src.height)
  const c = i >= 0 ? spareBases.splice(i, 1)[0] : createCanvas(src.width, src.height)
  const g = ctx2d(c)
  g.save()
  g.setTransform(1, 0, 0, 1, 0, 0)
  g.globalAlpha = 1
  g.globalCompositeOperation = 'copy'
  g.drawImage(src, 0, 0)
  g.restore()
  return c
}

/** An empty canvas of this size, from the spares when one fits. */
function takeBlank(w: number, h: number): HTMLCanvasElement {
  const i = spareBases.findIndex((c) => c.width === w && c.height === h)
  if (i < 0) return createCanvas(w, h)
  const c = spareBases.splice(i, 1)[0]
  const g = ctx2d(c)
  g.save()
  g.setTransform(1, 0, 0, 1, 0, 0)
  g.clearRect(0, 0, w, h)
  g.restore()
  return c
}

/**
 * Makes a pixel layer cover the whole document (and anything it already covers past the edges),
 * so a brush can reach everywhere; returns its old canvas and place, or null when it already did.
 */
function growToDocument(layer: PixelLayer, doc: LiveryDocument): { canvas: HTMLCanvasElement; x: number; y: number } | null {
  const minX = Math.min(0, layer.x)
  const minY = Math.min(0, layer.y)
  const maxX = Math.max(doc.width, layer.x + layer.canvas.width)
  const maxY = Math.max(doc.height, layer.y + layer.canvas.height)
  if (minX === layer.x && minY === layer.y && maxX - minX === layer.canvas.width && maxY - minY === layer.canvas.height) return null
  const old = { canvas: layer.canvas, x: layer.x, y: layer.y }
  const c = takeBlank(maxX - minX, maxY - minY)
  ctx2d(c).drawImage(layer.canvas, layer.x - minX, layer.y - minY)
  layer.canvas = c
  layer.x = minX
  layer.y = minY
  return old
}

function giveBack(c: HTMLCanvasElement): void {
  spareBases.unshift(c)
  if (spareBases.length > SPARE_BASES) spareBases.length = SPARE_BASES
}

export class PixelEdit {
  readonly canvas: HTMLCanvasElement
  private baseCanvas: HTMLCanvasElement | null
  /** Copy of the canvas as it was before the edit (same frame as `canvas`); gone once committed or cancelled. */
  get base(): HTMLCanvasElement {
    if (!this.baseCanvas) throw new Error('The edit is finished')
    return this.baseCanvas
  }
  /** Where `canvas` sits in the document. */
  readonly ox: number
  readonly oy: number
  dirty: Rect | null = null
  private replaced: { canvas: HTMLCanvasElement; x: number; y: number } | null = null
  private oldMask: LayerMask | null = null
  /** A transformed layer's original: painting bakes the pixels, so it is let go (and back on undo). */
  private oldSource: LayerSource | undefined
  /** Painting on type makes it pixels, as Photoshop's rasterize does (back on undo). */
  private oldText: TextData | undefined
  /** Painting on stripes makes them plain pixels (back on undo). */
  private oldStripes: StripeData | undefined

  constructor(
    readonly doc: LiveryDocument,
    readonly layer: Layer,
    readonly which: EditWhich
  ) {
    if (which === 'pixels') {
      if (layer.kind !== 'pixel') throw new Error('Not a pixel layer')
      this.oldSource = layer.source
      layer.source = undefined
      this.oldText = layer.textData
      layer.textData = undefined
      this.oldStripes = layer.stripes
      layer.stripes = undefined
      this.replaced = growToDocument(layer, doc)
      this.canvas = layer.canvas
      this.ox = layer.x
      this.oy = layer.y
    } else {
      if (!layer.mask) throw new Error('The layer has no mask')
      const m = layer.mask
      if (m.x !== 0 || m.y !== 0 || m.canvas.width !== doc.width || m.canvas.height !== doc.height) {
        this.oldMask = { ...m }
        layer.mask = { ...m, canvas: maskToFull(m, doc), x: 0, y: 0, defaultColor: 0 }
      }
      this.canvas = layer.mask!.canvas
      this.ox = 0
      this.oy = 0
    }
    this.baseCanvas = takeBase(this.canvas)
    if (layer.psdExtra) layer.psdExtra.__pixelsEdited = true
  }

  /** Marks a document-space rectangle as changed. */
  markDirty(r: Rect): void {
    const local = intersectRect({ x: r.x - this.ox, y: r.y - this.oy, w: r.w, h: r.h }, { x: 0, y: 0, w: this.canvas.width, h: this.canvas.height })
    if (!local) return
    const snapped = { x: Math.floor(local.x), y: Math.floor(local.y), w: Math.ceil(local.w + local.x - Math.floor(local.x)) + 1, h: Math.ceil(local.h + local.y - Math.floor(local.y)) + 1 }
    this.dirty = this.dirty ? unionRect(this.dirty, snapped) : snapped
    this.dirty = intersectRect(this.dirty, { x: 0, y: 0, w: this.canvas.width, h: this.canvas.height })
  }

  markAll(): void {
    this.dirty = { x: 0, y: 0, w: this.canvas.width, h: this.canvas.height }
  }

  /** Puts back the starting pixels inside a canvas-space rectangle. */
  restore(r: Rect | null = this.dirty): void {
    if (!r || !this.baseCanvas) return
    const g = ctx2d(this.canvas)
    g.save()
    g.globalAlpha = 1
    g.globalCompositeOperation = 'source-over'
    g.clearRect(r.x, r.y, r.w, r.h)
    g.drawImage(this.base, r.x, r.y, r.w, r.h, r.x, r.y, r.w, r.h)
    g.restore()
  }

  cancel(): void {
    this.restore({ x: 0, y: 0, w: this.canvas.width, h: this.canvas.height })
    this.revertContainer()
    // The layer has its old canvas back: the document-size one is free for the next edit.
    if (this.replaced && this.layer.kind === 'pixel' && this.layer.canvas !== this.canvas) giveBack(this.canvas)
    this.release()
  }

  /**
   * A layer grown to the document for this edit (a new layer, a logo, or one painted before)
   * is cut back to what it now holds: its old pixels and what the edit changed. A painted layer
   * would otherwise keep a whole document's worth of pixels (64 MB at 4096) for a few strokes.
   * Undo and redo swap the layer's canvas, which nothing draws into afterwards: the next edit
   * grows a new one. Null when the edit reached the whole canvas (it stays as is).
   */
  private commitTrimmed(label: string, r: Rect, notify: () => void): HistoryEntry | null {
    const layer = this.layer
    const old = this.replaced
    if (!old || this.which !== 'pixels' || layer.kind !== 'pixel' || !this.baseCanvas) return null
    const full = { x: 0, y: 0, w: this.canvas.width, h: this.canvas.height }
    // A new layer is one empty pixel: nothing of it to keep.
    const oldEmpty = old.canvas.width <= 1 && old.canvas.height <= 1
    const keep = intersectRect(oldEmpty ? r : unionRect(r, { x: old.x - this.ox, y: old.y - this.oy, w: old.canvas.width, h: old.canvas.height }), full)
    if (!keep || keep.w * keep.h >= full.w * full.h * 0.9) return null
    const kept = crop(this.canvas, keep)
    const pos = { x: this.ox + keep.x, y: this.oy + keep.y }
    layer.canvas = kept
    layer.x = pos.x
    layer.y = pos.y
    giveBack(this.canvas)
    this.release()
    const { oldSource, oldText, oldStripes } = this
    return {
      label,
      bytes: kept.width * kept.height * 4,
      undo: () => {
        layer.canvas = old.canvas
        layer.x = old.x
        layer.y = old.y
        if (oldSource) layer.source = oldSource
        if (oldText) layer.textData = oldText
        if (oldStripes) layer.stripes = oldStripes
        notify()
      },
      redo: () => {
        layer.canvas = kept
        layer.x = pos.x
        layer.y = pos.y
        if (oldSource) layer.source = undefined
        if (oldText) layer.textData = undefined
        if (oldStripes) layer.stripes = undefined
        notify()
      }
    }
  }

  /** Hands the starting pixels' canvas on to the next edit. */
  private release(): void {
    if (this.baseCanvas) giveBack(this.baseCanvas)
    this.baseCanvas = null
  }

  private revertContainer(): void {
    const layer = this.layer
    if (this.replaced && layer.kind === 'pixel') {
      layer.canvas = this.replaced.canvas
      layer.x = this.replaced.x
      layer.y = this.replaced.y
    }
    if (layer.kind === 'pixel' && this.oldSource) layer.source = this.oldSource
    if (layer.kind === 'pixel' && this.oldText) layer.textData = this.oldText
    if (layer.kind === 'pixel' && this.oldStripes) layer.stripes = this.oldStripes
    if (this.oldMask) layer.mask = this.oldMask
  }

  commit(label: string, notify: () => void): HistoryEntry | null {
    const r = this.dirty
    if (!r || !this.baseCanvas) {
      this.revertContainer()
      if (this.replaced && this.layer.kind === 'pixel' && this.layer.canvas !== this.canvas) giveBack(this.canvas)
      this.release()
      return null
    }
    const trimmed = this.commitTrimmed(label, r, notify)
    if (trimmed) return trimmed
    const layer = this.layer
    const which = this.which
    const before = crop(this.baseCanvas, r)
    const after = crop(this.canvas, r)
    this.release()
    const replaced = this.replaced
    const oldMask = this.oldMask
    const oldSource = this.oldSource
    const oldText = this.oldText
    const oldStripes = this.oldStripes
    const newCanvas = this.canvas
    const newMask = layer.mask
    const pos = which === 'pixels' && layer.kind === 'pixel' ? { x: layer.x, y: layer.y } : null
    const put = (img: HTMLCanvasElement): void => {
      const g = ctx2d(newCanvas)
      g.save()
      g.globalAlpha = 1
      g.globalCompositeOperation = 'source-over'
      g.clearRect(r.x, r.y, r.w, r.h)
      g.drawImage(img, r.x, r.y)
      g.restore()
    }
    return {
      label,
      bytes: r.w * r.h * 8 + (replaced || oldMask ? newCanvas.width * newCanvas.height * 4 : 0),
      undo: () => {
        put(before)
        if (replaced && layer.kind === 'pixel') {
          layer.canvas = replaced.canvas
          layer.x = replaced.x
          layer.y = replaced.y
        }
        if (oldMask) layer.mask = oldMask
        if (oldSource && layer.kind === 'pixel') layer.source = oldSource
        if (oldText && layer.kind === 'pixel') layer.textData = oldText
        if (oldStripes && layer.kind === 'pixel') layer.stripes = oldStripes
        notify()
      },
      redo: () => {
        put(after)
        if (replaced && layer.kind === 'pixel' && pos) {
          layer.canvas = newCanvas
          layer.x = pos.x
          layer.y = pos.y
        }
        if (oldMask) layer.mask = newMask
        if (oldSource && layer.kind === 'pixel') layer.source = undefined
        if (oldText && layer.kind === 'pixel') layer.textData = undefined
        if (oldStripes && layer.kind === 'pixel') layer.stripes = undefined
        notify()
      }
    }
  }
}

/** Brush tip: a white disc with a soft edge, drawn once per size/hardness. */
export function makeDab(diameter: number, hardness: number, color: string): HTMLCanvasElement {
  const d = Math.max(1, Math.ceil(diameter))
  const c = createCanvas(d + 2, d + 2)
  const g = ctx2d(c)
  const r = diameter / 2
  const cx = c.width / 2
  if (diameter <= 2) {
    g.fillStyle = color
    g.beginPath()
    g.arc(cx, cx, Math.max(0.5, r), 0, Math.PI * 2)
    g.fill()
    return c
  }
  const grad = g.createRadialGradient(cx, cx, 0, cx, cx, r)
  const h = Math.min(0.999, Math.max(0, hardness))
  const [cr, cg, cb] = parseColor(color)
  grad.addColorStop(0, `rgba(${cr},${cg},${cb},1)`)
  grad.addColorStop(h, `rgba(${cr},${cg},${cb},1)`)
  // A smooth falloff from the hard core to the edge.
  for (let i = 1; i <= 6; i++) {
    const t = i / 6
    const a = Math.pow(1 - t, 1.6)
    grad.addColorStop(h + (1 - h) * t, `rgba(${cr},${cg},${cb},${a.toFixed(3)})`)
  }
  g.fillStyle = grad
  g.beginPath()
  g.arc(cx, cx, r, 0, Math.PI * 2)
  g.fill()
  return c
}

export function parseColor(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (m) {
    const n = parseInt(m[1], 16)
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  }
  const m3 = /^#?([0-9a-f]{3})$/i.exec(hex.trim())
  if (m3) {
    const [r, g, b] = m3[1].split('').map((ch) => parseInt(ch + ch, 16))
    return [r, g, b]
  }
  const rgb = /rgba?\((\d+)[, ]+(\d+)[, ]+(\d+)/.exec(hex)
  if (rgb) return [+rgb[1], +rgb[2], +rgb[3]]
  return [0, 0, 0]
}

export function toHex(r: number, g: number, b: number): string {
  return '#' + [r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')
}

export function luminance(hex: string): number {
  const [r, g, b] = parseColor(hex)
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255
}
