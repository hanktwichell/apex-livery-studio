// Zones read from an iRacing template. iRacing's template .psd files carry hidden layers of
// solid blocks where the series' sponsor and number decals go ("Sponsor Blocks", "Number
// Blocks"), and the stock decals themselves. Each block becomes a zone; the two sides of the
// car are laid out as a pair either side of a fold, so each zone is matched with its twin, and
// the stock decals show whether the twin reads mirrored or turned upside down. Based on the
// template reading in Clearcoat (OblivionsPeak/clearcoat), used with its developer's agreement.

export interface Gray {
  w: number
  h: number
  data: Float32Array
}

export interface ImageLike {
  width: number
  height: number
  data: Uint8ClampedArray | Uint8Array
}

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

/** How a zone's twin on the other side of the car reads. */
export type TwinKind = 'flipV' | 'rot180' | 'same'

export const SPONSOR_LAYER = /sponsor/i
export const NUMBER_LAYER = /number/i
/** Other series' versions of the same blocks. */
export const NUMBER_SKIP = /leaderboard|official/i
export const DECAL_LAYER = /(decal|logos?)\b/i

export function blockKind(name: string): 'sponsor' | 'number' | null {
  if (SPONSOR_LAYER.test(name)) return 'sponsor'
  if (NUMBER_LAYER.test(name) && !NUMBER_SKIP.test(name)) return 'number'
  return null
}

/**
 * Boxes around each connected (4-way) area where alpha is over `thresh`, top to bottom then
 * left to right. Areas under `minArea` pixels are left out.
 */
export function alphaComponents(img: ImageLike, minArea = 300, thresh = 0): (Box & { area: number })[] {
  const W = img.width
  const H = img.height
  const d = img.data
  const seen = new Uint8Array(W * H)
  const out: (Box & { area: number })[] = []
  const stack: number[] = []
  for (let start = 0; start < W * H; start++) {
    if (seen[start] || d[start * 4 + 3] <= thresh) continue
    let x1 = W
    let y1 = H
    let x2 = -1
    let y2 = -1
    let area = 0
    stack.push(start)
    seen[start] = 1
    while (stack.length) {
      const i = stack.pop()!
      const x = i % W
      const y = (i - x) / W
      area++
      if (x < x1) x1 = x
      if (x > x2) x2 = x
      if (y < y1) y1 = y
      if (y > y2) y2 = y
      const push = (j: number): void => {
        if (!seen[j] && d[j * 4 + 3] > thresh) {
          seen[j] = 1
          stack.push(j)
        }
      }
      if (x > 0) push(i - 1)
      if (x < W - 1) push(i + 1)
      if (y > 0) push(i - W)
      if (y < H - 1) push(i + W)
    }
    if (area >= minArea) out.push({ x: x1, y: y1, w: x2 - x1 + 1, h: y2 - y1 + 1, area })
  }
  out.sort((a, b) => a.y - b.y || a.x - b.x)
  return out
}

const cy = (r: Box): number => r.y + r.h / 2

function isTwin(a: Box, b: Box, axis: number, tol: number): boolean {
  return Math.abs(a.x - b.x) <= tol && Math.abs(a.w - b.w) <= tol && Math.abs(a.h - b.h) <= tol && Math.abs((cy(a) + cy(b)) / 2 - axis) <= tol
}

/**
 * The line the two sides of the car fold about. Most sheets fold at half height, but not all,
 * so it is voted from every pair of same-size boxes in the same column. Two pairs at least.
 */
export function detectMirrorAxis(rects: Box[], fallback: number, tol = 6): number {
  const mids: number[] = []
  for (let i = 0; i < rects.length; i++)
    for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i]
      const b = rects[j]
      if (Math.abs(a.x - b.x) <= tol && Math.abs(a.w - b.w) <= tol && Math.abs(a.h - b.h) <= tol) mids.push((cy(a) + cy(b)) / 2)
    }
  if (!mids.length) return fallback
  let best = fallback
  let bestN = 0
  for (const m of mids) {
    const n = mids.filter((o) => Math.abs(o - m) <= tol).length
    const closer = Math.abs(m - fallback) < Math.abs(best - fallback)
    if (n > bestN || (n === bestN && closer)) {
      best = m
      bestN = n
    }
  }
  if (bestN < 2) return fallback
  return Math.abs(best - fallback) <= tol ? fallback : Math.round(best)
}

/** Pairs of twin boxes (indexes); a box is in one pair at most. */
export function pairTwins(rects: Box[], axis: number, tol = 6): [number, number][] {
  const used = new Set<number>()
  const pairs: [number, number][] = []
  for (let i = 0; i < rects.length; i++) {
    if (used.has(i)) continue
    for (let j = i + 1; j < rects.length; j++) {
      if (used.has(j)) continue
      if (isTwin(rects[i], rects[j], axis, tol)) {
        pairs.push([i, j])
        used.add(i)
        used.add(j)
        break
      }
    }
  }
  return pairs
}

/** Brightness times alpha of a box of an image. */
export function blobGray(img: ImageLike, r: Box): Gray {
  const out = new Float32Array(r.w * r.h)
  for (let y = 0; y < r.h; y++)
    for (let x = 0; x < r.w; x++) {
      const i = ((r.y + y) * img.width + (r.x + x)) * 4
      out[y * r.w + x] = (0.3 * img.data[i] + 0.59 * img.data[i + 1] + 0.11 * img.data[i + 2]) * (img.data[i + 3] / 255)
    }
  return { w: r.w, h: r.h, data: out }
}

function correlate(A: Gray, B: Gray, map: (x: number, y: number, w: number, h: number) => [number, number]): number {
  const w = Math.min(A.w, B.w)
  const h = Math.min(A.h, B.h)
  const ax0 = (A.w - w) >> 1
  const ay0 = (A.h - h) >> 1
  const bx0 = (B.w - w) >> 1
  const by0 = (B.h - h) >> 1
  const n = w * h
  if (!n) return 0
  const av = new Float32Array(n)
  const bv = new Float32Array(n)
  let sa = 0
  let sb = 0
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [sx, sy] = map(x, y, w, h)
      const a = A.data[(ay0 + sy) * A.w + ax0 + sx]
      const b = B.data[(by0 + y) * B.w + bx0 + x]
      av[y * w + x] = a
      bv[y * w + x] = b
      sa += a
      sb += b
    }
  const ma = sa / n
  const mb = sb / n
  let num = 0
  let da = 0
  let db = 0
  for (let i = 0; i < n; i++) {
    const a = av[i] - ma
    const b = bv[i] - mb
    num += a * b
    da += a * a
    db += b * b
  }
  const den = Math.sqrt(da * db)
  return den > 0 ? num / den : 0
}

/** How B relates to A, and by how much it beats the next reading (under about 0.1: can't tell). */
export function twinRelation(A: Gray, B: Gray): { kind: TwinKind; margin: number } {
  const scores: [TwinKind, number][] = [
    ['rot180', correlate(A, B, (x, y, w, h) => [w - 1 - x, h - 1 - y])],
    ['flipV', correlate(A, B, (x, y, w, h) => [x, h - 1 - y])],
    ['same', correlate(A, B, (x, y) => [x, y])]
  ]
  scores.sort((p, q) => q[1] - p[1])
  return { kind: scores[0][0], margin: scores[0][1] - scores[1][1] }
}

/** Twin decals in the template's stock decals and how each pair reads; `a` is the upper one. */
export function inferDecalPairs(img: ImageLike, axis: number, minArea = 400, relTol = 0.15, minMargin = 0.1): { a: Box; b: Box; kind: TwinKind }[] {
  const blobs = alphaComponents(img, minArea)
  const grays = new Map<Box, Gray>()
  const gray = (r: Box): Gray => {
    let g = grays.get(r)
    if (!g) grays.set(r, (g = blobGray(img, r)))
    return g
  }
  const pairs: { a: Box; b: Box; kind: TwinKind }[] = []
  for (let i = 0; i < blobs.length; i++)
    for (let j = i + 1; j < blobs.length; j++) {
      const a = blobs[i]
      const b = blobs[j]
      if (!isTwin(a, b, axis, relTol * Math.max(a.w, a.h) + 4)) continue
      const rel = twinRelation(gray(a), gray(b))
      if (rel.margin < minMargin) continue
      const up = cy(a) <= cy(b)
      pairs.push({ a: up ? a : b, b: up ? b : a, kind: rel.kind })
    }
  return pairs
}

export interface FoundZone extends Box {
  kind: 'sponsor' | 'number'
  /** Index of its twin on the other side, if any. */
  twin?: number
  twinKind?: TwinKind
  /** 180 when a logo here should be upside down on the sheet to read the right way on the car. */
  turn: 0 | 180
}

/**
 * Zones from the block images (one per kind, the size of the sheet), paired with their twins.
 * `decals` (the stock decals, same size) tell how each pair reads; without them twins are
 * taken as mirrored top to bottom.
 */
export function findTemplateZones(blocks: { kind: 'sponsor' | 'number'; img: ImageLike }[], decals: ImageLike | null, sheetHeight: number): { zones: FoundZone[]; axis: number } {
  const zones: FoundZone[] = []
  for (const b of blocks) for (const r of alphaComponents(b.img, 300)) zones.push({ kind: b.kind, x: r.x, y: r.y, w: r.w, h: r.h, turn: 0 })
  zones.sort((a, b) => a.y - b.y || a.x - b.x)
  const axis = detectMirrorAxis(zones, Math.round(sheetHeight / 2))
  for (const [i, j] of pairTwins(zones, axis)) {
    zones[i].twin = j
    zones[j].twin = i
    zones[i].twinKind = zones[j].twinKind = 'flipV'
  }
  if (decals) {
    const pairs = inferDecalPairs(decals, axis)
    if (pairs.length) orient(zones, pairs, axis)
  }
  return { zones, axis }
}

/** Each zone takes the reading of the nearest stock decal pair on its own side; twins agree. */
function orient(zones: FoundZone[], pairs: { a: Box; b: Box; kind: TwinKind }[], axis: number): void {
  const picks = new Map<FoundZone, { kind: TwinKind; dist: number; top: boolean }>()
  for (const z of zones) {
    const zc = cy(z)
    if (Math.abs(zc - axis) < z.h / 2) continue
    const top = zc < axis
    let best: { kind: TwinKind; dist: number; top: boolean } | null = null
    for (const p of pairs) {
      const blob = top ? p.a : p.b
      const dist = Math.hypot(blob.x + blob.w / 2 - (z.x + z.w / 2), cy(blob) - zc)
      if (!best || dist < best.dist) best = { kind: p.kind, dist, top }
    }
    if (best) picks.set(z, best)
  }
  for (const z of zones) {
    const m = z.twin !== undefined ? zones[z.twin] : null
    const pz = picks.get(z)
    const pm = m ? picks.get(m) : undefined
    if (!m || !pz || !pm || pz.kind === pm.kind) continue
    const win = pz.dist <= pm.dist ? pz : pm
    picks.set(z, { ...pz, kind: win.kind })
    picks.set(m, { ...pm, kind: win.kind })
  }
  for (const [z, p] of picks) {
    z.turn = p.kind === 'rot180' && p.top ? 180 : 0
    if (z.twin !== undefined) z.twinKind = p.kind
  }
}

/** Scale and place that fit a w x h logo in a zone with a margin, centered, turned by `turn`. */
export function fitToZone(w: number, h: number, zone: Box, turn = 0, margin = 0.08): { cx: number; cy: number; scale: number } {
  const t = ((turn % 360) + 360) % 360
  const [ew, eh] = t === 90 || t === 270 ? [h, w] : [w, h]
  const scale = Math.min((zone.w * (1 - 2 * margin)) / Math.max(1, ew), (zone.h * (1 - 2 * margin)) / Math.max(1, eh))
  return { cx: zone.x + zone.w / 2, cy: zone.y + zone.h / 2, scale }
}

/**
 * Share of a layer's opaque pixels (alpha over 12) that land where the template's mask says the
 * paint doesn't show (mask alpha over 127). Both images the same size; null for an empty layer.
 */
export function offPaintFraction(layer: ImageLike, mask: ImageLike): number | null {
  const n = Math.min(layer.width * layer.height, mask.width * mask.height)
  let opaque = 0
  let off = 0
  for (let i = 0; i < n; i++) {
    if (layer.data[i * 4 + 3] <= 12) continue
    opaque++
    if (mask.data[i * 4 + 3] > 127) off++
  }
  return opaque ? off / opaque : null
}
