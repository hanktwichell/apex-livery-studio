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
  /** Keep the layer's transparency: paint only where it has pixels (alpha lock). */
  lockAlpha?: boolean
  /** Colour the eraser paints on an alpha-locked layer, as Photoshop does. */
  eraseColor?: string
  /** Symmetry axes in document space: each dab is repeated mirrored across them. */
  mirrorX?: number | null
  mirrorY?: number | null
  /** Symmetry across the car: the twin of a document point on the car's other side. */
  mirrorFn?: ((x: number, y: number) => [number, number] | null) | null
  /** Clone stamp: dabs copy `source` (document space) from `dx, dy` away. */
  clone?: { source: HTMLCanvasElement; dx: number; dy: number } | null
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
      const lockedErase = this.o.erase && this.o.lockAlpha && !this.o.mask
      const color = lockedErase ? (this.o.eraseColor ?? '#000000') : this.o.erase || this.o.mask || this.o.clone ? '#ffffff' : this.o.color
      d = makeDab(key, this.o.hardness, color)
      this.dabs.set(key, d)
    }
    return d
  }

  /** Adds a point in document coordinates; returns the document rectangle that changed. */
  /** The points a dab at (x, y) lands on with symmetry: itself, then its mirror images. */
  private mirrors(x: number, y: number): [number, number][] {
    const out: [number, number][] = [[x, y]]
    if (this.o.clone) return out
    const mx = this.o.mirrorX
    const my = this.o.mirrorY
    if (mx != null) out.push([2 * mx - x, y])
    if (my != null) out.push([x, 2 * my - y])
    if (mx != null && my != null) out.push([2 * mx - x, 2 * my - y])
    const m = this.o.mirrorFn?.(x, y)
    if (m) out.push(m)
    return out
  }

  add(x: number, y: number, pressure = 1): Rect | null {
    const p = this.o.pressureSize ? Math.max(0.05, pressure) : 1
    const pts: [number, number, number][] = []
    if (!this.last) {
      pts.push([x, y, p])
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
          pts.push([lx + (x - lx) * f, ly + (y - ly) * f, lp + (p - lp) * f])
          t += spacing
        }
        this.carry = dist - (t - spacing)
      }
      this.last = { x, y, p }
    }
    if (!pts.length) return null
    // Changed areas per mirror image, so symmetry doesn't redraw the space between them. A
    // mirror across the car can jump between panels: a dab far from the last starts a new area.
    const areas: Rect[][] = []
    for (const [px, py, pp] of pts) {
      this.mirrors(px, py).forEach(([mx, my], i) => {
        const c = this.stamp(mx, my, pp, px, py)
        const list = (areas[i] ??= [])
        const last = list[list.length - 1]
        if (last && near(last, c)) list[list.length - 1] = union(last, c)
        else list.push(c)
      })
    }
    let all: Rect | null = null
    for (const list of areas)
      for (const r of list ?? []) {
        this.apply(r)
        all = all ? union(all, r) : r
      }
    return all
  }

  private stamp(x: number, y: number, p: number, ox = x, oy = y): Rect {
    const size = Math.max(1, this.o.size * p)
    let d = this.dab(size)
    const g = ctx2d(this.stroke)
    const lx = x - this.edit.ox - d.width / 2
    const ly = y - this.edit.oy - d.height / 2
    const cl = this.o.clone
    if (cl) {
      // The dab's shape filled with the pixels at the source offset.
      const t = createCanvas(d.width, d.height)
      const tg = ctx2d(t)
      tg.drawImage(cl.source, -(ox + cl.dx - d.width / 2), -(oy + cl.dy - d.height / 2))
      tg.globalCompositeOperation = 'destination-in'
      tg.drawImage(d, 0, 0)
      d = t
    }
    g.save()
    if (this.o.selection?.canClip) {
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
    let src: HTMLCanvasElement = this.stroke
    let sx = 0
    let sy = 0
    const sel = this.o.selection
    if (sel && !sel.canClip) {
      // Pixel selection: weight this part of the stroke by the selection's alpha.
      const t = createCanvas(r0.w, r0.h)
      const tg = ctx2d(t)
      tg.drawImage(this.stroke, -r0.x, -r0.y)
      tg.globalCompositeOperation = 'destination-in'
      tg.drawImage(sel.mask(), -(r0.x + e.ox), -(r0.y + e.oy))
      src = t
      sx = r0.x
      sy = r0.y
    }
    const lockAlpha = !!this.o.lockAlpha && !this.o.mask
    if (this.o.mask) {
      g.globalCompositeOperation = 'destination-out'
      g.globalAlpha = op
      g.drawImage(src, sx, sy)
      if (this.value > 0) {
        g.globalCompositeOperation = 'lighter'
        g.globalAlpha = op * this.value
        g.drawImage(src, sx, sy)
      }
    } else if (this.o.erase && !lockAlpha) {
      g.globalCompositeOperation = 'destination-out'
      g.globalAlpha = op
      g.drawImage(src, sx, sy)
    } else {
      g.globalCompositeOperation = lockAlpha ? 'source-atop' : 'source-over'
      g.globalAlpha = op
      g.drawImage(src, sx, sy)
    }
    g.restore()
  }
}

/** Overlapping, or close enough that one area costs less than two. */
function near(a: Rect, b: Rect): boolean {
  const gap = Math.max(a.w, a.h, b.w, b.h)
  return b.x <= a.x + a.w + gap && a.x <= b.x + b.w + gap && b.y <= a.y + a.h + gap && a.y <= b.y + b.h + gap
}

function union(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }
}
