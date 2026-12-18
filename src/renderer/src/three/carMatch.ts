import { CATALOG_CARS, type CatalogCar } from './carCatalog'

// Which car an LMU template is for, and which car a model file is, from the model catalog.

/** Lower case, letters and digits only: "Template_GT3_McLaren720EVO_2025 _ELMS" and "template_gt3_mclaren720evo_2025_elms" match. */
function norm(s: string): string {
  return s.toLowerCase().replace(/\.(psd|psb|tga|png|glb|gltf)$/, '').replace(/[^a-z0-9]/g, '')
}

/** What follows a template's name in another template's name: a year, EVO or ELMS. */
const VARIANT_TAIL = /^[\s_-]*((19|20)\d\d|evo|elms)/i

/**
 * The catalog cars whose template is this one, newest first. A file name that starts with a
 * template's name ("Template_HYPER_Porsche963 my livery") counts; one where a year, EVO or ELMS
 * follows it ("Template_HYPER_Porsche963_2025") is a different template, so it does not.
 */
export function carsForTemplate(name: string): CatalogCar[] {
  const base = name.replace(/^.*[\\/]/, '').replace(/\.(psd|psb)$/i, '')
  const n = norm(base)
  if (!n) return []
  let hits = CATALOG_CARS.filter((c) => c.template && norm(c.template) === n)
  if (!hits.length) {
    // The longest template name the file name starts with.
    let best = ''
    for (const c of CATALOG_CARS) {
      if (!c.template) continue
      const t = norm(c.template)
      if (t.length <= best.length || !n.startsWith(t)) continue
      // Find where that template's name ends in the original spelling, to read what follows.
      let i = 0
      let seen = 0
      while (i < base.length && seen < t.length) {
        if (/[a-z0-9]/i.test(base[i])) seen++
        i++
      }
      if (VARIANT_TAIL.test(base.slice(i))) continue
      best = t
    }
    if (best) hits = CATALOG_CARS.filter((c) => c.template && norm(c.template) === best)
  }
  return [...hits].sort((a, b) => b.year - a.year)
}

/** The catalog car a model file is, by its file name or its SHA-256. */
export function carForModel(path: string, sha256?: string | null): CatalogCar | null {
  const file = path.replace(/^.*[\\/]/, '').toLowerCase()
  const byName = CATALOG_CARS.find((c) => c.file.toLowerCase() === file)
  if (byName) return byName
  if (sha256) return CATALOG_CARS.find((c) => c.sha256 === sha256.toLowerCase()) ?? null
  return null
}

export function carById(id: string): CatalogCar | null {
  return CATALOG_CARS.find((c) => c.id === id) ?? null
}

/** "Porsche 963 2025", with ELMS where it applies. */
export function carLabel(c: CatalogCar): string {
  return `${c.name} ${c.year}${c.elms ? ' ELMS' : ''}`
}
