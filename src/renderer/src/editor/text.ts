import { createCanvas, ctx2d } from '../doc/document'
import type { PixelLayer, TextData } from '../doc/types'

// Text layers: the text's settings are kept on the layer and its canvas is redrawn from them.

export const FONTS = [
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

export function defaultText(color: string): TextData {
  return { text: 'TEXT', font: 'Arial Black', size: 160, bold: false, italic: true, color, align: 'left', letterSpacing: 0 }
}

function fontString(t: TextData): string {
  return `${t.italic ? 'italic ' : ''}${t.bold ? 'bold ' : ''}${Math.max(1, t.size)}px "${t.font}", Arial, sans-serif`
}

/** Draws the text into a canvas just big enough for it. */
export function renderText(t: TextData): HTMLCanvasElement {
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

/** Redraws a text layer after its settings change, keeping it anchored where it was. */
export function updateTextLayer(layer: PixelLayer, t: TextData): void {
  const old = layer.canvas
  const c = renderText(t)
  const anchorX = t.align === 'center' ? layer.x + old.width / 2 : t.align === 'right' ? layer.x + old.width : layer.x
  layer.textData = t
  layer.canvas = c
  layer.x = Math.round(t.align === 'center' ? anchorX - c.width / 2 : t.align === 'right' ? anchorX - c.width : anchorX)
}
