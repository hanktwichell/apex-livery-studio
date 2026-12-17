import { createCanvas, ctx2d, type LiveryDocument } from '../doc/document'
import type { PixelLayer, TextData } from '../doc/types'
import { edgeDistance } from './edgeDistance'
import { BUNDLED_FONTS } from './fonts'
import { xfMatrix } from './layerSource'
import { parseColor } from './pixels'
import { renderInto } from './transform'

// Text layers: the text's settings are kept on the layer and its canvas is redrawn from them.

/** Installed fonts most machines have. */
export const SYSTEM_FONTS = [
  'Arial',
  'Arial Black',
  'Helvetica',
  'Impact',
  'Verdana',
  'Tahoma',
  'Trebuchet MS',
  'Georgia',
  'Times New Roman',
  'Courier New',
  'Segoe UI',
  'Futura',
  'Gill Sans',
  'Franklin Gothic Medium',
  'Bahnschrift',
  'Eurostile'
]

export const FONTS = [...BUNDLED_FONTS.map((f) => f.family), ...SYSTEM_FONTS]

export function defaultText(color: string): TextData {
  return { text: 'TEXT', font: 'Arial Black', size: 160, bold: false, italic: true, color, align: 'left', letterSpacing: 0 }
}

function fontString(t: TextData): string {
  return `${t.italic ? 'italic ' : ''}${t.bold ? 'bold ' : ''}${Math.max(1, t.size)}px "${t.font}", Arial, sans-serif`
}

/** True when the type has outlines, a slant, a width or a shadow (a number's settings). */
function styled(t: TextData): boolean {
  return !!(t.outlines?.some((o) => o.width > 0) || t.skew || (t.stretch !== undefined && t.stretch !== 1) || t.shadow)
}

/** Draws the text into a canvas just big enough for it. */
export function renderText(t: TextData): HTMLCanvasElement {
  if (styled(t)) return renderStyled(t)
  const lines = (t.text || ' ').split('\n')
  const probe = ctx2d(createCanvas(1, 1))
  probe.font = fontString(t)
  probe.letterSpacing = `${t.letterSpacing}px`
  const widths = lines.map((l) => probe.measureText(l).width)
  const lineH = t.size * 1.18
  const stroke = Math.max(0, t.strokeWidth ?? 0)
  const pad = Math.ceil(t.size * 0.25 + stroke)
  const w = Math.ceil(Math.max(1, ...widths) + pad * 2)
  const h = Math.ceil(lineH * lines.length + pad * 2)
  const c = createCanvas(Math.min(16384, w), Math.min(16384, h))
  const g = ctx2d(c)
  g.font = fontString(t)
  g.letterSpacing = `${t.letterSpacing}px`
  g.textBaseline = 'alphabetic'
  g.lineJoin = 'round'
  lines.forEach((line, i) => {
    const lw = widths[i]
    const maxW = w - pad * 2
    const x = pad + (t.align === 'center' ? (maxW - lw) / 2 : t.align === 'right' ? maxW - lw : 0)
    const y = pad + lineH * i + t.size * 0.92
    if (stroke > 0 && t.strokeColor) {
      g.strokeStyle = t.strokeColor
      g.lineWidth = stroke * 2
      g.strokeText(line, x, y)
    }
    g.fillStyle = t.color
    g.fillText(line, x, y)
  })
  return c
}

/**
 * Type with a slant, a width, outlines and a shadow. The glyphs are drawn slanted and stretched;
 * each outline is the area within its distance of them, so it keeps one width all round. The
 * outermost outline is drawn first, the type last. The box is the same for any text of the same
 * advance width, centred on it, so a number changed by the roster stays where it was.
 */
function renderStyled(t: TextData): HTMLCanvasElement {
  const lines = (t.text || ' ').split('\n')
  const probe = ctx2d(createCanvas(1, 1))
  probe.font = fontString(t)
  probe.letterSpacing = `${t.letterSpacing}px`
  const widths = lines.map((l) => probe.measureText(l).width)
  const st = Math.min(5, Math.max(0.2, t.stretch ?? 1))
  const k = Math.tan((Math.min(60, Math.max(-60, t.skew ?? 0)) * Math.PI) / 180)
  const lineH = t.size * 1.18
  const H = lineH * lines.length
  const outlines = (t.outlines ?? []).filter((o) => o.width > 0)
  const reach = outlines.reduce((r, o) => r + o.width, 0)
  const sh = t.shadow
  const sx = sh ? Math.round(sh.x) : 0
  const sy = sh ? Math.round(sh.y) : 0
  const pad = Math.ceil(t.size * 0.25 + reach) + 2
  const maxW = Math.max(1, ...widths)
  const skewPad = (Math.abs(k) * H) / 2
  const ox = Math.max(0, -sx)
  const oy = Math.max(0, -sy)
  const w = Math.min(16384, Math.ceil(st * maxW + pad * 2 + skewPad * 2 + Math.abs(sx)))
  const h = Math.min(16384, Math.ceil(H + pad * 2 + Math.abs(sy)))
  // The type alone, in its own colour.
  const type = createCanvas(w, h)
  // Read back below when there are outlines or a shadow: kept in memory rather than on the GPU.
  const g = ctx2d(type, outlines.length > 0 || !!sh)
  g.setTransform(st, 0, -k, 1, pad + skewPad + ox + (k * H) / 2, pad + oy)
  g.font = fontString(t)
  g.letterSpacing = `${t.letterSpacing}px`
  g.textBaseline = 'alphabetic'
  g.fillStyle = t.color
  lines.forEach((line, i) => {
    const x = t.align === 'center' ? (maxW - widths[i]) / 2 : t.align === 'right' ? maxW - widths[i] : 0
    g.fillText(line, x, lineH * i + t.size * 0.92)
  })
  g.setTransform(1, 0, 0, 1, 0, 0)
  if (!outlines.length && !sh) return type
  // Only the type's bounds and the outlines' reach round them are worked on.
  const all = g.getImageData(0, 0, w, h).data
  let bx0 = w
  let by0 = h
  let bx1 = -1
  let by1 = -1
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (all[(y * w + x) * 4 + 3] === 0) continue
      if (x < bx0) bx0 = x
      if (x > bx1) bx1 = x
      if (y < by0) by0 = y
      if (y > by1) by1 = y
    }
  }
  if (bx1 < 0) return type
  const m = Math.ceil(reach) + 2
  const ax = Math.max(0, bx0 - m)
  const ay = Math.max(0, by0 - m)
  const bw = Math.min(w, bx1 + 1 + m) - ax
  const bh = Math.min(h, by1 + 1 + m) - ay
  const n = bw * bh
  const cover = new Float32Array(n)
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) cover[y * bw + x] = all[((y + ay) * w + x + ax) * 4 + 3] / 255
  const dist = outlines.length ? edgeDistance(cover, bw, bh, reach) : null
  // Back to front: the shadow, the outlines from the outermost in. The type goes on last.
  const backs: { rgb: [number, number, number]; r: number; dx: number; dy: number }[] = []
  if (sh) backs.push({ rgb: parseColor(sh.color), r: reach, dx: sx, dy: sy })
  let r = reach
  for (let j = outlines.length - 1; j >= 0; j--) {
    backs.push({ rgb: parseColor(outlines[j].color), r, dx: 0, dy: 0 })
    r -= outlines[j].width
  }
  const nb = backs.length
  // The area drawn: the worked area and its shadow.
  const ox0 = Math.max(0, Math.min(ax, ax + sx))
  const oy0 = Math.max(0, Math.min(ay, ay + sy))
  const ow = Math.min(w, Math.max(ax + bw, ax + bw + sx)) - ox0
  const oh = Math.min(h, Math.max(ay + bh, ay + bh + sy)) - oy0
  const out = new ImageData(ow, oh)
  const od = out.data
  for (let y = oy0; y < oy0 + oh; y++) {
    for (let x = ox0; x < ox0 + ow; x++) {
      // Unpremultiplied colour and alpha, each layer laid over the ones behind it.
      let ra = 0
      let rr = 0
      let rg = 0
      let rb = 0
      for (let li = 0; li <= nb; li++) {
        let a: number
        let c0: number
        let c1: number
        let c2: number
        if (li < nb) {
          const b = backs[li]
          const cx = x - b.dx - ax
          const cy = y - b.dy - ay
          if (cx < 0 || cy < 0 || cx >= bw || cy >= bh) continue
          const ci = cy * bw + cx
          if (dist) {
            // Coverage of everything within r of the type.
            const v = b.r - dist[ci] + 0.5
            if (v <= 0) continue
            a = v >= 1 ? 1 : Math.max(v, cover[ci])
          } else {
            a = cover[ci]
            if (a <= 0) continue
          }
          c0 = b.rgb[0]
          c1 = b.rgb[1]
          c2 = b.rgb[2]
        } else {
          const ti = (y * w + x) * 4
          a = all[ti + 3] / 255
          if (a <= 0) continue
          c0 = all[ti]
          c1 = all[ti + 1]
          c2 = all[ti + 2]
        }
        if (a >= 1 || ra === 0) {
          rr = c0
          rg = c1
          rb = c2
          ra = a
          continue
        }
        const keep = ra * (1 - a)
        const na = a + keep
        rr = (c0 * a + rr * keep) / na
        rg = (c1 * a + rg * keep) / na
        rb = (c2 * a + rb * keep) / na
        ra = na
      }
      if (ra === 0) continue
      const oi = ((y - oy0) * ow + x - ox0) * 4
      od[oi] = Math.round(rr)
      od[oi + 1] = Math.round(rg)
      od[oi + 2] = Math.round(rb)
      od[oi + 3] = Math.round(ra * 255)
    }
  }
  g.putImageData(out, ox0, oy0)
  return type
}

/** Redraws a text layer after its settings change, keeping it anchored where it was. */
export function updateTextLayer(layer: PixelLayer, t: TextData): void {
  const old = layer.canvas
  const c = renderText(t)
  const anchorX = t.align === 'center' ? layer.x + old.width / 2 : t.align === 'right' ? layer.x + old.width : layer.x
  layer.textData = t
  layer.canvas = c
  layer.x = Math.round(t.align === 'center' ? anchorX - c.width / 2 : t.align === 'right' ? anchorX - c.width : anchorX)
}

/**
 * Sets a moved, turned or scaled text layer's type again at the same placement: the side the
 * text is aligned to stays where it was (the top for added lines). On the car, the middle stays.
 */
export function updatePlacedText(layer: PixelLayer, t: TextData, doc: LiveryDocument): void {
  const s = layer.source!
  const img = renderText(t)
  let xf = s.xf
  let decal = s.decal
  if (decal) {
    decal = { ...decal, width: (decal.width * img.width) / s.width, height: (decal.height * img.height) / s.height }
  } else {
    const dw = img.width - s.width
    const dh = img.height - s.height
    const ax = t.align === 'center' ? 0 : t.align === 'right' ? -dw / 2 : dw / 2
    const m = xfMatrix(s.xf, s.width, s.height)
    const p0 = m.transformPoint(new DOMPoint(0, 0))
    const p1 = m.transformPoint(new DOMPoint(ax, dh / 2))
    xf = { ...s.xf, tx: s.xf.tx + p1.x - p0.x, ty: s.xf.ty + p1.y - p0.y }
  }
  layer.textData = t
  renderInto(layer, { ...s, image: img, width: img.width, height: img.height, xf, ...(decal ? { decal } : {}) }, doc)
}

/** Sets a text layer's type, wherever and however it is placed. */
export function setLayerText(layer: PixelLayer, t: TextData, doc: LiveryDocument): void {
  if (layer.source && !layer.source.placed) updatePlacedText(layer, t, doc)
  else updateTextLayer(layer, t)
}
