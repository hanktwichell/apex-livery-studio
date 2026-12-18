// Curved text: where each letter of a line goes when the type is set on an arc.
// Kept free of the DOM so it can be tested on its own.

/** The most a line can bend, in degrees either way (a full circle). */
export const MAX_ARC = 360

/** The arc as stored, held to the range the editor allows. 0 means straight type. */
export function clampArc(arc: number | undefined): number {
  if (!arc || !Number.isFinite(arc)) return 0
  return Math.max(-MAX_ARC, Math.min(MAX_ARC, arc))
}

/** One letter set on the arc: its baseline middle, and its turn in radians (clockwise). */
export interface ArcGlyph {
  x: number
  y: number
  angle: number
}

/**
 * The radius of the baseline of the first line. The widest line spans `arc` degrees of it, so
 * the bend doesn't change when the type is resized (radius and width scale together).
 */
export function arcRadius(arcDeg: number, widest: number): number {
  const a = (Math.abs(clampArc(arcDeg)) * Math.PI) / 180
  if (a === 0) return Infinity
  return Math.max(1, widest) / a
}

/**
 * Places the letters of one line on the arc. `mids` are the middles of the letters along the
 * line, set flat (0 at the left end of the widest line, already aligned). Positive arcs bend
 * the type up like a bridge, with the circle's centre below; negative arcs bend it down like a
 * smile, with the centre above. Lines below the first sit on circles further down, so every
 * line keeps the same centre and the letters keep their spacing along their own line.
 * The circle's centre is at (0, 0).
 */
export function arcLine(mids: number[], arcDeg: number, widest: number, lineIndex: number, lineHeight: number, minRadius: number): ArcGlyph[] {
  const arc = clampArc(arcDeg)
  const R = arcRadius(arc, widest)
  const up = arc > 0
  const r = Math.max(minRadius, up ? R - lineIndex * lineHeight : R + lineIndex * lineHeight)
  const half = Math.max(1, widest) / 2
  return mids.map((m) => {
    const th = (m - half) / r
    return up ? { x: r * Math.sin(th), y: -r * Math.cos(th), angle: th } : { x: r * Math.sin(th), y: r * Math.cos(th), angle: -th }
  })
}

/** Middles of each letter from the line's widths up to and after it (`prefix[i]` is the width of the first i letters). */
export function letterMiddles(prefix: number[], offset: number): number[] {
  const out: number[] = []
  for (let i = 0; i + 1 < prefix.length; i++) out.push(offset + (prefix[i] + prefix[i + 1]) / 2)
  return out
}
