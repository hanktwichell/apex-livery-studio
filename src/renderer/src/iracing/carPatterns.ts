// Car patterns: iRacing's template .psd files hide a "Car Patterns" group of about two dozen
// designs for that car, each laid out across every panel of the sheet. They are color keyed:
// red is the first color, green the second, blue the third, and mixes between them are
// gradients. Recolored with three colors, one is a base livery that already lines up on the
// car. The idea and the recoloring follow Clearcoat (OblivionsPeak/clearcoat), used with its
// developer's agreement.

import type { Layer, PixelLayer } from '../doc/types'

export const DEFAULT_PATTERN_COLORS: [string, string, string] = ['#e8e6e1', '#1a6cff', '#ffffff']

const LAYER_RE = /car_pattern_\d+/i
const GROUP_RE = /pattern/i
// "_spec" layers next to them are spec maps, not designs.
const SKIP_RE = /spec/i

/** The pattern layers in a document, in stack order from the top. */
export function findCarPatterns(children: Layer[], inGroup = false, out: PixelLayer[] = []): PixelLayer[] {
  for (const l of [...children].reverse()) {
    if (l.kind === 'group') findCarPatterns(l.children, inGroup || GROUP_RE.test(l.name), out)
    else if (l.kind === 'pixel' && (inGroup || LAYER_RE.test(l.name)) && !SKIP_RE.test(l.name) && l.canvas.width > 1) out.push(l)
  }
  return out
}

function hexRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  const v = m ? parseInt(m[1], 16) : 0
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255]
}

/**
 * Recolors keyed RGBA pixels in place: each pixel's red, green and blue weigh the three colors.
 * Black counts as the first color; alpha is kept.
 */
export function recolorPixels(data: Uint8ClampedArray, colors: [string, string, string]): Uint8ClampedArray {
  const [c1, c2, c3] = colors.map(hexRgb)
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue
    const wr = data[i]
    const wg = data[i + 1]
    const wb = data[i + 2]
    const s = wr + wg + wb
    if (s === 0) {
      data[i] = c1[0]
      data[i + 1] = c1[1]
      data[i + 2] = c1[2]
      continue
    }
    data[i] = (wr * c1[0] + wg * c2[0] + wb * c3[0]) / s
    data[i + 1] = (wr * c1[1] + wg * c2[1] + wb * c3[1]) / s
    data[i + 2] = (wr * c1[2] + wg * c2[2] + wb * c3[2]) / s
  }
  return data
}

/** A short name for a pattern layer: car_pattern_007.tga becomes Pattern 7. */
export function patternLabel(name: string, index: number): string {
  const m = /car_pattern_0*(\d+)/i.exec(name)
  return m ? `Pattern ${m[1]}` : name.replace(/\.(tga|png|psd)$/i, '') || `Pattern ${index + 1}`
}
