import { createCanvas, ctx2d, intersectRect } from '../doc/document'
import type { Rect } from '../doc/types'
import { PixelEdit, makeDab, luminance } from './pixels'
import type { Selection } from './selection'

// Brush and eraser strokes, Photoshop style: dabs build up with Flow inside a stroke buffer,
// and the buffer is laid on the layer at the stroke's Opacity, so one stroke never goes past it.

export interface BrushOptions {
  size: number
  hardness: number
  opacity: number
  flow: number
  color: string
  erase: boolean
  /** Painting a mask: the colour's brightness is the mask value. */
  mask: boolean
  selection: Selection | null
  pressureSize: boolean
}

let strokeBuffer: HTMLCanvasElement | null = null

function buffer(w: number, h: number): HTMLCanvasElement {
  if (!strokeBuffer || strokeBuffer.width !== w || strokeBuffer.height !== h) strokeBuffer = createCanvas(w, h)
  const g = ctx2d(strokeBuffer)
  g.setTransform(1, 0, 0, 1, 0, 0)
  g.globalAlpha = 1
  g.globalCompositeOperation = 'source-over'
  g.clearRect(0, 0, w, h)
  return strokeBuffer
}

export class BrushStroke {
  private stroke: HTMLCanvasElement
  private dabs = new Map<number, HTMLCanvasElement>()
  private last: { x: number; y: number; p: number } | null = null
  private carry = 0
  private value: number

  constructor(
    readonly edit: PixelEdit,
    private o: BrushOptions
  ) {
    this.stroke = buffer(edit.canvas.width, edit.canvas.height)
    this.value = o.mask ? (o.erase ? 0 : luminance(o.color)) : 1
  }

  private dab(size: number): HTMLCanvasElement {
    const key = Math.max(1, Math.round(size * 2) / 2)
    let d = this.dabs.get(key)
    if (!d) {
      const color = this.o.erase || this.o.mask ? '#ffffff' : this.o.color
      d = makeDab(key, this.o.hardness, color)
      this.dabs.set(key, d)
    }
    return d
  }

  /** Adds a point in document coordinates; returns the document rectangle that changed. */
  add(x: number, y: number, pressure = 1): Rect | null {
    const p = this.o.pressureSize ? Math.max(0.05, pressure) : 1
    const changed: Rect[] = []
    if (!this.last) {
      changed.push(this.stamp(x, y, p))
      this.last = { x, y, p }
    } else {
      const { x: lx, y: ly, p: lp } = this.last
      const dist = Math.hypot(x - lx, y - ly)
      const size = this.o.size * Math.max(p, lp)
      const spacing = Math.max(0.6, size * 0.1)
      let t = spacing - this.carry
      if (dist > 0) {
        while (t <= dist) {
          const f = t / dist
          changed.push(this.stamp(lx + (x - lx) * f, ly + (y - ly) * f, lp + (p - lp) * f))
          t += spacing
        }
        this.carry = dist - (t - spacing)
      }
      this.last = { x, y, p }
    }
    if (!changed.length) return null
    let r = changed[0]
    for (const c of changed.slice(1)) {
      const nx = Math.min(r.x, c.x)
      const ny = Math.min(r.y, c.y)
      r = { x: nx, y: ny, w: Math.max(r.x + r.w, c.x + c.w) - nx, h: Math.max(r.y + r.h, c.y + c.h) - ny }
    }
    this.apply(r)
    return r
  }

  private stamp(x: number, y: number, p: number): Rect {
    const size = Math.max(1, this.o.size * p)
    const d = this.dab(size)
    const g = ctx2d(this.stroke)
    const lx = x - this.edit.ox - d.width / 2
    const ly = y - this.edit.oy - d.height / 2
    g.save()
    if (this.o.selection) {
      g.translate(-this.edit.ox, -this.edit.oy)
      this.o.selection.clip(g)
      g.translate(this.edit.ox, this.edit.oy)
    }
    g.globalAlpha = Math.min(1, Math.max(0.01, this.o.flow))
    g.drawImage(d, lx, ly)
    g.restore()
    return { x: x - d.width / 2 - 1, y: y - d.height / 2 - 1, w: d.width + 2, h: d.height + 2 }
  }

  /** Re-lays the stroke buffer over the starting pixels inside a document rectangle. */
  private apply(docRect: Rect): void {
    const e = this.edit
    const r0 = intersectRect({ x: Math.floor(docRect.x - e.ox), y: Math.floor(docRect.y - e.oy), w: Math.ceil(docRect.w) + 2, h: Math.ceil(docRect.h) + 2 }, { x: 0, y: 0, w: e.canvas.width, h: e.canvas.height })
    if (!r0) return
    e.markDirty({ x: r0.x + e.ox, y: r0.y + e.oy, w: r0.w, h: r0.h })
    e.restore(r0)
    const g = ctx2d(e.canvas)
    g.save()
    g.beginPath()
    g.rect(r0.x, r0.y, r0.w, r0.h)
    g.clip()
    const op = Math.min(1, Math.max(0, this.o.opacity))
    if (this.o.mask) {
      g.globalCompositeOperation = 'destination-out'
      g.globalAlpha = op
      g.drawImage(this.stroke, 0, 0)
      if (this.value > 0) {
        g.globalCompositeOperation = 'lighter'
        g.globalAlpha = op * this.value
        g.drawImage(this.stroke, 0, 0)
      }
    } else if (this.o.erase) {
      g.globalCompositeOperation = 'destination-out'
      g.globalAlpha = op
      g.drawImage(this.stroke, 0, 0)
    } else {
      g.globalAlpha = op
      g.drawImage(this.stroke, 0, 0)
    }
    g.restore()
  }
}
