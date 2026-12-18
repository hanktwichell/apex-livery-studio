// Panel and shut lines read from the car model, drawn on the template.
//
// A painter wants to see where the doors, hood and other panels split, because a logo or a
// stripe that crosses a split looks cut on the real car. The model knows where they are:
// - Open edges: an edge with a triangle on one side only. Separate panels (a door, a hood, a
//   fuel flap) are separate pieces of mesh, and their borders are open edges.
// - Creases: an edge where the surface folds sharply, as at the lip of a shut gap modelled
//   as a groove, or a wing's edge.
// - UV island borders: an edge whose two triangles sit in different places on the template,
//   so the texture is cut there.
// Every edge is found once, with its place on the template (document pixels) for each of the
// triangles that use it. The kinds and the crease angle are picked afterwards, so changing them
// in the dialog needs no new search.

/** The part of three/decals Surface this reads: triangle soup with document-pixel UVs. */
export interface PanelSurface {
  count: number
  /** 9 floats per triangle: model-space corners. */
  pos: Float32Array
  /** 6 floats per triangle: document-pixel corners. */
  uv: Float32Array
}

export const KIND_OPEN = 1
export const KIND_CREASE = 2
export const KIND_SEAM = 4

export interface PanelEdges {
  /** Segments in document pixels: x0, y0, x1, y1. */
  seg: Float32Array
  /** KIND_* bits of each segment. */
  kind: Uint8Array
  /** The fold across each segment's edge in degrees (180 for open edges). */
  angle: Float32Array
  /** Segments found. */
  count: number
}

export interface PanelLineOptions {
  open: boolean
  creases: boolean
  /** Folds sharper than this are creases. */
  creaseAngle: number
  seams: boolean
}

export const DEFAULT_PANEL_OPTIONS: PanelLineOptions = { open: true, creases: true, creaseAngle: 45, seams: false }

/** Folds under this are never kept, so the list stays short. */
const MIN_ANGLE = 15
/** Edges stretched more than this many times the car's usual pixels per unit are dropped. */
const STRETCH = 6

/** Welds triangle corners that share a place (within eps) into one vertex id each. */
function weld(pos: Float32Array, eps: number): { id: Int32Array; vertices: number } {
  const n = pos.length / 3
  const id = new Int32Array(n)
  let size = 1
  while (size < n * 2) size <<= 1
  const table = new Int32Array(size).fill(-1)
  const q = new Int32Array(n * 3)
  const mask = size - 1
  let vertices = 0
  const firstOf = new Int32Array(n)
  for (let i = 0; i < n; i++) {
    const x = Math.round(pos[i * 3] / eps)
    const y = Math.round(pos[i * 3 + 1] / eps)
    const z = Math.round(pos[i * 3 + 2] / eps)
    q[i * 3] = x
    q[i * 3 + 1] = y
    q[i * 3 + 2] = z
    let h = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & mask
    for (;;) {
      const s = table[h]
      if (s < 0) {
        table[h] = vertices
        firstOf[vertices] = i
        id[i] = vertices++
        break
      }
      const f = firstOf[s] * 3
      if (q[f] === x && q[f + 1] === y && q[f + 2] === z) {
        id[i] = s
        break
      }
      h = (h + 1) & mask
    }
  }
  return { id, vertices }
}

function faceNormal(pos: Float32Array, t: number, out: Float64Array): boolean {
  const o = t * 9
  const ax = pos[o + 3] - pos[o]
  const ay = pos[o + 4] - pos[o + 1]
  const az = pos[o + 5] - pos[o + 2]
  const bx = pos[o + 6] - pos[o]
  const by = pos[o + 7] - pos[o + 1]
  const bz = pos[o + 8] - pos[o + 2]
  const x = ay * bz - az * by
  const y = az * bx - ax * bz
  const z = ax * by - ay * bx
  const l = Math.hypot(x, y, z)
  if (!(l > 0)) return false
  out[0] = x / l
  out[1] = y / l
  out[2] = z / l
  return true
}

/** Finds the model's open edges, creases and UV island borders. */
export function findPanelEdges(surf: PanelSurface): PanelEdges {
  const n = surf.count
  const { pos, uv } = surf
  let lo = Infinity
  let hi = -Infinity
  for (let i = 0; i < n * 9; i++) {
    const v = pos[i]
    if (v < lo) lo = v
    if (v > hi) hi = v
  }
  // Corners closer than a hundred-thousandth of the car's size are the same place.
  const eps = Math.max(1e-9, (hi - lo) * 1e-5)
  const { id, vertices } = weld(pos.subarray(0, n * 9), eps)

  // Half-edges grouped by their two vertices.
  const head = new Map<number, number>()
  const next = new Int32Array(n * 3).fill(-1)
  for (let t = 0; t < n; t++) {
    for (let j = 0; j < 3; j++) {
      const a = id[t * 3 + j]
      const b = id[t * 3 + ((j + 1) % 3)]
      if (a === b) continue
      const key = a < b ? a * vertices + b : b * vertices + a
      const h = t * 3 + j
      const first = head.get(key)
      if (first !== undefined) next[h] = first
      head.set(key, h)
    }
  }

  let cap = 1024
  let seg = new Float32Array(cap * 4)
  let kind = new Uint8Array(cap)
  let angle = new Float32Array(cap)
  let len3 = new Float32Array(cap)
  let count = 0
  const push = (h: number, k: number, deg: number): void => {
    if (count === cap) {
      cap *= 2
      const s = new Float32Array(cap * 4)
      s.set(seg)
      seg = s
      const k2 = new Uint8Array(cap)
      k2.set(kind)
      kind = k2
      const a2 = new Float32Array(cap)
      a2.set(angle)
      angle = a2
      const l2 = new Float32Array(cap)
      l2.set(len3)
      len3 = l2
    }
    const t = (h / 3) | 0
    const j = h % 3
    const j2 = (j + 1) % 3
    seg[count * 4] = uv[t * 6 + j * 2]
    seg[count * 4 + 1] = uv[t * 6 + j * 2 + 1]
    seg[count * 4 + 2] = uv[t * 6 + j2 * 2]
    seg[count * 4 + 3] = uv[t * 6 + j2 * 2 + 1]
    kind[count] = k
    angle[count] = deg
    const p0 = t * 9 + j * 3
    const p1 = t * 9 + j2 * 3
    len3[count] = Math.hypot(pos[p1] - pos[p0], pos[p1 + 1] - pos[p0 + 1], pos[p1 + 2] - pos[p0 + 2])
    count++
  }
  const uvAt = (t: number, vertex: number, axis: number): number => {
    for (let j = 0; j < 3; j++) if (id[t * 3 + j] === vertex) return uv[t * 6 + j * 2 + axis]
    return NaN
  }

  const n1 = new Float64Array(3)
  const n2 = new Float64Array(3)
  const group: number[] = []
  for (const first of head.values()) {
    group.length = 0
    for (let h = first; h >= 0; h = next[h]) group.push(h)
    if (group.length === 1) {
      push(group[0], KIND_OPEN, 180)
      continue
    }
    if (group.length > 2) {
      // Three or more triangles on one edge: a fin or a flap joins the surface here.
      for (const h of group) push(h, KIND_OPEN, 180)
      continue
    }
    const [h1, h2] = group
    const t1 = (h1 / 3) | 0
    const t2 = (h2 / 3) | 0
    const a = id[h1]
    const b = id[t1 * 3 + ((h1 % 3) + 1) % 3]
    // The same place on the template from both sides, or a cut in the texture.
    let seam = false
    for (const v of [a, b]) {
      const dx = uvAt(t1, v, 0) - uvAt(t2, v, 0)
      const dy = uvAt(t1, v, 1) - uvAt(t2, v, 1)
      if (!(dx * dx + dy * dy < 0.25)) seam = true
    }
    let deg = 0
    if (faceNormal(pos, t1, n1) && faceNormal(pos, t2, n2)) {
      let d = n1[0] * n2[0] + n1[1] * n2[1] + n1[2] * n2[2]
      // Triangles wound the same way run their shared edge in opposite directions. When
      // both run it the same way one of them faces the other way, so its normal turns over.
      if (id[h2] === a) d = -d
      deg = (Math.acos(Math.max(-1, Math.min(1, d))) * 180) / Math.PI
    }
    const k = (deg >= MIN_ANGLE ? KIND_CREASE : 0) | (seam ? KIND_SEAM : 0)
    if (!k) continue
    push(h1, k, deg)
    // An island border lies in two places on the template: draw it at both.
    if (seam) push(h2, k, deg)
  }
  count = dropStretched(seg, kind, angle, len3, count)
  return { seg: seg.subarray(0, count * 4), kind: kind.subarray(0, count), angle: angle.subarray(0, count), count }
}

/**
 * Drops edges drawn far longer on the template than their size on the car warrants: a part
 * whose UVs are squashed or left unmapped puts long stray lines across other panels.
 * Keeps the rest in order and returns how many are left.
 */
function dropStretched(seg: Float32Array, kind: Uint8Array, angle: Float32Array, len3: Float32Array, count: number): number {
  const ratio = new Float32Array(count)
  let m = 0
  for (let i = 0; i < count; i++) {
    const l = len3[i]
    const u = Math.hypot(seg[i * 4 + 2] - seg[i * 4], seg[i * 4 + 3] - seg[i * 4 + 1])
    ratio[i] = l > 0 ? u / l : 0
    if (l > 0) m++
  }
  if (m < 8) return count
  const sorted = ratio.filter((r) => r > 0).sort()
  const median = sorted[sorted.length >> 1]
  let n = 0
  for (let i = 0; i < count; i++) {
    if (ratio[i] > median * STRETCH) continue
    if (n !== i) {
      seg.copyWithin(n * 4, i * 4, i * 4 + 4)
      kind[n] = kind[i]
      angle[n] = angle[i]
    }
    n++
  }
  return n
}

/** True when the segment is one of the kinds asked for. */
export function keepSegment(e: PanelEdges, i: number, o: PanelLineOptions): boolean {
  const k = e.kind[i]
  if (o.open && k & KIND_OPEN) return true
  if (o.creases && k & KIND_CREASE && e.angle[i] >= o.creaseAngle) return true
  if (o.seams && k & KIND_SEAM) return true
  return false
}

/** Counts the segments the options keep. */
export function countKept(e: PanelEdges, o: PanelLineOptions): number {
  let c = 0
  for (let i = 0; i < e.count; i++) if (keepSegment(e, i, o)) c++
  return c
}

export interface PanelLineStyle {
  color: string
  /** Line width in document pixels. */
  width: number
  /** Adds a light line on one side of each dark line, as a lit edge of the gap. */
  highlight?: string | null
}

/** Draws the kept segments on a 2D context whose units are document pixels times scale. */
export function drawPanelLines(g: CanvasRenderingContext2D, e: PanelEdges, o: PanelLineOptions, style: PanelLineStyle, scale = 1): number {
  g.save()
  g.lineCap = 'round'
  g.lineJoin = 'round'
  const path = (dx: number, dy: number): number => {
    g.beginPath()
    let kept = 0
    for (let i = 0; i < e.count; i++) {
      if (!keepSegment(e, i, o)) continue
      const s = i * 4
      g.moveTo((e.seg[s] + dx) * scale, (e.seg[s + 1] + dy) * scale)
      g.lineTo((e.seg[s + 2] + dx) * scale, (e.seg[s + 3] + dy) * scale)
      kept++
    }
    return kept
  }
  const w = Math.max(0.5, style.width * scale)
  if (style.highlight) {
    const off = style.width * 0.75
    g.strokeStyle = style.highlight
    g.lineWidth = w
    path(off, off)
    g.stroke()
  }
  g.strokeStyle = style.color
  g.lineWidth = w
  const kept = path(0, 0)
  g.stroke()
  g.restore()
  return kept
}
