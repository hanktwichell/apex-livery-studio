// Sharpen Logo: turns a small or blurry logo picture into clean vector shapes.
//
// 1. The logo's colors are found (k-means in Lab, starting from the most common colors), and
//    the in-between shades that antialiasing and JPEG make are dropped, so a red-on-white logo
//    comes out as red and white, not five pinks.
// 2. The background is found from the picture's border (transparency, or the color most of the
//    border is) and left out. The same color inside the logo is left out where it is a hole (the
//    middle of an O) and kept where it is part of the design (letters cut into a plate).
// 3. Each pixel is split between its two nearest colors by where it sits between them, which
//    puts every edge where the antialiasing says it is, to a fraction of a pixel.
// 4. The colors are stacked largest first, each shape covering the colors above it too, so no
//    gaps open between neighbors. Each shape's edge is followed on a finer grid (bicubic, then
//    marching squares), square corners are put back where two straight runs meet, and the edge
//    is fitted with cubic curves (Schneider's method) and straight lines.
//
// The result is an SVG of one path per color directly under the root, absolute M, L, C and Z
// only, the same form the pen tool reads and edits (see vectorPath.ts). No imports: the tests
// run this file in Node.

export interface TraceOptions {
  /** How many colors the logo has, not counting the background. 0 finds them. */
  colors?: number
  /** Leave the background out. */
  removeBackground?: boolean
  /**
   * The background's color where the logo encloses it: kept (white letters in a red box),
   * cleared (the hole of an O), or 'auto' to keep it where it touches two logo colors or sits
   * in a plate (a box, or a round badge holding several shapes) and clear it elsewhere.
   */
  keepInside?: boolean | 'auto'
  /** 0 keeps every bend, 1 rounds the most. */
  smooth?: number
  /** Shapes smaller than this many source pixels are dropped. */
  minArea?: number
}

export interface TraceColor {
  hex: string
  /** Share of the logo's pixels, 0 to 1. */
  share: number
}

export interface TraceResult {
  svg: string
  width: number
  height: number
  /** The logo's colors from the bottom shape up. */
  colors: TraceColor[]
  /** The background found from the border: a color, 'transparent', or null if there is none. */
  background: string | null
  /** Whether the background was left out. */
  backgroundRemoved: boolean
  /** How many closed outlines the paths hold. */
  outlines: number
}

type Vec = [number, number]
type Lab = [number, number, number]

// ---------------------------------------------------------------- color

const LIN = new Float64Array(256)
for (let i = 0; i < 256; i++) {
  const c = i / 255
  LIN[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
}

export function rgbToLab(r: number, g: number, b: number): Lab {
  const R = LIN[r]
  const G = LIN[g]
  const B = LIN[b]
  const x = (0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / 0.95047
  const y = 0.2126729 * R + 0.7151522 * G + 0.072175 * B
  const z = (0.0193339 * R + 0.119192 * G + 0.9503041 * B) / 1.08883
  const f = (t: number): number => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
  const fx = f(x)
  const fy = f(y)
  const fz = f(z)
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)]
}

const dist2 = (a: Lab, b: Lab): number => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2

function hex(r: number, g: number, b: number): string {
  return '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')
}

interface Cluster {
  lab: Lab
  /** Pixels (weighted by alpha) nearest to it. */
  n: number
}

/** Moves each center to the mean of the samples nearest it. */
function kmeans(samples: Float64Array, weights: Float64Array, centers: Cluster[], rounds: number): void {
  const k = centers.length
  const m = weights.length
  for (let it = 0; it < rounds; it++) {
    const sum = new Float64Array(k * 3)
    const cnt = new Float64Array(k)
    for (let i = 0; i < m; i++) {
      const L = samples[i * 3]
      const A = samples[i * 3 + 1]
      const B = samples[i * 3 + 2]
      let best = 0
      let bd = Infinity
      for (let c = 0; c < k; c++) {
        const p = centers[c].lab
        const d = (L - p[0]) ** 2 + (A - p[1]) ** 2 + (B - p[2]) ** 2
        if (d < bd) {
          bd = d
          best = c
        }
      }
      const w = weights[i]
      sum[best * 3] += L * w
      sum[best * 3 + 1] += A * w
      sum[best * 3 + 2] += B * w
      cnt[best] += w
    }
    let moved = 0
    for (let c = 0; c < k; c++) {
      centers[c].n = cnt[c]
      if (!cnt[c]) continue
      const nl: Lab = [sum[c * 3] / cnt[c], sum[c * 3 + 1] / cnt[c], sum[c * 3 + 2] / cnt[c]]
      moved = Math.max(moved, dist2(nl, centers[c].lab))
      centers[c].lab = nl
    }
    if (moved < 0.01) break
  }
}

/** How far c sits from the segment a-b, and where along it (0 at a, 1 at b). */
function onSegment(c: Lab, a: Lab, b: Lab): { d: number; t: number } {
  const ab: Lab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  const len2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2
  if (!len2) return { d: Math.sqrt(dist2(a, c)), t: 0 }
  const t = ((c[0] - a[0]) * ab[0] + (c[1] - a[1]) * ab[1] + (c[2] - a[2]) * ab[2]) / len2
  const tc = Math.max(0, Math.min(1, t))
  const p: Lab = [a[0] + ab[0] * tc, a[1] + ab[1] * tc, a[2] + ab[2] * tc]
  return { d: Math.sqrt(dist2(p, c)), t }
}

/**
 * The logo's colors. Starts from the most common distinct colors, then drops what is only
 * a blend of two others (antialiased edges, JPEG halos), what is too rare to be a color of
 * the logo, and joins colors too close to tell apart.
 */
function findColors(samples: Float64Array, weights: Float64Array, want: number): Cluster[] {
  const m = weights.length
  let total = 0
  for (let i = 0; i < m; i++) total += weights[i]
  // Histogram on a coarse Lab grid, then the most common cells that are distinct.
  const cells = new Map<number, { n: number; l: number; a: number; b: number }>()
  for (let i = 0; i < m; i++) {
    const L = samples[i * 3]
    const A = samples[i * 3 + 1]
    const B = samples[i * 3 + 2]
    const key = (Math.round(L / 6) * 64 + Math.round(A / 8) + 32) * 64 + Math.round(B / 8) + 32
    const c = cells.get(key)
    const w = weights[i]
    if (c) {
      c.n += w
      c.l += L * w
      c.a += A * w
      c.b += B * w
    } else cells.set(key, { n: w, l: L * w, a: A * w, b: B * w })
  }
  const ranked = [...cells.values()].sort((x, y) => y.n - x.n)
  const centers: Cluster[] = []
  for (const c of ranked) {
    if (c.n < total * 0.002 && centers.length >= Math.max(2, want)) break
    const lab: Lab = [c.l / c.n, c.a / c.n, c.b / c.n]
    if (centers.some((x) => dist2(x.lab, lab) < 14 * 14)) continue
    centers.push({ lab, n: c.n })
    if (centers.length >= 20) break
  }
  if (!centers.length) return [{ lab: [0, 0, 0], n: 1 }]
  kmeans(samples, weights, centers, 12)

  // Prune: blends, rare colors and near twins.
  for (;;) {
    let drop = -1
    // Near twins first: join the smaller into the larger.
    let close = Infinity
    for (let i = 0; i < centers.length; i++)
      for (let j = i + 1; j < centers.length; j++) {
        const d = Math.sqrt(dist2(centers[i].lab, centers[j].lab))
        if (d < 10 && d < close) {
          close = d
          drop = centers[i].n < centers[j].n ? i : j
        }
      }
    if (drop < 0 && centers.length > 2) {
      // A blend: between two bigger colors and not far off the line joining them.
      let worst = Infinity
      for (let c = 0; c < centers.length; c++) {
        for (let i = 0; i < centers.length; i++)
          for (let j = i + 1; j < centers.length; j++) {
            if (i === c || j === c) continue
            if (centers[i].n < centers[c].n * 0.8 || centers[j].n < centers[c].n * 0.8) continue
            const s = onSegment(centers[c].lab, centers[i].lab, centers[j].lab)
            const span = Math.sqrt(dist2(centers[i].lab, centers[j].lab))
            if (s.t > 0.08 && s.t < 0.92 && s.d < Math.max(6, span * 0.16) && s.d / span < worst) {
              worst = s.d / span
              drop = c
            }
          }
      }
    }
    if (drop < 0 && centers.length > 1) {
      let small = Infinity
      for (let c = 0; c < centers.length; c++)
        if (centers[c].n < total * 0.004 && centers[c].n < small) {
          small = centers[c].n
          drop = c
        }
    }
    if (drop < 0 && want > 0 && centers.length > want) {
      // Asked for fewer: the rarest goes.
      let small = Infinity
      for (let c = 0; c < centers.length; c++)
        if (centers[c].n < small) {
          small = centers[c].n
          drop = c
        }
    }
    if (drop < 0) break
    centers.splice(drop, 1)
    kmeans(samples, weights, centers, 6)
  }
  // Asked for more than were found: add the samples worst served, one at a time.
  while (want > 0 && centers.length < want) {
    let far = -1
    let fd = 0
    for (let i = 0; i < m; i += 1) {
      const s: Lab = [samples[i * 3], samples[i * 3 + 1], samples[i * 3 + 2]]
      let bd = Infinity
      for (const c of centers) bd = Math.min(bd, dist2(c.lab, s))
      if (bd > fd) {
        fd = bd
        far = i
      }
    }
    if (far < 0 || fd < 4) break
    centers.push({ lab: [samples[far * 3], samples[far * 3 + 1], samples[far * 3 + 2]], n: 0 })
    kmeans(samples, weights, centers, 8)
  }
  return centers
}

// ---------------------------------------------------------------- fields

function gaussBlur(f: Float32Array, w: number, h: number, sigma: number): Float32Array {
  if (sigma <= 0.05) return f
  const r = Math.max(1, Math.ceil(sigma * 3))
  const k = new Float32Array(r * 2 + 1)
  let s = 0
  for (let i = -r; i <= r; i++) s += k[i + r] = Math.exp((-i * i) / (2 * sigma * sigma))
  for (let i = 0; i < k.length; i++) k[i] /= s
  const tmp = new Float32Array(w * h)
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let v = 0
      for (let i = -r; i <= r; i++) {
        const xx = x + i
        if (xx >= 0 && xx < w) v += f[y * w + xx] * k[i + r]
      }
      tmp[y * w + x] = v
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let v = 0
      for (let i = -r; i <= r; i++) {
        const yy = y + i
        if (yy >= 0 && yy < h) v += tmp[yy * w + x] * k[i + r]
      }
      out[y * w + x] = v
    }
  return out
}

function cubicW(t: number): [number, number, number, number] {
  // Catmull-Rom weights for the samples at -1, 0, 1, 2.
  const t2 = t * t
  const t3 = t2 * t
  return [(-t3 + 2 * t2 - t) / 2, (3 * t3 - 5 * t2 + 2) / 2, (-3 * t3 + 4 * t2 + t) / 2, (t3 - t2) / 2]
}

/**
 * The field sampled on a grid f times finer, covering one pixel past each side, with the
 * outer ring at zero so every outline closes. Grid point i sits at source x = -1 + (i + 0.5) / f.
 */
function upsample(src: Float32Array, w: number, h: number, f: number): { g: Float32Array; gw: number; gh: number } {
  const gw = (w + 2) * f
  const gh = (h + 2) * f
  const g = new Float32Array(gw * gh)
  const at = (x: number, y: number): number => (x < 0 || y < 0 || x >= w || y >= h ? 0 : src[y * w + x])
  // Source pixel x has its center at x + 0.5.
  const xi = new Int32Array(gw)
  const xw: [number, number, number, number][] = []
  for (let i = 0; i < gw; i++) {
    const u = -1 + (i + 0.5) / f - 0.5
    const b = Math.floor(u)
    xi[i] = b
    xw.push(cubicW(u - b))
  }
  const yi = new Int32Array(gh)
  const yw: [number, number, number, number][] = []
  for (let j = 0; j < gh; j++) {
    const v = -1 + (j + 0.5) / f - 0.5
    const b = Math.floor(v)
    yi[j] = b
    yw.push(cubicW(v - b))
  }
  const row = new Float32Array(gw * (h + 4))
  // Rows -2 .. h+1 of the source, resampled across.
  for (let y = -2; y < h + 2; y++)
    for (let i = 0; i < gw; i++) {
      const b = xi[i]
      const k = xw[i]
      row[(y + 2) * gw + i] = k[0] * at(b - 1, y) + k[1] * at(b, y) + k[2] * at(b + 1, y) + k[3] * at(b + 2, y)
    }
  for (let j = 1; j < gh - 1; j++) {
    const b = yi[j]
    const k = yw[j]
    for (let i = 1; i < gw - 1; i++) {
      const r = (yy: number): number => (yy < -2 || yy >= h + 2 ? 0 : row[(yy + 2) * gw + i])
      g[j * gw + i] = k[0] * r(b - 1) + k[1] * r(b) + k[2] * r(b + 1) + k[3] * r(b + 2)
    }
  }
  return { g, gw, gh }
}

/** Closed outlines where the grid crosses 0.5 (marching squares), in source pixels. */
function contours(g: Float32Array, gw: number, gh: number, f: number): Vec[][] {
  const iso = 0.5
  const X = (i: number): number => -1 + (i + 0.5) / f
  // Edge ids: 2 * (j * gw + i) for the edge right of grid point (i, j), +1 for the edge below it.
  const pt = new Map<number, Vec>()
  const point = (id: number): Vec => {
    let p = pt.get(id)
    if (p) return p
    const node = id >> 1
    const i = node % gw
    const j = (node - i) / gw
    const a = g[node]
    if (id & 1) {
      const b = g[node + gw]
      const t = (iso - a) / (b - a)
      p = [X(i), X(j) + t / f]
    } else {
      const b = g[node + 1]
      const t = (iso - a) / (b - a)
      p = [X(i) + t / f, X(j)]
    }
    pt.set(id, p)
    return p
  }
  const links = new Map<number, number[]>()
  const link = (a: number, b: number): void => {
    let la = links.get(a)
    if (!la) links.set(a, (la = []))
    la.push(b)
    let lb = links.get(b)
    if (!lb) links.set(b, (lb = []))
    lb.push(a)
  }
  for (let j = 0; j < gh - 1; j++)
    for (let i = 0; i < gw - 1; i++) {
      const n = j * gw + i
      const a = g[n] > iso ? 1 : 0
      const b = g[n + 1] > iso ? 2 : 0
      const c = g[n + gw + 1] > iso ? 4 : 0
      const d = g[n + gw] > iso ? 8 : 0
      const cs = a | b | c | d
      if (cs === 0 || cs === 15) continue
      const T = 2 * n
      const B = 2 * (n + gw)
      const L = 2 * n + 1
      const R = 2 * (n + 1) + 1
      const mid = (g[n] + g[n + 1] + g[n + gw] + g[n + gw + 1]) / 4 > iso
      switch (cs) {
        case 1:
        case 14:
          link(L, T)
          break
        case 2:
        case 13:
          link(T, R)
          break
        case 3:
        case 12:
          link(L, R)
          break
        case 4:
        case 11:
          link(R, B)
          break
        case 6:
        case 9:
          link(T, B)
          break
        case 7:
        case 8:
          link(L, B)
          break
        case 5:
          if (mid) {
            link(T, R)
            link(B, L)
          } else {
            link(L, T)
            link(R, B)
          }
          break
        case 10:
          if (mid) {
            link(L, T)
            link(R, B)
          } else {
            link(T, R)
            link(B, L)
          }
          break
      }
    }
  const loops: Vec[][] = []
  const used = new Set<number>()
  for (const start of links.keys()) {
    if (used.has(start)) continue
    const loop: Vec[] = []
    let prev = -1
    let cur = start
    for (;;) {
      used.add(cur)
      loop.push(point(cur))
      const ns = links.get(cur)!
      const next = ns[0] !== prev || ns.length < 2 ? ns[0] : ns[1]
      const alt = ns[0] === prev ? ns[1] : ns[0]
      const go = next === prev && alt !== undefined ? alt : next
      if (go === undefined || go === start || used.has(go)) break
      prev = cur
      cur = go
    }
    if (loop.length >= 3) loops.push(loop)
  }
  return loops
}

function area(p: Vec[]): number {
  let s = 0
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) s += (p[j][0] - p[i][0]) * (p[j][1] + p[i][1])
  return s / 2
}

// ---------------------------------------------------------------- corners

/**
 * Finds corners (sharp turns within about a pixel) and puts each back as a point where the
 * straight runs either side would meet, when they meet close by. Returns the outline and the
 * indices of its corners.
 */
function restoreCorners(p: Vec[], f: number, cornerDeg: number): { pts: Vec[]; corners: number[] } {
  const n = p.length
  const k = Math.max(2, Math.round(f * 2.5))
  if (n < k * 4) return { pts: p, corners: [] }
  const at = (i: number): Vec => p[((i % n) + n) % n]
  const turn = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const a = at(i - k)
    const b = at(i)
    const c = at(i + k)
    const ux = b[0] - a[0]
    const uy = b[1] - a[1]
    const vx = c[0] - b[0]
    const vy = c[1] - b[1]
    const lu = Math.hypot(ux, uy)
    const lv = Math.hypot(vx, vy)
    if (!lu || !lv) continue
    turn[i] = Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / (lu * lv)))) * (180 / Math.PI)
  }
  const cand: number[] = []
  for (let i = 0; i < n; i++) {
    if (turn[i] < cornerDeg) continue
    let peak = true
    for (let d = -k; d <= k && peak; d++) {
      if (!d) continue
      const t = turn[((i + d) % n + n) % n]
      if (t > turn[i] || (t === turn[i] && d < 0)) peak = false
    }
    if (peak) cand.push(i)
  }
  if (!cand.length) return { pts: p, corners: [] }
  // Each corner: lines through the runs before and after, met at their crossing.
  const out: Vec[] = []
  const corners: number[] = []
  const cut: { from: number; to: number; v: Vec }[] = []
  for (let ci = 0; ci < cand.length; ci++) {
    const i = cand[ci]
    const prevC = cand[(ci - 1 + cand.length) % cand.length]
    const nextC = cand[(ci + 1) % cand.length]
    const gapBefore = cand.length === 1 ? n : (i - prevC + n) % n
    const gapAfter = cand.length === 1 ? n : (nextC - i + n) % n
    const reach = Math.min(k * 3, Math.floor(gapBefore / 2), Math.floor(gapAfter / 2))
    const inner = Math.min(k, Math.max(1, reach - 1))
    let v: Vec = at(i)
    if (reach >= k + 2 && reach > inner) {
      const a0 = at(i - reach)
      const a1 = at(i - inner)
      const b0 = at(i + inner)
      const b1 = at(i + reach)
      const d1: Vec = [a1[0] - a0[0], a1[1] - a0[1]]
      const d2: Vec = [b1[0] - b0[0], b1[1] - b0[1]]
      const den = d1[0] * d2[1] - d1[1] * d2[0]
      // Only a real turn between two straight runs gets a sharp point.
      const ang = Math.acos(Math.max(-1, Math.min(1, dot(norm(d1), norm(d2))))) * (180 / Math.PI)
      if (Math.abs(den) > 1e-9 && ang >= 45) {
        const t = ((b0[0] - a1[0]) * d2[1] - (b0[1] - a1[1]) * d2[0]) / den
        const q: Vec = [a1[0] + d1[0] * t, a1[1] + d1[1] * t]
        if (Math.hypot(q[0] - at(i)[0], q[1] - at(i)[1]) < 2.5) v = q
      }
    }
    cut.push({ from: i - inner + 1, to: i + inner - 1, v })
  }
  // Rebuild: each corner's rounded arc is replaced by its corner point.
  const removed = new Uint8Array(n)
  const vertexAt = new Map<number, Vec>()
  cand.forEach((i, ci) => {
    const c = cut[ci]
    for (let j = c.from; j <= c.to; j++) removed[((j % n) + n) % n] = 1
    vertexAt.set(i, c.v)
  })
  for (let i = 0; i < n; i++) {
    const v = vertexAt.get(i)
    if (v) {
      corners.push(out.length)
      out.push(v)
    } else if (!removed[i]) out.push(p[i])
  }
  return { pts: out, corners }
}

// ---------------------------------------------------------------- curve fitting (Schneider)

type Bez = [Vec, Vec, Vec, Vec]

const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1]]
const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1]]
const mul = (a: Vec, s: number): Vec => [a[0] * s, a[1] * s]
const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1]
const len = (a: Vec): number => Math.hypot(a[0], a[1])
const norm = (a: Vec): Vec => {
  const l = len(a)
  return l ? [a[0] / l, a[1] / l] : [0, 0]
}

function bez(b: Bez, t: number): Vec {
  const u = 1 - t
  const a = u * u * u
  const c = 3 * u * u * t
  const d = 3 * u * t * t
  const e = t * t * t
  return [a * b[0][0] + c * b[1][0] + d * b[2][0] + e * b[3][0], a * b[0][1] + c * b[1][1] + d * b[2][1] + e * b[3][1]]
}

function bezD1(b: Bez, t: number): Vec {
  const u = 1 - t
  return add(add(mul(sub(b[1], b[0]), 3 * u * u), mul(sub(b[2], b[1]), 6 * u * t)), mul(sub(b[3], b[2]), 3 * t * t))
}

function bezD2(b: Bez, t: number): Vec {
  const u = 1 - t
  return add(mul(add(sub(b[2], mul(b[1], 2)), b[0]), 6 * u), mul(add(sub(b[3], mul(b[2], 2)), b[1]), 6 * t))
}

function chordParams(p: Vec[]): number[] {
  const u = [0]
  for (let i = 1; i < p.length; i++) u.push(u[i - 1] + len(sub(p[i], p[i - 1])))
  const L = u[u.length - 1] || 1
  return u.map((v) => v / L)
}

function generate(p: Vec[], u: number[], t1: Vec, t2: Vec): Bez {
  const p0 = p[0]
  const p3 = p[p.length - 1]
  let c00 = 0
  let c01 = 0
  let c11 = 0
  let x0 = 0
  let x1 = 0
  for (let i = 0; i < p.length; i++) {
    const t = u[i]
    const s = 1 - t
    const b0 = s * s * s
    const b1 = 3 * s * s * t
    const b2 = 3 * s * t * t
    const b3 = t * t * t
    const a1 = mul(t1, b1)
    const a2 = mul(t2, b2)
    c00 += dot(a1, a1)
    c01 += dot(a1, a2)
    c11 += dot(a2, a2)
    const tmp = sub(p[i], add(mul(p0, b0 + b1), mul(p3, b2 + b3)))
    x0 += dot(a1, tmp)
    x1 += dot(a2, tmp)
  }
  const det = c00 * c11 - c01 * c01
  const seg = len(sub(p3, p0))
  let al = det ? (x0 * c11 - x1 * c01) / det : 0
  let ar = det ? (c00 * x1 - c01 * x0) / det : 0
  const eps = 1e-6 * seg
  // Handles that reach far past the ends come from too few points to judge: use thirds.
  if (!det || al < eps || ar < eps || al > seg * 1.5 || ar > seg * 1.5) al = ar = seg / 3
  return [p0, add(p0, mul(t1, al)), add(p3, mul(t2, ar)), p3]
}

function maxError(p: Vec[], b: Bez, u: number[]): { err: number; at: number } {
  let err = 0
  let at = Math.floor(p.length / 2)
  for (let i = 1; i < p.length - 1; i++) {
    const d = len(sub(bez(b, u[i]), p[i])) ** 2
    if (d > err) {
      err = d
      at = i
    }
  }
  return { err, at }
}

function reparam(p: Vec[], b: Bez, u: number[]): number[] {
  return u.map((t, i) => {
    const d = sub(bez(b, t), p[i])
    const d1 = bezD1(b, t)
    const d2 = bezD2(b, t)
    const num = dot(d, d1)
    const den = dot(d1, d1) + dot(d, d2)
    if (!den) return t
    return Math.max(0, Math.min(1, t - num / den))
  })
}

function fitCubic(p: Vec[], t1: Vec, t2: Vec, tol: number, out: Bez[], depth = 0): void {
  if (p.length === 2) {
    const d = len(sub(p[1], p[0])) / 3
    out.push([p[0], add(p[0], mul(t1, d)), add(p[1], mul(t2, d)), p[1]])
    return
  }
  let u = chordParams(p)
  let b = generate(p, u, t1, t2)
  let { err, at } = maxError(p, b, u)
  const tol2 = tol * tol
  if (err < tol2) {
    out.push(b)
    return
  }
  if (err < tol2 * 16) {
    for (let i = 0; i < 6; i++) {
      u = reparam(p, b, u)
      b = generate(p, u, t1, t2)
      ;({ err, at } = maxError(p, b, u))
      if (err < tol2) {
        out.push(b)
        return
      }
    }
  }
  if (depth > 40 || p.length < 4) {
    out.push(b)
    return
  }
  at = Math.max(1, Math.min(p.length - 2, at))
  const tc = norm(sub(p[at - 1], p[at + 1]))
  fitCubic(p.slice(0, at + 1), t1, tc, tol, out, depth + 1)
  fitCubic(p.slice(at), mul(tc, -1), t2, tol, out, depth + 1)
}

/** Direction of travel at the end of a run of points, from a few points in. */
function tangentAt(p: Vec[], i: number, dir: 1 | -1, reach: number): Vec {
  const n = p.length
  const a = p[i]
  for (let s = reach; s >= 1; s--) {
    const j = i + dir * s
    if (j >= 0 && j < n) {
      const t = norm(sub(p[j], a))
      if (t[0] || t[1]) return t
    }
  }
  return [1, 0]
}

type Seg = { kind: 'L'; to: Vec } | { kind: 'C'; c1: Vec; c2: Vec; to: Vec }

/** A run of points as lines and curves. A run that is nearly straight is one line. */
function fitRun(p: Vec[], tol: number, reach: number, t1?: Vec, t2?: Vec): Seg[] {
  const a = p[0]
  const b = p[p.length - 1]
  const ab = sub(b, a)
  const L = len(ab)
  let straight = L > 0
  if (straight) {
    for (let i = 1; i < p.length - 1; i++) {
      const d = Math.abs((p[i][0] - a[0]) * ab[1] - (p[i][1] - a[1]) * ab[0]) / L
      if (d > Math.min(0.6, Math.max(tol * 0.7, L * 0.012))) {
        straight = false
        break
      }
    }
  }
  if (straight || p.length < 3) return [{ kind: 'L', to: b }]
  const out: Bez[] = []
  fitCubic(p, t1 ?? tangentAt(p, 0, 1, reach), t2 ?? tangentAt(p, p.length - 1, -1, reach), tol, out)
  return out.map((c) => ({ kind: 'C', c1: c[1], c2: c[2], to: c[3] }))
}

function fitOutline(loop: Vec[], f: number, cornerDeg: number, tol: number): { start: Vec; segs: Seg[] } {
  const { pts, corners } = restoreCorners(loop, f, cornerDeg)
  const n = pts.length
  const reach = Math.max(2, Math.round(f * 1.5))
  if (!corners.length) {
    // A smooth closed outline: start anywhere, with the same tangent at both ends.
    const ring = [...pts, pts[0]]
    const tc = norm(sub(pts[1 % n], pts[n - 1]))
    return { start: pts[0], segs: fitRun(ring, tol, reach, tc, mul(tc, -1)) }
  }
  const segs: Seg[] = []
  for (let c = 0; c < corners.length; c++) {
    const a = corners[c]
    const b = c + 1 < corners.length ? corners[c + 1] : corners[0] + n
    const run: Vec[] = []
    for (let i = a; i <= b; i++) run.push(pts[i % n])
    segs.push(...fitRun(run, tol, reach))
  }
  return { start: pts[corners[0]], segs }
}

// ---------------------------------------------------------------- regions

/** 4-connected regions of equal label: region id per pixel, and each region's pixels. */
function regions(label: Int32Array, w: number, h: number, take?: (i: number) => boolean): { id: Int32Array; list: number[][] } {
  const N = w * h
  const id = new Int32Array(N).fill(-1)
  const list: number[][] = []
  const stack: number[] = []
  for (let s = 0; s < N; s++) {
    if (id[s] >= 0 || (take && !take(s))) continue
    const r = list.length
    const px: number[] = []
    id[s] = r
    stack.push(s)
    while (stack.length) {
      const i = stack.pop()!
      px.push(i)
      const x = i % w
      const y = (i - x) / w
      const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]
      for (const j of nb) {
        if (j < 0 || id[j] >= 0 || label[j] !== label[i] || (take && !take(j))) continue
        id[j] = r
        stack.push(j)
      }
    }
    list.push(px)
  }
  return { id, list }
}

/**
 * A color most of whose pixels touch one similar color (within about 35 in Lab) is a shade of
 * it made by compression or blur, not a color of the logo. Returns the first such, or -1.
 */
function edgeShade(label: Int32Array, w: number, h: number, centers: Cluster[]): number {
  const k = centers.length
  const count = new Float64Array(k)
  const touch = new Float64Array(k * k)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      const c = label[i]
      count[c]++
      const seen = new Set<number>()
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx
          const yy = y + dy
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue
          const d = label[yy * w + xx]
          if (d !== c && !seen.has(d)) {
            seen.add(d)
            touch[c * k + d]++
          }
        }
    }
  let pick = -1
  let best = 0
  for (let c = 0; c < k; c++)
    for (let d = 0; d < k; d++) {
      if (c === d || count[d] < count[c]) continue
      if (dist2(centers[c].lab, centers[d].lab) > 35 * 35) continue
      const share = touch[c * k + d] / (count[c] || 1)
      if (share > 0.6 && share > best) {
        best = share
        pick = c
      }
    }
  return pick
}

/**
 * JPEG and resizing leave thin rims of an odd shade between two colors (a dark ring between
 * red and white). A region that is all edge, lies between two or more other colors, and whose
 * own pixels are about as near a neighbor's color as its own is such a rim: its pixels are
 * then split between the neighbors instead.
 */
function cleanFringes(label: Int32Array, w: number, h: number, lab: Float64Array, centers: Cluster[], only: Map<number, number[]>): void {
  const { list } = regions(label, w, h)
  for (const px of list) {
    if (px.length > 4000) continue
    const c = label[px[0]]
    let interior = 0
    const nbs = new Map<number, number>()
    let L = 0
    let A = 0
    let B = 0
    for (const i of px) {
      const x = i % w
      const y = (i - x) / w
      let inner = true
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
        if (j < 0) continue
        if (label[j] !== c) {
          inner = false
          nbs.set(label[j], (nbs.get(label[j]) ?? 0) + 1)
        }
      }
      if (inner) interior++
      L += lab[i * 3]
      A += lab[i * 3 + 1]
      B += lab[i * 3 + 2]
    }
    if (interior > px.length * 0.15 || nbs.size < 2) continue
    const mean: Lab = [L / px.length, A / px.length, B / px.length]
    const own = Math.sqrt(dist2(mean, centers[c].lab))
    let near = Infinity
    for (const n of nbs.keys()) near = Math.min(near, Math.sqrt(dist2(mean, centers[n].lab)))
    if (own < near * 0.55) continue
    const allowed = [...nbs.keys()]
    for (const i of px) only.set(i, allowed)
  }
}

/**
 * Which enclosed background pixels stay, as a mask. With `auto`, a region stays when it
 * touches two or more logo colors (the white band of a roundel), or when the color around it
 * is a plate: a box, or a round badge holding three or more shapes. A region inside one
 * color that is neither (the middle of an O, the gaps of a B) is a hole.
 */
function enclosedToKeep(label: Int32Array, outer: Uint8Array, w: number, h: number, bg: number, auto: boolean): Uint8Array {
  const N = w * h
  const keep = new Uint8Array(N)
  const inner = regions(label, w, h, (i) => label[i] === bg && !outer[i])
  if (!auto) {
    for (const px of inner.list) for (const i of px) keep[i] = 1
    return keep
  }
  // The logo's color regions, to judge what surrounds each hole.
  const all = regions(label, w, h, (i) => label[i] !== bg)
  const plate = new Map<number, boolean>()
  const holesIn = new Map<number, number>()
  const around: number[][] = []
  for (const px of inner.list) {
    const touch = new Set<number>()
    const regs = new Set<number>()
    for (const i of px) {
      const x = i % w
      const y = (i - x) / w
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
        if (j < 0 || label[j] === bg) continue
        touch.add(label[j])
        regs.add(all.id[j])
      }
    }
    around.push(touch.size >= 2 ? [] : [...regs])
    if (touch.size < 2) for (const r of regs) holesIn.set(r, (holesIn.get(r) ?? 0) + 1)
    if (touch.size >= 2) for (const i of px) keep[i] = 1
  }
  const isPlate = (r: number): boolean => {
    const known = plate.get(r)
    if (known !== undefined) return known
    // The region with its holes filled: everything inside its outline.
    const px = all.list[r]
    let x0 = w
    let y0 = h
    let x1 = 0
    let y1 = 0
    for (const i of px) {
      const x = i % w
      const y = (i - x) / w
      x0 = Math.min(x0, x)
      x1 = Math.max(x1, x)
      y0 = Math.min(y0, y)
      y1 = Math.max(y1, y)
    }
    const bw = x1 - x0 + 1
    const bh = y1 - y0 + 1
    // Fill from the box's border through anything that isn't this region.
    const out = new Uint8Array(bw * bh)
    const stack: number[] = []
    const mine = (x: number, y: number): boolean => all.id[(y + y0) * w + x + x0] === r
    for (let x = 0; x < bw; x++)
      for (const y of [0, bh - 1])
        if (!mine(x, y) && !out[y * bw + x]) {
          out[y * bw + x] = 1
          stack.push(y * bw + x)
        }
    for (let y = 0; y < bh; y++)
      for (const x of [0, bw - 1])
        if (!mine(x, y) && !out[y * bw + x]) {
          out[y * bw + x] = 1
          stack.push(y * bw + x)
        }
    while (stack.length) {
      const k = stack.pop()!
      const x = k % bw
      const y = (k - x) / bw
      for (const [xx, yy] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        if (xx < 0 || yy < 0 || xx >= bw || yy >= bh) continue
        const kk = yy * bw + xx
        if (out[kk] || mine(xx, yy)) continue
        out[kk] = 1
        stack.push(kk)
      }
    }
    let filled = 0
    for (let k = 0; k < out.length; k++) if (!out[k]) filled++
    const boxy = filled >= bw * bh * 0.93
    // Round: about the share of its box an ellipse fills.
    const round = Math.abs(filled / (bw * bh) - Math.PI / 4) < 0.05 && (holesIn.get(r) ?? 0) >= 3
    const v = (boxy || round) && Math.min(bw, bh) >= 6
    plate.set(r, v)
    return v
  }
  inner.list.forEach((px, k) => {
    const regs = around[k]
    if (regs.some(isPlate)) for (const i of px) keep[i] = 1
  })
  return keep
}

// ---------------------------------------------------------------- trace

/**
 * Traces an RGBA picture into an SVG. `rgba` is width * height * 4 bytes, not premultiplied
 * (as canvas getImageData gives it).
 */
export function traceLogo(rgba: Uint8ClampedArray, width: number, height: number, opts: TraceOptions = {}): TraceResult {
  const w = width
  const h = height
  const N = w * h
  const smooth = Math.max(0, Math.min(1, opts.smooth ?? 0.5))
  const removeBg = opts.removeBackground ?? true
  const minArea = opts.minArea ?? Math.max(1.5, (w * h) / 40000)

  // Lab of every pixel, and how solid it is.
  const lab = new Float64Array(N * 3)
  const alpha = new Float32Array(N)
  let clear = 0
  for (let i = 0; i < N; i++) {
    const a = rgba[i * 4 + 3] / 255
    alpha[i] = a
    if (a < 0.5) clear++
    const L = rgbToLab(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2])
    lab[i * 3] = L[0]
    lab[i * 3 + 1] = L[1]
    lab[i * 3 + 2] = L[2]
  }

  // Border: transparent, or one color most of the way round?
  const border: number[] = []
  for (let x = 0; x < w; x++) border.push(x, (h - 1) * w + x)
  for (let y = 1; y < h - 1; y++) border.push(y * w, y * w + w - 1)
  let borderClear = 0
  for (const i of border) if (alpha[i] < 0.5) borderClear++
  const transparentBg = borderClear > border.length * 0.4 || clear > N * 0.1

  // Samples for the colors: solid pixels, at most about 60k.
  const step = Math.max(1, Math.floor(N / 60000))
  const sIdx: number[] = []
  for (let i = 0; i < N; i += step) if (alpha[i] >= 0.5) sIdx.push(i)
  const samples = new Float64Array(sIdx.length * 3)
  const weights = new Float64Array(sIdx.length)
  sIdx.forEach((p, k) => {
    samples[k * 3] = lab[p * 3]
    samples[k * 3 + 1] = lab[p * 3 + 1]
    samples[k * 3 + 2] = lab[p * 3 + 2]
    weights[k] = alpha[p]
  })
  const wantFg = Math.max(0, Math.min(16, Math.round(opts.colors ?? 0)))
  const centers = findColors(samples, weights, wantFg ? wantFg + (transparentBg ? 0 : 1) : 0)
  // Each pixel's nearest color.
  const all: number[] = [...centers.keys()]
  // Pixels in an edge fringe choose only among the colors either side of it.
  const only = new Map<number, number[]>()
  const nearest = (i: number): [number, number, number, number] => {
    let b1 = -1
    let b2 = -1
    let d1 = Infinity
    let d2 = Infinity
    const p: Lab = [lab[i * 3], lab[i * 3 + 1], lab[i * 3 + 2]]
    for (const c of only.get(i) ?? all) {
      const d = dist2(p, centers[c].lab)
      if (d < d1) {
        d2 = d1
        b2 = b1
        d1 = d
        b1 = c
      } else if (d < d2) {
        d2 = d
        b2 = c
      }
    }
    return [b1, b2, d1, d2]
  }

  let bgC = -1
  let background: string | null = transparentBg ? 'transparent' : null
  const label = new Int32Array(N)
  for (let i = 0; i < N; i++) label[i] = nearest(i)[0]
  // A shade that lives mostly along another color's edges (JPEG ringing) is that color.
  for (let guard = 0; guard < 8 && centers.length > 1; guard++) {
    const c = edgeShade(label, w, h, centers)
    if (c < 0) break
    centers.splice(c, 1)
    all.length = 0
    all.push(...centers.keys())
    for (let i = 0; i < N; i++) label[i] = nearest(i)[0]
  }
  cleanFringes(label, w, h, lab, centers, only)
  for (const [i] of only) label[i] = nearest(i)[0]
  if (!transparentBg) {
    const tally = new Float64Array(centers.length)
    for (const i of border) tally[label[i]]++
    let best = 0
    for (let c = 1; c < centers.length; c++) if (tally[c] > tally[best]) best = c
    if (tally[best] > border.length * 0.5) bgC = best
  }
  if (wantFg && !transparentBg && bgC < 0 && centers.length > wantFg) {
    // No background after all: the colors asked for are all logo colors.
    centers.splice(0, centers.length, ...findColors(samples, weights, wantFg))
    all.length = 0
    all.push(...centers.keys())
    only.clear()
    for (let i = 0; i < N; i++) label[i] = nearest(i)[0]
  }

  // Outer background: the background color reached from the border.
  const outer = new Uint8Array(N)
  if (bgC >= 0) {
    const stack: number[] = []
    for (const i of border) if (label[i] === bgC && !outer[i]) {
      outer[i] = 1
      stack.push(i)
    }
    while (stack.length) {
      const i = stack.pop()!
      const x = i % w
      const y = (i - x) / w
      const tryP = (j: number): void => {
        if (!outer[j] && label[j] === bgC) {
          outer[j] = 1
          stack.push(j)
        }
      }
      if (x > 0) tryP(i - 1)
      if (x < w - 1) tryP(i + 1)
      if (y > 0) tryP(i - w)
      if (y < h - 1) tryP(i + w)
    }
  }

  // Shapes to draw: every color but the background, plus the background color where it is
  // enclosed when asked to keep it (or when the background is kept as a color at all).
  const fgList: number[] = []
  for (let c = 0; c < centers.length; c++) if (c !== bgC) fgList.push(c)
  const keepMode = opts.keepInside ?? 'auto'
  // Enclosed background pixels to keep as a shape.
  const innerKeep = bgC >= 0 && removeBg && keepMode !== false ? enclosedToKeep(label, outer, w, h, bgC, keepMode === 'auto') : null
  const keepBgShape = bgC >= 0 && (!removeBg || (innerKeep !== null && innerKeep.some((v) => v)))
  // Shape slots: 0..fgList.length-1 the logo colors, then the background if kept.
  const slots = fgList.length + (keepBgShape ? 1 : 0)
  const slotOf = new Int32Array(centers.length).fill(-1)
  fgList.forEach((c, s) => (slotOf[c] = s))
  const bgSlot = keepBgShape ? fgList.length : -1

  // Soft memberships: each pixel split between its two nearest colors by where it sits between them.
  const member: Float32Array[] = Array.from({ length: slots }, () => new Float32Array(N))
  const isOuterBg = (i: number): boolean => {
    if (outer[i]) return true
    const x = i % w
    const y = (i - x) / w
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx
        const yy = y + dy
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) return true
        if (outer[yy * w + xx]) return true
      }
    return false
  }
  const nearKept = (i: number): boolean => {
    if (!innerKeep) return false
    if (innerKeep[i]) return true
    const x = i % w
    const y = (i - x) / w
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx
        const yy = y + dy
        if (xx >= 0 && yy >= 0 && xx < w && yy < h && innerKeep[yy * w + xx]) return true
      }
    return false
  }
  const giveTo = (c: number, i: number, v: number): void => {
    if (v <= 0) return
    if (c === bgC) {
      if (bgSlot < 0) return
      if (removeBg && (isOuterBg(i) || !nearKept(i))) return
      member[bgSlot][i] += v
      return
    }
    member[slotOf[c]][i] += v
  }
  const otherSide = (i: number, c1: number): number => {
    const x = i % w
    const y = (i - x) / w
    const p: Lab = [lab[i * 3], lab[i * 3 + 1], lab[i * 3 + 2]]
    let best = -1
    let bd = Infinity
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++) {
        const xx = x + dx
        const yy = y + dy
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue
        const c = label[yy * w + xx]
        if (c === c1 || c === best) continue
        const d = dist2(p, centers[c].lab)
        if (d < bd) {
          bd = d
          best = c
        }
      }
    return best
  }
  for (let i = 0; i < N; i++) {
    const a = alpha[i]
    if (a <= 0.004) continue
    const c1 = nearest(i)[0]
    // The other side of an edge: the nearest of the colors that are actually close by.
    const c2 = otherSide(i, c1)
    if (c2 < 0) {
      giveTo(c1, i, a)
      continue
    }
    const p: Lab = [lab[i * 3], lab[i * 3 + 1], lab[i * 3 + 2]]
    const s = onSegment(p, centers[c1].lab, centers[c2].lab)
    const span = Math.sqrt(dist2(centers[c1].lab, centers[c2].lab))
    if (s.d < span * 0.35 && s.t > 0 && s.t < 1) {
      giveTo(c1, i, a * (1 - s.t))
      giveTo(c2, i, a * s.t)
    } else giveTo(c1, i, a)
  }

  // Order: largest first (it goes at the bottom). The kept background goes at the bottom.
  const sizes = member.map((m) => {
    let s = 0
    for (let i = 0; i < N; i++) s += m[i]
    return s
  })
  const order = [...Array(slots).keys()].sort((a, b) => {
    if (a === bgSlot && !removeBg) return -1
    if (b === bgSlot && !removeBg) return 1
    return sizes[b] - sizes[a]
  })
  const totalSize = sizes.reduce((s, v) => s + v, 0) || 1

  // Colors as drawn: the mean of pixels well inside each color (edges and halos are blends).
  const colorOf = (slot: number): string => {
    const c = slot === bgSlot ? bgC : fgList[slot]
    let r = 0
    let g = 0
    let b = 0
    let n = 0
    for (let pass = 0; pass < 2 && !n; pass++) {
      for (let i = 0; i < N; i++) {
        if (label[i] !== c || alpha[i] < 0.98) continue
        if (pass === 0) {
          const x = i % w
          const y = (i - x) / w
          if (x === 0 || y === 0 || x === w - 1 || y === h - 1) continue
          if (label[i - 1] !== c || label[i + 1] !== c || label[i - w] !== c || label[i + w] !== c) continue
        }
        r += rgba[i * 4]
        g += rgba[i * 4 + 1]
        b += rgba[i * 4 + 2]
        n++
      }
    }
    if (!n) return '#000000'
    const L = rgbToLab(Math.round(r / n), Math.round(g / n), Math.round(b / n))
    // Close to white or black: make it so.
    if (dist2(L, [100, 0, 0]) < 4 * 4) return '#ffffff'
    if (dist2(L, [0, 0, 0]) < 5 * 5) return '#000000'
    return hex(r / n, g / n, b / n)
  }
  if (bgC >= 0 && bgSlot < 0) {
    // The background's own color, for the dialog to name.
    const saveSlotOf = fgList.length
    fgList.push(bgC)
    background = colorOf(saveSlotOf)
    fgList.pop()
  } else if (bgC >= 0) background = colorOf(bgSlot)

  // Fields: each shape covers itself and every shape above it, so nothing shows between them.
  const f = Math.max(1, Math.min(8, Math.ceil(700 / Math.max(w, h))))
  const sigma = 0.35 + smooth * 0.55
  const cornerDeg = 40 + smooth * 35
  const tol = 0.12 + smooth * 0.28
  const acc = new Float32Array(N)
  const paths: string[] = []
  const colors: TraceColor[] = []
  let outlines = 0
  for (let oi = order.length - 1; oi >= 0; oi--) {
    const s = order[oi]
    const m = member[s]
    for (let i = 0; i < N; i++) acc[i] = Math.min(1, acc[i] + m[i])
    if (sizes[s] < minArea) continue
    const field = gaussBlur(acc, w, h, sigma)
    const { g, gw, gh } = upsample(field, w, h, f)
    const loops = contours(g, gw, gh, f).filter((l) => Math.abs(area(l)) >= minArea)
    if (!loops.length) continue
    const d: string[] = []
    for (const loop of loops) {
      const o = fitOutline(loop, f, cornerDeg, tol)
      d.push(pathData(o.start, o.segs))
      outlines++
    }
    paths.unshift(`<path d="${d.join(' ')}" fill="${colorOf(s)}" fill-rule="evenodd"/>`)
    colors.unshift({ hex: colorOf(s), share: sizes[s] / totalSize })
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${paths.join('')}</svg>`
  return { svg, width: w, height: h, colors, background, backgroundRemoved: bgC >= 0 ? removeBg : transparentBg, outlines }
}

const num = (v: number): string => {
  const r = Math.round(v * 100) / 100
  return Object.is(r, -0) ? '0' : String(r)
}

function pathData(start: Vec, segs: Seg[]): string {
  const out = [`M${num(start[0])} ${num(start[1])}`]
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i]
    // The last segment ends where the outline started: Z closes it.
    if (i === segs.length - 1 && s.kind === 'L') break
    if (s.kind === 'L') out.push(`L${num(s.to[0])} ${num(s.to[1])}`)
    else out.push(`C${num(s.c1[0])} ${num(s.c1[1])} ${num(s.c2[0])} ${num(s.c2[1])} ${num(s.to[0])} ${num(s.to[1])}`)
  }
  out.push('Z')
  return out.join('')
}
