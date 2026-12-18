import { existsSync, readFileSync, promises as fs } from 'fs'
import { join } from 'path'
import { promisify } from 'util'
import { gunzip } from 'zlib'
import type { TemplateEntry } from '../shared/ipc'
import type { FeedTemplate } from './templateFeed'

const unpack = promisify(gunzip)

// Keep compressed PSDs in the signed app. Only expand the selected template in memory.
export function bundledAssets(resources: string) {
  const folder = join(resources, 'blank-templates')
  const manifest = join(folder, 'templates.json')
  const templates: FeedTemplate[] = existsSync(manifest) ? JSON.parse(readFileSync(manifest, 'utf8')).templates : []
  const files = new Map(templates.map(t => [join(folder, t.file), t]))
  const catalog = join(resources, 'fleet', 'catalog.json')
  type Car = { name: string; file: string; year: number; variant: string; template: string | null }
  const cars: Car[] = existsSync(catalog) ? JSON.parse(readFileSync(catalog, 'utf8')) : []
  return {
    cars: cars.map(c => ({
      path: join(resources, 'fleet', c.file),
      label: [c.name, c.year, c.variant.replace(/^Custom livery( · )?/, '')].filter(Boolean).join(' · '),
      template: c.template
    })),
    entries: Array.from(files, ([path, t]): TemplateEntry => ({
      path, folder, source: 'lmu', name: t.name, size: t.size, mtime: 0
    })),
    async read(path: string) {
      const template = files.get(path)
      if (!template) return fs.readFile(path)
      const bytes = await unpack(await fs.readFile(join(folder, template.url)))
      if (bytes.length !== template.size) throw Error('Incomplete bundled template')
      return bytes
    },
    thumbnail(path: string) {
      const thumb = files.get(path)?.thumb
      return thumb ? fs.readFile(join(folder, thumb), 'base64').then(data => 'data:image/jpeg;base64,' + data) : null
    }
  }
}
