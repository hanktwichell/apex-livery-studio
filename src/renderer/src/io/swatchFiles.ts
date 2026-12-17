import type { Swatch, SwatchGroup } from '../editor/swatches'
import { newSwatchId } from '../editor/swatches'

// Swatch files: Adobe Swatch Exchange (.ase, Photoshop, Illustrator, InDesign, Affinity),
// Photoshop's own swatches (.aco) and GIMP and Krita palettes (.gpl). Colours come in as sRGB
// hex; CMYK is converted without a profile and Lab from D50, as Adobe stores it.

const hex2 = (n: number): string => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')
const toHex = (r: number, g: number, b: number): string => `#${hex2(r)}${hex2(g)}${hex2(b)}`
const rgbOf = (hex: string): [number, number, number] => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)]

function cmykToHex(c: number, m: number, y: number, k: number): string {
  return toHex(255 * (1 - c) * (1 - k), 255 * (1 - m) * (1 - k), 255 * (1 - y) * (1 - k))
}

/** CIE Lab (D50, as Adobe's files) to sRGB. */
function labToHex(L: number, a: number, b: number): string {
  const fy = (L + 16) / 116
  const fx = fy + a / 500
  const fz = fy - b / 200
  const f = (t: number): number => (t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787)
  // D50 white.
  const X = 0.96422 * f(fx)
  const Y = 1.0 * f(fy)
  const Z = 0.82521 * f(fz)
  // D50 XYZ to linear sRGB (Bradford-adapted matrix).
  const r = 3.1338561 * X - 1.6168667 * Y - 0.4906146 * Z
  const g = -0.9787684 * X + 1.9161415 * Y + 0.033454 * Z
  const bl = 0.0719453 * X - 0.2289914 * Y + 1.4052427 * Z
  const gam = (v: number): number => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)
  return toHex(gam(Math.max(0, r)), gam(Math.max(0, g)), gam(Math.max(0, bl)))
}

function hsbToHex(h: number, s: number, v: number): string {
  const i = Math.floor(h * 6) % 6
  const f = h * 6 - Math.floor(h * 6)
  const p = v * (1 - s)
  const q = v * (1 - f * s)
  const t = v * (1 - (1 - f) * s)
  const [r, g, b] = [
    [v, t, p],
    [q, v, p],
    [p, v, t],
    [p, q, v],
    [t, p, v],
    [v, p, q]
  ][i]
  return toHex(r * 255, g * 255, b * 255)
}

function group(name: string, colors: Swatch[]): SwatchGroup {
  return { id: newSwatchId(), name: name.slice(0, 60) || 'Swatches', colors }
}

// ---------------------------------------------------------------- .ase

function readAse(d: DataView, fileName: string): SwatchGroup[] {
  if (d.getUint32(0) !== 0x41534546) throw new Error('not ase')
  const blocks = d.getUint32(8)
  let p = 12
  const out: SwatchGroup[] = []
  const loose: Swatch[] = []
  let cur: SwatchGroup | null = null
  const str = (at: number): { s: string; end: number } => {
    const n = d.getUint16(at)
    let s = ''
    for (let i = 0; i < n; i++) {
      const c = d.getUint16(at + 2 + i * 2)
      if (c) s += String.fromCharCode(c)
    }
    return { s, end: at + 2 + n * 2 }
  }
  for (let i = 0; i < blocks && p + 6 <= d.byteLength; i++) {
    const type = d.getUint16(p)
    const len = d.getUint32(p + 2)
    const body = p + 6
    if (type === 0xc001) {
      cur = group(str(body).s, [])
      out.push(cur)
    } else if (type === 0xc002) {
      cur = null
    } else if (type === 0x0001) {
      const { s: name, end } = str(body)
      const model = String.fromCharCode(d.getUint8(end), d.getUint8(end + 1), d.getUint8(end + 2), d.getUint8(end + 3))
      const v = (k: number): number => d.getFloat32(end + 4 + k * 4)
      let hex: string | null = null
      if (model === 'RGB ') hex = toHex(v(0) * 255, v(1) * 255, v(2) * 255)
      else if (model === 'CMYK') hex = cmykToHex(v(0), v(1), v(2), v(3))
      else if (model === 'LAB ') hex = labToHex(v(0) * 100, v(1), v(2))
      else if (model === 'Gray') hex = toHex(v(0) * 255, v(0) * 255, v(0) * 255)
      if (hex) (cur ? cur.colors : loose).push(name ? { hex, name: name.slice(0, 60) } : { hex })
    }
    p = body + len
  }
  if (loose.length) out.unshift(group(fileName, loose))
  return out.filter((g) => g.colors.length)
}

function utf16(s: string): number[] {
  const out: number[] = []
  for (const ch of s) {
    const c = ch.codePointAt(0)!
    if (c > 0xffff) continue
    out.push(c >> 8, c & 255)
  }
  return out
}

/** Every group as an Adobe Swatch Exchange file, in RGB. */
export function writeAse(groups: SwatchGroup[]): Uint8Array {
  const bytes: number[] = []
  const u16 = (v: number): void => void bytes.push((v >> 8) & 255, v & 255)
  const u32 = (v: number): void => void bytes.push((v >>> 24) & 255, (v >> 16) & 255, (v >> 8) & 255, v & 255)
  const f32 = (v: number): void => {
    const b = new DataView(new ArrayBuffer(4))
    b.setFloat32(0, v)
    bytes.push(b.getUint8(0), b.getUint8(1), b.getUint8(2), b.getUint8(3))
  }
  const name = (s: string): number[] => {
    const u = utf16(s)
    return [((u.length / 2 + 1) >> 8) & 255, (u.length / 2 + 1) & 255, ...u, 0, 0]
  }
  let count = 0
  for (const g of groups) count += g.colors.length + 2
  bytes.push(0x41, 0x53, 0x45, 0x46)
  u16(1)
  u16(0)
  u32(count)
  for (const g of groups) {
    const n = name(g.name)
    u16(0xc001)
    u32(n.length)
    bytes.push(...n)
    for (const c of g.colors) {
      const cn = name(c.name ?? c.hex.toUpperCase())
      u16(0x0001)
      u32(cn.length + 4 + 12 + 2)
      bytes.push(...cn)
      bytes.push(0x52, 0x47, 0x42, 0x20)
      for (const v of rgbOf(c.hex)) f32(v / 255)
      // 2: a normal colour (not global or spot).
      u16(2)
    }
    u16(0xc002)
    u32(0)
  }
  return new Uint8Array(bytes)
}

// ---------------------------------------------------------------- .aco

function acoColor(d: DataView, p: number): string | null {
  const space = d.getUint16(p)
  const w = d.getUint16(p + 2)
  const x = d.getUint16(p + 4)
  const y = d.getUint16(p + 6)
  const z = d.getUint16(p + 8)
  switch (space) {
    case 0:
      return toHex(w / 257, x / 257, y / 257)
    case 1:
      return hsbToHex(w / 65536, x / 65535, y / 65535)
    case 2:
      // 0 is full ink.
      return cmykToHex(1 - w / 65535, 1 - x / 65535, 1 - y / 65535, 1 - z / 65535)
    case 7:
      return labToHex(w / 100, d.getInt16(p + 4) / 100, d.getInt16(p + 6) / 100)
    case 8:
      return toHex((1 - w / 10000) * 255, (1 - w / 10000) * 255, (1 - w / 10000) * 255)
    default:
      return null
  }
}

function readAco(d: DataView, fileName: string): SwatchGroup[] {
  const v1 = d.getUint16(0)
  if (v1 !== 1 && v1 !== 2) throw new Error('not aco')
  let n = d.getUint16(2)
  let p = 4
  if (v1 === 1) {
    const plain: Swatch[] = []
    for (let i = 0; i < n; i++, p += 10) {
      const hex = acoColor(d, p)
      if (hex) plain.push({ hex })
    }
    // Version 2 (with names) follows version 1 in most files.
    if (p + 4 > d.byteLength || d.getUint16(p) !== 2) return [group(fileName, plain)]
    n = d.getUint16(p + 2)
    p += 4
  }
  const named: Swatch[] = []
  for (let i = 0; i < n && p + 14 <= d.byteLength; i++) {
    const hex = acoColor(d, p)
    const len = d.getUint32(p + 10)
    let name = ''
    for (let k = 0; k < len; k++) {
      const c = d.getUint16(p + 14 + k * 2)
      if (c) name += String.fromCharCode(c)
    }
    p += 14 + len * 2
    if (hex) named.push(name ? { hex, name: name.slice(0, 60) } : { hex })
  }
  return [group(fileName, named)]
}

/** One group as Photoshop swatches: version 1, then version 2 with the names. */
export function writeAco(g: SwatchGroup): Uint8Array {
  const bytes: number[] = []
  const u16 = (v: number): void => void bytes.push((v >> 8) & 255, v & 255)
  const u32 = (v: number): void => void bytes.push((v >>> 24) & 255, (v >> 16) & 255, (v >> 8) & 255, v & 255)
  const colour = (hex: string): void => {
    u16(0)
    for (const v of rgbOf(hex)) u16(v * 257)
    u16(0)
  }
  u16(1)
  u16(g.colors.length)
  for (const c of g.colors) colour(c.hex)
  u16(2)
  u16(g.colors.length)
  for (const c of g.colors) {
    colour(c.hex)
    const u = utf16(c.name ?? c.hex.toUpperCase())
    u32(u.length / 2 + 1)
    bytes.push(...u, 0, 0)
  }
  return new Uint8Array(bytes)
}

// ---------------------------------------------------------------- .gpl

function readGpl(text: string, fileName: string): SwatchGroup[] {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/)
  if (!/^GIMP Palette/i.test(lines[0] ?? '')) throw new Error('not gpl')
  let name = fileName
  const colors: Swatch[] = []
  for (const line of lines.slice(1)) {
    const n = /^Name:\s*(.*)$/i.exec(line)
    if (n) {
      name = n[1].trim() || name
      continue
    }
    const m = /^\s*(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})\s*(.*)$/.exec(line)
    if (!m) continue
    const hex = toHex(+m[1], +m[2], +m[3])
    const label = m[4].trim()
    // Untitled is what GIMP writes for a colour with no name.
    colors.push(label && label !== 'Untitled' ? { hex, name: label.slice(0, 60) } : { hex })
  }
  return [group(name, colors)]
}

/** One group as a GIMP and Krita palette. */
export function writeGpl(g: SwatchGroup): Uint8Array {
  const rows = g.colors.map((c) => {
    const [r, gg, b] = rgbOf(c.hex)
    return `${String(r).padStart(3)} ${String(gg).padStart(3)} ${String(b).padStart(3)}\t${c.name ?? c.hex.toUpperCase()}`
  })
  return new TextEncoder().encode(`GIMP Palette\nName: ${g.name.replace(/[\r\n]/g, ' ')}\nColumns: 0\n#\n${rows.join('\n')}\n`)
}

// ---------------------------------------------------------------- any

/** The groups in a swatch file, from its contents (the extension is only a fallback for the name). */
export function readSwatchFile(name: string, data: Uint8Array): SwatchGroup[] {
  const base = name.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '')
  const d = new DataView(data.buffer, data.byteOffset, data.byteLength)
  if (data.length >= 12 && d.getUint32(0) === 0x41534546) return readAse(d, base)
  const head = new TextDecoder().decode(data.subarray(0, 16))
  if (/^\uFEFF?GIMP Palette/i.test(head)) return readGpl(new TextDecoder().decode(data), base)
  if (data.length >= 4 && (d.getUint16(0) === 1 || d.getUint16(0) === 2)) return readAco(d, base)
  throw new Error('unknown swatch file')
}
