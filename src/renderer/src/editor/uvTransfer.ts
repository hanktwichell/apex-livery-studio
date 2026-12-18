import * as THREE from 'three'
import { MeshBVH, INTERSECTED, NOT_INTERSECTED } from 'three-mesh-bvh'

// Moving a livery onto a template whose UV layout was redrawn, through the 3D car: each pixel
// of the new layout is a point on the new car; the same point on the old car has a place in
// the old layout, and the paint there is what the new pixel gets. Parts that only moved, turned,
// shrank or were cut differently all land where they were on the car. Works for any two models
// with livery UVs (LMU, iRacing, ACC), as long as they are the same car in the same place.

/** A model's livery triangles: model-space corners and normals, and UVs in document pixels. */
export interface TriSurface {
  count: number
  /** 9 per triangle. */
  pos: Float32Array
  /** 9 per triangle. */
  nrm: Float32Array
  /** 6 per triangle, in document pixels. */
  uv: Float32Array
}

/** What a pixel of the new layout takes: a packed place in the old layout, or one of these. */
export const KEEP = 0xffffffff
export const CLEAR = 0xfffffffe

/** How each pixel of the new layout was found, for the preview. */
export const PixelKind = {
  /** Not on the new car: kept, or cleared where the old car's parts were. */
  None: 0,
  /** The same triangle on both cars. */
  Exact: 1,
  /** The nearest point of the old car. */
  Nearest: 2,
  /** No part of the old car near enough: left clear. */
  Unmatched: 3,
  /** Bleed around a new part, copied from its edge. */
  Bleed: 4
} as const

export interface Transfer {
  w: number
  h: number
  /** Size of the old layout the packed places point into (the same as w x h for a template update). */
  sw: number
  sh: number
  /** Fraction bits of the packed coordinates. */
  frac: number
  /** Per new pixel: x | y << 16 in 1/2^frac pixels, KEEP or CLEAR. */
  src: Uint32Array
  kind: Uint8Array
  stats: { pixels: number; exact: number; nearest: number; unmatched: number }
}

export interface TransferOptions {
  /** Paint this far outside each new part is filled from its edge. */
  bleed?: number
  /** Farthest the two cars may differ at a point, as a share of the car's length. */
  reach?: number
  onProgress?: (done: number) => void
  /** Called now and then so a long run can hand the thread back. */
  pause?: () => Promise<void>
  /** Size of the old layout, when it differs from the new one (another car or sim). */
  srcW?: number
  srcH?: number
  /** Nothing of the old layout stays where it was: every pixel off the new car is cleared (another car). */
  clearRest?: boolean
}

const BLEED = 8
const REACH = 0.04
/** Corners, middle and edge midpoints of a triangle, as barycentric weights. */
const PROBES: [number, number, number][] = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
  [1 / 3, 1 / 3, 1 / 3],
  [0.5, 0.5, 0],
  [0, 0.5, 0.5],
  [0.5, 0, 0.5]
]
/** How far (pixels) a probe may land from where the corners put it for the triangle to be mapped as a whole. */
const AFFINE_TOL = 0.6

// ---------------------------------------------------------------- geometry helpers

function boundsOf(s: TriSurface): THREE.Box3 {
  const b = new THREE.Box3()
  const v = new THREE.Vector3()
  for (let i = 0; i < s.count * 3; i++) b.expandByPoint(v.set(s.pos[i * 3], s.pos[i * 3 + 1], s.pos[i * 3 + 2]))
  return b
}

function faceNormal(s: TriSurface, t: number, out: THREE.Vector3): THREE.Vector3 {
  const k = t * 9
  out.set(s.nrm[k] + s.nrm[k + 3] + s.nrm[k + 6], s.nrm[k + 1] + s.nrm[k + 4] + s.nrm[k + 7], s.nrm[k + 2] + s.nrm[k + 5] + s.nrm[k + 8])
  const l = out.length()
  return l > 1e-9 ? out.multiplyScalar(1 / l) : out.set(0, 0, 0)
}

/** A search tree over a surface's triangles; triangle i of the tree is surface triangle tri(i). */
class SurfaceTree {
  readonly bvh: MeshBVH
  private readonly index: ArrayLike<number>
  readonly normals: Float32Array
  readonly s: TriSurface

  constructor(s: TriSurface) {
    this.s = s
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(s.pos.slice(0, s.count * 9), 3))
    this.bvh = new MeshBVH(g)
    this.index = g.index!.array
    this.normals = new Float32Array(s.count * 3)
    const n = new THREE.Vector3()
    for (let t = 0; t < s.count; t++) {
      faceNormal(s, t, n)
      this.normals.set([n.x, n.y, n.z], t * 3)
    }
  }

  tri(i: number): number {
    return Math.floor(this.index[i * 3] / 3)
  }

  /**
   * The nearest point of the surface to p on a face turned within about 70° of n, closer than
   * `max`. `hint` is a triangle to try first (the last answer nearby), which makes the search
   * start with a small radius.
   */
  nearest(p: THREE.Vector3, n: THREE.Vector3 | null, max: number, hint: number, out: { tri: number; point: THREE.Vector3; d: number }): boolean {
    let best = max
    let bestTri = -1
    const tmp = new THREE.Vector3()
    const tri = new THREE.Triangle()
    const N = this.normals
    const pos = this.s.pos
    const facing = (t: number): boolean => !n || N[t * 3] * n.x + N[t * 3 + 1] * n.y + N[t * 3 + 2] * n.z > 0.35
    if (hint >= 0 && facing(hint)) {
      const k = hint * 9
      tri.a.set(pos[k], pos[k + 1], pos[k + 2])
      tri.b.set(pos[k + 3], pos[k + 4], pos[k + 5])
      tri.c.set(pos[k + 6], pos[k + 7], pos[k + 8])
      tri.closestPointToPoint(p, tmp)
      const d = tmp.distanceTo(p)
      if (d < best) {
        best = d
        bestTri = hint
        out.point.copy(tmp)
      }
    }
    this.bvh.shapecast({
      boundsTraverseOrder: (box) => box.distanceToPoint(p),
      intersectsBounds: (_box, _leaf, score) => (score !== undefined && score < best ? INTERSECTED : NOT_INTERSECTED),
      intersectsTriangle: (triangle, i) => {
        const t = this.tri(i)
        if (t === bestTri || !facing(t)) return false
        triangle.closestPointToPoint(p, tmp)
        const d = tmp.distanceTo(p)
        if (d < best) {
          best = d
          bestTri = t
          out.point.copy(tmp)
        }
        return false
      }
    })
    if (bestTri < 0) return false
    out.tri = bestTri
    out.d = best
    return true
  }
}

/** UV (document pixels) of a model-space point on triangle t. */
function uvAt(s: TriSurface, t: number, p: THREE.Vector3, bary: THREE.Vector3, tri: THREE.Triangle): [number, number] {
  const k = t * 9
  tri.a.set(s.pos[k], s.pos[k + 1], s.pos[k + 2])
  tri.b.set(s.pos[k + 3], s.pos[k + 4], s.pos[k + 5])
  tri.c.set(s.pos[k + 6], s.pos[k + 7], s.pos[k + 8])
  if (!tri.getBarycoord(p, bary)) bary.set(1 / 3, 1 / 3, 1 / 3)
  const u = s.uv
  const o = t * 6
  return [bary.x * u[o] + bary.y * u[o + 2] + bary.z * u[o + 4], bary.x * u[o + 1] + bary.y * u[o + 3] + bary.z * u[o + 5]]
}

/** Calls fn for each pixel center inside a UV triangle, with its barycentric weights. */
function rasterTri(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, w: number, h: number, fn: (i: number, l0: number, l1: number, l2: number) => void): void {
  const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
  if (Math.abs(area) < 1e-9) return
  const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx)))
  const x1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx, cx)))
  const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy)))
  const y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by, cy)))
  const inv = 1 / area
  const eps = -1e-6
  for (let y = y0; y <= y1; y++) {
    const py = y + 0.5
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5
      const l0 = ((bx - px) * (cy - py) - (by - py) * (cx - px)) * inv
      const l1 = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) * inv
      const l2 = 1 - l0 - l1
      if (l0 < eps || l1 < eps || l2 < eps) continue
      fn(y * w + x, l0, l1, l2)
    }
  }
}

function vertexKey(s: TriSurface, t: number, j: number, q: number): string {
  const k = t * 9 + j * 3
  return `${Math.round(s.pos[k] / q)},${Math.round(s.pos[k + 1] / q)},${Math.round(s.pos[k + 2] / q)}`
}

/** Old triangles by their corners, so a triangle both cars share is found without a search. */
function triangleIndex(s: TriSurface, q: number): Map<string, number> {
  const map = new Map<string, number>()
  for (let t = 0; t < s.count; t++) {
    const key = [0, 1, 2].map((j) => vertexKey(s, t, j, q)).sort().join('|')
    if (!map.has(key)) map.set(key, t)
  }
  return map
}

/** Grows the set pixels outward ring by ring, each new pixel taking a neighbor's value. */
function grow(w: number, h: number, set: (i: number) => boolean, take: (i: number, from: number) => void, rings: number): void {
  let front: number[] = []
  const n = w * h
  const on = new Uint8Array(n)
  for (let i = 0; i < n; i++) if (set(i)) on[i] = 1
  for (let i = 0; i < n; i++) {
    if (!on[i]) continue
    const x = i % w
    if ((x > 0 && !on[i - 1]) || (x < w - 1 && !on[i + 1]) || (i >= w && !on[i - w]) || (i + w < n && !on[i + w])) front.push(i)
  }
  for (let r = 0; r < rings && front.length; r++) {
    const next: number[] = []
    for (const i of front) {
      const x = i % w
      const visit = (j: number): void => {
        if (on[j]) return
        on[j] = 2
        take(j, i)
        next.push(j)
      }
      if (x > 0) visit(i - 1)
      if (x < w - 1) visit(i + 1)
      if (i >= w) visit(i - w)
      if (i + w < n) visit(i + w)
    }
    for (const j of next) on[j] = 1
    front = next
  }
}

// ---------------------------------------------------------------- lining the cars up

/** Copies a surface with its corners and normals moved by m. */
export function transformSurface(s: TriSurface, m: THREE.Matrix4): TriSurface {
  const pos = s.pos.slice(0, s.count * 9)
  const nrm = s.nrm.slice(0, s.count * 9)
  const v = new THREE.Vector3()
  const nm = new THREE.Matrix3().getNormalMatrix(m)
  for (let i = 0; i < s.count * 3; i++) {
    v.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]).applyMatrix4(m)
    pos.set([v.x, v.y, v.z], i * 3)
    v.set(nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]).applyMatrix3(nm).normalize()
    nrm.set([v.x, v.y, v.z], i * 3)
  }
  return { count: s.count, pos, nrm, uv: s.uv }
}

/**
 * Where the new car sits in the old car's space. Models from one game share a space and are left
 * as they are; a model exported in other units, turned, or moved is lined up by trying a few
 * placements and keeping the one whose surface lies closest to the old car.
 */
export function alignment(oldS: TriSurface, newS: TriSurface, tree?: SurfaceTreeHandle): { matrix: THREE.Matrix4; error: number } {
  const t = (tree as SurfaceTree | undefined) ?? new SurfaceTree(oldS)
  const ob = boundsOf(oldS)
  const nb = boundsOf(newS)
  const od = ob.getSize(new THREE.Vector3()).length() || 1
  const nd = nb.getSize(new THREE.Vector3()).length() || 1
  // Units: the power of ten that brings the two sizes closest.
  const unit = Math.pow(10, Math.round(Math.log10(od / nd)))
  const samples: THREE.Vector3[] = []
  const step = Math.max(1, Math.floor(newS.count / 600))
  for (let i = 0; i < newS.count; i += step) {
    const k = i * 9
    samples.push(new THREE.Vector3((newS.pos[k] + newS.pos[k + 3] + newS.pos[k + 6]) / 3, (newS.pos[k + 1] + newS.pos[k + 4] + newS.pos[k + 7]) / 3, (newS.pos[k + 2] + newS.pos[k + 5] + newS.pos[k + 8]) / 3))
  }
  const hit = { tri: -1, point: new THREE.Vector3(), d: 0 }
  const score = (m: THREE.Matrix4): number => {
    const ds: number[] = []
    const p = new THREE.Vector3()
    for (const s of samples) {
      p.copy(s).applyMatrix4(m)
      ds.push(t.nearest(p, null, od, -1, hit) ? hit.d : od)
    }
    ds.sort((a, b) => a - b)
    return ds[Math.floor(ds.length / 2)] / od
  }
  const identity = new THREE.Matrix4()
  const base = score(identity)
  if (base < 0.002) return { matrix: identity, error: base }
  let best = { matrix: identity, error: base }
  const oc = ob.getCenter(new THREE.Vector3())
  for (let q = 0; q < 4; q++) {
    const m = new THREE.Matrix4().makeRotationY((q * Math.PI) / 2).multiply(new THREE.Matrix4().makeScale(unit, unit, unit))
    const c = nb.getCenter(new THREE.Vector3()).applyMatrix4(m)
    m.premultiply(new THREE.Matrix4().makeTranslation(oc.x - c.x, oc.y - c.y, oc.z - c.z))
    const e = score(m)
    if (e < best.error * 0.8) best = { matrix: m, error: e }
  }
  return best
}

/** The 24 turns that take axes to axes without mirroring. */
function axisTurns(): THREE.Matrix4[] {
  const out: THREE.Matrix4[] = []
  const axes = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)]
  for (let a = 0; a < 3; a++)
    for (const sa of [1, -1])
      for (let b = 0; b < 3; b++) {
        if (b === a) continue
        for (const sb of [1, -1]) {
          const x = axes[a].clone().multiplyScalar(sa)
          const y = axes[b].clone().multiplyScalar(sb)
          const z = new THREE.Vector3().crossVectors(x, y)
          out.push(new THREE.Matrix4().makeBasis(x, y, z))
        }
      }
  return out
}

/**
 * Where another car sits over the old one: turned so its length, width and height lie along the
 * old car's (any of the 24 turns, for models from other games that stand on another axis or face
 * the other way), then stretched along each axis to the old car's size. A mirror is never used, so
 * the left side stays the left side and lettering keeps reading the right way. The fit is the median
 * distance from the new surface to the old one, as a share of the old car's size.
 */
export function fitCars(oldS: TriSurface, newS: TriSurface, tree?: SurfaceTreeHandle): { matrix: THREE.Matrix4; error: number } {
  const t = (tree as SurfaceTree | undefined) ?? new SurfaceTree(oldS)
  const ob = boundsOf(oldS)
  const nb = boundsOf(newS)
  const osz = ob.getSize(new THREE.Vector3())
  const od = osz.length() || 1
  const oc = ob.getCenter(new THREE.Vector3())
  const nc = nb.getCenter(new THREE.Vector3())
  const nsz = nb.getSize(new THREE.Vector3())
  const samples: { p: THREE.Vector3; n: THREE.Vector3 }[] = []
  const step = Math.max(1, Math.floor(newS.count / 800))
  const fn = new THREE.Vector3()
  for (let i = 0; i < newS.count; i += step) {
    const k = i * 9
    faceNormal(newS, i, fn)
    if (fn.lengthSq() === 0) continue
    samples.push({ p: new THREE.Vector3((newS.pos[k] + newS.pos[k + 3] + newS.pos[k + 6]) / 3, (newS.pos[k + 1] + newS.pos[k + 4] + newS.pos[k + 7]) / 3, (newS.pos[k + 2] + newS.pos[k + 5] + newS.pos[k + 8]) / 3), n: fn.clone() })
  }
  const hit = { tri: -1, point: new THREE.Vector3(), d: 0 }
  const score = (m: THREE.Matrix4): number => {
    const nm = new THREE.Matrix3().getNormalMatrix(m)
    const p = new THREE.Vector3()
    const n = new THREE.Vector3()
    const ds: number[] = []
    for (const s of samples) {
      p.copy(s.p).applyMatrix4(m)
      n.copy(s.n).applyMatrix3(nm).normalize()
      // A face meets a face turned the same way: a car facing backwards puts its sides' outsides on the old car's insides.
      ds.push(t.nearest(p, n, od, -1, hit) ? hit.d : od)
    }
    ds.sort((a, b) => a - b)
    return ds[Math.floor(ds.length / 2)] / od
  }
  let best = { matrix: new THREE.Matrix4(), error: Infinity }
  for (const r of axisTurns()) {
    // The new car's size along each of the old car's axes once turned.
    const turned = nsz.clone().applyMatrix4(new THREE.Matrix4().extractRotation(r))
    const sx = osz.x / Math.max(1e-9, Math.abs(turned.x))
    const sy = osz.y / Math.max(1e-9, Math.abs(turned.y))
    const sz = osz.z / Math.max(1e-9, Math.abs(turned.z))
    // Skip turns that would stretch the car out of shape (height onto length and so on).
    const ks = [sx, sy, sz].sort((a, b) => a - b)
    if (ks[2] / ks[0] > 2.5) continue
    const m = new THREE.Matrix4().makeTranslation(-nc.x, -nc.y, -nc.z)
    m.premultiply(r)
    m.premultiply(new THREE.Matrix4().makeScale(sx, sy, sz))
    m.premultiply(new THREE.Matrix4().makeTranslation(oc.x, oc.y, oc.z))
    const e = score(m)
    if (e < best.error) best = { matrix: m, error: e }
  }
  return best
}

/** How many layout pixels a unit of car surface covers, the new car's over the old car's. */
export function texelRatio(oldS: TriSurface, newS: TriSurface): number {
  const density = (s: TriSurface): number => {
    let a3 = 0
    let a2 = 0
    const e1 = new THREE.Vector3()
    const e2 = new THREE.Vector3()
    for (let t = 0; t < s.count; t++) {
      const k = t * 9
      const o = t * 6
      e1.set(s.pos[k + 3] - s.pos[k], s.pos[k + 4] - s.pos[k + 1], s.pos[k + 5] - s.pos[k + 2])
      e2.set(s.pos[k + 6] - s.pos[k], s.pos[k + 7] - s.pos[k + 1], s.pos[k + 8] - s.pos[k + 2])
      a3 += e1.cross(e2).length() / 2
      a2 += Math.abs((s.uv[o + 2] - s.uv[o]) * (s.uv[o + 5] - s.uv[o + 1]) - (s.uv[o + 4] - s.uv[o]) * (s.uv[o + 3] - s.uv[o + 1])) / 2
    }
    return a3 > 0 ? Math.sqrt(a2 / a3) : 1
  }
  const r = density(newS) / density(oldS)
  return Number.isFinite(r) && r > 0 ? r : 1
}

/** An opaque handle to a prepared surface, so one tree serves several calls. */
export type SurfaceTreeHandle = object

export function surfaceTree(s: TriSurface): SurfaceTreeHandle {
  return new SurfaceTree(s)
}

// ---------------------------------------------------------------- the transfer

/**
 * Where each pixel of the new layout takes its paint from in the old layout. Both surfaces must
 * be in the same space (see alignment) and their UVs in pixels of a w x h document.
 */
export async function buildTransfer(oldS: TriSurface, newS: TriSurface, w: number, h: number, opts: TransferOptions = {}, oldTree?: SurfaceTreeHandle): Promise<Transfer> {
  const bleed = opts.bleed ?? BLEED
  const tree = (oldTree as SurfaceTree | undefined) ?? new SurfaceTree(oldS)
  const ob = boundsOf(oldS)
  const size = ob.getSize(new THREE.Vector3())
  const length = Math.max(size.x, size.y, size.z) || 1
  const reach = (opts.reach ?? REACH) * length
  const q = length * 2e-5
  const shared = triangleIndex(oldS, q)

  const sw = opts.srcW ?? w
  const sh = opts.srcH ?? h
  const frac = Math.max(0, Math.min(8, 16 - Math.ceil(Math.log2(Math.max(w, h, sw, sh, 2)))))
  const F = 1 << frac
  const maxX = (sw - 1) * F
  const maxY = (sh - 1) * F
  const pack = (x: number, y: number): number => {
    const px = Math.max(0, Math.min(maxX, Math.round((x - 0.5) * F)))
    const py = Math.max(0, Math.min(maxY, Math.round((y - 0.5) * F)))
    return (px | (py << 16)) >>> 0
  }
  const src = new Uint32Array(w * h).fill(KEEP)
  const kind = new Uint8Array(w * h)
  const stats = { pixels: 0, exact: 0, nearest: 0, unmatched: 0 }

  const p = new THREE.Vector3()
  const n = new THREE.Vector3()
  const bary = new THREE.Vector3()
  const tri = new THREE.Triangle()
  const hit = { tri: -1, point: new THREE.Vector3(), d: 0 }
  const U = newS.uv
  const P = newS.pos
  const OU = oldS.uv
  let hint = -1
  const chunk = 400
  for (let t = 0; t < newS.count; t++) {
    if (t % chunk === 0) {
      opts.onProgress?.(t / newS.count)
      if (opts.pause) await opts.pause()
    }
    const o = t * 6
    const k = t * 9
    faceNormal(newS, t, n)
    const facing = n.lengthSq() > 0 ? n : null
    // The same triangle on the old car: its corners say where each corner went.
    const keys = [0, 1, 2].map((j) => vertexKey(newS, t, j, q))
    const same = shared.get([...keys].sort().join('|'))
    let perm: number[] | null = null
    if (same !== undefined) {
      const ok = [0, 1, 2].map((j) => vertexKey(oldS, same, j, q))
      perm = keys.map((key) => ok.indexOf(key))
      if (perm.some((j) => j < 0) || new Set(perm).size < 3) perm = null
    }
    // Corners in the old layout: from the shared triangle, or found on the old car when the
    // triangle's middle and edge midpoints land where the corners predict (no seam inside).
    let corners: number[] | null = null
    let cornerKind: number = PixelKind.Exact
    if (perm && same !== undefined) {
      const so = same * 6
      corners = perm.flatMap((j) => [OU[so + j * 2], OU[so + j * 2 + 1]])
    } else {
      const got: number[] = []
      for (const [b0, b1, b2] of PROBES) {
        p.set(b0 * P[k] + b1 * P[k + 3] + b2 * P[k + 6], b0 * P[k + 1] + b1 * P[k + 4] + b2 * P[k + 7], b0 * P[k + 2] + b1 * P[k + 5] + b2 * P[k + 8])
        if (!tree.nearest(p, facing, reach, hint, hit)) break
        hint = hit.tri
        got.push(...uvAt(oldS, hit.tri, hit.point, bary, tri))
      }
      if (got.length === PROBES.length * 2) {
        let ok = true
        for (let m = 3; m < PROBES.length && ok; m++) {
          const [b0, b1, b2] = PROBES[m]
          const ex = b0 * got[0] + b1 * got[2] + b2 * got[4]
          const ey = b0 * got[1] + b1 * got[3] + b2 * got[5]
          if (Math.abs(ex - got[m * 2]) > AFFINE_TOL || Math.abs(ey - got[m * 2 + 1]) > AFFINE_TOL) ok = false
        }
        if (ok) {
          corners = got.slice(0, 6)
          cornerKind = PixelKind.Nearest
        }
      }
    }
    rasterTri(U[o], U[o + 1], U[o + 2], U[o + 3], U[o + 4], U[o + 5], w, h, (i, l0, l1, l2) => {
      if (kind[i]) return
      stats.pixels++
      if (corners) {
        src[i] = pack(l0 * corners[0] + l1 * corners[2] + l2 * corners[4], l0 * corners[1] + l1 * corners[3] + l2 * corners[5])
        kind[i] = cornerKind
        if (cornerKind === PixelKind.Exact) stats.exact++
        else stats.nearest++
        return
      }
      p.set(l0 * P[k] + l1 * P[k + 3] + l2 * P[k + 6], l0 * P[k + 1] + l1 * P[k + 4] + l2 * P[k + 7], l0 * P[k + 2] + l1 * P[k + 5] + l2 * P[k + 8])
      if (tree.nearest(p, facing, reach, hint, hit) || (facing && tree.nearest(p, null, reach * 0.25, hint, hit))) {
        hint = hit.tri
        const [x, y] = uvAt(oldS, hit.tri, hit.point, bary, tri)
        src[i] = pack(x, y)
        kind[i] = PixelKind.Nearest
        stats.nearest++
      } else {
        src[i] = CLEAR
        kind[i] = PixelKind.Unmatched
        stats.unmatched++
      }
    })
  }
  opts.onProgress?.(1)
  // Bleed: the edge of each new part carried outward, as painters leave it.
  grow(
    w,
    h,
    (i) => kind[i] !== PixelKind.None,
    (i, from) => {
      src[i] = src[from]
      kind[i] = PixelKind.Bleed
    },
    bleed
  )
  if (opts.clearRest) {
    for (let i = 0; i < src.length; i++) if (kind[i] === PixelKind.None) src[i] = CLEAR
    return { w, h, sw, sh, frac, src, kind, stats }
  }
  // Old paint where the new layout has no part is left behind on nothing: cleared.
  const old = new Uint8Array(w * h)
  for (let t = 0; t < oldS.count; t++) {
    const o = t * 6
    rasterTri(OU[o], OU[o + 1], OU[o + 2], OU[o + 3], OU[o + 4], OU[o + 5], w, h, (i) => (old[i] = 1))
  }
  grow(w, h, (i) => old[i] === 1, (i) => (old[i] = 1), bleed)
  for (let i = 0; i < src.length; i++) if (kind[i] === PixelKind.None && old[i]) src[i] = CLEAR
  return { w, h, sw, sh, frac, src, kind, stats }
}

/** Pixels of a layer: RGBA (not premultiplied), lw x lh, placed at (lx, ly) in the document. */
export interface LayerPixels {
  data: Uint8ClampedArray
  x: number
  y: number
  w: number
  h: number
}

/**
 * A layer's pixels moved to the new layout, cropped to what is left, or null when nothing is.
 * Sampled between pixels, weighted by alpha so edges keep their color. Outside the layer's own
 * rectangle it reads as `outside` (0 for clear; 255 white for a mask that shows by default).
 */
export function transferLayer(t: Transfer, p: LayerPixels, outside = 0): LayerPixels | null {
  const { w, h, src, frac } = t
  const F = 1 << frac
  const inRect = (x: number, y: number): boolean => x >= p.x && y >= p.y && x < p.x + p.w && y < p.y + p.h
  // Which new pixels can end up with something: kept ones inside the layer, or ones that read
  // from inside it (anything reads `outside` elsewhere).
  let x0 = w
  let y0 = h
  let x1 = -1
  let y1 = -1
  const any = outside > 0
  for (let y = 0; y < h; y++) {
    const row = y * w
    for (let x = 0; x < w; x++) {
      const s = src[row + x]
      let hit: boolean
      if (s === KEEP) hit = any || inRect(x, y)
      else if (s === CLEAR) hit = false
      else {
        const sx = (s & 0xffff) / F
        const sy = (s >>> 16) / F
        hit = any || (sx > p.x - 1 && sy > p.y - 1 && sx < p.x + p.w && sy < p.y + p.h)
      }
      if (!hit) continue
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
    }
  }
  if (x1 < 0) return null
  const ow = x1 - x0 + 1
  const oh = y1 - y0 + 1
  const out = new Uint8ClampedArray(ow * oh * 4)
  const d = p.data
  // A sample of the layer at a document pixel, or the outside value.
  const at = (x: number, y: number): number => (inRect(x, y) ? ((y - p.y) * p.w + (x - p.x)) * 4 : -1)
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const s = src[y * w + x]
      const o = ((y - y0) * ow + (x - x0)) * 4
      if (s === CLEAR) continue
      if (s === KEEP) {
        const j = at(x, y)
        if (j < 0) {
          out[o] = out[o + 1] = out[o + 2] = out[o + 3] = outside
        } else {
          out[o] = d[j]
          out[o + 1] = d[j + 1]
          out[o + 2] = d[j + 2]
          out[o + 3] = d[j + 3]
        }
        continue
      }
      const fx = (s & 0xffff) / F
      const fy = (s >>> 16) / F
      const sx0 = Math.floor(fx)
      const sy0 = Math.floor(fy)
      const ax = fx - sx0
      const ay = fy - sy0
      const sx1 = Math.min((t.sw ?? w) - 1, sx0 + 1)
      const sy1 = Math.min((t.sh ?? h) - 1, sy0 + 1)
      let r = 0
      let g = 0
      let b = 0
      let a = 0
      const add = (sx: number, sy: number, k: number): void => {
        if (k <= 0) return
        const j = at(sx, sy)
        const al = (j < 0 ? outside : d[j + 3]) * k
        if (al <= 0) return
        r += (j < 0 ? outside : d[j]) * al
        g += (j < 0 ? outside : d[j + 1]) * al
        b += (j < 0 ? outside : d[j + 2]) * al
        a += al
      }
      add(sx0, sy0, (1 - ax) * (1 - ay))
      add(sx1, sy0, ax * (1 - ay))
      add(sx0, sy1, (1 - ax) * ay)
      add(sx1, sy1, ax * ay)
      if (a <= 0) continue
      out[o] = r / a
      out[o + 1] = g / a
      out[o + 2] = b / a
      out[o + 3] = a
    }
  }
  return { data: out, x: x0, y: y0, w: ow, h: oh }
}

/** A full-size layer's pixels (old layout size) moved to the new layout, full size. */
export function transferPixels(t: Transfer, data: Uint8ClampedArray): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(t.w * t.h * 4)
  const r = transferLayer(t, { data, x: 0, y: 0, w: t.sw ?? t.w, h: t.sh ?? t.h })
  if (!r) return out
  for (let y = 0; y < r.h; y++) out.set(r.data.subarray(y * r.w * 4, (y + 1) * r.w * 4), ((r.y + y) * t.w + r.x) * 4)
  return out
}

/** The box of pixels the transfer changes, or null when it changes none. */
export function transferBounds(t: Transfer): { x: number; y: number; w: number; h: number } | null {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -1
  let y1 = -1
  const { w, src } = t
  for (let i = 0; i < src.length; i++) {
    if (src[i] === KEEP) continue
    const x = i % w
    const y = (i - x) / w
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    if (y > y1) y1 = y
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
}

// ---------------------------------------------------------------- single points (logos)

/** Triangles of a surface by UV, for finding the triangle under a document point. */
export class UvLookup {
  private readonly cell: number
  private readonly cols: number
  private readonly rows: number
  private readonly cells: Map<number, number[]> = new Map()
  readonly s: TriSurface

  constructor(s: TriSurface, w: number, h: number) {
    this.s = s
    this.cell = 32
    this.cols = Math.ceil(w / this.cell)
    this.rows = Math.ceil(h / this.cell)
    const u = s.uv
    for (let t = 0; t < s.count; t++) {
      const o = t * 6
      const c0 = Math.max(0, Math.floor(Math.min(u[o], u[o + 2], u[o + 4]) / this.cell))
      const c1 = Math.min(this.cols - 1, Math.floor(Math.max(u[o], u[o + 2], u[o + 4]) / this.cell))
      const r0 = Math.max(0, Math.floor(Math.min(u[o + 1], u[o + 3], u[o + 5]) / this.cell))
      const r1 = Math.min(this.rows - 1, Math.floor(Math.max(u[o + 1], u[o + 3], u[o + 5]) / this.cell))
      for (let r = r0; r <= r1; r++)
        for (let c = c0; c <= c1; c++) {
          const key = r * this.cols + c
          let list = this.cells.get(key)
          if (!list) this.cells.set(key, (list = []))
          list.push(t)
        }
    }
  }

  /** The model-space point and normal under a document point, within `reach` pixels of a triangle. */
  at(x: number, y: number, reach = 12): { point: THREE.Vector3; normal: THREE.Vector3 } | null {
    const u = this.s.uv
    let best = -1
    let bestD = reach
    let bl = [0, 0, 0]
    const c0 = Math.max(0, Math.floor((x - reach) / this.cell))
    const c1 = Math.min(this.cols - 1, Math.floor((x + reach) / this.cell))
    const r0 = Math.max(0, Math.floor((y - reach) / this.cell))
    const r1 = Math.min(this.rows - 1, Math.floor((y + reach) / this.cell))
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++)
        for (const t of this.cells.get(r * this.cols + c) ?? []) {
          const o = t * 6
          const ax = u[o]
          const ay = u[o + 1]
          const bx = u[o + 2]
          const by = u[o + 3]
          const cx = u[o + 4]
          const cy = u[o + 5]
          const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
          if (Math.abs(area) < 1e-9) continue
          let l0 = ((bx - x) * (cy - y) - (by - y) * (cx - x)) / area
          let l1 = ((cx - x) * (ay - y) - (cy - y) * (ax - x)) / area
          let l2 = 1 - l0 - l1
          // Outside: clamp to the triangle and measure how far the point is from it.
          if (l0 < 0 || l1 < 0 || l2 < 0) {
            l0 = Math.max(0, l0)
            l1 = Math.max(0, l1)
            l2 = Math.max(0, l2)
            const s = l0 + l1 + l2
            l0 /= s
            l1 /= s
            l2 /= s
          }
          const px = l0 * ax + l1 * bx + l2 * cx
          const py = l0 * ay + l1 * by + l2 * cy
          const d = Math.hypot(px - x, py - y)
          if (d < bestD || (best < 0 && d <= reach)) {
            bestD = d
            best = t
            bl = [l0, l1, l2]
            if (d === 0) break
          }
        }
    if (best < 0) return null
    const P = this.s.pos
    const N = this.s.nrm
    const k = best * 9
    const point = new THREE.Vector3()
    const normal = new THREE.Vector3()
    for (let j = 0; j < 3; j++) {
      point.x += P[k + j * 3] * bl[j]
      point.y += P[k + j * 3 + 1] * bl[j]
      point.z += P[k + j * 3 + 2] * bl[j]
      normal.x += N[k + j * 3] * bl[j]
      normal.y += N[k + j * 3 + 1] * bl[j]
      normal.z += N[k + j * 3 + 2] * bl[j]
    }
    return { point, normal: normal.normalize() }
  }
}

/** Moves single document points from the old layout to the new one, through the cars. */
export class PointMapper {
  private readonly lookup: UvLookup
  private readonly tree: SurfaceTree
  private readonly reach: number
  private readonly bary = new THREE.Vector3()
  private readonly tri = new THREE.Triangle()
  readonly newS: TriSurface

  /** The scale given to a shape where the part is mirrored or cut apart (the layouts' texel ratio). */
  private readonly baseScale: number

  /** w x h is the old layout's size. `reach` is a share of the car's length (see TransferOptions). */
  constructor(oldS: TriSurface, newS: TriSurface, w: number, h: number, newTree?: SurfaceTreeHandle, opts: { reach?: number; baseScale?: number } = {}) {
    this.newS = newS
    this.lookup = new UvLookup(oldS, w, h)
    this.tree = (newTree as SurfaceTree | undefined) ?? new SurfaceTree(newS)
    const size = boundsOf(newS).getSize(new THREE.Vector3())
    this.reach = Math.max(size.x, size.y, size.z) * (opts.reach ?? REACH)
    this.baseScale = opts.baseScale ?? 1
  }

  /** The 3D point under an old-layout pixel (old car's space). */
  pointAt(x: number, y: number): { point: THREE.Vector3; normal: THREE.Vector3 } | null {
    return this.lookup.at(x, y)
  }

  /** Where an old-layout point is in the new layout, or null when the new car has nothing there. */
  map(x: number, y: number): [number, number] | null {
    const at = this.lookup.at(x, y)
    if (!at) return null
    const hit = { tri: -1, point: new THREE.Vector3(), d: 0 }
    if (!this.tree.nearest(at.point, at.normal, this.reach, -1, hit) && !this.tree.nearest(at.point, null, this.reach * 0.25, -1, hit)) return null
    return uvAt(this.newS, hit.tri, hit.point, this.bary, this.tri)
  }

  /**
   * How a small shape centered at (x, y) carries over: its new center, the turn in degrees and
   * the scale. Where the part is mirrored or cut apart nearby, only the center moves.
   */
  place(x: number, y: number, r: number): { x: number; y: number; rot: number; scale: number } | null {
    const c = this.map(x, y)
    if (!c) return null
    const a = this.map(x + r, y)
    const b = this.map(x, y + r)
    const k = this.baseScale
    if (!a || !b) return { x: c[0], y: c[1], rot: 0, scale: k }
    const j00 = (a[0] - c[0]) / r
    const j10 = (a[1] - c[1]) / r
    const j01 = (b[0] - c[0]) / r
    const j11 = (b[1] - c[1]) / r
    const det = j00 * j11 - j01 * j10
    const sa = Math.hypot(j00, j10)
    const sb = Math.hypot(j01, j11)
    if (det <= 0 || sa < 0.25 * k || sb < 0.25 * k || sa > 4 * k || sb > 4 * k || Math.max(sa, sb) / Math.min(sa, sb) > 1.6) return { x: c[0], y: c[1], rot: 0, scale: k }
    const rot = (Math.atan2(j10 - j01, j00 + j11) * 180) / Math.PI
    return { x: c[0], y: c[1], rot, scale: Math.sqrt(det) }
  }
}
