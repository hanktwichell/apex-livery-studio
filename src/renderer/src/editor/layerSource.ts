import { createCanvas, ctx2d } from '../doc/document'
import type { LayerSource, XForm, Rect } from '../doc/types'
import { isUnpinned, pinSourceSize, pinnedCorners, warpPixels, type Quad } from './cornerPin'

// Lossless transforms. A placed logo (or any layer once it has been scaled or rotated) keeps
// its original pixels, or its SVG, and where that original sits: center, scale, rotation and
// skew. The layer's pixels are always rendered from the original onto the document's pixel
// grid, so turning a logo 10° twenty times gives the same pixels as turning it 200° once, and
// scaling it down and back up brings back every detail.

// Matrices are built from their six numbers: Chromium's DOMMatrix translate(), scale() and
// rotate() round to 32-bit floats (0.37 comes back as 0.3700000047683716), which would leave
// a logo scaled down and back up a hair off 100% and a pixel bigger. The constructor,
// multiply(), inverse() and transformPoint() keep 64-bit doubles.

export function affine(a: number, b: number, c: number, d: number, e: number, f: number): DOMMatrix {
  return new DOMMatrix([a, b, c, d, e, f])
}

export function translation(x: number, y: number): DOMMatrix {
  return affine(1, 0, 0, 1, x, y)
}

export function scaling(sx: number, sy = sx): DOMMatrix {
  return affine(sx, 0, 0, sy, 0, 0)
}

/** Rotation in degrees, exact for quarter turns. */
export function rotation(deg: number): DOMMatrix {
  const n = normDeg(deg)
  if (n === 0) return affine(1, 0, 0, 1, 0, 0)
  if (n === 90) return affine(0, 1, -1, 0, 0, 0)
  if (n === 180) return affine(-1, 0, 0, -1, 0, 0)
  if (n === -90) return affine(0, -1, 1, 0, 0, 0)
  const r = (n * Math.PI) / 180
  const c = Math.cos(r)
  const s = Math.sin(r)
  return affine(c, s, -s, c, 0, 0)
}

export function skewing(deg: number): DOMMatrix {
  return affine(1, 0, deg ? Math.tan((deg * Math.PI) / 180) : 0, 1, 0, 0)
}

/** Source pixels (or SVG units) to document pixels. */
export function xfMatrix(xf: XForm, w: number, h: number): DOMMatrix {
  return translation(xf.tx, xf.ty)
    .multiply(rotation(xf.rot))
    .multiply(skewing(xf.skew))
    .multiply(scaling(xf.sx, xf.sy))
    .multiply(translation(-w / 2, -h / 2))
}

export function sourceMatrix(s: LayerSource): DOMMatrix {
  return xfMatrix(gridXf(s.xf, s.width, s.height), s.width, s.height)
}

/**
 * The placement as drawn. A box square to the grid gets its edges on pixel edges: a box of
 * whole pixels is moved by up to half a pixel (an odd-by-even logo turned 90° about its center
 * would otherwise land between pixels and blur), and with `sizes` a box of fractional size is
 * also drawn a fraction of a pixel bigger or smaller, so no edge is left half-covered. The
 * stored placement keeps the exact center and scale, so turning or scaling back and forth never
 * drifts. The PSD writer passes `sizes` false, keeping the exact size for Photoshop.
 */
export function gridXf(xf: XForm, w: number, h: number, sizes = true): XForm {
  if (xf.skew !== 0 || Math.abs(normDeg(xf.rot)) % 90 !== 0) return xf
  const quarter = Math.abs(normDeg(xf.rot)) === 90
  const bw = Math.abs(quarter ? xf.sy * h : xf.sx * w)
  const bh = Math.abs(quarter ? xf.sx * w : xf.sy * h)
  const whole = (v: number): boolean => Math.abs(v - Math.round(v)) < 1e-6
  // The box's size and center along one axis, as drawn.
  const snap = (size: number, c: number): [number, number] => {
    const e = c - size / 2
    if (whole(size)) return [size, whole(e) ? c : Math.round(e) + size / 2]
    if (!sizes || size < 1) return [size, c]
    const a = Math.round(e)
    let b = Math.round(c + size / 2)
    if (b <= a) b = a + 1
    return [b - a, (a + b) / 2]
  }
  const [nw, cx] = snap(bw, xf.tx)
  const [nh, cy] = snap(bh, xf.ty)
  if (nw === bw && nh === bh && cx === xf.tx && cy === xf.ty) return xf
  const out = { ...xf, tx: cx, ty: cy }
  const sign = (v: number): number => (v < 0 ? -1 : 1)
  if (nw !== bw) {
    if (quarter) out.sy = (sign(xf.sy) * nw) / h
    else out.sx = (sign(xf.sx) * nw) / w
  }
  if (nh !== bh) {
    if (quarter) out.sx = (sign(xf.sx) * nh) / w
    else out.sy = (sign(xf.sy) * nh) / h
  }
  return out
}

/** Snaps values that rounding errors moved a hair off a round number. */
function tidy(v: number, step: number, eps: number): number {
  const r = Math.round(v / step) * step
  return Math.abs(v - r) < eps ? r : v
}

export function tidyXf(xf: XForm): XForm {
  return {
    tx: tidy(xf.tx, 0.5, 1e-6),
    ty: tidy(xf.ty, 0.5, 1e-6),
    sx: tidy(xf.sx, 0.0001, 1e-9),
    sy: tidy(xf.sy, 0.0001, 1e-9),
    rot: tidy(normDeg(xf.rot), 0.001, 1e-7),
    skew: tidy(xf.skew, 0.001, 1e-7)
  }
}

/** Angle in (-180, 180]. */
export function normDeg(a: number): number {
  let r = a % 360
  if (r > 180) r -= 360
  if (r <= -180) r += 360
  return r
}

/** Splits an affine matrix (source to document) into center, rotation, skew and scale. */
export function decompose(m: DOMMatrix, w: number, h: number): XForm {
  const { a, b, c, d } = m
  const sx = Math.hypot(a, b) || 1e-6
  const th = Math.atan2(b, a)
  const cos = Math.cos(th)
  const sin = Math.sin(th)
  const sy = -c * sin + d * cos
  const skewT = (c * cos + d * sin) / (sy || 1e-6)
  const center = m.transformPoint(new DOMPoint(w / 2, h / 2))
  return tidyXf({ tx: center.x, ty: center.y, sx, sy, rot: (th * 180) / Math.PI, skew: (Math.atan(skewT) * 180) / Math.PI })
}

export function corners(xf: XForm, w: number, h: number): [number, number][] {
  const m = xfMatrix(xf, w, h)
  return (
    [
      [0, 0],
      [w, 0],
      [w, h],
      [0, h]
    ] as [number, number][]
  ).map(([x, y]) => {
    const p = m.transformPoint(new DOMPoint(x, y))
    return [p.x, p.y]
  })
}

export function cornersBounds(cs: [number, number][]): Rect {
  const xs = cs.map((c) => c[0])
  const ys = cs.map((c) => c[1])
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
}

/** Halved copies of a raster original, so strong downscaling averages pixels instead of skipping them. */
const mipCache = new WeakMap<object, HTMLCanvasElement[]>()

/** After a picture is drawn again in place (a PDF's, at a larger size). */
export function forgetMips(img: object): void {
  mipCache.delete(img)
}

function mips(img: HTMLCanvasElement | HTMLImageElement, w: number, h: number): HTMLCanvasElement[] {
  let list = mipCache.get(img)
  if (!list) {
    list = []
    mipCache.set(img, list)
  }
  let prev: CanvasImageSource = list[list.length - 1] ?? img
  let pw = list.length ? list[list.length - 1].width : w
  let ph = list.length ? list[list.length - 1].height : h
  while (pw > 8 && ph > 8 && list.length < 10) {
    const c = createCanvas(Math.max(1, Math.round(pw / 2)), Math.max(1, Math.round(ph / 2)))
    const g = ctx2d(c)
    g.imageSmoothingEnabled = true
    g.imageSmoothingQuality = 'high'
    g.drawImage(prev, 0, 0, c.width, c.height)
    list.push(c)
    prev = c
    pw = c.width
    ph = c.height
  }
  return list
}

export function naturalSize(img: HTMLCanvasElement | HTMLImageElement): { w: number; h: number } {
  if (img instanceof HTMLImageElement) return { w: img.naturalWidth || img.width, h: img.naturalHeight || img.height }
  return { w: img.width, h: img.height }
}

/** The largest canvas side the renderer makes; anything beyond is outside any sane document. */
const MAX_SIDE = 16384

export interface Rendered {
  canvas: HTMLCanvasElement
  x: number
  y: number
  /** The render was cut to the area around the document; render again after moving it far. */
  clipped: boolean
}

/**
 * Renders a source onto the pixel grid. `clip` is the document rectangle: output is limited to
 * the document plus a margin of its own size on every side.
 */
export function renderSource(s: LayerSource, clip?: Rect, placed: XForm = s.xf): Rendered {
  const xf = gridXf(placed, s.width, s.height)
  const m = xfMatrix(xf, s.width, s.height)
  const pinQuad = sourcePinQuad(s, m)
  const b = cornersBounds(pinQuad ?? corners(xf, s.width, s.height))
  let x0 = Math.floor(b.x + 1e-6)
  let y0 = Math.floor(b.y + 1e-6)
  let x1 = Math.ceil(b.x + b.w - 1e-6)
  let y1 = Math.ceil(b.y + b.h - 1e-6)
  let clipped = false
  if (clip) {
    const cx0 = clip.x - clip.w
    const cy0 = clip.y - clip.h
    const cx1 = clip.x + clip.w * 2
    const cy1 = clip.y + clip.h * 2
    if (x0 < cx0 || y0 < cy0 || x1 > cx1 || y1 > cy1) clipped = true
    x0 = Math.max(x0, cx0)
    y0 = Math.max(y0, cy0)
    x1 = Math.min(x1, cx1)
    y1 = Math.min(y1, cy1)
  }
  if (x1 - x0 > MAX_SIDE) {
    x1 = x0 + MAX_SIDE
    clipped = true
  }
  if (y1 - y0 > MAX_SIDE) {
    y1 = y0 + MAX_SIDE
    clipped = true
  }
  const c = createCanvas(Math.max(1, x1 - x0), Math.max(1, y1 - y0))
  if (x1 <= x0 || y1 <= y0) return { canvas: c, x: x0, y: y0, clipped }
  const g = ctx2d(c)
  g.imageSmoothingEnabled = true
  g.imageSmoothingQuality = 'high'
  const toCanvas = translation(-x0, -y0).multiply(m)
  if (pinQuad) {
    // Drawn from the original at about its final size, then warped pixel by pixel.
    const nat = s.kind === 'svg' ? undefined : naturalSize(s.image)
    const size = pinSourceSize(pinQuad, s.width, s.height, nat)
    let img: CanvasImageSource = s.image
    if (nat && (size.w < nat.w / 2 || size.h < nat.h / 2)) {
      const list = mips(s.image, nat.w, nat.h)
      const level = Math.min(Math.floor(Math.log2(Math.min(nat.w / size.w, nat.h / size.h))), list.length)
      if (level > 0) img = list[level - 1]
    }
    const sc = createCanvas(size.w, size.h)
    // Read back on the CPU: a GPU canvas makes the first read slow.
    const sg = ctx2d(sc, true)
    sg.imageSmoothingEnabled = true
    sg.imageSmoothingQuality = 'high'
    sg.drawImage(img, 0, 0, size.w, size.h)
    const sd = sg.getImageData(0, 0, size.w, size.h)
    const out = g.createImageData(c.width, c.height)
    warpPixels(sd.data, size.w, size.h, pinQuad, out.data, c.width, c.height, x0, y0)
    g.putImageData(out, 0, 0)
    return { canvas: c, x: x0, y: y0, clipped }
  }
  if (s.kind === 'svg') {
    // Chromium draws an SVG image as vectors under any transform: sharp at every size.
    g.setTransform(toCanvas)
    g.drawImage(s.image, 0, 0, s.width, s.height)
    return { canvas: c, x: x0, y: y0, clipped }
  }
  // Raster: draw from the halved copy closest above the final size, so shrinking averages.
  // The image may hold more or fewer pixels than the box it fills (a smart object's size).
  const nw = naturalSize(s.image)
  let img: CanvasImageSource = s.image
  let iw = nw.w
  let ih = nw.h
  const scale = Math.min(Math.hypot(m.a, m.b) * (s.width / iw), Math.hypot(m.c, m.d) * (s.height / ih))
  if (scale < 0.5) {
    const list = mips(s.image, iw, ih)
    let level = Math.floor(Math.log2(1 / scale))
    level = Math.min(level, list.length)
    if (level > 0) {
      const mip = list[level - 1]
      img = mip
      iw = mip.width
      ih = mip.height
    }
  }
  g.setTransform(toCanvas.multiply(scaling(s.width / iw, s.height / ih)))
  // An unrotated, unscaled original on whole pixels is copied exactly.
  g.drawImage(img, 0, 0)
  return { canvas: c, x: x0, y: y0, clipped }
}

/** The pinned corners in document space, or null when the source has no corner pin (decals never do). */
export function sourcePinQuad(s: LayerSource, m: DOMMatrix): Quad | null {
  if (!s.pin || s.decal || isUnpinned(s.pin as Quad)) return null
  return pinnedCorners(s.pin as Quad, s.width, s.height, (x, y) => {
    const p = m.transformPoint(new DOMPoint(x, y))
    return [p.x, p.y]
  })
}

/** True when the transform is the original at 100%, unrotated, on whole pixels. */
export function isIdentityPlacement(s: LayerSource, placed: XForm = s.xf): boolean {
  if (s.pin && !isUnpinned(s.pin as Quad)) return false
  const xf = gridXf(placed, s.width, s.height)
  return xf.sx === 1 && xf.sy === 1 && xf.rot === 0 && xf.skew === 0 && Number.isInteger(xf.tx - s.width / 2) && Number.isInteger(xf.ty - s.height / 2)
}

/** Scale as a percentage for the status line: one number when uniform. */
export function describeXf(s: LayerSource): string {
  const px = Math.abs(s.xf.sx) * 100
  const py = Math.abs(s.xf.sy) * 100
  const sc = Math.abs(px - py) < 0.05 ? `${round1(px)}%` : `${round1(px)}% x ${round1(py)}%`
  const parts = [sc]
  if (s.xf.rot) parts.push(`${round1(s.xf.rot)}°`)
  if (s.xf.skew) parts.push(`skew ${round1(s.xf.skew)}°`)
  if (s.xf.sx < 0) parts.push('flipped')
  if (s.xf.sy < 0) parts.push('flipped vertically')
  return parts.join(', ')
}

function round1(v: number): number {
  return Math.round(v * 10) / 10
}

// ---------------------------------------------------------------- SVG

const UNIT_PX: Record<string, number> = { px: 1, pt: 96 / 72, pc: 16, mm: 96 / 25.4, cm: 96 / 2.54, in: 96, '': 1 }

function parseLength(v: string | null): number | null {
  if (!v) return null
  const m = /^\s*([0-9.+-eE]+)\s*(px|pt|pc|mm|cm|in)?\s*$/.exec(v)
  if (!m) return null
  const n = parseFloat(m[1]) * UNIT_PX[m[2] ?? '']
  return Number.isFinite(n) && n > 0 ? n : null
}

export interface ParsedSvg {
  /** The SVG with scripts and event handlers removed and an explicit pixel size. */
  text: string
  width: number
  height: number
}

/** Reads an SVG's size (width/height, else its viewBox) and makes a clean copy to draw. */
export function prepareSvg(text: string): ParsedSvg {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml')
  const root = doc.documentElement
  if (!root || root.nodeName.toLowerCase() !== 'svg' || doc.getElementsByTagName('parsererror').length) throw new Error('Not a valid SVG file.')
  for (const el of Array.from(doc.getElementsByTagName('script'))) el.remove()
  for (const el of Array.from(doc.getElementsByTagName('*'))) {
    for (const a of Array.from(el.attributes)) if (/^on/i.test(a.name)) el.removeAttribute(a.name)
  }
  const vb = (root.getAttribute('viewBox') ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number)
  const hasVb = vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0
  let w = parseLength(root.getAttribute('width'))
  let h = parseLength(root.getAttribute('height'))
  if (w && !h) h = hasVb ? (w * vb[3]) / vb[2] : w
  if (h && !w) w = hasVb ? (h * vb[2]) / vb[3] : h
  if (!w || !h) {
    w = hasVb ? vb[2] : 300
    h = hasVb ? vb[3] : 150
  }
  if (!hasVb) root.setAttribute('viewBox', `0 0 ${w} ${h}`)
  root.setAttribute('width', String(w))
  root.setAttribute('height', String(h))
  if (!root.getAttribute('xmlns')) root.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  // A logo that names no aspect handling should stretch with its box.
  if (!root.getAttribute('preserveAspectRatio')) root.setAttribute('preserveAspectRatio', 'none')
  return { text: new XMLSerializer().serializeToString(doc), width: w, height: h }
}

export async function loadSvgImage(text: string): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }))
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    return img
  } catch {
    throw new Error('The SVG could not be drawn (it may use features browsers do not support).')
  } finally {
    // The decoded image keeps its picture after the URL goes.
    setTimeout(() => URL.revokeObjectURL(url), 0)
  }
}

export async function svgSource(text: string, fileName: string, xf?: XForm): Promise<LayerSource> {
  const p = prepareSvg(text)
  const image = await loadSvgImage(p.text)
  return {
    kind: 'svg',
    image,
    width: p.width,
    height: p.height,
    svg: p.text,
    data: new TextEncoder().encode(p.text),
    fileName,
    placed: true,
    xf: xf ?? { tx: p.width / 2, ty: p.height / 2, sx: 1, sy: 1, rot: 0, skew: 0 }
  }
}

export function rasterSource(canvas: HTMLCanvasElement, fileName: string, placed: boolean, data?: Uint8Array, xf?: XForm): LayerSource {
  return {
    kind: 'raster',
    image: canvas,
    width: canvas.width,
    height: canvas.height,
    data,
    fileName,
    placed,
    xf: xf ?? { tx: canvas.width / 2, ty: canvas.height / 2, sx: 1, sy: 1, rot: 0, skew: 0 }
  }
}

// ---------------------------------------------------------------- SVG colors

const NAMED: Record<string, string> = {
  black: '#000000',
  white: '#ffffff',
  red: '#ff0000',
  green: '#008000',
  blue: '#0000ff',
  yellow: '#ffff00',
  orange: '#ffa500',
  gray: '#808080',
  grey: '#808080',
  silver: '#c0c0c0',
  navy: '#000080',
  maroon: '#800000',
  purple: '#800080',
  teal: '#008080',
  lime: '#00ff00',
  aqua: '#00ffff',
  cyan: '#00ffff',
  fuchsia: '#ff00ff',
  magenta: '#ff00ff',
  olive: '#808000',
  gold: '#ffd700',
  darkred: '#8b0000',
  darkblue: '#00008b',
  darkgreen: '#006400',
  lightgray: '#d3d3d3',
  lightgrey: '#d3d3d3',
  darkgray: '#a9a9a9',
  darkgrey: '#a9a9a9'
}

/**
 * One pass finds every color: hex and rgb() values anywhere (not id references such as
 * url(#a1b2c3) or href="#abc"), and color names given to a paint property (a name followed
 * by "(" is a function such as rgb(), found by the first branch).
 */
const COLOR_TOKEN =
  /(?<!url\(\s*['"]?)(?<!href\s*=\s*['"])(#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b|rgba?\(\s*\d+(?:\.\d+)?%?\s*[ ,]\s*\d+(?:\.\d+)?%?\s*[ ,]\s*\d+(?:\.\d+)?%?(?:\s*[,/]\s*[\d.]+%?)?\s*\))|((?:fill|stroke|stop-color|flood-color|lighting-color|color)\s*(?:=\s*["']|:\s*))([a-zA-Z]+)\b(?!\s*\()/g

/** Turns one color value into #rrggbb, or null if it isn't a plain color. */
export function normColor(v: string): string | null {
  const s = v.trim().toLowerCase()
  if (NAMED[s]) return NAMED[s]
  let m = /^#([0-9a-f]{3,4})$/.exec(s)
  if (m) return '#' + m[1].slice(0, 3).split('').map((ch) => ch + ch).join('')
  m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/.exec(s)
  if (m) return '#' + m[1]
  m = /^rgba?\(\s*([\d.]+)(%?)\s*[ ,]\s*([\d.]+)(%?)\s*[ ,]\s*([\d.]+)(%?)/.exec(s)
  if (m) {
    const ch = (n: string, pct: string): number => Math.max(0, Math.min(255, Math.round(pct ? (parseFloat(n) * 255) / 100 : parseFloat(n))))
    return '#' + [ch(m[1], m[2]), ch(m[3], m[4]), ch(m[5], m[6])].map((n) => n.toString(16).padStart(2, '0')).join('')
  }
  return null
}

/** The distinct colors an SVG paints with, most used first. */
export function svgColors(text: string): string[] {
  const count = new Map<string, number>()
  for (const m of text.matchAll(COLOR_TOKEN)) {
    const n = normColor(m[1] ?? m[3])
    if (n) count.set(n, (count.get(n) ?? 0) + 1)
  }
  // Shapes with no fill at all are drawn black.
  if (!/fill\s*[=:]/i.test(text) && /<(path|rect|circle|ellipse|polygon|polyline|text)\b/i.test(text)) count.set('#000000', (count.get('#000000') ?? 0) + 1)
  return [...count.entries()].sort((a, b) => b[1] - a[1]).map((e) => e[0])
}

/** Replaces colors in an SVG in one pass: every spelling of a color (hex, short hex, rgb(), name) maps to the new one. */
export function recolorSvg(text: string, map: Record<string, string>): string {
  let out = text.replace(COLOR_TOKEN, (all, value: string | undefined, prop: string | undefined, name: string | undefined) => {
    if (value) {
      const n = normColor(value)
      return n && map[n] ? map[n] : all
    }
    const n = name ? normColor(name) : null
    return n && map[n] ? `${prop}${map[n]}` : all
  })
  // Unfilled shapes were black: give the root a fill so they change too.
  if (map['#000000'] && !/fill\s*[=:]/i.test(text)) out = out.replace(/<svg\b/i, `<svg fill="${map['#000000']}"`)
  return out
}

// ---------------------------------------------------------------- files

export type SourceFileKind = 'png' | 'jpeg' | 'gif' | 'webp' | 'bmp' | 'svg' | 'psd' | 'psb' | 'pdf'

/** What a file is, from its first bytes. */
export function sniffFile(d: Uint8Array): SourceFileKind | null {
  const b = (i: number): number => d[i] ?? -1
  if (b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47) return 'png'
  if (b(0) === 0xff && b(1) === 0xd8) return 'jpeg'
  if (b(0) === 0x47 && b(1) === 0x49 && b(2) === 0x46) return 'gif'
  if (b(0) === 0x52 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x46 && b(8) === 0x57 && b(9) === 0x45) return 'webp'
  if (b(0) === 0x42 && b(1) === 0x4d) return 'bmp'
  if (b(0) === 0x38 && b(1) === 0x42 && b(2) === 0x50 && b(3) === 0x53) return b(5) === 2 ? 'psb' : 'psd'
  if (b(0) === 0x25 && b(1) === 0x50 && b(2) === 0x44 && b(3) === 0x46) return 'pdf'
  const head = new TextDecoder().decode(d.subarray(0, Math.min(d.length, 2048))).replace(/^\uFEFF/, '')
  if (/^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(head)) return 'svg'
  return null
}

/** Photoshop's four-letter type for a smart object's embedded file. */
export const PSD_FILE_TYPE: Partial<Record<SourceFileKind, string>> = { png: 'png ', jpeg: 'JPEG', gif: 'GIFf', svg: 'SVG ', psd: '8BPS', psb: '8BPB', pdf: 'PDF ' }

/** The affine map of a w x h box onto four corners (top-left, top-right, bottom-right, bottom-left), or null if they aren't a parallelogram. */
export function matrixFromCorners(q: number[], w: number, h: number): DOMMatrix | null {
  if (q.length < 8 || !(w > 0) || !(h > 0)) return null
  const [x0, y0, x1, y1, x2, y2, x3, y3] = q
  // A parallelogram: the far corner is where the other two put it.
  const tol = 0.01 * Math.max(1, Math.hypot(x1 - x0, y1 - y0), Math.hypot(x3 - x0, y3 - y0))
  if (Math.abs(x1 + x3 - x0 - x2) > tol || Math.abs(y1 + y3 - y0 - y2) > tol) return null
  return new DOMMatrix([(x1 - x0) / w, (y1 - y0) / w, (x3 - x0) / h, (y3 - y0) / h, x0, y0])
}
