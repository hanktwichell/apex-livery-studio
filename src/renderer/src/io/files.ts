import { LiveryDocument, createCanvas, ctx2d, makeGroup, makePixelLayer } from '../doc/document'
import { REGION_COLORS, type Layer } from '../doc/types'
import { importPsd, guessGame } from './psdImport'
import { readTga, writeTga, type RGBAImage } from './tga'

// Opening files as documents or layers, and encoding exports.

export const IMAGE_EXTS = ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif', 'tga']
/** Files placed as logo layers (dropped on an open document, or File > Place). */
export const LOGO_EXTS = ['svg', 'pdf', 'ai', ...IMAGE_EXTS, 'psd', 'psb']
export const DOC_EXTS = ['psd', 'psb', 'svg', 'pdf', 'ai', ...IMAGE_EXTS]
export const MODEL_EXTS = ['glb', 'gltf', 'obj', 'fbx']

export function extOf(path: string): string {
  return (path.split('.').pop() ?? '').toLowerCase()
}

export function baseName(path: string): string {
  const name = path.split(/[\\/]/).pop() ?? path
  const i = name.lastIndexOf('.')
  return i > 0 ? name.slice(0, i) : name
}

export function dirName(path: string): string {
  const i = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return i >= 0 ? path.slice(0, i) : ''
}

export function joinPath(dir: string, name: string): string {
  if (!dir) return name
  const sep = dir.includes('\\') && !dir.includes('/') ? '\\' : '/'
  return dir.endsWith('/') || dir.endsWith('\\') ? dir + name : dir + sep + name
}

function rgbaToCanvas(img: RGBAImage): HTMLCanvasElement {
  const c = createCanvas(img.width, img.height)
  const data = new ImageData(new Uint8ClampedArray(img.data), img.width, img.height)
  ctx2d(c).putImageData(data, 0, 0)
  return c
}

/** Decodes an image file (TGA or anything the browser reads) into a canvas. */
export async function decodeImage(path: string, data: Uint8Array): Promise<HTMLCanvasElement> {
  if (extOf(path) === 'tga') return rgbaToCanvas(readTga(data))
  const blob = new Blob([data as BlobPart])
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
  const c = createCanvas(bmp.width, bmp.height)
  ctx2d(c).drawImage(bmp, 0, 0)
  bmp.close()
  return c
}

/** The region map file that goes with a livery TGA, if there is one next to it. */
export async function findRegionFile(path: string): Promise<string | null> {
  const dir = dirName(path)
  const base = baseName(path)
  const ext = extOf(path)
  for (const suffix of ['_region', '_Region', '_REGION']) {
    const p = joinPath(dir, `${base}${suffix}.${ext}`)
    if (await window.api.exists(p)) return p
  }
  return null
}

export async function openDocument(path: string, data: Uint8Array): Promise<LiveryDocument> {
  const ext = extOf(path)
  const name = baseName(path)
  if (ext === 'psd' || ext === 'psb') {
    const doc = await importPsd(data, name)
    doc.path = path
    return doc
  }
  const canvas = await decodeImage(path, data)
  const doc = new LiveryDocument(canvas.width, canvas.height, name)
  const children: Layer[] = [makePixelLayer(name, canvas)]
  if (!/_region$/i.test(name)) {
    const regionPath = await findRegionFile(path)
    if (regionPath) {
      const r = await window.api.readFile(regionPath)
      const rc = await decodeImage(regionPath, r.data)
      const g = makeGroup('Region', [makePixelLayer(baseName(regionPath), rc)])
      g.role = 'region'
      g.visible = false
      g.open = false
      children.push(g)
    }
  }
  doc.root.children = children
  doc.path = null
  doc.game = guessGame(doc)
  doc.dirty = false
  return doc
}

export function canvasRgba(c: HTMLCanvasElement): RGBAImage {
  const d = ctx2d(c, true).getImageData(0, 0, c.width, c.height)
  return { width: c.width, height: c.height, data: d.data }
}

export function scaledCanvas(src: HTMLCanvasElement, w: number, h: number): HTMLCanvasElement {
  if (src.width === w && src.height === h) return src
  const c = createCanvas(w, h)
  const g = ctx2d(c)
  g.imageSmoothingEnabled = true
  g.imageSmoothingQuality = 'high'
  g.drawImage(src, 0, 0, w, h)
  return c
}

/** Snaps every pixel of a region map to the nearest of LMU's five region colours. */
export function quantizeRegion(img: RGBAImage): RGBAImage {
  const d = img.data
  const cols = REGION_COLORS.map((c) => c.rgb)
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i]
    const g = d[i + 1]
    const b = d[i + 2]
    let best = 0
    let bestD = Infinity
    for (let k = 0; k < cols.length; k++) {
      const c = cols[k]
      const dd = (r - c[0]) ** 2 + (g - c[1]) ** 2 + (b - c[2]) ** 2
      if (dd < bestD) {
        bestD = dd
        best = k
      }
    }
    d[i] = cols[best][0]
    d[i + 1] = cols[best][1]
    d[i + 2] = cols[best][2]
    d[i + 3] = 255
  }
  return img
}

export type ImageFormat = 'tga' | 'png' | 'jpg' | 'webp'

export async function encodeCanvas(c: HTMLCanvasElement, format: ImageFormat, quality = 0.95, opaque = true): Promise<Uint8Array> {
  if (format === 'tga') return writeTga(canvasRgba(c), { bits: 32, opaque })
  let src = c
  if (format === 'jpg') {
    // JPEG has no alpha: flatten on white like Photoshop does.
    src = createCanvas(c.width, c.height)
    const g = ctx2d(src)
    g.fillStyle = '#fff'
    g.fillRect(0, 0, c.width, c.height)
    g.drawImage(c, 0, 0)
  }
  const type = format === 'png' ? 'image/png' : format === 'jpg' ? 'image/jpeg' : 'image/webp'
  const blob = await new Promise<Blob>((resolve, reject) => src.toBlob((b) => (b ? resolve(b) : reject(new Error('Encoding failed'))), type, quality))
  return new Uint8Array(await blob.arrayBuffer())
}
