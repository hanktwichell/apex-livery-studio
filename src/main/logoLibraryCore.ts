import { inflateRawSync } from 'zlib'

// The parts of the logo library that need no Electron: names, where a file in a pack belongs,
// and a small .zip reader for logo packs.
//
// The library is a folder per company with a file per logo variant:
//   Logos/Mobil 1/Primary.svg
//   Logos/Mobil 1/White.svg
// Built-in logos use the same layout in the app's resources (brand-logos), and so does a logo
// pack: a .zip or a folder of COMPANY/VARIANT files. Palette files (.ase, .aco, .gpl) in a
// company's folder of a pack become that company's saved palettes.

export const LOGO_FILE_EXTS = ['svg', 'pdf', 'ai', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'psd']
export const PALETTE_FILE_EXTS = ['ase', 'aco', 'gpl']

/** Biggest logo or palette file taken from a pack. */
export const MAX_PACK_FILE = 64 * 1024 * 1024

export function extOf(name: string): string {
  const m = /\.([^./\\]+)$/.exec(name)
  return m ? m[1].toLowerCase() : ''
}

export function stemOf(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name
  const i = base.lastIndexOf('.')
  return i > 0 ? base.slice(0, i) : base
}

/** A company or variant name that works as a file or folder name on Windows and macOS. */
export function cleanName(s: string, fallback = 'Logo'): string {
  const n = s
    .normalize('NFC')
    // Control characters and the ones Windows doesn't allow in names.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f<>:"/\\|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .replace(/[. ]+$/, '')
    .slice(0, 80)
    .trim()
  if (!n || /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(n)) return fallback
  return n
}

export interface PackItem {
  company: string
  /** File name in the company's folder. */
  file: string
  kind: 'logo' | 'palette'
}

/**
 * Where a file of a pack goes, from its path inside the pack: its folder names the company and
 * its name the variant. Files that are not logos or palettes, hidden files and macOS resource
 * forks are left out, as is a file with no folder (no company).
 */
export function packItem(path: string): PackItem | null {
  const parts = path.split(/[\\/]+/).filter((p) => p && p !== '.')
  if (parts.length < 2 || parts.some((p) => p === '..')) return null
  if (parts.some((p) => p.startsWith('.') || /^__macosx$/i.test(p))) return null
  const name = parts[parts.length - 1]
  const ext = extOf(name)
  const kind = LOGO_FILE_EXTS.includes(ext) ? 'logo' : PALETTE_FILE_EXTS.includes(ext) ? 'palette' : null
  if (!kind) return null
  const company = cleanName(parts[parts.length - 2], '')
  if (!company) return null
  return { company, file: `${cleanName(stemOf(name))}.${ext}`, kind }
}

/** A name not yet in `taken` (compared without case): "Primary", then "Primary 2", ... */
export function freeName(stem: string, ext: string, taken: (name: string) => boolean): string {
  let name = `${stem}.${ext}`
  for (let n = 2; taken(name); n++) name = `${stem} ${n}.${ext}`
  return name
}

export interface ZipFile {
  name: string
  data: Uint8Array
}

/**
 * The files of a .zip (stored or deflated). Directories, encrypted entries and entries over
 * `maxFile` bytes are skipped. Throws when the file is not a zip.
 */
export function readZip(buf: Uint8Array, maxFile = MAX_PACK_FILE): ZipFile[] {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  // The end of central directory record: within the last 64 KB plus its own 22 bytes.
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (v.getUint32(i, true) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('not a zip file')
  const count = v.getUint16(eocd + 10, true)
  let p = v.getUint32(eocd + 16, true)
  const out: ZipFile[] = []
  const utf8 = new TextDecoder('utf-8')
  const latin = new TextDecoder('latin1')
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || v.getUint32(p, true) !== 0x02014b50) throw new Error('damaged zip file')
    const flags = v.getUint16(p + 8, true)
    const method = v.getUint16(p + 10, true)
    const csize = v.getUint32(p + 20, true)
    const usize = v.getUint32(p + 24, true)
    const nameLen = v.getUint16(p + 28, true)
    const extraLen = v.getUint16(p + 30, true)
    const commentLen = v.getUint16(p + 32, true)
    const local = v.getUint32(p + 42, true)
    const rawName = buf.subarray(p + 46, p + 46 + nameLen)
    const name = (flags & 0x800 ? utf8 : latin).decode(rawName)
    p += 46 + nameLen + extraLen + commentLen
    if (name.endsWith('/') || flags & 1 || usize > maxFile || csize > maxFile) continue
    if (local + 30 > buf.length || v.getUint32(local, true) !== 0x04034b50) continue
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true)
    const raw = buf.subarray(start, start + csize)
    let data: Uint8Array
    if (method === 0) data = raw.slice()
    else if (method === 8) {
      try {
        data = new Uint8Array(inflateRawSync(raw, { maxOutputLength: Math.max(1, usize) }))
      } catch {
        continue
      }
    } else continue
    if (data.length !== usize) continue
    out.push({ name, data })
  }
  return out
}
