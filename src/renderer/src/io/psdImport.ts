import { cleanTexture } from '../iracing/specTexture'
import type { Layer as PsdLayer, Psd, Color, PlacedLayer } from 'ag-psd'
import { LiveryDocument, createCanvas, ctx2d, newLayerId, type Game } from '../doc/document'
import type { Layer, LayerMask, LayerRole, GroupLayer } from '../doc/types'
import type { WorkerLayerPixels } from './psdWorker'
import PsdWorker from './psdWorker?worker'
import { placedSource } from './sourceFile'
import { readAppXmp } from './decalXmp'
import { renderText } from '../editor/text'
import { loadFonts } from '../editor/fonts'
import { rasterSource } from '../editor/layerSource'
import { cleanGroups } from '../editor/swatches'
import { cleanTeam } from '../editor/team'

/** ag-psd fields the app manages itself; everything else is kept for saving. */
const MANAGED = new Set([
  'name',
  'hidden',
  'opacity',
  'blendMode',
  'clipping',
  'mask',
  'realMask',
  'effects',
  'fillOpacity',
  'children',
  'canvas',
  'imageData',
  'top',
  'left',
  'bottom',
  'right',
  'adjustment',
  'opened',
  'sectionDivider',
  'protected',
  '__pixels'
])

export function colorToRgb(c: Color | undefined): { r: number; g: number; b: number } {
  if (!c) return { r: 0, g: 0, b: 0 }
  const a = c as unknown as Record<string, number>
  if ('r' in a) return { r: Math.round(a.r), g: Math.round(a.g), b: Math.round(a.b) }
  if ('fr' in a) return { r: Math.round(a.fr * 255), g: Math.round(a.fg * 255), b: Math.round(a.fb * 255) }
  if ('k' in a && !('c' in a)) {
    const v = Math.round(255 - a.k * 2.55)
    return { r: v, g: v, b: v }
  }
  if ('h' in a) return hsbToRgb(a.h, a.s, a.b)
  if ('c' in a) {
    const k = a.k / 100
    return {
      r: Math.round(255 * (1 - a.c / 100) * (1 - k)),
      g: Math.round(255 * (1 - a.m / 100) * (1 - k)),
      b: Math.round(255 * (1 - a.y / 100) * (1 - k))
    }
  }
  return { r: 0, g: 0, b: 0 }
}

function hsbToRgb(h: number, s: number, v: number): { r: number; g: number; b: number } {
  s /= 100
  v /= 100
  const f = (n: number): number => {
    const k = (n + h / 60) % 6
    return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))))
  }
  return { r: f(5), g: f(3), b: f(1) }
}

function bitmapToCanvas(b: ImageBitmap): HTMLCanvasElement {
  const c = createCanvas(b.width, b.height)
  ctx2d(c).drawImage(b, 0, 0)
  b.close()
  return c
}

const REGION_NAME = /^\s*regions?\s*$/i
/** iRacing templates' spec map group ("Custom Spec Map", "Spec Map", "Specular"). */
const SPEC_NAME = /^\s*(custom\s*)?spec(ular)?([\s_-]*map)?s?\s*$/i
/** iRacing templates keep their wireframe and helper lines in a group named like this. */
const IRACING_GUIDE_NAME = /turn\s*off\s*before\s*export|^\s*(car\s*)?wireframe\s*$/i
const GUIDE_NAME = /^\s*(wire|wires|wireframe|uvw|uv|uvs|uv[\s_-]*wire.*|uv[\s_-]*map|mesh|[\w ]*[_\s-]uvw?)\s*$/i
const EXPORT_MASK_NAME = /disable\s*for\s*export|^\s*ma[sk]{2}\s*$/i

/** Blend modes S397's templates use to lay the white-on-black wireframe over the design. */
const WIRE_BLENDS = new Set(['screen', 'exclusion', 'difference', 'lighten', 'linear dodge'])

/**
 * Some templates name the wireframe "Background", "Layer 0" and so on. In every one of
 * them it is a pixel layer above the Region group, blended so its black drops out:
 * treat such a layer as the wire guide, so it never ends up in the exported livery.
 */
export function markUnnamedWire(top: Layer[]): void {
  const region = top.findIndex((l) => l.role === 'region')
  if (region < 0) return
  for (let i = region + 1; i < top.length; i++) {
    const l = top[i]
    if (!l.role && (l.kind === 'pixel' || l.kind === 'fill') && WIRE_BLENDS.has(l.blendMode)) l.role = 'guide'
  }
}

export function detectRole(name: string): LayerRole | undefined {
  if (REGION_NAME.test(name)) return 'region'
  if (SPEC_NAME.test(name)) return 'spec'
  if (GUIDE_NAME.test(name) || IRACING_GUIDE_NAME.test(name)) return 'guide'
  if (EXPORT_MASK_NAME.test(name)) return 'exportMask'
  return undefined
}

interface WorkerResult {
  ok: boolean
  error?: string
  psd: Psd
  bitmaps: ImageBitmap[]
  patterns: { id: string; name: string; bitmap: number }[]
}

export function parsePsdInWorker(buffer: ArrayBuffer): Promise<WorkerResult> {
  return new Promise((resolve, reject) => {
    const worker = new PsdWorker()
    worker.onmessage = (e: MessageEvent<WorkerResult>) => {
      worker.terminate()
      if (e.data.ok) resolve(e.data)
      else reject(new Error(e.data.error || 'Could not read PSD'))
    }
    worker.onerror = (e) => {
      worker.terminate()
      reject(new Error(e.message || 'PSD worker failed'))
    }
    worker.postMessage({ buffer }, [buffer])
  })
}

export async function importPsd(bytes: Uint8Array, name: string): Promise<LiveryDocument> {
  // The worker takes ownership of the buffer, so hand it a copy.
  const buffer = bytes.slice().buffer
  const res = await parsePsdInWorker(buffer)
  const psd = res.psd
  const doc = new LiveryDocument(psd.width, psd.height, name)
  doc.extras = {
    linkedFiles: psd.linkedFiles,
    imageResources: psd.imageResources,
    patterns: (psd as Psd & { patterns?: unknown }).patterns,
    globalLayerMaskInfo: psd.globalLayerMaskInfo
  }
  for (const p of res.patterns) {
    doc.patterns.set(p.id, bitmapToCanvas(res.bitmaps[p.bitmap]))
    doc.patternNames.set(p.id, p.name)
  }

  const convert = (pl: PsdLayer, insideRole: boolean): Layer => {
    const extra: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(pl)) if (!MANAGED.has(k)) extra[k] = v
    const role = insideRole ? undefined : detectRole(pl.name ?? '')
    const base = {
      id: newLayerId(),
      name: pl.name ?? 'Layer',
      visible: !pl.hidden,
      opacity: pl.opacity ?? 1,
      blendMode: pl.blendMode ?? (pl.children ? 'pass through' : 'normal'),
      clipping: !!pl.clipping,
      locked: !!pl.protected?.all,
      lockAlpha: !!pl.protected?.transparency && !pl.protected?.all,
      effects: pl.effects,
      fillOpacity: pl.fillOpacity !== undefined && pl.fillOpacity < 1 ? pl.fillOpacity : undefined,
      role,
      psdExtra: extra
    }
    let mask: LayerMask | undefined
    const m = pl.mask as (typeof pl.mask & { __bitmap?: number }) | undefined
    if (m && m.__bitmap !== undefined && res.bitmaps[m.__bitmap]) {
      mask = {
        canvas: bitmapToCanvas(res.bitmaps[m.__bitmap]),
        x: m.left ?? 0,
        y: m.top ?? 0,
        defaultColor: m.defaultColor ?? 0,
        disabled: !!m.disabled
      }
    } else if (m && (m.defaultColor ?? 0) === 0 && !m.disabled && (m.right ?? 0) - (m.left ?? 0) <= 0) {
      // Empty mask that hides everything.
      mask = { canvas: createCanvas(1, 1), x: 0, y: 0, defaultColor: 0, disabled: false }
    }

    if (pl.children) {
      const g: GroupLayer = {
        ...base,
        kind: 'group',
        mask,
        children: pl.children.map((c) => convert(c, insideRole || !!role)),
        open: !!pl.opened && !role
      }
      return g
    }
    if (pl.adjustment) {
      return { ...base, mask, kind: 'adjustment', adjustment: pl.adjustment }
    }
    const pixels = (pl as unknown as { __pixels?: WorkerLayerPixels }).__pixels
    const vf = pl.vectorFill
    if (vf && vf.type === 'color') {
      // Solid color fill layer.
      return { ...base, mask, kind: 'fill', color: colorToRgb(vf.color) }
    }
    if (pixels?.uniform) {
      extra.__wasPixelLayer = true
      return { ...base, mask, kind: 'fill', color: pixels.uniform }
    }
    const canvas = pixels && pixels.bitmap >= 0 ? bitmapToCanvas(res.bitmaps[pixels.bitmap]) : createCanvas(1, 1)
    const hasPixels = !!pixels && pixels.bitmap >= 0
    return {
      ...base,
      mask,
      kind: 'pixel',
      canvas,
      x: hasPixels ? (pl.left ?? 0) : 0,
      y: hasPixels ? (pl.top ?? 0) : 0
    }
  }

  doc.root.children = (psd.children ?? []).map((c) => convert(c, false))
  markUnnamedWire(doc.root.children)
  // Smart objects whose files can be drawn here keep their original: transforms stay lossless.
  const jobs: Promise<void>[] = []
  const app = readAppXmp(psd.imageResources?.xmpMetadata)
  const decals = app.decals
  doc.templateMarks = app.template
  doc.roster = app.roster
  doc.team = cleanTeam(app.team)
  if (Array.isArray(app.zones)) doc.zones = app.zones
  const sw = cleanGroups(app.swatches)
  if (sw.length) doc.swatches = sw
  if (app.accMaterial) doc.accMaterial = app.accMaterial
  doc.templateName = app.templateInfo?.name
  if (typeof app.stockLivery?.id === 'string') doc.stockLivery = app.stockLivery.id
  for (const { layer } of doc.walk()) {
    const id = layer.psdExtra?.id
    const f = typeof id === 'number' ? app.finishes?.[id] : undefined
    if (f && f.length === 3 && f.every((v) => typeof v === 'number')) {
      layer.finish = [f[0], f[1], f[2]]
      const x = typeof id === 'number' ? app.finishExtras?.[id] : undefined
      const tex = cleanTexture(x?.texture)
      if (tex) layer.finishTexture = tex
      if (x?.ghost === true) layer.ghost = true
    }
    const st = typeof id === 'number' ? app.stripes?.[id] : undefined
    if (st && layer.kind === 'pixel' && typeof st.layout === 'string') layer.stripes = st
    const tp = typeof id === 'number' ? app.teamPlacements?.[id] : undefined
    if (tp && typeof tp === 'object' && layer.kind === 'pixel') layer.teamPlacement = tp
    const ll = typeof id === 'number' ? app.logoLinks?.[id] : undefined
    if (typeof ll === 'string' && ll && layer.kind === 'pixel') layer.logoLink = ll
  }
  // Type set here: text again where the layer is still the size it was saved at.
  if (app.texts) await loadFonts()
  for (const { layer } of doc.walk()) {
    const id = layer.psdExtra?.id
    const st = layer.kind === 'pixel' && typeof id === 'number' ? app.texts?.[id] : undefined
    if (!st || layer.kind !== 'pixel' || layer.psdExtra?.placedLayer) continue
    const [bx, by, bw, bh] = st.box
    if (layer.canvas.width !== bw || layer.canvas.height !== bh) continue
    layer.textData = st.t
    if (st.xf) {
      // Moved in Photoshop by whole pixels: the placement moves with it.
      const dx = layer.x - bx
      const dy = layer.y - by
      const img = renderText(st.t)
      const xf = { ...st.xf, tx: st.xf.tx + dx, ty: st.xf.ty + dy }
      layer.source = { ...rasterSource(img, layer.name, false, undefined, xf), ...(st.decal ? { decal: dx || dy ? { ...st.decal, stale: true } : st.decal } : {}) }
    }
  }
  for (const { layer } of doc.walk()) {
    const pl = layer.kind === 'pixel' ? (layer.psdExtra?.placedLayer as PlacedLayer | undefined) : undefined
    if (layer.kind !== 'pixel' || !pl) continue
    jobs.push(
      placedSource(pl, psd.linkedFiles, pl.id ? app.pins?.[pl.id] : undefined)
        .then((s) => {
          if (!s) return
          const d = pl.id ? decals[pl.id] : undefined
          if (d?.xf && d.model) {
            // The corners round-trip through 64-bit floats; keep the placement the anchor was made for.
            const near = Math.abs(d.xf.tx - s.xf.tx) < 0.01 && Math.abs(d.xf.ty - s.xf.ty) < 0.01 && Math.abs(Math.abs(d.xf.sx) - Math.abs(s.xf.sx)) < 1e-4
            // Moved, turned or scaled in Photoshop: wrapped again at the new place once the car is loaded.
            layer.source = near ? { ...s, xf: { ...d.xf }, decal: d } : { ...s, decal: { ...d, stale: true } }
          } else layer.source = s
        })
        .catch(() => undefined)
    )
  }
  await Promise.all(jobs)
  // A file saved here as an ACC livery says so; others are guessed from their layers and size.
  doc.game = app.templateInfo?.game === 'acc' ? 'acc' : guessGame(doc)
  doc.dirty = false
  return doc
}

/**
 * LMU's templates are 4096 px with a Region group; iRacing's are 2048 px (some 1024) with a
 * spec map group or a "Turn off before exporting" group. Files that show neither go by size:
 * a square 4096 is a livery, a square 2048 or 1024 an iRacing paint, anything else an image.
 */
export function guessGame(doc: LiveryDocument): Game {
  if (doc.regionRoot()) return 'lmu'
  if (doc.specRoot()) return 'iracing'
  for (const { layer } of doc.walk()) if (/turn\s*off\s*before\s*export|iracing/i.test(layer.name)) return 'iracing'
  if (doc.width !== doc.height) return 'image'
  if (doc.width >= 4096) return 'lmu'
  if (doc.width === 2048 || doc.width === 1024) return 'iracing'
  return 'image'
}
