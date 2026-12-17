import { createCanvas, ctx2d } from '../doc/document'
import type { Rect } from '../doc/types'

// Marquee selections: rectangles and ellipses, added together, optionally inverted.

export interface SelShape {
  type: 'rect' | 'ellipse'
  x: number
  y: number
  w: number
  h: number
}

export function normRect(x0: number, y0: number, x1: number, y1: number): Rect {
  return { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) }
}

export class Selection {
  constructor(
    readonly docW: number,
    readonly docH: number,
    readonly shapes: SelShape[] = [],
    readonly inverted = false
  ) {}

  with(shape: SelShape, add: boolean): Selection {
    return new Selection(this.docW, this.docH, add && !this.inverted ? [...this.shapes, shape] : [shape], false)
  }

  invert(): Selection {
    return new Selection(this.docW, this.docH, this.shapes, !this.inverted)
  }

  static all(w: number, h: number): Selection {
    return new Selection(w, h, [{ type: 'rect', x: 0, y: 0, w, h }])
  }

  private addShapes(p: Path2D): void {
    for (const s of this.shapes) {
      if (s.type === 'rect') p.rect(s.x, s.y, s.w, s.h)
      else {
        p.moveTo(s.x + s.w, s.y + s.h / 2)
        p.ellipse(s.x + s.w / 2, s.y + s.h / 2, s.w / 2, s.h / 2, 0, 0, Math.PI * 2)
      }
    }
  }

  /** Outline for drawing the marching ants. */
  outline(): Path2D {
    const p = new Path2D()
    this.addShapes(p)
    return p
  }

  /** Clips a context whose transform maps document space. */
  clip(g: CanvasRenderingContext2D): void {
    const p = new Path2D()
    if (this.inverted) {
      p.rect(-1e5, -1e5, 2e5, 2e5)
      this.addShapes(p)
      g.clip(p, 'evenodd')
    } else {
      this.addShapes(p)
      g.clip(p, 'nonzero')
    }
  }

  bounds(): Rect {
    if (this.inverted || !this.shapes.length) return { x: 0, y: 0, w: this.docW, h: this.docH }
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
    return { x, y, w: Math.min(this.docW, Math.ceil(x1)) - x, h: Math.min(this.docH, Math.ceil(y1)) - y }
  }

  /** Alpha mask of the selection over the document. */
  mask(): HTMLCanvasElement {
    const c = createCanvas(this.docW, this.docH)
    const g = ctx2d(c)
    g.save()
    this.clip(g)
    g.fillStyle = '#fff'
    g.fillRect(0, 0, this.docW, this.docH)
    g.restore()
    return c
  }

  isEmpty(): boolean {
    return !this.inverted && this.shapes.every((s) => s.w < 1 || s.h < 1)
  }
}
