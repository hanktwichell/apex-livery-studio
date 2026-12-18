import { BRANDS } from './brandColorData'
import { normHex, type Swatch } from './swatches'

// Brand colours of motorsport manufacturers, sponsors and series, for the Brand Colours dialog.
// Each brand's values come from one source, named in its entry:
//   official   the brand's published guidelines or press kit
//   logo-file  the fills of the brand's vector logo
//   reference  a colour reference site checked against a second one, or the Simple Icons
//              set (CC0), whose colours come from the brand's own site or guidelines

export interface BrandColor {
  name: string
  hex: string
  pantone?: string
}

export type BrandSourceKind = 'official' | 'logo-file' | 'reference'

export interface Brand {
  name: string
  category: string
  colors: BrandColor[]
  source: string
  kind: BrandSourceKind
}

const CATEGORY_ORDER = [
  'Manufacturers',
  'Fuel and Oil',
  'Tyres',
  'Parts and Tools',
  'Apparel',
  'Sim Racing',
  'Drinks',
  'Watches',
  'Logistics and Retail',
  'Tech and Finance',
  'Series',
  'Heritage Liveries',
  'Racing Colours'
]

/** Categories in display order, leaving out any with no brands yet. */
export const BRAND_CATEGORIES = CATEGORY_ORDER.filter((c) => BRANDS.some((b) => b.category === c))

export const SOURCE_LABEL: Record<BrandSourceKind, string> = {
  official: 'Brand Guidelines',
  'logo-file': 'Logo File',
  reference: 'Colour Reference'
}

export { BRANDS }

const fold = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()

/** Brands in a category ('' for all) whose name, category, colour names, hex or Pantone match every word of a query. */
export function findBrands(query: string, category = ''): Brand[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  return BRANDS.filter((b) => {
    if (category && b.category !== category) return false
    if (!words.length) return true
    const hay = fold([b.name, b.category, ...b.colors.flatMap((c) => [c.name, c.hex, c.pantone ?? ''])].join(' '))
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

export function colorTitle(c: BrandColor): string {
  return `${c.name}: ${c.hex.toUpperCase()}${c.pantone ? `, Pantone ${c.pantone}` : ''}`
}
