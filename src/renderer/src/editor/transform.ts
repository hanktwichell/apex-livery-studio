import { LiveryDocument, createCanvas, ctx2d } from '../doc/document'
import type { PixelLayer, Rect } from '../doc/types'
import type { HistoryEntry } from './history'
import { crop } from './pixels'

// Free Transform for pixel layers: move, scale, rotate, flip. The layer shows the result
// while the box is open; Enter keeps it, Esc puts the layer back.

/** Bounds of the non-transparent pixels of a canvas, or null if it is empty. */
export function alphaBounds(c: HTMLCanvasElement): Rect | null {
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
      if (data[row] > 2) {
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

export interface XForm {
  tx: number
  ty: number
  sx: number
  sy: number
  rot: number
}

export class TransformSession {
  readonly src: HTMLCanvasElement
  readonly w: number
  readonly h: number
  /** Centre of the source content in document space. */
  readonly cx: number
  readonly cy: number
  xf: XForm = { tx: 0, ty: 0, sx: 1, sy: 1, rot: 0 }
  private orig: { canvas: HTMLCanvasElement; x: number; y: number; textData: PixelLayer['textData'] }

  constructor(
    readonly doc: LiveryDocument,
    readonly layer: PixelLayer
  ) {
    this.orig = { canvas: layer.canvas, x: layer.x, y: layer.y, textData: layer.textData }
    const b = alphaBounds(layer.canvas) ?? { x: 0, y: 0, w: layer.canvas.width, h: layer.canvas.height }
    this.src = crop(layer.canvas, b)
    this.w = b.w
    this.h = b.h
    this.cx = layer.x + b.x + b.w / 2
    this.cy = layer.y + b.y + b.h / 2
  }

  get empty(): boolean {
    return this.w <= 1 && this.h <= 1
  }

  matrix(): DOMMatrix {
    const { tx, ty, sx, sy, rot } = this.xf
    return new DOMMatrix()
      .translate(this.cx + tx, this.cy + ty)
      .rotate((rot * 180) / Math.PI)
      .scale(sx, sy)
  }

  /** Corners in document space: top-left, top-right, bottom-right, bottom-left. */
  corners(): [number, number][] {
    const m = this.matrix()
    const hw = this.w / 2
    const hh = this.h / 2
    return (
      [
        [-hw, -hh],
        [hw, -hh],
        [hw, hh],
        [-hw, hh]
      ] as [number, number][]
    ).map(([x, y]) => {
      const p = m.transformPoint(new DOMPoint(x, y))
      return [p.x, p.y]
    })
  }

  /** Document point to the source's local frame (centred, unscaled axes). */
  toLocal(x: number, y: number): [number, number] {
    const p = this.matrix().inverse().transformPoint(new DOMPoint(x, y))
    return [p.x, p.y]
  }

  /** Renders the current transform into the layer. */
  preview(): void {
    const cs = this.corners()
    const xs = cs.map((c) => c[0])
    const ys = cs.map((c) => c[1])
    const x0 = Math.floor(Math.min(...xs)) - 1
    const y0 = Math.floor(Math.min(...ys)) - 1
    const x1 = Math.ceil(Math.max(...xs)) + 1
    const y1 = Math.ceil(Math.max(...ys)) + 1
    const c = createCanvas(Math.max(1, Math.min(16384, x1 - x0)), Math.max(1, Math.min(16384, y1 - y0)))
    const g = ctx2d(c)
    g.imageSmoothingEnabled = true
    g.imageSmoothingQuality = 'high'
    const m = new DOMMatrix().translate(-x0, -y0).multiply(this.matrix()).translate(-this.w / 2, -this.h / 2)
    g.setTransform(m)
    g.drawImage(this.src, 0, 0)
    this.layer.canvas = c
    this.layer.x = x0
    this.layer.y = y0
    if (this.xf.rot !== 0 || this.xf.sx !== 1 || this.xf.sy !== 1) this.layer.textData = undefined
    else this.layer.textData = this.orig.textData
  }

  cancel(): void {
    this.layer.canvas = this.orig.canvas
    this.layer.x = this.orig.x
    this.layer.y = this.orig.y
    this.layer.textData = this.orig.textData
  }

  commit(notify: () => void): HistoryEntry | null {
    const { tx, ty, sx, sy, rot } = this.xf
    if (tx === 0 && ty === 0 && sx === 1 && sy === 1 && rot === 0) {
      this.cancel()
      return null
    }
    // A pure move keeps the original pixels.
    if (sx === 1 && sy === 1 && rot === 0 && Number.isInteger(tx) && Number.isInteger(ty)) {
      this.cancel()
      this.layer.x = this.orig.x + tx
      this.layer.y = this.orig.y + ty
    }
    const layer = this.layer
    const before = { ...this.orig }
    const after = { canvas: layer.canvas, x: layer.x, y: layer.y, textData: layer.textData }
    if (layer.psdExtra && (sx !== 1 || sy !== 1 || rot !== 0)) layer.psdExtra.__pixelsEdited = true
    return {
      label: sx === 1 && sy === 1 && rot === 0 ? 'Move' : 'Free Transform',
      bytes: after.canvas.width * after.canvas.height * 4,
      undo: () => {
        Object.assign(layer, before)
        notify()
      },
      redo: () => {
        Object.assign(layer, after)
        notify()
      }
    }
  }
}
