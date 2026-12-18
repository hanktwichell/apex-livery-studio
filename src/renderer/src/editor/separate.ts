/**
 * Color separation: the main colors of a flat picture (a paint imported from a game, a baked
 * logo) found and split into one layer per color, so each can be changed on its own.
 *
 * Adapted from Clearcoat's separate.js (used with permission).
 */

export interface PaletteColor {
  r: number
  g: number
  b: number
  count: number
}

export interface SeparatedPart {
  color: string
  data: Uint8ClampedArray
  count: number
}

const binKey = (r: number, g: number, b: number): number => ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)

/**
 * Up to maxColors colors that each cover at least minShare of the opaque pixels, most
 * common first. Colors close to one another (an edge fading between two colors) are merged.
 */
export function detectPalette(data: Uint8ClampedArray, opts: { maxColors?: number; minShare?: number; step?: number } = {}): PaletteColor[] {
  const maxColors = opts.maxColors ?? 8
  const minShare = opts.minShare ?? 0.01
  const step = opts.step ?? 4
  const bins = new Map<number, { count: number; r: number; g: number; b: number }>()
  let total = 0
  for (let p = 0; p < data.length; p += 4 * step) {
    if (data[p + 3] < 128) continue
    total++
    const key = binKey(data[p], data[p + 1], data[p + 2])
    let b = bins.get(key)
    if (!b) bins.set(key, (b = { count: 0, r: 0, g: 0, b: 0 }))
    b.count++
    b.r += data[p]
    b.g += data[p + 1]
    b.b += data[p + 2]
  }
  if (!total) return []
  const cand = [...bins.values()].map((b) => ({ count: b.count, r: b.r / b.count, g: b.g / b.count, b: b.b / b.count })).sort((a, b) => b.count - a.count)
  const MERGE2 = 44 * 44
  const palette: PaletteColor[] = []
  for (const c of cand) {
    let near: PaletteColor | null = null
    for (const p of palette) {
      const dr = p.r - c.r
      const dg = p.g - c.g
      const db = p.b - c.b
      if (dr * dr + dg * dg + db * db <= MERGE2) {
        near = p
        break
      }
    }
    if (near) {
      const n = near.count + c.count
      near.r = (near.r * near.count + c.r * c.count) / n
      near.g = (near.g * near.count + c.g * c.count) / n
      near.b = (near.b * near.count + c.b * c.count) / n
      near.count = n
    } else if (palette.length < maxColors * 2) palette.push({ ...c })
  }
  return palette
    .filter((p) => p.count / total >= minShare)
    .sort((a, b) => b.count - a.count)
    .slice(0, maxColors)
    .map((p) => ({ r: Math.round(p.r), g: Math.round(p.g), b: Math.round(p.b), count: p.count }))
}

const hex = (c: { r: number; g: number; b: number }): string => '#' + [c.r, c.g, c.b].map((v) => v.toString(16).padStart(2, '0')).join('')

/**
 * One pixel array per palette color. Each opaque pixel goes to its nearest color and keeps its
 * own color and alpha, so edges and shading survive. Colors that get no pixels are left out.
 */
export function splitByPalette(data: Uint8ClampedArray, palette: { r: number; g: number; b: number }[]): SeparatedPart[] {
  const parts = palette.map(() => new Uint8ClampedArray(data.length))
  const counts = new Array<number>(palette.length).fill(0)
  for (let p = 0; p < data.length; p += 4) {
    const a = data[p + 3]
    if (!a) continue
    let best = 0
    let bd = Infinity
    for (let k = 0; k < palette.length; k++) {
      const dr = data[p] - palette[k].r
      const dg = data[p + 1] - palette[k].g
      const db = data[p + 2] - palette[k].b
      const d = dr * dr + dg * dg + db * db
      if (d < bd) {
        bd = d
        best = k
      }
    }
    const out = parts[best]
    out[p] = data[p]
    out[p + 1] = data[p + 1]
    out[p + 2] = data[p + 2]
    out[p + 3] = a
    counts[best]++
  }
  return palette.map((c, k) => ({ color: hex(c), data: parts[k], count: counts[k] })).filter((part) => part.count > 0)
}
