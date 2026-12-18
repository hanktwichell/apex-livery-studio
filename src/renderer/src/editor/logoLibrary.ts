import type { LibraryLogo } from '../../../shared/ipc'
import type { Brand } from './brandColors'
import type { SwatchGroup } from './swatches'

// The logo and palette library, by company: each company's saved logo variants (the user's
// and the built-in ones), its saved palettes, and its built-in brand colors.

export interface LibraryCompany {
  name: string
  logos: LibraryLogo[]
  palettes: SwatchGroup[]
  brand?: Brand
}

const fold = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()

/** The key two company names are matched by: case and accents don't count. */
export const companyKey = fold

/** The company a palette belongs to: the one it names, else a brand or company of the same name. */
export function paletteCompany(g: SwatchGroup, known: (key: string) => boolean): string | null {
  if (g.company) return g.company
  return known(fold(g.name)) ? g.name : null
}

/**
 * Companies from saved logos, library palettes and the built-in brands, sorted by name. With
 * `all` false, only companies that have a logo or a palette.
 */
export function libraryCompanies(logos: LibraryLogo[], palettes: SwatchGroup[], brands: Brand[], all: boolean): LibraryCompany[] {
  const byKey = new Map<string, LibraryCompany>()
  const get = (name: string): LibraryCompany => {
    const k = fold(name)
    let c = byKey.get(k)
    if (!c) byKey.set(k, (c = { name, logos: [], palettes: [] }))
    return c
  }
  for (const b of brands) get(b.name).brand = b
  for (const l of logos) {
    const c = get(l.company)
    // A user's folder named differently from the brand (case, accents) keeps the brand's name.
    c.logos.push(l)
  }
  for (const g of palettes) {
    const name = paletteCompany(g, (k) => byKey.has(k) && (byKey.get(k)!.logos.length > 0 || !!byKey.get(k)!.brand))
    if (name) get(name).palettes.push(g)
  }
  const out = [...byKey.values()].filter((c) => all || c.logos.length || c.palettes.length)
  for (const c of out) c.logos.sort(logoOrder)
  return out.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }))
}

/** The user's logos first, then by variant name. */
function logoOrder(a: LibraryLogo, b: LibraryLogo): number {
  if (a.builtIn !== b.builtIn) return a.builtIn ? 1 : -1
  return a.variant.localeCompare(b.variant, undefined, { sensitivity: 'base', numeric: true })
}

/** Companies whose name, brand category, logo variants or palette names match every word of a query. */
export function findCompanies(list: LibraryCompany[], query: string): LibraryCompany[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (!words.length) return list
  return list.filter((c) => {
    const hay = fold([c.name, c.brand?.category ?? '', ...c.logos.map((l) => l.variant), ...c.palettes.map((p) => p.name)].join(' '))
    return words.every((w) => hay.includes(w))
  })
}

/** Palettes not tied to any company, shown on their own. */
export function looseGroups(palettes: SwatchGroup[], companies: LibraryCompany[]): SwatchGroup[] {
  const tied = new Set(companies.flatMap((c) => c.palettes.map((p) => p.id)))
  return palettes.filter((p) => !tied.has(p.id))
}

/** The file extension for a smart object's type code (see sourceFileData). */
export function extForType(type: string, fileName?: string): string {
  const own = fileName && /\.([a-z0-9]+)$/i.exec(fileName)?.[1]?.toLowerCase()
  switch (type) {
    case 'SVG ':
      return 'svg'
    case 'PDF ':
      return own === 'ai' ? 'ai' : 'pdf'
    case 'JPEG':
      return 'jpg'
    case 'GIFf':
      return 'gif'
    case '8BPS':
    case '8BPB':
      return 'psd'
    default:
      return 'png'
  }
}
