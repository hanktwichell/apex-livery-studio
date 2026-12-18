import type { PixelLayer } from '../doc/types'
import { svgColors } from './layerSource'

// Brand swatches: named groups of colors, kept in the file (saved in the .psd) or in the app's
// library (in every file). A logo's colors can start a group.

export interface Swatch {
  /** #rrggbb, lower case. */
  hex: string
  name?: string
}

export interface SwatchGroup {
  id: string
  name: string
  colors: Swatch[]
  /** The company the group is a palette of, in the logo and palette library. */
  company?: string
}

/** Where a group is kept: the open file or the app's library. */
export type SwatchPlace = 'file' | 'library'

export function newSwatchId(): string {
  return Math.random().toString(36).slice(2, 10)
}

export function normHex(c: string): string | null {
  const s = c.trim().toLowerCase()
  const m = /^#?([0-9a-f]{6})$/.exec(s) ?? /^#?([0-9a-f]{3})$/.exec(s)
  if (!m) return null
  return '#' + (m[1].length === 3 ? m[1].split('').map((ch) => ch + ch).join('') : m[1])
}

/** A group's colors plus new ones it doesn't have yet. */
export function withColors(g: SwatchGroup, add: Swatch[]): SwatchGroup {
  const have = new Set(g.colors.map((c) => c.hex))
  const fresh: Swatch[] = []
  for (const c of add) {
    if (have.has(c.hex)) continue
    have.add(c.hex)
    fresh.push(c)
  }
  return { ...g, colors: [...g.colors, ...fresh] }
}

const lab = (r: number, g: number, b: number): [number, number, number] => {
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

/**
 * The colors a raster logo is made of: solid pixels counted in small color bins, then each
 * bin's mean, most used first. Bins under about 1% of the logo (edges, shading) are left out,
 * as are colors close to one already taken (ΔE under 8).
 */
export function imageColors(c: HTMLCanvasElement, max = 12): string[] {
  const d = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data
  const bins = new Map<number, [number, number, number, number]>()
  let solid = 0
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 250) continue
    solid++
    const key = ((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3)
    const b = bins.get(key)
    if (b) {
      b[0] += d[i]
      b[1] += d[i + 1]
      b[2] += d[i + 2]
      b[3]++
    } else bins.set(key, [d[i], d[i + 1], d[i + 2], 1])
  }
  if (!solid) return []
  const ranked = [...bins.values()].sort((a, b) => b[3] - a[3])
  const taken: { rgb: [number, number, number]; lab: [number, number, number] }[] = []
  for (const [r, g, b, n] of ranked) {
    if (n < solid * 0.01 || taken.length >= max) break
    const rgb: [number, number, number] = [Math.round(r / n), Math.round(g / n), Math.round(b / n)]
    const l = lab(...rgb)
    if (taken.some((t) => Math.hypot(t.lab[0] - l[0], t.lab[1] - l[1], t.lab[2] - l[2]) < 8)) continue
    taken.push({ rgb, lab: l })
  }
  return taken.map((t) => '#' + t.rgb.map((v) => v.toString(16).padStart(2, '0')).join(''))
}

/** A layer's colors: an SVG logo's own values, exactly; other layers from their pixels. */
export function layerColors(l: PixelLayer): string[] {
  if (l.source?.kind === 'svg' && l.source.svg) {
    const cs = svgColors(l.source.svg)
    if (cs.length) return cs.slice(0, 24)
  }
  return imageColors(l.canvas)
}

/** Swatch groups from a file or the settings, with anything malformed left out. */
export function cleanGroups(v: unknown): SwatchGroup[] {
  if (!Array.isArray(v)) return []
  const out: SwatchGroup[] = []
  for (const g of v as Partial<SwatchGroup>[]) {
    if (!g || typeof g !== 'object' || !Array.isArray(g.colors)) continue
    const colors: Swatch[] = []
    for (const c of g.colors as Partial<Swatch>[]) {
      const hex = c && typeof c.hex === 'string' ? normHex(c.hex) : null
      if (!hex) continue
      colors.push(typeof c.name === 'string' && c.name ? { hex, name: c.name.slice(0, 60) } : { hex })
    }
    const group: SwatchGroup = { id: typeof g.id === 'string' && g.id ? g.id : newSwatchId(), name: typeof g.name === 'string' && g.name ? g.name.slice(0, 60) : 'Swatches', colors }
    if (typeof g.company === 'string' && g.company.trim()) group.company = g.company.trim().slice(0, 80)
    out.push(group)
  }
  return out
}
