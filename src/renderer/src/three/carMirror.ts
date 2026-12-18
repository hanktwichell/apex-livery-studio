import * as THREE from 'three'
import { createCanvas, ctx2d } from '../doc/document'
import type { Surface } from './decals'
import { carWidth } from './carWidth'

// The car's two sides, matched triangle by triangle. The car's space is turned here so its
// width runs along z (see carWidth); each livery triangle is paired with the triangle at its mirror image across the center
// line. A point on the texture then has a twin on the other side's panel, wherever the
// template put that panel, and a whole side can be copied onto the other through the UVs.

export type CarSide = 'left' | 'right'

/** Barycentric weights of (px, py) in a 2D triangle, or null for a degenerate one. */
function bary(px: number, py: number, ax: number, ay: number, bx: number, by: number, cx: number, cy: number): [number, number, number] | null {
  const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
  if (Math.abs(d) < 1e-12) return null
  const l0 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / d
  const l1 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / d
  return [l0, l1, 1 - l0 - l1]
}

export class CarMirror {
  /** The twin of each triangle, or -1. */
  readonly twin: Int32Array
  /** For triangle t's corner j, the twin's corner at its mirror image. */
  readonly perm: Uint8Array
  /** -1 left, 1 right, 0 on the center line (by the triangle's middle). */
  readonly side: Int8Array
  /** Triangles that found a twin, out of all. */
  readonly matched: number
  /** Car-space positions of every corner. */
  private readonly car: Float32Array
  private readonly cz: number
  private grid: { cell: number; min: THREE.Vector3; dims: [number, number, number]; start: Int32Array; list: Int32Array } | null = null

  constructor(
    readonly surf: Surface,
    modelMatrix: THREE.Matrix4
  ) {
    const n = surf.count
    const pos = surf.pos
    // Turned a quarter about the vertical when the car's width runs along x, so it runs along z.
    const m = modelMatrix.clone()
    if (carWidth(pos, modelMatrix).axis === 0) m.premultiply(new THREE.Matrix4().makeRotationY(Math.PI / 2))
    const e = m.elements
    const car = new Float32Array(pos.length)
    let z0 = Infinity
    let z1 = -Infinity
    const lo = [Infinity, Infinity, Infinity]
    const hi = [-Infinity, -Infinity, -Infinity]
    for (let i = 0; i < pos.length; i += 3) {
      const x = pos[i]
      const y = pos[i + 1]
      const z = pos[i + 2]
      const cx = e[0] * x + e[4] * y + e[8] * z + e[12]
      const cy = e[1] * x + e[5] * y + e[9] * z + e[13]
      const cz = e[2] * x + e[6] * y + e[10] * z + e[14]
      car[i] = cx
      car[i + 1] = cy
      car[i + 2] = cz
      if (cz < z0) z0 = cz
      if (cz > z1) z1 = cz
      lo[0] = Math.min(lo[0], cx)
      lo[1] = Math.min(lo[1], cy)
      lo[2] = Math.min(lo[2], cz)
      hi[0] = Math.max(hi[0], cx)
      hi[1] = Math.max(hi[1], cy)
      hi[2] = Math.max(hi[2], cz)
    }
    const size = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) || 1
    this.car = car
    this.cz = n ? (z0 + z1) / 2 : 0
    const cz = this.cz
    // Corners closer than this are the same point.
    const tol = size * 1e-4

    // Weld corners into points, and key each point's mirror image the same way.
    const ids = new Int32Array(n * 3)
    const mids = new Int32Array(n * 3)
    const points = new Map<string, number>()
    const key = (x: number, y: number, z: number): string => `${Math.round(x / tol)},${Math.round(y / tol)},${Math.round(z / tol)}`
    for (let c = 0; c < n * 3; c++) {
      const k = key(car[c * 3], car[c * 3 + 1], car[c * 3 + 2] - cz)
      let id = points.get(k)
      if (id === undefined) {
        id = points.size
        points.set(k, id)
      }
      ids[c] = id
    }
    for (let c = 0; c < n * 3; c++) {
      const id = points.get(key(car[c * 3], car[c * 3 + 1], -(car[c * 3 + 2] - cz)))
      mids[c] = id === undefined ? -1 : id
    }
    const triKey = (a: number, b: number, c: number): string => {
      const s = [a, b, c].sort((p, q) => p - q)
      return `${s[0]},${s[1]},${s[2]}`
    }
    const byPoints = new Map<string, number[]>()
    for (let t = 0; t < n; t++) {
      const k = triKey(ids[t * 3], ids[t * 3 + 1], ids[t * 3 + 2])
      const list = byPoints.get(k)
      if (list) list.push(t)
      else byPoints.set(k, [t])
    }

    this.twin = new Int32Array(n).fill(-1)
    this.perm = new Uint8Array(n * 3)
    this.side = new Int8Array(n)
    let matched = 0
    const edge = tol * 20
    for (let t = 0; t < n; t++) {
      const z = (car[t * 9 + 2] + car[t * 9 + 5] + car[t * 9 + 8]) / 3 - cz
      this.side[t] = z > edge ? 1 : z < -edge ? -1 : 0
      const m0 = mids[t * 3]
      const m1 = mids[t * 3 + 1]
      const m2 = mids[t * 3 + 2]
      if (m0 < 0 || m1 < 0 || m2 < 0) continue
      const list = byPoints.get(triKey(m0, m1, m2))
      if (!list) continue
      // A triangle can be its own twin on the center line; prefer another where there is one.
      const c = list.find((q) => q !== t) ?? list[0]
      let ok = true
      for (let j = 0; j < 3; j++) {
        const want = mids[t * 3 + j]
        const k = ids[c * 3] === want ? 0 : ids[c * 3 + 1] === want ? 1 : ids[c * 3 + 2] === want ? 2 : -1
        if (k < 0) ok = false
        else this.perm[t * 3 + j] = k
      }
      if (!ok) continue
      this.twin[t] = c
      matched++
    }
    this.matched = matched
  }

  /** The point on the other side of the car for a document point, or null off the livery. */
  map(x: number, y: number): [number, number] | null {
    const s = this.surf
    const hit = s.locate(x, y, undefined, 1.5)
    if (!hit) return null
    const t = hit.tri
    const u = s.uv
    const o = t * 6
    const l = bary(hit.x, hit.y, u[o], u[o + 1], u[o + 2], u[o + 3], u[o + 4], u[o + 5])
    if (!l) return null
    const c = this.twin[t]
    if (c >= 0) {
      let mx = 0
      let my = 0
      for (let j = 0; j < 3; j++) {
        const k = this.perm[t * 3 + j]
        mx += l[j] * u[c * 6 + k * 2]
        my += l[j] * u[c * 6 + k * 2 + 1]
      }
      // Off the triangle by the snap: carry the same offset over.
      return [mx + (x - hit.x), my + (y - hit.y)]
    }
    const p = new THREE.Vector3()
    for (let j = 0; j < 3; j++) p.x += l[j] * this.car[t * 9 + j * 3]
    for (let j = 0; j < 3; j++) p.y += l[j] * this.car[t * 9 + j * 3 + 1]
    for (let j = 0; j < 3; j++) p.z += l[j] * this.car[t * 9 + j * 3 + 2]
    const q = this.nearestCar(new THREE.Vector3(p.x, p.y, 2 * this.cz - p.z))
    return q ? [q.x, q.y] : null
  }

  private seen: Int32Array | null = null
  private stamp = 0
  private readonly tri = new THREE.Triangle()
  private readonly tmp = new THREE.Vector3()
  private readonly bc = new THREE.Vector3()

  /** The livery point nearest to a car-space point, in document pixels. */
  private nearestCar(p: THREE.Vector3): { x: number; y: number; tri: number; d: number } | null {
    const g = this.gridOf()
    const ci = (v: number, a: number): number => Math.min(g.dims[a] - 1, Math.max(0, Math.floor((v - g.min.getComponent(a)) / g.cell)))
    const cx = ci(p.x, 0)
    const cy = ci(p.y, 1)
    const cz = ci(p.z, 2)
    const n = this.surf.count
    if (!this.seen || this.seen.length < n) this.seen = new Int32Array(n)
    const seen = this.seen
    const stamp = ++this.stamp
    let bestT = -1
    let bestD = Infinity
    const car = this.car
    const tr = this.tri
    for (let r = 1; r <= 3 && bestT < 0; r++) {
      for (let k = Math.max(0, cz - r); k <= Math.min(g.dims[2] - 1, cz + r); k++)
        for (let j = Math.max(0, cy - r); j <= Math.min(g.dims[1] - 1, cy + r); j++)
          for (let i = Math.max(0, cx - r); i <= Math.min(g.dims[0] - 1, cx + r); i++) {
            const cell = (k * g.dims[1] + j) * g.dims[0] + i
            for (let q = g.start[cell]; q < g.start[cell + 1]; q++) {
              const t = g.list[q]
              if (seen[t] === stamp) continue
              seen[t] = stamp
              tr.a.set(car[t * 9], car[t * 9 + 1], car[t * 9 + 2])
              tr.b.set(car[t * 9 + 3], car[t * 9 + 4], car[t * 9 + 5])
              tr.c.set(car[t * 9 + 6], car[t * 9 + 7], car[t * 9 + 8])
              const d = tr.closestPointToPoint(p, this.tmp).distanceTo(p)
              if (d < bestD) {
                bestD = d
                bestT = t
              }
            }
          }
    }
    if (bestT < 0) return null
    const t = bestT
    tr.a.set(car[t * 9], car[t * 9 + 1], car[t * 9 + 2])
    tr.b.set(car[t * 9 + 3], car[t * 9 + 4], car[t * 9 + 5])
    tr.c.set(car[t * 9 + 6], car[t * 9 + 7], car[t * 9 + 8])
    const w = tr.getBarycoord(tr.closestPointToPoint(p, this.tmp), this.bc)
    if (!w) return null
    const u = this.surf.uv
    return { x: w.x * u[t * 6] + w.y * u[t * 6 + 2] + w.z * u[t * 6 + 4], y: w.x * u[t * 6 + 1] + w.y * u[t * 6 + 3] + w.z * u[t * 6 + 5], tri: t, d: bestD }
  }

  /** Where a car-space point falls on triangle t's texture plane, carried past its edges. */
  private extend(t: number, p: THREE.Vector3): [number, number] | null {
    const car = this.car
    const tr = this.tri
    tr.a.set(car[t * 9], car[t * 9 + 1], car[t * 9 + 2])
    tr.b.set(car[t * 9 + 3], car[t * 9 + 4], car[t * 9 + 5])
    tr.c.set(car[t * 9 + 6], car[t * 9 + 7], car[t * 9 + 8])
    const w = tr.getBarycoord(p, this.bc)
    if (!w) return null
    const u = this.surf.uv
    return [w.x * u[t * 6] + w.y * u[t * 6 + 2] + w.z * u[t * 6 + 4], w.x * u[t * 6 + 1] + w.y * u[t * 6 + 3] + w.z * u[t * 6 + 5]]
  }

  /** A grid over the car for nearest-point lookups, made the first time one is needed. */
  private gridOf(): NonNullable<CarMirror['grid']> {
    if (this.grid) return this.grid
    const n = this.surf.count
    const car = this.car
    const min = new THREE.Vector3(Infinity, Infinity, Infinity)
    const max = new THREE.Vector3(-Infinity, -Infinity, -Infinity)
    for (let i = 0; i < car.length; i += 3) {
      min.min(new THREE.Vector3(car[i], car[i + 1], car[i + 2]))
      max.max(new THREE.Vector3(car[i], car[i + 1], car[i + 2]))
    }
    const size = max.clone().sub(min)
    const cell = Math.max(size.x, size.y, size.z, 1e-6) / 64
    const dims: [number, number, number] = [0, 1, 2].map((a) => Math.max(1, Math.ceil(size.getComponent(a) / cell) + 1)) as [number, number, number]
    const cells = dims[0] * dims[1] * dims[2]
    const range = (t: number): number[] => {
      const r: number[] = []
      for (let a = 0; a < 3; a++) {
        const v0 = Math.min(car[t * 9 + a], car[t * 9 + 3 + a], car[t * 9 + 6 + a])
        const v1 = Math.max(car[t * 9 + a], car[t * 9 + 3 + a], car[t * 9 + 6 + a])
        r.push(Math.max(0, Math.floor((v0 - min.getComponent(a)) / cell)), Math.min(dims[a] - 1, Math.floor((v1 - min.getComponent(a)) / cell)))
      }
      return r
    }
    const counts = new Int32Array(cells + 1)
    for (let t = 0; t < n; t++) {
      const [i0, i1, j0, j1, k0, k1] = range(t)
      for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) counts[(k * dims[1] + j) * dims[0] + i + 1]++
    }
    for (let i = 1; i < counts.length; i++) counts[i] += counts[i - 1]
    const list = new Int32Array(counts[cells])
    const fill = counts.slice()
    for (let t = 0; t < n; t++) {
      const [i0, i1, j0, j1, k0, k1] = range(t)
      for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) list[fill[(k * dims[1] + j) * dims[0] + i]++] = t
    }
    this.grid = { cell, min, dims, start: counts, list }
    return this.grid
  }

  /**
   * For a triangle on the side being written, where its corners' mirror images lie on the
   * texture: from its twin, or else from the panel under its mirrored middle. Each corner
   * takes the nearest surface point when that agrees with the panel's plane (the two sides
   * split into triangles differently), and the plane carried past the panel's edge when it
   * does not (the nearest point is across a UV seam). Kept only at about the same scale.
   */
  private sourceUv(t: number): Float32Array | null {
    const u = this.surf.uv
    const out = new Float32Array(6)
    const c = this.twin[t]
    if (c >= 0) {
      for (let j = 0; j < 3; j++) {
        const k = this.perm[t * 3 + j]
        out[j * 2] = u[c * 6 + k * 2]
        out[j * 2 + 1] = u[c * 6 + k * 2 + 1]
      }
      return out
    }
    const car = this.car
    const mz = 2 * this.cz
    const mid = new THREE.Vector3(
      (car[t * 9] + car[t * 9 + 3] + car[t * 9 + 6]) / 3,
      (car[t * 9 + 1] + car[t * 9 + 4] + car[t * 9 + 7]) / 3,
      mz - (car[t * 9 + 2] + car[t * 9 + 5] + car[t * 9 + 8]) / 3
    )
    const home = this.nearestCar(mid)
    if (!home) return null
    let edge = 0
    for (let j = 0; j < 3; j++) {
      const k = (j + 1) % 3
      edge = Math.max(edge, Math.hypot(u[t * 6 + k * 2] - u[t * 6 + j * 2], u[t * 6 + k * 2 + 1] - u[t * 6 + j * 2 + 1]))
    }
    const agree = edge * 0.5 + 2
    const p = new THREE.Vector3()
    for (let j = 0; j < 3; j++) {
      p.set(car[t * 9 + j * 3], car[t * 9 + j * 3 + 1], mz - car[t * 9 + j * 3 + 2])
      const e = this.extend(home.tri, p)
      if (!e) return null
      const q = this.nearestCar(p)
      const use = q && (q.tri === home.tri || Math.hypot(q.x - e[0], q.y - e[1]) <= agree)
      out[j * 2] = use ? q!.x : e[0]
      out[j * 2 + 1] = use ? q!.y : e[1]
    }
    const area = (x0: number, y0: number, x1: number, y1: number, x2: number, y2: number): number => Math.abs((x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0))
    const a0 = area(u[t * 6], u[t * 6 + 1], u[t * 6 + 2], u[t * 6 + 3], u[t * 6 + 4], u[t * 6 + 5])
    const a1 = area(out[0], out[1], out[2], out[3], out[4], out[5])
    if (!(a0 > 0) || a1 < a0 / 4 || a1 > a0 * 4) return null
    return out
  }

  /**
   * Draws one side of the car onto the other: every texel of the `to` side's panels gets the
   * texel at its mirror image on the other side. `source` and `mask` are document-sized; the
   * mask (white where copied from) limits what is taken. Returns the copied pixels and where
   * they cover (both document-sized), or null when no triangle could be matched.
   */
  copySide(gl: THREE.WebGLRenderer, source: HTMLCanvasElement, mask: HTMLCanvasElement | null, to: CarSide): { pixels: HTMLCanvasElement; cover: HTMLCanvasElement; triangles: number; skipped: number } | null {
    const s = this.surf
    const W = s.spec.width
    const H = s.spec.height
    const want = to === 'right' ? 1 : -1
    const dst: number[] = []
    const src: number[] = []
    let skipped = 0
    for (let t = 0; t < s.count; t++) {
      if (this.side[t] !== want) continue
      const su = this.sourceUv(t)
      if (!su) {
        skipped++
        continue
      }
      for (let j = 0; j < 6; j++) dst.push(s.uv[t * 6 + j])
      for (let j = 0; j < 6; j++) src.push(su[j])
    }
    const count = dst.length / 6
    if (!count && !skipped) return null
    if (!count) throw new Error('None of its panels match a panel on the other side.')
    const max = gl.capabilities.maxTextureSize
    if (W > max || H > max) throw new Error(`The image is larger than this graphics card can draw (${max} pixels).`)

    const geo = new THREE.BufferGeometry()
    // position.z is unused; the vertex shader reads the pixel position from it.
    const P = new Float32Array(count * 9)
    for (let i = 0; i < count * 3; i++) {
      P[i * 3] = dst[i * 2]
      P[i * 3 + 1] = dst[i * 2 + 1]
    }
    geo.setAttribute('position', new THREE.BufferAttribute(P, 3))
    geo.setAttribute('srcpx', new THREE.BufferAttribute(new Float32Array(src), 2))

    const texOf = (c: HTMLCanvasElement): THREE.CanvasTexture => {
      const tex = new THREE.CanvasTexture(c)
      tex.flipY = false
      tex.premultiplyAlpha = true
      tex.colorSpace = THREE.NoColorSpace
      tex.generateMipmaps = false
      tex.minFilter = THREE.LinearFilter
      tex.magFilter = THREE.LinearFilter
      tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping
      return tex
    }
    let cut = source
    if (mask) {
      cut = createCanvas(W, H)
      const g = ctx2d(cut)
      g.drawImage(source, 0, 0)
      g.globalCompositeOperation = 'destination-in'
      g.drawImage(mask, 0, 0)
    }
    let white: HTMLCanvasElement | null = null
    if (!mask) {
      white = createCanvas(4, 4)
      const g = ctx2d(white)
      g.fillStyle = '#fff'
      g.fillRect(0, 0, 4, 4)
    }
    const texPix = texOf(cut)
    const texMask = texOf(mask ?? white!)
    const mat = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: /* glsl */ `
precision highp float;
in vec3 position;
in vec2 srcpx;
uniform vec2 size;
out vec2 vSrc;
void main() {
  vSrc = srcpx / size;
  gl_Position = vec4(position.xy / size * 2.0 - 1.0, 0.0, 1.0);
}`,
      fragmentShader: /* glsl */ `
precision highp float;
uniform sampler2D map;
uniform int whole;
in vec2 vSrc;
layout(location = 0) out vec4 outColor;
void main() {
  outColor = whole == 1 ? vec4(1.0) : texture(map, vSrc);
}`,
      uniforms: { map: { value: texPix }, size: { value: new THREE.Vector2(W, H) }, whole: { value: 0 } },
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending
    })
    const scene = new THREE.Scene()
    const mesh = new THREE.Mesh(geo, mat)
    mesh.frustumCulled = false
    scene.add(mesh)
    const camera = new THREE.OrthographicCamera()
    const target = new THREE.WebGLRenderTarget(W, H, { depthBuffer: false, type: THREE.UnsignedByteType, format: THREE.RGBAFormat })
    const prevTarget = gl.getRenderTarget()
    const prevColor = gl.getClearColor(new THREE.Color())
    const prevAlpha = gl.getClearAlpha()
    const prevAuto = gl.autoClear
    const prevShadow = gl.shadowMap.autoUpdate
    const pix = new Uint8Array(W * H * 4)
    const cov = new Uint8Array(W * H * 4)
    try {
      gl.shadowMap.autoUpdate = false
      gl.autoClear = false
      gl.setRenderTarget(target)
      gl.setClearColor(0x000000, 0)
      gl.clear(true, false, false)
      gl.render(scene, camera)
      gl.readRenderTargetPixels(target, 0, 0, W, H, pix)
      mat.uniforms.map.value = texMask
      mat.uniforms.whole.value = mask ? 0 : 1
      gl.clear(true, false, false)
      gl.render(scene, camera)
      gl.readRenderTargetPixels(target, 0, 0, W, H, cov)
    } finally {
      gl.setRenderTarget(prevTarget)
      gl.setClearColor(prevColor, prevAlpha)
      gl.autoClear = prevAuto
      gl.shadowMap.autoUpdate = prevShadow
      geo.dispose()
      mat.dispose()
      texPix.dispose()
      texMask.dispose()
      target.dispose()
    }
    // Premultiplied to straight alpha; the cover keeps its alpha only.
    for (let i = 0; i < W * H; i++) {
      const a = pix[i * 4 + 3]
      if (a) {
        const k = 255 / a
        pix[i * 4] = Math.min(255, Math.round(pix[i * 4] * k))
        pix[i * 4 + 1] = Math.min(255, Math.round(pix[i * 4 + 1] * k))
        pix[i * 4 + 2] = Math.min(255, Math.round(pix[i * 4 + 2] * k))
      }
      const m = cov[i * 4 + 3]
      cov[i * 4] = cov[i * 4 + 1] = cov[i * 4 + 2] = 255
      cov[i * 4 + 3] = m
    }
    const pixels = createCanvas(W, H)
    ctx2d(pixels).putImageData(new ImageData(new Uint8ClampedArray(pix.buffer), W, H), 0, 0)
    const cover = createCanvas(W, H)
    ctx2d(cover).putImageData(new ImageData(new Uint8ClampedArray(cov.buffer), W, H), 0, 0)
    return { pixels, cover, triangles: count, skipped }
  }
}
