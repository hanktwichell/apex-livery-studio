import { createCanvas, ctx2d } from '../doc/document'
import type { Rect } from '../doc/types'
import { parseColor } from './pixels'
import { lmuCarbonImage } from './lmuCarbon'

// Built-in patterns for New Pattern Layer: tiles drawn in the foreground and background
// colors at any scale (GIMP's and Krita's pattern fills), plus a halftone fade drawn across
// the area. Livery staples: carbon weave, honeycomb, checks, stripes, camo. The first carbon is
// LMU's own texture in its own colors; the second is drawn in the chosen colors.

export interface PatternDef {
  id: string
  label: string
  /** Draws one tile of `s` pixels (the scale) with colors a (foreground) and b (background). */
  tile?: (s: number, a: string, b: string) => HTMLCanvasElement
  /** Patterns drawn across the whole area instead of tiled. */
  area?: (g: CanvasRenderingContext2D, r: Rect, s: number, a: string, b: string, angle: number) => void
}

function tile(w: number, h: number, bg: string | null, draw: (g: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const c = createCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)))
  const g = ctx2d(c)
  if (bg) {
    g.fillStyle = bg
    g.fillRect(0, 0, c.width, c.height)
  }
  draw(g)
  return c
}

function mix(a: string, b: string, t: number): string {
  const ca = parseColor(a)
  const cb = parseColor(b)
  return `rgb(${ca.map((v, i) => Math.round(v + (cb[i] - v) * t)).join(',')})`
}

function seeded(seed: number): () => number {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

function twill(s: number, a: string, b: string): HTMLCanvasElement {
  const n = 4
  const cell = Math.max(2, s / n)
  return tile(cell * n, cell * n, b, (g) => {
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const vertical = (x + y) % 4 < 2
        const grad = vertical ? g.createLinearGradient(x * cell, 0, (x + 1) * cell, 0) : g.createLinearGradient(0, y * cell, 0, (y + 1) * cell)
        grad.addColorStop(0, mix(a, b, 0.75))
        grad.addColorStop(0.5, a)
        grad.addColorStop(1, mix(a, b, 0.75))
        g.fillStyle = grad
        g.fillRect(x * cell + 0.5, y * cell + 0.5, cell - 1, cell - 1)
      }
  })
}

// Start loading LMU's carbon so it is ready when the dialog opens.
lmuCarbonImage()

export const PATTERNS: PatternDef[] = [
  {
    id: 'carbon',
    label: "Carbon fiber (LMU's texture)",
    // The texture holds 3 twill repeats a side; the scale is one repeat, as for the twill below.
    tile: (s, a, b) => {
      const img = lmuCarbonImage()
      if (!img) return twill(s, a, b)
      const size = Math.max(6, Math.round(s * 3))
      return tile(size, size, null, (g) => {
        g.imageSmoothingQuality = 'high'
        g.drawImage(img, 0, 0, size, size)
        // Darkened as LMU's carbon shader does (the 3D view's 0.35 in linear light).
        g.fillStyle = 'rgba(0,0,0,0.38)'
        g.fillRect(0, 0, size, size)
      })
    }
  },
  {
    id: 'carbon-twill',
    label: 'Carbon fiber (2x2 twill, your colors)',
    tile: (s, a, b) => twill(s, a, b)
  },
  {
    id: 'hex',
    label: 'Honeycomb',
    tile: (s, a, b) => {
      const r = s / 2
      const w = Math.sqrt(3) * r
      const h = 3 * r
      return tile(w, h, b, (g) => {
        g.strokeStyle = a
        g.lineWidth = Math.max(1, s * 0.08)
        const hexAt = (cx: number, cy: number): void => {
          g.beginPath()
          for (let i = 0; i < 6; i++) {
            const ang = Math.PI / 6 + (i * Math.PI) / 3
            const px = cx + r * Math.cos(ang)
            const py = cy + r * Math.sin(ang)
            if (i) g.lineTo(px, py)
            else g.moveTo(px, py)
          }
          g.closePath()
          g.stroke()
        }
        for (const [cx, cy] of [
          [0, 0],
          [w, 0],
          [w / 2, h / 2],
          [0, h],
          [w, h]
        ])
          hexAt(cx, cy)
      })
    }
  },
  {
    id: 'checker',
    label: 'Checkers',
    tile: (s, a, b) =>
      tile(s * 2, s * 2, b, (g) => {
        g.fillStyle = a
        g.fillRect(0, 0, s, s)
        g.fillRect(s, s, s, s)
      })
  },
  {
    id: 'stripes',
    label: 'Diagonal stripes',
    tile: (s, a, b) =>
      tile(s * 2, s * 2, b, (g) => {
        g.fillStyle = a
        const w = s * 2
        g.beginPath()
        g.moveTo(0, 0)
        g.lineTo(s, 0)
        g.lineTo(0, s)
        g.closePath()
        g.moveTo(w, 0)
        g.lineTo(w, s)
        g.lineTo(s, w)
        g.lineTo(0, w)
        g.closePath()
        g.fill()
      })
  },
  {
    id: 'pinstripe',
    label: 'Pinstripes',
    tile: (s, a, b) =>
      tile(s, 4, b, (g) => {
        g.fillStyle = a
        g.fillRect(0, 0, Math.max(1, s * 0.12), 4)
      })
  },
  {
    id: 'dots',
    label: 'Polka dots',
    tile: (s, a, b) =>
      tile(s * 2, s * 2, b, (g) => {
        g.fillStyle = a
        for (const [x, y] of [
          [s / 2, s / 2],
          [s * 1.5, s * 1.5]
        ]) {
          g.beginPath()
          g.arc(x, y, s * 0.32, 0, Math.PI * 2)
          g.fill()
        }
      })
  },
  {
    id: 'chevron',
    label: 'Chevrons',
    tile: (s, a, b) =>
      tile(s * 2, s, b, (g) => {
        g.strokeStyle = a
        g.lineWidth = s * 0.3
        g.lineJoin = 'miter'
        for (const dy of [-s, 0, s]) {
          g.beginPath()
          g.moveTo(-s * 0.1, s * 0.75 + dy)
          g.lineTo(s, s * 0.25 + dy)
          g.lineTo(s * 2.1, s * 0.75 + dy)
          g.stroke()
        }
      })
  },
  {
    id: 'camo',
    label: 'Camouflage',
    tile: (s, a, b) => {
      const size = s * 6
      const mid = mix(a, b, 0.5)
      return tile(size, size, b, (g) => {
        const r = seeded(7)
        for (const col of [mid, a, mix(a, '#000000', 0.35)]) {
          g.fillStyle = col
          for (let i = 0; i < 9; i++) {
            const cx = r() * size
            const cy = r() * size
            const rad = s * (0.5 + r() * 0.9)
            for (const ox of [-size, 0, size])
              for (const oy of [-size, 0, size]) {
                g.beginPath()
                for (let k = 0; k <= 10; k++) {
                  const ang = (k / 10) * Math.PI * 2
                  const rr = rad * (0.7 + 0.5 * Math.sin(ang * 3 + i))
                  const px = cx + ox + Math.cos(ang) * rr * 1.4
                  const py = cy + oy + Math.sin(ang) * rr
                  if (k) g.lineTo(px, py)
                  else g.moveTo(px, py)
                }
                g.fill()
              }
          }
        }
      })
    }
  },
  {
    id: 'digital-camo',
    label: 'Digital camo',
    tile: (s, a, b) => {
      const n = 16
      const cell = Math.max(1, s / 4)
      const mid = mix(a, b, 0.5)
      return tile(cell * n, cell * n, b, (g) => {
        const r = seeded(11)
        for (let y = 0; y < n; y++)
          for (let x = 0; x < n; x++) {
            const v = r()
            if (v < 0.3) continue
            g.fillStyle = v < 0.6 ? mid : v < 0.85 ? a : mix(a, '#000000', 0.35)
            g.fillRect(x * cell, y * cell, cell, cell)
          }
      })
    }
  },
  {
    id: 'grain',
    label: 'Grain (noise)',
    tile: (s, a, b) => {
      const size = Math.max(64, Math.round(s * 4))
      const c = createCanvas(size, size)
      const g = ctx2d(c, true)
      const img = g.createImageData(size, size)
      const ca = parseColor(a)
      const cb = parseColor(b)
      const r = seeded(3)
      for (let i = 0; i < img.data.length; i += 4) {
        const t = r()
        img.data[i] = cb[0] + (ca[0] - cb[0]) * t
        img.data[i + 1] = cb[1] + (ca[1] - cb[1]) * t
        img.data[i + 2] = cb[2] + (ca[2] - cb[2]) * t
        img.data[i + 3] = 255
      }
      g.putImageData(img, 0, 0)
      return c
    }
  },
  {
    id: 'halftone',
    label: 'Halftone fade',
    area: (g, r, s, a, b, angle) => {
      g.fillStyle = b
      g.fillRect(r.x, r.y, r.w, r.h)
      g.fillStyle = a
      const ang = (angle * Math.PI) / 180
      const dx = Math.cos(ang)
      const dy = Math.sin(ang)
      // Fade along the angle: full dots at the start, none at the end.
      const proj = (x: number, y: number): number => (x - r.x) * dx + (y - r.y) * dy
      const corners = [proj(r.x, r.y), proj(r.x + r.w, r.y), proj(r.x, r.y + r.h), proj(r.x + r.w, r.y + r.h)]
      const p0 = Math.min(...corners)
      const p1 = Math.max(...corners)
      for (let y = r.y; y < r.y + r.h + s; y += s) {
        const row = Math.round((y - r.y) / s)
        for (let x = r.x + (row % 2 ? s / 2 : 0); x < r.x + r.w + s; x += s) {
          const t = 1 - (proj(x, y) - p0) / Math.max(1, p1 - p0)
          const rad = (s / 2) * 1.05 * Math.sqrt(Math.max(0, t))
          if (rad < 0.4) continue
          g.beginPath()
          g.arc(x, y, rad, 0, Math.PI * 2)
          g.fill()
        }
      }
    }
  }
]

export interface PatternOptions {
  id: string
  scale: number
  angle: number
  fg: string
  /** Null leaves the background transparent. */
  bg: string | null
}

/** Draws a pattern over an area of a document-size canvas. */
export function drawPattern(target: HTMLCanvasElement, area: Rect, o: PatternOptions): void {
  const def = PATTERNS.find((p) => p.id === o.id) ?? PATTERNS[0]
  const g = ctx2d(target)
  const bg = o.bg ?? 'rgba(0,0,0,0)'
  g.save()
  g.beginPath()
  g.rect(area.x, area.y, area.w, area.h)
  g.clip()
  if (def.area) {
    def.area(g, area, o.scale, o.fg, o.bg ?? 'rgba(0,0,0,0)', o.angle)
  } else if (def.tile) {
    const t = def.tile(o.scale, o.fg, bg)
    const pat = g.createPattern(t, 'repeat')!
    const m = new DOMMatrix().translateSelf(area.x, area.y).rotateSelf(o.angle)
    pat.setTransform(m)
    g.fillStyle = pat
    g.fillRect(area.x, area.y, area.w, area.h)
  }
  g.restore()
}
