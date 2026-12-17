import { useEffect, useRef } from 'react'
import { editor, type ToolId } from '../editor/Editor'
import type { TransformSession } from '../editor/transform'
import { normRect, polyShape, type SelMode } from '../editor/selection'

// The 2D document view: zoom and pan, the tools' pointer handling, and screen-space overlays
// (brush cursor, selection outline, transform box, drag previews).

export interface CursorInfo {
  x: number
  y: number
  source: '2d' | '3d'
}

export function publishCursor(info: CursorInfo | null): void {
  window.dispatchEvent(new CustomEvent('lmu-cursor', { detail: info }))
}

type Drag =
  | { kind: 'pan'; sx: number; sy: number; px: number; py: number }
  | { kind: 'paint' }
  | { kind: 'gradient'; x0: number; y0: number; x1: number; y1: number }
  | { kind: 'marquee'; x0: number; y0: number; x1: number; y1: number; mode: SelMode; shiftAtStart: boolean; ellipse: boolean }
  | { kind: 'lasso'; pts: [number, number][]; mode: SelMode }
  | { kind: 'shape'; tool: 'rect' | 'ellipse' | 'line'; x0: number; y0: number; x1: number; y1: number }
  | { kind: 'move'; lx: number; ly: number; dx: number; dy: number }
  | { kind: 'eyedrop' }
  | { kind: 'xf-move'; x0: number; y0: number; tx: number; ty: number }
  | { kind: 'xf-scale'; hx: number; hy: number; anchor: [number, number]; w0: number; h0: number; sx0: number; sy0: number }
  | { kind: 'xf-rotate'; a0: number; rot0: number }

const HANDLE = 6

export default function CanvasView() {
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const st = useRef({
    zoom: 0.2,
    panX: 20,
    panY: 20,
    mouse: null as null | { x: number; y: number },
    other: null as null | CursorInfo,
    drag: null as Drag | null,
    space: false,
    antsOffset: 0,
    queued: false,
    hoverHandle: '' as string,
    lastDoc: null as null | object,
    /** View rotation (radians) and mirror. */
    rot: 0,
    flip: false,
    /** Polygonal lasso points so far. */
    poly: null as null | { pts: [number, number][]; mode: SelMode },
    lastTool: '' as string
  })

  useEffect(() => {
    const canvas = canvasRef.current!
    const wrap = wrapRef.current!
    const s = st.current
    let dpr = window.devicePixelRatio || 1

    const size = (): void => {
      dpr = window.devicePixelRatio || 1
      canvas.width = Math.max(1, Math.round(wrap.clientWidth * dpr))
      canvas.height = Math.max(1, Math.round(wrap.clientHeight * dpr))
      invalidate()
    }

    // Screen = pan + R(rot) * (mirror * doc * zoom).
    const toScreen = (x: number, y: number): [number, number] => {
      const fx = (s.flip ? -x : x) * s.zoom
      const fy = y * s.zoom
      const c = Math.cos(s.rot)
      const n = Math.sin(s.rot)
      return [s.panX + c * fx - n * fy, s.panY + n * fx + c * fy]
    }
    const toDoc = (x: number, y: number): [number, number] => {
      const vx = x - s.panX
      const vy = y - s.panY
      const c = Math.cos(-s.rot)
      const n = Math.sin(-s.rot)
      const fx = (c * vx - n * vy) / s.zoom
      const fy = (n * vx + c * vy) / s.zoom
      return [s.flip ? -fx : fx, fy]
    }
    /** Moves the view so a document point sits at a screen point. */
    const pin = (docX: number, docY: number, sx: number, sy: number): void => {
      s.panX = 0
      s.panY = 0
      const [ax, ay] = toScreen(docX, docY)
      s.panX = sx - ax
      s.panY = sy - ay
    }
    /** Canvas transform for drawing in document space. */
    const docMatrix = (g: CanvasRenderingContext2D): void => {
      const c = Math.cos(s.rot) * s.zoom
      const n = Math.sin(s.rot) * s.zoom
      const f = s.flip ? -1 : 1
      g.setTransform(dpr * c * f, dpr * n * f, -dpr * n, dpr * c, dpr * s.panX, dpr * s.panY)
    }

    const fit = (): void => {
      const d = editor.doc
      if (!d) return
      const w = wrap.clientWidth
      const h = wrap.clientHeight
      const c = Math.abs(Math.cos(s.rot))
      const n = Math.abs(Math.sin(s.rot))
      const bw = c * d.width + n * d.height
      const bh = n * d.width + c * d.height
      s.zoom = Math.min((w - 30) / bw, (h - 30) / bh)
      pin(d.width / 2, d.height / 2, w / 2, h / 2)
      invalidate()
    }

    const zoomAt = (factor: number, cx: number, cy: number): void => {
      const nz = Math.min(32, Math.max(0.02, s.zoom * factor))
      const [dx, dy] = toDoc(cx, cy)
      s.zoom = nz
      pin(dx, dy, cx, cy)
      invalidate()
    }

    /** Rotates or mirrors the view about its centre. */
    const turn = (rot: number, flip: boolean): void => {
      const cx = wrap.clientWidth / 2
      const cy = wrap.clientHeight / 2
      const [dx, dy] = toDoc(cx, cy)
      s.rot = Math.round(rot / (Math.PI / 12)) * (Math.PI / 12)
      s.rot = Math.atan2(Math.sin(s.rot), Math.cos(s.rot))
      s.flip = flip
      pin(dx, dy, cx, cy)
      window.dispatchEvent(new CustomEvent('lmu-view', { detail: { rot: s.rot, flip: s.flip } }))
      invalidate()
    }

    const invalidate = (): void => {
      if (s.queued) return
      s.queued = true
      requestAnimationFrame(() => {
        s.queued = false
        draw()
      })
    }

    const transformHit = (t: TransformSession, x: number, y: number): string => {
      const cs = t.corners().map(([a, b]) => toScreen(a, b))
      const mids = cs.map((c, i) => {
        const n = cs[(i + 1) % 4]
        return [(c[0] + n[0]) / 2, (c[1] + n[1]) / 2]
      })
      const near = (p: number[]): boolean => Math.abs(p[0] - x) <= HANDLE + 3 && Math.abs(p[1] - y) <= HANDLE + 3
      const names = ['tl', 'tr', 'br', 'bl']
      for (let i = 0; i < 4; i++) if (near(cs[i])) return names[i]
      const mnames = ['t', 'r', 'b', 'l']
      for (let i = 0; i < 4; i++) if (near(mids[i])) return mnames[i]
      const [lx, ly] = t.toLocal(...toDoc(x, y))
      if (Math.abs(lx) <= t.w / 2 && Math.abs(ly) <= t.h / 2) return 'in'
      return 'rot'
    }

    const handleSigns: Record<string, [number, number]> = { tl: [-1, -1], tr: [1, -1], br: [1, 1], bl: [-1, 1], t: [0, -1], r: [1, 0], b: [0, 1], l: [-1, 0] }

    const draw = (): void => {
      const g = canvas.getContext('2d')!
      g.setTransform(1, 0, 0, 1, 0, 0)
      g.fillStyle = '#202226'
      g.fillRect(0, 0, canvas.width, canvas.height)
      const d = editor.doc
      if (!d) return
      docMatrix(g)
      g.imageSmoothingEnabled = s.zoom < 1.5
      g.imageSmoothingQuality = 'high'
      g.fillStyle = '#808080'
      g.fillRect(0, 0, d.width, d.height)
      g.drawImage(editor.regionView ? editor.regionCanvas : (editor.overlayCanvas ?? editor.liveryCanvas), 0, 0)
      g.strokeStyle = 'rgba(0,0,0,0.6)'
      g.lineWidth = 1 / s.zoom
      g.strokeRect(-0.5 / s.zoom, -0.5 / s.zoom, d.width + 1 / s.zoom, d.height + 1 / s.zoom)

      // Grid.
      if (editor.showGrid && editor.gridSize * s.zoom >= 5) {
        const step = editor.gridSize
        g.beginPath()
        for (let x = step; x < d.width; x += step) {
          g.moveTo(x, 0)
          g.lineTo(x, d.height)
        }
        for (let y = step; y < d.height; y += step) {
          g.moveTo(0, y)
          g.lineTo(d.width, y)
        }
        g.strokeStyle = 'rgba(0,0,0,0.35)'
        g.lineWidth = 2 / s.zoom
        g.stroke()
        g.strokeStyle = 'rgba(120,200,255,0.55)'
        g.lineWidth = 1 / s.zoom
        g.stroke()
      }

      // Symmetry axes.
      const sym = editor.settings.symmetry
      if (sym !== 'off') {
        g.save()
        g.setLineDash([10 / s.zoom, 6 / s.zoom])
        g.lineWidth = 1.5 / s.zoom
        g.strokeStyle = 'rgba(255,170,40,0.9)'
        g.beginPath()
        if (sym === 'x' || sym === 'xy') {
          g.moveTo(editor.symmetryX, 0)
          g.lineTo(editor.symmetryX, d.height)
        }
        if (sym === 'y' || sym === 'xy') {
          g.moveTo(0, editor.symmetryY)
          g.lineTo(d.width, editor.symmetryY)
        }
        g.stroke()
        g.restore()
      }
      g.setTransform(dpr, 0, 0, dpr, 0, 0)

      // Selection outline.
      if (editor.selection) {
        g.save()
        docMatrix(g)
        const path = editor.selection.outline()
        g.lineWidth = 1 / s.zoom
        g.setLineDash([4 / s.zoom, 4 / s.zoom])
        g.strokeStyle = '#000'
        g.lineDashOffset = -s.antsOffset / s.zoom
        g.stroke(path)
        g.strokeStyle = '#fff'
        g.lineDashOffset = (-s.antsOffset + 4) / s.zoom
        g.stroke(path)
        if (editor.selection.inverted) {
          g.strokeStyle = 'rgba(255,255,255,0.5)'
          g.strokeRect(0, 0, d.width, d.height)
        }
        g.restore()
      }

      // Transform box.
      const t = editor.transform
      if (t) {
        const cs = t.corners().map(([a, b]) => toScreen(a, b))
        g.strokeStyle = '#2e8bff'
        g.lineWidth = 1
        g.setLineDash([])
        g.beginPath()
        cs.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
        g.closePath()
        g.stroke()
        const pts = [...cs, ...cs.map((c, i) => [(c[0] + cs[(i + 1) % 4][0]) / 2, (c[1] + cs[(i + 1) % 4][1]) / 2])]
        for (const [x, y] of pts) {
          g.fillStyle = '#fff'
          g.fillRect(x - HANDLE / 2, y - HANDLE / 2, HANDLE, HANDLE)
          g.strokeRect(x - HANDLE / 2, y - HANDLE / 2, HANDLE, HANDLE)
        }
        const [cx, cy] = toScreen(t.cx + t.xf.tx, t.cy + t.xf.ty)
        g.beginPath()
        g.arc(cx, cy, 4, 0, Math.PI * 2)
        g.stroke()
      }

      // Lasso previews, in document space.
      const lassoPts = s.drag?.kind === 'lasso' ? s.drag.pts : s.poly ? [...s.poly.pts, ...(s.mouse ? [toDoc(s.mouse.x, s.mouse.y)] : [])] : null
      if (lassoPts && lassoPts.length > 1) {
        g.save()
        docMatrix(g)
        g.beginPath()
        lassoPts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
        if (s.drag?.kind === 'lasso') g.closePath()
        g.lineWidth = 1 / s.zoom
        g.setLineDash([4 / s.zoom, 4 / s.zoom])
        g.strokeStyle = '#000'
        g.stroke()
        g.lineDashOffset = 4 / s.zoom
        g.strokeStyle = '#fff'
        g.stroke()
        g.restore()
        if (s.poly) {
          const [fx, fy] = toScreen(...s.poly.pts[0])
          g.beginPath()
          g.arc(fx, fy, 5, 0, Math.PI * 2)
          g.strokeStyle = '#fff'
          g.stroke()
        }
      }

      // Clone source crosshair.
      if (editor.tool === 'clone' && editor.cloneSource) {
        let sx = editor.cloneSource.x
        let sy = editor.cloneSource.y
        const off = editor.cloneOffset
        if (off && s.mouse) {
          const [mx, my] = toDoc(s.mouse.x, s.mouse.y)
          sx = mx + off.dx
          sy = my + off.dy
        }
        const [cx, cy] = toScreen(sx, sy)
        g.save()
        g.lineWidth = 1
        for (const [col, w] of [
          ['rgba(0,0,0,0.8)', 3],
          ['#fff', 1]
        ] as const) {
          g.strokeStyle = col
          g.lineWidth = w
          g.beginPath()
          g.moveTo(cx - 9, cy)
          g.lineTo(cx + 9, cy)
          g.moveTo(cx, cy - 9)
          g.lineTo(cx, cy + 9)
          g.stroke()
        }
        g.restore()
      }

      // Drag previews.
      const dr = s.drag
      if (dr && (dr.kind === 'marquee' || dr.kind === 'shape')) {
        g.save()
        docMatrix(g)
        const r = normRect(dr.x0, dr.y0, dr.x1, dr.y1)
        g.lineWidth = 1 / s.zoom
        g.setLineDash(dr.kind === 'marquee' ? [4 / s.zoom, 4 / s.zoom] : [])
        g.strokeStyle = dr.kind === 'marquee' ? '#fff' : editor.fg
        g.fillStyle = dr.kind === 'shape' && editor.settings.shapeFill && dr.tool !== 'line' ? editor.fg + '88' : 'transparent'
        g.beginPath()
        const shapeKind = dr.kind === 'marquee' ? (dr.ellipse ? 'ellipse' : 'rect') : dr.tool
        if (shapeKind === 'line') {
          g.lineWidth = Math.max(1 / s.zoom, editor.settings.strokeWidth)
          g.lineCap = 'round'
          g.moveTo(dr.x0, dr.y0)
          g.lineTo(dr.x1, dr.y1)
        } else if (shapeKind === 'ellipse') g.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2, 0, 0, Math.PI * 2)
        else g.rect(r.x, r.y, r.w, r.h)
        g.fill()
        g.stroke()
        g.restore()
      }
      if (dr && dr.kind === 'gradient') {
        const [ax, ay] = toScreen(dr.x0, dr.y0)
        const [bx, by] = toScreen(dr.x1, dr.y1)
        g.save()
        g.lineWidth = 1
        {
          g.strokeStyle = '#fff'
          g.beginPath()
          g.moveTo(ax, ay)
          g.lineTo(bx, by)
          g.stroke()
          for (const [x, y] of [
            [ax, ay],
            [bx, by]
          ]) {
            g.beginPath()
            g.arc(x, y, 3.5, 0, Math.PI * 2)
            g.fillStyle = '#fff'
            g.fill()
            g.strokeStyle = '#000'
            g.stroke()
          }
        }
        g.restore()
      }

      // Brush cursor (also mirrors the 3D view's cursor).
      const brushy = editor.tool === 'brush' || editor.tool === 'eraser' || editor.tool === 'clone'
      const cur = s.mouse ? { x: s.mouse.x, y: s.mouse.y } : s.other ? (() => {
        const [x, y] = toScreen(s.other!.x, s.other!.y)
        return { x, y }
      })() : null
      if (brushy && cur && !s.space && !(s.drag && s.drag.kind === 'pan')) {
        const r = Math.max(1.5, (editor.settings.size * s.zoom) / 2)
        if (sym !== 'off' && editor.tool !== 'clone') {
          // Where the mirrored dabs land.
          const [px, py] = toDoc(cur.x, cur.y)
          const mirrors: [number, number][] = []
          if (sym === 'x' || sym === 'xy') mirrors.push([2 * editor.symmetryX - px, py])
          if (sym === 'y' || sym === 'xy') mirrors.push([px, 2 * editor.symmetryY - py])
          if (sym === 'xy') mirrors.push([2 * editor.symmetryX - px, 2 * editor.symmetryY - py])
          g.save()
          g.strokeStyle = 'rgba(255,170,40,0.85)'
          g.lineWidth = 1
          for (const [mx, my] of mirrors) {
            const [qx, qy] = toScreen(mx, my)
            g.beginPath()
            g.arc(qx, qy, r, 0, Math.PI * 2)
            g.stroke()
          }
          g.restore()
        }
        g.save()
        g.lineWidth = 1
        g.strokeStyle = 'rgba(0,0,0,0.8)'
        g.beginPath()
        g.arc(cur.x, cur.y, r + 0.75, 0, Math.PI * 2)
        g.stroke()
        g.strokeStyle = 'rgba(255,255,255,0.95)'
        g.beginPath()
        g.arc(cur.x, cur.y, r, 0, Math.PI * 2)
        g.stroke()
        if (r < 4) {
          g.beginPath()
          g.moveTo(cur.x - 6, cur.y)
          g.lineTo(cur.x + 6, cur.y)
          g.moveTo(cur.x, cur.y - 6)
          g.lineTo(cur.x, cur.y + 6)
          g.stroke()
        }
        g.restore()
      }
    }

    const cursorFor = (tool: ToolId): string => {
      if (s.space || (s.drag && s.drag.kind === 'pan')) return s.drag ? 'grabbing' : 'grab'
      if (editor.transform) {
        const h = s.hoverHandle
        if (h === 'in') return 'move'
        if (h === 'rot') return 'alias'
        if (h === 'tl' || h === 'br') return 'nwse-resize'
        if (h === 'tr' || h === 'bl') return 'nesw-resize'
        if (h === 't' || h === 'b') return 'ns-resize'
        if (h === 'l' || h === 'r') return 'ew-resize'
      }
      switch (tool) {
        case 'brush':
        case 'eraser':
        case 'clone':
          return 'none'
        case 'move':
          return 'move'
        case 'hand':
          return 'grab'
        case 'zoom':
          return 'zoom-in'
        case 'text':
          return 'text'
        case 'eyedropper':
        case 'fill':
          return 'crosshair'
        default:
          return 'crosshair'
      }
    }

    const updateCursor = (): void => {
      canvas.style.cursor = cursorFor(editor.tool)
    }

    const local = (e: PointerEvent | WheelEvent | MouseEvent): [number, number] => {
      const r = canvas.getBoundingClientRect()
      return [e.clientX - r.left, e.clientY - r.top]
    }

    const onDown = (e: PointerEvent): void => {
      if (!editor.doc) return
      canvas.setPointerCapture(e.pointerId)
      const [x, y] = local(e)
      const [rx, ry] = toDoc(x, y)
      const tool = editor.tool
      const snaps = ['marquee', 'ellipse-marquee', 'rect', 'ellipse', 'line', 'gradient', 'poly-lasso'].includes(tool)
      const [dx, dy] = snaps ? editor.snap(rx, ry) : [rx, ry]
      if (e.button === 1 || e.button === 2 || s.space || tool === 'hand') {
        s.drag = { kind: 'pan', sx: x, sy: y, px: s.panX, py: s.panY }
        updateCursor()
        return
      }
      if (e.button !== 0) return
      const t = editor.transform
      if (t) {
        const h = transformHit(t, x, y)
        if (h === 'in') s.drag = { kind: 'xf-move', x0: dx, y0: dy, tx: t.xf.tx, ty: t.xf.ty }
        else if (h === 'rot') {
          const cx = t.cx + t.xf.tx
          const cy = t.cy + t.xf.ty
          s.drag = { kind: 'xf-rotate', a0: Math.atan2(dy - cy, dx - cx), rot0: t.xf.rot }
        } else {
          const [hx, hy] = handleSigns[h]
          const m = t.matrix()
          const a = m.transformPoint(new DOMPoint((-hx * t.w) / 2, (-hy * t.h) / 2))
          s.drag = { kind: 'xf-scale', hx, hy, anchor: [a.x, a.y], w0: t.w * Math.abs(t.xf.sx), h0: t.h * Math.abs(t.xf.sy), sx0: t.xf.sx, sy0: t.xf.sy }
        }
        return
      }
      if ((tool === 'brush' || tool === 'eraser') && e.altKey) {
        editor.eyedrop(dx, dy)
        s.drag = { kind: 'eyedrop' }
        return
      }
      switch (tool) {
        case 'brush':
        case 'eraser':
          if (editor.beginStroke(dx, dy, e.pointerType === 'pen' ? e.pressure : 1, tool === 'eraser')) s.drag = { kind: 'paint' }
          break
        case 'fill':
          editor.fillAt(dx, dy)
          break
        case 'gradient':
          if (editor.beginGradient(dx, dy)) s.drag = { kind: 'gradient', x0: dx, y0: dy, x1: dx, y1: dy }
          break
        case 'eyedropper':
          editor.eyedrop(dx, dy)
          s.drag = { kind: 'eyedrop' }
          break
        case 'marquee':
        case 'ellipse-marquee':
          s.drag = { kind: 'marquee', x0: dx, y0: dy, x1: dx, y1: dy, mode: editor.selModeFor(e.shiftKey, e.altKey), shiftAtStart: e.shiftKey, ellipse: tool === 'ellipse-marquee' }
          break
        case 'lasso':
          s.drag = { kind: 'lasso', pts: [[dx, dy]], mode: editor.selModeFor(e.shiftKey, e.altKey) }
          break
        case 'poly-lasso': {
          const p = s.poly
          if (!p) s.poly = { pts: [[dx, dy]], mode: editor.selModeFor(e.shiftKey, e.altKey) }
          else {
            const [fx, fy] = toScreen(...p.pts[0])
            if (p.pts.length > 2 && Math.hypot(fx - x, fy - y) < 9) finishPoly()
            else p.pts.push([dx, dy])
          }
          break
        }
        case 'magic-wand':
          editor.magicWand(dx, dy, editor.selModeFor(e.shiftKey, e.altKey))
          break
        case 'clone':
          if (e.altKey) {
            editor.setCloneSource(dx, dy)
            break
          }
          if (editor.beginStroke(dx, dy, e.pointerType === 'pen' ? e.pressure : 1, false, true)) s.drag = { kind: 'paint' }
          break
        case 'rect':
        case 'ellipse':
        case 'line':
          s.drag = { kind: 'shape', tool, x0: dx, y0: dy, x1: dx, y1: dy }
          break
        case 'text':
          editor.addText(dx, dy)
          break
        case 'zoom':
          zoomAt(e.altKey ? 1 / 1.6 : 1.6, x, y)
          break
        case 'move': {
          const a = editor.activeLayer
          if (!a) return
          if (a.locked) return editor.toast(`"${a.name}" is locked.`, 'error')
          s.drag = { kind: 'move', lx: Math.round(dx), ly: Math.round(dy), dx: 0, dy: 0 }
          break
        }
      }
      invalidate()
    }

    const finishPoly = (): void => {
      const p = s.poly
      s.poly = null
      if (!p) return
      // A double-click adds the same point twice: drop repeats.
      const pts = p.pts.filter((q, i) => i === 0 || Math.hypot(q[0] - p.pts[i - 1][0], q[1] - p.pts[i - 1][1]) > 0.5)
      if (pts.length > 2) editor.select(polyShape(pts), p.mode)
      invalidate()
    }

    const constrain = (x0: number, y0: number, x1: number, y1: number, line: boolean): [number, number] => {
      const w = x1 - x0
      const h = y1 - y0
      if (line) {
        const a = Math.round(Math.atan2(h, w) / (Math.PI / 4)) * (Math.PI / 4)
        const len = Math.hypot(w, h)
        return [x0 + Math.cos(a) * len, y0 + Math.sin(a) * len]
      }
      const m = Math.max(Math.abs(w), Math.abs(h))
      return [x0 + Math.sign(w || 1) * m, y0 + Math.sign(h || 1) * m]
    }

    const onMove = (e: PointerEvent): void => {
      const [x, y] = local(e)
      s.mouse = { x, y }
      const [rx, ry] = toDoc(x, y)
      const snapping = s.drag && (s.drag.kind === 'marquee' || s.drag.kind === 'shape' || s.drag.kind === 'gradient')
      const [dx, dy] = snapping ? editor.snap(rx, ry) : [rx, ry]
      const d = editor.doc
      if (d) publishCursor({ x: dx, y: dy, source: '2d' })
      const dr = s.drag
      if (!dr) {
        if (editor.transform) {
          const h = transformHit(editor.transform, x, y)
          if (h !== s.hoverHandle) {
            s.hoverHandle = h
            updateCursor()
          }
        }
        invalidate()
        return
      }
      switch (dr.kind) {
        case 'pan':
          s.panX = dr.px + (x - dr.sx)
          s.panY = dr.py + (y - dr.sy)
          break
        case 'paint': {
          const evs = e.getCoalescedEvents?.() ?? [e]
          for (const ev of evs.length ? evs : [e]) {
            const [lx, ly] = local(ev)
            const [px, py] = toDoc(lx, ly)
            editor.strokeTo(px, py, ev.pointerType === 'pen' ? ev.pressure : 1)
          }
          break
        }
        case 'gradient':
          ;[dr.x1, dr.y1] = e.shiftKey ? constrain(dr.x0, dr.y0, dx, dy, true) : [dx, dy]
          editor.updateGradient(dr.x1, dr.y1)
          break
        case 'eyedrop':
          editor.eyedrop(dx, dy)
          break
        case 'marquee':
          ;[dr.x1, dr.y1] = e.shiftKey && !dr.shiftAtStart ? constrain(dr.x0, dr.y0, dx, dy, false) : [dx, dy]
          break
        case 'lasso': {
          const last = dr.pts[dr.pts.length - 1]
          if (Math.hypot(dx - last[0], dy - last[1]) * s.zoom >= 2) dr.pts.push([dx, dy])
          break
        }
        case 'shape':
          ;[dr.x1, dr.y1] = e.shiftKey ? constrain(dr.x0, dr.y0, dx, dy, dr.tool === 'line') : [dx, dy]
          break
        case 'move': {
          const a = editor.activeLayer
          if (!a) break
          let nx = Math.round(dx) - dr.lx
          let ny = Math.round(dy) - dr.ly
          if (editor.snapToGrid) [nx, ny] = editor.snap(nx, ny)
          const stepX = nx - dr.dx
          const stepY = ny - dr.dy
          if (stepX || stepY) {
            editor.nudge(a, stepX, stepY)
            dr.dx = nx
            dr.dy = ny
          }
          break
        }
        case 'xf-move': {
          const t = editor.transform
          if (!t) break
          t.xf.tx = dr.tx + (dx - dr.x0)
          t.xf.ty = dr.ty + (dy - dr.y0)
          if (!e.altKey) {
            t.xf.tx = Math.round(t.xf.tx)
            t.xf.ty = Math.round(t.xf.ty)
          }
          editor.updateTransform()
          break
        }
        case 'xf-rotate': {
          const t = editor.transform
          if (!t) break
          const cx = t.cx + t.xf.tx
          const cy = t.cy + t.xf.ty
          let rot = dr.rot0 + Math.atan2(dy - cy, dx - cx) - dr.a0
          if (e.shiftKey) rot = Math.round(rot / (Math.PI / 12)) * (Math.PI / 12)
          t.xf.rot = rot
          editor.updateTransform()
          break
        }
        case 'xf-scale': {
          const t = editor.transform
          if (!t) break
          const rot = t.xf.rot
          const vx = dx - dr.anchor[0]
          const vy = dy - dr.anchor[1]
          const lx = vx * Math.cos(-rot) - vy * Math.sin(-rot)
          const ly = vx * Math.sin(-rot) + vy * Math.cos(-rot)
          const sgnX = Math.sign(dr.sx0) || 1
          const sgnY = Math.sign(dr.sy0) || 1
          // Handle direction on screen (a flipped layer's handles sit on the other side).
          const ex = dr.hx * sgnX
          const ey = dr.hy * sgnY
          let W = ex ? lx * ex : dr.w0
          let H = ey ? ly * ey : dr.h0
          const corner = dr.hx !== 0 && dr.hy !== 0
          const proportional = corner ? !e.shiftKey : e.shiftKey
          if (proportional) {
            const k = corner ? Math.max(W / dr.w0, H / dr.h0) : ex ? W / dr.w0 : H / dr.h0
            W = dr.w0 * k
            H = dr.h0 * k
          }
          t.xf.sx = (sgnX * W) / t.w || 0.001
          t.xf.sy = (sgnY * H) / t.h || 0.001
          // Keep the opposite handle where it was: the centre is half the new size away from it.
          const clx = (ex * W) / 2
          const cly = (ey * H) / 2
          const centreX = dr.anchor[0] + clx * Math.cos(rot) - cly * Math.sin(rot)
          const centreY = dr.anchor[1] + clx * Math.sin(rot) + cly * Math.cos(rot)
          t.xf.tx = centreX - t.cx
          t.xf.ty = centreY - t.cy
          editor.updateTransform()
          break
        }
      }
      invalidate()
    }

    const onUp = (e: PointerEvent): void => {
      const dr = s.drag
      s.drag = null
      try {
        canvas.releasePointerCapture(e.pointerId)
      } catch {
        /* already released */
      }
      if (!dr) return
      switch (dr.kind) {
        case 'paint':
          editor.endStroke()
          break
        case 'gradient':
          editor.endGradient()
          break
        case 'marquee': {
          const r = normRect(dr.x0, dr.y0, dr.x1, dr.y1)
          editor.select({ type: dr.ellipse ? 'ellipse' : 'rect', ...r }, dr.mode)
          break
        }
        case 'lasso':
          if (dr.pts.length > 2) editor.select(polyShape(dr.pts), dr.mode)
          else if (dr.mode === 'replace') editor.deselect()
          break
        case 'shape':
          editor.addShape(dr.tool, dr.x0, dr.y0, dr.x1, dr.y1)
          break
        case 'move': {
          const a = editor.activeLayer
          if (a) editor.moveWithHistory(a, dr.dx, dr.dy)
          break
        }
      }
      updateCursor()
      invalidate()
    }

    const onLeave = (): void => {
      s.mouse = null
      publishCursor(null)
      invalidate()
    }

    const onWheel = (e: WheelEvent): void => {
      e.preventDefault()
      const [x, y] = local(e)
      const mouseWheel = e.deltaMode !== 0 || (Math.abs(e.deltaY) >= 40 && e.deltaX === 0 && Number.isInteger(e.deltaY))
      if (e.ctrlKey || e.metaKey || e.altKey || mouseWheel) {
        const k = e.deltaMode === 1 ? 0.05 : 0.0018
        zoomAt(Math.exp(-e.deltaY * k), x, y)
      } else {
        s.panX -= e.deltaX
        s.panY -= e.deltaY
        invalidate()
      }
    }

    const onKey = (e: KeyboardEvent): void => {
      if (s.poly && e.type === 'keydown' && !isTyping()) {
        if (e.key === 'Enter') {
          e.preventDefault()
          e.stopImmediatePropagation()
          return finishPoly()
        }
        if (e.key === 'Escape') {
          e.stopImmediatePropagation()
          s.poly = null
          return invalidate()
        }
        if (e.key === 'Backspace' || e.key === 'Delete') {
          e.preventDefault()
          e.stopImmediatePropagation()
          s.poly.pts.pop()
          if (!s.poly.pts.length) s.poly = null
          return invalidate()
        }
      }
      if (e.code === 'Space' && !isTyping()) {
        const down = e.type === 'keydown'
        if (down !== s.space) {
          s.space = down
          updateCursor()
          invalidate()
        }
        if (down) e.preventDefault()
      }
    }

    const onCursor = (e: Event): void => {
      const info = (e as CustomEvent<CursorInfo | null>).detail
      s.other = info && info.source === '3d' ? info : null
      if (info?.source === '3d') invalidate()
    }

    const ro = new ResizeObserver(size)
    ro.observe(wrap)
    size()
    canvas.addEventListener('pointerdown', onDown)
    canvas.addEventListener('pointermove', onMove)
    canvas.addEventListener('pointerup', onUp)
    canvas.addEventListener('pointercancel', onUp)
    canvas.addEventListener('pointerleave', onLeave)
    canvas.addEventListener('wheel', onWheel, { passive: false })
    canvas.addEventListener('contextmenu', (e) => e.preventDefault())
    canvas.addEventListener('dblclick', () => {
      if (s.poly) finishPoly()
    })
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onKey)
    window.addEventListener('lmu-cursor', onCursor)
    const offComp = editor.onComposite(invalidate)
    const offView = editor.onViewCommand((cmd) => {
      const w = wrap.clientWidth / 2
      const h = wrap.clientHeight / 2
      if (cmd === 'fit') fit()
      else if (cmd === 'zoom-in') zoomAt(1.4, w, h)
      else if (cmd === 'zoom-out') zoomAt(1 / 1.4, w, h)
      else if (cmd === 'actual') zoomAt(1 / s.zoom, w, h)
      else if (cmd === 'flip') turn(s.rot, !s.flip)
      else if (cmd === 'rotate-left') turn(s.rot - Math.PI / 12, s.flip)
      else if (cmd === 'rotate-right') turn(s.rot + Math.PI / 12, s.flip)
      else if (cmd === 'rotate-reset') turn(0, false)
    })
    const offEd = editor.subscribe(() => {
      if (editor.doc !== s.lastDoc) {
        s.lastDoc = editor.doc
        s.poly = null
      }
      if (editor.tool !== s.lastTool) {
        s.lastTool = editor.tool
        if (editor.tool !== 'poly-lasso') s.poly = null
      }
      updateCursor()
      invalidate()
    })
    const ants = window.setInterval(() => {
      if (editor.selection) {
        s.antsOffset = (s.antsOffset + 1) % 8
        invalidate()
      }
    }, 110)
    const z = (window as unknown as { __view2d?: unknown })
    z.__view2d = { get zoom() { return s.zoom }, get rot() { return s.rot }, get flip() { return s.flip }, fit, toDoc, toScreen }
    return () => {
      ro.disconnect()
      offComp()
      offView()
      offEd()
      window.clearInterval(ants)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keyup', onKey)
      window.removeEventListener('lmu-cursor', onCursor)
    }
  }, [])

  return (
    <div ref={wrapRef} style={{ position: 'absolute', inset: 0 }}>
      <canvas ref={canvasRef} className="view-canvas" />
    </div>
  )
}

export function isTyping(): boolean {
  const el = document.activeElement as HTMLElement | null
  if (!el) return false
  if (el.tagName === 'INPUT') return !['range', 'checkbox', 'radio', 'color', 'button'].includes((el as HTMLInputElement).type)
  return el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable
}

export function zoomLevel(): number {
  const v = (window as unknown as { __view2d?: { zoom: number } }).__view2d
  return v ? v.zoom : 1
}
