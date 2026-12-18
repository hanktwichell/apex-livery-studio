import { app, BrowserWindow, dialog, session, shell } from 'electron'
import { join, basename, extname } from 'path'
import { promises as fsp, existsSync, mkdirSync } from 'fs'

// Fonts the user adds: copied into the app's own folder so they are there on every launch,
// whether or not the original file is moved or the font is installed on the system.

const EXTS = ['.ttf', '.otf']

export function fontsFolder(): string {
  const dir = join(app.getPath('userData'), 'fonts')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return dir
}

export interface FontFile {
  file: string
  data: Uint8Array
}

async function read(path: string): Promise<FontFile | null> {
  try {
    return { file: basename(path), data: new Uint8Array(await fsp.readFile(path)) }
  } catch {
    return null
  }
}

/** Every font in the app's font folder. */
export async function listImportedFonts(): Promise<FontFile[]> {
  const dir = fontsFolder()
  const names = (await fsp.readdir(dir)).filter((n) => EXTS.includes(extname(n).toLowerCase())).sort()
  return (await Promise.all(names.map((n) => read(join(dir, n))))).filter((f): f is FontFile => !!f)
}

/** Asks for font files and copies them into the app's font folder. Returns the copies. */
export async function importFonts(win: BrowserWindow | null): Promise<FontFile[]> {
  const opts: Electron.OpenDialogOptions = {
    title: 'Import Fonts',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Fonts (TTF, OTF)', extensions: EXTS.map((e) => e.slice(1)) }]
  }
  const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
  if (res.canceled) return []
  const dir = fontsFolder()
  const out: FontFile[] = []
  for (const src of res.filePaths) {
    if (!EXTS.includes(extname(src).toLowerCase())) continue
    const dest = join(dir, basename(src))
    try {
      if (src !== dest) await fsp.copyFile(src, dest)
      const f = await read(dest)
      if (f) out.push(f)
    } catch (err) {
      console.warn(`Could not import the font ${src}`, err)
    }
  }
  return out
}

export function showFontsFolder(): Promise<string> {
  return shell.openPath(fontsFolder())
}

/**
 * Lets the app list the fonts installed on the computer (the Local Font Access API). With no
 * handler Electron grants every permission, so the others keep that behaviour.
 */
export function allowLocalFonts(): void {
  const s = session.defaultSession
  s.setPermissionCheckHandler(() => true)
  s.setPermissionRequestHandler((_wc, _permission, cb) => cb(true))
}
