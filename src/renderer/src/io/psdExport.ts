import { writePsd, type Layer as PsdLayer, type LinkedFile, type PlacedLayer, type Psd } from 'ag-psd'
import { LiveryDocument, createCanvas, ctx2d } from '../doc/document'
import type { Layer, LayerMask, PixelLayer } from '../doc/types'
import { corners, gridXf, sourceMatrix, sourcePinQuad } from '../editor/layerSource'
import { sourceFileData } from './sourceFile'
import type { StripeData } from '../editor/stripes'
import { writeAppXmp, type PinSave, type SavedText } from './decalXmp'
import type { Decal, TeamPlacement } from '../doc/types'

// Saves the document as a layered PSD that Photoshop opens with the same layers, masks,
// blend modes, adjustment layers and effects. Fields the app doesn't edit (smart objects,
// text, vector masks) are written back unchanged unless the layer's pixels were edited here.

const DROP_WHEN_EDITED = ['text', 'placedLayer', 'vectorMask', 'vectorOrigination', 'vectorStroke', 'vectorFill', 'realMask']
const KEEP_RESOURCES = ['resolutionInfo', 'iccProfile', 'iccUntaggedProfile', 'pixelAspectRatio', 'gridAndGuidesInformation', 'globalAngle', 'globalAltitude', 'printScale', 'printFlags', 'backgroundColor', 'xmpMetadata', 'versionInfo']

/** Photoshop masks are grayscale images: copy the alpha into opaque gray. */
function maskToGrey(m: LayerMask): HTMLCanvasElement {
  const c = createCanvas(m.canvas.width, m.canvas.height)
  const g = ctx2d(c, true)
  const img = g.createImageData(c.width, c.height)
  const src = ctx2d(m.canvas, true).getImageData(0, 0, c.width, c.height).data
  const d = img.data
  for (let i = 0; i < d.length; i += 4) {
    const a = src[i + 3]
    d[i] = d[i + 1] = d[i + 2] = a
    d[i + 3] = 255
  }
  g.putImageData(img, 0, 0)
  return c
}

function isEmptyCanvas(c: HTMLCanvasElement): boolean {
  return c.width <= 1 && c.height <= 1
}

function uuid(): string {
  return crypto.randomUUID()
}

/** 3D anchors of the logos wrapped on the car, by smart object id, gathered while writing. */
let decals: Record<string, Decal> = {}
let pins: Record<string, PinSave> = {}
/** Text layers' type by layer id, and the next id free for one. */
let texts: Record<string, SavedText> = {}
let nextTextId = 1
/** Layer finishes by layer id, and the ids written so far (a duplicated layer carries its original's). */
let finishes: Record<string, [number, number, number]> = {}
let finishExtras: Record<string, { texture?: unknown; ghost?: boolean }> = {}
let stripes: Record<string, StripeData> = {}
let teamPlacements: Record<string, Record<string, TeamPlacement | null>> = {}
/** Linked logos' set ids by layer id. */
let logoLinks: Record<string, string> = {}
const usedIds = new Set<number>()

/** A placed logo as a Photoshop smart object: its file embedded, its placement as four corners. */
function smartObject(l: PixelLayer, prev: PlacedLayer | undefined, files: Map<string, LinkedFile>): PlacedLayer {
  const s = l.source!
  // The file's id stays with the original, so copies of a logo share one embedded file.
  if (!s.uid) s.uid = uuid()
  if (!files.has(s.uid)) {
    const f = sourceFileData(s)
    files.set(s.uid, { id: s.uid, name: s.fileName || `${l.name}.${s.kind === 'raster' ? 'png' : s.kind}`, type: f.type, data: f.data })
  }
  // A wrapped logo's pixels come from the car, not this box: its exact placement is kept.
  // A corner pin is written as Photoshop writes a perspective distort: its four corners.
  const pinQuad = s.decal ? null : sourcePinQuad(s, sourceMatrix(s))
  const transform = pinQuad ? pinQuad.flat() : corners(s.decal ? s.xf : gridXf(s.xf, s.width, s.height, false), s.width, s.height).flat()
  const out: PlacedLayer = {
    ...(prev ?? {}),
    id: prev?.placed === s.uid && prev.id ? prev.id : uuid(),
    placed: s.uid,
    type: s.kind === 'raster' ? 'raster' : 'vector',
    transform,
    width: s.width,
    height: s.height
  }
  delete out.nonAffineTransform
  if (pinQuad && s.pin) {
    out.nonAffineTransform = [...transform]
    pins[out.id!] = { pin: s.pin.map((p) => [p[0], p[1]]), xf: { ...s.xf } }
  }
  if (s.decal) {
    decals[out.id!] = { ...s.decal }
  }
  // No warp, written as Photoshop writes it: left out, ag-psd would write a custom mesh.
  out.warp = {
    style: 'none',
    value: 0,
    perspective: 0,
    perspectiveOther: 0,
    rotate: 'horizontal',
    bounds: {
      top: { value: 0, units: 'Pixels' },
      left: { value: 0, units: 'Pixels' },
      bottom: { value: s.height, units: 'Pixels' },
      right: { value: s.width, units: 'Pixels' }
    },
    uOrder: 4,
    vOrder: 4
  }
  delete out.filter
  delete out.external
  return out
}

function convertLayer(l: Layer, doc: LiveryDocument, files: Map<string, LinkedFile>): PsdLayer {
  const extra: Record<string, unknown> = { ...(l.psdExtra ?? {}) }
  const edited = !!extra.__pixelsEdited
  const wasPixel = !!extra.__wasPixelLayer
  for (const k of Object.keys(extra)) if (k.startsWith('__')) delete extra[k]
  if (edited || l.kind !== 'pixel') for (const k of DROP_WHEN_EDITED) delete extra[k]
  if (l.kind === 'pixel' && l.textData) delete extra.text

  const out: PsdLayer = {
    ...(extra as PsdLayer),
    name: l.name,
    hidden: !l.visible,
    opacity: l.opacity,
    blendMode: l.blendMode,
    clipping: l.clipping
  }
  if (l.locked) out.protected = { all: true }
  else if (l.lockAlpha) out.protected = { transparency: true }
  if (l.effects) out.effects = l.effects
  if (l.fillOpacity !== undefined && l.fillOpacity < 1) out.fillOpacity = l.fillOpacity
  if (l.mask) {
    const m = l.mask
    const empty = isEmptyCanvas(m.canvas)
    out.mask = {
      top: m.y,
      left: m.x,
      bottom: m.y + (empty ? 0 : m.canvas.height),
      right: m.x + (empty ? 0 : m.canvas.width),
      defaultColor: m.defaultColor,
      disabled: m.disabled,
      canvas: empty ? undefined : maskToGrey(m)
    }
  }
  switch (l.kind) {
    case 'group':
      out.children = l.children.map((c) => convertLayer(c, doc, files))
      out.opened = l.open
      break
    case 'pixel':
      if (!isEmptyCanvas(l.canvas)) {
        out.canvas = l.canvas
        out.left = l.x
        out.top = l.y
        out.right = l.x + l.canvas.width
        out.bottom = l.y + l.canvas.height
      }
      if (l.source?.placed) out.placedLayer = smartObject(l, extra.placedLayer as PlacedLayer | undefined, files)
      else if (l.source) delete out.placedLayer
      if (l.textData && !l.source?.placed) {
        // An id no other layer has, so the type finds its layer again when the file opens.
        out.id = nextTextId++
        const s = l.source
        texts[out.id] = { t: l.textData, ...(s ? { xf: { ...s.xf } } : {}), ...(s?.decal ? { decal: { ...s.decal } } : {}), box: [l.x, l.y, l.canvas.width, l.canvas.height] }
      }
      break
    case 'fill': {
      // Photoshop draws fill layers from their color, but other programs read the
      // pixels, so write both. A solid pixel layer read as a fill goes back as pixels.
      const c = createCanvas(doc.width, doc.height)
      const g = ctx2d(c)
      g.fillStyle = `rgb(${l.color.r},${l.color.g},${l.color.b})`
      g.fillRect(0, 0, c.width, c.height)
      out.canvas = c
      out.left = 0
      out.top = 0
      out.right = doc.width
      out.bottom = doc.height
      if (!wasPixel) out.vectorFill = { type: 'color', color: { r: l.color.r, g: l.color.g, b: l.color.b } }
      break
    }
    case 'adjustment':
      out.adjustment = l.adjustment
      break
  }
  // A copy keeps its original's id: give it its own, so data saved by id finds one layer.
  if (typeof out.id === 'number' && usedIds.has(out.id)) out.id = nextTextId++
  if (l.finish) {
    if (typeof out.id !== 'number') out.id = nextTextId++
    finishes[out.id] = [...l.finish]
    if (l.finishTexture || l.ghost) finishExtras[out.id] = { ...(l.finishTexture ? { texture: { ...l.finishTexture } } : {}), ...(l.ghost ? { ghost: true } : {}) }
  }
  if (l.kind === 'pixel' && l.stripes) {
    if (typeof out.id !== 'number') out.id = nextTextId++
    stripes[out.id] = { ...l.stripes }
  }
  if (l.kind === 'pixel' && l.teamPlacement && Object.keys(l.teamPlacement).length) {
    if (typeof out.id !== 'number') out.id = nextTextId++
    teamPlacements[out.id] = { ...l.teamPlacement }
  }
  if (l.kind === 'pixel' && l.logoLink) {
    if (typeof out.id !== 'number') out.id = nextTextId++
    logoLinks[out.id] = l.logoLink
  }
  if (typeof out.id === 'number') usedIds.add(out.id)
  return out
}

/** The patterns the document's layer styles use, as PSD pattern data. */
function usedPatterns(doc: LiveryDocument): NonNullable<Psd['patterns']> {
  const ids = new Set<string>()
  for (const { layer } of doc.walk()) {
    const fx = layer.effects
    if (!fx) continue
    if (fx.patternOverlay?.pattern) ids.add(fx.patternOverlay.pattern.id)
    for (const s of fx.stroke ?? []) if (s.pattern) ids.add(s.pattern.id)
  }
  const out: NonNullable<Psd['patterns']> = []
  for (const id of ids) {
    const c = doc.patterns.get(id)
    if (!c) continue
    const data = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data
    out.push({ id, name: doc.patternNames.get(id) ?? 'Pattern', x: 0, y: 0, bounds: { x: 0, y: 0, w: c.width, h: c.height }, data: new Uint8Array(data.buffer.slice(0)) })
  }
  return out
}

export function exportPsd(doc: LiveryDocument, composite: HTMLCanvasElement): Uint8Array {
  const res: Record<string, unknown> = {}
  const src = (doc.extras.imageResources ?? {}) as Record<string, unknown>
  for (const k of KEEP_RESOURCES) if (src[k] !== undefined) res[k] = src[k]
  const psd: Psd = {
    width: doc.width,
    height: doc.height,
    channels: 3,
    bitsPerChannel: 8,
    colorMode: 3,
    children: [],
    canvas: composite,
    imageResources: res as Psd['imageResources']
  }
  const files = new Map<string, LinkedFile>()
  for (const f of (doc.extras.linkedFiles ?? []) as LinkedFile[]) files.set(f.id, f)
  decals = {}
  pins = {}
  texts = {}
  finishes = {}
  finishExtras = {}
  stripes = {}
  teamPlacements = {}
  logoLinks = {}
  usedIds.clear()
  let maxId = 0
  for (const { layer } of doc.walk()) {
    const id = layer.psdExtra?.id
    if (typeof id === 'number' && id > maxId) maxId = id
  }
  nextTextId = maxId + 1
  psd.children = doc.root.children.map((c) => convertLayer(c, doc, files))
  const xmp = writeAppXmp(res.xmpMetadata as string | undefined, {
    decals,
    pins,
    template: doc.templateMarks,
    texts,
    roster: doc.roster,
    team: doc.team,
    teamPlacements,
    logoLinks,
    templateInfo: doc.templateName ? { name: doc.templateName, ...(doc.game === 'acc' ? { game: 'acc' } : {}) } : doc.game === 'acc' ? { name: doc.name, game: 'acc' } : undefined,
    finishes,
    finishExtras,
    stripes,
    zones: doc.zones,
    swatches: doc.swatches,
    accMaterial: doc.game === 'acc' ? doc.accMaterial : undefined,
    stockLivery: doc.stockLivery ? { id: doc.stockLivery } : undefined
  })
  texts = {}
  finishes = {}
  finishExtras = {}
  stripes = {}
  teamPlacements = {}
  logoLinks = {}
  if (xmp) res.xmpMetadata = xmp
  else delete res.xmpMetadata
  decals = {}
  pins = {}
  if (files.size) psd.linkedFiles = [...files.values()]
  const pats = usedPatterns(doc)
  if (pats.length) psd.patterns = pats
  if (doc.extras.globalLayerMaskInfo) psd.globalLayerMaskInfo = doc.extras.globalLayerMaskInfo as Psd['globalLayerMaskInfo']
  const buf = writePsd(psd, { generateThumbnail: true, noBackground: true, compress: false })
  return new Uint8Array(buf)
}
