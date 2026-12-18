import { app, net } from 'electron'
import { createReadStream, createWriteStream, existsSync, mkdirSync, promises as fsp } from 'fs'
import { join } from 'path'
import { createHash } from 'crypto'
import { createGunzip } from 'zlib'
import { Readable, Transform } from 'stream'
import { pipeline } from 'stream/promises'
import type { ReadableStream as NodeReadableStream } from 'stream/web'
import type { TemplateProgress } from '../shared/ipc'

// LMU's livery templates for computers without the game (macOS above all), from a template
// list on the web that gives each template's file, download, sizes and checksum. A template
// downloads the first time it is opened, into Documents/Apex Livery Studio/LMU Templates, which
// the gallery then reads like the game's own template folder.

/** The template list (github.com/hanktwichell/lmu-livery-templates). LMU_TEMPLATE_FEED overrides it. */
const FEED_URL = 'https://raw.githubusercontent.com/hanktwichell/lmu-livery-templates/main/templates/templates.json'

export interface FeedTemplate {
  /** File name without extension, as the gallery shows it. */
  name: string
  file: string
  /** The download, gzipped or not; relative to the list. */
  url: string
  /** Bytes of the .psd, and of the download. */
  size: number
  download: number
  /** Of the .psd. */
  sha256: string
  thumb?: string
}

export function downloadsFolder(): string {
  const dir = join(app.getPath('documents'), 'Apex Livery Studio', 'LMU Templates')
  mkdirSync(dir, { recursive: true })
  return dir
}

function feedUrl(): string {
  return process.env.LMU_TEMPLATE_FEED || FEED_URL
}

function cachePath(): string {
  return join(app.getPath('userData'), 'template-feed.json')
}

function valid(t: unknown): t is FeedTemplate {
  const o = t as FeedTemplate
  return (
    !!o &&
    typeof o.name === 'string' &&
    typeof o.file === 'string' &&
    typeof o.url === 'string' &&
    typeof o.sha256 === 'string' &&
    Number.isFinite(o.size) &&
    Number.isFinite(o.download) &&
    // A plain file name: nothing that leaves the folder.
    /^[^\\/:*?"<>|]+\.ps[db]$/i.test(o.file) &&
    !o.file.startsWith('.')
  )
}

let fetched: { url: string; list: FeedTemplate[] } | null = null

/** The template list, fetched once per run; the last one fetched when offline. */
export async function templateFeed(): Promise<FeedTemplate[]> {
  const url = feedUrl()
  if (!url) return []
  if (fetched?.url === url) return fetched.list
  let data: unknown = null
  let fresh = false
  try {
    const res = await net.fetch(url, { signal: AbortSignal.timeout(15000) })
    if (!res.ok) throw new Error(String(res.status))
    data = await res.json()
    fresh = true
    await fsp.writeFile(cachePath(), JSON.stringify({ url, data }))
  } catch {
    try {
      const c = JSON.parse(await fsp.readFile(cachePath(), 'utf8')) as { url: string; data: unknown }
      if (c.url === url) data = c.data
    } catch {
      /* never fetched */
    }
  }
  const raw = (data as { templates?: unknown[] } | null)?.templates
  const list = (Array.isArray(raw) ? raw.filter(valid) : []).map((t) => ({
    ...t,
    sha256: t.sha256.toLowerCase(),
    url: new URL(t.url, url).href,
    thumb: t.thumb ? new URL(t.thumb, url).href : undefined
  }))
  if (fresh) fetched = { url, list }
  return list
}

/** Names in the template list already fetched (this run or the last one), without going online. */
export async function knownFeedNames(): Promise<string[]> {
  if (fetched) return fetched.list.map((t) => t.name)
  try {
    const c = JSON.parse(await fsp.readFile(cachePath(), 'utf8')) as { data?: { templates?: unknown[] } }
    const raw = c.data?.templates
    return Array.isArray(raw) ? raw.filter(valid).map((t) => t.name) : []
  } catch {
    return []
  }
}

/** The template in the list whose .psd has this SHA-256 (a renamed copy of it), if any. */
export async function feedNameForHash(sha256: string): Promise<string | null> {
  const h = sha256.toLowerCase()
  return (await templateFeed()).find((t) => t.sha256 === h)?.name ?? null
}

/** A file's SHA-256 in hex, or null if it can't be read. */
export async function fileSha256(path: string): Promise<string | null> {
  try {
    const hash = createHash('sha256')
    for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer)
    return hash.digest('hex')
  } catch {
    return null
  }
}

function thumbsFolder(): string {
  const dir = join(app.getPath('userData'), 'thumbs')
  mkdirSync(dir, { recursive: true })
  return dir
}

/** A data URL for a template's picture in the list, kept after the first fetch. */
export async function feedThumbnail(name: string): Promise<string | null> {
  const t = (await templateFeed()).find((x) => x.name === name)
  if (!t?.thumb) return null
  const type = /\.png$/i.test(t.thumb) ? 'png' : 'jpeg'
  const file = join(thumbsFolder(), `feed-${createHash('sha1').update(t.thumb).digest('hex').slice(0, 20)}.${type === 'png' ? 'png' : 'jpg'}`)
  try {
    if (!existsSync(file)) {
      const res = await net.fetch(t.thumb, { signal: AbortSignal.timeout(15000) })
      if (!res.ok) return null
      await fsp.writeFile(file, Buffer.from(await res.arrayBuffer()))
    }
    return `data:image/${type};base64,${(await fsp.readFile(file)).toString('base64')}`
  } catch {
    return null
  }
}

/** Passes data through, gunzipped when it starts as gzip (a server may already have unzipped it). */
function gunzipIfGzip(): Transform {
  let inner: ReturnType<typeof createGunzip> | null = null
  let first = true
  const out: Transform = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      if (first) {
        first = false
        if (chunk[0] === 0x1f && chunk[1] === 0x8b) {
          inner = createGunzip()
          inner.on('data', (d: Buffer) => out.push(d))
          inner.on('error', (e) => out.destroy(e))
        }
      }
      if (inner) inner.write(chunk, () => cb())
      else cb(null, chunk)
    },
    flush(cb) {
      if (!inner) return cb()
      inner.once('end', () => cb())
      inner.end()
    }
  })
  return out
}

const running = new Map<string, AbortController>()

export class DownloadCancelled extends Error {
  constructor() {
    super('cancelled')
  }
}

/** Downloads a template from the list and returns its path. Errors read as the reason it failed. */
export async function downloadTemplate(name: string, progress: (p: TemplateProgress) => void): Promise<string> {
  const t = (await templateFeed()).find((x) => x.name === name)
  if (!t) throw new Error('it is not in the template list')
  const dest = join(downloadsFolder(), t.file)
  if (existsSync(dest) && (await fsp.stat(dest)).size === t.size) return dest
  if (running.has(name)) throw new Error('it is already downloading')
  const ac = new AbortController()
  running.set(name, ac)
  const part = `${dest}.part`
  try {
    const res = await net.fetch(t.url, { signal: ac.signal })
    if (!res.ok || !res.body) throw new Error(`the server answered ${res.status}`)
    const total = Number(res.headers.get('content-length')) || t.download
    let got = 0
    let last = 0
    const count = new Transform({
      transform(chunk: Buffer, _enc, cb) {
        got += chunk.length
        const now = Date.now()
        if (now - last > 120) {
          last = now
          progress({ name, got, total })
        }
        cb(null, chunk)
      }
    })
    const hash = createHash('sha256')
    let size = 0
    const tap = new Transform({
      transform(chunk: Buffer, _enc, cb) {
        hash.update(chunk)
        size += chunk.length
        cb(null, chunk)
      }
    })
    await pipeline(Readable.fromWeb(res.body as unknown as NodeReadableStream), count, gunzipIfGzip(), tap, createWriteStream(part), { signal: ac.signal })
    if (size !== t.size || hash.digest('hex') !== t.sha256) throw new Error('the file does not match the template list')
    await fsp.rename(part, dest)
    progress({ name, got: total, total })
    return dest
  } catch (err) {
    await fsp.rm(part, { force: true }).catch(() => undefined)
    if (ac.signal.aborted) throw new DownloadCancelled()
    const msg = (err as Error).message ?? String(err)
    throw /^net::/.test(msg) ? new Error(`the connection failed (${msg})`) : err
  } finally {
    running.delete(name)
  }
}

export function cancelDownload(name: string): void {
  running.get(name)?.abort()
}
