import { app, BrowserWindow, dialog } from 'electron'
import { createReadStream, createWriteStream, existsSync, mkdirSync, promises as fsp, readFileSync, statSync } from 'fs'
import { createHash } from 'crypto'
import { Transform } from 'stream'
import { pipeline } from 'stream/promises'
import { dirname, join, relative } from 'path'
import type { AssetPackProgress, AssetPackResult } from '../shared/ipc'
import { ACC_CARS, accFolderName } from '../shared/accCars'
import { accRoot } from './acc'
import { libraryFolder } from './templates'
import { builtInLogoRoot, logosFolder } from './logoLibrary'
import { cleanName, freeName, packItem } from './logoLibraryCore'
import { resetStockCatalog, stockChecks, stockFolder } from './stockLiveries'
import { extractEntry, listZip, readEntry, type ZipEntry } from './zipStream'
import {
  mergeBy,
  parseCompanyPalettes,
  parseModelCatalog,
  parseTemplateList,
  routePack,
  type ModelEntry,
  type Route,
  type TemplateListEntry
} from './assetPacksCore'

// Asset pack import: one or more .zip files or folders (the parts of a split set can be picked
// together) whose car models, blank templates, stock liveries, ACC files, templates and logos are
// installed where the app looks for them. See assetPacksCore.ts for what goes where. Files with a
// checksum in their list (models, templates, stock liveries) are checked as they are written.

/** Imported car models (the app lists them with any bundled ones). */
export function modelsFolder(): string {
  const dir = join(app.getPath('documents'), 'Liveryhaus', 'Car Models')
  mkdirSync(dir, { recursive: true })
  return dir
}

/** Imported blank LMU templates. */
export function lmuTemplatesFolder(): string {
  const dir = join(app.getPath('documents'), 'Liveryhaus', 'LMU Templates')
  mkdirSync(dir, { recursive: true })
  return dir
}

let resources = ''
export function setAssetPackResources(dir: string): void {
  resources = dir
}

/** One file of a pack: in a zip, or on disk in a picked folder. */
interface PackFile {
  name: string
  size: number
  /** Writes it to `dest`; returns its SHA-256. */
  write(dest: string, onBytes: (n: number) => void, signal: AbortSignal): Promise<string>
  read(): Promise<Buffer>
}

async function zipFiles(path: string): Promise<PackFile[]> {
  const entries = await listZip(path)
  return entries.map((e: ZipEntry) => ({
    name: e.name,
    size: e.usize,
    write: (dest, onBytes, signal) => extractEntry(path, e, dest, onBytes, signal),
    read: () => readEntry(path, e)
  }))
}

async function folderFiles(root: string): Promise<PackFile[]> {
  const out: PackFile[] = []
  // Names start with the picked folder's own name, as a zip of that folder would.
  const base = dirname(root)
  const walk = async (dir: string, depth: number): Promise<void> => {
    if (depth > 8) return
    for (const ent of await fsp.readdir(dir, { withFileTypes: true }).catch(() => [])) {
      const p = join(dir, ent.name)
      if (ent.isDirectory()) await walk(p, depth + 1)
      else if (ent.isFile()) {
        const size = statSync(p).size
        out.push({
          name: relative(base, p).split(/[\\/]/).join('/'),
          size,
          async write(dest, onBytes, signal) {
            const hash = createHash('sha256')
            const tap = new Transform({
              transform(chunk: Buffer, _enc, cb) {
                hash.update(chunk)
                onBytes(chunk.length)
                cb(null, chunk)
              }
            })
            await pipeline(createReadStream(p), tap, createWriteStream(dest), { signal })
            return hash.digest('hex')
          },
          read: () => fsp.readFile(p)
        })
      }
    }
  }
  await walk(root, 0)
  return out
}

/** Asks for packs: .zip files (several parts at once), or a folder on macOS too. */
export async function pickAssetPacks(win: BrowserWindow | null): Promise<string[]> {
  const opts: Electron.OpenDialogOptions = {
    title: 'Import Asset Packs',
    buttonLabel: 'Import',
    properties: process.platform === 'darwin' ? ['openFile', 'openDirectory', 'multiSelections'] : ['openFile', 'multiSelections'],
    filters: [{ name: 'Asset packs (.zip)', extensions: ['zip'] }]
  }
  const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
  return res.canceled ? [] : res.filePaths
}

function readJson<T>(file: string, fallback: T): T {
  try {
    return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as T) : fallback
  } catch {
    return fallback
  }
}

function sizeOf(path: string): number {
  try {
    return statSync(path).size
  } catch {
    return -1
  }
}

async function sha256Of(path: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer)
  return hash.digest('hex')
}

let running: AbortController | null = null

export function cancelAssetPackImport(): void {
  running?.abort()
}

interface Job {
  file: PackFile
  route: Route
  dest: string
  /** Expected SHA-256 and size, when its list gives them. */
  check?: { sha256?: string; size?: number }
}

/** Imports packs. `progress` is called as files are written. */
export async function importAssetPacks(paths: string[], progress: (p: AssetPackProgress) => void): Promise<AssetPackResult> {
  if (running) throw new Error('an import is already running')
  const ac = new AbortController()
  running = ac
  try {
    return await run(paths, progress, ac.signal)
  } finally {
    running = null
  }
}

async function run(paths: string[], progress: (p: AssetPackProgress) => void, signal: AbortSignal): Promise<AssetPackResult> {
  const result: AssetPackResult = {
    models: 0,
    templates: 0,
    stock: 0,
    acc: 0,
    library: 0,
    logos: 0,
    already: 0,
    bad: [],
    ignored: 0,
    cancelled: false,
    missing: { models: 0, templates: 0, stock: 0 },
    palettes: [],
    companyPalettes: [],
    companies: []
  }
  const accFolders = ACC_CARS.map(accFolderName)

  // Every file of every pack with where it goes. A file name seen in two parts is taken once.
  const routed: { file: PackFile; route: Route }[] = []
  const seen = new Set<string>()
  for (const p of paths) {
    const files = statSync(p).isDirectory() ? await folderFiles(p) : await zipFiles(p)
    const routes = routePack(
      files.map((f) => f.name),
      accFolders,
      packItem
    )
    files.forEach((f, i) => {
      const r = routes[i]
      if (!r) {
        if (!f.name.endsWith('/')) result.ignored++
        return
      }
      const key = `${r.kind}:${r.rel}`.toLowerCase()
      if (seen.has(key)) return
      seen.add(key)
      routed.push({ file: f, route: r })
    })
  }

  // Lists first: they say what the other files should be.
  const modelsDir = modelsFolder()
  const templatesDir = lmuTemplatesFolder()
  const stockDir = stockFolder()
  let newModels: ModelEntry[] = []
  let newTemplates: TemplateListEntry[] = []
  let newStock: Buffer | null = null
  const touched = { models: false, templates: false, stock: false }
  for (const { file, route } of routed) {
    try {
      if (route.kind === 'model-catalog') {
        const list = parseModelCatalog((await file.read()).toString('utf8'))
        if (list) newModels = mergeBy(newModels, list, (c) => c.file)
        else result.ignored++
      } else if (route.kind === 'template-list') {
        const list = parseTemplateList((await file.read()).toString('utf8'))
        if (list) newTemplates = mergeBy(newTemplates, list, (t) => t.file)
        else result.ignored++
      } else if (route.kind === 'stock-catalog') {
        const buf = await file.read()
        const data = JSON.parse(buf.toString('utf8'))
        if (Array.isArray(data?.liveries)) newStock = buf
        else result.ignored++
      } else if (route.kind === 'company-palettes') {
        for (const c of parseCompanyPalettes((await file.read()).toString('utf8'))) result.companyPalettes.push(c)
      }
    } catch {
      result.bad.push(file.name)
    }
  }
  const installedModels = parseModelCatalog(JSON.stringify(readJson(join(modelsDir, 'catalog.json'), []))) ?? []
  const bundledModels = parseModelCatalog(JSON.stringify(readJson(join(resources, 'fleet', 'catalog.json'), []))) ?? []
  const allModels = mergeBy(mergeBy(bundledModels, installedModels, (c) => c.file), newModels, (c) => c.file)
  const modelCheck = new Map(allModels.map((c) => [c.file.toLowerCase(), c]))
  const bundledModelFiles = new Set(bundledModels.map((c) => c.file.toLowerCase()))

  const installedTemplates = readJson<{ templates?: TemplateListEntry[] }>(join(templatesDir, 'templates.json'), {}).templates ?? []
  const bundledTemplates = readJson<{ templates?: TemplateListEntry[] }>(join(resources, 'blank-templates', 'templates.json'), {}).templates ?? []
  const allTemplates = mergeBy(mergeBy(bundledTemplates, installedTemplates, (t) => t.file), newTemplates, (t) => t.file)
  const templateCheck = new Map(allTemplates.map((t) => [t.file.toLowerCase(), t]))
  const bundledTemplateFiles = new Set(bundledTemplates.map((t) => t.file.toLowerCase()))

  if (newStock) {
    await fsp.writeFile(join(stockDir, 'catalog.json'), newStock)
    resetStockCatalog()
    touched.stock = true
  }
  const stockCheck = await stockChecks()

  // ACC: a car's new template or model replaces the one there, unless the same files are there.
  const accClear = new Set<string>()
  const accKey = (rel: string): string => {
    const [car, ...rest] = rel.split('/')
    return `${car}/${rest.length > 1 ? 'model' : 'template'}`
  }
  const accChanged = new Set<string>()
  for (const { file, route } of routed) {
    if (route.kind !== 'acc') continue
    if (sizeOf(join(accRoot(), ...route.rel.split('/'))) !== file.size) accChanged.add(accKey(route.rel))
  }

  const jobs: Job[] = []
  const logoRoot = logosFolder()
  const builtIn = builtInLogoRoot()
  for (const { file, route } of routed) {
    const r = route
    let dest: string
    let check: Job['check']
    switch (r.kind) {
      case 'model': {
        touched.models = true
        const known = modelCheck.get(r.rel.toLowerCase())
        if (bundledModelFiles.has(r.rel.toLowerCase())) {
          result.already++
          continue
        }
        dest = join(modelsDir, ...r.rel.split('/'))
        if (known?.glbSha256) check = { sha256: String(known.glbSha256).toLowerCase() }
        break
      }
      case 'template': {
        touched.templates = true
        if (bundledTemplateFiles.has(r.rel.toLowerCase())) {
          result.already++
          continue
        }
        const t = templateCheck.get(r.rel.toLowerCase())
        dest = join(templatesDir, r.rel)
        if (t) check = { sha256: t.sha256?.toLowerCase(), size: t.size }
        break
      }
      case 'template-thumb':
        dest = join(templatesDir, r.rel)
        break
      case 'stock': {
        touched.stock = true
        const s = stockCheck.get(r.rel.toLowerCase())
        dest = join(stockDir, ...r.rel.split('/'))
        if (s) check = { sha256: s.sha256, size: s.bytes }
        break
      }
      case 'stock-preview':
        dest = join(stockDir, ...r.rel.split('/'))
        break
      case 'acc': {
        const [car, ...rest] = r.rel.split('/')
        const key = accKey(r.rel)
        dest = join(accRoot(), car, ...rest)
        if (!accChanged.has(key)) {
          result.already++
          continue
        }
        if (!accClear.has(key)) {
          accClear.add(key)
          const carDir = join(accRoot(), car)
          if (rest.length > 1) await fsp.rm(join(carDir, 'model'), { recursive: true, force: true })
          else for (const f of await fsp.readdir(carDir).catch(() => [] as string[])) if (/\.ps[db]$/i.test(f)) await fsp.rm(join(carDir, f), { force: true })
        }
        jobs.push({ file, route: r, dest })
        continue
      }
      case 'library': {
        const dir = libraryFolder()
        dest = join(dir, r.rel)
        if (existsSync(dest) && sizeOf(dest) !== file.size) {
          const taken = new Set((await fsp.readdir(dir)).map((n) => n.toLowerCase()))
          const dot = r.rel.lastIndexOf('.')
          dest = join(dir, freeName(r.rel.slice(0, dot), r.rel.slice(dot + 1), (n) => taken.has(n.toLowerCase())))
        }
        break
      }
      case 'logo': {
        const [company, name] = r.rel.split('/')
        if (builtIn && sizeOf(join(builtIn, company, name)) === file.size) {
          result.already++
          continue
        }
        const dir = join(logoRoot, cleanName(company, 'Unsorted'))
        dest = join(dir, name)
        if (existsSync(dest) && sizeOf(dest) !== file.size) {
          const taken = new Set((await fsp.readdir(dir)).map((n) => n.toLowerCase()))
          const dot = name.lastIndexOf('.')
          dest = join(dir, freeName(name.slice(0, dot), name.slice(dot + 1), (n) => taken.has(n.toLowerCase())))
        }
        break
      }
      case 'palette': {
        try {
          const data = await file.read()
          const [company, name] = r.rel.split('/')
          result.palettes.push({ company, name: name.replace(/\.[^.]+$/, ''), file: name, data: new Uint8Array(data) })
        } catch {
          result.bad.push(file.name)
        }
        continue
      }
      default:
        continue
    }
    // Already there: the same size, and the same bytes when the list has a checksum to compare.
    if (sizeOf(dest) === file.size && !check?.sha256) {
      result.already++
      continue
    }
    jobs.push({ file, route: r, dest, check })
  }

  const state: AssetPackProgress = { got: 0, bytes: jobs.reduce((n, j) => n + j.file.size, 0), files: 0, totalFiles: jobs.length, current: '', running: true }
  let last = 0
  const send = (force = false): void => {
    const now = Date.now()
    if (force || now - last > 150) {
      last = now
      progress({ ...state })
    }
  }
  send(true)
  const companies = new Set<string>()
  for (const job of jobs) {
    if (signal.aborted) break
    state.current = job.file.name.split('/').pop() ?? job.file.name
    send(true)
    if (job.check?.sha256 && sizeOf(job.dest) === job.file.size && (await sha256Of(job.dest)) === job.check.sha256) {
      // The same file is there already (checked by its list).
      state.got += job.file.size
      state.files++
      result.already++
      continue
    }
    mkdirSync(dirname(job.dest), { recursive: true })
    const part = `${job.dest}.part`
    let got = 0
    try {
      if (job.check?.size !== undefined && job.check.size !== job.file.size) throw new Error('size')
      const sha = await job.file.write(
        part,
        (n) => {
          got += n
          state.got += n
          send()
        },
        signal
      )
      if (job.check?.sha256 && sha !== job.check.sha256) throw new Error('checksum')
      await fsp.rename(part, job.dest)
      switch (job.route.kind) {
        case 'model':
          if (!/\.(bin|mtl|png|jpe?g|tga|dds|webp|bmp|ktx2|tiff?)$/i.test(job.dest)) result.models++
          break
        case 'template':
          result.templates++
          break
        case 'stock':
          result.stock++
          break
        case 'acc':
          result.acc++
          break
        case 'library':
          result.library++
          break
        case 'logo':
          result.logos++
          companies.add(job.route.company ?? '')
          break
      }
    } catch (err) {
      await fsp.rm(part, { force: true }).catch(() => undefined)
      state.got -= got
      if (signal.aborted) break
      result.bad.push(job.file.name)
      console.warn(`Asset pack: ${job.file.name}`, err)
    }
    state.files++
    send()
  }
  result.cancelled = signal.aborted

  // The lists, merged with what was imported before.
  if (newModels.length) {
    await fsp.writeFile(join(modelsDir, 'catalog.json'), JSON.stringify(mergeBy(installedModels, newModels, (c) => c.file), null, 1))
    touched.models = true
  }
  if (newTemplates.length) {
    await fsp.writeFile(join(templatesDir, 'templates.json'), JSON.stringify({ templates: mergeBy(installedTemplates, newTemplates, (t) => t.file) }, null, 1))
    touched.templates = true
  }
  if (touched.models)
    result.missing.models = allModels.filter((c) => !bundledModelFiles.has(c.file.toLowerCase()) && !existsSync(join(modelsDir, c.file))).length
  if (touched.templates)
    result.missing.templates = allTemplates.filter((t) => !bundledTemplateFiles.has(t.file.toLowerCase()) && !existsSync(join(templatesDir, t.file))).length
  if (touched.stock) {
    let missing = 0
    for (const s of stockCheck.values()) if (sizeOf(join(stockDir, ...s.psd.split('/'))) !== s.bytes) missing++
    result.missing.stock = missing
  }
  for (const p of result.palettes) companies.add(p.company)
  companies.delete('')
  result.companies = [...companies].sort((a, b) => a.localeCompare(b))
  state.running = false
  state.current = ''
  send(true)
  return result
}

/** For the File menu and the gallery: the pack folder names a user sees. */
export function importedFolders(): { models: string; templates: string } {
  return { models: modelsFolder(), templates: lmuTemplatesFolder() }
}

