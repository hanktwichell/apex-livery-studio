import type { RegionKey } from '../doc/types'
import type { Finish } from '../three/liveryMaterial'
import type { Swatch } from './swatches'

// Factory car paints: the make's paint name, its paint codes and an approximate on-screen
// color, with the finish each sim needs to look like that paint. The data is made by
// tools/car_paints (its README); every paint links the page it came from. The list itself
// is in carPaintList.ts; this file has no imports that run, so it can be tested on its own.

/** The kind of paint, which decides the finish in each sim. */
export type PaintType = 'solid' | 'metallic' | 'pearl' | 'matte' | 'satin' | 'chrome'

export interface CarPaint {
  make: string
  name: string
  /** The make's paint codes, main one first. */
  codes: string[]
  type: PaintType
  /** #rrggbb, an approximate on-screen color: screens and light change how paint looks. */
  hex: string
  /** First and last model year the paint was offered, when known. */
  years?: [number, number]
  source: string
}

export const PAINT_TYPE_LABEL: Record<PaintType, string> = {
  solid: 'Solid (gloss)',
  metallic: 'Metallic',
  pearl: 'Pearl',
  matte: 'Matte',
  satin: 'Satin',
  chrome: 'Chrome'
}

/** Paint data as the tool writes it: [make, name, codes joined by "/", type, hex, from year, to year, source]. */
export type PaintRow = [string, string, string, PaintType, string, number, number, string]

export function fromRow(r: PaintRow): CarPaint {
  const [make, name, codes, type, hex, from, to, source] = r
  return {
    make,
    name,
    codes: codes ? codes.split('/') : [],
    type,
    hex: /^#[0-9a-f]{6}$/i.test(hex) ? hex.toLowerCase() : '#000000',
    years: from && to ? [from, to] : undefined,
    source
  }
}

/** A paint's id: make, name and main code, unique in the list. */
export function paintId(p: CarPaint): string {
  return `${p.make}|${p.name}|${p.codes[0] ?? ''}`
}

export function paintById(paints: CarPaint[], id: string): CarPaint | undefined {
  return paints.find((p) => paintId(p) === id)
}

/** "Miami Blue (M5C)": the name the paint goes by in a swatch or a layer. */
export function paintLabel(p: CarPaint): string {
  return p.codes.length ? `${p.name} (${p.codes[0]})` : p.name
}

const fold = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

/**
 * Paints matching every word of `query` in the make, name, codes or type, of `make` and `type`
 * when given. A word that is a paint code exactly ranks that paint first.
 */
export function findPaints(paints: CarPaint[], query: string, make = '', type: PaintType | '' = ''): CarPaint[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  const out: { p: CarPaint; score: number }[] = []
  for (const p of paints) {
    if (make && p.make !== make) continue
    if (type && p.type !== type) continue
    const codes = p.codes.map(fold)
    const hay = fold(`${p.make} ${p.name} ${p.codes.join(' ')} ${p.type}`)
    if (!words.every((w) => hay.includes(w))) continue
    const score = words.some((w) => codes.includes(w)) ? 0 : words.length && fold(p.name).startsWith(words[words.length - 1]) ? 1 : 2
    out.push({ p, score })
  }
  return out.sort((a, b) => a.score - b.score || a.p.make.localeCompare(b.p.make) || a.p.name.localeCompare(b.p.name)).map((x) => x.p)
}

/** The paints as swatches named "Miami Blue (M5C)". */
export function paintSwatches(paints: CarPaint[]): Swatch[] {
  return paints.map((p) => ({ hex: p.hex, name: paintLabel(p) }))
}

// ---------------------------------------------------------------- finishes per sim

/** iRacing: the spec map preset (iracing/spec.ts SPEC_PRESETS) for the paint type. */
export function iracingSpecId(type: PaintType): string {
  return type === 'solid' ? 'gloss' : type
}

/**
 * LMU: the region the paint goes in and the material that region needs in LMU's livery
 * showroom. Only the black region (base paint) can be metallic or flake, so solid, metallic
 * and pearl paints go there. Matte and satin paints go in blue and chrome in green, the two
 * regions whose material is free to choose.
 */
export function lmuRegionFor(type: PaintType): { region: RegionKey; finish: string } {
  switch (type) {
    case 'metallic':
    case 'pearl':
      return { region: 'black', finish: 'metallic' }
    case 'matte':
      return { region: 'blue', finish: 'matte' }
    case 'satin':
      return { region: 'blue', finish: 'satin' }
    case 'chrome':
      return { region: 'green', finish: 'chrome' }
    default:
      return { region: 'black', finish: 'gloss' }
  }
}

/** ACC's material for decals.png or sponsors.png, as written in decals.json and sponsors.json (0 to 1). */
export interface AccMaterial {
  baseRoughness: number
  clearCoat: number
  clearCoatRoughness: number
  metallic: number
}

export interface AccPreset {
  id: PaintType
  label: string
  m: AccMaterial
}

/** Starting points for ACC's four material values, by paint type. */
export const ACC_PRESETS: AccPreset[] = [
  { id: 'solid', label: 'Gloss', m: { baseRoughness: 0, clearCoat: 1, clearCoatRoughness: 0, metallic: 0 } },
  { id: 'metallic', label: 'Metallic', m: { baseRoughness: 0.3, clearCoat: 1, clearCoatRoughness: 0, metallic: 0.7 } },
  { id: 'pearl', label: 'Pearl', m: { baseRoughness: 0.2, clearCoat: 1, clearCoatRoughness: 0, metallic: 0.4 } },
  { id: 'satin', label: 'Satin', m: { baseRoughness: 0.55, clearCoat: 0.5, clearCoatRoughness: 0.35, metallic: 0 } },
  { id: 'matte', label: 'Matte', m: { baseRoughness: 0.9, clearCoat: 0, clearCoatRoughness: 0.9, metallic: 0 } },
  { id: 'chrome', label: 'Chrome', m: { baseRoughness: 0, clearCoat: 0, clearCoatRoughness: 0, metallic: 1 } }
]

export function accMaterialFor(type: PaintType): AccMaterial {
  return { ...(ACC_PRESETS.find((p) => p.id === type) ?? ACC_PRESETS[0]).m }
}

/** The preset a material is, if any. */
export function accPresetOf(m: AccMaterial | undefined): AccPreset | undefined {
  if (!m) return undefined
  const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.005
  return ACC_PRESETS.find((p) => near(p.m.baseRoughness, m.baseRoughness) && near(p.m.clearCoat, m.clearCoat) && near(p.m.clearCoatRoughness, m.clearCoatRoughness) && near(p.m.metallic, m.metallic))
}

/** decals.json / sponsors.json as ACC writes them: tab indented, one value per line. */
export function accMaterialJson(m: AccMaterial): string {
  const v = (x: number): string => String(Math.round(Math.min(1, Math.max(0, x)) * 1000) / 1000)
  return `{\n\t"baseRoughness": ${v(m.baseRoughness)},\n\t"clearCoat": ${v(m.clearCoat)},\n\t"clearCoatRoughness": ${v(m.clearCoatRoughness)},\n\t"metallic": ${v(m.metallic)}\n}`
}

/** Reads a decals.json / sponsors.json (UTF-8 or UTF-16). Null when it isn't one. */
export function parseAccMaterial(bytes: Uint8Array): AccMaterial | null {
  let text: string
  if (bytes[0] === 0xff && bytes[1] === 0xfe) text = new TextDecoder('utf-16le').decode(bytes.subarray(2))
  else if (bytes.length > 1 && bytes[1] === 0 && bytes[0] !== 0) text = new TextDecoder('utf-16le').decode(bytes)
  else text = new TextDecoder().decode(bytes)
  try {
    const o = JSON.parse(text.replace(/^\uFEFF/, '')) as Record<string, unknown>
    const n = (k: string): number => (typeof o[k] === 'number' ? (o[k] as number) : NaN)
    const m = { baseRoughness: n('baseRoughness'), clearCoat: n('clearCoat'), clearCoatRoughness: n('clearCoatRoughness'), metallic: n('metallic') }
    return Object.values(m).every((x) => Number.isFinite(x)) ? m : null
  } catch {
    return null
  }
}

/** How the 3D view shows an ACC material (three.js physical material values). */
export function accPreviewFinish(m: AccMaterial): Finish {
  return {
    id: 'acc',
    label: 'ACC material',
    roughness: Math.min(1, Math.max(0.04, m.baseRoughness)),
    metalness: Math.min(1, Math.max(0, m.metallic)),
    clearcoat: Math.min(1, Math.max(0, m.clearCoat)),
    clearcoatRoughness: Math.min(1, Math.max(0.03, m.clearCoatRoughness)),
    flake: m.metallic > 0.2 && m.metallic < 0.95 ? m.metallic * 0.5 : 0,
    carbon: 0
  }
}
