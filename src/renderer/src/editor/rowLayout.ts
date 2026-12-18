// Row: puts logos in a line, evenly, at the same visible size. Logos come in every shape, so a
// wide wordmark and a round crest are sized by their visible pixels (their alpha bounds), not by
// their layer boxes. Based on the sponsor row in Clearcoat (OblivionsPeak/clearcoat), used with
// its developer's agreement.

import type { Rect } from '../doc/types'

export type RowDirection = 'horizontal' | 'vertical'
/** even: the same gap between logos; centers: the same distance between their centers. */
export type RowSpacing = 'even' | 'centers'
export type RowAlign = 'center' | 'start' | 'end'

export interface RowOptions {
  direction: RowDirection
  spacing: RowSpacing
  align: RowAlign
  /** Smallest gap, as a share of the shared size (even spacing). */
  minGap?: number
  /** How much of its slot a logo may fill (centers spacing). */
  fill?: number
}

export interface RowPlace {
  /** Scale to apply about the logo's own center. */
  scale: number
  /** Where the visible box's center goes, in document pixels. */
  cx: number
  cy: number
}

/**
 * Places each visible box (document pixels) in `rect`, in the order given. All boxes get the
 * same height in a horizontal row (the same width in a vertical one), as large as fits.
 */
export function layoutRow(boxes: Rect[], rect: Rect, o: RowOptions): RowPlace[] {
  const n = boxes.length
  if (!n) return []
  const horiz = o.direction !== 'vertical'
  const minGap = o.minGap ?? 0.3
  const fill = o.fill ?? 0.85
  const mainLen = horiz ? rect.w : rect.h
  const crossLen = horiz ? rect.h : rect.w
  const mainStart = horiz ? rect.x : rect.y
  const crossStart = horiz ? rect.y : rect.x
  // Length along the row for each unit across it.
  const aspects = boxes.map((b) => Math.max(1e-6, horiz ? b.w : b.h) / Math.max(1e-6, horiz ? b.h : b.w))
  const sum = aspects.reduce((a, b) => a + b, 0)
  let size =
    o.spacing === 'centers' ? Math.min(crossLen, ...aspects.map((a) => ((mainLen / n) * fill) / a)) : Math.min(crossLen, mainLen / (sum + minGap * Math.max(0, n - 1)))
  size = Math.max(1e-3, size)
  const lens = aspects.map((a) => a * size)
  const mains: number[] = []
  if (o.spacing === 'centers' || n === 1) {
    const slot = mainLen / n
    for (let i = 0; i < n; i++) mains.push(mainStart + slot * (i + 0.5))
  } else {
    const gap = (mainLen - lens.reduce((a, b) => a + b, 0)) / (n - 1)
    let at = mainStart
    for (let i = 0; i < n; i++) {
      mains.push(at + lens[i] / 2)
      at += lens[i] + gap
    }
  }
  const cross = o.align === 'start' ? crossStart + size / 2 : o.align === 'end' ? crossStart + crossLen - size / 2 : crossStart + crossLen / 2
  return boxes.map((b, i) => ({
    scale: size / Math.max(1e-6, horiz ? b.h : b.w),
    cx: horiz ? mains[i] : cross,
    cy: horiz ? cross : mains[i]
  }))
}

/** The box around all of them. */
export function unionRect(rects: Rect[]): Rect | null {
  if (!rects.length) return null
  const x0 = Math.min(...rects.map((r) => r.x))
  const y0 = Math.min(...rects.map((r) => r.y))
  const x1 = Math.max(...rects.map((r) => r.x + r.w))
  const y1 = Math.max(...rects.map((r) => r.y + r.h))
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }
}

/** Left to right (or top to bottom), by the visible boxes' centers. */
export function rowOrder(boxes: Rect[], direction: RowDirection): number[] {
  const key = (b: Rect): number => (direction === 'vertical' ? b.y + b.h / 2 : b.x + b.w / 2)
  return boxes.map((_, i) => i).sort((a, b) => key(boxes[a]) - key(boxes[b]))
}
