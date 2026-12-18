import type { LinkedFile, PlacedLayer } from 'ag-psd'
import { createCanvas } from '../doc/document'
import type { LayerSource, XForm } from '../doc/types'
import { decompose, gridXf, matrixFromCorners, xfMatrix, PSD_FILE_TYPE, rasterSource, sniffFile, svgSource } from '../editor/layerSource'
import { decodeImage, extOf } from './files'
import { isPdf, isPostScript, pdfSource, type PdfOptions } from './pdfLogo'

// Logos as files: what a placed file becomes (its original, kept for lossless transforms),
// and what a PSD smart object holds.

/** Reads a logo file (SVG, PDF, AI, PNG, JPEG, WebP, GIF, BMP, TGA, PSD or PSB) as a placed original. */
export async function sourceFromFile(fileName: string, data: Uint8Array, opts: { pdf?: PdfOptions } = {}): Promise<LayerSource> {
  const kind = sniffFile(data)
  if (kind === 'svg' || (!kind && extOf(fileName) === 'svg')) return svgSource(new TextDecoder().decode(data), fileName)
  const ext = extOf(fileName)
  if (kind === 'pdf' || ((ext === 'pdf' || ext === 'ai') && isPdf(data))) {
    try {
      return await pdfSource(data, fileName, opts.pdf)
    } catch (err) {
      if ((err as Error).message === 'no pdf content') throw new Error('the file was saved without PDF content')
      throw err
    }
  }
  if (!kind && (ext === 'ai' || ext === 'pdf')) {
    throw new Error(isPostScript(data) ? 'the file was saved without PDF content' : 'the file is not a PDF')
  }
  if (kind === 'psd' || kind === 'psb') {
    const { importPsd } = await import('./psdImport')
    const { Compositor } = await import('../doc/compositor')
    const sub = await importPsd(data, fileName)
    const c = createCanvas(sub.width, sub.height)
    new Compositor(sub).renderLivery(c)
    return rasterSource(c, fileName, true, data)
  }
  const c = await decodeImage(kind ? `x.${kind}` : fileName, data)
  // PNG and JPEG go into a PSD as they are; other formats are written there as PNG.
  return rasterSource(c, fileName, true, kind === 'png' || kind === 'jpeg' ? data : undefined)
}

/** The originals read from a PSD's embedded files, by page and box shape. */
const readFiles = new WeakMap<Uint8Array, Map<string, Promise<LayerSource>>>()

/**
 * The original of a Photoshop smart object, when its file is one this app can draw (PNG,
 * JPEG, SVG, PSD, PSB...) and its placement is a plain affine one (no warp, perspective or
 * smart filters). Null otherwise: the layer then keeps Photoshop's pixels as they are.
 */
export async function placedSource(pl: PlacedLayer, files: LinkedFile[] | undefined, saved?: { pin: [number, number][]; xf: XForm }): Promise<LayerSource | null> {
  if (!files?.length || pl.external) return null
  if (pl.warp && pl.warp.style && pl.warp.style !== 'none' && !isIdentityWarp(pl.warp, pl.width, pl.height)) return null
  if (pl.filter && pl.filter.enabled !== false && pl.filter.list?.length) return null
  // A perspective distort (Photoshop's, or a corner pin saved here) is read as a corner pin.
  const quad = pl.nonAffineTransform?.length === 8 ? pl.nonAffineTransform : pl.transform
  const f = files.find((x) => x.id === pl.placed) ?? files.find((x) => x.id === pl.id)
  if (!f?.data?.length || !sniffFile(f.data)) return null
  const w0 = pl.width
  const h0 = pl.height
  const m0 = w0 && h0 ? matrixFromCorners(pl.transform, w0, h0) : null
  // A PDF's picture is drawn at about the size the smart object is shown.
  const pdf: PdfOptions = {
    page: pl.pageNumber,
    aspect: w0 && h0 ? w0 / h0 : undefined,
    long: m0 && w0 && h0 ? Math.ceil(Math.max(Math.hypot(m0.a, m0.b), Math.hypot(m0.c, m0.d)) * Math.max(w0, h0) * 1.25) : undefined
  }
  // Copies of a logo embed one file: they share one original, as copies made here do.
  let byKey = readFiles.get(f.data)
  if (!byKey) readFiles.set(f.data, (byKey = new Map()))
  const key = `${pl.pageNumber ?? 1}:${pdf.aspect?.toFixed(4) ?? ''}`
  let read = byKey.get(key)
  if (!read) byKey.set(key, (read = sourceFromFile(f.name || 'Smart Object', f.data, { pdf })))
  const src = await read
  const w = w0 || src.width
  const h = h0 || src.height
  const m = matrixFromCorners(quad, w, h)
  if (m) return { ...src, width: w, height: h, xf: decompose(m, w, h), uid: f.id, placed: true }
  const pinned = pinFromQuad(quad, w, h, saved)
  if (!pinned) return null
  return { ...src, width: w, height: h, xf: pinned.xf, pin: pinned.pin, uid: f.id, placed: true }
}

/**
 * The placement and corner pin that put a w x h box on four corners. The pin saved with the
 * file is used when its corners still match (the box keeps the placement it had); otherwise the
 * box is the parallelogram on the top-left, top-right and bottom-left corners.
 */
export function pinFromQuad(q: number[], w: number, h: number, saved?: { pin: [number, number][]; xf: XForm }): { xf: XForm; pin: [number, number][] } | null {
  if (q.length < 8 || !(w > 0) || !(h > 0)) return null
  if (saved?.pin?.length === 4) {
    // The same grid placement the pin was drawn and written with.
    const sm = xfMatrix(gridXf(saved.xf, w, h), w, h)
    const tol = 0.05 + 1e-4 * Math.max(w, h)
    const fits = saved.pin.every(([u, v], k) => {
      const p = sm.transformPoint(new DOMPoint(u * w, v * h))
      return Math.abs(p.x - q[k * 2]) < tol && Math.abs(p.y - q[k * 2 + 1]) < tol
    })
    if (fits) return { xf: { ...saved.xf }, pin: saved.pin.map((p) => [p[0], p[1]]) }
  }
  const [x0, y0, x1, y1, , , x3, y3] = q
  const m = new DOMMatrix([(x1 - x0) / w, (y1 - y0) / w, (x3 - x0) / h, (y3 - y0) / h, x0, y0])
  if (!m.is2D || Math.abs(m.a * m.d - m.b * m.c) < 1e-9) return null
  const inv = m.inverse()
  const pin: [number, number][] = [0, 1, 2, 3].map((k) => {
    const p = inv.transformPoint(new DOMPoint(q[k * 2], q[k * 2 + 1]))
    return [p.x / w, p.y / h]
  })
  return { xf: decompose(m, w, h), pin }
}

/**
 * A custom warp whose mesh is the plain 4 x 4 grid over the image: what ag-psd writes when a
 * smart object has no warp. It changes nothing.
 */
function isIdentityWarp(warp: NonNullable<PlacedLayer['warp']>, w: number | undefined, h: number | undefined): boolean {
  if (warp.style !== 'custom' || (warp.perspective ?? 0) !== 0 || (warp.perspectiveOther ?? 0) !== 0) return false
  const b = warp.bounds
  const x0 = b?.left?.value ?? 0
  const y0 = b?.top?.value ?? 0
  const bw = (b?.right?.value ?? w ?? 0) - x0
  const bh = (b?.bottom?.value ?? h ?? 0) - y0
  const pts = warp.customEnvelopeWarp?.meshPoints
  if (!pts || pts.length !== 16 || !(bw > 0) || !(bh > 0)) return false
  if (warp.customEnvelopeWarp?.quiltSliceX?.length || warp.customEnvelopeWarp?.quiltSliceY?.length) return false
  const tol = Math.max(bw, bh) * 1e-6 + 1e-6
  return pts.every((p, i) => Math.abs(p.x - (x0 + (bw * (i % 4)) / 3)) <= tol && Math.abs(p.y - (y0 + (bh * Math.floor(i / 4)) / 3)) <= tol)
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

/** The file a smart object embeds for a source, and Photoshop's type code for it. */
export function sourceFileData(s: LayerSource): { data: Uint8Array; type: string } {
  if (s.kind === 'svg') return { data: s.data ?? new TextEncoder().encode(s.svg ?? ''), type: PSD_FILE_TYPE.svg! }
  if (s.kind === 'pdf' && s.data) return { data: s.data, type: PSD_FILE_TYPE.pdf! }
  const kind = s.data ? sniffFile(s.data) : null
  if (s.data && kind && PSD_FILE_TYPE[kind]) return { data: s.data, type: PSD_FILE_TYPE[kind]! }
  // No file to embed (a paste, a WebP...): the original's pixels as PNG.
  let c = s.image as HTMLCanvasElement
  if (!(c instanceof HTMLCanvasElement)) {
    c = createCanvas(s.image.width, s.image.height)
    c.getContext('2d')!.drawImage(s.image, 0, 0)
  }
  const data = base64ToBytes(c.toDataURL('image/png').split(',')[1] ?? '')
  return { data, type: PSD_FILE_TYPE.png! }
}
