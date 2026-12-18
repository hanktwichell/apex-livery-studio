import * as THREE from 'three'
import { createCanvas, ctx2d } from '../doc/document'
import type { Decal, XForm } from '../doc/types'
import { decompose, naturalSize } from '../editor/layerSource'
import { carWidth } from './carWidth'

// Logos placed on the car in 3D. A decal is projected along the surface normal at its center
// onto every livery triangle it reaches, and rendered into texture space on the GPU: each
// triangle is drawn at its UV position, and each texel looks up the logo at its own 3D point.
// The result is a pixel layer of the 2D file, so the two views always show the same thing.

export type V3 = [number, number, number]

export interface SurfaceSpec {
  /** The loaded model: positions are kept in its own space, so turning it changes nothing. */
  root: THREE.Object3D
  /** The model's signature (modelSignature), stored with each decal. */
  key: string
  /** Livery parts. */
  meshes: THREE.Mesh[]
  width: number
  height: number
  flipY: boolean
  channel: 0 | 1
}

export interface SurfaceHit {
  tri: number
  /** Model space. */
  point: THREE.Vector3
  normal: THREE.Vector3
  /** Document pixels. */
  x: number
  y: number
}

const CELL = 32

/** The livery surface: triangles in model space with their document-pixel UVs, indexed by UV. */
export class Surface {
  readonly key: string
  readonly count: number
  readonly pos: Float32Array
  readonly nrm: Float32Array
  readonly uv: Float32Array
  readonly bounds = new THREE.Box3()
  private readonly cols: number
  private readonly rows: number
  private readonly start: Int32Array
  private readonly list: Int32Array

  constructor(readonly spec: SurfaceSpec) {
    const { root, meshes, width: W, height: H, flipY, channel } = spec
    root.updateMatrixWorld(true)
    const inv = new THREE.Matrix4().copy(root.matrixWorld).invert()
    let n = 0
    const used: { mesh: THREE.Mesh; idx: THREE.BufferAttribute | null; tris: number }[] = []
    for (const mesh of meshes) {
      const g = mesh.geometry
      if (!g.getAttribute('position') || !g.getAttribute(channel === 1 ? 'uv1' : 'uv')) continue
      const tris = Math.floor((g.index ? g.index.count : g.getAttribute('position').count) / 3)
      used.push({ mesh, idx: g.index, tris })
      n += tris
    }
    this.count = n
    this.pos = new Float32Array(n * 9)
    this.nrm = new Float32Array(n * 9)
    this.uv = new Float32Array(n * 6)
    const v = new THREE.Vector3()
    const nv = new THREE.Vector3()
    const e1 = new THREE.Vector3()
    const e2 = new THREE.Vector3()
    let t = 0
    let verts = 0
    for (const { mesh, idx, tris } of used) {
      const g = mesh.geometry
      const P = g.getAttribute('position') as THREE.BufferAttribute
      const N = g.getAttribute('normal') as THREE.BufferAttribute | undefined
      const U = g.getAttribute(channel === 1 ? 'uv1' : 'uv') as THREE.BufferAttribute
      const m = new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld)
      const nm = new THREE.Matrix3().getNormalMatrix(m)
      const flips = m.determinant() < 0
      verts += P.count
      for (let k = 0; k < tris; k++, t++) {
        const ids = [0, 1, 2].map((j) => (idx ? idx.getX(k * 3 + j) : k * 3 + j))
        for (let j = 0; j < 3; j++) {
          v.fromBufferAttribute(P, ids[j]).applyMatrix4(m)
          this.pos.set([v.x, v.y, v.z], t * 9 + j * 3)
          this.bounds.expandByPoint(v)
        }
        const o = t * 9
        e1.set(this.pos[o + 3] - this.pos[o], this.pos[o + 4] - this.pos[o + 1], this.pos[o + 5] - this.pos[o + 2])
        e2.set(this.pos[o + 6] - this.pos[o], this.pos[o + 7] - this.pos[o + 1], this.pos[o + 8] - this.pos[o + 2])
        const face = e1.cross(e2).normalize()
        if (flips) face.negate()
        for (let j = 0; j < 3; j++) {
          if (N) nv.fromBufferAttribute(N, ids[j]).applyMatrix3(nm).normalize()
          else nv.copy(face)
          if (!Number.isFinite(nv.x) || nv.lengthSq() < 0.5) nv.copy(face)
          this.nrm.set([nv.x, nv.y, nv.z], o + j * 3)
        }
        // One wrap per triangle, so a triangle past the edge of the UV square stays whole.
        let su = 0
        let sv = 0
        for (let j = 0; j < 3; j++) {
          su += U.getX(ids[j])
          sv += U.getY(ids[j])
        }
        const fu = Math.floor(su / 3)
        const fv = Math.floor(sv / 3)
        for (let j = 0; j < 3; j++) {
          const u = U.getX(ids[j]) - fu
          const w = U.getY(ids[j]) - fv
          this.uv[t * 6 + j * 2] = u * W
          this.uv[t * 6 + j * 2 + 1] = (flipY ? 1 - w : w) * H
        }
      }
    }
    void verts
    this.key = spec.key
    // A grid over the UV square: each cell lists the triangles whose UV box touches it.
    this.cols = Math.max(1, Math.ceil(W / CELL))
    this.rows = Math.max(1, Math.ceil(H / CELL))
    const counts = new Int32Array(this.cols * this.rows + 1)
    const span = (i: number): [number, number, number, number] => {
      const u = this.uv
      const o = i * 6
      const x0 = Math.min(u[o], u[o + 2], u[o + 4])
      const x1 = Math.max(u[o], u[o + 2], u[o + 4])
      const y0 = Math.min(u[o + 1], u[o + 3], u[o + 5])
      const y1 = Math.max(u[o + 1], u[o + 3], u[o + 5])
      const cl = (q: number, max: number): number => Math.min(max - 1, Math.max(0, Math.floor(q / CELL)))
      return [cl(x0, this.cols), cl(y0, this.rows), cl(x1, this.cols), cl(y1, this.rows)]
    }
    for (let i = 0; i < n; i++) {
      const [c0, r0, c1, r1] = span(i)
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) counts[r * this.cols + c + 1]++
    }
    for (let i = 1; i < counts.length; i++) counts[i] += counts[i - 1]
    this.start = counts
    this.list = new Int32Array(counts[counts.length - 1])
    const fill = counts.slice()
    for (let i = 0; i < n; i++) {
      const [c0, r0, c1, r1] = span(i)
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) this.list[fill[r * this.cols + c]++] = i
    }
  }

  private vertex(t: number, j: number, out: THREE.Vector3): THREE.Vector3 {
    const o = t * 9 + j * 3
    return out.set(this.pos[o], this.pos[o + 1], this.pos[o + 2])
  }

  /** Triangles listed in the cells under a document rectangle (may repeat). */
  forCells(x0: number, y0: number, x1: number, y1: number, fn: (t: number) => void): void {
    const c0 = Math.max(0, Math.floor(x0 / CELL))
    const r0 = Math.max(0, Math.floor(y0 / CELL))
    const c1 = Math.min(this.cols - 1, Math.floor(x1 / CELL))
    const r1 = Math.min(this.rows - 1, Math.floor(y1 / CELL))
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        const k = r * this.cols + c
        for (let i = this.start[k]; i < this.start[k + 1]; i++) fn(this.list[i])
      }
  }

  /**
   * The surface at a document pixel. Where UVs are shared, the hit nearest to `near` wins.
   * A point in the gap between UV islands snaps to the closest edge within `reach` pixels.
   */
  locate(x: number, y: number, near?: THREE.Vector3, reach = 8): SurfaceHit | null {
    let best: { t: number; l: [number, number, number]; d: number; n: number } | null = null
    const p = new THREE.Vector3()
    const tmp = new THREE.Vector3()
    const seen = new Set<number>()
    this.forCells(x - reach, y - reach, x + reach, y + reach, (t) => {
      if (seen.has(t)) return
      seen.add(t)
      const u = this.uv
      const o = t * 6
      const r = closestOnTriangle(x, y, u[o], u[o + 1], u[o + 2], u[o + 3], u[o + 4], u[o + 5])
      if (!r || r.d > reach) return
      let dn = 0
      if (near) {
        p.set(0, 0, 0)
        for (let j = 0; j < 3; j++) p.addScaledVector(this.vertex(t, j, tmp), r.l[j])
        dn = p.distanceTo(near)
      }
      // Inside beats near an edge; among those, the nearest in 3D.
      const d = r.d < 1e-6 ? 0 : r.d
      if (!best || d < best.d - 1e-6 || (Math.abs(d - best.d) <= 1e-6 && dn < best.n)) best = { t, l: r.l, d, n: dn }
    })
    if (!best) return null
    const { t, l } = best as { t: number; l: [number, number, number] }
    const point = new THREE.Vector3()
    const normal = new THREE.Vector3()
    let hx = 0
    let hy = 0
    for (let j = 0; j < 3; j++) {
      point.addScaledVector(this.vertex(t, j, tmp), l[j])
      normal.x += this.nrm[t * 9 + j * 3] * l[j]
      normal.y += this.nrm[t * 9 + j * 3 + 1] * l[j]
      normal.z += this.nrm[t * 9 + j * 3 + 2] * l[j]
      hx += this.uv[t * 6 + j * 2] * l[j]
      hy += this.uv[t * 6 + j * 2 + 1] * l[j]
    }
    normal.normalize()
    return { tri: t, point, normal, x: hx, y: hy }
  }

  /** The surface point nearest to a model-space point, on a face turned the same way as `normal`. */
  nearest(p: THREE.Vector3, normal: THREE.Vector3): SurfaceHit | null {
    let bestD = Infinity
    let best = -1
    let bl: [number, number, number] = [1, 0, 0]
    const a = new THREE.Vector3()
    const b = new THREE.Vector3()
    const c = new THREE.Vector3()
    for (let t = 0; t < this.count; t++) {
      const k = t * 9
      // Faces turned away cannot be the mirror of a face looking out.
      const fn = (this.nrm[k] + this.nrm[k + 3] + this.nrm[k + 6]) * normal.x + (this.nrm[k + 1] + this.nrm[k + 4] + this.nrm[k + 7]) * normal.y + (this.nrm[k + 2] + this.nrm[k + 5] + this.nrm[k + 8]) * normal.z
      if (fn <= 0) continue
      this.vertex(t, 0, a)
      this.vertex(t, 1, b)
      this.vertex(t, 2, c)
      const r = closestOnTriangle3(p, a, b, c)
      if (r.d < bestD) {
        bestD = r.d
        best = t
        bl = r.l
      }
    }
    if (best < 0) return null
    const point = new THREE.Vector3()
    const nrm = new THREE.Vector3()
    let x = 0
    let y = 0
    const tmp = new THREE.Vector3()
    for (let j = 0; j < 3; j++) {
      point.addScaledVector(this.vertex(best, j, tmp), bl[j])
      nrm.x += this.nrm[best * 9 + j * 3] * bl[j]
      nrm.y += this.nrm[best * 9 + j * 3 + 1] * bl[j]
      nrm.z += this.nrm[best * 9 + j * 3 + 2] * bl[j]
      x += this.uv[best * 6 + j * 2] * bl[j]
      y += this.uv[best * 6 + j * 2 + 1] * bl[j]
    }
    return { tri: best, point, normal: nrm.normalize(), x, y }
  }

  /** A tangent vector at a triangle in document pixels. */
  toUv(t: number, v: THREE.Vector3): [number, number] {
    const a = this.vertex(t, 0, new THREE.Vector3())
    const e1 = this.vertex(t, 1, new THREE.Vector3()).sub(a)
    const e2 = this.vertex(t, 2, new THREE.Vector3()).sub(a)
    const d11 = e1.dot(e1)
    const d12 = e1.dot(e2)
    const d22 = e2.dot(e2)
    const det = d11 * d22 - d12 * d12 || 1e-12
    const r1 = v.dot(e1)
    const r2 = v.dot(e2)
    const p = (d22 * r1 - d12 * r2) / det
    const q = (d11 * r2 - d12 * r1) / det
    const u = this.uv
    const o = t * 6
    return [p * (u[o + 2] - u[o]) + q * (u[o + 4] - u[o]), p * (u[o + 3] - u[o + 1]) + q * (u[o + 5] - u[o + 1])]
  }

  /** A document-pixel vector at a triangle as a tangent vector in model space. */
  fromUv(t: number, dx: number, dy: number): THREE.Vector3 {
    const u = this.uv
    const o = t * 6
    const f1x = u[o + 2] - u[o]
    const f1y = u[o + 3] - u[o + 1]
    const f2x = u[o + 4] - u[o]
    const f2y = u[o + 5] - u[o + 1]
    const det = f1x * f2y - f1y * f2x || 1e-12
    const p = (dx * f2y - dy * f2x) / det
    const q = (f1x * dy - f1y * dx) / det
    const a = this.vertex(t, 0, new THREE.Vector3())
    const e1 = this.vertex(t, 1, new THREE.Vector3()).sub(a)
    const e2 = this.vertex(t, 2, new THREE.Vector3()).sub(a)
    return e1.multiplyScalar(p).addScaledVector(e2, q)
  }
}

/** The model's signature: vertex count and bounds in its own space, the same each time it loads. */
export function modelSignature(root: THREE.Object3D): string {
  root.updateMatrixWorld(true)
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert()
  const box = new THREE.Box3()
  const v = new THREE.Vector3()
  let verts = 0
  root.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh) return
    const P = mesh.geometry.getAttribute('position') as THREE.BufferAttribute | undefined
    if (!P) return
    const m = new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld)
    verts += P.count
    for (let i = 0; i < P.count; i++) box.expandByPoint(v.fromBufferAttribute(P, i).applyMatrix4(m))
  })
  const f = (x: number): string => (Math.round(x * 1000) / 1000).toFixed(3)
  return `${verts}:${[box.min.x, box.min.y, box.min.z, box.max.x, box.max.y, box.max.z].map(f).join(',')}`
}

/** Closest point of a 3D triangle to p: barycentric weights and distance. */
function closestOnTriangle3(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3): { l: [number, number, number]; d: number } {
  const ab = b.clone().sub(a)
  const ac = c.clone().sub(a)
  const ap = p.clone().sub(a)
  const d1 = ab.dot(ap)
  const d2 = ac.dot(ap)
  let l: [number, number, number]
  const bp = p.clone().sub(b)
  const d3 = ab.dot(bp)
  const d4 = ac.dot(bp)
  const cp = p.clone().sub(c)
  const d5 = ab.dot(cp)
  const d6 = ac.dot(cp)
  const vc = d1 * d4 - d3 * d2
  const vb = d5 * d2 - d1 * d6
  const va = d3 * d6 - d5 * d4
  if (d1 <= 0 && d2 <= 0) l = [1, 0, 0]
  else if (d3 >= 0 && d4 <= d3) l = [0, 1, 0]
  else if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3)
    l = [1 - v, v, 0]
  } else if (d6 >= 0 && d5 <= d6) l = [0, 0, 1]
  else if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6)
    l = [1 - w, 0, w]
  } else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6))
    l = [0, 1 - w, w]
  } else {
    const den = 1 / (va + vb + vc || 1e-30)
    const v = vb * den
    const w = vc * den
    l = [1 - v - w, v, w]
  }
  const q = a.clone().multiplyScalar(l[0]).addScaledVector(b, l[1]).addScaledVector(c, l[2])
  return { l, d: q.distanceTo(p) }
}

/** Closest point of a 2D triangle to (px, py): barycentric weights and distance. */
function closestOnTriangle(px: number, py: number, ax: number, ay: number, bx: number, by: number, cx: number, cy: number): { l: [number, number, number]; d: number } | null {
  const abx = bx - ax
  const aby = by - ay
  const acx = cx - ax
  const acy = cy - ay
  if (Math.abs(abx * acy - aby * acx) < 1e-9) return null
  const apx = px - ax
  const apy = py - ay
  const d1 = abx * apx + aby * apy
  const d2 = acx * apx + acy * apy
  const out = (l: [number, number, number]): { l: [number, number, number]; d: number } => {
    const qx = ax * l[0] + bx * l[1] + cx * l[2]
    const qy = ay * l[0] + by * l[1] + cy * l[2]
    return { l, d: Math.hypot(px - qx, py - qy) }
  }
  if (d1 <= 0 && d2 <= 0) return out([1, 0, 0])
  const bpx = px - bx
  const bpy = py - by
  const d3 = abx * bpx + aby * bpy
  const d4 = acx * bpx + acy * bpy
  if (d3 >= 0 && d4 <= d3) return out([0, 1, 0])
  const vc = d1 * d4 - d3 * d2
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3)
    return out([1 - v, v, 0])
  }
  const cpx = px - cx
  const cpy = py - cy
  const d5 = abx * cpx + aby * cpy
  const d6 = acx * cpx + acy * cpy
  if (d6 >= 0 && d5 <= d6) return out([0, 0, 1])
  const vb = d5 * d2 - d1 * d6
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6)
    return out([1 - w, 0, w])
  }
  const va = d3 * d6 - d5 * d4
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6))
    return out([0, 1 - w, w])
  }
  const denom = 1 / (va + vb + vc)
  const v = vb * denom
  const w = vc * denom
  return { l: [1 - v - w, v, w], d: 0 }
}

// ---------------------------------------------------------------- frames

/** A decal's working frame: unit axes and half sizes, in model space. */
export interface Frame {
  origin: THREE.Vector3
  normal: THREE.Vector3
  up: THREE.Vector3
  right: THREE.Vector3
  width: number
  height: number
  depth: number
  maxAngle: number
  flip: boolean
}

export const vec = (a: V3): THREE.Vector3 => new THREE.Vector3(a[0], a[1], a[2])
export const arr = (v: THREE.Vector3): V3 => [v.x, v.y, v.z]

/** `up` squared against the normal; any perpendicular when the two are parallel. */
export function tangentUp(up: THREE.Vector3, normal: THREE.Vector3): THREE.Vector3 {
  const u = up.clone().addScaledVector(normal, -up.dot(normal))
  if (u.lengthSq() > 1e-8) return u.normalize()
  const alt = Math.abs(normal.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)
  return alt.addScaledVector(normal, -alt.dot(normal)).normalize()
}

export function frameOf(d: Decal): Frame {
  const normal = vec(d.normal).normalize()
  const up = tangentUp(vec(d.up), normal)
  const right = new THREE.Vector3().crossVectors(up, normal).normalize()
  return { origin: vec(d.origin), normal, up, right, width: d.width, height: d.height, depth: d.depth * Math.max(d.width, d.height), maxAngle: d.maxAngle, flip: d.flip }
}

/**
 * The 2D placement that best matches a decal around its center: the box the logo would fill
 * in the texture if the surface were flat there. Shown by Free Transform and the panels.
 */
export function descriptorXf(surf: Surface, hit: SurfaceHit, f: Frame, sw: number, sh: number): XForm {
  const a = surf.toUv(hit.tri, f.right.clone().multiplyScalar(f.flip ? -f.width : f.width))
  const b = surf.toUv(hit.tri, f.up.clone().multiplyScalar(-f.height))
  const ma = a[0] / sw
  const mb = a[1] / sw
  const mc = b[0] / sh
  const md = b[1] / sh
  const m = new DOMMatrix([ma, mb, mc, md, hit.x - ma * (sw / 2) - mc * (sh / 2), hit.y - mb * (sw / 2) - md * (sh / 2)])
  return decompose(m, sw, sh)
}

/** +1 when the UV map shows the surface as seen from outside, -1 when it is mirrored. */
export function uvOrientation(surf: Surface, tri: number, f: Frame): number {
  const a = surf.toUv(tri, f.right)
  const b = surf.toUv(tri, f.up)
  return a[0] * b[1] - a[1] * b[0] < 0 ? 1 : -1
}

/** A frame for a logo placed flat in 2D, read off the surface under its center. */
export function frameFromXf(surf: Surface, hit: SurfaceHit, sw: number, sh: number, m: DOMMatrix): { width: number; height: number; up: THREE.Vector3; flip: boolean } {
  const r3 = surf.fromUv(hit.tri, m.a * sw, m.b * sw)
  const d3 = surf.fromUv(hit.tri, m.c * sh, m.d * sh)
  const n = hit.normal
  r3.addScaledVector(n, -r3.dot(n))
  d3.addScaledVector(n, -d3.dot(n))
  const up = tangentUp(d3.clone().negate(), n)
  const right = new THREE.Vector3().crossVectors(up, n)
  return { width: r3.length(), height: d3.length(), up, flip: r3.dot(right) < 0 }
}

// ---------------------------------------------------------------- baking

const VERT = /* glsl */ `
precision highp float;
in vec3 position;
in vec3 normal;
in vec2 uvpx;
uniform vec4 region;
out vec3 vPos;
out vec3 vNrm;
void main() {
  vPos = position;
  vNrm = normal;
  vec2 p = (uvpx - region.xy) / region.zw * 2.0 - 1.0;
  gl_Position = vec4(p, 0.0, 1.0);
}`

const FRAG = /* glsl */ `
precision highp float;
uniform sampler2D map;
uniform vec3 origin;
uniform vec3 axisX;
uniform vec3 axisY;
uniform vec3 axisZ;
uniform float depth;
uniform float cosMax;
uniform vec4 inner;
uniform int coverage;
in vec3 vPos;
in vec3 vNrm;
layout(location = 0) out vec4 outColor;
void main() {
  if (coverage == 1) {
    outColor = vec4(1.0);
    return;
  }
  vec3 d = vPos - origin;
  float z = dot(d, axisZ);
  vec2 q = vec2(dot(d, axisX), dot(d, axisY));
  float facing = dot(normalize(vNrm), axisZ);
  float a = smoothstep(cosMax - 0.035, cosMax + 0.035, facing);
  a *= 1.0 - smoothstep(depth * 0.85, depth, abs(z));
  vec2 st = q * 0.5 + 0.5;
  vec2 tc = inner.xy + vec2(st.x, 1.0 - st.y) * inner.zw;
  vec4 c = texture(map, tc);
  outColor = c * a;
}`

let material: THREE.RawShaderMaterial | null = null
let target: THREE.WebGLRenderTarget | null = null
const camera = new THREE.OrthographicCamera()

function bakeMaterial(): THREE.RawShaderMaterial {
  if (material) return material
  material = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      map: { value: null },
      region: { value: new THREE.Vector4() },
      origin: { value: new THREE.Vector3() },
      axisX: { value: new THREE.Vector3() },
      axisY: { value: new THREE.Vector3() },
      axisZ: { value: new THREE.Vector3() },
      depth: { value: 1 },
      cosMax: { value: 0 },
      inner: { value: new THREE.Vector4() },
      coverage: { value: 0 }
    },
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor
  })
  return material
}

interface DecalTexture {
  tex: THREE.CanvasTexture
  key: string
  inner: THREE.Vector4
}

const textures: DecalTexture[] = []
const ids = new WeakMap<object, number>()
let nextId = 1

/**
 * The logo as a texture with a clear border, so the edge of the decal is smooth. An SVG is
 * drawn at about the size it covers on the car; a raster image at its own size.
 */
function decalTexture(image: HTMLCanvasElement | HTMLImageElement, kind: 'svg' | 'raster', sw: number, sh: number, wantPx: number, maxSide: number): DecalTexture {
  let id = ids.get(image)
  if (!id) {
    id = nextId++
    ids.set(image, id)
  }
  let tw: number
  let th: number
  const nat = naturalSize(image)
  if (kind === 'svg') {
    const k = Math.min(maxSide, Math.max(128, Math.ceil((wantPx * 1.5) / 128) * 128)) / Math.max(sw, sh)
    tw = Math.max(1, Math.round(sw * k))
    th = Math.max(1, Math.round(sh * k))
  } else {
    const k = Math.min(1, maxSide / Math.max(nat.w, nat.h))
    tw = Math.max(1, Math.round(nat.w * k))
    th = Math.max(1, Math.round(nat.h * k))
  }
  const key = `${id}:${tw}x${th}`
  const found = textures.find((t) => t.key === key)
  if (found) return found
  const P = 2
  const c = createCanvas(tw + P * 2, th + P * 2)
  const g = ctx2d(c)
  g.imageSmoothingEnabled = true
  g.imageSmoothingQuality = 'high'
  g.drawImage(image, P, P, tw, th)
  const tex = new THREE.CanvasTexture(c)
  tex.flipY = false
  tex.premultiplyAlpha = true
  tex.colorSpace = THREE.NoColorSpace
  tex.generateMipmaps = true
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.magFilter = THREE.LinearFilter
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping
  tex.anisotropy = 16
  const t: DecalTexture = { tex, key, inner: new THREE.Vector4(P / c.width, P / c.height, tw / c.width, th / c.height) }
  textures.push(t)
  while (textures.length > 8) textures.shift()!.tex.dispose()
  return t
}

export interface BakeResult {
  canvas: HTMLCanvasElement
  x: number
  y: number
}

/** Triangles the decal's box reaches, facing the projection. */
function reached(surf: Surface, f: Frame): number[] {
  const out: number[] = []
  const hw = f.width / 2
  const hh = f.height / 2
  const depth = f.depth
  const o = f.origin
  const R = f.right
  const U = f.up
  const N = f.normal
  const cosMin = Math.cos(THREE.MathUtils.degToRad(f.maxAngle)) - 0.04
  const pos = surf.pos
  const nrm = surf.nrm
  for (let t = 0; t < surf.count; t++) {
    let x0 = Infinity
    let x1 = -Infinity
    let y0 = Infinity
    let y1 = -Infinity
    let z0 = Infinity
    let z1 = -Infinity
    let facing = -Infinity
    for (let j = 0; j < 3; j++) {
      const k = t * 9 + j * 3
      const dx = pos[k] - o.x
      const dy = pos[k + 1] - o.y
      const dz = pos[k + 2] - o.z
      const lx = (dx * R.x + dy * R.y + dz * R.z) / hw
      const ly = (dx * U.x + dy * U.y + dz * U.z) / hh
      const lz = dx * N.x + dy * N.y + dz * N.z
      if (lx < x0) x0 = lx
      if (lx > x1) x1 = lx
      if (ly < y0) y0 = ly
      if (ly > y1) y1 = ly
      if (lz < z0) z0 = lz
      if (lz > z1) z1 = lz
      facing = Math.max(facing, nrm[k] * N.x + nrm[k + 1] * N.y + nrm[k + 2] * N.z)
    }
    if (x1 < -1 || x0 > 1 || y1 < -1 || y0 > 1 || z1 < -depth || z0 > depth || facing < cosMin) continue
    out.push(t)
  }
  return out
}

function geometryOf(surf: Surface, tris: Iterable<number>, n: number): THREE.BufferGeometry {
  const P = new Float32Array(n * 9)
  const N = new Float32Array(n * 9)
  const U = new Float32Array(n * 6)
  let i = 0
  for (const t of tris) {
    P.set(surf.pos.subarray(t * 9, t * 9 + 9), i * 9)
    N.set(surf.nrm.subarray(t * 9, t * 9 + 9), i * 9)
    U.set(surf.uv.subarray(t * 6, t * 6 + 6), i * 6)
    i++
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(P, 3))
  g.setAttribute('normal', new THREE.BufferAttribute(N, 3))
  g.setAttribute('uvpx', new THREE.BufferAttribute(U, 2))
  return g
}

export interface BakeSource {
  image: HTMLCanvasElement | HTMLImageElement
  kind: 'svg' | 'raster'
  width: number
  height: number
}

/**
 * Projects a logo onto the livery and returns it in texture space, cut to the area it covers.
 * Texels just outside the UV islands get the color of their neighbor inside, so the car
 * shows no seam at the island's edge. Returns an empty 1 x 1 canvas when nothing is reached.
 */
export function bakeDecal(gl: THREE.WebGLRenderer, surf: Surface, f: Frame, src: BakeSource, wantPx: number): BakeResult {
  const W = surf.spec.width
  const H = surf.spec.height
  const tris = reached(surf, f)
  if (!tris.length) return { canvas: createCanvas(1, 1), x: 0, y: 0 }
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const t of tris)
    for (let j = 0; j < 3; j++) {
      const x = surf.uv[t * 6 + j * 2]
      const y = surf.uv[t * 6 + j * 2 + 1]
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
    }
  const PAD = 4
  const max = Math.min(gl.capabilities.maxTextureSize, 8192)
  const rx = Math.max(0, Math.floor(x0) - PAD)
  const ry = Math.max(0, Math.floor(y0) - PAD)
  const rw = Math.max(1, Math.min(W, Math.ceil(x1) + PAD, rx + max) - rx)
  const rh = Math.max(1, Math.min(H, Math.ceil(y1) + PAD, ry + max) - ry)

  // Every livery triangle in the area, for the island mask.
  const mark = new Uint8Array(surf.count)
  const all: number[] = []
  surf.forCells(rx, ry, rx + rw, ry + rh, (t) => {
    if (mark[t]) return
    mark[t] = 1
    all.push(t)
  })

  const tex = decalTexture(src.image, src.kind, src.width, src.height, wantPx, Math.min(4096, gl.capabilities.maxTextureSize))
  const mat = bakeMaterial()
  const u = mat.uniforms
  u.map.value = tex.tex
  u.inner.value.copy(tex.inner)
  u.region.value.set(rx, ry, rw, rh)
  u.origin.value.copy(f.origin)
  u.axisX.value.copy(f.right).multiplyScalar((f.flip ? -1 : 1) / (f.width / 2))
  u.axisY.value.copy(f.up).multiplyScalar(1 / (f.height / 2))
  u.axisZ.value.copy(f.normal)
  u.depth.value = f.depth
  u.cosMax.value = Math.cos(THREE.MathUtils.degToRad(f.maxAngle))

  if (!target) target = new THREE.WebGLRenderTarget(rw, rh, { depthBuffer: false, type: THREE.UnsignedByteType, format: THREE.RGBAFormat })
  else target.setSize(rw, rh)

  const decalGeo = geometryOf(surf, tris, tris.length)
  const coverGeo = geometryOf(surf, all, all.length)
  const scene = new THREE.Scene()
  const mesh = new THREE.Mesh(decalGeo, mat)
  mesh.frustumCulled = false
  scene.add(mesh)

  const prevTarget = gl.getRenderTarget()
  const prevColor = gl.getClearColor(new THREE.Color())
  const prevAlpha = gl.getClearAlpha()
  const prevAuto = gl.autoClear
  const prevShadow = gl.shadowMap.autoUpdate
  const pixels = new Uint8Array(rw * rh * 4)
  const cover = new Uint8Array(rw * rh * 4)
  try {
    gl.shadowMap.autoUpdate = false
    gl.autoClear = false
    gl.setRenderTarget(target)
    gl.setClearColor(0x000000, 0)
    gl.clear(true, false, false)
    u.coverage.value = 0
    gl.render(scene, camera)
    gl.readRenderTargetPixels(target, 0, 0, rw, rh, pixels)
    mesh.geometry = coverGeo
    gl.clear(true, false, false)
    u.coverage.value = 1
    gl.render(scene, camera)
    gl.readRenderTargetPixels(target, 0, 0, rw, rh, cover)
  } finally {
    gl.setRenderTarget(prevTarget)
    gl.setClearColor(prevColor, prevAlpha)
    gl.autoClear = prevAuto
    gl.shadowMap.autoUpdate = prevShadow
    decalGeo.dispose()
    coverGeo.dispose()
    u.map.value = null
  }

  // Premultiplied to straight alpha.
  const n = rw * rh
  const out = new Uint8ClampedArray(n * 4)
  for (let i = 0; i < n; i++) {
    const a = pixels[i * 4 + 3]
    if (!a) continue
    const k = 255 / a
    out[i * 4] = pixels[i * 4] * k
    out[i * 4 + 1] = pixels[i * 4 + 1] * k
    out[i * 4 + 2] = pixels[i * 4 + 2] * k
    out[i * 4 + 3] = a
  }
  // Grow the decal a few texels into the gaps between islands (never into another island),
  // starting from its edge, so the work follows the decal's outline rather than the area.
  const inside = new Uint8Array(n)
  for (let i = 0; i < n; i++) inside[i] = cover[i * 4 + 3] > 0 ? 1 : 0
  const holds = inside.slice()
  const stamp = new Int32Array(n)
  const around = (i: number, fn: (j: number) => void): void => {
    const x = i % rw
    const y = (i - x) / rw
    for (let dy = -1; dy <= 1; dy++) {
      const yy = y + dy
      if (yy < 0 || yy >= rh) continue
      for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx
        if ((!dx && !dy) || xx < 0 || xx >= rw) continue
        fn(yy * rw + xx)
      }
    }
  }
  let front: number[] = []
  for (let i = 0; i < n; i++) {
    if (!inside[i] || !out[i * 4 + 3]) continue
    around(i, (j) => {
      if (!inside[j] && stamp[j] !== 1) {
        stamp[j] = 1
        front.push(j)
      }
    })
  }
  for (let pass = 1; pass < PAD && front.length; pass++) {
    const fills: number[] = []
    for (const i of front) {
      let bestA = 0
      let bi = -1
      around(i, (j) => {
        if (holds[j] && out[j * 4 + 3] > bestA) {
          bestA = out[j * 4 + 3]
          bi = j
        }
      })
      if (bi >= 0) fills.push(i, bi)
    }
    for (let k = 0; k < fills.length; k += 2) {
      const i = fills[k]
      const j = fills[k + 1]
      out[i * 4] = out[j * 4]
      out[i * 4 + 1] = out[j * 4 + 1]
      out[i * 4 + 2] = out[j * 4 + 2]
      out[i * 4 + 3] = out[j * 4 + 3]
    }
    const next: number[] = []
    for (let k = 0; k < fills.length; k += 2) holds[fills[k]] = 1
    for (let k = 0; k < fills.length; k += 2)
      around(fills[k], (j) => {
        if (!holds[j] && stamp[j] !== pass + 1) {
          stamp[j] = pass + 1
          next.push(j)
        }
      })
    front = next
  }
  // Trimmed to the drawn pixels: the reached area can be much bigger than the logo.
  let bx0 = rw
  let by0 = rh
  let bx1 = -1
  let by1 = -1
  for (let y = 0; y < rh; y++) {
    const row = y * rw
    for (let x = 0; x < rw; x++) {
      if (!out[(row + x) * 4 + 3]) continue
      if (x < bx0) bx0 = x
      if (x > bx1) bx1 = x
      if (y < by0) by0 = y
      if (y > by1) by1 = y
    }
  }
  if (bx1 < 0) return { canvas: createCanvas(1, 1), x: 0, y: 0 }
  const canvas = createCanvas(bx1 - bx0 + 1, by1 - by0 + 1)
  ctx2d(canvas).putImageData(new ImageData(out, rw, rh), -bx0, -by0, bx0, by0, bx1 - bx0 + 1, by1 - by0 + 1)
  return { canvas, x: rx + bx0, y: ry + by0 }
}

/** The mirror across the car's center line, in the model's own space. */
export function carMirrorMatrix(surf: Surface, modelMatrix: THREE.Matrix4): THREE.Matrix4 {
  const { axis, center } = carWidth(surf.pos, modelMatrix)
  const S = axis === 0 ? new THREE.Matrix4().makeScale(-1, 1, 1).premultiply(new THREE.Matrix4().makeTranslation(2 * center, 0, 0)) : new THREE.Matrix4().makeScale(1, 1, -1).premultiply(new THREE.Matrix4().makeTranslation(0, 0, 2 * center))
  return new THREE.Matrix4().copy(modelMatrix).invert().multiply(S).multiply(modelMatrix)
}

/**
 * The frame mirrored across the car's center line. By default the logo is not mirrored: it
 * reads the right way round on the other side too. With `flip` it is a true mirror image.
 * `onCenter` is true when the frame sits on the center line, where its twin is itself.
 */
export function mirrorFrame(surf: Surface, f: Frame, modelMatrix: THREE.Matrix4, opts: { flip?: boolean } = {}): { frame: Frame; hit: SurfaceHit; onCenter: boolean } | null {
  const R = carMirrorMatrix(surf, modelMatrix)
  const origin = f.origin.clone().applyMatrix4(R)
  const lin = new THREE.Matrix3().setFromMatrix4(R)
  const normal = f.normal.clone().applyMatrix3(lin).normalize()
  const hit = surf.nearest(origin, normal)
  if (!hit) return null
  const up = tangentUp(f.up.clone().applyMatrix3(lin), hit.normal)
  const right = new THREE.Vector3().crossVectors(up, hit.normal).normalize()
  // Twins this close overlap most of the way: the frame is on the center line.
  const onCenter = origin.distanceTo(f.origin) < 0.25 * Math.max(f.width, f.height)
  return { frame: { ...f, origin: hit.point, normal: hit.normal, up, right, flip: opts.flip ? !f.flip : f.flip }, hit, onCenter }
}

/** Unit of the model in centimeters, judged from the car's length, or null if unclear. */
export function cmPerUnit(surf: Surface): number | null {
  const s = surf.bounds.getSize(new THREE.Vector3())
  const len = Math.max(s.x, s.y, s.z)
  if (len >= 2.5 && len <= 8) return 100
  if (len >= 250 && len <= 800) return 1
  if (len >= 2500 && len <= 8000) return 0.1
  return null
}
