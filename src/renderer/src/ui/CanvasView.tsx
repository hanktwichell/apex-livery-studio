import { useEffect, useRef } from 'react'
import { editor, type ToolId } from '../editor/Editor'
import type { TransformSession } from '../editor/transform'
import { cornersBounds, decompose, normDeg } from '../editor/layerSource'
import { guideLines, guideTargets, layerBox, snapLines, type LayerBox } from '../editor/bounds'
import type { Layer, Rect, XForm } from '../doc/types'
import { normRect, polyShape, type SelMode } from '../editor/selection'
import { ZONE_COLORS, type Zone } from '../editor/zones'
import { PenTool } from './penTool'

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
  | { kind: 'move'; layer: Layer; lx: number; ly: number; dx: number; dy: number; box: Rect | null; guides: Guides | null }
  | { kind: 'eyedrop' }
  | { kind: 'xf-move'; x0: number; y0: number; tx: number; ty: number; box: Rect; guides: Guides | null }
  | { kind: 'xf-scale'; fx: number; fy: number; xf0: XForm; grid: boolean; guides: Guides | null }
  | { kind: 'xf-rotate'; a0: number; rot0: number; px: number; py: number }
  | { kind: 'xf-skew'; m0: DOMMatrix; x0: number; y0: number; e: [number, number]; n: [number, number]; ax: number; ay: number; d: number }
  | { kind: 'xf-pivot' }
  | { kind: 'crop'; mode: string; x0: number; y0: number; r0: Rect }
  | { kind: 'zone'; id: string; mode: string; x0: number; y0: number; r0: Rect }
  | { kind: 'pin'; k: number }

const HANDLE = 7

function rectCorners(r: Rect): [number, number][] {
  return [
    [r.x, r.y],
    [r.x + r.w, r.y],
    [r.x + r.w, r.y + r.h],
    [r.x, r.y + r.h]
  ]
}

/** Lines smart guides snap to, in document pixels. */
type Guides = { x: number[]; y: number[] }

/** How close (screen pixels) a box's edge or center comes to a guide before it snaps. */
const GUIDE_SNAP = 6

/** Transform handles, as fractions of the box from its center. */
const HANDLES: Record<string, [number, number]> = {
  tl: [-0.5, -0.5],
  t: [0, -0.5],
  tr: [0.5, -0.5],
  r: [0.5, 0],
  br: [0.5, 0.5],
  b: [0, 0.5],
  bl: [-0.5, 0.5],
  l: [-0.5, 0]
}

/** The nine reference points a dragged pivot snaps to. */
const REF_POINTS: [number, number][] = [-0.5, 0, 0.5].flatMap((y) => [-0.5, 0, 0.5].map((x) => [x, y] as [number, number]))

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
    lastTool: '' as string,
    /** Ctrl (Cmd) held: transform edge handles skew. */
    ctrl: false,
    /** Smart guides in use during a drag, drawn as lines. */
    shown: { x: null as number | null, y: null as number | null }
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

    /** Rotates or mirrors the view about its center. */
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
    const pen = new PenTool({ toScreen: (x, y) => toScreen(x, y), toDoc: (x, y) => toDoc(x, y), invalidate: () => invalidate() })

    type BoxPt = (fx: number, fy: number) => [number, number]

    /** What is under the pointer on the transform box: a handle's name, 'pivot', 'in' or 'rot'. */
    const transformHit = (t: TransformSession, x: number, y: number): string => {
      const near = (p: [number, number], r: number): boolean => Math.abs(p[0] - x) <= r && Math.abs(p[1] - y) <= r
      if (near(toScreen(...t.pivot()), 6)) return 'pivot'
      for (const [name, [fx, fy]] of Object.entries(HANDLES)) if (near(toScreen(...t.boxPoint(fx, fy)), HANDLE / 2 + 4)) return name
      if (t.inside(...toDoc(x, y))) return 'in'
      return 'rot'
    }

    /** A point of a box given by its corners (top-left, top-right, bottom-right, bottom-left). */
    const cornerPt =
      (cs: [number, number][]): BoxPt =>
      (fx, fy) => {
        const [tl, tr, , bl] = cs
        const u = fx + 0.5
        const v = fy + 0.5
        return [tl[0] + u * (tr[0] - tl[0]) + v * (bl[0] - tl[0]), tl[1] + u * (tr[1] - tl[1]) + v * (bl[1] - tl[1])]
      }

    /**
     * The move tool's box when Show Transform Controls is on and no transform is open: the
     * active layer's placement or content bounds. Handles only on layers Free Transform takes.
     */
    const moveBox = (): { box: LayerBox; handles: boolean } | null => {
      const d = editor.doc
      const a = editor.activeLayer
      if (!d || !a || editor.tool !== 'move' || !editor.showTransformControls || editor.transform || !a.visible) return null
      const box = layerBox(a, d)
      if (!box) return null
      return { box, handles: a.kind === 'pixel' && !a.locked }
    }

    /** The move tool's box handle under the pointer, or ''. */
    const moveBoxHit = (x: number, y: number): string => {
      const mb = moveBox()
      if (!mb?.handles) return ''
      const pt = cornerPt(mb.box.corners)
      for (const [name, [fx, fy]] of Object.entries(HANDLES)) {
        const [hx, hy] = toScreen(...pt(fx, fy))
        if (Math.abs(hx - x) <= HANDLE / 2 + 4 && Math.abs(hy - y) <= HANDLE / 2 + 4) return name
      }
      return ''
    }

    /** The Crop tool's handle under the pointer, 'in' inside its box, or ''. */
    const cropHit = (x: number, y: number): string => {
      const r = editor.cropRect
      if (editor.tool !== 'crop' || !r) return ''
      const pt = cornerPt(rectCorners(r))
      for (const [name, [fx, fy]] of Object.entries(HANDLES)) {
        const [hx, hy] = toScreen(...pt(fx, fy))
        if (Math.abs(hx - x) <= HANDLE / 2 + 4 && Math.abs(hy - y) <= HANDLE / 2 + 4) return name
      }
      const [dx, dy] = toDoc(x, y)
      return dx >= r.x && dy >= r.y && dx <= r.x + r.w && dy <= r.y + r.h ? 'in' : ''
    }

    /** Zones take pointer drags while the Zones panel is open. */
    const zonesLive = (): boolean => !!editor.doc && editor.zonesPanelOpen && editor.showZones && !editor.transform && editor.tool !== 'crop'

    /**
     * The zone under the pointer: the active zone's handles first, then the smallest zone that
     * holds the point. mode is a handle's name or 'in'.
     */
    const zoneHit = (x: number, y: number): { zone: Zone; mode: string } | null => {
      if (!zonesLive()) return null
      const zones = editor.zones
      const active = zones.find((z) => z.id === editor.activeZoneId)
      if (active) {
        const pt = cornerPt(rectCorners(active))
        for (const [name, [fx, fy]] of Object.entries(HANDLES)) {
          const [hx, hy] = toScreen(...pt(fx, fy))
          if (Math.abs(hx - x) <= HANDLE / 2 + 4 && Math.abs(hy - y) <= HANDLE / 2 + 4) return { zone: active, mode: name }
        }
      }
      const [dx, dy] = toDoc(x, y)
      let best: Zone | null = null
      for (const z of zones) {
        if (dx < z.x || dy < z.y || dx > z.x + z.w || dy > z.y + z.h) continue
        if (!best || z.w * z.h < best.w * best.h) best = z
      }
      return best ? { zone: best, mode: 'in' } : null
    }

    /** The corner pin handle under the pointer (0 top-left, clockwise), or -1. */
    const pinHit = (x: number, y: number): number => {
      if (editor.transform) return -1
      const q = editor.pinCorners()
      if (!q) return -1
      for (let k = 0; k < 4; k++) {
        const [hx, hy] = toScreen(q[k][0], q[k][1])
        if (Math.abs(hx - x) <= HANDLE / 2 + 5 && Math.abs(hy - y) <= HANDLE / 2 + 5) return k
      }
      return -1
    }

    /** A resize cursor that follows the handle's direction on screen. */
    const handleCursor = (pt: BoxPt, name: string, skew: boolean): string => {
      const [fx, fy] = HANDLES[name]
      const [cx, cy] = toScreen(...pt(0, 0))
      let hx: number
      let hy: number
      if (skew && (fx === 0 || fy === 0)) {
        // Along the edge.
        const a = toScreen(...pt(fy ? -0.5 : fx, fx ? -0.5 : fy))
        const b = toScreen(...pt(fy ? 0.5 : fx, fx ? 0.5 : fy))
        hx = b[0] - a[0]
        hy = b[1] - a[1]
      } else {
        const p = toScreen(...pt(fx, fy))
        hx = p[0] - cx
        hy = p[1] - cy
      }
      const a = ((Math.atan2(hy, hx) * 180) / Math.PI + 360) % 180
      if (a < 22.5 || a >= 157.5) return 'ew-resize'
      if (a < 67.5) return 'nwse-resize'
      if (a < 112.5) return 'ns-resize'
      return 'nesw-resize'
    }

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

      // Pixel grid: a line between pixels from 800%, so edges can be checked against it.
      if (editor.pixelGrid && s.zoom >= 8) {
        g.save()
        g.setTransform(dpr, 0, 0, dpr, 0, 0)
        const vw = canvas.width / dpr
        const vh = canvas.height / dpr
        const cs = [toDoc(0, 0), toDoc(vw, 0), toDoc(vw, vh), toDoc(0, vh)]
        const x0 = Math.max(0, Math.floor(Math.min(...cs.map((c) => c[0]))))
        const x1 = Math.min(d.width, Math.ceil(Math.max(...cs.map((c) => c[0]))))
        const y0 = Math.max(0, Math.floor(Math.min(...cs.map((c) => c[1]))))
        const y1 = Math.min(d.height, Math.ceil(Math.max(...cs.map((c) => c[1]))))
        const straight = s.rot === 0
        const px = (v: number): number => (straight ? Math.round(v) + 0.5 : v)
        g.beginPath()
        for (let x = x0; x <= x1; x++) {
          const a = toScreen(x, y0)
          const b = toScreen(x, y1)
          g.moveTo(px(a[0]), a[1])
          g.lineTo(px(b[0]), b[1])
        }
        for (let y = y0; y <= y1; y++) {
          const a = toScreen(x0, y)
          const b = toScreen(x1, y)
          g.moveTo(a[0], px(a[1]))
          g.lineTo(b[0], px(b[1]))
        }
        g.lineWidth = 1
        g.strokeStyle = 'rgba(128,128,128,0.45)'
        g.stroke()
        g.restore()
        docMatrix(g)
      }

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

      // Pen tool: the path being drawn, or the points of the shape being edited.
      if (editor.tool === 'pen' && !editor.transform) pen.draw(g)

      // Corner pin: the pinned outline with a handle on each corner.
      const pq = editor.transform ? null : editor.pinCorners()
      if (pq) {
        g.save()
        const cs = pq.map(([a, b]) => toScreen(a, b))
        g.beginPath()
        cs.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
        g.closePath()
        g.lineWidth = 1.5
        g.strokeStyle = '#2b8cff'
        g.stroke()
        for (const [x, y] of cs) {
          g.fillStyle = '#fff'
          g.fillRect(Math.round(x) - HANDLE / 2, Math.round(y) - HANDLE / 2, HANDLE, HANDLE)
          g.lineWidth = 1
          g.strokeStyle = '#2b8cff'
          g.strokeRect(Math.round(x) - HANDLE / 2 + 0.5, Math.round(y) - HANDLE / 2 + 0.5, HANDLE - 1, HANDLE - 1)
        }
        g.restore()
      }

      // Zones: a tinted box per zone with its name; the picked one gets handles while the panel is open.
      if (editor.showZones && d.zones?.length) {
        g.save()
        g.font = '11px system-ui, sans-serif'
        g.textBaseline = 'top'
        for (const z of d.zones) {
          const active = z.id === editor.activeZoneId && editor.zonesPanelOpen
          const col = ZONE_COLORS[z.kind]
          const cs = rectCorners(z).map(([a, b]) => toScreen(a, b))
          g.beginPath()
          cs.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
          g.closePath()
          g.globalAlpha = active ? 0.2 : 0.1
          g.fillStyle = col
          g.fill()
          g.globalAlpha = 1
          g.setLineDash(active ? [] : [6, 4])
          g.lineWidth = active ? 2 : 1.5
          g.strokeStyle = col
          g.stroke()
          const [lx, ly] = cs.reduce((m, p) => (p[1] < m[1] || (p[1] === m[1] && p[0] < m[0]) ? p : m))
          const tw = g.measureText(z.name).width
          g.fillStyle = col
          g.fillRect(Math.round(lx), Math.round(ly) - 15, Math.ceil(tw) + 8, 15)
          g.fillStyle = '#111'
          g.fillText(z.name, Math.round(lx) + 4, Math.round(ly) - 13)
          if (active) {
            g.setLineDash([])
            const pt = cornerPt(rectCorners(z))
            for (const [fx, fy] of Object.values(HANDLES)) {
              const [x, y] = toScreen(...pt(fx, fy))
              g.fillStyle = '#fff'
              g.fillRect(Math.round(x) - HANDLE / 2, Math.round(y) - HANDLE / 2, HANDLE, HANDLE)
              g.lineWidth = 1
              g.strokeStyle = col
              g.strokeRect(Math.round(x) - HANDLE / 2 + 0.5, Math.round(y) - HANDLE / 2 + 0.5, HANDLE - 1, HANDLE - 1)
            }
          }
        }
        g.restore()
      }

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
        g.setLineDash([])
        g.lineWidth = 1
        g.strokeStyle = 'rgba(0,0,0,0.5)'
        g.beginPath()
        cs.forEach(([x, y], i) => (i ? g.lineTo(x + 1, y + 1) : g.moveTo(x + 1, y + 1)))
        g.closePath()
        g.stroke()
        g.strokeStyle = '#2e8bff'
        g.beginPath()
        cs.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
        g.closePath()
        g.stroke()
        for (const [fx, fy] of Object.values(HANDLES)) {
          const [x, y] = toScreen(...t.boxPoint(fx, fy))
          g.fillStyle = '#fff'
          g.fillRect(Math.round(x) - HANDLE / 2, Math.round(y) - HANDLE / 2, HANDLE, HANDLE)
          g.strokeStyle = '#2e8bff'
          g.strokeRect(Math.round(x) - HANDLE / 2 + 0.5, Math.round(y) - HANDLE / 2 + 0.5, HANDLE - 1, HANDLE - 1)
        }
        // Pivot: the point the box turns about and scales from with Alt.
        const [px, py] = toScreen(...t.pivot())
        g.strokeStyle = 'rgba(0,0,0,0.7)'
        g.lineWidth = 3
        g.beginPath()
        g.arc(px, py, 5, 0, Math.PI * 2)
        g.moveTo(px - 9, py)
        g.lineTo(px + 9, py)
        g.moveTo(px, py - 9)
        g.lineTo(px, py + 9)
        g.stroke()
        g.strokeStyle = '#fff'
        g.lineWidth = 1
        g.stroke()
      }

      // The move tool's box (Show Transform Controls).
      const mb = moveBox()
      if (mb) {
        const cs = mb.box.corners.map(([a, b]) => toScreen(a, b))
        g.save()
        g.lineWidth = 1
        g.setLineDash(mb.handles ? [] : [4, 3])
        g.strokeStyle = 'rgba(46,139,255,0.85)'
        g.beginPath()
        cs.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
        g.closePath()
        g.stroke()
        if (mb.handles && !(s.drag && s.drag.kind === 'move')) {
          const pt = cornerPt(mb.box.corners)
          for (const [fx, fy] of Object.values(HANDLES)) {
            const [x, y] = toScreen(...pt(fx, fy))
            g.fillStyle = '#fff'
            g.fillRect(Math.round(x) - HANDLE / 2, Math.round(y) - HANDLE / 2, HANDLE, HANDLE)
            g.strokeStyle = '#2e8bff'
            g.strokeRect(Math.round(x) - HANDLE / 2 + 0.5, Math.round(y) - HANDLE / 2 + 0.5, HANDLE - 1, HANDLE - 1)
          }
        }
        g.restore()
      }

      // The Crop tool's box: the part cut away darkened, thirds, handles.
      if (editor.tool === 'crop' && editor.cropRect) {
        const r = editor.cropRect
        const cs = rectCorners(r).map(([a, b]) => toScreen(a, b))
        g.save()
        g.beginPath()
        g.rect(0, 0, canvas.width / dpr, canvas.height / dpr)
        cs.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
        g.closePath()
        g.fillStyle = 'rgba(0,0,0,0.55)'
        g.fill('evenodd')
        const pt = cornerPt(rectCorners(r))
        g.strokeStyle = 'rgba(255,255,255,0.45)'
        g.lineWidth = 1
        g.beginPath()
        for (const f of [-1 / 6, 1 / 6]) {
          const a = toScreen(...pt(f, -0.5))
          const b = toScreen(...pt(f, 0.5))
          g.moveTo(a[0], a[1])
          g.lineTo(b[0], b[1])
          const c = toScreen(...pt(-0.5, f))
          const d = toScreen(...pt(0.5, f))
          g.moveTo(c[0], c[1])
          g.lineTo(d[0], d[1])
        }
        g.stroke()
        g.strokeStyle = '#fff'
        g.beginPath()
        cs.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)))
        g.closePath()
        g.stroke()
        for (const [fx, fy] of Object.values(HANDLES)) {
          const [x, y] = toScreen(...pt(fx, fy))
          g.fillStyle = '#fff'
          g.fillRect(Math.round(x) - HANDLE / 2, Math.round(y) - HANDLE / 2, HANDLE, HANDLE)
          g.strokeStyle = '#222'
          g.strokeRect(Math.round(x) - HANDLE / 2 + 0.5, Math.round(y) - HANDLE / 2 + 0.5, HANDLE - 1, HANDLE - 1)
        }
        g.restore()
      }

      // Smart guides in use.
      if (s.drag && (s.shown.x !== null || s.shown.y !== null)) {
        g.save()
        g.lineWidth = 1
        g.strokeStyle = '#ff2ed1'
        g.beginPath()
        if (s.shown.x !== null) {
          const a = toScreen(s.shown.x, -1e5)
          const b = toScreen(s.shown.x, 1e5)
          g.moveTo(a[0], a[1])
          g.lineTo(b[0], b[1])
        }
        if (s.shown.y !== null) {
          const a = toScreen(-1e5, s.shown.y)
          const b = toScreen(1e5, s.shown.y)
          g.moveTo(a[0], a[1])
          g.lineTo(b[0], b[1])
        }
        g.stroke()
        g.restore()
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
          if (sym === 'car') {
            const m = editor.carMirror()?.map(px, py)
            if (m) mirrors.push(m)
          }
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
      const t = editor.transform
      if (t) {
        const h = s.hoverHandle
        const dk = s.drag?.kind
        if (dk === 'xf-rotate') return 'grabbing'
        if (h === 'in' || dk === 'xf-move') return 'move'
        if (h === 'pivot') return 'crosshair'
        if (h === 'rot') return 'grab'
        if (HANDLES[h]) return handleCursor((fx, fy) => t.boxPoint(fx, fy), h, s.ctrl)
      } else if (s.drag?.kind === 'pin' || (!s.drag && s.hoverHandle.startsWith('pin'))) {
        return 'crosshair'
      } else if (s.drag?.kind === 'zone' || (!s.drag && s.hoverHandle.startsWith('z:'))) {
        const h = s.drag?.kind === 'zone' ? s.drag.mode : s.hoverHandle.slice(2)
        const id = s.drag?.kind === 'zone' ? s.drag.id : editor.activeZoneId
        const z = editor.zones.find((v) => v.id === id)
        if (HANDLES[h] && z) return handleCursor(cornerPt(rectCorners(z)), h, false)
        return 'move'
      } else if (tool === 'crop' && !s.drag?.kind.startsWith('pan')) {
        const h = s.drag?.kind === 'crop' ? s.drag.mode : s.hoverHandle
        if (HANDLES[h] && editor.cropRect) return handleCursor(cornerPt(rectCorners(editor.cropRect)), h, false)
        return h === 'in' || h === 'move' ? 'move' : 'crosshair'
      } else if (tool === 'move' && HANDLES[s.hoverHandle] && !s.drag) {
        const mb = moveBox()
        if (mb) return handleCursor(cornerPt(mb.box.corners), s.hoverHandle, false)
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
        case 'pen':
          return s.mouse ? pen.cursor(s.mouse.x, s.mouse.y) : 'crosshair'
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

    /** Snaps a moved box's edges and center to the nearest guides (Ctrl: no snapping) and notes them for drawing. */
    const guideSnap = (guides: Guides | null, box: Rect | null, mx: number, my: number, e: PointerEvent): { dx: number; dy: number } => {
      s.shown = { x: null, y: null }
      if (!guides || !box || e.ctrlKey || e.metaKey) return { dx: 0, dy: 0 }
      const l = guideLines({ x: box.x + mx, y: box.y + my, w: box.w, h: box.h })
      const sn = snapLines(l.x, l.y, guides.x, guides.y, GUIDE_SNAP / s.zoom)
      s.shown = { x: sn.gx, y: sn.gy }
      return { dx: sn.dx, dy: sn.dy }
    }

    /** Starts a drag on the transform box: move, pivot, rotate, skew or scale. */
    const startXfDrag = (t: TransformSession, h: string, rx: number, ry: number, e: PointerEvent): void => {
      s.hoverHandle = h
      const guides = editor.smartGuides ? guideTargets(editor.doc!, t.layer, { region: editor.regionView, selection: editor.selection?.bounds() ?? null }) : null
      if (h === 'in') s.drag = { kind: 'xf-move', x0: rx, y0: ry, tx: t.xf.tx, ty: t.xf.ty, box: cornersBounds(t.corners()), guides }
      else if (h === 'pivot') s.drag = { kind: 'xf-pivot' }
      else if (h === 'rot') {
        const [px, py] = t.pivot()
        s.drag = { kind: 'xf-rotate', a0: Math.atan2(ry - py, rx - px), rot0: t.xf.rot, px, py }
      } else {
        const [fx, fy] = HANDLES[h]
        const ctrl = e.ctrlKey || e.metaKey
        if (ctrl && (fx === 0 || fy === 0)) {
          // Skew along the edge, the opposite edge staying put.
          const a = t.boxPoint(fy ? -0.5 : fx, fx ? -0.5 : fy)
          const b = t.boxPoint(fy ? 0.5 : fx, fx ? 0.5 : fy)
          const el = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
          const ex = (b[0] - a[0]) / el
          const ey = (b[1] - a[1]) / el
          const H = t.boxPoint(fx, fy)
          const A = t.boxPoint(-fx, -fy)
          let nx = H[0] - A[0]
          let ny = H[1] - A[1]
          const along = nx * ex + ny * ey
          nx -= along * ex
          ny -= along * ey
          const nl = Math.hypot(nx, ny) || 1
          s.drag = { kind: 'xf-skew', m0: t.matrix(), x0: rx, y0: ry, e: [ex, ey], n: [nx / nl, ny / nl], ax: A[0], ay: A[1], d: nl }
        } else s.drag = { kind: 'xf-scale', fx, fy, xf0: { ...t.xf }, grid: t.axisAligned(), guides }
      }
      updateCursor()
      invalidate()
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
        startXfDrag(t, transformHit(t, x, y), rx, ry, e)
        return
      }
      const pk = pinHit(x, y)
      if (pk >= 0) {
        s.drag = { kind: 'pin', k: pk }
        updateCursor()
        return
      }
      const zh = zoneHit(x, y)
      if (zh) {
        if (editor.activeZoneId !== zh.zone.id) editor.pickZone(zh.zone.id)
        s.drag = { kind: 'zone', id: zh.zone.id, mode: zh.mode, x0: Math.round(rx), y0: Math.round(ry), r0: { x: zh.zone.x, y: zh.zone.y, w: zh.zone.w, h: zh.zone.h } }
        updateCursor()
        return
      }
      if (tool === 'pen' && pen.down(e, x, y)) {
        updateCursor()
        invalidate()
        return
      }
      if (tool === 'move') {
        // A handle of the move tool's box starts Free Transform with that handle.
        const h = moveBoxHit(x, y)
        if (h && editor.beginTransform() && editor.transform) {
          startXfDrag(editor.transform, h, rx, ry, e)
          return
        }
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
        case 'number':
          editor.addNumber(dx, dy)
          break
        case 'zoom':
          zoomAt(e.altKey ? 1 / 1.6 : 1.6, x, y)
          break
        case 'crop': {
          const r = editor.cropRect
          if (!r) break
          const h = cropHit(x, y)
          // While the box is still the whole canvas, a drag inside it draws a new one.
          const whole = r.x === 0 && r.y === 0 && r.w === editor.doc!.width && r.h === editor.doc!.height
          const mode = h === 'in' ? (whole ? 'new' : 'move') : h || 'new'
          s.drag = { kind: 'crop', mode, x0: Math.round(rx), y0: Math.round(ry), r0: { ...r } }
          break
        }
        case 'move': {
          // Auto-select picks the layer under the pointer; Ctrl does it for one click when it's off.
          const ctrl = e.ctrlKey || e.metaKey
          const auto = editor.autoSelect !== 'off' ? (ctrl ? 'off' : editor.autoSelect) : ctrl ? 'layer' : 'off'
          if (auto !== 'off' && !editor.pickAt(rx, ry, auto)) return
          let a = editor.activeLayer
          if (!a) return
          if (a.locked) return editor.toast(`"${a.name}" is locked.`, 'error')
          // Alt drags a copy, as in Photoshop.
          if (e.altKey) {
            editor.duplicateLayer()
            a = editor.activeLayer
            if (!a) return
          }
          const d = editor.doc
          const guides = editor.smartGuides ? guideTargets(d, a, { region: editor.regionView, selection: editor.selection?.bounds() ?? null }) : null
          s.drag = { kind: 'move', layer: a, lx: Math.round(rx), ly: Math.round(ry), dx: 0, dy: 0, box: layerBox(a, d)?.rect ?? null, guides }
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
      if (editor.tool === 'pen' && !dr && !editor.transform) {
        pen.move(e, x, y)
        updateCursor()
        return
      }
      if (!dr) {
        const zh = editor.transform ? null : zoneHit(x, y)
        const pk = pinHit(x, y)
        const h = editor.transform
          ? transformHit(editor.transform, x, y)
          : pk >= 0
            ? `pin${pk}`
            : zh
            ? `z:${zh.zone.id === editor.activeZoneId ? zh.mode : 'in'}`
            : editor.tool === 'move'
              ? moveBoxHit(x, y)
              : editor.tool === 'crop'
                ? cropHit(x, y)
                : ''
        if (h !== s.hoverHandle) {
          s.hoverHandle = h
          updateCursor()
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
          const a = dr.layer
          let nx = Math.round(rx) - dr.lx
          let ny = Math.round(ry) - dr.ly
          if (e.shiftKey) {
            if (Math.abs(nx) > Math.abs(ny)) ny = 0
            else nx = 0
          }
          if (editor.snapToGrid) [nx, ny] = editor.snap(nx, ny)
          const sn = guideSnap(dr.guides, dr.box, nx, ny, e)
          nx += Math.round(sn.dx)
          ny += Math.round(sn.dy)
          const stepX = nx - dr.dx
          const stepY = ny - dr.dy
          if (stepX || stepY) {
            editor.nudge(a, stepX, stepY)
            dr.dx = nx
            dr.dy = ny
          }
          break
        }
        case 'pin':
          editor.dragPin(dr.k, rx, ry)
          break
        case 'zone': {
          const W = d?.width ?? 1
          const H = d?.height ?? 1
          const px = Math.min(W, Math.max(0, Math.round(rx)))
          const py = Math.min(H, Math.max(0, Math.round(ry)))
          const r0 = dr.r0
          let r: Rect
          if (dr.mode === 'in') {
            const x0 = Math.min(W - r0.w, Math.max(0, r0.x + px - dr.x0))
            const y0 = Math.min(H - r0.h, Math.max(0, r0.y + py - dr.y0))
            r = { ...r0, x: x0, y: y0 }
          } else {
            const [fx, fy] = HANDLES[dr.mode]
            let x0 = r0.x
            let y0 = r0.y
            let x1 = r0.x + r0.w
            let y1 = r0.y + r0.h
            if (fx < 0) x0 = px
            if (fx > 0) x1 = px
            if (fy < 0) y0 = py
            if (fy > 0) y1 = py
            r = normRect(x0, y0, x1, y1)
          }
          if (r.w >= 1 && r.h >= 1) editor.dragZone(dr.id, r)
          break
        }
        case 'crop': {
          const px = Math.round(rx)
          const py = Math.round(ry)
          const r0 = dr.r0
          const ratio = e.shiftKey && !editor.cropRatio ? r0.w / r0.h : editor.cropRatio
          let r: Rect
          if (dr.mode === 'move') r = { ...r0, x: r0.x + px - dr.x0, y: r0.y + py - dr.y0 }
          else if (dr.mode === 'new') {
            let w = px - dr.x0
            let h = py - dr.y0
            if (ratio) {
              if (Math.abs(w) / ratio > Math.abs(h)) h = Math.sign(h || 1) * Math.abs(w) / ratio
              else w = Math.sign(w || 1) * Math.abs(h) * ratio
            }
            r = normRect(dr.x0, dr.y0, dr.x0 + w, dr.y0 + h)
          } else {
            const [fx, fy] = HANDLES[dr.mode]
            let x0 = r0.x
            let y0 = r0.y
            let x1 = r0.x + r0.w
            let y1 = r0.y + r0.h
            if (fx < 0) x0 = px
            if (fx > 0) x1 = px
            if (fy < 0) y0 = py
            if (fy > 0) y1 = py
            if (ratio) {
              // Keep the ratio from the side that moved most; the opposite corner or edge stays.
              let w = x1 - x0
              let h = y1 - y0
              if (fx && (!fy || Math.abs(w) / ratio >= Math.abs(h))) h = (Math.sign(h || 1) * Math.abs(w)) / ratio
              else w = Math.sign(w || 1) * Math.abs(h) * ratio
              if (fx < 0) x0 = x1 - w
              else if (fx > 0) x1 = x0 + w
              else {
                const c = r0.x + r0.w / 2
                x0 = c - w / 2
                x1 = c + w / 2
              }
              if (fy < 0) y0 = y1 - h
              else if (fy > 0) y1 = y0 + h
              else {
                const c = r0.y + r0.h / 2
                y0 = c - h / 2
                y1 = c + h / 2
              }
            }
            r = normRect(x0, y0, x1, y1)
          }
          if (r.w >= 1 && r.h >= 1) editor.setCropRect(r)
          break
        }
        case 'xf-move': {
          const t = editor.transform
          if (!t) break
          let mx = rx - dr.x0
          let my = ry - dr.y0
          if (e.shiftKey) {
            if (Math.abs(mx) > Math.abs(my)) my = 0
            else mx = 0
          }
          const sn = guideSnap(dr.guides, dr.box, mx, my, e)
          mx += sn.dx
          my += sn.dy
          // Whole pixels unless Alt: the pixels then move without being resampled.
          if (!e.altKey) {
            mx = Math.round(mx)
            my = Math.round(my)
          }
          t.xf.tx = dr.tx + mx
          t.xf.ty = dr.ty + my
          editor.updateTransform()
          break
        }
        case 'xf-pivot': {
          const t = editor.transform
          if (!t) break
          let ref = t.toFrac(rx, ry)
          for (const p of REF_POINTS) {
            const [qx, qy] = toScreen(...t.boxPoint(p[0], p[1]))
            if (Math.hypot(qx - x, qy - y) < 10) ref = [p[0], p[1]]
          }
          t.ref = ref
          editor.emit()
          break
        }
        case 'xf-rotate': {
          const t = editor.transform
          if (!t) break
          let rot = dr.rot0 + ((Math.atan2(ry - dr.py, rx - dr.px) - dr.a0) * 180) / Math.PI
          if (e.shiftKey) rot = Math.round(rot / 15) * 15
          t.xf.rot = normDeg(rot)
          t.keep(t.ref[0], t.ref[1], dr.px, dr.py)
          editor.updateTransform()
          break
        }
        case 'xf-skew': {
          const t = editor.transform
          if (!t) break
          const [ex, ey] = dr.e
          const [nx, ny] = dr.n
          const k = ((rx - dr.x0) * ex + (ry - dr.y0) * ey) / dr.d
          // Shear along the edge, growing with the distance from the opposite edge.
          const na = nx * dr.ax + ny * dr.ay
          const sh = new DOMMatrix([1 + k * ex * nx, k * ey * nx, k * ex * ny, 1 + k * ey * ny, -k * ex * na, -k * ey * na])
          t.xf = decompose(sh.multiply(dr.m0), t.w, t.h)
          editor.updateTransform()
          break
        }
        case 'xf-scale': {
          const t = editor.transform
          if (!t) break
          const xf0 = dr.xf0
          // Handles land on whole pixels while the box is square to the grid (Ctrl: free).
          const free = e.ctrlKey || e.metaKey
          let [mx, my] = dr.grid && !free ? [Math.round(rx), Math.round(ry)] : [rx, ry]
          // The dragged edges snap to guides while the box is square to the grid.
          s.shown = { x: null, y: null }
          if (dr.grid && dr.guides && !free) {
            const sn = snapLines(dr.fx ? [mx] : [], dr.fy ? [my] : [], dr.guides.x, dr.guides.y, GUIDE_SNAP / s.zoom)
            mx = Math.round(mx + sn.dx)
            my = Math.round(my + sn.dy)
            s.shown = { x: sn.gx, y: sn.gy }
          }
          const [ux, uy] = t.toFrac(mx, my, xf0)
          // Alt scales about the pivot, otherwise about the opposite handle.
          const ax = e.altKey ? t.ref[0] : -dr.fx
          const ay = e.altKey ? t.ref[1] : -dr.fy
          const [pax, pay] = t.boxPoint(ax, ay, xf0)
          let kx = dr.fx && dr.fx !== ax ? (ux - ax) / (dr.fx - ax) : 1
          let ky = dr.fy && dr.fy !== ay ? (uy - ay) / (dr.fy - ay) : 1
          const corner = dr.fx !== 0 && dr.fy !== 0
          if (corner ? !e.shiftKey : e.shiftKey) {
            if (corner) {
              // Proportional: the pointer projected on the diagonal through the handle.
              const wx = xf0.sx * t.w
              const wy = xf0.sy * t.h
              const vx = (ux - ax) * wx
              const vy = (uy - ay) * wy
              const dx = (dr.fx - ax) * wx
              const dy = (dr.fy - ay) * wy
              kx = ky = (vx * dx + vy * dy) / (dx * dx + dy * dy || 1)
            } else kx = ky = dr.fx ? kx : ky
          }
          const lim = (v: number): number => (Math.abs(v) < 1e-4 ? (v < 0 ? -1e-4 : 1e-4) : v)
          let sx = lim(xf0.sx * kx)
          let sy = lim(xf0.sy * ky)
          if (dr.grid && !free) {
            // Whole-pixel sizes on the sides that change, so the edges land on pixel edges.
            const whole = (v: number, n: number): number => (Math.sign(v) * Math.max(1, Math.round(Math.abs(v) * n))) / n
            if (kx === ky && kx !== 1) {
              // In proportion: the long side gets whole pixels and the other keeps the exact ratio,
              // so scaling down and back up again never changes the logo's shape.
              if (Math.abs(xf0.sx * t.w) >= Math.abs(xf0.sy * t.h)) {
                sx = whole(sx, t.w)
                sy = lim(xf0.sy * (sx / xf0.sx))
              } else {
                sy = whole(sy, t.h)
                sx = lim(xf0.sx * (sy / xf0.sy))
              }
            } else {
              if (kx !== 1) sx = whole(sx, t.w)
              if (ky !== 1) sy = whole(sy, t.h)
            }
          }
          t.xf = { ...xf0, sx, sy }
          t.keep(ax, ay, pax, pay)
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
      s.shown = { x: null, y: null }
      if (!dr) {
        if (pen.busy) {
          pen.up()
          updateCursor()
        }
        return
      }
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
        case 'move':
          editor.moveWithHistory(dr.layer, dr.dx, dr.dy)
          break
        case 'pin':
          editor.endPinDrag()
          break
        case 'zone':
          editor.endZoneDrag(dr.mode === 'in' ? 'Move Zone' : 'Resize Zone')
          break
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
      const ctrl = e.ctrlKey || e.metaKey
      if (ctrl !== s.ctrl) {
        s.ctrl = ctrl
        updateCursor()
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
    canvas.addEventListener('dblclick', (e) => {
      if (editor.tool === 'pen' && pen.dblclick()) return
      if (s.poly) finishPoly()
      else if (editor.tool === 'crop') {
        const [x, y] = local(e)
        if (cropHit(x, y) === 'in') editor.applyCrop()
      }
    })
    window.addEventListener('keydown', onKey)
    // Before the app's own shortcuts, so Delete and the arrows act on the Pen tool's points.
    const onPenKey = (e: KeyboardEvent): void => {
      if (editor.tool !== 'pen' || isTyping() || editor.transform) return
      if (pen.key(e)) {
        e.preventDefault()
        e.stopImmediatePropagation()
      }
    }
    window.addEventListener('keydown', onPenKey, true)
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
        pen.reset()
      }
      if (editor.tool !== s.lastTool) {
        s.lastTool = editor.tool
        if (editor.tool !== 'poly-lasso') s.poly = null
        if (editor.tool !== 'pen' && pen.draft) void pen.commit(false)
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
      window.removeEventListener('keydown', onPenKey, true)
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
