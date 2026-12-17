import { LiveryDocument, ctx2d, layerBounds, layerRev } from '../doc/document'
import type { Layer, PixelLayer, Rect } from '../doc/types'
import { corners, cornersBounds, gridXf } from './layerSource'
import { alphaBounds } from './transform'

// Where each layer's content sits, for the move tool's box, smart guides, Align and
// auto-select. A layer's pixel bounds are cached per canvas and kept across moves, which
// shift the layer without touching its pixels.

const cache = new WeakMap<HTMLCanvasElement, { rev: number; rect: Rect | null }>()

/** The canvas's pixel bounds (any alpha), in canvas pixels. */
export function contentRect(l: PixelLayer): Rect | null {
  const rev = layerRev(l)
  const hit = cache.get(l.canvas)
  if (hit && hit.rev === rev) return hit.rect
  const rect = alphaBounds(l.canvas, 0)
  cache.set(l.canvas, { rev, rect })
  return rect
}

/** The cached bounds without working them out again (a drag in progress), or undefined. */
export function cachedContentRect(l: PixelLayer): Rect | null | undefined {
  return cache.get(l.canvas)?.rect
}

/** Call around a change that moves a layer's pixels without changing them. */
export function keepContentRect(l: Layer, change: () => void): void {
  const before = l.kind === 'pixel' ? cache.get(l.canvas) : undefined
  const rev = l.kind === 'pixel' ? layerRev(l) : 0
  change()
  if (l.kind === 'pixel' && before && before.rev === rev && cache.get(l.canvas) === before) before.rev = layerRev(l)
}

export interface LayerBox {
  /** Top-left, top-right, bottom-right, bottom-left, in document pixels. */
  corners: [number, number][]
  /** Axis-aligned bounds of the corners. */
  rect: Rect
  /** The box is a placed or transformed original (it may be turned). */
  source: boolean
}

function rectCorners(r: Rect): [number, number][] {
  return [
    [r.x, r.y],
    [r.x + r.w, r.y],
    [r.x + r.w, r.y + r.h],
    [r.x, r.y + r.h]
  ]
}

/**
 * The layer's box: a logo's or transformed layer's placement, a pixel layer's content
 * bounds, a group's union. `cheap` skips working out bounds that aren't cached yet for
 * layers bigger than `cheapArea` pixels.
 */
export function layerBox(l: Layer, doc: LiveryDocument, cheap = false, cheapArea = 4 * 1024 * 1024): LayerBox | null {
  if (l.kind === 'pixel') {
    if (l.source) {
      const s = l.source
      const cs = corners(gridXf(s.xf, s.width, s.height), s.width, s.height)
      return { corners: cs, rect: cornersBounds(cs), source: true }
    }
    let r: Rect | null | undefined
    if (cheap && l.canvas.width * l.canvas.height > cheapArea) {
      const hit = cache.get(l.canvas)
      if (!hit || hit.rev !== layerRev(l)) return null
      r = hit.rect
    } else r = contentRect(l)
    if (!r) return null
    const rect = { x: l.x + r.x, y: l.y + r.y, w: r.w, h: r.h }
    return { corners: rectCorners(rect), rect, source: false }
  }
  if (l.kind === 'group') {
    let u: Rect | null = null
    for (const c of l.children) {
      if (!c.visible) continue
      const b = layerBox(c, doc, cheap, cheapArea)
      if (!b) continue
      const r = b.rect
      u = u ? { x: Math.min(u.x, r.x), y: Math.min(u.y, r.y), w: Math.max(u.x + u.w, r.x + r.w) - Math.min(u.x, r.x), h: Math.max(u.y + u.h, r.y + r.h) - Math.min(u.y, r.y) } : r
    }
    return u ? { corners: rectCorners(u), rect: u, source: false } : null
  }
  const r = layerBounds(l, doc)
  return r ? { corners: rectCorners(r), rect: r, source: false } : null
}

/** Opacity of a layer's own pixels (and mask) at a document point, 0..255. */
function alphaAt(l: PixelLayer, x: number, y: number): number {
  const px = Math.floor(x - l.x)
  const py = Math.floor(y - l.y)
  if (px < 0 || py < 0 || px >= l.canvas.width || py >= l.canvas.height) return 0
  let a = ctx2d(l.canvas, true).getImageData(px, py, 1, 1).data[3]
  const m = l.mask
  if (a && m && !m.disabled) {
    const mx = Math.floor(x - m.x)
    const my = Math.floor(y - m.y)
    const v = mx < 0 || my < 0 || mx >= m.canvas.width || my >= m.canvas.height ? m.defaultColor : ctx2d(m.canvas, true).getImageData(mx, my, 1, 1).data[3]
    a = Math.round((a * v) / 255)
  }
  return Math.round(a * l.opacity)
}

/**
 * The topmost visible layer with pixels at a document point (the move tool's auto-select).
 * Guides and the export mask are overlays and never picked; the material map only when shown.
 */
export function pickLayerAt(doc: LiveryDocument, x: number, y: number, opts: { region: boolean; group: boolean }): Layer | null {
  const visit = (g: Layer & { kind: 'group' }, top: Layer | null): Layer | null => {
    for (let i = g.children.length - 1; i >= 0; i--) {
      const l = g.children[i]
      if (!l.visible || l.role === 'guide' || l.role === 'exportMask') continue
      if (!opts.region && (l.role === 'region' || l.role === 'spec')) continue
      const owner = top ?? (opts.group && l.kind === 'group' ? l : null)
      if (l.kind === 'group') {
        const hit = visit(l, owner)
        if (hit) return hit
      } else if (l.kind === 'pixel' && alphaAt(l, x, y) > 8) return owner ?? l
    }
    return null
  }
  return visit(doc.root, null)
}

/** Edges and centres of a box, the lines smart guides snap to. */
export function guideLines(r: Rect): { x: number[]; y: number[] } {
  return { x: [r.x, r.x + r.w / 2, r.x + r.w], y: [r.y, r.y + r.h / 2, r.y + r.h] }
}

export interface Snapped {
  /** Shift that puts the nearest line of the moving box on a guide (0 when none is near). */
  dx: number
  dy: number
  /** The guides used, for drawing. */
  gx: number | null
  gy: number | null
}

/** Snaps lines (a box's edges and centre) to the nearest guide within `tol`. */
export function snapLines(mx: number[], my: number[], gx: number[], gy: number[], tol: number): Snapped {
  const best = (ms: number[], gs: number[]): [number, number | null] => {
    let d = 0
    let g: number | null = null
    let bd = tol
    for (const m of ms)
      for (const t of gs) {
        const e = Math.abs(t - m)
        if (e <= bd) {
          bd = e
          d = t - m
          g = t
        }
      }
    return [d, g]
  }
  const [dx, gxv] = best(mx, gx)
  const [dy, gyv] = best(my, gy)
  return { dx, dy, gx: gxv, gy: gyv }
}

/**
 * Lines smart guides snap to: the canvas's edges and centre, the selection's, and every other
 * visible layer's box (bounds that would take long to work out are left out until known).
 */
export function guideTargets(doc: LiveryDocument, moving: Layer, opts: { region: boolean; selection: Rect | null }): { x: number[]; y: number[] } {
  const xs = [0, doc.width / 2, doc.width]
  const ys = [0, doc.height / 2, doc.height]
  const add = (r: Rect): void => {
    const g = guideLines(r)
    xs.push(...g.x)
    ys.push(...g.y)
  }
  if (opts.selection && opts.selection.w > 0 && opts.selection.h > 0) add(opts.selection)
  let n = 0
  const visit = (l: Layer): void => {
    if (n > 400 || l === moving || !l.visible || l.role === 'guide' || l.role === 'exportMask') return
    if (!opts.region && (l.role === 'region' || l.role === 'spec')) return
    if (l.kind === 'group') return l.children.forEach(visit)
    if (l.kind !== 'pixel') return
    n++
    const b = layerBox(l, doc, true)
    if (b && !(b.rect.x === 0 && b.rect.y === 0 && b.rect.w === doc.width && b.rect.h === doc.height)) add(b.rect)
  }
  doc.root.children.forEach(visit)
  return { x: xs, y: ys }
}
