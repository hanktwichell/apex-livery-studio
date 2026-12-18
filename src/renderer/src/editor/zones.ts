import type { LiveryDocument } from '../doc/document'
import type { Layer, PixelLayer, Rect } from '../doc/types'
import { parseColor } from './pixels'
import { alphaBounds } from './transform'
import type { ExportCheck } from './exportCheck'

// Zones on the template: where the numbers go, places kept for sponsors or a windshield banner,
// and areas that must stay clear. A series sets its own rules (a least number height, a least
// contrast), so they are the user's to set; none are assumed. Zones are saved in the file and,
// per template, as a preset that a new file from the same template starts with.

export type ZoneKind = 'number' | 'sponsor' | 'clear'

export interface Zone {
  id: string
  name: string
  kind: ZoneKind
  x: number
  y: number
  w: number
  h: number
  /** Number zones: the least height of the digits in px (outlines not counted); 0 or unset for none. */
  minHeight?: number
  /** Number zones: the least contrast ratio between the digits and what is round them; 0 or unset for none. */
  minContrast?: number
  /** The matching zone on the other side of the car (read from an iRacing template). */
  twin?: string
  /** How the twin reads: mirrored top to bottom, turned 180 degrees, or the same. */
  twinKind?: 'flipV' | 'rot180' | 'same'
  /** 180 when a logo here sits upside down on the sheet to read the right way on the car. */
  turn?: 0 | 180
}

export const ZONE_KINDS: { id: ZoneKind; label: string; tip: string }[] = [
  { id: 'number', label: 'Number', tip: 'A number goes here. The Number tool fits a number to the zone when you click inside it.' },
  { id: 'sponsor', label: 'Sponsor', tip: 'Kept for a sponsor, a windshield banner or a series decal.' },
  { id: 'clear', label: 'Keep Clear', tip: 'No logos, numbers or text here. The export window says when one reaches into it.' }
]

export const ZONE_COLORS: Record<ZoneKind, string> = { number: '#2ec4ff', sponsor: '#4cd964', clear: '#ff5a5a' }

/** Contrast ratio most sign and plate rules start from (as WCAG's for large type). */
export const DEFAULT_MIN_CONTRAST = 3

/** The key a template's zone preset is kept under: its name and size. */
export function zoneKey(doc: LiveryDocument): string {
  return `${doc.templateName ?? doc.name}|${doc.width}x${doc.height}`
}

export function newZoneId(): string {
  return Math.random().toString(36).slice(2, 10)
}

/** A name for a new zone of this kind not used yet ("Number 2"). */
export function nextZoneName(zones: Zone[], kind: ZoneKind): string {
  const base = ZONE_KINDS.find((k) => k.id === kind)!.label
  for (let i = 1; ; i++) {
    const n = `${base} ${i}`
    if (!zones.some((z) => z.name === n)) return n
  }
}

export function zoneContains(z: Zone, x: number, y: number): boolean {
  return x >= z.x && y >= z.y && x < z.x + z.w && y < z.y + z.h
}

function overlap(a: Rect, b: Rect): Rect | null {
  const x0 = Math.max(a.x, b.x)
  const y0 = Math.max(a.y, b.y)
  const x1 = Math.min(a.x + a.w, b.x + b.w)
  const y1 = Math.min(a.y + a.h, b.y + b.h)
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null
}

/** sRGB relative luminance, 0..1. */
export function luminance(rgb: [number, number, number]): number {
  const f = (v: number): number => {
    const c = v / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2])
}

/** Contrast ratio between two colors, 1 to 21. */
export function contrast(a: [number, number, number], b: [number, number, number]): number {
  const la = luminance(a)
  const lb = luminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

/** A layer's painted area in the document, or null when it has none. */
export function layerRect(l: PixelLayer): Rect | null {
  const r = alphaBounds(l.canvas)
  return r ? { x: r.x + l.x, y: r.y + l.y, w: r.w, h: r.h } : null
}

/** Whether a layer's pixels reach into a rectangle (alpha over about 12%). */
function reaches(l: PixelLayer, r: Rect): boolean {
  const o = overlap({ x: l.x, y: l.y, w: l.canvas.width, h: l.canvas.height }, r)
  if (!o) return false
  const d = l.canvas.getContext('2d', { willReadFrequently: true })!.getImageData(o.x - l.x, o.y - l.y, o.w, o.h).data
  for (let i = 3; i < d.length; i += 4) if (d[i] > 32) return true
  return false
}

/** Number layers, and the layers zone rules treat as artwork: text, numbers and logos. */
export function isNumberLayer(l: Layer): l is PixelLayer {
  return l.kind === 'pixel' && !!l.textData?.number
}

function isArtwork(l: Layer): l is PixelLayer {
  return l.kind === 'pixel' && (!!l.textData || !!l.source)
}

/** What the checks need from the editor for one number layer. */
export interface NumberMeasure {
  /** Height of the digits alone in document px. */
  digits: number
  /** Contrast of the digits with the first outline, or with the paint under the number when there is none. */
  contrast: number
  /** What the digits were measured against. */
  against: 'outline' | 'paint'
}

/** Contrast of a fill with the paint under a number, at the darker or lighter tenth of it. */
export function contrastWithPaint(fill: string, below: Uint8ClampedArray, cover: Uint8ClampedArray): number {
  const f = parseColor(fill)
  const r: number[] = []
  for (let i = 0; i < cover.length; i += 4) {
    if (cover[i + 3] < 128 || below[i + 3] < 128) continue
    r.push(contrast(f, [below[i], below[i + 1], below[i + 2]]))
  }
  if (!r.length) return 21
  r.sort((a, b) => a - b)
  return r[Math.floor(r.length * 0.1)]
}

const fmt = (v: number): string => (Math.round(v * 10) / 10).toString()

/**
 * The zones' rules against the file: a number in each number zone, tall enough and readable,
 * and nothing placed in a keep-clear area. `measure` gives a number layer's digit height and contrast.
 */
export function zoneChecks(doc: LiveryDocument, zones: Zone[], measure: (l: PixelLayer) => NumberMeasure | null, isTemplate: (l: Layer) => boolean): ExportCheck[] {
  const out: ExportCheck[] = []
  if (!zones.length) return out
  const visible: PixelLayer[] = []
  const hidden = new Set<Layer>()
  for (const { layer } of doc.walk()) {
    if (!layer.visible || hidden.has(layer) || layer.role) {
      if (layer.kind === 'group') for (const { layer: c } of doc.walk(layer)) hidden.add(c)
      continue
    }
    if (doc.isInRegion(layer) || isTemplate(layer)) continue
    if (layer.kind === 'pixel') visible.push(layer)
  }
  const numbers = visible.filter(isNumberLayer).map((l) => ({ l, r: layerRect(l) })).filter((n) => n.r)
  let fine = 0
  for (const z of zones) {
    if (z.kind === 'number') {
      const inside = numbers.filter(({ r }) => zoneContains(z, r!.x + r!.w / 2, r!.y + r!.h / 2))
      if (!inside.length) {
        out.push({ level: 'warn', text: `${z.name} has no number layer.` })
        continue
      }
      let ok = true
      for (const { l } of inside) {
        const m = measure(l)
        if (!m) continue
        if (z.minHeight && m.digits + 0.5 < z.minHeight) {
          ok = false
          out.push({ level: 'warn', text: `${z.name}: "${l.textData!.text}" is ${Math.round(m.digits)} px tall, under the ${z.minHeight} px set for the zone.` })
        }
        if (z.minContrast && m.contrast < z.minContrast) {
          ok = false
          const what = m.against === 'outline' ? 'its first outline' : 'the paint under it'
          out.push({ level: 'warn', text: `${z.name}: "${l.textData!.text}" has a contrast of ${fmt(m.contrast)}:1 with ${what}, under the ${fmt(z.minContrast)}:1 set for the zone.` })
        }
      }
      if (ok) fine++
    } else if (z.kind === 'clear') {
      const inside = visible.filter((l) => isArtwork(l) && reaches(l, z))
      if (inside.length) {
        const names = inside.slice(0, 4).map((l) => `"${l.name}"`)
        const more = inside.length > 4 ? ` and ${inside.length - 4} more` : ''
        out.push({ level: 'warn', text: `${names.join(', ')}${more} ${inside.length > 1 ? 'reach' : 'reaches'} into ${z.name}, which is kept clear.` })
      } else fine++
    } else {
      if (!visible.some((l) => isArtwork(l) && reaches(l, z))) out.push({ level: 'info', text: `${z.name} has no logo or text in it yet.` })
      else fine++
    }
  }
  if (fine === zones.length) out.push({ level: 'ok', text: `All ${zones.length} zone${zones.length > 1 ? 's' : ''} pass.` })
  return out
}
