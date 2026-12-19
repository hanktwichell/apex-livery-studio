// Seam Check: where a design breaks across the template's UV seams, and a fix drawn through the
// 3D car.
//
// A seam is an edge of the car that lies in two places on the template: the two triangles that
// meet there are cut apart in the texture (a door and the fender behind it, or the two halves of
// a hood). Paint laid down in 2D across one of them does not carry on at the other place, so a
// stripe or a logo stops short, or carries on shifted. The check reads the livery just inside
// each side of every seam edge and marks the edges where the two sides do not match.
//
// The fix redraws what crosses the seam through the 3D car. A logo, shape or type laid flat in
// 2D is wrapped to the car (Editor.fixSeams), so it carries on across the seam exactly. Paint is
// carried across here: one side is kept (the larger part) and, wherever the two sides differ
// along the seam, each pixel on the other side within the fix width takes the kept side's
// paint at the same point along the seam, found on the 3D car, fading back into its own paint.
// Where the seam already matches nothing is drawn, so that side's own stickers stay.
// Works from the model's triangles alone, so it is the same for LMU, iRacing and ACC.

/** The part of three/decals Surface this reads: triangle soup, document-pixel UVs. */
export interface SeamSurface {
  count: number
  /** 9 per triangle, model space. */
  pos: Float32Array
  /** 9 per triangle, vertex normals in model space. */
  nrm: Float32Array
  /** 6 per triangle, document pixels. */
  uv: Float32Array
}

/** One edge of the car whose two triangles sit in different places on the template. */
export interface SeamEdge {
  /** The two triangles. */
  a: number
  b: number
  /** Corner slots (0..2) of the edge's two ends in a, and the same two ends in b. */
  a0: number
  a1: number
  b0: number
  b1: number
  /** Which seam (run of connected edges) it belongs to. */
  seam: number
}

export interface Seams {
  edges: SeamEdge[]
  /** Runs of connected seam edges. */
  seamCount: number
  /** UV island of each triangle (triangles joined by edges that are not seams). */
  island: Int32Array
  islandCount: number
  /** Layout area of each island, in document pixels. */
  islandArea: Float64Array
  /** Triangles that share an uncut edge with each triangle (CSR: adjStart, adj). */
  adjStart: Int32Array
  adj: Int32Array
  /** The car's size (longest side of its box), in model units. */
  size: number
}

/** Welds triangle corners that share a place (within eps) into one vertex id each. */
function weld(pos: Float32Array, eps: number): { id: Int32Array; vertices: number } {
  const n = pos.length / 3
  const id = new Int32Array(n)
  const ids = new Map<string, number>()
  for (let i = 0; i < n; i++) {
    const key = `${Math.round(pos[i * 3] / eps)},${Math.round(pos[i * 3 + 1] / eps)},${Math.round(pos[i * 3 + 2] / eps)}`
    let v = ids.get(key)
    if (v === undefined) ids.set(key, (v = ids.size))
    id[i] = v
  }
  return { id, vertices: ids.size }
}

/** Folds sharper than this between the two sides are the two faces of a thin part, not a seam. */
const BACK_TO_BACK = 150

/** Finds the model's UV seams, its islands and which triangles touch. */
export function findSeams(s: SeamSurface): Seams {
  const n = s.count
  const { pos, uv } = s
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < n * 3; i++)
    for (let k = 0; k < 3; k++) {
      const v = pos[i * 3 + k]
      if (v < lo[k]) lo[k] = v
      if (v > hi[k]) hi[k] = v
    }
  const size = Math.max(1e-9, hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2])
  const { id, vertices } = weld(pos.subarray(0, n * 9), size * 1e-5)

  // Half-edges grouped by their two welded vertices.
  const head = new Map<number, number>()
  const next = new Int32Array(n * 3).fill(-1)
  for (let t = 0; t < n; t++)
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

  // Islands: union of triangles across uncut edges.
  const parent = new Int32Array(n)
  for (let i = 0; i < n; i++) parent[i] = i
  const find = (x: number): number => {
    while (parent[x] !== x) x = parent[x] = parent[parent[x]]
    return x
  }
  const union = (x: number, y: number): void => {
    const a = find(x)
    const b = find(y)
    if (a !== b) parent[a] = b
  }
  const slot = (t: number, v: number): number => (id[t * 3] === v ? 0 : id[t * 3 + 1] === v ? 1 : id[t * 3 + 2] === v ? 2 : -1)
  const pairs: number[] = []
  const edges: SeamEdge[] = []
  const n1 = [0, 0, 0]
  const n2 = [0, 0, 0]
  for (const first of head.values()) {
    const h1 = first
    const h2 = next[h1]
    if (h2 < 0 || next[h2] >= 0) continue
    const t1 = (h1 / 3) | 0
    const t2 = (h2 / 3) | 0
    if (t1 === t2) continue
    const va = id[h1]
    const vb = id[t1 * 3 + (((h1 % 3) + 1) % 3)]
    const a0 = slot(t1, va)
    const a1 = slot(t1, vb)
    const b0 = slot(t2, va)
    const b1 = slot(t2, vb)
    if (a0 < 0 || a1 < 0 || b0 < 0 || b1 < 0) continue
    let cut = false
    for (const [ja, jb] of [
      [a0, b0],
      [a1, b1]
    ]) {
      const dx = uv[t1 * 6 + ja * 2] - uv[t2 * 6 + jb * 2]
      const dy = uv[t1 * 6 + ja * 2 + 1] - uv[t2 * 6 + jb * 2 + 1]
      if (!(dx * dx + dy * dy < 0.25)) cut = true
    }
    if (!cut) {
      union(t1, t2)
      pairs.push(t1, t2)
      continue
    }
    // Two faces of a thin part (a wing's top and bottom) meet back to back: not a seam anyone sees.
    if (faceNormal(pos, t1, n1) && faceNormal(pos, t2, n2)) {
      let d = n1[0] * n2[0] + n1[1] * n2[1] + n1[2] * n2[2]
      if (id[h2] === va) d = -d
      if ((Math.acos(Math.max(-1, Math.min(1, d))) * 180) / Math.PI > BACK_TO_BACK) continue
    }
    edges.push({ a: t1, b: t2, a0, a1, b0, b1, seam: -1 })
  }

  const islandOf = new Int32Array(n)
  const ids = new Map<number, number>()
  for (let t = 0; t < n; t++) {
    const r = find(t)
    let k = ids.get(r)
    if (k === undefined) ids.set(r, (k = ids.size))
    islandOf[t] = k
  }
  const islandArea = new Float64Array(ids.size)
  for (let t = 0; t < n; t++) {
    const o = t * 6
    islandArea[islandOf[t]] += Math.abs((uv[o + 2] - uv[o]) * (uv[o + 5] - uv[o + 1]) - (uv[o + 4] - uv[o]) * (uv[o + 3] - uv[o + 1])) / 2
  }

  // Neighbors across uncut edges, for walking out from a seam.
  const deg = new Int32Array(n + 1)
  for (let i = 0; i < pairs.length; i += 2) {
    deg[pairs[i] + 1]++
    deg[pairs[i + 1] + 1]++
  }
  for (let i = 1; i <= n; i++) deg[i] += deg[i - 1]
  const adj = new Int32Array(deg[n])
  const fill = deg.slice()
  for (let i = 0; i < pairs.length; i += 2) {
    adj[fill[pairs[i]]++] = pairs[i + 1]
    adj[fill[pairs[i + 1]]++] = pairs[i]
  }

  // Seams: runs of seam edges that share an end.
  const ep = new Int32Array(edges.length)
  for (let i = 0; i < edges.length; i++) ep[i] = i
  const efind = (x: number): number => {
    while (ep[x] !== x) x = ep[x] = ep[ep[x]]
    return x
  }
  const byVertex = new Map<number, number>()
  edges.forEach((e, i) => {
    for (const v of [id[e.a * 3 + e.a0], id[e.a * 3 + e.a1]]) {
      const o = byVertex.get(v)
      if (o === undefined) byVertex.set(v, i)
      else {
        const x = efind(o)
        const y = efind(i)
        if (x !== y) ep[x] = y
      }
    }
  })
  const seamIds = new Map<number, number>()
  for (let i = 0; i < edges.length; i++) {
    const r = efind(i)
    let k = seamIds.get(r)
    if (k === undefined) seamIds.set(r, (k = seamIds.size))
    edges[i].seam = k
  }
  return { edges, seamCount: seamIds.size, island: islandOf, islandCount: ids.size, islandArea, adjStart: deg, adj, size }
}

function faceNormal(pos: Float32Array, t: number, out: number[]): boolean {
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

// ---------------------------------------------------------------- reading the livery

/** The livery as RGBA pixels (not premultiplied), w x h. */
export interface Pixels {
  data: Uint8ClampedArray
  w: number
  h: number
}

/** The color at a document point, read between pixels; alpha mixes toward black. */
function sample(img: Pixels, x: number, y: number, out: number[]): void {
  const { w, h, data } = img
  const fx = Math.max(0, Math.min(w - 1, x - 0.5))
  const fy = Math.max(0, Math.min(h - 1, y - 0.5))
  const x0 = Math.floor(fx)
  const y0 = Math.floor(fy)
  const x1 = Math.min(w - 1, x0 + 1)
  const y1 = Math.min(h - 1, y0 + 1)
  const ax = fx - x0
  const ay = fy - y0
  out[0] = out[1] = out[2] = out[3] = 0
  const add = (px: number, py: number, k: number): void => {
    if (k <= 0) return
    const j = (py * w + px) * 4
    const a = data[j + 3] / 255
    out[0] += data[j] * a * k
    out[1] += data[j + 1] * a * k
    out[2] += data[j + 2] * a * k
    out[3] += data[j + 3] * k
  }
  add(x0, y0, (1 - ax) * (1 - ay))
  add(x1, y0, ax * (1 - ay))
  add(x0, y1, (1 - ax) * ay)
  add(x1, y1, ax * ay)
}

const dist = (p: number[], q: number[]): number => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])

/** A triangle's corner in document pixels. */
function uvc(s: SeamSurface, t: number, j: number): [number, number] {
  return [s.uv[t * 6 + j * 2], s.uv[t * 6 + j * 2 + 1]]
}

/** The unit direction in the layout from an edge of triangle t toward its third corner, and how far that corner is. */
function inward(s: SeamSurface, t: number, j0: number, j1: number): { dx: number; dy: number; height: number } {
  const [x0, y0] = uvc(s, t, j0)
  const [x1, y1] = uvc(s, t, j1)
  const [x2, y2] = uvc(s, t, 3 - j0 - j1)
  let nx = -(y1 - y0)
  let ny = x1 - x0
  const l = Math.hypot(nx, ny) || 1
  nx /= l
  ny /= l
  let height = (x2 - x0) * nx + (y2 - y0) * ny
  if (height < 0) {
    nx = -nx
    ny = -ny
    height = -height
  }
  return { dx: nx, dy: ny, height }
}

export interface SeamCheckOptions {
  /** Color difference (0..441, RGB distance) above which the two sides do not match. */
  tolerance?: number
  /** How far inside each side the livery is read, in pixels. */
  inset?: number
}

export const DEFAULT_TOLERANCE = 60

export interface SeamInfo {
  id: number
  /** Edges of the seam, and how many of them break the design. */
  edges: number[]
  broken: number
  /** Length on the car (model units), all of it and the part that breaks. */
  length: number
  brokenLength: number
  /** Middle of the broken part (or of the seam) and the way the surface faces there, model space. */
  center: [number, number, number]
  normal: [number, number, number]
  /**
   * The two sides differ all along the seam and one side is one color along it: a part painted
   * another color on purpose (black trim round a window, a two-tone split on the seam), not a break.
   */
  panelEdge?: boolean
}

/** Share of a seam's length that must differ, and how little each side may change along it, for a panel edge. */
const PANEL_EDGE_SHARE = 0.8
const PANEL_EDGE_SPREAD = 22

export interface SeamReport {
  /** Per edge: how different the two sides are (the median of its samples, RGB distance). */
  diff: Float32Array
  /** Per edge: 1 when the design breaks there. */
  bad: Uint8Array
  seams: SeamInfo[]
  /** Seams with a break long enough to see, longest first. */
  broken: SeamInfo[]
}

/** The two points (one per side) at fraction f along a seam edge, read `inset` pixels in from it. */
export function sidePoints(s: SeamSurface, e: SeamEdge, f: number, inset: number): [number, number, number, number] {
  const pa0 = uvc(s, e.a, e.a0)
  const pa1 = uvc(s, e.a, e.a1)
  const pb0 = uvc(s, e.b, e.b0)
  const pb1 = uvc(s, e.b, e.b1)
  const ia = inward(s, e.a, e.a0, e.a1)
  const ib = inward(s, e.b, e.b0, e.b1)
  const ka = Math.min(inset, ia.height * 0.45)
  const kb = Math.min(inset, ib.height * 0.45)
  return [
    pa0[0] + (pa1[0] - pa0[0]) * f + ia.dx * ka,
    pa0[1] + (pa1[1] - pa0[1]) * f + ia.dy * ka,
    pb0[0] + (pb1[0] - pb0[0]) * f + ib.dx * kb,
    pb0[1] + (pb1[1] - pb0[1]) * f + ib.dy * kb
  ]
}

function corner3(s: SeamSurface, t: number, j: number): number[] {
  const o = t * 9 + j * 3
  return [s.pos[o], s.pos[o + 1], s.pos[o + 2]]
}

/** Reads the livery on both sides of every seam edge and marks where the design breaks. */
export function checkSeams(s: SeamSurface, seams: Seams, img: Pixels, opts: SeamCheckOptions = {}): SeamReport {
  const tol = opts.tolerance ?? DEFAULT_TOLERANCE
  const inset = opts.inset ?? 2
  const E = seams.edges
  const diff = new Float32Array(E.length)
  const bad = new Uint8Array(E.length)
  const ca = [0, 0, 0, 0]
  const cb = [0, 0, 0, 0]
  const ds: number[] = []
  // Per seam and island: how many samples, their color sums and sums of squares, to tell a
  // panel painted another color (each side one color along the whole seam) from a break.
  const sides = new Map<string, number[]>()
  const addSide = (seam: number, island: number, c: number[]): void => {
    const key = `${seam}:${island}`
    let a = sides.get(key)
    if (!a) sides.set(key, (a = [0, 0, 0, 0, 0, 0, 0]))
    a[0]++
    for (let k = 0; k < 3; k++) {
      a[1 + k] += c[k]
      a[4 + k] += c[k] * c[k]
    }
  }
  for (let i = 0; i < E.length; i++) {
    const e = E[i]
    const la = Math.hypot(...(uvc(s, e.a, e.a1).map((v, k) => v - uvc(s, e.a, e.a0)[k]) as [number, number]))
    const lb = Math.hypot(...(uvc(s, e.b, e.b1).map((v, k) => v - uvc(s, e.b, e.b0)[k]) as [number, number]))
    const K = Math.max(1, Math.min(32, Math.ceil(Math.max(la, lb) / 3)))
    ds.length = 0
    let over = 0
    for (let k = 0; k < K; k++) {
      const [ax, ay, bx, by] = sidePoints(s, e, (k + 0.5) / K, inset)
      sample(img, ax, ay, ca)
      sample(img, bx, by, cb)
      const d = Math.hypot(ca[0] - cb[0], ca[1] - cb[1], ca[2] - cb[2])
      addSide(e.seam, seams.island[e.a], ca)
      addSide(e.seam, seams.island[e.b], cb)
      ds.push(d)
      if (d > tol) over++
    }
    ds.sort((x, y) => x - y)
    diff[i] = ds[ds.length >> 1]
    if (over * 2 >= K) bad[i] = 1
  }

  // Per seam: the length that breaks, and where to look at it.
  const infos: SeamInfo[] = []
  for (let k = 0; k < seams.seamCount; k++) infos.push({ id: k, edges: [], broken: 0, length: 0, brokenLength: 0, center: [0, 0, 0], normal: [0, 0, 0] })
  const acc = new Float64Array(seams.seamCount * 6)
  for (let i = 0; i < E.length; i++) {
    const e = E[i]
    const info = infos[e.seam]
    info.edges.push(i)
    const p0 = corner3(s, e.a, e.a0)
    const p1 = corner3(s, e.a, e.a1)
    const l = dist(p0, p1)
    info.length += l
    // Weighted toward the broken part, so the camera goes to what needs fixing.
    const w = bad[i] ? l : l * 1e-3
    if (bad[i]) {
      info.broken++
      info.brokenLength += l
    }
    const o = e.seam * 6
    for (let c = 0; c < 3; c++) {
      acc[o + c] += ((p0[c] + p1[c]) / 2) * w
      acc[o + 3 + c] += (s.nrm[e.a * 9 + e.a0 * 3 + c] + s.nrm[e.a * 9 + e.a1 * 3 + c] + s.nrm[e.b * 9 + e.b0 * 3 + c] + s.nrm[e.b * 9 + e.b1 * 3 + c]) * w
    }
  }
  for (const info of infos) {
    const o = info.id * 6
    const w = info.brokenLength + (info.length - info.brokenLength) * 1e-3
    if (w > 0) info.center = [acc[o] / w, acc[o + 1] / w, acc[o + 2] / w]
    const nl = Math.hypot(acc[o + 3], acc[o + 4], acc[o + 5]) || 1
    info.normal = [acc[o + 3] / nl, acc[o + 4] / nl, acc[o + 5] / nl]
  }
  // How much the steadier side's color changes along the seam (trim is one color all along).
  const spread = new Float64Array(seams.seamCount).fill(Infinity)
  for (const [key, a] of sides) {
    const seam = +key.slice(0, key.indexOf(':'))
    let v = 0
    for (let k = 0; k < 3; k++) {
      const m = a[1 + k] / a[0]
      v += Math.max(0, a[4 + k] / a[0] - m * m)
    }
    spread[seam] = Math.min(spread[seam], Math.sqrt(v))
  }
  for (const info of infos) info.panelEdge = info.length > 0 && info.brokenLength >= info.length * PANEL_EDGE_SHARE && spread[info.id] <= PANEL_EDGE_SPREAD
  // A few stray edges (antialiasing, a sticker's corner) are not a break anyone sees, and a part
  // painted another color all along the seam (black trim against the body) is meant that way.
  const least = seams.size * 0.006
  const broken = infos.filter((x) => x.brokenLength >= least && !x.panelEdge).sort((x, y) => y.brokenLength - x.brokenLength)
  return { diff, bad, seams: infos, broken }
}

// ---------------------------------------------------------------- the fix

export interface HealOptions {
  /** How far onto the other side the kept side's paint reaches, in document pixels. */
  band?: number
  /** Only these seams (ids); all broken ones when left out. */
  only?: Set<number>
  /** Color difference above which paint just outside the kept part is not read as the design carrying on. */
  tolerance?: number
  /** Keep the smaller part instead of the larger one. */
  keepSmaller?: boolean
}

/** Per pixel of the layout: what the fix draws there. */
export interface HealMap {
  w: number
  h: number
  /** Packed place to read (x | y << 16 in 1/16 pixel), or NONE. */
  src: Uint32Array
  /** How much of the read color covers the pixel, 0 (untouched) to 255. */
  weight: Uint8Array
  /** Pixels the fix touches. */
  pixels: number
  /** Seam edges it was drawn from. */
  edges: number
  bounds: { x: number; y: number; w: number; h: number } | null
}

export const NONE = 0xffffffff
const FRAC = 4
const F = 1 << FRAC

/** Barycentric weights of a point in a triangle's plane (any point; outside gives negative weights). */
function bary(a: number[], b: number[], c: number[], p: number[], out: number[]): boolean {
  const v0 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  const v1 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
  const v2 = [p[0] - a[0], p[1] - a[1], p[2] - a[2]]
  const d00 = v0[0] * v0[0] + v0[1] * v0[1] + v0[2] * v0[2]
  const d01 = v0[0] * v1[0] + v0[1] * v1[1] + v0[2] * v1[2]
  const d11 = v1[0] * v1[0] + v1[1] * v1[1] + v1[2] * v1[2]
  const d20 = v2[0] * v0[0] + v2[1] * v0[1] + v2[2] * v0[2]
  const d21 = v2[0] * v1[0] + v2[1] * v1[1] + v2[2] * v1[2]
  const den = d00 * d11 - d01 * d01
  if (!(Math.abs(den) > 1e-30)) return false
  const v = (d11 * d20 - d01 * d21) / den
  const w = (d00 * d21 - d01 * d20) / den
  out[0] = 1 - v - w
  out[1] = v
  out[2] = w
  return true
}

/** Layout pixels per model unit on triangle t. */
function density(s: SeamSurface, t: number): number {
  const a = corner3(s, t, 0)
  const b = corner3(s, t, 1)
  const c = corner3(s, t, 2)
  const ux = b[0] - a[0]
  const uy = b[1] - a[1]
  const uz = b[2] - a[2]
  const vx = c[0] - a[0]
  const vy = c[1] - a[1]
  const vz = c[2] - a[2]
  const a3 = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2
  const o = t * 6
  const u = s.uv
  const a2 = Math.abs((u[o + 2] - u[o]) * (u[o + 5] - u[o + 1]) - (u[o + 4] - u[o]) * (u[o + 3] - u[o + 1])) / 2
  return a3 > 0 ? Math.sqrt(a2 / a3) : 0
}

/** Calls fn for each pixel center inside a UV triangle, with its barycentric weights. */
function raster(s: SeamSurface, t: number, w: number, h: number, fn: (i: number, l0: number, l1: number, l2: number) => void): void {
  const o = t * 6
  const [ax, ay, bx, by, cx, cy] = [s.uv[o], s.uv[o + 1], s.uv[o + 2], s.uv[o + 3], s.uv[o + 4], s.uv[o + 5]]
  const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
  if (Math.abs(area) < 1e-9) return
  const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx)))
  const x1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx, cx)))
  const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy)))
  const y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by, cy)))
  const inv = 1 / area
  for (let y = y0; y <= y1; y++) {
    const py = y + 0.5
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5
      const l0 = ((bx - px) * (cy - py) - (by - py) * (cx - px)) * inv
      const l1 = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) * inv
      const l2 = 1 - l0 - l1
      if (l0 < -1e-6 || l1 < -1e-6 || l2 < -1e-6) continue
      fn(y * w + x, l0, l1, l2)
    }
  }
}

/**
 * Works out the fix for the broken seams: on the side that gives way, each pixel within `band`
 * of the seam reads the kept side's paint where that part would carry on, fading back to its own
 * paint at the end of the band.
 */
export function buildHeal(s: SeamSurface, seams: Seams, report: SeamReport, img: Pixels, opts: HealOptions = {}): HealMap {
  const { w, h } = img
  const band = Math.max(2, opts.band ?? Math.round(Math.max(w, h) / 48))
  const tol = opts.tolerance ?? DEFAULT_TOLERANCE
  const src = new Uint32Array(w * h).fill(NONE)
  const weight = new Uint8Array(w * h)
  const best = new Float32Array(w * h).fill(Infinity)
  const brokenSeams = new Set(report.broken.map((x) => x.id))
  // Every edge of a broken seam: each paints only where its own two sides differ.
  const want = (i: number): boolean => brokenSeams.has(seams.edges[i].seam) && (!opts.only || opts.only.has(seams.edges[i].seam))
  const pack = (x: number, y: number): number => {
    const px = Math.max(0, Math.min((w - 1) * F, Math.round((x - 0.5) * F)))
    const py = Math.max(0, Math.min((h - 1) * F, Math.round((y - 0.5) * F)))
    return (px | (py << 16)) >>> 0
  }
  const inside = [0, 0, 0, 0]
  const outside = [0, 0, 0, 0]
  const bw = [0, 0, 0]
  const seen = new Int32Array(s.count).fill(-1)
  let used = 0
  const E = seams.edges
  for (let ei = 0; ei < E.length; ei++) {
    if (!want(ei)) continue
    const e = E[ei]
    // The larger part is kept (the door over a sliver of fender); its paint carries over.
    const areaA = seams.islandArea[seams.island[e.a]]
    const areaB = seams.islandArea[seams.island[e.b]]
    const keepA = opts.keepSmaller ? areaA < areaB : areaA >= areaB
    const S = keepA ? { t: e.a, j0: e.a0, j1: e.a1 } : { t: e.b, j0: e.b0, j1: e.b1 }
    const D = keepA ? { t: e.b, j0: e.b0, j1: e.b1 } : { t: e.a, j0: e.a0, j1: e.a1 }
    const islD = seams.island[D.t]
    const p0 = corner3(s, S.t, S.j0)
    const p1 = corner3(s, S.t, S.j1)
    const L = dist(p0, p1)
    if (!(L > 0)) continue
    const u = [(p1[0] - p0[0]) / L, (p1[1] - p0[1]) / L, (p1[2] - p0[2]) / L]
    // In each triangle's plane, the direction from the edge toward its third corner.
    const into = (t: number, j0: number, j1: number): number[] => {
      const c = corner3(s, t, 3 - j0 - j1)
      const v = [c[0] - p0[0], c[1] - p0[1], c[2] - p0[2]]
      const a = v[0] * u[0] + v[1] * u[1] + v[2] * u[2]
      const r = [v[0] - a * u[0], v[1] - a * u[1], v[2] - a * u[2]]
      const l = Math.hypot(r[0], r[1], r[2]) || 1
      return [r[0] / l, r[1] / l, r[2] / l]
    }
    const wD = into(D.t, D.j0, D.j1)
    const sa = corner3(s, S.t, 0)
    const sb = corner3(s, S.t, 1)
    const sc = corner3(s, S.t, 2)
    const suv = (q: number[]): [number, number] | null => {
      if (!bary(sa, sb, sc, q, bw)) return null
      const o = S.t * 6
      return [bw[0] * s.uv[o] + bw[1] * s.uv[o + 2] + bw[2] * s.uv[o + 4], bw[0] * s.uv[o + 1] + bw[1] * s.uv[o + 3] + bw[2] * s.uv[o + 5]]
    }
    const ins = inward(s, S.t, S.j0, S.j1)
    const pin = Math.min(1.5, ins.height * 0.45)
    // Where along the edge the two sides differ: only there is anything carried over, so the
    // other side's own paint and stickers stay wherever the seam already matches.
    const uvLen = Math.max(Math.hypot(...(uvc(s, e.a, e.a1).map((v, k) => v - uvc(s, e.a, e.a0)[k]) as [number, number])), Math.hypot(...(uvc(s, e.b, e.b1).map((v, k) => v - uvc(s, e.b, e.b0)[k]) as [number, number])))
    const M = Math.max(2, Math.min(256, Math.ceil(uvLen / 2)))
    const raw = new Float32Array(M)
    const kept = new Float32Array(M * 3)
    for (let k = 0; k < M; k++) {
      const [ax, ay, bx, by] = sidePoints(s, e, (k + 0.5) / M, 2)
      sample(img, ax, ay, inside)
      sample(img, bx, by, outside)
      const d = Math.hypot(inside[0] - outside[0], inside[1] - outside[1], inside[2] - outside[2])
      raw[k] = Math.max(0, Math.min(1, (d - tol * 0.5) / (tol * 0.5)))
      const c = keepA ? inside : outside
      kept[k * 3] = c[0]
      kept[k * 3 + 1] = c[1]
      kept[k * 3 + 2] = c[2]
    }
    // Only plain paint is stretched across (a stripe, a color block). Where the kept side changes
    // color quickly along the seam (lettering, a logo painted into the paint) stretching it would
    // draw streaks, so that part is left as it is.
    const plain = (k: number): boolean => {
      const j0 = Math.max(0, k - 1)
      const j1 = Math.min(M - 1, k + 1)
      return Math.hypot(kept[j0 * 3] - kept[j1 * 3], kept[j0 * 3 + 1] - kept[j1 * 3 + 1], kept[j0 * 3 + 2] - kept[j1 * 3 + 2]) <= tol
    }
    for (let k = 0; k < M; k++) if (!plain(k)) raw[k] = 0
    const differs = new Float32Array(M)
    for (let k = 0; k < M; k++) differs[k] = Math.max(raw[k], raw[Math.max(0, k - 1)], raw[Math.min(M - 1, k + 1)])
    // sidePoints runs from a's first corner, which is b's first corner too, and so S's p0.
    const dens = density(s, D.t) || density(s, S.t)
    if (!(dens > 0)) continue
    const reach = band / dens
    used++
    // Walk the other side's part out from the seam while it is within reach.
    const stack = [D.t]
    seen[D.t] = ei
    const P = [0, 0, 0]
    const Q = [0, 0, 0]
    const segDist = (p: number[]): number => {
      const a = Math.max(0, Math.min(L, (p[0] - p0[0]) * u[0] + (p[1] - p0[1]) * u[1] + (p[2] - p0[2]) * u[2]))
      return Math.hypot(p[0] - p0[0] - a * u[0], p[1] - p0[1] - a * u[1], p[2] - p0[2] - a * u[2])
    }
    while (stack.length) {
      const t = stack.pop()!
      const c0 = corner3(s, t, 0)
      const c1 = corner3(s, t, 1)
      const c2 = corner3(s, t, 2)
      raster(s, t, w, h, (i, l0, l1, l2) => {
        for (let k = 0; k < 3; k++) P[k] = l0 * c0[k] + l1 * c1[k] + l2 * c2[k]
        const rel = [P[0] - p0[0], P[1] - p0[1], P[2] - p0[2]]
        // Only the other side of the seam (a part that wraps round could reach the kept side too).
        if (rel[0] * wD[0] + rel[1] * wD[1] + rel[2] * wD[2] < -reach * 1e-3) return
        const dpx = segDist(P) * dens
        if (dpx >= band || dpx >= best[i]) return
        const along = rel[0] * u[0] + rel[1] * u[1] + rel[2] * u[2]
        // The kept side's paint at the same point along the seam, carried straight across.
        const a = Math.max(0, Math.min(L, along))
        for (let k = 0; k < 3; k++) Q[k] = p0[k] + a * u[k]
        const e2 = suv(Q)
        if (!e2) return
        const at: [number, number] = [e2[0] + ins.dx * pin, e2[1] + ins.dy * pin]
        // Past the ends of this edge the next edge of the seam takes over.
        if ((along < 0 ? -along : along - L) * dens > 2) return
        const f = Math.max(0, Math.min(1, along / L)) * M - 0.5
        const f0 = Math.max(0, Math.min(M - 1, Math.floor(f)))
        const f1 = Math.min(M - 1, f0 + 1)
        const ft = Math.max(0, Math.min(1, f - f0))
        const here = differs[f0] * (1 - ft) + differs[f1] * ft
        if (here <= 0) return
        best[i] = dpx
        src[i] = pack(at[0], at[1])
        // Full strength over the first half of the band (a logo cut by the seam is carried over
        // whole), then a fade into the side's own paint.
        const k = Math.max(0, dpx / band - 0.5) * 2
        weight[i] = Math.max(1, Math.round(255 * here * (1 - k * k * (3 - 2 * k))))
      })
      for (let q = seams.adjStart[t]; q < seams.adjStart[t + 1]; q++) {
        const nb = seams.adj[q]
        if (seen[nb] === ei || seams.island[nb] !== islD) continue
        seen[nb] = ei
        // Near enough: a corner within reach plus the triangle's own size.
        const n0 = corner3(s, nb, 0)
        const n1 = corner3(s, nb, 1)
        const n2 = corner3(s, nb, 2)
        const span = Math.max(dist(n0, n1), dist(n1, n2), dist(n2, n0))
        if (Math.min(segDist(n0), segDist(n1), segDist(n2)) <= reach + span) stack.push(nb)
      }
    }
  }
  let pixels = 0
  let x0 = w
  let y0 = h
  let x1 = -1
  let y1 = -1
  for (let i = 0; i < weight.length; i++) {
    if (!weight[i]) continue
    pixels++
    const x = i % w
    const y = (i - x) / w
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    if (y > y1) y1 = y
  }
  return { w, h, src, weight, pixels, edges: used, bounds: x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 } }
}

/** The fix as a layer: the read colors over the band, cropped to what it touches. */
export function healLayer(map: HealMap, img: Pixels): { data: Uint8ClampedArray<ArrayBuffer>; x: number; y: number; w: number; h: number } | null {
  const b = map.bounds
  if (!b) return null
  const out = new Uint8ClampedArray(b.w * b.h * 4)
  const c = [0, 0, 0, 0]
  for (let y = b.y; y < b.y + b.h; y++)
    for (let x = b.x; x < b.x + b.w; x++) {
      const i = y * map.w + x
      const k = map.weight[i]
      if (!k) continue
      const p = map.src[i]
      sample(img, (p & 0xffff) / F + 0.5, (p >>> 16) / F + 0.5, c)
      if (c[3] <= 0) continue
      const o = ((y - b.y) * b.w + (x - b.x)) * 4
      const a = c[3] / 255
      out[o] = c[0] / a
      out[o + 1] = c[1] / a
      out[o + 2] = c[2] / a
      out[o + 3] = (c[3] * k) / 255
    }
  return { data: out, x: b.x, y: b.y, w: b.w, h: b.h }
}

// ---------------------------------------------------------------- the overlay

/**
 * Ribbons along the seams for the 3D view, model space: two triangles per edge, lifted off the
 * surface so they are not hidden in it. Broken edges in red; the rest (when asked) in a pale blue.
 */
export function seamRibbons(s: SeamSurface, seams: Seams, report: SeamReport, opts: { all?: boolean; width?: number; lift?: number; focus?: number | null } = {}): { position: Float32Array; color: Float32Array } {
  const width = (opts.width ?? 0.0035) * seams.size
  const lift = (opts.lift ?? 0.0012) * seams.size
  const brokenSeams = new Set(report.broken.map((x) => x.id))
  const pos: number[] = []
  const col: number[] = []
  const red = [1, 0.16, 0.12]
  const amber = [1, 0.78, 0.1]
  const blue = [0.45, 0.75, 1]
  for (let i = 0; i < seams.edges.length; i++) {
    const e = seams.edges[i]
    const isBad = report.bad[i] === 1 && brokenSeams.has(e.seam)
    if (!isBad && !opts.all) continue
    const c = isBad ? (opts.focus === e.seam ? amber : red) : blue
    const p0 = corner3(s, e.a, e.a0)
    const p1 = corner3(s, e.a, e.a1)
    const nAt = (ja: number, jb: number): number[] => {
      const v = [0, 1, 2].map((k) => s.nrm[e.a * 9 + ja * 3 + k] + s.nrm[e.b * 9 + jb * 3 + k])
      const l = Math.hypot(v[0], v[1], v[2]) || 1
      return v.map((x) => x / l)
    }
    const n0 = nAt(e.a0, e.b0)
    const n1 = nAt(e.a1, e.b1)
    const d = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]]
    const side = (n: number[]): number[] => {
      const x = [d[1] * n[2] - d[2] * n[1], d[2] * n[0] - d[0] * n[2], d[0] * n[1] - d[1] * n[0]]
      const l = Math.hypot(x[0], x[1], x[2]) || 1
      return x.map((v) => (v / l) * (width / 2))
    }
    const s0 = side(n0)
    const s1 = side(n1)
    const q = (p: number[], n: number[], sd: number[], k: number): number[] => [0, 1, 2].map((j) => p[j] + n[j] * lift + sd[j] * k)
    const A = q(p0, n0, s0, -1)
    const B = q(p0, n0, s0, 1)
    const C = q(p1, n1, s1, 1)
    const D = q(p1, n1, s1, -1)
    pos.push(...A, ...B, ...C, ...A, ...C, ...D)
    for (let k = 0; k < 6; k++) col.push(...c)
  }
  return { position: new Float32Array(pos), color: new Float32Array(col) }
}
