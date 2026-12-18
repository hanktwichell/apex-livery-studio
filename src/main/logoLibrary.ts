import { app, BrowserWindow, dialog, shell } from 'electron'
import { promises as fsp, existsSync, mkdirSync, readFileSync } from 'fs'
import { join, basename, dirname, relative, sep } from 'path'
import type { LibraryLogo, LogoPackResult } from '../shared/ipc'
import { LOGO_FILE_EXTS, MAX_PACK_FILE, cleanName, extOf, freeName, packItem, readZip, stemOf } from './logoLibraryCore'

// Saved logos, a folder per company with a file per variant (see logoLibraryCore.ts). The
// user's own are in Documents/Liveryhaus/Logos, where they can also be added or sorted
// in Finder or Explorer; the built-in ones are in the app's resources (brand-logos) and are
// read only.

let builtInRoot: string | null = null

export function setLogoResources(resources: string): void {
  builtInRoot = join(resources, 'brand-logos')
}

/** The built-in logos (read only), if the build has them. */
export function builtInLogoRoot(): string | null {
  return builtInRoot
}

export function logosFolder(): string {
  const dir = join(app.getPath('documents'), 'Liveryhaus', 'Logos')
  mkdirSync(dir, { recursive: true })
  return dir
}

interface Credit {
  name?: string
  source?: string
  license?: string
}

let credits: Map<string, Credit> | null = null

/** Sources and licenses of the built-in logos, from brand-logos/index.json when it is there. */
function builtInCredits(): Map<string, Credit> {
  if (credits) return credits
  credits = new Map()
  const file = builtInRoot && join(builtInRoot, 'index.json')
  if (!file || !existsSync(file)) return credits
  try {
    const idx = JSON.parse(readFileSync(file, 'utf8')) as Record<string, { variants?: (Credit & { file?: string })[] }>
    for (const [company, v] of Object.entries(idx)) for (const c of v?.variants ?? []) if (c?.file) credits.set(`${company}/${c.file}`.toLowerCase(), c)
  } catch {
    /* no credits */
  }
  return credits
}

async function scanRoot(root: string, builtIn: boolean, out: LibraryLogo[]): Promise<void> {
  let companies
  try {
    companies = await fsp.readdir(root, { withFileTypes: true })
  } catch {
    return
  }
  for (const c of companies) {
    if (!c.isDirectory() || c.name.startsWith('.')) continue
    let files
    try {
      files = await fsp.readdir(join(root, c.name), { withFileTypes: true })
    } catch {
      continue
    }
    for (const f of files) {
      if (!f.isFile() || f.name.startsWith('.') || !LOGO_FILE_EXTS.includes(extOf(f.name))) continue
      const path = join(root, c.name, f.name)
      try {
        const st = await fsp.stat(path)
        const credit = builtIn ? builtInCredits().get(`${c.name}/${f.name}`.toLowerCase()) : undefined
        out.push({
          company: c.name,
          variant: credit?.name || stemOf(f.name),
          path,
          ext: extOf(f.name),
          builtIn,
          size: st.size,
          mtime: st.mtimeMs,
          ...(credit?.source ? { source: credit.source } : {}),
          ...(credit?.license ? { license: credit.license } : {})
        })
      } catch {
        /* vanished */
      }
    }
  }
}

/** Every saved logo: the user's first, then the built-in ones. */
export async function listLogos(): Promise<LibraryLogo[]> {
  const out: LibraryLogo[] = []
  await scanRoot(logosFolder(), false, out)
  if (builtInRoot) await scanRoot(builtInRoot, true, out)
  return out
}

/** True for a path inside the user's logo folder (never the built-in ones). */
function isMine(path: string): boolean {
  const rel = relative(logosFolder(), path)
  return !!rel && !rel.startsWith('..') && !rel.includes(`..${sep}`)
}

async function companyDir(company: string): Promise<string> {
  const dir = join(logosFolder(), cleanName(company, 'Unsorted'))
  await fsp.mkdir(dir, { recursive: true })
  return dir
}

/** A free file name in a folder, not matching an existing one by case either. */
async function freeIn(dir: string, stem: string, ext: string): Promise<string> {
  const have = new Set((await fsp.readdir(dir).catch(() => [] as string[])).map((n) => n.toLowerCase()))
  return freeName(cleanName(stem), ext, (n) => have.has(n.toLowerCase()))
}

async function entry(path: string): Promise<LibraryLogo> {
  const st = await fsp.stat(path)
  return { company: basename(dirname(path)), variant: stemOf(path), path, ext: extOf(path), builtIn: false, size: st.size, mtime: st.mtimeMs }
}

/** A logo's bytes saved as a variant of a company. */
export async function saveLogo(company: string, variant: string, ext: string, data: Uint8Array): Promise<LibraryLogo> {
  const e = ext.toLowerCase()
  if (!LOGO_FILE_EXTS.includes(e)) throw new Error(`.${ext} is not a logo file`)
  const dir = await companyDir(company)
  const path = join(dir, await freeIn(dir, variant, e))
  await fsp.writeFile(path, data)
  return entry(path)
}

/** Copies logo files into a company's folder. */
export async function addLogos(company: string, paths: string[]): Promise<LibraryLogo[]> {
  const out: LibraryLogo[] = []
  for (const p of paths) {
    if (!LOGO_FILE_EXTS.includes(extOf(p))) continue
    try {
      out.push(await saveLogo(company, stemOf(p), extOf(p), new Uint8Array(await fsp.readFile(p))))
    } catch (err) {
      console.warn(`Could not add the logo ${p}`, err)
    }
  }
  return out
}

/** Asks for logo files. */
export async function pickLogoFiles(win: BrowserWindow | null): Promise<string[]> {
  const opts: Electron.OpenDialogOptions = {
    title: 'Import Logos',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Logos (SVG, PDF, AI, PNG, JPG, WebP, PSD)', extensions: LOGO_FILE_EXTS }]
  }
  const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
  return res.canceled ? [] : res.filePaths
}

/** Renames a variant or moves it to another company. Only the user's own logos. */
export async function moveLogo(path: string, company: string, variant: string): Promise<LibraryLogo | null> {
  if (!isMine(path) || !existsSync(path)) return null
  const dir = await companyDir(company)
  const ext = extOf(path)
  const want = `${cleanName(variant)}.${ext}`
  if (join(dir, want) === path) return entry(path)
  // A change of case only: the same file on Windows and macOS, so go through a temporary name.
  const sameFile = dir === dirname(path) && want.toLowerCase() === basename(path).toLowerCase()
  const dest = sameFile ? join(dir, want) : join(dir, await freeIn(dir, variant, ext))
  if (sameFile) {
    const tmp = `${path}.rename`
    await fsp.rename(path, tmp)
    await fsp.rename(tmp, dest)
  } else await fsp.rename(path, dest)
  await removeIfEmpty(dirname(path))
  return entry(dest)
}

async function removeIfEmpty(dir: string): Promise<void> {
  if (dir === logosFolder()) return
  try {
    const left = (await fsp.readdir(dir)).filter((n) => n !== '.DS_Store' && n !== 'Thumbs.db')
    if (!left.length) await fsp.rm(dir, { recursive: true })
  } catch {
    /* keep it */
  }
}

/** Moves one of the user's logos to the trash. */
export async function removeLogo(path: string): Promise<boolean> {
  if (!isMine(path) || !existsSync(path)) return false
  await shell.trashItem(path)
  await removeIfEmpty(dirname(path))
  return true
}

/** Renames a company's folder, joining it with one of the new name if there is one. */
export async function renameCompany(from: string, to: string): Promise<number> {
  const src = join(logosFolder(), from)
  const name = cleanName(to, '')
  if (!name || !isMine(src) || !existsSync(src)) return 0
  if (name === from) return 0
  let moved = 0
  for (const f of await fsp.readdir(src)) {
    if (!LOGO_FILE_EXTS.includes(extOf(f))) continue
    if (await moveLogo(join(src, f), name, stemOf(f))) moved++
  }
  return moved
}

/** Asks for a logo pack: a .zip, or a folder of company folders. */
export async function pickLogoPack(win: BrowserWindow | null, folder: boolean): Promise<string | null> {
  const opts: Electron.OpenDialogOptions = folder
    ? { title: 'Import Logo Pack Folder', properties: ['openDirectory'] }
    : { title: 'Import Logo Pack', properties: ['openFile'], filters: [{ name: 'Logo Pack (.zip)', extensions: ['zip'] }] }
  const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
  return res.canceled || !res.filePaths.length ? null : res.filePaths[0]
}

async function walk(dir: string, base: string, out: { name: string; path: string }[], depth = 0): Promise<void> {
  if (depth > 5) return
  for (const ent of await fsp.readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const p = join(dir, ent.name)
    if (ent.isDirectory()) await walk(p, base, out, depth + 1)
    else if (ent.isFile()) out.push({ name: relative(base, p), path: p })
  }
}

/**
 * Copies a pack's logos into the library and returns its palette files for the app to add.
 * A logo already there with the same bytes is not copied again.
 */
export async function importLogoPack(path: string): Promise<LogoPackResult> {
  const files: { name: string; read: () => Promise<Uint8Array> }[] = []
  const st = await fsp.stat(path)
  if (st.isDirectory()) {
    const found: { name: string; path: string }[] = []
    // Taken from the folder's parent, so files right in the picked folder go to a company named after it.
    await walk(path, dirname(path), found)
    for (const f of found) files.push({ name: f.name, read: async () => new Uint8Array(await fsp.readFile(f.path)) })
  } else {
    for (const z of readZip(new Uint8Array(await fsp.readFile(path)))) files.push({ name: z.name, read: async () => z.data })
  }
  const result: LogoPackResult = { logos: 0, skipped: 0, companies: [], palettes: [] }
  const companies = new Set<string>()
  for (const f of files) {
    const item = packItem(f.name)
    if (!item) continue
    let data: Uint8Array
    try {
      data = await f.read()
    } catch {
      continue
    }
    if (data.length > MAX_PACK_FILE) continue
    companies.add(item.company)
    if (item.kind === 'palette') {
      result.palettes.push({ company: item.company, name: stemOf(item.file), file: item.file, data })
      continue
    }
    const dir = await companyDir(item.company)
    const same = join(dir, item.file)
    if (existsSync(same)) {
      const have = await fsp.readFile(same)
      if (have.length === data.length && Buffer.compare(have, Buffer.from(data.buffer, data.byteOffset, data.byteLength)) === 0) {
        result.skipped++
        continue
      }
    }
    await fsp.writeFile(join(dir, await freeIn(dir, stemOf(item.file), extOf(item.file))), data)
    result.logos++
  }
  result.companies = [...companies].sort((a, b) => a.localeCompare(b))
  return result
}
