import alfaSlab from '../assets/fonts/AlfaSlabOne-Regular.ttf?url'
import anton from '../assets/fonts/Anton-Regular.ttf?url'
import bebas from '../assets/fonts/BebasNeue-Regular.ttf?url'
import bungee from '../assets/fonts/Bungee-Regular.ttf?url'
import racerProItalic from '../assets/fonts/RacerPro-Italic.woff2?url'
import racerPro from '../assets/fonts/RacerPro-Regular.woff2?url'
import racingSans from '../assets/fonts/RacingSansOne-Regular.ttf?url'
import russo from '../assets/fonts/RussoOne-Regular.ttf?url'
import sairaBlack from '../assets/fonts/SairaCondensed-Black.ttf?url'

// The fonts the text and number tools can use, in three groups: the fonts that come with the
// app, the fonts the user imported into the app, and the fonts installed on the computer.

// Fonts that come with the app, for numbers and lettering, with the license of each beside it in
// assets/fonts: SIL Open Font License, except Racer Pro (commercial, licensed for this app).
// A family with an italic file lists it twice.
export const BUNDLED_FONTS: { family: string; url: string; style?: 'italic' }[] = [
  { family: 'Saira Condensed Black', url: sairaBlack },
  { family: 'Anton', url: anton },
  { family: 'Bebas Neue', url: bebas },
  { family: 'Racer Pro', url: racerPro },
  { family: 'Racer Pro', url: racerProItalic, style: 'italic' },
  { family: 'Racing Sans One', url: racingSans },
  { family: 'Russo One', url: russo },
  { family: 'Alfa Slab One', url: alfaSlab },
  { family: 'Bungee', url: bungee }
]

/** Checked one by one when the computer's font list can't be read. */
const COMMON_FONTS = [
  'Arial',
  'Arial Black',
  'Arial Narrow',
  'Helvetica',
  'Helvetica Neue',
  'Impact',
  'Verdana',
  'Tahoma',
  'Trebuchet MS',
  'Georgia',
  'Times New Roman',
  'Courier New',
  'Segoe UI',
  'Segoe UI Black',
  'Calibri',
  'Cambria',
  'Candara',
  'Consolas',
  'Franklin Gothic Medium',
  'Bahnschrift',
  'Century Gothic',
  'Lucida Grande',
  'Futura',
  'Gill Sans',
  'Avenir',
  'Avenir Next',
  'Avenir Next Condensed',
  'DIN Alternate',
  'DIN Condensed',
  'Eurostile',
  'Menlo',
  'Monaco',
  'Optima',
  'Palatino',
  'Rockwell',
  'SF Pro',
  'Copperplate',
  'Didot',
  'Baskerville',
  'Courier'
]

export interface FontList {
  bundled: string[]
  imported: string[]
  installed: string[]
  /** True once the installed fonts came from the computer's own list. */
  installedComplete: boolean
}

let list: FontList = { bundled: [...new Set(BUNDLED_FONTS.map((f) => f.family))], imported: [], installed: [], installedComplete: false }
/** Lower-case family, full name or PostScript name, to the family the canvas is given. */
const aliases = new Map<string, string>()
const listeners = new Set<() => void>()

function emit(next: Partial<FontList>): void {
  list = { ...list, ...next }
  for (const l of listeners) l()
}

export function subscribeFonts(cb: () => void): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

export function getFontList(): FontList {
  return list
}

/** Every family name in the order the font menus show them. */
export function allFonts(): string[] {
  return [...new Set([...list.bundled, ...list.imported, ...list.installed])]
}

function alias(name: string | undefined, family: string): void {
  if (!name) return
  const k = name.trim().toLowerCase()
  if (k && !aliases.has(k)) aliases.set(k, family)
}

/**
 * The family to draw a font name with. A file may name a font by its family ("Arial"), its full
 * name ("Arial Bold") or its PostScript name ("Arial-BoldMT"); all three find the family when
 * the font is in the app or installed.
 */
export function resolveFont(name: string): string {
  return aliases.get(name.trim().toLowerCase()) ?? name
}

/** True when a font name can be drawn with (in the app, imported or installed). */
export function hasFont(name: string): boolean {
  return aliases.has(name.trim().toLowerCase())
}

// ---------------------------------------------------------------------------------------------
// Reading a font file's names (the OpenType "name" table) and its weight and style ("OS/2").

export interface FontInfo {
  family: string
  fullName?: string
  postscriptName?: string
  weight: number
  italic: boolean
}

function nameString(v: DataView, at: number, len: number, platform: number): string {
  let s = ''
  if (platform === 0 || platform === 3) {
    for (let i = 0; i + 1 < len; i += 2) s += String.fromCharCode(v.getUint16(at + i))
  } else {
    for (let i = 0; i < len; i++) s += String.fromCharCode(v.getUint8(at + i))
  }
  return s.replace(/\0/g, '').trim()
}

/** The names, weight and slant in a TTF or OTF file, or null when it isn't one. */
export function readFontInfo(data: Uint8Array): FontInfo | null {
  try {
    const v = new DataView(data.buffer, data.byteOffset, data.byteLength)
    const tag = v.getUint32(0)
    if (tag !== 0x00010000 && tag !== 0x4f54544f /* OTTO */ && tag !== 0x74727565 /* true */) return null
    const tables = new Map<string, number>()
    const n = v.getUint16(4)
    for (let i = 0; i < n; i++) {
      const r = 12 + i * 16
      const t = String.fromCharCode(v.getUint8(r), v.getUint8(r + 1), v.getUint8(r + 2), v.getUint8(r + 3))
      tables.set(t, v.getUint32(r + 8))
    }
    const nameAt = tables.get('name')
    if (nameAt === undefined) return null
    const count = v.getUint16(nameAt + 2)
    const strings = nameAt + v.getUint16(nameAt + 4)
    // Best record per name id: Windows English first, then any Unicode, then Mac.
    const best = new Map<number, { rank: number; s: string }>()
    for (let i = 0; i < count; i++) {
      const r = nameAt + 6 + i * 12
      const platform = v.getUint16(r)
      const lang = v.getUint16(r + 4)
      const id = v.getUint16(r + 6)
      if (![1, 2, 4, 6, 16].includes(id)) continue
      const rank = platform === 3 ? (lang === 0x409 ? 0 : 1) : platform === 0 ? 2 : platform === 1 && lang === 0 ? 3 : 9
      if (rank === 9) continue
      const prev = best.get(id)
      if (prev && prev.rank <= rank) continue
      const s = nameString(v, strings + v.getUint16(r + 10), v.getUint16(r + 8), platform)
      if (s) best.set(id, { rank, s })
    }
    const family = best.get(16)?.s ?? best.get(1)?.s
    if (!family) return null
    let weight = 400
    let italic = /italic|oblique/i.test(best.get(2)?.s ?? '')
    const os2 = tables.get('OS/2')
    if (os2 !== undefined) {
      weight = v.getUint16(os2 + 4) || 400
      italic = italic || (v.getUint16(os2 + 62) & 1) === 1
    }
    return { family, fullName: best.get(4)?.s, postscriptName: best.get(6)?.s, weight: Math.max(1, Math.min(1000, weight)), italic }
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------------------------
// Loading.

async function addFace(family: string, source: string | ArrayBuffer, desc?: FontFaceDescriptors): Promise<boolean> {
  const face = new FontFace(family, source, desc)
  try {
    await face.load()
    document.fonts.add(face)
    return true
  } catch (err) {
    console.warn(`Could not load the font ${family}`, err)
    return false
  }
}

async function loadBundled(): Promise<void> {
  await Promise.all(
    BUNDLED_FONTS.map(async (f) => {
      if (await addFace(f.family, `url("${f.url}")`, { style: f.style ?? 'normal' })) alias(f.family, f.family)
    })
  )
}

/** Adds font files to the page. Returns the families that loaded. */
async function addFontFiles(files: { file: string; data: Uint8Array }[]): Promise<string[]> {
  const families: string[] = []
  for (const f of files) {
    const info = readFontInfo(f.data)
    if (!info) {
      console.warn(`${f.file} is not a TTF or OTF font`)
      continue
    }
    const buf = f.data.buffer.slice(f.data.byteOffset, f.data.byteOffset + f.data.byteLength) as ArrayBuffer
    if (!(await addFace(info.family, buf, { weight: String(info.weight), style: info.italic ? 'italic' : 'normal' }))) continue
    // An imported font wins over an installed one of the same name.
    for (const n of [info.family, info.fullName, info.postscriptName]) if (n) aliases.set(n.trim().toLowerCase(), info.family)
    families.push(info.family)
  }
  return families
}

function sortNames(names: Iterable<string>): string[] {
  return [...new Set(names)].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
}

async function loadImported(): Promise<void> {
  if (!window.api?.importedFonts) return
  try {
    const families = await addFontFiles(await window.api.importedFonts())
    emit({ imported: sortNames([...list.imported, ...families]) })
  } catch (err) {
    console.warn('Could not read the imported fonts', err)
  }
}

interface LocalFontData {
  family: string
  fullName: string
  postscriptName: string
}

declare global {
  interface Window {
    queryLocalFonts?: () => Promise<LocalFontData[]>
  }
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<T>((_, reject) => setTimeout(() => reject(new Error('timed out')), ms))])
}

/** The computer's fonts from the Local Font Access API, or null when it can't be used. */
async function queryInstalled(): Promise<string[] | null> {
  if (typeof window.queryLocalFonts !== 'function') return null
  try {
    const fonts = await withTimeout(window.queryLocalFonts(), 4000)
    if (!fonts.length) return null
    for (const f of fonts) {
      alias(f.family, f.family)
      alias(f.fullName, f.family)
      alias(f.postscriptName, f.family)
    }
    return sortNames(fonts.map((f) => f.family))
  } catch (err) {
    console.warn('Could not list the installed fonts', err)
    return null
  }
}

/** Without the computer's list: the common fonts whose letters measure unlike the fallbacks. */
function probeInstalled(): string[] {
  const g = document.createElement('canvas').getContext('2d')
  if (!g) return []
  const sample = 'mmmmmmmmmmlli WQ@#0123'
  const bases = ['monospace', 'serif', 'sans-serif']
  const width = (font: string): number => {
    g.font = `72px ${font}`
    return g.measureText(sample).width
  }
  const baseW = bases.map((b) => width(b))
  const found = COMMON_FONTS.filter((name) => bases.some((b, i) => width(`"${name}", ${b}`) !== baseW[i]))
  for (const f of found) alias(f, f)
  return found
}

async function loadInstalled(): Promise<void> {
  const fonts = await queryInstalled()
  if (fonts) emit({ installed: fonts, installedComplete: true })
  else {
    emit({ installed: probeInstalled() })
    // Chromium may want a click before it hands over the list: try again on the next one.
    if (typeof window.queryLocalFonts === 'function') {
      window.addEventListener(
        'pointerdown',
        () => {
          void queryInstalled().then((f) => f && emit({ installed: f, installedComplete: true }))
        },
        { once: true, capture: true }
      )
    }
  }
}

let ready: Promise<void> | null = null

/** Resolves once the app's fonts, the imported fonts and the computer's font list are ready. */
export function loadFonts(): Promise<void> {
  ready ??= Promise.all([loadBundled(), loadImported(), loadInstalled()]).then(() => undefined)
  return ready
}

/** Asks for TTF or OTF files, keeps them in the app and adds them to the font menus. */
export async function importFonts(): Promise<string[]> {
  if (!window.api?.importFonts) return []
  await loadFonts()
  const families = await addFontFiles(await window.api.importFonts())
  if (families.length) emit({ imported: sortNames([...list.imported, ...families]) })
  return families
}
