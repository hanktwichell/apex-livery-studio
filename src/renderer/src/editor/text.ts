import { FLAG_MARK, flagSegments, stripFlags } from './roster'
import { flagImage } from './flags'
import { createCanvas, ctx2d, type LiveryDocument } from '../doc/document'
import type { NumberPanel, PixelLayer, TextData, TextOutline, TextShadow } from '../doc/types'
import { edgeDistance } from './edgeDistance'
import { resolveFont } from './fonts'
import { xfMatrix } from './layerSource'
import { parseColor } from './pixels'
import { arcLine, clampArc, letterMiddles } from './textArc'
import { renderInto } from './transform'

// Text layers: the text's settings are kept on the layer and its canvas is redrawn from them.

export function defaultText(color: string): TextData {
  return { text: 'TEXT', font: 'Arial Black', size: 160, bold: false, italic: true, color, align: 'left', letterSpacing: 0 }
}

function fontString(t: TextData): string {
  return `${t.italic ? 'italic ' : ''}${t.bold ? 'bold ' : ''}${Math.max(1, t.size)}px "${resolveFont(t.font)}", Arial, sans-serif`
}

/** True when the type has outlines, a slant, a width or a shadow (a number's settings). */
function styled(t: TextData): boolean {
  return !!(t.outlines?.some((o) => o.width > 0) || t.skew || (t.stretch !== undefined && t.stretch !== 1) || t.shadow)
}

/** Draws the text into a canvas just big enough for it, on its number panel when it has one. */
export function renderText(t: TextData): HTMLCanvasElement {
  if (t.panel) return renderPanel(t, t.panel)
  return renderType(t)
}

/**
 * A number on its panel: a rounded plate or a roundel round the digits' ink, the digits centered on
 * it. The panel grows with the number, so "7" and "77" both sit inside it.
 */
function renderPanel(t: TextData, p: NumberPanel): HTMLCanvasElement {
  const type = renderType({ ...t, panel: undefined })
  const ink = inkBox(type) ?? { x: 0, y: 0, w: type.width, h: type.height }
  const pad = Math.max(1, t.size * (p.pad ?? 0.2))
  const bw = Math.max(0, p.border?.width ?? 0)
  let pw = ink.w + pad * 2
  let ph = ink.h + pad * 2
  if (p.shape === 'roundel') pw = ph = Math.max(ink.w, ink.h) * 1.08 + pad * 2
  const W = Math.ceil(Math.max(pw + bw * 2, ink.w) + 4)
  const H = Math.ceil(Math.max(ph + bw * 2, ink.h) + 4)
  const c = createCanvas(Math.min(16384, W), Math.min(16384, H))
  const g = ctx2d(c)
  const cx = W / 2
  const cy = H / 2
  const shape = (grow: number): void => {
    g.beginPath()
    if (p.shape === 'roundel') g.arc(cx, cy, pw / 2 + grow, 0, Math.PI * 2)
    else g.roundRect(cx - pw / 2 - grow, cy - ph / 2 - grow, pw + grow * 2, ph + grow * 2, Math.min(pw, ph) * 0.12 + grow)
  }
  if (bw > 0 && p.border) {
    g.fillStyle = p.border.color
    shape(bw)
    g.fill()
  }
  g.fillStyle = p.color
  shape(0)
  g.fill()
  g.drawImage(type, Math.round(cx - ink.x - ink.w / 2), Math.round(cy - ink.y - ink.h / 2))
  return c
}

/** The box of the pixels that show. */
function inkBox(c: HTMLCanvasElement): { x: number; y: number; w: number; h: number } | null {
  const d = ctx2d(c, true).getImageData(0, 0, c.width, c.height).data
  let x0 = c.width
  let y0 = c.height
  let x1 = -1
  let y1 = -1
  for (let y = 0; y < c.height; y++)
    for (let x = 0; x < c.width; x++)
      if (d[(y * c.width + x) * 4 + 3] > 8) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
}

function renderType(t: TextData): HTMLCanvasElement {
  // Flags (Team Set's flag fields) are drawn by plain type; other type leaves them out.
  const flagged = FLAG_MARK.test(t.text)
  FLAG_MARK.lastIndex = 0
  // Flags on an arc: the flat line with its flags, bent as a picture.
  if (flagged && clampArc(t.arc) !== 0 && !styled(t)) return bendCanvas(renderFlagged(t), clampArc(t.arc))
  if (flagged && styled(t)) return renderType({ ...t, text: stripFlags(t.text) })
  if (clampArc(t.arc) !== 0) return renderArc(t)
  if (styled(t)) return renderStyled(t)
  if (flagged) return renderFlagged(t)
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

/** A flag's size in a line of type: about the height of the capitals, 4:3. */
function flagBox(size: number): { w: number; h: number; gap: number } {
  const h = size * 0.68
  return { w: (h * 4) / 3, h, gap: size * 0.28 }
}

/** Plain type with flags in its lines, each flag as tall as the capitals and centered on them. */
function renderFlagged(t: TextData): HTMLCanvasElement {
  const lines = (t.text || ' ').split('\n').map(flagSegments)
  const probe = ctx2d(createCanvas(1, 1))
  probe.font = fontString(t)
  probe.letterSpacing = `${t.letterSpacing}px`
  const fb = flagBox(t.size)
  // A flag the user loaded keeps its own shape (a pennant, a square), as tall as the others.
  const flagW = (f: string): number => {
    const img = flagImage(f)
    if (!img || !f.startsWith('img:') || !img.naturalHeight) return fb.w
    return fb.h * Math.max(0.5, Math.min(2.5, img.naturalWidth / img.naturalHeight))
  }
  const segW = (sg: { flag?: string; text?: string }): number => (sg.flag !== undefined ? flagW(sg.flag) + fb.gap : probe.measureText(sg.text ?? '').width)
  // A space next to a flag is taken up by the flag's gap.
  for (const l of lines)
    for (let i = 0; i < l.length; i++) {
      if (l[i].text === undefined) continue
      if (l[i - 1]?.flag !== undefined) l[i].text = l[i].text!.replace(/^ +/, '')
      if (l[i + 1]?.flag !== undefined) l[i].text = l[i].text!.replace(/ +$/, '')
    }
  // The gap after a flag at the end of a line isn't needed.
  const widths = lines.map((l) => l.reduce((a, sg) => a + segW(sg), 0) - (l[l.length - 1]?.flag !== undefined ? fb.gap : 0))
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
  const cap = t.size * 0.7
  lines.forEach((line, i) => {
    const maxW = w - pad * 2
    let x = pad + (t.align === 'center' ? (maxW - widths[i]) / 2 : t.align === 'right' ? maxW - widths[i] : 0)
    const y = pad + lineH * i + t.size * 0.92
    for (const sg of line) {
      if (sg.flag !== undefined) {
        const img = flagImage(sg.flag)
        const fy = y - cap / 2 - fb.h / 2
        const fw = flagW(sg.flag)
        if (img) g.drawImage(img, x, fy, fw, fb.h)
        // A thin edge, so a white flag still shows on a white car (not round a flag of its own shape).
        g.strokeStyle = 'rgba(0, 0, 0, 0.35)'
        g.lineWidth = Math.max(1, t.size * 0.02)
        if (img && !sg.flag.startsWith('img:')) g.strokeRect(x, fy, fw, fb.h)
        x += fw + fb.gap
        continue
      }
      const text = sg.text ?? ''
      if (stroke > 0 && t.strokeColor) {
        g.strokeStyle = t.strokeColor
        g.lineWidth = stroke * 2
        g.strokeText(text, x, y)
      }
      g.fillStyle = t.color
      g.fillText(text, x, y)
      x += probe.measureText(text).width
    }
  })
  return c
}

/**
 * A picture bent on an arc, as `renderArc` bends type: the width spans `arcDeg` degrees of a
 * circle through the picture's middle. Positive bends it up like a bridge, negative like a smile.
 * Drawn in thin upright strips, each turned to its place on the circle.
 */
export function bendCanvas(src: HTMLCanvasElement, arcDeg: number): HTMLCanvasElement {
  const W = src.width
  const H = src.height
  const a = (Math.abs(arcDeg) * Math.PI) / 180
  if (a < 1e-4 || W < 2) return src
  const R = W / a
  const up = arcDeg > 0
  const cy = H / 2
  const place = (x: number, y: number): [number, number] => {
    // (x, y) in the picture: its angle on the circle and its distance from the center.
    const th = (x - W / 2) / R
    const r = up ? R + (cy - y) : R - (cy - y)
    return up ? [r * Math.sin(th), -r * Math.cos(th)] : [r * Math.sin(th), r * Math.cos(th)]
  }
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (let i = 0; i <= 16; i++)
    for (const y of [0, H]) {
      const [px, py] = place((W * i) / 16, y)
      x0 = Math.min(x0, px)
      x1 = Math.max(x1, px)
      y0 = Math.min(y0, py)
      y1 = Math.max(y1, py)
    }
  const w = Math.min(16384, Math.ceil(x1 - x0) + 2)
  const h = Math.min(16384, Math.ceil(y1 - y0) + 2)
  const out = createCanvas(Math.max(1, w), Math.max(1, h))
  const g = ctx2d(out)
  const step = 2
  for (let x = 0; x < W; x += step) {
    const sw = Math.min(step, W - x)
    const th = (x + sw / 2 - W / 2) / R
    const [px, py] = place(x + sw / 2, cy)
    const c = Math.cos(up ? th : -th)
    const sn = Math.sin(up ? th : -th)
    g.setTransform(c, sn, -sn, c, px - x0 + 1, py - y0 + 1)
    // A little wider than the strip, so no gap shows between strips.
    g.drawImage(src, x, 0, sw, H, -sw / 2 - 0.5, -cy, sw + 1, H)
  }
  g.setTransform(1, 0, 0, 1, 0, 0)
  return out
}

/**
 * Type set on an arc (`t.arc`). Each letter is turned to follow the circle and keeps its place
 * along the line, so spacing and kerning stay as set. A slant and a width apply to each letter;
 * outlines and a shadow go round the bent type, so they keep one width all round.
 */
function renderArc(t: TextData): HTMLCanvasElement {
  const lines = (t.text || ' ').split('\n')
  const probe = ctx2d(createCanvas(1, 1))
  probe.font = fontString(t)
  probe.letterSpacing = `${t.letterSpacing}px`
  const st = Math.min(5, Math.max(0.2, t.stretch ?? 1))
  const k = Math.tan((Math.min(60, Math.max(-60, t.skew ?? 0)) * Math.PI) / 180)
  const lineH = t.size * 1.18
  // Letters by code point, so accents and emoji pairs aren't split.
  const chars = lines.map((l) => Array.from(l))
  const prefixes = chars.map((cs) => {
    const p = [0]
    for (let i = 1; i <= cs.length; i++) p.push(probe.measureText(cs.slice(0, i).join('')).width * st)
    return p
  })
  const widths = prefixes.map((p) => p[p.length - 1])
  const maxW = Math.max(1, ...widths)
  const glyphs: { ch: string; x: number; y: number; angle: number; w: number }[] = []
  chars.forEach((cs, li) => {
    const p = prefixes[li]
    const off = t.align === 'center' ? (maxW - widths[li]) / 2 : t.align === 'right' ? maxW - widths[li] : 0
    const placed = arcLine(letterMiddles(p, off), t.arc!, maxW, li, lineH, t.size * 0.6)
    placed.forEach((g, i) => glyphs.push({ ch: cs[i], ...g, w: p[i + 1] - p[i] }))
  })
  // The box: every letter's cell (ascent to descent, slanted) turned to its place.
  const asc = t.size * 0.92
  const desc = t.size * 0.26
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const g of glyphs) {
    const c = Math.cos(g.angle)
    const s = Math.sin(g.angle)
    for (const [lx, ly] of [
      [-g.w / 2, -asc],
      [g.w / 2, -asc],
      [-g.w / 2, desc],
      [g.w / 2, desc]
    ]) {
      const sxk = lx - k * ly
      const px = g.x + sxk * c - ly * s
      const py = g.y + sxk * s + ly * c
      x0 = Math.min(x0, px)
      x1 = Math.max(x1, px)
      y0 = Math.min(y0, py)
      y1 = Math.max(y1, py)
    }
  }
  if (!glyphs.length) {
    x0 = y0 = 0
    x1 = y1 = 1
  }
  const outlines = (t.outlines ?? []).filter((o) => o.width > 0)
  const reach = outlines.reduce((r, o) => r + o.width, 0)
  const stroke = Math.max(0, t.strokeWidth ?? 0)
  const sh = t.shadow
  const sx = sh ? Math.round(sh.x) : 0
  const sy = sh ? Math.round(sh.y) : 0
  const pad = Math.ceil(t.size * 0.1 + reach + stroke) + 2
  const ox = pad - x0 + Math.max(0, -sx)
  const oy = pad - y0 + Math.max(0, -sy)
  const w = Math.min(16384, Math.ceil(x1 - x0 + pad * 2 + Math.abs(sx)))
  const h = Math.min(16384, Math.ceil(y1 - y0 + pad * 2 + Math.abs(sy)))
  const type = createCanvas(Math.max(1, w), Math.max(1, h))
  const g = ctx2d(type, outlines.length > 0 || !!sh)
  g.font = fontString(t)
  g.letterSpacing = '0px'
  g.textBaseline = 'alphabetic'
  g.textAlign = 'center'
  g.lineJoin = 'round'
  const each = (draw: (ch: string) => void): void => {
    for (const gl of glyphs) {
      const c = Math.cos(gl.angle)
      const s = Math.sin(gl.angle)
      // Turned to the arc, then slanted and stretched about the letter's own baseline middle.
      g.setTransform(c, s, -s, c, ox + gl.x, oy + gl.y)
      g.transform(st, 0, -k, 1, 0, 0)
      draw(gl.ch)
    }
    g.setTransform(1, 0, 0, 1, 0, 0)
  }
  if (stroke > 0 && t.strokeColor && !outlines.length) {
    // All the strokes first, so no letter's stroke covers the one next to it.
    g.strokeStyle = t.strokeColor
    g.lineWidth = stroke * 2
    each((ch) => g.strokeText(ch, 0, 0))
  }
  g.fillStyle = t.color
  each((ch) => g.fillText(ch, 0, 0))
  if (!outlines.length && !sh) return type
  return addOutlines(type, g, type.width, type.height, outlines, reach, sh, sx, sy)
}

/**
 * Type with a slant, a width, outlines and a shadow. The glyphs are drawn slanted and stretched;
 * each outline is the area within its distance of them, so it keeps one width all round. The
 * outermost outline is drawn first, the type last. The box is the same for any text of the same
 * advance width, centered on it, so a number changed by the roster stays where it was.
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
  // The type alone, in its own color.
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
  return addOutlines(type, g, w, h, outlines, reach, sh, sx, sy)
}

/**
 * Adds the outlines and the shadow round type already drawn in `type`, whose box leaves room
 * for them. The outermost outline is drawn first, the type last.
 */
function addOutlines(
  type: HTMLCanvasElement,
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  outlines: TextOutline[],
  reach: number,
  sh: TextShadow | undefined,
  sx: number,
  sy: number
): HTMLCanvasElement {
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
      // Unpremultiplied color and alpha, each layer laid over the ones behind it.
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
