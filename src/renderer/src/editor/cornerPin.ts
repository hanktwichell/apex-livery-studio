/**
 * Corner pin: a logo's four corners moved one by one, so it can taper to fit a fin, a wing or a
 * door that narrows. The regular transform can't do that (it keeps opposite edges parallel).
 *
 * A pin is stored as the four corners in the logo's own box, as fractions (0,0 top-left to 1,1
 * bottom-right), so moving, scaling or rotating the logo afterwards keeps the pin. Drawing maps
 * the box with a perspective (homography): the box is cut into a grid and each cell drawn as two
 * flat triangles, close enough to a true perspective draw at this many cells.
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

export const PIN_GRID = 18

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

/** Draws one source triangle onto one destination triangle, half a pixel larger so cells meet without hairlines. */
function triangle(g: CanvasRenderingContext2D, img: CanvasImageSource, iw: number, ih: number, s0: Pt, s1: Pt, s2: Pt, d0: Pt, d1: Pt, d2: Pt): void {
  const den = (s1[0] - s0[0]) * (s2[1] - s0[1]) - (s2[0] - s0[0]) * (s1[1] - s0[1])
  if (Math.abs(den) < 1e-9) return
  const a = ((d1[0] - d0[0]) * (s2[1] - s0[1]) - (d2[0] - d0[0]) * (s1[1] - s0[1])) / den
  const b = ((d2[0] - d0[0]) * (s1[0] - s0[0]) - (d1[0] - d0[0]) * (s2[0] - s0[0])) / den
  const c = ((d1[1] - d0[1]) * (s2[1] - s0[1]) - (d2[1] - d0[1]) * (s1[1] - s0[1])) / den
  const d = ((d2[1] - d0[1]) * (s1[0] - s0[0]) - (d1[1] - d0[1]) * (s2[0] - s0[0])) / den
  const cx = (d0[0] + d1[0] + d2[0]) / 3
  const cy = (d0[1] + d1[1] + d2[1]) / 3
  const grow = (p: Pt): Pt => {
    const dx = p[0] - cx
    const dy = p[1] - cy
    const len = Math.hypot(dx, dy) || 1
    return [p[0] + (dx / len) * 0.5, p[1] + (dy / len) * 0.5]
  }
  const g0 = grow(d0)
  const g1 = grow(d1)
  const g2 = grow(d2)
  g.save()
  g.beginPath()
  g.moveTo(g0[0], g0[1])
  g.lineTo(g1[0], g1[1])
  g.lineTo(g2[0], g2[1])
  g.closePath()
  g.clip()
  g.transform(a, c, b, d, d0[0] - a * s0[0] - b * s0[1], d0[1] - c * s0[0] - d * s0[1])
  g.drawImage(img, 0, 0, iw, ih)
  g.restore()
}

/**
 * Draws `img` (drawn at iw x ih) so its corners land on `q`, in the context's current space.
 * Returns false when the corners can't be drawn.
 */
export function drawPinned(g: CanvasRenderingContext2D, img: CanvasImageSource, iw: number, ih: number, q: Quad): boolean {
  const H = homography(q)
  if (!H || !isConvexQuad(q)) return false
  const pts: Pt[][] = []
  for (let r = 0; r <= PIN_GRID; r++) {
    const row: Pt[] = []
    for (let c = 0; c <= PIN_GRID; c++) row.push(project(H, c / PIN_GRID, r / PIN_GRID))
    pts.push(row)
  }
  for (let r = 0; r < PIN_GRID; r++) {
    for (let c = 0; c < PIN_GRID; c++) {
      const u0 = (c / PIN_GRID) * iw
      const u1 = ((c + 1) / PIN_GRID) * iw
      const v0 = (r / PIN_GRID) * ih
      const v1 = ((r + 1) / PIN_GRID) * ih
      const d00 = pts[r][c]
      const d10 = pts[r][c + 1]
      const d11 = pts[r + 1][c + 1]
      const d01 = pts[r + 1][c]
      triangle(g, img, iw, ih, [u0, v0], [u1, v0], [u1, v1], d00, d10, d11)
      triangle(g, img, iw, ih, [u0, v0], [u1, v1], [u0, v1], d00, d11, d01)
    }
  }
  return true
}
