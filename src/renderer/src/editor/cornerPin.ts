/**
 * Corner pin: a logo's four corners moved one by one, so it can taper to fit a fin, a wing or a
 * door that narrows. The regular transform can't do that (it keeps opposite edges parallel).
 *
 * A pin is stored as the four corners in the logo's own box, as fractions (0,0 top-left to 1,1
 * bottom-right), so moving, scaling or rotating the logo afterwards keeps the pin. Drawing maps
 * the box with a perspective (homography): each pixel is looked up in the original through the
 * inverse map.
 *
 * The math is adapted from Clearcoat's warp.js (used with permission).
 */

export type Pt = [number, number]
/** Top-left, top-right, bottom-right, bottom-left. */
export type Quad = [Pt, Pt, Pt, Pt]

export const UNPINNED: Quad = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1]
]

export interface Homography {
  a: number
  b: number
  c: number
  d: number
  e: number
  f: number
  g: number
  i: number
}

/** True when the pin leaves the box as it is. */
export function isUnpinned(pin: Quad | undefined | null): boolean {
  if (!pin) return true
  return pin.every((p, k) => Math.abs(p[0] - UNPINNED[k][0]) < 1e-6 && Math.abs(p[1] - UNPINNED[k][1]) < 1e-6)
}

/** The map from the unit square onto `q`, or null when the corners are degenerate. */
export function homography(q: Quad): Homography | null {
  const [p0, p1, p2, p3] = q
  const A = [
    [0, 0, 1, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 1, 0, 0],
    [1, 0, 1, 0, 0, 0, -p1[0], 0],
    [0, 0, 0, 1, 0, 1, -p1[1], 0],
    [1, 1, 1, 0, 0, 0, -p2[0], -p2[0]],
    [0, 0, 0, 1, 1, 1, -p2[1], -p2[1]],
    [0, 1, 1, 0, 0, 0, 0, -p3[0]],
    [0, 0, 0, 0, 1, 1, 0, -p3[1]]
  ]
  const b = [p0[0], p0[1], p1[0], p1[1], p2[0], p2[1], p3[0], p3[1]]
  const n = 8
  for (let i = 0; i < n; i++) {
    let piv = i
    for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[piv][i])) piv = r
    if (Math.abs(A[piv][i]) < 1e-12) return null
    ;[A[i], A[piv]] = [A[piv], A[i]]
    ;[b[i], b[piv]] = [b[piv], b[i]]
    for (let r = 0; r < n; r++) {
      if (r === i) continue
      const f = A[r][i] / A[i][i]
      if (!f) continue
      for (let c = i; c < n; c++) A[r][c] -= f * A[i][c]
      b[r] -= f * b[i]
    }
  }
  const h = b.map((v, i) => v / A[i][i])
  return { a: h[0], b: h[1], c: h[2], d: h[3], e: h[4], f: h[5], g: h[6], i: h[7] }
}

export function project(H: Homography, u: number, v: number): Pt {
  const w = H.g * u + H.i * v + 1
  return [(H.a * u + H.b * v + H.c) / w, (H.d * u + H.e * v + H.f) / w]
}

/** True when the four corners make a shape that can be drawn: no crossed edges, no folds. */
export function isConvexQuad(q: Quad): boolean {
  let sign = 0
  for (let k = 0; k < 4; k++) {
    const a = q[k]
    const b = q[(k + 1) % 4]
    const c = q[(k + 2) % 4]
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
    if (Math.abs(cross) < 1e-9) return false
    const s = Math.sign(cross)
    if (sign && s !== sign) return false
    sign = s
  }
  return true
}

/** The pin's corners in document space, through the box's placement `map` (box pixels to document). */
export function pinnedCorners(pin: Quad, w: number, h: number, map: (x: number, y: number) => Pt): Quad {
  return pin.map(([u, v]) => map(u * w, v * h)) as Quad
}

/** The inverse map, from a point on the quad back to the unit square, as a 3x3 row-major matrix. */
export function inverseHomography(H: Homography): number[] | null {
  const m = [H.a, H.b, H.c, H.d, H.e, H.f, H.g, H.i, 1]
  const [a, b, c, d, e, f, g, h, k] = m
  const A = e * k - f * h
  const B = -(d * k - f * g)
  const C = d * h - e * g
  const det = a * A + b * B + c * C
  if (Math.abs(det) < 1e-12) return null
  return [A, -(b * k - c * h), b * f - c * e, B, a * k - c * g, -(a * f - c * d), C, -(a * h - b * g), a * e - b * d].map((v) => v / det)
}

/**
 * Warps premultiplied-free RGBA source pixels (sw x sh) onto the quad `q`, writing into the
 * RGBA `out` (ow x oh), whose pixel (0,0) sits at (ox, oy) in the quad's space. Each output pixel
 * is looked up in the source through the inverse map and sampled bilinearly, with the source
 * taken as transparent outside, so the edges come out smooth and the inside has no seams.
 * Returns false when the corners can't be drawn.
 */
export function warpPixels(src: Uint8ClampedArray, sw: number, sh: number, q: Quad, out: Uint8ClampedArray, ow: number, oh: number, ox = 0, oy = 0): boolean {
  const H = homography(q)
  if (!H || !isConvexQuad(q)) return false
  const inv = inverseHomography(H)
  if (!inv) return false
  const [m0, m1, m2, m3, m4, m5, m6, m7, m8] = inv
  // Only the rows and columns the quad covers.
  const xs = q.map((p) => p[0] - ox)
  const ys = q.map((p) => p[1] - oy)
  const x0 = Math.max(0, Math.floor(Math.min(...xs)) - 1)
  const x1 = Math.min(ow, Math.ceil(Math.max(...xs)) + 1)
  const y0 = Math.max(0, Math.floor(Math.min(...ys)) - 1)
  const y1 = Math.min(oh, Math.ceil(Math.max(...ys)) + 1)
  const at = (x: number, y: number, ch: number): number => (x < 0 || y < 0 || x >= sw || y >= sh ? 0 : src[(y * sw + x) * 4 + ch])
  for (let y = y0; y < y1; y++) {
    const py = y + 0.5 + oy
    for (let x = x0; x < x1; x++) {
      const px = x + 0.5 + ox
      const w = m6 * px + m7 * py + m8
      if (w <= 0) continue
      const u = (m0 * px + m1 * py + m2) / w
      const v = (m3 * px + m4 * py + m5) / w
      if (u < -0.01 || v < -0.01 || u > 1.01 || v > 1.01) continue
      const fx = u * sw - 0.5
      const fy = v * sh - 0.5
      const ix = Math.floor(fx)
      const iy = Math.floor(fy)
      const tx = fx - ix
      const ty = fy - iy
      const w00 = (1 - tx) * (1 - ty)
      const w10 = tx * (1 - ty)
      const w01 = (1 - tx) * ty
      const w11 = tx * ty
      const a00 = at(ix, iy, 3) * w00
      const a10 = at(ix + 1, iy, 3) * w10
      const a01 = at(ix, iy + 1, 3) * w01
      const a11 = at(ix + 1, iy + 1, 3) * w11
      const a = a00 + a10 + a01 + a11
      if (a <= 0) continue
      const o = (y * ow + x) * 4
      // Weighted by alpha, so transparent pixels outside don't darken the edge.
      for (let ch = 0; ch < 3; ch++) out[o + ch] = (at(ix, iy, ch) * a00 + at(ix + 1, iy, ch) * a10 + at(ix, iy + 1, ch) * a01 + at(ix + 1, iy + 1, ch) * a11) / a
      out[o + 3] = a
    }
  }
  return true
}

/** The size to draw the source at before warping: about the size it ends up, so it is neither blurry nor aliased. */
export function pinSourceSize(q: Quad, iw: number, ih: number, natural?: { w: number; h: number }): { w: number; h: number } {
  const len = (a: Pt, b: Pt): number => Math.hypot(b[0] - a[0], b[1] - a[1])
  let w = Math.max(len(q[0], q[1]), len(q[3], q[2]))
  let h = Math.max(len(q[0], q[3]), len(q[1], q[2]))
  // A raster original is not drawn bigger than it is.
  if (natural) {
    w = Math.min(w, natural.w)
    h = Math.min(h, natural.h)
  }
  const cap = 8192 / Math.max(w, h, 1)
  if (cap < 1) {
    w *= cap
    h *= cap
  }
  return { w: Math.max(1, Math.ceil(w)), h: Math.max(1, Math.ceil(h || (w * ih) / iw)) }
}
