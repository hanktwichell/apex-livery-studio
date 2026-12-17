// Distance from each pixel to the edge of an anti-aliased shape, to a fraction of a pixel, for
// outlines of an even width around type. Stefan Gustavson's anti-aliased Euclidean distance
// transform (edtaa3, public domain): the edge is placed inside each partly covered pixel from its
// coverage and the local gradient, and the nearest edge pixel is carried across the image in two
// sweeps. The sweeps start from each pixel's nearest covered pixel, found exactly by Felzenszwalb and
// Huttenlocher's transform, so one pass of them settles the rest: further passes changed nothing
// measurable in tests.

const SQRT2 = Math.SQRT2
const FAR = 1e6
const INF = 1e20

/** Distance from a pixel's centre to the edge inside it, given the edge's normal and the coverage. */
function edgeDf(gx: number, gy: number, a: number): number {
  if (gx === 0 || gy === 0) return 0.5 - a
  const gl = Math.sqrt(gx * gx + gy * gy)
  gx = Math.abs(gx / gl)
  gy = Math.abs(gy / gl)
  if (gx < gy) {
    const t = gx
    gx = gy
    gy = t
  }
  const a1 = (0.5 * gy) / gx
  if (a < a1) return 0.5 * (gx + gy) - Math.sqrt(2 * gx * gy * a)
  if (a < 1 - a1) return (0.5 - a) * gx
  return -0.5 * (gx + gy) + Math.sqrt(2 * gx * gy * (1 - a))
}

/** The arrays one transform works on. */
interface Field {
  a: Float32Array
  gx: Float32Array
  gy: Float32Array
  dist: Float32Array
  /** Offset from each pixel to the edge pixel nearest it: nearest = i - dx - dy * w. */
  dx: Int32Array
  dy: Int32Array
  /** 1 for pixels left as they start: inside the shape, or too far out to need it. */
  fixed: Uint8Array
  w: number
}

/** Tries the way to the edge through neighbour c for pixel i, which is (ox, oy) from c. */
function test(f: Field, i: number, c: number, ox: number, oy: number): void {
  const w = f.w
  const cx = f.dx[c]
  const cy = f.dy[c]
  const e = c - cx - cy * w
  // The same edge pixel as i's own: nothing new.
  if (e === i - f.dx[i] - f.dy[i] * w) return
  let v = f.a[e]
  if (!(v > 0)) return
  if (v > 1) v = 1
  const nx = cx + ox
  const ny = cy + oy
  const di = Math.sqrt(nx * nx + ny * ny)
  const old = f.dist[i]
  // The edge is within a pixel's half-diagonal of e's centre.
  if (di - 0.75 >= old) return
  const d = di + edgeDf(nx, ny, v)
  if (d >= old - 1e-3) return
  f.dx[i] = nx
  f.dy[i] = ny
  f.dist[i] = d
}

/** Row y from the row above and the left, then from the right. */
function down(f: Field, y: number): void {
  const w = f.w
  const fixed = f.fixed
  let i = y * w
  if (!fixed[i]) {
    test(f, i, i - w, 0, 1)
    test(f, i, i - w + 1, -1, 1)
  }
  i++
  for (let x = 1; x < w - 1; x++, i++) {
    if (fixed[i]) continue
    test(f, i, i - 1, 1, 0)
    test(f, i, i - w - 1, 1, 1)
    test(f, i, i - w, 0, 1)
    test(f, i, i - w + 1, -1, 1)
  }
  if (!fixed[i]) {
    test(f, i, i - 1, 1, 0)
    test(f, i, i - w - 1, 1, 1)
    test(f, i, i - w, 0, 1)
  }
  i = y * w + w - 2
  for (let x = w - 2; x >= 0; x--, i--) {
    if (fixed[i]) continue
    test(f, i, i + 1, -1, 0)
  }
}

/** Row y from the row below and the right, then from the left. */
function up(f: Field, y: number): void {
  const w = f.w
  const fixed = f.fixed
  let i = y * w + w - 1
  if (!fixed[i]) {
    test(f, i, i + w, 0, -1)
    test(f, i, i + w - 1, 1, -1)
  }
  i--
  for (let x = w - 2; x > 0; x--, i--) {
    if (fixed[i]) continue
    test(f, i, i + 1, -1, 0)
    test(f, i, i + w + 1, -1, -1)
    test(f, i, i + w, 0, -1)
    test(f, i, i + w - 1, 1, -1)
  }
  if (!fixed[i]) {
    test(f, i, i + 1, -1, 0)
    test(f, i, i + w + 1, -1, -1)
    test(f, i, i + w, 0, -1)
  }
  i = y * w + 1
  for (let x = 1; x < w; x++, i++) {
    if (fixed[i]) continue
    test(f, i, i - 1, 1, 0)
  }
}

/**
 * The covered pixel (index) nearest each pixel's centre, or -1 when nothing is covered
 * (Felzenszwalb and Huttenlocher: the nearest covered row in each column, then along each row the
 * lower envelope of the columns' parabolas).
 */
function nearestCovered(a: Float32Array, w: number, h: number): Int32Array {
  const n = w * h
  const row = new Int32Array(n).fill(-1)
  for (let x = 0; x < w; x++) {
    let last = -1
    for (let y = 0, i = x; y < h; y++, i += w) {
      if (a[i] > 0) last = y
      row[i] = last
    }
    last = -1
    for (let y = h - 1, i = y * w + x; y >= 0; y--, i -= w) {
      if (a[i] > 0) last = y
      const r = row[i]
      if (last >= 0 && (r < 0 || last - y < y - r)) row[i] = last
    }
  }
  const near = new Int32Array(n).fill(-1)
  const fq = new Float64Array(w)
  const v = new Int32Array(w)
  const z = new Float64Array(w + 1)
  for (let y = 0; y < h; y++) {
    const o = y * w
    let k = -1
    for (let q = 0; q < w; q++) {
      const r = row[o + q]
      if (r < 0) continue
      const g = (r - y) * (r - y)
      fq[q] = g
      let s = -INF
      while (k >= 0) {
        const p = v[k]
        s = (g + q * q - (fq[p] + p * p)) / (2 * (q - p))
        if (s > z[k]) break
        k--
      }
      k++
      v[k] = q
      z[k] = k === 0 ? -INF : s
      z[k + 1] = INF
    }
    if (k < 0) continue
    let j = 0
    for (let q = 0; q < w; q++) {
      while (z[j + 1] < q) j++
      const p = v[j]
      near[o + q] = row[o + p] * w + p
    }
  }
  return near
}

/**
 * For coverage `a` (0..1, w x h), the distance in px from each pixel's centre to the shape's
 * edge outside it; 0 inside. Distances past `limit` are not needed and come out as more than it.
 */
export function edgeDistance(a: Float32Array, w: number, h: number, limit = Infinity): Float32Array {
  const n = w * h
  const gx = new Float32Array(n)
  const gy = new Float32Array(n)
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const k = y * w + x
      const v = a[k]
      if (v <= 0 || v >= 1) continue
      const ex = -a[k - w - 1] - SQRT2 * a[k - 1] - a[k + w - 1] + a[k - w + 1] + SQRT2 * a[k + 1] + a[k + w + 1]
      const ey = -a[k - w - 1] - SQRT2 * a[k - w] - a[k - w + 1] + a[k + w - 1] + SQRT2 * a[k + w] + a[k + w + 1]
      const l = Math.sqrt(ex * ex + ey * ey)
      if (l > 0) {
        gx[k] = ex / l
        gy[k] = ey / l
      }
    }
  }
  const near = nearestCovered(a, w, h)
  const dist = new Float32Array(n)
  const dx = new Int32Array(n)
  const dy = new Int32Array(n)
  const fixed = new Uint8Array(n)
  const band = limit + 3
  for (let i = 0; i < n; i++) {
    const v = a[i]
    if (v >= 1) {
      fixed[i] = 1
      continue
    }
    if (v > 0) {
      dist[i] = edgeDf(gx[i], gy[i], v)
      continue
    }
    const e = near[i]
    if (e < 0) {
      dist[i] = FAR
      fixed[i] = 1
      continue
    }
    const x = i % w
    const ex = e % w
    const ox = x - ex
    const oy = (i - x - e + ex) / w
    dx[i] = ox
    dy[i] = oy
    const di = Math.sqrt(ox * ox + oy * oy)
    dist[i] = di + edgeDf(ox, oy, a[e] > 1 ? 1 : a[e])
    if (di > band) fixed[i] = 1
  }
  const f: Field = { a, gx, gy, dist, dx, dy, fixed, w }
  for (let y = 1; y < h; y++) down(f, y)
  for (let y = h - 2; y >= 0; y--) up(f, y)
  for (let i = 0; i < n; i++) if (dist[i] < 0) dist[i] = 0
  return dist
}
