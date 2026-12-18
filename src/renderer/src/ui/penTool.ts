// The Pen tool on the 2D view: drawing new paths and editing the points of a vector layer.
// CanvasView passes the pointer and keys here while the Pen tool is chosen and draws the
// overlay this returns. Shapes are kept in their layer's SVG units; the view maps them.

import { editor } from '../editor/Editor'
import { xfMatrix } from '../editor/layerSource'
import type { PixelLayer } from '../doc/types'
import {
  anchor,
  cloneShape,
  hitShape,
  insertAnchor,
  moveAnchor,
  pullHandles,
  removeAnchor,
  segment,
  segmentCount,
  setHandle,
  tidy,
  toggleCorner,
  type Anchor,
  type Pt,
  type ShapeHit,
  type VectorShape
} from '../editor/vectorPath'

export interface PenView {
  toScreen: (x: number, y: number) => [number, number]
  toDoc: (x: number, y: number) => [number, number]
  invalidate: () => void
}

type Drag =
  | { kind: 'draft'; start: Pt; closing: boolean }
  | { kind: 'anchors'; start: Pt; orig: Map<string, Anchor>; moved: boolean; label: string }
  | { kind: 'handle'; path: number; sub: number; node: number; which: 'i' | 'o' }

const key = (p: number, s: number, n: number): string => `${p}:${s}:${n}`
const HIT = 7
const ACCENT = '#19a0ff'

export class PenTool {
  /** A path being drawn, in document pixels. */
  draft: { nodes: Anchor[] } | null = null
  /** The vector layer being edited and its shape in its own units, while a change is under way. */
  private work: { layer: PixelLayer; shape: VectorShape; m: DOMMatrix; inv: DOMMatrix } | null = null
  private sel = new Set<string>()
  private selLayer: PixelLayer | null = null
  private drag: Drag | null = null
  private mouse: Pt | null = null

  constructor(private v: PenView) {}

  reset(): void {
    this.draft = null
    this.drag = null
    this.work = null
    this.sel.clear()
  }

  get busy(): boolean {
    return !!this.draft || !!this.drag
  }

  /** The active vector layer with its shape and the map from its units to the document. */
  private target(): { layer: PixelLayer; shape: VectorShape; m: DOMMatrix; inv: DOMMatrix } | null {
    if (this.work) return this.work
    const layer = editor.vectorLayer
    const shape = layer && editor.vectorShapeOf(layer)
    if (!layer || !shape || !layer.source) return null
    if (this.selLayer !== layer) {
      this.sel.clear()
      this.selLayer = layer
    }
    const m = xfMatrix(layer.source.xf, layer.source.width, layer.source.height)
    return { layer, shape, m, inv: m.inverse() }
  }

  private screenOf(m: DOMMatrix, p: Pt): Pt {
    const d = m.transformPoint(new DOMPoint(p[0], p[1]))
    return this.v.toScreen(d.x, d.y)
  }

  private localOf(inv: DOMMatrix, x: number, y: number): Pt {
    const [dx, dy] = this.v.toDoc(x, y)
    const p = inv.transformPoint(new DOMPoint(dx, dy))
    return [p.x, p.y]
  }

  private hit(x: number, y: number): { t: NonNullable<ReturnType<PenTool['target']>>; h: ShapeHit } | null {
    const t = this.target()
    if (!t || t.layer.source?.decal) return null
    const h = hitShape(t.shape, [x, y], HIT, (p) => this.screenOf(t.m, p), (pi, si, ni) => this.sel.has(key(pi, si, ni)))
    return h ? { t, h } : null
  }

  /** Pointer down at screen (x, y). Returns true when the Pen tool took it. */
  down(e: PointerEvent, x: number, y: number): boolean {
    this.mouse = [x, y]
    if (this.draft) {
      const d = this.draft
      const first = d.nodes[0]
      const [fx, fy] = this.v.toScreen(first.p[0], first.p[1])
      if (d.nodes.length > 1 && Math.hypot(fx - x, fy - y) < 9) {
        this.drag = { kind: 'draft', start: [x, y], closing: true }
        return true
      }
      const p = this.constrained(e, x, y)
      d.nodes.push(anchor(p[0], p[1]))
      this.drag = { kind: 'draft', start: [x, y], closing: false }
      this.v.invalidate()
      return true
    }
    const hit = this.hit(x, y)
    if (hit) {
      const { t, h } = hit
      if (!editor.beginVectorEdit(t.layer)) return true
      const shape = cloneShape(t.shape)
      this.work = { layer: t.layer, shape, m: t.m, inv: t.inv }
      if (h.kind === 'handle') {
        this.drag = { kind: 'handle', path: h.path, sub: h.sub, node: h.node, which: h.which }
      } else {
        let label = 'Move Point'
        let k: string
        if (h.kind === 'segment') {
          const sp = shape.paths[h.path].subs[h.sub]
          const ni = insertAnchor(sp, h.seg, h.t)
          // Points after the new one move up by one.
          this.sel.clear()
          k = key(h.path, h.sub, ni)
          label = 'Add Point'
          editor.previewVector(shape)
        } else {
          k = key(h.path, h.sub, h.node)
          if (e.altKey) {
            toggleCorner(shape.paths[h.path].subs[h.sub], h.node)
            this.sel = new Set([k])
            this.finishWork('Convert Point')
            return true
          }
        }
        if (e.shiftKey && h.kind === 'anchor') {
          if (this.sel.has(k)) this.sel.delete(k)
          else this.sel.add(k)
        } else if (!this.sel.has(k)) this.sel = new Set([k])
        const orig = new Map<string, Anchor>()
        for (const s of this.sel) {
          const [pi, si, ni] = s.split(':').map(Number)
          const n = shape.paths[pi]?.subs[si]?.nodes[ni]
          if (n) orig.set(s, { p: [...n.p], i: [...n.i], o: [...n.o] })
        }
        this.drag = { kind: 'anchors', start: this.localOf(t.inv, x, y), orig, moved: h.kind === 'segment', label }
      }
      this.v.invalidate()
      return true
    }
    // Away from the shape: a new path.
    this.sel.clear()
    const p = this.constrained(e, x, y)
    this.draft = { nodes: [anchor(p[0], p[1])] }
    this.drag = { kind: 'draft', start: [x, y], closing: false }
    this.v.invalidate()
    return true
  }

  /** A new point, kept to 45° steps from the last one with Shift. */
  private constrained(e: { shiftKey: boolean }, x: number, y: number): Pt {
    const [dx, dy] = this.v.toDoc(x, y)
    const last = this.draft?.nodes[this.draft.nodes.length - 1]
    if (!e.shiftKey || !last) return [dx, dy]
    const w = dx - last.p[0]
    const h = dy - last.p[1]
    const a = Math.round(Math.atan2(h, w) / (Math.PI / 4)) * (Math.PI / 4)
    const len = Math.hypot(w, h)
    return [last.p[0] + Math.cos(a) * len, last.p[1] + Math.sin(a) * len]
  }

  move(e: PointerEvent, x: number, y: number): void {
    this.mouse = [x, y]
    const dr = this.drag
    if (!dr) return this.v.invalidate()
    if (dr.kind === 'draft' && this.draft) {
      if (Math.hypot(x - dr.start[0], y - dr.start[1]) < 3) return
      const n = dr.closing ? this.draft.nodes[0] : this.draft.nodes[this.draft.nodes.length - 1]
      const [dx, dy] = this.v.toDoc(x, y)
      // Dragging while closing shapes the curve into the first point, as in other editors.
      pullHandles(n, [dx, dy])
    } else if (this.work && dr.kind === 'anchors') {
      const p = this.localOf(this.work.inv, x, y)
      let mx = p[0] - dr.start[0]
      let my = p[1] - dr.start[1]
      if (e.shiftKey && !dr.moved) {
        if (Math.abs(mx) > Math.abs(my)) my = 0
        else mx = 0
      }
      for (const [k, o] of dr.orig) {
        const [pi, si, ni] = k.split(':').map(Number)
        const n = this.work.shape.paths[pi].subs[si].nodes[ni]
        n.p = [...o.p]
        n.i = [...o.i]
        n.o = [...o.o]
        moveAnchor(n, mx, my)
      }
      dr.moved = true
      editor.previewVector(this.work.shape)
    } else if (this.work && dr.kind === 'handle') {
      const n = this.work.shape.paths[dr.path].subs[dr.sub].nodes[dr.node]
      setHandle(n, dr.which, this.localOf(this.work.inv, x, y), e.altKey)
      editor.previewVector(this.work.shape)
    }
    this.v.invalidate()
  }

  up(): void {
    const dr = this.drag
    this.drag = null
    if (!dr) return
    if (dr.kind === 'draft') {
      if (dr.closing) void this.commit(true)
    } else if (dr.kind === 'anchors') {
      if (dr.moved) this.finishWork(dr.label)
      else {
        this.work = null
        void editor.endVectorEdit(null, '')
      }
    } else this.finishWork('Move Handle')
    this.v.invalidate()
  }

  private finishWork(label: string): void {
    const w = this.work
    if (!w) return
    void editor.endVectorEdit(w.shape, label).then(() => {
      if (this.work === w) this.work = null
      this.v.invalidate()
    })
  }

  dblclick(): boolean {
    if (!this.draft) return false
    void this.commit(false)
    return true
  }

  /** Ends the path being drawn: a closed shape or an open line, as a new layer. */
  async commit(closed: boolean): Promise<void> {
    const d = this.draft
    this.draft = null
    this.drag = null
    if (!d) return
    // A double-click adds the same point twice.
    const nodes = d.nodes.filter((n, i) => i === 0 || Math.hypot(n.p[0] - d.nodes[i - 1].p[0], n.p[1] - d.nodes[i - 1].p[1]) > 0.5)
    this.v.invalidate()
    if (nodes.length < 2) return
    const s = editor.settings
    const fill = closed && nodes.length > 2 && s.shapeFill
    const shape: VectorShape = {
      w: 1,
      h: 1,
      paths: [
        {
          subs: [{ nodes, closed: closed && nodes.length > 2 }],
          fill: fill ? editor.fg : null,
          stroke: fill ? null : editor.fg,
          width: Math.max(1, s.strokeWidth),
          rule: 'nonzero',
          extra: fill ? {} : { 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }
        }
      ]
    }
    this.sel.clear()
    await editor.addVectorLayer(shape, editor.nextShapeName(closed ? 'Shape' : 'Line'))
  }

  /** Keys while the Pen tool is in use. Returns true when handled. */
  key(e: KeyboardEvent): boolean {
    if (e.type !== 'keydown') return false
    if (this.draft) {
      if (e.key === 'Enter' || e.key === 'Escape') {
        void this.commit(false)
        return true
      }
      if (e.key === 'Backspace' || e.key === 'Delete') {
        this.draft.nodes.pop()
        if (!this.draft.nodes.length) this.draft = null
        this.v.invalidate()
        return true
      }
      return false
    }
    if (this.drag || e.ctrlKey || e.metaKey) return false
    const t = this.target()
    if (!t || !this.sel.size) return false
    if (e.key === 'Escape') {
      this.sel.clear()
      this.v.invalidate()
      return true
    }
    const arrows: Record<string, Pt> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
    if (e.key === 'Delete' || e.key === 'Backspace' || arrows[e.key]) {
      if (!editor.beginVectorEdit(t.layer)) return true
      const shape = cloneShape(t.shape)
      if (arrows[e.key]) {
        // A step of one document pixel (ten with Shift), whatever the layer's scale.
        const k = e.shiftKey ? 10 : 1
        const a = t.inv.transformPoint(new DOMPoint(0, 0))
        const b = t.inv.transformPoint(new DOMPoint(arrows[e.key][0] * k, arrows[e.key][1] * k))
        for (const s of this.sel) {
          const [pi, si, ni] = s.split(':').map(Number)
          const n = shape.paths[pi]?.subs[si]?.nodes[ni]
          if (n) moveAnchor(n, b.x - a.x, b.y - a.y)
        }
        this.work = { ...t, shape }
        this.finishWork('Nudge Point')
        return true
      }
      // Remove from the end so the indexes stay right.
      const keys = [...this.sel].map((s) => s.split(':').map(Number)).sort((a, b) => b[0] - a[0] || b[1] - a[1] || b[2] - a[2])
      for (const [pi, si, ni] of keys) {
        const sp = shape.paths[pi]?.subs[si]
        if (sp) removeAnchor(sp, ni)
      }
      this.sel.clear()
      tidy(shape)
      if (!shape.paths.length) {
        void editor.endVectorEdit(null, '').then(() => editor.deleteLayer())
        return true
      }
      this.work = { ...t, shape }
      this.finishWork('Delete Point')
      return true
    }
    return false
  }

  /** The cursor over (x, y), or '' for the default pen cursor. */
  cursor(x: number, y: number): string {
    if (this.draft) {
      const f = this.draft.nodes[0]
      const [fx, fy] = this.v.toScreen(f.p[0], f.p[1])
      return this.draft.nodes.length > 1 && Math.hypot(fx - x, fy - y) < 9 ? 'pointer' : 'crosshair'
    }
    const h = this.hit(x, y)
    if (!h) return 'crosshair'
    return h.h.kind === 'segment' ? 'copy' : 'move'
  }

  /** Draws the path being made, or the edited shape's points, in screen space. */
  draw(g: CanvasRenderingContext2D): void {
    g.save()
    g.lineWidth = 1
    if (this.draft) {
      const nodes = this.draft.nodes
      const S = (p: Pt): Pt => this.v.toScreen(p[0], p[1])
      g.strokeStyle = ACCENT
      g.beginPath()
      const a0 = S(nodes[0].p)
      g.moveTo(a0[0], a0[1])
      for (let i = 1; i < nodes.length; i++) {
        const c1 = S(nodes[i - 1].o)
        const c2 = S(nodes[i].i)
        const p = S(nodes[i].p)
        g.bezierCurveTo(c1[0], c1[1], c2[0], c2[1], p[0], p[1])
      }
      // The next segment follows the pointer.
      if (this.mouse && !this.drag) {
        const last = nodes[nodes.length - 1]
        const c1 = S(last.o)
        g.bezierCurveTo(c1[0], c1[1], this.mouse[0], this.mouse[1], this.mouse[0], this.mouse[1])
      }
      g.stroke()
      nodes.forEach((n, i) => {
        this.drawHandles(g, S, n)
        this.drawAnchor(g, S(n.p), i === nodes.length - 1, i === 0 && nodes.length > 1)
      })
      g.restore()
      return
    }
    const t = this.target()
    if (!t || editor.tool !== 'pen') {
      g.restore()
      return
    }
    const S = (p: Pt): Pt => this.screenOf(t.m, p)
    g.strokeStyle = ACCENT
    g.beginPath()
    for (const p of t.shape.paths) {
      for (const sp of p.subs) {
        const a = S(sp.nodes[0].p)
        g.moveTo(a[0], a[1])
        for (let k = 0; k < segmentCount(sp); k++) {
          const [, c1, c2, e] = segment(sp, k).map(S)
          g.bezierCurveTo(c1[0], c1[1], c2[0], c2[1], e[0], e[1])
        }
        if (sp.closed) g.closePath()
      }
    }
    g.stroke()
    t.shape.paths.forEach((p, pi) =>
      p.subs.forEach((sp, si) =>
        sp.nodes.forEach((n, ni) => {
          const on = this.sel.has(key(pi, si, ni))
          if (on) this.drawHandles(g, S, n)
          this.drawAnchor(g, S(n.p), on, false)
        })
      )
    )
    g.restore()
  }

  private drawHandles(g: CanvasRenderingContext2D, S: (p: Pt) => Pt, n: Anchor): void {
    const p = S(n.p)
    for (const h of [n.i, n.o]) {
      const q = S(h)
      if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.5) continue
      g.strokeStyle = ACCENT
      g.beginPath()
      g.moveTo(p[0], p[1])
      g.lineTo(q[0], q[1])
      g.stroke()
      g.fillStyle = '#fff'
      g.beginPath()
      g.arc(q[0], q[1], 3.5, 0, Math.PI * 2)
      g.fill()
      g.stroke()
    }
  }

  private drawAnchor(g: CanvasRenderingContext2D, p: Pt, on: boolean, ring: boolean): void {
    g.fillStyle = on ? ACCENT : '#fff'
    g.strokeStyle = ACCENT
    g.fillRect(p[0] - 3.5, p[1] - 3.5, 7, 7)
    g.strokeRect(p[0] - 3.5, p[1] - 3.5, 7, 7)
    if (ring) {
      g.beginPath()
      g.arc(p[0], p[1], 8, 0, Math.PI * 2)
      g.stroke()
    }
  }
}
