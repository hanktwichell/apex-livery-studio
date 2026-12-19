// Livery Colors (Image > Livery Colors): the colors a livery is painted in, counted across its
// layers, and a mapping that swaps any of them for another everywhere at once.
//
// Pixels are moved by how they are made of the livery's colors: a pixel near one color moves with
// it, keeping its shading, and an edge pixel between two colors (antialiasing, soft edges) is
// remade between their new colors, so no fringe of the old color is left. Pixels that none of the
// colors explain are left alone. No DOM here, so the tests can run it in Node.

export type RGB = [number, number, number]

export function hexToRgb(hex: string): RGB {
  const s = hex.replace('#', '')
  const n = parseInt(s.length === 3 ? s.replace(/./g, (c) => c + c) : s, 16) || 0
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

export function rgbToHex(c: RGB | number[]): string {
  const h = (v: number): string => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')
  return `#${h(c[0])}${h(c[1])}${h(c[2])}`
}

/** CIE Lab of an sRGB color, for telling colors apart as the eye does. */
export function toLab(r: number, g: number, b: number): RGB {
  const lin = (v: number): number => {
    const c = v / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  const R = lin(r)
  const G = lin(g)
  const B = lin(b)
  const X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047
  const Y = 0.2126 * R + 0.7152 * G + 0.0722 * B
  const Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883
  const f = (t: number): number => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))]
}

export function deltaE(a: RGB, b: RGB): number {
  const x = toLab(...a)
  const y = toLab(...b)
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2])
}

/** Black, white and grays: colors with almost no hue. */
export function isNeutral(hex: string): boolean {
  const [, a, b] = toLab(...hexToRgb(hex))
  return Math.hypot(a, b) < 10
}

// ---------------------------------------------------------------- counting

/** One color of the livery: how much of it there is and which layers use it. */
export interface LiveryColor {
  hex: string
  /** Share of all counted pixels, 0..1. */
  share: number
  /** Ids of the layers it was found in. */
  layers: number[]
}

interface Bin {
  r: number
  g: number
  b: number
  n: number
  layers: Set<number>
}

/**
 * Counts colors in small bins (5 bits a channel) from any number of layers, then joins bins
 * that look alike into the livery's colors.
 */
export class ColorTally {
  private bins = new Map<number, Bin>()
  private total = 0

  /** Counts a layer's solid pixels (RGBA). `step` skips pixels on big layers to keep it fast. */
  addPixels(data: Uint8ClampedArray | Uint8Array, layer: number, step = 1, weight = 1): void {
    const stride = 4 * Math.max(1, Math.floor(step))
    for (let i = 0; i < data.length; i += stride) {
      if (data[i + 3] < 128) continue
      this.addOne(data[i], data[i + 1], data[i + 2], layer, weight * step)
    }
  }

  /** Counts one color `n` times (a fill layer's area, a vector color). */
  addColor(c: RGB, layer: number, n: number): void {
    if (n > 0) this.addOne(c[0], c[1], c[2], layer, n)
  }

  private addOne(r: number, g: number, b: number, layer: number, n: number): void {
    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3)
    let bin = this.bins.get(key)
    if (!bin) {
      bin = { r: 0, g: 0, b: 0, n: 0, layers: new Set() }
      this.bins.set(key, bin)
    }
    bin.r += r * n
    bin.g += g * n
    bin.b += b * n
    bin.n += n
    bin.layers.add(layer)
    this.total += n
  }

  /**
   * The livery's colors, most used first. Bins closer than `join` (ΔE) to a bigger color join it;
   * colors under `minShare` of the livery are left out (edges, shading, specks).
   */
  colors(max = 24, minShare = 0.0008, join = 12): LiveryColor[] {
    if (!this.total) return []
    const bins = [...this.bins.values()].sort((a, b) => b.n - a.n)
    const out: { c: RGB; lab: RGB; n: number; layers: Set<number> }[] = []
    for (const bin of bins) {
      const c: RGB = [bin.r / bin.n, bin.g / bin.n, bin.b / bin.n]
      const lab = toLab(...c)
      let best: (typeof out)[number] | null = null
      let bd = join
      for (const o of out) {
        const d = Math.hypot(o.lab[0] - lab[0], o.lab[1] - lab[1], o.lab[2] - lab[2])
        if (d < bd) {
          bd = d
          best = o
        }
      }
      if (best) {
        best.n += bin.n
        for (const l of bin.layers) best.layers.add(l)
      } else if (bin.n / this.total >= minShare / 4) out.push({ c, lab, n: bin.n, layers: new Set(bin.layers) })
    }
    out.sort((a, b) => b.n - a.n)
    // Small colors that are only a blend of two bigger ones (the antialiased edge between them)
    // are not colors of their own: they change with those two.
    const kept: typeof out = []
    for (const o of out) {
      const small = o.n / this.total < 0.02
      let host = small ? blendOf(o.c, kept.map((k) => k.c)) : -1
      // So are the shades of a gradient of one color fading toward black, white or a gray.
      if (small && host < 0) host = fadeOf(o.c, kept.map((k) => k.c))
      if (host < 0) kept.push(o)
      else {
        kept[host].n += o.n
        for (const l of o.layers) kept[host].layers.add(l)
      }
    }
    return kept
      .filter((o) => o.n / this.total >= minShare)
      .sort((a, b) => b.n - a.n)
      .slice(0, max)
      .map((o) => ({ hex: rgbToHex(o.c), share: o.n / this.total, layers: [...o.layers] }))
  }
}

/** The nearer end when `c` lies between two of `cs` (within a few levels), else -1. */
function blendOf(c: RGB, cs: RGB[]): number {
  for (let i = 0; i < cs.length; i++) {
    for (let j = i + 1; j < cs.length; j++) {
      const A = cs[i]
      const B = cs[j]
      const v = [B[0] - A[0], B[1] - A[1], B[2] - A[2]]
      const len = v[0] * v[0] + v[1] * v[1] + v[2] * v[2]
      if (len < 40 * 40) continue
      const t = ((c[0] - A[0]) * v[0] + (c[1] - A[1]) * v[1] + (c[2] - A[2]) * v[2]) / len
      if (t < 0.08 || t > 0.92) continue
      const d = Math.hypot(c[0] - A[0] - t * v[0], c[1] - A[1] - t * v[1], c[2] - A[2] - t * v[2])
      if (d < 12) return t < 0.5 ? i : j
    }
  }
  return -1
}

/**
 * The color that `c` is a fade of toward some gray (k parts of the color, the rest gray), when
 * it is a clear one (between a fifth and nine tenths of the color, within a few levels), else -1.
 */
function fadeOf(c: RGB, cs: RGB[]): number {
  const pm = (c[0] + c[1] + c[2]) / 3
  const px = c[0] - pm
  const py = c[1] - pm
  const pz = c[2] - pm
  for (let i = 0; i < cs.length; i++) {
    const F = cs[i]
    const fm = (F[0] + F[1] + F[2]) / 3
    const fx = F[0] - fm
    const fy = F[1] - fm
    const fz = F[2] - fm
    const fl = fx * fx + fy * fy + fz * fz
    if (fl < 30 * 30) continue
    const k = (px * fx + py * fy + pz * fz) / fl
    if (k < 0.2 || k > 0.9) continue
    const gray = (pm - k * fm) / (1 - k)
    if (gray < -8 || gray > 263) continue
    if (Math.hypot(px - k * fx, py - k * fy, pz - k * fz) < 6) return i
  }
  return -1
}

/** True when `c` is `b` darkened or grayed (between a fifth and all of `b`, the rest a gray). */
function shadeOf(c: RGB, b: RGB): boolean {
  const cm = (c[0] + c[1] + c[2]) / 3
  const bm = (b[0] + b[1] + b[2]) / 3
  const bx = b[0] - bm
  const by = b[1] - bm
  const bz = b[2] - bm
  const bl = bx * bx + by * by + bz * bz
  if (bl < 30 * 30) return false
  const k = ((c[0] - cm) * bx + (c[1] - cm) * by + (c[2] - cm) * bz) / bl
  if (k < 0.2 || k > 1.02) return false
  return Math.hypot(c[0] - cm - k * bx, c[1] - cm - k * by, c[2] - cm - k * bz) < 6
}

// ---------------------------------------------------------------- swapping

/** Each livery color with the color it becomes (the same for colors left as they are). */
export interface ColorMap {
  from: RGB[]
  to: RGB[]
  /** How far a pixel may be from what the colors explain and still move fully (RGB distance). */
  tolerance: number
}

export function makeColorMap(colors: string[], targets: Record<string, string>, tolerance = 48): ColorMap {
  return {
    from: colors.map(hexToRgb),
    to: colors.map((c) => hexToRgb(targets[c] ?? c)),
    tolerance
  }
}

export function mapChanges(m: ColorMap): boolean {
  return m.from.some((f, i) => f[0] !== m.to[i][0] || f[1] !== m.to[i][1] || f[2] !== m.to[i][2])
}

/** How far (RGB distance) a pixel may be from a fade or blend of a changed color and still count as one. */
export const GRADIENT_TOLERANCE = 8

const clamp = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v))

/**
 * Where one color goes. It is read as the nearest livery color plus a difference (shading), or
 * as a blend of two livery colors plus a difference (an edge); the new color is the same reading
 * made from the new colors. Pixels far from any reading fade back to unchanged.
 */
export function mapColor(m: ColorMap, r: number, g: number, b: number): RGB {
  const { from, to } = m
  const n = from.length
  if (!n) return [r, g, b]
  // The three nearest colors.
  let i0 = -1
  let i1 = -1
  let i2 = -1
  let d0 = Infinity
  let d1 = Infinity
  let d2 = Infinity
  for (let i = 0; i < n; i++) {
    const f = from[i]
    const d = (r - f[0]) ** 2 + (g - f[1]) ** 2 + (b - f[2]) ** 2
    if (d < d0) {
      i2 = i1
      d2 = d1
      i1 = i0
      d1 = d0
      i0 = i
      d0 = d
    } else if (d < d1) {
      i2 = i1
      d2 = d1
      i1 = i
      d1 = d
    } else if (d < d2) {
      i2 = i
      d2 = d
    }
  }
  // Best reading: the nearest color alone, or a blend along one of the pairs of the three.
  let best = d0
  let ba = i0
  let bb = -1
  let bt = 0
  const pairs: [number, number][] = [
    [i0, i1],
    [i0, i2],
    [i1, i2]
  ]
  for (const [a, c] of pairs) {
    if (a < 0 || c < 0) continue
    const A = from[a]
    const C = from[c]
    const vx = C[0] - A[0]
    const vy = C[1] - A[1]
    const vz = C[2] - A[2]
    const len = vx * vx + vy * vy + vz * vz
    if (!len) continue
    const t = ((r - A[0]) * vx + (g - A[1]) * vy + (b - A[2]) * vz) / len
    if (t <= 0.02 || t >= 0.98) continue
    const d = (r - A[0] - t * vx) ** 2 + (g - A[1] - t * vy) ** 2 + (b - A[2] - t * vz) ** 2
    // A blend has to explain the pixel clearly better than the nearest color does.
    if (d < best * 0.5) {
      best = d
      ba = a
      bb = c
      bt = t
    }
  }
  // Gradients and fades: a pixel that is a changed color faded toward any gray (black, white or
  // in between, the way a fade to black or a soft white edge is painted). Gradient shades are
  // often nearer some other color of the livery (a dark blue fading to black sits near a logo's
  // navy) or lift toward a gray on the way, so without this they keep the old color and leave a
  // band of it behind. Grays with only a trace of the color (k near 0) are left alone.
  let gi = -1
  let gk = 0
  const gtol = Math.min(m.tolerance, GRADIENT_TOLERANCE)
  const gmax = 4 * gtol * gtol
  const pm = (r + g + b) / 3
  for (let i = 0; i < n; i++) {
    const F = from[i]
    const T = to[i]
    if (F[0] === T[0] && F[1] === T[1] && F[2] === T[2]) continue
    // Faded toward a gray: P = k F + u (1, 1, 1).
    const fm = (F[0] + F[1] + F[2]) / 3
    const fx = F[0] - fm
    const fy = F[1] - fm
    const fz = F[2] - fm
    const fl = fx * fx + fy * fy + fz * fz
    if (fl >= 20 * 20) {
      const px = r - pm
      const py = g - pm
      const pz = b - pm
      const k = (px * fx + py * fy + pz * fz) / fl
      if (k > 0.03 && k <= 1.02) {
        const u = pm - k * fm
        const gray = k < 0.995 ? u / (1 - k) : 128
        if (gray > -12 && gray < 267) {
          const d = (px - k * fx) ** 2 + (py - k * fy) ** 2 + (pz - k * fz) ** 2
          if (d < best * 0.5 && d <= gmax) {
            best = d
            gi = i
            gk = Math.min(1, k)
          }
        }
      }
    }
  }
  let nr: number
  let ng: number
  let nb: number
  if (gi >= 0) {
    // The changed color's part of the pixel moves; the gray it fades into stays.
    const f = from[gi]
    const t = to[gi]
    nr = r + (t[0] - f[0]) * gk
    ng = g + (t[1] - f[1]) * gk
    nb = b + (t[2] - f[2]) * gk
    const dist = Math.sqrt(best)
    const fit = dist <= gtol ? 1 : dist >= gtol * 2 ? 0 : 1 - (dist - gtol) / gtol
    // A trace of the color in a gray (k under 0.05) is not a fade of it; fully one from 0.15.
    const w = fit * Math.max(0, Math.min(1, (gk - 0.05) / 0.1))
    return [clamp(r + (nr - r) * w), clamp(g + (ng - g) * w), clamp(b + (nb - b) * w)]
  }
  if (bb < 0) {
    const f = from[ba]
    const t = to[ba]
    nr = r + t[0] - f[0]
    ng = g + t[1] - f[1]
    nb = b + t[2] - f[2]
  } else {
    const fa = from[ba]
    const fb = from[bb]
    const ta = to[ba]
    const tb = to[bb]
    nr = r + (ta[0] - fa[0]) * (1 - bt) + (tb[0] - fb[0]) * bt
    ng = g + (ta[1] - fa[1]) * (1 - bt) + (tb[1] - fb[1]) * bt
    nb = b + (ta[2] - fa[2]) * (1 - bt) + (tb[2] - fb[2]) * bt
  }
  const dist = Math.sqrt(best)
  const tol = m.tolerance
  const w = dist <= tol ? 1 : dist >= tol * 2 ? 0 : 1 - (dist - tol) / tol
  if (w <= 0) return [r, g, b]
  return [clamp(r + (nr - r) * w), clamp(g + (ng - g) * w), clamp(b + (nb - b) * w)]
}

export function mapHex(m: ColorMap, hex: string): string {
  return rgbToHex(mapColor(m, ...hexToRgb(hex)))
}

/**
 * Swaps colors in RGBA pixels, from `src` into `dst` (they may be the same). Each different color
 * is worked out once. Returns how many pixels changed.
 */
export function mapPixels(m: ColorMap, src: Uint8ClampedArray, dst: Uint8ClampedArray): number {
  const cache = new Map<number, number>()
  let changed = 0
  for (let i = 0; i < src.length; i += 4) {
    const a = src[i + 3]
    if (dst !== src) dst[i + 3] = a
    if (!a) {
      if (dst !== src) {
        dst[i] = src[i]
        dst[i + 1] = src[i + 1]
        dst[i + 2] = src[i + 2]
      }
      continue
    }
    const key = (src[i] << 16) | (src[i + 1] << 8) | src[i + 2]
    let v = cache.get(key)
    if (v === undefined) {
      const c = mapColor(m, src[i], src[i + 1], src[i + 2])
      v = (c[0] << 16) | (c[1] << 8) | c[2]
      cache.set(key, v)
    }
    if (v !== key) changed++
    dst[i] = (v >> 16) & 255
    dst[i + 1] = (v >> 8) & 255
    dst[i + 2] = v & 255
  }
  return changed
}

/**
 * New colors for the livery's colors from a palette: the most used colors take the palette's
 * colors in order. With `keepNeutrals`, black, white and grays stay as they are and are skipped.
 */
export function paletteTargets(colors: string[], palette: string[], keepNeutrals: boolean): Record<string, string> {
  const out: Record<string, string> = {}
  let k = 0
  for (const c of colors) {
    if (keepNeutrals && isNeutral(c)) {
      out[c] = c
      continue
    }
    out[c] = k < palette.length ? palette[k++] : c
  }
  return out
}

// ---------------------------------------------------------------- keeping logos and text

/** How big (longest side, as a share of the layer's longer side) a shape can be and still count as a logo or letter. */
export const DETAIL_SIZE = 0.06

/**
 * Finds the logos and lettering painted into a flat layer (a stock livery is one picture with its
 * sponsors baked in), so a swap can leave their colors alone. Each pixel is given its nearest
 * livery color, and touching pixels of the same color and shade make a shape. Shapes with a side
 * over `maxSize` pixels are paint. A small shape is a detail unless it is in the very shade of a
 * big area of paint (a logo's red is seldom exactly the body's red): then a solid patch (a mirror
 * cap) is paint anywhere, and strokes are paint when close to that area (paint showing between
 * stripes or inside a number). The answer has, for each pixel, a bit for each livery color held
 * where it is (a detail of that color is at or next to the pixel, so its antialiased edge keeps
 * its color too). Null when nothing is held.
 */
export function detailMask(
  from: RGB[],
  data: Uint8ClampedArray | Uint8Array,
  w: number,
  h: number,
  maxSize = Math.round(Math.max(w, h) * DETAIL_SIZE),
  near = 96
): Uint32Array | null {
  const n = w * h
  const nc = Math.min(from.length, 31)
  if (!nc || !n) return null
  // Nearest livery color of each pixel, or -1 (clear, or not near any).
  const label = new Int8Array(n)
  const cache = new Map<number, number>()
  const near2 = near * near
  for (let p = 0, i = 0; p < n; p++, i += 4) {
    if (data[i + 3] < 128) {
      label[p] = -1
      continue
    }
    const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2]
    let k = cache.get(key)
    if (k === undefined) {
      k = -1
      let bd = near2
      for (let c = 0; c < nc; c++) {
        const f = from[c]
        const d = (data[i] - f[0]) ** 2 + (data[i + 1] - f[1]) ** 2 + (data[i + 2] - f[2]) ** 2
        if (d < bd) {
          bd = d
          k = c
        }
      }
      cache.set(key, k)
    }
    label[p] = k
  }
  // Shapes: touching pixels (8 ways) of one color. Big ones are paint and are marked in
  // `bigBits`; small ones (strokes and solid patches) are kept as candidates.
  const seen = new Uint8Array(n)
  const stack = new Int32Array(n)
  const bigBits = new Uint32Array(n)
  const members = new Int32Array(n)
  const cands: { k: number; px: Int32Array; c: RGB; solid: boolean; tiny: boolean }[] = []
  // The shade of each big shape, by livery color.
  const bigShades: RGB[][] = Array.from({ length: nc }, () => [])
  for (let s = 0; s < n; s++) {
    const k = label[s]
    if (k < 0 || seen[s]) continue
    let top = 0
    stack[top++] = s
    seen[s] = 1
    let x0 = w
    let y0 = h
    let x1 = -1
    let y1 = -1
    let area = 0
    let edge = 0
    let sr = 0
    let sg = 0
    let sb = 0
    let core = 0
    let big = false
    let count = 0
    while (top) {
      const p = stack[--top]
      const x = p % w
      const y = (p - x) / w
      area++
      members[count++] = p
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
      if (!big && (x1 - x0 >= maxSize || y1 - y0 >= maxSize)) big = true
      let border = false
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy
        if (yy < 0 || yy >= h) {
          border = true
          continue
        }
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue
          const xx = x + dx
          if (xx < 0 || xx >= w) {
            border = true
            continue
          }
          const q = yy * w + xx
          // One shape is one shade: a logo's red next to the body's red is a shape of its own.
          // Neighbors only a step apart join, so shading and gradients stay one shape, also where
          // a gradient passes nearer another livery color on its way (a blue fading to black
          // passes a navy): a gradient is paint, not a small logo in that other color.
          if (label[q] < 0 || Math.abs(data[q * 4] - data[p * 4]) + Math.abs(data[q * 4 + 1] - data[p * 4 + 1]) + Math.abs(data[q * 4 + 2] - data[p * 4 + 2]) > 12) {
            if (dx === 0 || dy === 0) border = true
            continue
          }
          if (!seen[q]) {
            seen[q] = 1
            stack[top++] = q
          }
        }
      }
      if (border) edge++
      else {
        // The shade is read inside the shape, off its antialiased edge.
        sr += data[p * 4]
        sg += data[p * 4 + 1]
        sb += data[p * 4 + 2]
        core++
      }
    }
    if (big) {
      const bit = 1 << k
      for (let j = 0; j < count; j++) bigBits[members[j]] = bit | (1 << label[members[j]])
      if (core) bigShades[k].push([sr / core, sg / core, sb / core])
      continue
    }
    // Antialiased edges are thin runs of in-between shades with no inside: not shapes.
    if (core < 3) continue
    // Strokes, not a patch: a solid square of side s has area/edge about s/4; a letter's is about
    // half its stroke width.
    const thick = area / Math.max(1, edge)
    const solid = thick > Math.max(4, maxSize / 16)
    // A dot or speck (halftone print, spray texture), far smaller than any letter.
    const tiny = Math.max(x1 - x0, y1 - y0) < Math.max(6, maxSize / 8)
    cands.push({ k, px: members.slice(0, count), c: [sr / core, sg / core, sb / core], solid, tiny })
  }
  if (!cands.length) return null
  // Spread the big shapes' bits a short way (most of a logo's size: paint showing between
  // stripes, inside a number, or in a halftone fade), doubling each pass.
  const gap = Math.max(4, Math.round(maxSize / 3))
  const spread = new Uint32Array(bigBits)
  const tmp = new Uint32Array(n)
  for (let r = 1, done = 0; done < gap; r *= 2) {
    const step = Math.min(r, gap - done)
    tmp.set(spread)
    for (let y = 0; y < h; y++) {
      const o = y * w
      for (let x = 0; x < w; x++) {
        let v = tmp[o + x]
        if (x >= step) v |= tmp[o + x - step]
        if (x + step < w) v |= tmp[o + x + step]
        spread[o + x] = v
      }
    }
    tmp.set(spread)
    for (let y = 0; y < h; y++) {
      const o = y * w
      for (let x = 0; x < w; x++) {
        let v = tmp[o + x]
        if (y >= step) v |= tmp[o - step * w + x]
        if (y + step < h) v |= tmp[o + step * w + x]
        spread[o + x] = v
      }
    }
    done += step
  }
  const held = new Uint32Array(n)
  let any = false
  for (const c of cands) {
    const bit = 1 << c.k
    // The very same shade as a big area of paint (a logo's red is seldom exactly the body's red).
    // The very same shade as a big area of paint, or that paint in shadow (the same color faded
    // toward black or a gray: a shaded panel, the streaks of a halftone fade).
    const same = bigShades[c.k].some((b) => Math.hypot(c.c[0] - b[0], c.c[1] - b[1], c.c[2] - b[2]) < 8 || shadeOf(c.c, b))
    // Dots of the paint are a halftone or texture of it, wherever they are.
    if (same && c.tiny) continue
    // A small solid patch (a mirror cap, a panel) in the body's own shade is paint wherever it is;
    // one in a shade of its own (a class badge, a sponsor's plate) is kept.
    if (same && c.solid) continue
    if (same) {
      let paint = false
      for (let j = 0; j < c.px.length && !paint; j++) if (spread[c.px[j]] & bit) paint = true
      if (paint) continue
    }
    any = true
    for (const p of c.px) {
      const x = p % w
      const y = (p - x) / w
      for (let yy = Math.max(0, y - 2); yy <= Math.min(h - 1, y + 2); yy++) {
        for (let xx = Math.max(0, x - 2); xx <= Math.min(w - 1, x + 2); xx++) held[yy * w + xx] |= bit
      }
    }
  }
  return any ? held : null
}

/** mapPixels, leaving the colors held at each pixel (from detailMask) as they are. */
export function mapPixelsHeld(m: ColorMap, src: Uint8ClampedArray, dst: Uint8ClampedArray, held: Uint32Array | null): number {
  if (!held) return mapPixels(m, src, dst)
  const maps = new Map<number, { m: ColorMap; cache: Map<number, number> }>()
  const pick = (bits: number): { m: ColorMap; cache: Map<number, number> } => {
    let e = maps.get(bits)
    if (!e) {
      const mm = bits ? { ...m, to: m.to.map((t, i) => (bits & (1 << i) ? m.from[i] : t)) } : m
      e = { m: mm, cache: new Map() }
      maps.set(bits, e)
    }
    return e
  }
  let changed = 0
  for (let i = 0, p = 0; i < src.length; i += 4, p++) {
    const a = src[i + 3]
    if (dst !== src) dst[i + 3] = a
    if (!a) {
      if (dst !== src) {
        dst[i] = src[i]
        dst[i + 1] = src[i + 1]
        dst[i + 2] = src[i + 2]
      }
      continue
    }
    const e = pick(held[p])
    const key = (src[i] << 16) | (src[i + 1] << 8) | src[i + 2]
    let v = e.cache.get(key)
    if (v === undefined) {
      const c = mapColor(e.m, src[i], src[i + 1], src[i + 2])
      v = (c[0] << 16) | (c[1] << 8) | c[2]
      e.cache.set(key, v)
    }
    if (v !== key) changed++
    dst[i] = (v >> 16) & 255
    dst[i + 1] = (v >> 8) & 255
    dst[i + 2] = v & 255
  }
  return changed
}

// ---------------------------------------------------------------- a selected area

/** A selection as one byte a pixel over the document (255 selected, between at feathered edges). */
export interface Area {
  a: Uint8Array
  w: number
  h: number
}

/** How much of the pixel at (x, y) of a layer placed at (ox, oy) is selected, 0..255. */
const areaAt = (area: Area, x: number, y: number): number => (x < 0 || y < 0 || x >= area.w || y >= area.h ? 0 : area.a[y * area.w + x])

/** A copy of a layer's pixels with everything outside the area made clear, for counting its colors. */
export function onlyInArea(data: Uint8ClampedArray | Uint8Array, w: number, h: number, ox: number, oy: number, area: Area): Uint8ClampedArray {
  const out = new Uint8ClampedArray(data)
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i += 4) if (areaAt(area, x + ox, y + oy) < 128) out[i + 3] = 0
  }
  return out
}

/** True when every solid pixel of a layer is in the area (it can change whole, logos and text staying editable). */
export function allInArea(data: Uint8ClampedArray | Uint8Array, w: number, h: number, ox: number, oy: number, area: Area): boolean {
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i += 4) if (data[i + 3] >= 16 && areaAt(area, x + ox, y + oy) < 128) return false
  }
  return true
}

/** True when any solid pixel of a layer is in the area. */
export function anyInArea(data: Uint8ClampedArray | Uint8Array, w: number, h: number, ox: number, oy: number, area: Area): boolean {
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i += 4) if (data[i + 3] >= 16 && areaAt(area, x + ox, y + oy) >= 128) return true
  }
  return false
}

/** Puts the swapped pixels (`out`) back to the original (`src`) outside the area, and part way at its soft edges. */
export function keepOutsideArea(src: Uint8ClampedArray, out: Uint8ClampedArray, w: number, h: number, ox: number, oy: number, area: Area): void {
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i += 4) {
      const a = areaAt(area, x + ox, y + oy)
      if (a === 255) continue
      if (a === 0) {
        out[i] = src[i]
        out[i + 1] = src[i + 1]
        out[i + 2] = src[i + 2]
        continue
      }
      const k = a / 255
      out[i] = Math.round(src[i] + (out[i] - src[i]) * k)
      out[i + 1] = Math.round(src[i + 1] + (out[i + 1] - src[i + 1]) * k)
      out[i + 2] = Math.round(src[i + 2] + (out[i + 2] - src[i + 2]) * k)
    }
  }
}
