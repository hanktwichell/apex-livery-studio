import { LiveryDocument, createCanvas, ctx2d } from '../doc/document'
import type { Layer, LayerMask, PixelLayer, Rect } from '../doc/types'
import { crop } from './pixels'
import { affine, decompose, isIdentityPlacement, rasterSource, translation, xfMatrix } from './layerSource'
import { alphaBounds, applySnap, identityXf, renderInto, snapLayer, transformMask, type LayerSnap } from './transform'
import { renderText } from './text'
import type { Zone } from './zones'

// Changes to the whole document's size or orientation: Image Size, Canvas Size, Crop, Trim,
// and turning or mirroring the canvas. Every layer goes through one document-space matrix.
// Logos and transformed layers are rendered again from their originals, and plain pixels
// that get scaled keep theirs too, so sizing an image down and back up loses nothing.

/** What each layer looked like, and the document's size, for undo. */
export interface DocState {
  w: number
  h: number
  pixel: Map<PixelLayer, LayerSnap>
  masks: Map<Layer, LayerMask | undefined>
  zones?: Zone[]
}

function allLayers(doc: LiveryDocument): Layer[] {
  return [...doc.walk()].map((w) => w.layer)
}

export function captureDoc(doc: LiveryDocument): DocState {
  const pixel = new Map<PixelLayer, LayerSnap>()
  const masks = new Map<Layer, LayerMask | undefined>()
  for (const l of allLayers(doc)) {
    if (l.kind === 'pixel') pixel.set(l, snapLayer(l))
    else masks.set(l, l.mask)
  }
  return { w: doc.width, h: doc.height, pixel, masks, zones: doc.zones?.map((z) => ({ ...z })) }
}

export function restoreDoc(doc: LiveryDocument, s: DocState): void {
  doc.width = s.w
  doc.height = s.h
  for (const [l, snap] of s.pixel) applySnap(l, snap)
  for (const [l, m] of s.masks) l.mask = m
  doc.zones = s.zones?.map((z) => ({ ...z }))
}

/** Memory a state holds beyond the other (new canvases), for history trimming. */
export function stateBytes(s: DocState): number {
  let n = 0
  for (const v of s.pixel.values()) n += v.canvas.width * v.canvas.height * 4
  return n
}

/** Where a text layer was set before its position was rounded to whole pixels (Image Size). */
const textOrigin = new WeakMap<PixelLayer, { x: number; y: number }>()

function markEdited(l: Layer): void {
  if (l.psdExtra) l.psdExtra.__pixelsEdited = true
}

/** True when the matrix maps pixels onto pixels: quarter turns, mirrors and whole-pixel shifts. */
export function isExact(m: DOMMatrix): boolean {
  const unit = (v: number): boolean => v === 0 || v === 1 || v === -1
  return unit(m.a) && unit(m.b) && unit(m.c) && unit(m.d) && Math.abs(m.a * m.d - m.b * m.c) === 1 && Number.isInteger(m.e) && Number.isInteger(m.f)
}

/** A canvas put through an exact matrix: same pixels, turned, mirrored or shifted. */
function exactCanvas(c: HTMLCanvasElement, x: number, y: number, m: DOMMatrix): { canvas: HTMLCanvasElement; x: number; y: number } {
  const pts = [
    [x, y],
    [x + c.width, y],
    [x + c.width, y + c.height],
    [x, y + c.height]
  ].map(([px, py]) => m.transformPoint(new DOMPoint(px, py)))
  const x0 = Math.round(Math.min(...pts.map((p) => p.x)))
  const y0 = Math.round(Math.min(...pts.map((p) => p.y)))
  const x1 = Math.round(Math.max(...pts.map((p) => p.x)))
  const y1 = Math.round(Math.max(...pts.map((p) => p.y)))
  if (m.a === 1 && m.d === 1 && !m.b && !m.c) return { canvas: c, x: x0, y: y0 }
  const out = createCanvas(Math.max(1, x1 - x0), Math.max(1, y1 - y0))
  const g = ctx2d(out)
  g.imageSmoothingEnabled = false
  g.setTransform(translation(-x0, -y0).multiply(m))
  g.drawImage(c, x, y)
  return { canvas: out, x: x0, y: y0 }
}

function moveMask(l: Layer, m: DOMMatrix, doc: LiveryDocument, exact: boolean): void {
  const mask = l.mask
  if (!mask) return
  if (exact && mask.defaultColor < 128) {
    const r = exactCanvas(mask.canvas, mask.x, mask.y, m)
    l.mask = { ...mask, canvas: r.canvas, x: r.x, y: r.y }
  } else l.mask = transformMask(mask, m, doc)
}

/**
 * Puts every layer through a document-space matrix, the document becoming w x h.
 * Call with the matrix from the old document's pixels to the new one's.
 */
/** Zones through the document's matrix, as the box round their moved corners; those left outside go. */
function moveZones(zones: Zone[], m: DOMMatrix, w: number, h: number): Zone[] {
  // Kept to 1/10000 px, as text sizes are, so sizing down and back up gives the same zones.
  const r4 = (v: number): number => Math.round(v * 1e4) / 1e4
  const k = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c))
  const out: Zone[] = []
  for (const z of zones) {
    const ps = [new DOMPoint(z.x, z.y), new DOMPoint(z.x + z.w, z.y), new DOMPoint(z.x, z.y + z.h), new DOMPoint(z.x + z.w, z.y + z.h)].map((p) => m.transformPoint(p))
    const x0 = Math.max(0, r4(Math.min(...ps.map((p) => p.x))))
    const y0 = Math.max(0, r4(Math.min(...ps.map((p) => p.y))))
    const x1 = Math.min(w, r4(Math.max(...ps.map((p) => p.x))))
    const y1 = Math.min(h, r4(Math.max(...ps.map((p) => p.y))))
    if (x1 - x0 < 1 || y1 - y0 < 1) continue
    // A rule in px scales with the image.
    out.push({ ...z, x: x0, y: y0, w: r4(x1 - x0), h: r4(y1 - y0), ...(z.minHeight ? { minHeight: r4(z.minHeight * k) } : {}) })
  }
  return out
}

export function transformDocument(doc: LiveryDocument, m: DOMMatrix, w: number, h: number): void {
  const exact = isExact(m)
  const shiftOnly = exact && m.a === 1 && m.d === 1
  const uniform = !m.b && !m.c && m.a > 0 && Math.abs(m.a - m.d) < 1e-9
  doc.width = w
  doc.height = h
  if (doc.zones) doc.zones = moveZones(doc.zones, m, w, h)
  for (const l of allLayers(doc)) {
    moveMask(l, m, doc, exact)
    if (l.kind !== 'pixel') continue
    if (l.source) {
      const s = l.source
      const xf = decompose(m.multiply(xfMatrix(s.xf, s.width, s.height)), s.width, s.height)
      // A logo wrapped on the car stays where it is on the car: projected again into the new texture.
      renderInto(l, s.decal ? { ...s, xf, decal: { ...s.decal, xf } } : { ...s, xf }, doc)
      if (!s.placed && l.source && isIdentityPlacement(l.source) && !l.source.clipped) l.source = undefined
      // A text layer's source is the type as set: it stays text at the new placement.
      if (s.placed || s.decal) l.textData = undefined
      if (!s.placed) markEdited(l)
      continue
    }
    if (exact) {
      const r = exactCanvas(l.canvas, l.x, l.y, m)
      l.canvas = r.canvas
      l.x = r.x
      l.y = r.y
      if (!shiftOnly) {
        l.textData = undefined
        markEdited(l)
      }
      continue
    }
    if (l.textData && uniform) {
      // Text stays text: the type is set again at the new size.
      const k = m.a
      const t = l.textData
      // Rounded to 1/10000 so sizing down and back up sets the same type.
      const r4 = (v: number): number => Math.round(v * k * 1e4) / 1e4
      const nt = {
        ...t,
        size: r4(t.size),
        letterSpacing: r4(t.letterSpacing),
        strokeWidth: t.strokeWidth !== undefined ? r4(t.strokeWidth) : undefined,
        ...(t.outlines ? { outlines: t.outlines.map((o) => ({ ...o, width: r4(o.width) })) } : {}),
        ...(t.shadow ? { shadow: { ...t.shadow, x: r4(t.shadow.x), y: r4(t.shadow.y) } } : {})
      }
      // From the exact spot it was set at, if it hasn't moved since, so a round trip doesn't drift.
      const o = textOrigin.get(l)
      const from = o && Math.round(o.x) === l.x && Math.round(o.y) === l.y ? o : { x: l.x, y: l.y }
      const p = m.transformPoint(new DOMPoint(from.x, from.y))
      l.textData = nt
      l.canvas = renderText(nt)
      l.x = Math.round(p.x)
      l.y = Math.round(p.y)
      textOrigin.set(l, { x: p.x, y: p.y })
      continue
    }
    // Plain pixels being scaled: keep them as the layer's original, like Free Transform does.
    const b = alphaBounds(l.canvas, 0)
    if (!b) {
      const p = m.transformPoint(new DOMPoint(l.x, l.y))
      l.x = Math.round(p.x)
      l.y = Math.round(p.y)
      continue
    }
    const src = rasterSource(crop(l.canvas, b), l.name, false, undefined, identityXf(b.w, b.h, l.x + b.x, l.y + b.y))
    const xf = decompose(m.multiply(xfMatrix(src.xf, src.width, src.height)), src.width, src.height)
    renderInto(l, { ...src, xf }, doc)
    const kept = (l as PixelLayer).source
    if (kept && isIdentityPlacement(kept) && !kept.clipped) l.source = undefined
    l.textData = undefined
    markEdited(l)
  }
}

/** Cuts plain pixel layers down to the document, dropping what lies outside (as a crop does). */
export function cropToDocument(doc: LiveryDocument): void {
  for (const l of allLayers(doc)) {
    if (l.kind !== 'pixel' || l.source) continue
    const x0 = Math.max(0, l.x)
    const y0 = Math.max(0, l.y)
    const x1 = Math.min(doc.width, l.x + l.canvas.width)
    const y1 = Math.min(doc.height, l.y + l.canvas.height)
    if (x0 === l.x && y0 === l.y && x1 === l.x + l.canvas.width && y1 === l.y + l.canvas.height) continue
    if (x1 <= x0 || y1 <= y0) {
      l.canvas = createCanvas(1, 1)
      l.x = 0
      l.y = 0
    } else {
      l.canvas = crop(l.canvas, { x: x0 - l.x, y: y0 - l.y, w: x1 - x0, h: y1 - y0 })
      l.x = x0
      l.y = y0
    }
    l.textData = undefined
    markEdited(l)
  }
}

/**
 * Canvas Size and Crop grow the canvas too: a bottom pixel layer that covered the old
 * canvas (a background) is filled out with a colour, as Photoshop does with its Background.
 */
export function extendBackground(doc: LiveryDocument, oldRect: Rect, color: string | null): void {
  if (!color) return
  const bottom = doc.root.children[0]
  if (!bottom || bottom.kind !== 'pixel' || bottom.source) return
  if (bottom.x > oldRect.x || bottom.y > oldRect.y || bottom.x + bottom.canvas.width < oldRect.x + oldRect.w || bottom.y + bottom.canvas.height < oldRect.y + oldRect.h) return
  const c = createCanvas(doc.width, doc.height)
  const g = ctx2d(c)
  g.fillStyle = color
  g.fillRect(0, 0, doc.width, doc.height)
  g.clearRect(oldRect.x, oldRect.y, oldRect.w, oldRect.h)
  g.drawImage(bottom.canvas, bottom.x, bottom.y)
  ;(bottom as PixelLayer).canvas = c
  bottom.x = 0
  bottom.y = 0
  markEdited(bottom)
}

/** Matrices for turning and mirroring a w x h canvas. */
export function canvasTurn(kind: 'cw' | 'ccw' | '180' | 'flip-h' | 'flip-v', w: number, h: number): { m: DOMMatrix; w: number; h: number } {
  switch (kind) {
    case 'cw':
      return { m: affine(0, 1, -1, 0, h, 0), w: h, h: w }
    case 'ccw':
      return { m: affine(0, -1, 1, 0, 0, w), w: h, h: w }
    case '180':
      return { m: affine(-1, 0, 0, -1, w, h), w, h }
    case 'flip-h':
      return { m: affine(-1, 0, 0, 1, w, 0), w, h }
    case 'flip-v':
      return { m: affine(1, 0, 0, -1, 0, h), w, h }
  }
}
