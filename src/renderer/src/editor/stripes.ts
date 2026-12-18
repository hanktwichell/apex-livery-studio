// Stripes and two-tone layouts worked out on the 3D car and drawn into the template.
//
// Each texel of the livery is a point on the car. Its place in the car's own frame (how far
// along the car from the rear, how high above the ground, how far across from the center line)
// and which way its surface faces decide whether a layout covers it. The layout is a distance
// to the shape's edge in model units, so the edge stays smooth and the stripe keeps its width
// over every panel, whatever the template's UV layout does. No DOM here: unit tested in node.

export type StripeLayout = 'center' | 'side' | 'two-tone' | 'diagonal' | 'hockey' | 'chevron'

export interface StripeData {
  layout: StripeLayout
  /** The stripes, or the lower (two-tone) or front (diagonal) part. */
  color: string
  /** Two-tone and diagonal: the other part. Null leaves it clear, showing the paint under it. */
  fill: string | null
  /** A pinstripe along the edge of the color. Null for none. */
  outline: string | null
  /** Pinstripe width, cm. */
  outlineWidth: number
  /** Stripe width, cm. */
  width: number
  /** Space between stripes, cm. */
  gap: number
  /** How many stripes side by side (center, side, chevron). */
  count: number
  /** Height as a share of the roof's height above the ground. */
  height: number
  /** Place along the car, 0 at the rear to 1 at the front. */
  position: number
  /** Degrees: slope (side, two-tone), lean of the cut (diagonal, hockey stick), sweep (chevron). */
  angle: number
  /** Where stripes along the car start and end, 0 rear to 1 front. */
  from: number
  to: number
  /** Two-tone: color on top. Diagonal: color at the rear. Hockey stick: runs to the rear. */
  flip: boolean
}

export const LAYOUTS: { id: StripeLayout; label: string; hint: string }[] = [
  { id: 'center', label: 'Center stripes', hint: 'Stripes along the middle of the car, over the hood, roof and deck.' },
  { id: 'side', label: 'Side stripe', hint: 'A stripe along each side at one height, level or sloped.' },
  { id: 'two-tone', label: 'Two-tone (level)', hint: 'One color below a line along the body, the other above it.' },
  { id: 'diagonal', label: 'Two-tone (diagonal)', hint: 'The car split front and rear by a slanted cut.' },
  { id: 'hockey', label: 'Hockey stick', hint: 'A side stripe that turns up toward the roof at one end.' },
  { id: 'chevron', label: 'Chevron', hint: 'A V over the nose, pointing forward, carried down the sides.' }
]

export function defaultStripes(layout: StripeLayout, color = '#d81f26', fill: string | null = null): StripeData {
  const base: StripeData = {
    layout,
    color,
    fill,
    outline: null,
    outlineWidth: 1.5,
    width: 22,
    gap: 6,
    count: 2,
    height: 0.4,
    position: 0.5,
    angle: 0,
    from: 0,
    to: 1,
    flip: false
  }
  switch (layout) {
    case 'center':
      return base
    case 'side':
      return { ...base, width: 10, count: 1, height: 0.42, from: 0.06, to: 0.94 }
    case 'two-tone':
      return { ...base, height: 0.5 }
    case 'diagonal':
      return { ...base, position: 0.55, height: 0.5, angle: 30 }
    case 'hockey':
      return { ...base, width: 14, count: 1, height: 0.38, position: 0.27, angle: 12, to: 0.96 }
    case 'chevron':
      return { ...base, width: 14, gap: 6, count: 2, position: 0.97, angle: 58 }
  }
}

/** The loaded car's size, in model units. */
export interface CarMetrics {
  /** Length, nose to tail. */
  length: number
  /** Roof height above the ground. */
  roof: number
  /** Half the width. */
  halfWidth: number
  /** Model units per centimeter. */
  perCm: number
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v)
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

/** Offsets of `count` stripes `w` wide with `g` between them, centered on 0. */
export function stripeOffsets(count: number, w: number, g: number): number[] {
  const n = Math.max(1, Math.round(count))
  const total = n * w + (n - 1) * g
  const out: number[] = []
  for (let k = 0; k < n; k++) out.push(-total / 2 + w / 2 + k * (w + g))
  return out
}

function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax
  const vy = by - ay
  const l2 = vx * vx + vy * vy
  const t = l2 > 0 ? clamp01(((px - ax) * vx + (py - ay) * vy) / l2) : 0
  const dx = px - ax - vx * t
  const dy = py - ay - vy * t
  return Math.sqrt(dx * dx + dy * dy)
}

/**
 * Prepared numbers for one layout on one car, so the per-texel work is small.
 * All lengths are model units.
 */
export interface StripePlan {
  data: StripeData
  m: CarMetrics
  w: number
  g: number
  ow: number
  offsets: number[]
  y0: number
  p0: number
  tan: number
  cos: number
  from: number
  to: number
}

export function planStripes(data: StripeData, m: CarMetrics): StripePlan {
  const w = Math.max(0.1, data.width) * m.perCm
  const g = Math.max(0, data.gap) * m.perCm
  const a = (Math.max(-80, Math.min(80, data.angle)) * Math.PI) / 180
  return {
    data,
    m,
    w,
    g,
    ow: data.outline ? Math.max(0, data.outlineWidth) * m.perCm : 0,
    offsets: stripeOffsets(data.layout === 'hockey' || data.layout === 'two-tone' || data.layout === 'diagonal' ? 1 : data.count, w, g),
    y0: data.height * m.roof,
    p0: data.position * m.length,
    tan: Math.tan(a),
    cos: Math.cos(a),
    from: Math.min(data.from, data.to) * m.length,
    to: Math.max(data.from, data.to) * m.length
  }
}

/**
 * Signed distance from a point on the car to the edge of the layout's color (negative inside),
 * and how much the surface there takes the layout (0 to 1, by the way it faces).
 * s: along the car from the rear, y: above the ground, r: across from the center line.
 * nf, nu, nr: the surface normal forward, up and across.
 */
export function stripeDistance(p: StripePlan, s: number, y: number, r: number, nf: number, nu: number, nr: number): { d: number; mask: number } {
  const { data, m } = p
  void nf
  const ends = (d: number): number => Math.max(d, p.from - s, s - p.to)
  switch (data.layout) {
    case 'center': {
      let d = Infinity
      for (const o of p.offsets) d = Math.min(d, Math.abs(r - o) - p.w / 2)
      return { d: ends(d), mask: smooth(-0.45, -0.2, nu) }
    }
    case 'side': {
      const yc = p.y0 + p.tan * (s - m.length / 2)
      let d = Infinity
      for (const o of p.offsets) d = Math.min(d, Math.abs(y - yc - o) - p.w / 2)
      return { d: ends(d * p.cos), mask: smooth(0.2, 0.4, Math.abs(nr)) }
    }
    case 'two-tone': {
      const yc = p.y0 + p.tan * (s - m.length / 2)
      const d = (y - yc) * p.cos
      return { d: data.flip ? -d : d, mask: 1 }
    }
    case 'diagonal': {
      // The cut leans rearward going up by `angle`; the color is in front of it.
      const d = -((s - p.p0) + p.tan * (y - p.y0)) * p.cos
      return { d: data.flip ? -d : d, mask: 1 }
    }
    case 'hockey': {
      // Along the side from the bend to one end, then up from the bend, leaning back by `angle`.
      const endS = data.flip ? p.from : p.to
      const topY = m.roof * 1.6
      const dir = data.flip ? 1 : -1
      const topS = p.p0 + dir * p.tan * (topY - p.y0)
      const d1 = segDist(s, y, p.p0, p.y0, endS + (endS > p.p0 ? 1 : -1) * p.w, p.y0)
      const d2 = segDist(s, y, p.p0, p.y0, topS, topY)
      let d = Math.min(d1, d2) - p.w / 2
      // A square end where the stripe stops along the side.
      if (endS > p.p0) d = Math.max(d, s - endS)
      else d = Math.max(d, endS - s)
      return { d, mask: smooth(0.2, 0.4, Math.abs(nr)) }
    }
    case 'chevron': {
      // A V pointing forward with its tip on the center line at `position`.
      const ar = Math.abs(r)
      let d = Infinity
      for (let k = 0; k < p.offsets.length; k++) {
        const tip = p.p0 - p.w / 2 / p.cos - k * (p.w + p.g) / p.cos
        d = Math.min(d, Math.abs((s - tip + p.tan * ar) * p.cos) - p.w / 2)
      }
      return { d, mask: smooth(-0.45, -0.2, nu) }
    }
  }
}

/** Shares of the color, the pinstripe and the other part at a texel, given its size in model units. */
export function stripeCover(p: StripePlan, d: number, mask: number, texel: number): [number, number, number] {
  const fw = Math.max(1e-9, texel)
  const inMain = clamp01(0.5 - d / fw)
  const inAll = p.ow > 0 ? clamp01(0.5 - (d - p.ow) / fw) : inMain
  return [inMain * mask, (inAll - inMain) * mask, (1 - inAll) * mask]
}

/** A car's livery triangles in the car's frame, ready to draw into the template. */
export interface StripeSurface {
  count: number
  /** Document pixels, 6 per triangle. */
  uv: Float32Array
  /** s, y, r per corner, 9 per triangle. */
  pos: Float32Array
  /** nf, nu, nr per corner, 9 per triangle. */
  nrm: Float32Array
}

export interface StripeBake {
  /** Straight RGBA at scale k of the document. */
  data: Uint8ClampedArray<ArrayBuffer>
  width: number
  height: number
}

function hex(c: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(c.trim())
  if (!m) return [0, 0, 0]
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/**
 * Draws the layout into the template at `k` times its size (1 for the final layer, less for the
 * live preview). Texels just outside the UV islands take their neighbor's color so the car
 * shows no seam at the islands' edges.
 */
export function bakeStripes(surf: StripeSurface, docW: number, docH: number, data: StripeData, m: CarMetrics, k = 1, bleed = 3): StripeBake {
  const W = Math.max(1, Math.round(docW * k))
  const H = Math.max(1, Math.round(docH * k))
  const plan = planStripes(data, m)
  const cols: ([number, number, number] | null)[] = [hex(data.color), data.outline ? hex(data.outline) : null, data.fill && (data.layout === 'two-tone' || data.layout === 'diagonal') ? hex(data.fill) : null]
  const out = new Uint8ClampedArray(W * H * 4)
  const inside = new Uint8Array(W * H)
  const { uv, pos, nrm } = surf
  for (let t = 0; t < surf.count; t++) {
    const u = t * 6
    const ax = uv[u] * k
    const ay = uv[u + 1] * k
    const bx = uv[u + 2] * k
    const by = uv[u + 3] * k
    const cx = uv[u + 4] * k
    const cy = uv[u + 5] * k
    const den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
    if (Math.abs(den) < 1e-9) continue
    const o = t * 9
    // Texel size on the car: the triangle's 3D size over its size in the template.
    const e3 = (i: number, j: number): number => Math.hypot(pos[o + i] - pos[o + j], pos[o + i + 1] - pos[o + j + 1], pos[o + i + 2] - pos[o + j + 2])
    const area2 = Math.abs(den)
    const l3 = e3(0, 3) + e3(3, 6) + e3(6, 0)
    const l2 = Math.hypot(ax - bx, ay - by) + Math.hypot(bx - cx, by - cy) + Math.hypot(cx - ax, cy - ay)
    const texel = l2 > 0 && area2 > 0 ? l3 / l2 : 0
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx)))
    const x1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx)))
    const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy)))
    const y1 = Math.min(H - 1, Math.ceil(Math.max(ay, by, cy)))
    const eps = -1e-4
    for (let y = y0; y <= y1; y++) {
      const py = y + 0.5
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5
        const l0 = ((by - cy) * (px - cx) + (cx - bx) * (py - cy)) / den
        if (l0 < eps) continue
        const l1 = ((cy - ay) * (px - cx) + (ax - cx) * (py - cy)) / den
        if (l1 < eps) continue
        const l2b = 1 - l0 - l1
        if (l2b < eps) continue
        const at = (i: number, arr: Float32Array): number => arr[o + i] * l0 + arr[o + 3 + i] * l1 + arr[o + 6 + i] * l2b
        const { d, mask } = stripeDistance(plan, at(0, pos), at(1, pos), at(2, pos), at(0, nrm), at(1, nrm), at(2, nrm))
        const cov = stripeCover(plan, d, mask, texel)
        let r = 0
        let g = 0
        let b = 0
        let a = 0
        for (let c = 0; c < 3; c++) {
          const col = cols[c]
          if (!col || cov[c] <= 0) continue
          r += col[0] * cov[c]
          g += col[1] * cov[c]
          b += col[2] * cov[c]
          a += cov[c]
        }
        const i = y * W + x
        inside[i] = 1
        const q = i * 4
        if (a > 0) {
          out[q] = r / a
          out[q + 1] = g / a
          out[q + 2] = b / a
          out[q + 3] = a * 255
        } else out[q + 3] = 0
      }
    }
  }
  if (bleed > 0) bleedInto(out, inside, W, H, bleed)
  return { data: out, width: W, height: H }
}

/** Grows the colors a few texels into the gaps between islands, never into an island. */
function bleedInto(out: Uint8ClampedArray, inside: Uint8Array, W: number, H: number, passes: number): void {
  const holds = inside.slice()
  for (let pass = 0; pass < passes; pass++) {
    const fills: number[] = []
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x
        if (holds[i]) continue
        let best = 0
        let bi = -1
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy
          if (yy < 0 || yy >= H) continue
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx
            if (xx < 0 || xx >= W) continue
            const j = yy * W + xx
            if (holds[j] && out[j * 4 + 3] > best) {
              best = out[j * 4 + 3]
              bi = j
            }
          }
        }
        if (bi >= 0) fills.push(i, bi)
        else if (pass === 0) {
          // Keep scanning; most texels have no island near them.
        }
      }
    if (!fills.length) break
    for (let n = 0; n < fills.length; n += 2) {
      const i = fills[n] * 4
      const j = fills[n + 1] * 4
      out[i] = out[j]
      out[i + 1] = out[j + 1]
      out[i + 2] = out[j + 2]
      out[i + 3] = out[j + 3]
    }
    for (let n = 0; n < fills.length; n += 2) holds[fills[n]] = 1
  }
}
