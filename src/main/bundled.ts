import { existsSync, readFileSync, readdirSync, statSync, promises as fs } from 'fs'
import { basename, extname, join } from 'path'
import { promisify } from 'util'
import { gunzip } from 'zlib'
import type { TemplateEntry } from '../shared/ipc'
import type { FeedTemplate } from './templateFeed'

const unpack = promisify(gunzip)

type Car = { name: string; file: string; year?: number; variant?: string; template?: string | null }
export type FleetCar = { path: string; label: string; template: string | null }

const MODEL_EXTS = new Set(['.glb', '.gltf', '.fbx', '.obj'])

function readJson<T>(file: string, fallback: T): T {
  try {
    return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : fallback
  } catch {
    return fallback
  }
}

function label(c: Car): string {
  return [c.name, c.year, (c.variant ?? '').replace(/^Custom livery( · )?/, '')].filter(Boolean).join(' · ')
}

/**
 * The car models and blank LMU templates the app has without the game: the ones bundled in a
 * private build (resources/fleet, resources/blank-templates, PSDs kept gzipped), then the ones
 * imported from asset packs (Documents/Liveryhaus/Car Models and LMU Templates, plain files).
 * `reload` reads the imported folders again after an import.
 */
export function bundledAssets(resources: string, imported: () => { models: string; templates: string }) {
  const folder = join(resources, 'blank-templates')
  const bundledTemplates: FeedTemplate[] = readJson<{ templates?: FeedTemplate[] }>(join(folder, 'templates.json'), {}).templates ?? []
  const bundledCars: Car[] = readJson<Car[]>(join(resources, 'fleet', 'catalog.json'), [])

  let cars: FleetCar[] = []
  let entries: TemplateEntry[] = []
  /** Bundled templates (gzipped) by the path they are listed under. */
  const gz = new Map(bundledTemplates.map((t) => [join(folder, t.file), t]))
  /** Thumbnails by template path. */
  let thumbs = new Map<string, string>()

  function reload(): void {
    const dirs = imported()
    const have = new Set<string>()
    cars = bundledCars.map((c) => {
      have.add(c.file.toLowerCase())
      return { path: join(resources, 'fleet', c.file), label: label(c), template: c.template ?? null }
    })
    // Imported models: the ones in its list first, then any other model file, loose or in a folder.
    const list = readJson<Car[]>(join(dirs.models, 'catalog.json'), [])
    const listed = new Set<string>()
    for (const c of Array.isArray(list) ? list : []) {
      if (!c || typeof c.file !== 'string' || typeof c.name !== 'string') continue
      listed.add(c.file.toLowerCase())
      const path = join(dirs.models, basename(c.file))
      if (have.has(c.file.toLowerCase()) || !existsSync(path)) continue
      have.add(c.file.toLowerCase())
      cars.push({ path, label: label(c), template: c.template ?? null })
    }
    let names: { name: string; dir: boolean }[] = []
    try {
      names = readdirSync(dirs.models, { withFileTypes: true }).map((d) => ({ name: d.name, dir: d.isDirectory() }))
    } catch {
      /* no imported models */
    }
    for (const n of names.sort((x, y) => x.name.localeCompare(y.name))) {
      if (n.name.startsWith('.')) continue
      let path: string | null = null
      if (!n.dir && MODEL_EXTS.has(extname(n.name).toLowerCase()) && !listed.has(n.name.toLowerCase()) && !have.has(n.name.toLowerCase())) path = join(dirs.models, n.name)
      if (n.dir) {
        try {
          const inner = readdirSync(join(dirs.models, n.name)).filter((f) => MODEL_EXTS.has(extname(f).toLowerCase()))
          const pick = inner.find((f) => /\.(glb|gltf)$/i.test(f)) ?? inner.find((f) => /\.fbx$/i.test(f)) ?? inner[0]
          if (pick) path = join(dirs.models, n.name, pick)
        } catch {
          /* unreadable */
        }
      }
      if (path) cars.push({ path, label: basename(path, extname(path)).replace(/[_]+/g, ' ').trim(), template: null })
    }

    entries = []
    thumbs = new Map()
    const taken = new Set<string>()
    for (const [path, t] of gz) {
      taken.add(t.name.toLowerCase())
      entries.push({ path, folder, source: 'lmu', name: t.name, size: t.size, mtime: 0 })
      if (t.thumb) thumbs.set(path, join(folder, t.thumb))
    }
    const tlist = readJson<{ templates?: FeedTemplate[] }>(join(dirs.templates, 'templates.json'), {}).templates ?? []
    const byFile = new Map(tlist.filter((t) => t && typeof t.file === 'string').map((t) => [t.file.toLowerCase(), t]))
    let files: string[] = []
    try {
      files = readdirSync(dirs.templates).filter((f) => /\.ps[db]$/i.test(f) && !f.startsWith('.'))
    } catch {
      /* no imported templates */
    }
    for (const f of files) {
      const t = byFile.get(f.toLowerCase())
      const name = t?.name ?? basename(f, extname(f))
      if (taken.has(name.toLowerCase())) continue
      taken.add(name.toLowerCase())
      const path = join(dirs.templates, f)
      let size = t?.size ?? 0
      let mtime = 0
      try {
        const st = statSync(path)
        size = st.size
        mtime = st.mtimeMs
      } catch {
        continue
      }
      entries.push({ path, folder: dirs.templates, source: 'lmu', name, size, mtime })
      const thumb = [t?.thumb, `${basename(f, extname(f))}.jpg`].find((x) => x && existsSync(join(dirs.templates, x)))
      if (thumb) thumbs.set(path, join(dirs.templates, thumb))
    }
  }

  let loaded = false
  const ensure = (): void => {
    if (!loaded) {
      loaded = true
      reload()
    }
  }

  return {
    get cars(): FleetCar[] {
      ensure()
      return cars
    },
    get entries(): TemplateEntry[] {
      ensure()
      return entries
    },
    /** Whether a build bundles this model or template file (by file name). */
    hasBundledModel: (file: string) => bundledCars.some((c) => c.file.toLowerCase() === file.toLowerCase()),
    hasBundledTemplate: (file: string) => bundledTemplates.some((t) => t.file.toLowerCase() === file.toLowerCase()),
    reload(): void {
      loaded = true
      reload()
    },
    async read(path: string) {
      const template = gz.get(path)
      if (!template) return fs.readFile(path)
      const bytes = await unpack(await fs.readFile(join(folder, template.url)))
      if (bytes.length !== template.size) throw Error('Incomplete bundled template')
      return bytes
    },
    thumbnail(path: string) {
      ensure()
      const thumb = thumbs.get(path)
      return thumb ? fs.readFile(thumb, 'base64').then((data) => 'data:image/jpeg;base64,' + data) : null
    }
  }
}
