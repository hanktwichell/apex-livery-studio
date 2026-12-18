import { BRANDS } from './brandColorData'
import { normHex, type Swatch } from './swatches'

// Brand colours of motorsport manufacturers, sponsors and series, for the Brand Colours dialog.
// Each brand names its source; a colour from another source names its own. The kinds:
//   official   the brand's published guidelines or press kit
//   logo-file  the flat colours of the brand's logo: its file on Wikimedia Commons, or the
//              SVG Logos (CC0), theSVG (MIT), car-brand-logos (MIT), Car Logos Dataset (MIT)
//              or VectorLogoZone sets
//   reference  a colour reference site checked against a second one, the Simple Icons set
//              (CC0) or theSVG, brandcolors.net, or the F1 team colours in FastF1 (MIT)
//   site-icon  the flat colours of the icon of the brand's website (from icons.duckduckgo.com)

export interface BrandColor {
  name: string
  hex: string
  pantone?: string
  /** Where this colour came from, when it isn't the brand's source. */
  source?: string
  kind?: BrandSourceKind
}

export type BrandSourceKind = 'official' | 'logo-file' | 'reference' | 'site-icon'

export interface Brand {
  name: string
  category: string
  colors: BrandColor[]
  source: string
  kind: BrandSourceKind
  /** The series whose cars or teams the brand sponsored in the 2026 season. */
  series?: string[]
}

const CATEGORY_ORDER = [
  'Manufacturers',
  'Teams',
  'Series',
  'Fuel and Oil',
  'Tyres',
  'Parts and Tools',
  'Apparel',
  'Sim Racing and Gaming',
  'Drinks',
  'Food',
  'Watches',
  'Logistics and Retail',
  'Travel',
  'Tech',
  'Finance and Insurance',
  'Telecoms and Media',
  'Betting',
  'Health and Beauty',
  'Industry and Services',
  'Other Sponsors',
  'Heritage Sponsors',
  'Racing Colours'
]

/** Categories in display order, leaving out any with no brands yet. */
export const BRAND_CATEGORIES = CATEGORY_ORDER.filter((c) => BRANDS.some((b) => b.category === c))

/** Series filter values and their menu names, in menu order. */
export const SERIES_LABEL: Record<string, string> = {
  WEC: 'WEC',
  F1: 'Formula 1',
  NASCAR: 'NASCAR Cup',
  IndyCar: 'IndyCar',
  MotoGP: 'MotoGP'
}

/** Series in menu order, leaving out any with no brands yet. */
export const BRAND_SERIES = Object.keys(SERIES_LABEL).filter((k) => BRANDS.some((b) => b.series?.includes(k)))

export const SOURCE_LABEL: Record<BrandSourceKind, string> = {
  official: 'Brand Guidelines',
  'logo-file': 'Logo File',
  reference: 'Colour Reference',
  'site-icon': 'Site Icon'
}

export { BRANDS }

const fold = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()

/** Brands in a category and series ('' for all) whose name, category, series, colour names, hex or Pantone match every word of a query. */
export function findBrands(query: string, category = '', series = ''): Brand[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  return BRANDS.filter((b) => {
    if (category && b.category !== category) return false
    if (series && !b.series?.includes(series)) return false
    if (!words.length) return true
    const tags = (b.series ?? []).flatMap((k) => [k, SERIES_LABEL[k] ?? ''])
    const hay = fold([b.name, b.category, ...tags, ...b.colors.flatMap((c) => [c.name, c.hex, c.pantone ?? ''])].join(' '))
    return words.every((w) => hay.includes(w.replace(/^#/, '')) || hay.includes(w))
  })
}

export function brandByName(name: string): Brand | undefined {
  return BRANDS.find((b) => b.name === name)
}

/** A brand's colours as swatches, the Pantone reference in the name where the brand gives one. */
export function brandSwatches(b: Brand): Swatch[] {
  const out: Swatch[] = []
  for (const c of b.colors) {
    const hex = normHex(c.hex)
    if (!hex || out.some((s) => s.hex === hex)) continue
    out.push({ hex, name: c.pantone ? `${c.name} (Pantone ${c.pantone})` : c.name })
  }
  return out
}

/** The brand's sources, its own first, then each other one its colours name. */
export function brandSources(b: Brand): { url: string; kind: BrandSourceKind }[] {
  const out = [{ url: b.source, kind: b.kind }]
  for (const c of b.colors) if (c.source && !out.some((s) => s.url === c.source)) out.push({ url: c.source, kind: c.kind ?? 'reference' })
  return out
}

export function colorTitle(c: BrandColor, b?: Brand): string {
  const src = b && brandSources(b).length > 1 ? `\n${SOURCE_LABEL[c.kind ?? b.kind]}: ${c.source ?? b.source}` : ''
  return `${c.name}: ${c.hex.toUpperCase()}${c.pantone ? `, Pantone ${c.pantone}` : ''}${src}`
}
