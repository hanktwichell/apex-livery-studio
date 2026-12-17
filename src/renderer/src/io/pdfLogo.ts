import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { createCanvas } from '../doc/document'
import type { LayerSource } from '../doc/types'
import { forgetMips } from '../editor/layerSource'

// PDF and Illustrator logos. An .ai file saved with PDF content is a PDF. The file is kept as
// the logo's original, and its first page is drawn with pdf.js into a picture held by the
// source (`image`), at about the document's size. Placements up to that size come from it
// like a raster original; a placement bigger than it renders the page again from the vectors,
// into the same picture, so every copy of the logo and every undo step gets the sharper one.

/**
 * The file a picture was drawn from, the page, and the part of the page it shows in points
 * (1/72 inch) from the page's top-left corner: the whole page, or the drawing's bounds.
 */
interface Held {
  data: Uint8Array
  page: number
  box: { x: number; y: number; w: number; h: number }
  pending?: Promise<boolean>
}
const held = new WeakMap<object, Held>()

/** The picture a placed PDF's long side starts at when nothing else is known. */
export const PDF_LONG = 4096
/** The most pixels a picture's long side gets. */
const MAX_SIDE = 16384

export function isPdf(d: Uint8Array): boolean {
  // The header may follow a few bytes of junk; PDF readers look in the first 1024.
  const head = new TextDecoder('latin1').decode(d.subarray(0, Math.min(d.length, 1024)))
  return head.includes('%PDF-')
}

/** An Illustrator file from before Illustrator 9, or one saved without PDF content. */
export function isPostScript(d: Uint8Array): boolean {
  return new TextDecoder('latin1').decode(d.subarray(0, Math.min(d.length, 32))).startsWith('%!PS-Adobe')
}

let lib: Promise<typeof import('pdfjs-dist')> | null = null
function pdfjs(): Promise<typeof import('pdfjs-dist')> {
  lib ??= import('pdfjs-dist').then((m) => {
    m.GlobalWorkerOptions.workerSrc = workerUrl
    return m
  })
  return lib
}

async function openPdf(data: Uint8Array): Promise<PDFDocumentProxy> {
  const m = await pdfjs()
  // pdf.js hands the buffer to its worker, so it gets a copy.
  return m.getDocument({ data: data.slice(), stopAtErrors: false }).promise
}

async function renderPage(page: PDFPageProxy, scale: number, box: Held['box']): Promise<HTMLCanvasElement> {
  const m = await pdfjs()
  const vp = page.getViewport({ scale, offsetX: -box.x * scale, offsetY: -box.y * scale })
  const c = createCanvas(Math.max(1, Math.round(box.w * scale)), Math.max(1, Math.round(box.h * scale)))
  // pdf.js asks for an opaque context, which a canvas only gets if it has none yet.
  c.getContext('2d')
  await page.render({ canvas: c, viewport: vp, background: 'rgba(0,0,0,0)', annotationMode: m.AnnotationMode.DISABLE }).promise
  return c
}

/** The bounds of what is drawn on a page, in points, or null for an empty page. */
async function drawingBounds(page: PDFPageProxy, w: number, h: number): Promise<Held['box'] | null> {
  const k = 4096 / Math.max(w, h)
  const c = await renderPage(page, k, { x: 0, y: 0, w, h })
  const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
  let x0 = c.width
  let y0 = c.height
  let x1 = -1
  let y1 = -1
  for (let y = 0; y < c.height; y++) {
    for (let x = 0; x < c.width; x++) {
      if (d[(y * c.width + x) * 4 + 3] === 0) continue
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
    }
  }
  if (x1 < 0) return null
  return { x: x0 / k, y: y0 / k, w: (x1 + 1 - x0) / k, h: (y1 + 1 - y0) / k }
}

export interface PdfOptions {
  /** Pixels on the picture's long side, or a function of the page's size in points. */
  long?: number | ((w: number, h: number) => number)
  /** The page to place (from 1). */
  page?: number
  /**
   * The width over height of the box the file fills (a Photoshop smart object's). Photoshop
   * may crop a placed PDF to its drawing's bounds: when those match the box better than the
   * whole page does, the picture shows them.
   */
  aspect?: number
}

/** A PDF or .ai file as a placed logo. */
export async function pdfSource(data: Uint8Array, fileName: string, opts: PdfOptions = {}): Promise<LayerSource> {
  const doc = await openPdf(data)
  try {
    const pageNo = Math.min(Math.max(1, opts.page ?? 1), doc.numPages)
    const page = await doc.getPage(pageNo)
    const vp = page.getViewport({ scale: 1 })
    const pw = vp.width
    const ph = vp.height
    if (!(pw > 0) || !(ph > 0)) throw new Error('empty page')
    if (/\.ai$/i.test(fileName)) {
      // Illustrator writes a page that says so when a file has no PDF content.
      const text = await page.getTextContent()
      const words = text.items.map((i) => ('str' in i ? i.str : '')).join(' ')
      if (/saved without PDF Content/i.test(words)) throw new Error('no pdf content')
    }
    let box = { x: 0, y: 0, w: pw, h: ph }
    const a = opts.aspect
    if (a && a > 0 && Math.abs(Math.log(pw / ph / a)) > 0.01) {
      const b = await drawingBounds(page, pw, ph)
      if (b && Math.abs(Math.log(b.w / b.h / a)) < Math.abs(Math.log(pw / ph / a))) box = b
    }
    const want = typeof opts.long === 'function' ? opts.long(box.w, box.h) : (opts.long ?? PDF_LONG)
    const scale = Math.min(Math.max(want, 64), MAX_SIDE) / Math.max(box.w, box.h)
    const image = await renderPage(page, scale, box)
    held.set(image, { data, page: pageNo, box })
    return {
      kind: 'pdf',
      image,
      width: box.w,
      height: box.h,
      data,
      fileName,
      placed: true,
      xf: { tx: box.w / 2, ty: box.h / 2, sx: 1, sy: 1, rot: 0, skew: 0 }
    }
  } finally {
    void doc.loadingTask.destroy()
  }
}

/** Pixels per unit of the source's own size that its picture holds. */
export function pdfScale(s: LayerSource): number {
  return s.image.width / s.width
}

/**
 * Renders the page again at `pxPerUnit` (a little more, up to `maxLong` pixels on the long
 * side) when the picture holds fewer. Resolves true once the picture is sharper.
 */
export function sharpenPdf(s: LayerSource, pxPerUnit: number, maxLong: number): Promise<boolean> {
  const h = held.get(s.image)
  if (!h || s.kind !== 'pdf') return Promise.resolve(false)
  if (h.pending) return h.pending
  const cap = Math.min(maxLong, MAX_SIDE) / Math.max(s.width, s.height)
  const want = Math.min(pxPerUnit * 1.25, cap)
  if (want <= pdfScale(s) * 1.01) return Promise.resolve(false)
  const image = s.image as HTMLCanvasElement
  h.pending = (async () => {
    const doc = await openPdf(h.data)
    try {
      // A smart object from Photoshop may give the file a size of its own: convert to points.
      const c = await renderPage(await doc.getPage(h.page), (want * s.width) / h.box.w, h.box)
      image.width = c.width
      image.height = c.height
      image.getContext('2d')!.drawImage(c, 0, 0)
      forgetMips(image)
      return true
    } finally {
      void doc.loadingTask.destroy()
    }
  })()
    .catch(() => false)
    .finally(() => {
      h.pending = undefined
    })
  return h.pending
}
