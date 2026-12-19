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
  // Newest first; for one season, the ELMS car only for an ELMS template ("Template_GT3_Ferrari296LMGT3_EVO_2026"
  // is the WEC car's template too, and must not load the ELMS car).
  const elms = /elms/i.test(base)
  return [...hits].sort((a, b) => b.year - a.year || Number(a.elms !== elms) - Number(b.elms !== elms))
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

// ---------------------------------------------------------------- by the wireframe

/** Cells per side of a wireframe print (tools/gen_template_prints.mjs uses the same). */
export const PRINT_CELLS = 32

/**
 * A wireframe layer as PRINT_CELLS x PRINT_CELLS cells of mean brightness times opacity
 * (0 to 255), for a layer whose pixels sit at (x, y) in a w x h document.
 */
export function wirePrint(data: Uint8ClampedArray, lw: number, lh: number, x0: number, y0: number, w: number, h: number): Uint8Array {
  const N = PRINT_CELLS
  const sum = new Float64Array(N * N)
  const colCell = new Int32Array(lw)
  for (let x = 0; x < lw; x++) {
    const X = x + x0
    colCell[x] = X < 0 || X >= w ? -1 : Math.floor((X * N) / w)
  }
  for (let y = 0; y < lh; y++) {
    const Y = y + y0
    if (Y < 0 || Y >= h) continue
    const row = Math.floor((Y * N) / h) * N
    let i = y * lw * 4
    for (let x = 0; x < lw; x++, i += 4) {
      const c = colCell[x]
      if (c < 0 || data[i + 3] === 0) continue
      sum[row + c] += ((data[i] + data[i + 1] + data[i + 2]) / 3) * (data[i + 3] / 255)
    }
  }
  const cell = (w / N) * (h / N)
  return Uint8Array.from(sum, (v) => Math.round(v / cell))
}

let prints: [string, Uint8Array][] | null = null

/** The templates whose wireframe matches this print best, closest first; none if no template is close. */
export async function templatesForPrint(p: Uint8Array): Promise<string[]> {
  if (!prints) {
    const { TEMPLATE_PRINTS } = await import('./templatePrints')
    prints = Object.entries(TEMPLATE_PRINTS).map(([k, v]) => [k, Uint8Array.from(atob(v), (ch) => ch.charCodeAt(0))])
  }
  const scored = prints.map(([name, q]) => {
    let s = 0
    for (let i = 0; i < q.length; i++) s += Math.abs(q[i] - p[i])
    return { name, d: s / q.length }
  })
  scored.sort((a, b) => a.d - b.d)
  // Templates for the same car with the same UVs have the same wireframe (distance 0). The
  // closest two different layouts in LMU are 0.16 apart; an unrelated drawing is several apart.
  const best = scored[0]
  if (!best || best.d > 1) return []
  return scored.filter((s) => s.d <= best.d + 0.05).map((s) => s.name)
}
