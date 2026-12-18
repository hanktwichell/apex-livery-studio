import { app, shell } from 'electron'
import { promises as fsp, existsSync, mkdirSync } from 'fs'
import { join, basename, extname } from 'path'
import { createHash } from 'crypto'
import type { TemplateEntry, TemplateSource } from '../shared/ipc'

// The template library behind the start screen: livery templates found in the game's
// template folder, in an iRacing templates folder the user picks, and in the app's own
// library (Documents/Apex Livery Studio/Templates), with thumbnails read from each PSD.

const TEMPLATE_EXTS = new Set(['.psd', '.psb'])
const MAX_DEPTH = 3

export function libraryFolder(): string {
  const dir = join(app.getPath('documents'), 'Apex Livery Studio', 'Templates')
  mkdirSync(dir, { recursive: true })
  return dir
}

function thumbsFolder(): string {
  const dir = join(app.getPath('userData'), 'thumbs')
  mkdirSync(dir, { recursive: true })
  return dir
}

async function scan(folder: string, source: TemplateSource, out: TemplateEntry[], depth = 0): Promise<void> {
  let entries
  try {
    entries = await fsp.readdir(folder, { withFileTypes: true })
  } catch {
    return
  }
  for (const ent of entries) {
    if (ent.name.startsWith('.')) continue
    const p = join(folder, ent.name)
    if (ent.isDirectory()) {
      if (depth < MAX_DEPTH && !/^(__macosx|thumbs)$/i.test(ent.name)) await scan(p, source, out, depth + 1)
      continue
    }
    if (!ent.isFile() || !TEMPLATE_EXTS.has(extname(ent.name).toLowerCase())) continue
    try {
      const st = await fsp.stat(p)
      out.push({ path: p, name: basename(ent.name, extname(ent.name)), source, folder, size: st.size, mtime: st.mtimeMs })
    } catch {
      /* vanished */
    }
  }
}

export async function listTemplates(folders: { source: TemplateSource; folder: string | null }[]): Promise<TemplateEntry[]> {
  const out: TemplateEntry[] = []
  const seen = new Set<string>()
  for (const { source, folder } of folders) {
    if (!folder || !existsSync(folder) || seen.has(folder)) continue
    seen.add(folder)
    await scan(folder, source, out)
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
}

function thumbKey(path: string, size: number, mtime: number): string {
  return createHash('sha1').update(`${path}|${size}|${Math.round(mtime)}`).digest('hex').slice(0, 20)
}

/**
 * The thumbnail Photoshop stores in a PSD's image resources (ID 1036, JPEG), read without
 * loading the rest of the file. Null when the file has none.
 */
export async function readPsdThumbnail(path: string): Promise<Uint8Array | null> {
  const fh = await fsp.open(path, 'r')
  try {
    const head = Buffer.alloc(30)
    await fh.read(head, 0, 30, 0)
    if (head.toString('latin1', 0, 4) !== '8BPS') return null
    const colorLen = head.readUInt32BE(26)
    const lenBuf = Buffer.alloc(4)
    await fh.read(lenBuf, 0, 4, 30 + colorLen)
    const resLen = lenBuf.readUInt32BE(0)
    if (resLen > 64 * 1024 * 1024) return null
    const res = Buffer.alloc(resLen)
    await fh.read(res, 0, resLen, 34 + colorLen)
    let i = 0
    while (i + 12 <= res.length && res.toString('latin1', i, i + 4) === '8BIM') {
      const id = res.readUInt16BE(i + 4)
      let nameLen = 1 + res[i + 6]
      nameLen += nameLen % 2
      const j = i + 6 + nameLen
      const size = res.readUInt32BE(j)
      if ((id === 1036 || id === 1033) && size > 28 && res.readUInt32BE(j + 4) === 1) {
        // 28-byte header (format, size, sizes, bits, planes), then JFIF data.
        return new Uint8Array(res.subarray(j + 4 + 28, j + 4 + size))
      }
      i = j + 4 + size + (size % 2)
    }
    return null
  } finally {
    await fh.close()
  }
}

/** A data URL for a template's thumbnail: the cached one, the PSD's own, or null. */
export async function templateThumbnail(path: string): Promise<string | null> {
  try {
    const st = await fsp.stat(path)
    const key = thumbKey(path, st.size, st.mtimeMs)
    for (const ext of ['png', 'jpg']) {
      const cached = join(thumbsFolder(), `${key}.${ext}`)
      if (existsSync(cached)) return `data:image/${ext === 'png' ? 'png' : 'jpeg'};base64,${(await fsp.readFile(cached)).toString('base64')}`
    }
    const jpg = await readPsdThumbnail(path)
    if (!jpg) return null
    await fsp.writeFile(join(thumbsFolder(), `${key}.jpg`), jpg)
    return `data:image/jpeg;base64,${Buffer.from(jpg).toString('base64')}`
  } catch {
    return null
  }
}

/** Stores a thumbnail the editor drew for a template (used over the PSD's own). */
export async function saveTemplateThumbnail(path: string, png: Uint8Array): Promise<void> {
  try {
    const st = await fsp.stat(path)
    const key = thumbKey(path, st.size, st.mtimeMs)
    await fsp.writeFile(join(thumbsFolder(), `${key}.png`), png)
  } catch {
    /* not important */
  }
}

/** Copies a file into the app's library; returns the new path. */
export async function addToLibrary(src: string): Promise<string> {
  const dir = libraryFolder()
  const ext = extname(src)
  const stem = basename(src, ext)
  let dest = join(dir, `${stem}${ext}`)
  for (let n = 2; existsSync(dest); n++) dest = join(dir, `${stem} ${n}${ext}`)
  await fsp.copyFile(src, dest)
  return dest
}

/** Moves a library template to the trash. Only files inside the library folder. */
export async function removeFromLibrary(path: string): Promise<boolean> {
  const dir = libraryFolder()
  if (!path.startsWith(dir)) return false
  await shell.trashItem(path)
  return true
}
