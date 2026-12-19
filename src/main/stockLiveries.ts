import { app, net } from 'electron'
import { createReadStream, createWriteStream, existsSync, mkdirSync, promises as fsp, statSync } from 'fs'
import { dirname, join } from 'path'
import { createHash } from 'crypto'
import { Readable, Transform } from 'stream'
import { pipeline } from 'stream/promises'
import type { ReadableStream as NodeReadableStream } from 'stream/web'
import type { StockLivery, StockPackProgress } from '../shared/ipc'

// The stock livery pack: the game's own liveries for every car (653 layered PSDs, about 4.9 GB),
// kept on the codex/stock-archive branch of this app's repository. The list and a small picture
// of each one ship with the app (resources/stock-liveries, staged by scripts/private-beta.cjs).
// The PSDs are too large for the installers (GitHub takes at most 2 GB per release file), so the
// pack installs once into Documents/Liveryhaus/Stock Liveries and then works offline.

/** The commit the list, pictures and files are read from. Change it together with private-beta.cjs. */
export const STOCK_COMMIT = '3280f089cd58c871681ebf95b4ad13da4dbc71ea'
const BASE = `https://raw.githubusercontent.com/hanktwichell/liveryhaus/${STOCK_COMMIT}/stock-liveries/`

interface CatalogEntry {
  id: string
  vehicleFolder: string
  displayName: string
  kind: string
  preview: string
  psd: string
  bytes: number
  sha256: string
  models: string[]
  vehicles: { description: string; genStringMatches?: string[] }[]
}

const PSD = /^[\w.+-]+\/[\w.+-]+\.psd$/i
const PREVIEW = /^previews\/[0-9a-f]{64}\.jpg$/
const MODEL = /^[\w.+-]+\.glb$/i

function valid(e: unknown): e is CatalogEntry {
  const o = e as CatalogEntry
  return (
    !!o &&
    typeof o.id === 'string' &&
    typeof o.vehicleFolder === 'string' &&
    typeof o.displayName === 'string' &&
    typeof o.psd === 'string' &&
    PSD.test(o.psd) &&
    !o.psd.split('/').some((s) => s.startsWith('.')) &&
    typeof o.preview === 'string' &&
    PREVIEW.test(o.preview) &&
    typeof o.sha256 === 'string' &&
    /^[0-9a-f]{64}$/i.test(o.sha256) &&
    Number.isFinite(o.bytes) &&
    o.bytes > 0
  )
}

let resourcesDir = ''
/** Where the bundled list and pictures are: the app's resources folder. */
export function setStockResources(dir: string): void {
  resourcesDir = join(dir, 'stock-liveries')
}

export function stockFolder(): string {
  const dir = join(app.getPath('documents'), 'Liveryhaus', 'Stock Liveries')
  mkdirSync(dir, { recursive: true })
  return dir
}

function bundledCatalog(): string {
  return join(resourcesDir, 'catalog.json')
}

function cachedCatalog(): string {
  return join(app.getPath('userData'), `stock-catalog-${STOCK_COMMIT.slice(0, 12)}.json`)
}

let catalog: CatalogEntry[] | null = null

/** Reads the list again (after an asset pack import). */
export function resetStockCatalog(): void {
  catalog = null
}

/** The size and SHA-256 of each stock livery by its path in the pack (CAR/NAME.psd), from the list the app has. */
export async function stockChecks(): Promise<Map<string, { psd: string; bytes: number; sha256: string }>> {
  return new Map((await entries()).map((e) => [e.psd.toLowerCase(), { psd: e.psd, bytes: e.bytes, sha256: e.sha256 }]))
}

/** The bundled list; in a build without it (development), the list from the web, kept after the first fetch. */
async function entries(): Promise<CatalogEntry[]> {
  if (catalog) return catalog
  let data: unknown = null
  // An asset pack import puts the list next to the liveries (Stock Liveries/catalog.json).
  for (const file of [bundledCatalog(), join(stockFolder(), 'catalog.json'), cachedCatalog()]) {
    try {
      data = JSON.parse(await fsp.readFile(file, 'utf8'))
      break
    } catch {
      /* not there */
    }
  }
  if (!data) {
    try {
      const res = await net.fetch(BASE + 'catalog.json', { signal: AbortSignal.timeout(20000) })
      if (!res.ok) throw new Error(String(res.status))
      const text = await res.text()
      data = JSON.parse(text)
      await fsp.writeFile(cachedCatalog(), text)
    } catch {
      return []
    }
  }
  const raw = (data as { liveries?: unknown[] }).liveries
  catalog = (Array.isArray(raw) ? raw.filter(valid) : []).map((e) => ({
    ...e,
    sha256: e.sha256.toLowerCase(),
    kind: typeof e.kind === 'string' ? e.kind : 'team',
    models: Array.isArray(e.models) ? e.models.filter((m) => typeof m === 'string' && MODEL.test(m)) : [],
    vehicles: Array.isArray(e.vehicles) ? e.vehicles.filter((v) => v && typeof v.description === 'string') : []
  }))
  return catalog
}

function localPath(e: CatalogEntry): string {
  return join(stockFolder(), ...e.psd.split('/'))
}

function isInstalled(e: CatalogEntry): boolean {
  try {
    return statSync(localPath(e)).size === e.bytes
  } catch {
    return false
  }
}

function toLivery(e: CatalogEntry): StockLivery {
  const exact = new Set<string>()
  for (const v of e.vehicles) for (const m of v.genStringMatches ?? []) if (typeof m === 'string' && MODEL.test(m)) exact.add(m)
  return {
    id: e.id,
    vehicleFolder: e.vehicleFolder,
    displayName: e.displayName,
    kind: e.kind,
    descriptions: [...new Set(e.vehicles.map((v) => v.description))],
    models: e.models,
    exactModels: [...exact],
    bytes: e.bytes,
    sha256: e.sha256,
    path: localPath(e),
    installed: isInstalled(e)
  }
}

export async function listStockLiveries(): Promise<StockLivery[]> {
  return (await entries()).map(toLivery)
}

async function find(id: string): Promise<CatalogEntry> {
  const e = (await entries()).find((x) => x.id === id)
  if (!e) throw new Error('it is not in the stock livery list')
  return e
}

const segments = (rel: string): string => rel.split('/').map(encodeURIComponent).join('/')

/** A data URL of a stock livery's picture: bundled, or fetched once and kept. */
export async function stockThumbnail(id: string): Promise<string | null> {
  try {
    const e = await find(id)
    let file = join(resourcesDir, ...e.preview.split('/'))
    if (!existsSync(file)) file = join(stockFolder(), ...e.preview.split('/'))
    if (!existsSync(file)) {
      file = join(app.getPath('userData'), 'thumbs', `stock-${e.preview.slice(9)}`)
      if (!existsSync(file)) {
        const res = await net.fetch(BASE + segments(e.preview), { signal: AbortSignal.timeout(15000) })
        if (!res.ok) return null
        mkdirSync(dirname(file), { recursive: true })
        await fsp.writeFile(file, Buffer.from(await res.arrayBuffer()))
      }
    }
    return `data:image/jpeg;base64,${(await fsp.readFile(file)).toString('base64')}`
  } catch {
    return null
  }
}

async function sha256Of(path: string): Promise<string> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer)
  return hash.digest('hex')
}

const running = new Map<string, AbortController>()

/** Fetches one stock livery into the pack folder, checked against the list. */
async function fetchOne(e: CatalogEntry, signal: AbortSignal, onBytes: (n: number) => void): Promise<string> {
  const dest = localPath(e)
  if (isInstalled(e)) return dest
  mkdirSync(dirname(dest), { recursive: true })
  const part = `${dest}.part`
  try {
    const res = await net.fetch(BASE + segments(e.psd), { signal })
    if (!res.ok || !res.body) throw new Error(`the server answered ${res.status}`)
    const hash = createHash('sha256')
    let size = 0
    const tap = new Transform({
      transform(chunk: Buffer, _enc, cb) {
        hash.update(chunk)
        size += chunk.length
        onBytes(chunk.length)
        cb(null, chunk)
      }
    })
    await pipeline(Readable.fromWeb(res.body as unknown as NodeReadableStream), tap, createWriteStream(part), { signal })
    if (size !== e.bytes || hash.digest('hex') !== e.sha256) throw new Error('the file does not match the stock livery list')
    await fsp.rename(part, dest)
    return dest
  } catch (err) {
    await fsp.rm(part, { force: true }).catch(() => undefined)
    if (signal.aborted) throw new Error('cancelled')
    const msg = (err as Error).message ?? String(err)
    throw /^net::/.test(msg) ? new Error(`the connection failed (${msg})`) : err
  }
}

/** One stock livery, installed now if the pack is not: its path. */
export async function stockLiveryPath(id: string, progress: (got: number, total: number) => void): Promise<string> {
  const e = await find(id)
  if (isInstalled(e)) return localPath(e)
  if (running.has(id)) throw new Error('it is already downloading')
  const ac = new AbortController()
  running.set(id, ac)
  let got = 0
  let last = 0
  try {
    return await fetchOne(e, ac.signal, (n) => {
      got += n
      const now = Date.now()
      if (now - last > 120) {
        last = now
        progress(got, e.bytes)
      }
    })
  } finally {
    running.delete(id)
  }
}

export function cancelStockLivery(id: string): void {
  running.get(id)?.abort()
}

let pack: { ac: AbortController; state: StockPackProgress } | null = null

export function stockPackState(): StockPackProgress | null {
  return pack?.state ?? null
}

/** Installs every stock livery not on this computer yet, three at a time. */
export async function installStockPack(progress: (p: StockPackProgress) => void): Promise<StockPackProgress> {
  if (pack) return pack.state
  const all = await entries()
  if (!all.length) throw new Error('the stock livery list could not be read')
  const todo = all.filter((e) => !isInstalled(e))
  const state: StockPackProgress = {
    done: all.length - todo.length,
    total: all.length,
    got: 0,
    bytes: todo.reduce((n, e) => n + e.bytes, 0),
    running: true
  }
  const ac = new AbortController()
  pack = { ac, state }
  let last = 0
  const send = (force = false): void => {
    const now = Date.now()
    if (force || now - last > 200) {
      last = now
      progress({ ...state })
    }
  }
  send(true)
  const queue = [...todo]
  try {
    await Promise.all(
      Array.from({ length: 3 }, async () => {
        while (queue.length && !ac.signal.aborted && !state.error) {
          const e = queue.shift() as CatalogEntry
          let tries = 0
          for (;;) {
            let got = 0
            try {
              await fetchOne(e, ac.signal, (n) => {
                got += n
                state.got += n
                send()
              })
              break
            } catch (err) {
              state.got -= got
              if (ac.signal.aborted) return
              if (++tries >= 3) {
                state.error = `${e.psd.split('/').pop()}: ${(err as Error).message}`
                return
              }
            }
          }
          state.done++
          send(true)
        }
      })
    )
  } finally {
    state.running = false
    pack = null
    send(true)
  }
  return state
}

export function stopStockPack(): void {
  pack?.ac.abort()
}

/**
 * Copies stock liveries from a folder on this computer (a copy of the pack, or of the
 * stock-liveries folder in the repository) into the pack folder. Only files that match the list
 * are copied. Returns how many were added.
 */
export async function importStockFolder(folder: string): Promise<{ added: number; skipped: number }> {
  let added = 0
  let skipped = 0
  for (const e of await entries()) {
    if (isInstalled(e)) continue
    const parts = e.psd.split('/')
    const from = [join(folder, ...parts), join(folder, 'stock-liveries', ...parts), join(folder, parts[1])].find((p) => {
      try {
        return statSync(p).size === e.bytes
      } catch {
        return false
      }
    })
    if (!from) continue
    if ((await sha256Of(from)) !== e.sha256) {
      skipped++
      continue
    }
    const dest = localPath(e)
    mkdirSync(dirname(dest), { recursive: true })
    await fsp.copyFile(from, `${dest}.part`)
    await fsp.rename(`${dest}.part`, dest)
    added++
  }
  return { added, skipped }
}
