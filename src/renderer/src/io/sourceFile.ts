import type { LinkedFile, PlacedLayer } from 'ag-psd'
import { createCanvas } from '../doc/document'
import type { LayerSource } from '../doc/types'
import { decompose, matrixFromCorners, PSD_FILE_TYPE, rasterSource, sniffFile, svgSource } from '../editor/layerSource'
import { decodeImage, extOf } from './files'

// Logos as files: what a placed file becomes (its original, kept for lossless transforms),
// and what a PSD smart object holds.

/** Reads a logo file (SVG, PNG, JPEG, WebP, GIF, BMP, TGA, PSD or PSB) as a placed original. */
export async function sourceFromFile(fileName: string, data: Uint8Array): Promise<LayerSource> {
  const kind = sniffFile(data)
  if (kind === 'svg' || (!kind && extOf(fileName) === 'svg')) return svgSource(new TextDecoder().decode(data), fileName)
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

/**
 * The original of a Photoshop smart object, when its file is one this app can draw (PNG,
 * JPEG, SVG, PSD, PSB...) and its placement is a plain affine one (no warp, perspective or
 * smart filters). Null otherwise: the layer then keeps Photoshop's pixels as they are.
 */
export async function placedSource(pl: PlacedLayer, files: LinkedFile[] | undefined): Promise<LayerSource | null> {
  if (!files?.length || pl.external) return null
  if (pl.warp && pl.warp.style && pl.warp.style !== 'none' && !isIdentityWarp(pl.warp, pl.width, pl.height)) return null
  if (pl.filter && pl.filter.enabled !== false && pl.filter.list?.length) return null
  if (pl.nonAffineTransform && pl.nonAffineTransform.some((v, i) => Math.abs(v - pl.transform[i]) > 1e-3)) return null
  const f = files.find((x) => x.id === pl.placed) ?? files.find((x) => x.id === pl.id)
  if (!f?.data?.length || !sniffFile(f.data)) return null
  const src = await sourceFromFile(f.name || 'Smart Object', f.data)
  const w = pl.width || src.width
  const h = pl.height || src.height
  const m = matrixFromCorners(pl.transform, w, h)
  if (!m) return null
  return { ...src, width: w, height: h, xf: decompose(m, w, h), uid: f.id, placed: true }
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
