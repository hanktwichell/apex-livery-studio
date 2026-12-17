import * as THREE from 'three'
import { createCanvas, ctx2d } from '../doc/document'

// Draws a model's livery UV layout: the wireframe guide layer and the area the UVs cover
// (for a generated "Mask (Disable for export)" layer).

export interface UvRasterOptions {
  width: number
  height: number
  flipY: boolean
  uvChannel: 0 | 1
  /** Which meshes count as livery parts. */
  include: (mesh: THREE.Mesh) => boolean
}

function forEachTriangle(object: THREE.Object3D, opts: UvRasterOptions, fn: (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) => void): void {
  const { width: W, height: H, flipY } = opts
  object.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!mesh.isMesh || !opts.include(mesh)) return
    const g = mesh.geometry
    const uv = g.getAttribute(opts.uvChannel === 1 ? 'uv1' : 'uv') as THREE.BufferAttribute | undefined
    if (!uv) return
    const idx = g.index
    const count = idx ? idx.count : uv.count
    const px = (i: number): [number, number] => {
      const u = uv.getX(i)
      const v = uv.getY(i)
      return [(u - Math.floor(u === 1 ? 0 : u)) * W, (flipY ? 1 - v : v) * H]
    }
    for (let t = 0; t + 2 < count; t += 3) {
      const a = px(idx ? idx.getX(t) : t)
      const b = px(idx ? idx.getX(t + 1) : t + 1)
      const c = px(idx ? idx.getX(t + 2) : t + 2)
      fn(a[0], a[1], b[0], b[1], c[0], c[1])
    }
  })
}

/** White wireframe on a clear canvas. */
export function drawUvWire(object: THREE.Object3D, opts: UvRasterOptions, lineWidth = 1.25): HTMLCanvasElement {
  const canvas = createCanvas(opts.width, opts.height)
  const ctx = ctx2d(canvas)
  ctx.strokeStyle = 'rgba(255,255,255,0.85)'
  ctx.lineWidth = lineWidth
  ctx.lineJoin = 'round'
  let n = 0
  ctx.beginPath()
  forEachTriangle(object, opts, (ax, ay, bx, by, cx, cy) => {
    ctx.moveTo(ax, ay)
    ctx.lineTo(bx, by)
    ctx.lineTo(cx, cy)
    ctx.closePath()
    if (++n % 4000 === 0) {
      ctx.stroke()
      ctx.beginPath()
    }
  })
  ctx.stroke()
  return canvas
}

/** Opaque where the UVs cover the texture (padded by `pad` pixels). */
export function drawUvCoverage(object: THREE.Object3D, opts: UvRasterOptions, pad = 6): HTMLCanvasElement {
  const canvas = createCanvas(opts.width, opts.height)
  const ctx = ctx2d(canvas)
  ctx.fillStyle = '#fff'
  ctx.strokeStyle = '#fff'
  ctx.lineWidth = pad * 2
  ctx.lineJoin = 'round'
  let n = 0
  ctx.beginPath()
  forEachTriangle(object, opts, (ax, ay, bx, by, cx, cy) => {
    ctx.moveTo(ax, ay)
    ctx.lineTo(bx, by)
    ctx.lineTo(cx, cy)
    ctx.closePath()
    if (++n % 4000 === 0) {
      ctx.fill()
      if (pad > 0) ctx.stroke()
      ctx.beginPath()
    }
  })
  ctx.fill()
  if (pad > 0) ctx.stroke()
  return canvas
}

/** Inverse of the coverage as a layer mask canvas (alpha 255 where nothing is mapped). */
export function coverageToOutsideMask(coverage: HTMLCanvasElement): HTMLCanvasElement {
  const mask = createCanvas(coverage.width, coverage.height)
  const ctx = ctx2d(mask)
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, mask.width, mask.height)
  ctx.globalCompositeOperation = 'destination-out'
  ctx.drawImage(coverage, 0, 0)
  return mask
}
