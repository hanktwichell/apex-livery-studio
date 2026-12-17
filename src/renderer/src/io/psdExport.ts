import { writePsd, type Layer as PsdLayer, type Psd } from 'ag-psd'
import { LiveryDocument, createCanvas, ctx2d } from '../doc/document'
import type { Layer, LayerMask } from '../doc/types'

// Saves the document as a layered PSD that Photoshop opens with the same layers, masks,
// blend modes, adjustment layers and effects. Fields the app doesn't edit (smart objects,
// text, vector masks) are written back unchanged unless the layer's pixels were edited here.

const DROP_WHEN_EDITED = ['text', 'placedLayer', 'vectorMask', 'vectorOrigination', 'vectorStroke', 'vectorFill', 'realMask']
const KEEP_RESOURCES = ['resolutionInfo', 'iccProfile', 'iccUntaggedProfile', 'pixelAspectRatio', 'gridAndGuidesInformation', 'globalAngle', 'globalAltitude', 'printScale', 'printFlags', 'backgroundColor', 'xmpMetadata', 'versionInfo']

/** Photoshop masks are greyscale images: copy the alpha into opaque grey. */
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

function convertLayer(l: Layer, doc: LiveryDocument): PsdLayer {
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
      out.children = l.children.map((c) => convertLayer(c, doc))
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
      break
    case 'fill': {
      // Photoshop draws fill layers from their colour, but other programs read the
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
    children: doc.root.children.map((c) => convertLayer(c, doc)),
    canvas: composite,
    imageResources: res as Psd['imageResources']
  }
  if (doc.extras.linkedFiles) psd.linkedFiles = doc.extras.linkedFiles as Psd['linkedFiles']
  if (doc.extras.globalLayerMaskInfo) psd.globalLayerMaskInfo = doc.extras.globalLayerMaskInfo as Psd['globalLayerMaskInfo']
  const buf = writePsd(psd, { generateThumbnail: true, noBackground: true, compress: false })
  return new Uint8Array(buf)
}
