/** Where a logo pack's file goes (logoLibraryCore's packItem), passed in so this file needs no imports. */
export type LogoItem = (path: string) => { company: string; file: string; kind: 'logo' | 'palette' } | null

// Where each file of an asset pack goes. An asset pack is any .zip (or folder) of things the app
// uses: car models, LMU blank templates, the stock livery pack, sponsor logos and palettes, a
// user's ACC templates and models, or their own templates. Big sets come split into several zip
// parts; every part is a normal zip and the routes below only look at a file's own path, so the
// parts can be imported together, one at a time, or in any order.
//
// The layout of the app's own packs (and of the Documents/Liveryhaus folders they fill):
//   LMU-car-3D-models/     catalog.json + one .glb per car             -> Car Models/
//   LMU-blank-templates/   templates.json + Template_*.psd + .jpg      -> LMU Templates/
//   LMU-stock-liveries/    catalog.json + CAR/NAME.psd + previews/     -> Stock Liveries/
//   .../Logos/COMPANY/VARIANT.svg, company-palettes.json               -> Logos/, palettes
//   ACC/<n> <Car> (<year>)/template.psd, model/...                     -> ACC/
// Anything else: a loose .glb, .fbx, .obj or .gltf is a car model; a loose .psd is a template for
// the user's library. A zip with only COMPANY/VARIANT logo files is an old style logo pack.

export type RouteKind =
  | 'model'
  | 'model-catalog'
  | 'template'
  | 'template-list'
  | 'template-thumb'
  | 'stock'
  | 'stock-catalog'
  | 'stock-preview'
  | 'acc'
  | 'library'
  | 'logo'
  | 'palette'
  | 'company-palettes'

export interface Route {
  kind: RouteKind
  /** Path under the kind's folder, with forward slashes. */
  rel: string
  /** For logos and palette files: the company. */
  company?: string
}

export const MODEL_EXTS = ['glb', 'gltf', 'fbx', 'obj']
const MODEL_PARTS = ['bin', 'mtl', 'png', 'jpg', 'jpeg', 'tga', 'dds', 'webp', 'bmp', 'ktx2', 'tif', 'tiff']
const TEMPLATE_EXTS = ['psd', 'psb']

function ext(name: string): string {
  const m = /\.([^./]+)$/.exec(name)
  return m ? m[1].toLowerCase() : ''
}

function stem(name: string): string {
  const i = name.lastIndexOf('.')
  return i > 0 ? name.slice(0, i) : name
}

/** The parts of a path in a pack, or null for hidden files, macOS extras and unsafe paths. */
export function pathParts(name: string): string[] | null {
  const parts = name.split(/[\\/]+/).filter((p) => p && p !== '.')
  if (!parts.length || parts.some((p) => p === '..' || p.startsWith('.') || /^__macosx$/i.test(p) || /[\u0000-\u001f<>:"|?*]/.test(p))) return null
  if (/^(thumbs\.db|desktop\.ini)$/i.test(parts[parts.length - 1])) return null
  return parts
}

const STOCK_DIR = /^(lmu[-_ ])?stock[-_ ]liver(y|ies)$/i
const TEMPLATE_DIR = /^(lmu[-_ ])?blank[-_ ]templates$/i

/**
 * Where one file goes, from its path in the pack. `accFolders` are the ACC car folder names
 * ("0 Porsche 991 GT3 R (2018)"). Null: not something the app uses.
 */
export function routeFile(name: string, accFolders: string[], packItem: LogoItem): Route | null {
  const parts = pathParts(name)
  if (!parts) return null
  const base = parts[parts.length - 1]
  const e = ext(base)
  const lower = parts.map((p) => p.toLowerCase())

  // A user's ACC library: a car's folder, its template and its model folder.
  const accSet = new Map(accFolders.map((f) => [f.toLowerCase(), f]))
  const a = lower.findIndex((p) => accSet.has(p))
  if (a >= 0 && a < parts.length - 1) {
    const rest = parts.slice(a + 1)
    const isTemplate = rest.length === 1 && TEMPLATE_EXTS.includes(e)
    const isModel = rest.length > 1 && rest[0].toLowerCase() === 'model'
    if (isTemplate || isModel) return { kind: 'acc', rel: [accSet.get(lower[a]) as string, ...rest].join('/') }
    return null
  }

  // Logos: .../Logos/COMPANY/FILE.
  const l = lower.lastIndexOf('logos')
  if (l >= 0 && l === parts.length - 3) {
    const item = packItem(parts.slice(l + 1).join('/'))
    if (item) return { kind: item.kind, rel: `${item.company}/${item.file}`, company: item.company }
    return null
  }
  if (lower[lower.length - 1] === 'company-palettes.json') return { kind: 'company-palettes', rel: base }

  // The stock livery pack.
  const s = lower.findIndex((p) => STOCK_DIR.test(p))
  if (s >= 0 && s < parts.length - 1) {
    const rest = parts.slice(s + 1)
    if (rest.length === 1 && lower[lower.length - 1] === 'catalog.json') return { kind: 'stock-catalog', rel: 'catalog.json' }
    if (rest.length === 2 && rest[0].toLowerCase() === 'previews' && /^[0-9a-f]{64}\.jpg$/i.test(base)) return { kind: 'stock-preview', rel: `previews/${base.toLowerCase()}` }
    if (rest.length === 2 && TEMPLATE_EXTS.includes(e)) return { kind: 'stock', rel: rest.join('/') }
    return null
  }

  // LMU blank templates.
  const inTemplates = lower.slice(0, -1).some((p) => TEMPLATE_DIR.test(p))
  if (lower[lower.length - 1] === 'templates.json') return { kind: 'template-list', rel: 'templates.json' }
  if (TEMPLATE_EXTS.includes(e) && (inTemplates || /^template_/i.test(base))) return { kind: 'template', rel: base }
  if (inTemplates && (e === 'jpg' || e === 'jpeg' || e === 'png')) return { kind: 'template-thumb', rel: base }

  // Car models.
  if (lower[lower.length - 1] === 'catalog.json') return { kind: 'model-catalog', rel: 'catalog.json' }
  if (e === 'glb') return { kind: 'model', rel: base }
  if (MODEL_EXTS.includes(e)) return { kind: 'model', rel: `${stem(base)}/${base}` }

  if (TEMPLATE_EXTS.includes(e)) return { kind: 'library', rel: base }
  return null
}

/**
 * Routes for every file of one pack. Models other than .glb carry the files next to them
 * (textures, .bin, .mtl) into their own folder. A pack with nothing else in it that holds
 * COMPANY/VARIANT logo files is taken as a logo pack, as the Logo Library's Import Pack does.
 */
export function routePack(names: string[], accFolders: string[], packItem: LogoItem): (Route | null)[] {
  const routes = names.map((n) => routeFile(n, accFolders, packItem))
  // Folders holding a model that is not a .glb: their textures go with it.
  const modelDirs = new Map<string, string>()
  names.forEach((n, i) => {
    const r = routes[i]
    if (r?.kind === 'model' && r.rel.includes('/')) {
      const dir = n.replace(/[\\/][^\\/]*$/, '')
      if (!modelDirs.has(dir)) modelDirs.set(dir, r.rel.split('/')[0])
    }
  })
  if (modelDirs.size) {
    names.forEach((n, i) => {
      if (routes[i]) return
      const parts = pathParts(n)
      if (!parts || !MODEL_PARTS.includes(ext(n))) return
      const norm = n.replace(/\\/g, '/')
      for (const [dir, folder] of modelDirs) {
        const d = dir.replace(/\\/g, '/')
        if (norm.startsWith(d + '/')) {
          routes[i] = { kind: 'model', rel: `${folder}/${norm.slice(d.length + 1)}` }
          break
        }
      }
    })
  }
  if (routes.some((r) => r)) return routes
  // An old style logo pack.
  return names.map((n) => {
    const item = packItem(n)
    return item ? { kind: item.kind, rel: `${item.company}/${item.file}`, company: item.company } : null
  })
}

/** A car model list (catalog.json): one entry per .glb. */
export interface ModelEntry {
  name: string
  file: string
  year?: number
  variant?: string
  template?: string | null
  glbSha256?: string
  [k: string]: unknown
}

export function parseModelCatalog(text: string): ModelEntry[] | null {
  try {
    const data = JSON.parse(text)
    if (!Array.isArray(data)) return null
    const ok = data.filter((c) => c && typeof c.name === 'string' && typeof c.file === 'string' && /^[^/\\]+\.glb$/i.test(c.file) && !c.file.startsWith('.'))
    return ok.length ? ok : null
  } catch {
    return null
  }
}

/** The blank template list (templates.json). */
export interface TemplateListEntry {
  name: string
  file: string
  size: number
  sha256?: string
  thumb?: string
  [k: string]: unknown
}

export function parseTemplateList(text: string): TemplateListEntry[] | null {
  try {
    const data = JSON.parse(text)
    const list = Array.isArray(data?.templates) ? data.templates : null
    if (!list) return null
    const ok = list.filter(
      (t: TemplateListEntry) => t && typeof t.name === 'string' && typeof t.file === 'string' && /^[^/\\]+\.ps[db]$/i.test(t.file) && !t.file.startsWith('.') && Number.isFinite(t.size)
    )
    return ok.length ? ok : null
  } catch {
    return null
  }
}

/** Entries of `add` replace those of `have` with the same key. */
export function mergeBy<T>(have: T[], add: T[], key: (t: T) => string): T[] {
  const m = new Map(have.map((t) => [key(t).toLowerCase(), t]))
  for (const t of add) m.set(key(t).toLowerCase(), t)
  return [...m.values()]
}

/** A company's palette from company-palettes.json. */
export interface CompanyPalette {
  company: string
  colors: { hex: string; name?: string }[]
}

/** company-palettes.json: [{ name, colors: [{ name, hex }] }]. */
export function parseCompanyPalettes(text: string): CompanyPalette[] {
  try {
    const data = JSON.parse(text)
    if (!Array.isArray(data)) return []
    const out: CompanyPalette[] = []
    for (const c of data) {
      if (!c || typeof c.name !== 'string' || !c.name.trim() || !Array.isArray(c.colors)) continue
      const colors = c.colors
        .filter((x: { hex?: unknown }) => x && typeof x.hex === 'string' && /^#?[0-9a-f]{6}$/i.test(x.hex))
        .map((x: { hex: string; name?: unknown }) => ({
          hex: (x.hex.startsWith('#') ? x.hex : `#${x.hex}`).toUpperCase(),
          ...(typeof x.name === 'string' && x.name.trim() ? { name: x.name.trim().slice(0, 60) } : {})
        }))
      if (colors.length) out.push({ company: c.name.trim().slice(0, 80), colors })
    }
    return out
  } catch {
    return []
  }
}
