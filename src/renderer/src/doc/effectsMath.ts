// Pixel math behind the Layer Style effects that canvas can't draw by itself: distance from a
// shape's edge (for Bevel and Emboss) and the light falling on the bevel. Pure functions on
// typed arrays, so they are unit tested without a canvas.

/**
 * Distance in pixels from each pixel to the nearest pixel on the other side of the shape's
 * edge (alpha >= 128 is inside). `inside` gives distances for inside pixels (0 outside), and
 * `outside` for outside pixels (0 inside). Two-pass chamfer (3-4) distance, capped at `max`.
 */
export function edgeDistances(alpha: Uint8ClampedArray | Uint8Array, w: number, h: number, stride: number, max: number): { inside: Float32Array; outside: Float32Array } {
  const n = w * h
  const inside = new Float32Array(n)
  const outside = new Float32Array(n)
  const cap = max + 2
  for (let i = 0; i < n; i++) {
    const a = alpha[i * stride] >= 128
    inside[i] = a ? cap : 0
    outside[i] = a ? 0 : cap
  }
  chamfer(inside, w, h)
  chamfer(outside, w, h)
  // Subtract half a pixel so the edge sits between the two sides, and use the alpha's partial
  // coverage there so antialiased edges bevel smoothly.
  for (let i = 0; i < n; i++) {
    const a = alpha[i * stride] / 255
    if (inside[i] > 0) inside[i] = Math.max(0, inside[i] - 1 + a)
    if (outside[i] > 0) outside[i] = Math.max(0, outside[i] - a)
  }
  return { inside, outside }
}

function chamfer(d: Float32Array, w: number, h: number): void {
  const A = 1
  const B = Math.SQRT2
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      let v = d[i]
      if (v === 0) continue
      if (x > 0) v = Math.min(v, d[i - 1] + A)
      if (y > 0) {
        v = Math.min(v, d[i - w] + A)
        if (x > 0) v = Math.min(v, d[i - w - 1] + B)
        if (x < w - 1) v = Math.min(v, d[i - w + 1] + B)
      }
      d[i] = v
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x
      let v = d[i]
      if (v === 0) continue
      if (x < w - 1) v = Math.min(v, d[i + 1] + A)
      if (y < h - 1) {
        v = Math.min(v, d[i + w] + A)
        if (x < w - 1) v = Math.min(v, d[i + w + 1] + B)
        if (x > 0) v = Math.min(v, d[i + w - 1] + B)
      }
      d[i] = v
    }
  }
}

export type BevelStyleName = 'inner bevel' | 'outer bevel' | 'emboss' | 'pillow emboss' | 'stroke emboss'
export type BevelTechniqueName = 'smooth' | 'chisel hard' | 'chisel soft'

export interface BevelParams {
  style: BevelStyleName
  technique: BevelTechniqueName
  /** Bevel width in pixels. */
  size: number
  /** Photoshop's Depth, 1..1000 (%). */
  depth: number
  up: boolean
  /** Light angle in degrees (Photoshop's: 90 is from above, 120 from the upper left). */
  angle: number
  /** Light altitude in degrees above the surface. */
  altitude: number
}

function ramp(t: number, technique: BevelTechniqueName): number {
  const c = t < 0 ? 0 : t > 1 ? 1 : t
  // Smooth rounds the bevel off; chisel keeps a straight slope.
  return technique === 'smooth' ? Math.sin((c * Math.PI) / 2) : c
}

/** The bevel's height (0 low, 1 high) at a pixel, from its distances to the edge. */
export function bevelHeight(din: number, dout: number, p: BevelParams): number {
  const s = Math.max(0.5, p.size)
  switch (p.style) {
    case 'outer bevel':
      return din > 0 ? 1 : 1 - ramp(dout / s, p.technique)
    case 'emboss':
      return din > 0 ? 0.5 + 0.5 * ramp(din / (s / 2), p.technique) : 0.5 - 0.5 * ramp(dout / (s / 2), p.technique)
    case 'pillow emboss':
      return din > 0 ? ramp(din / (s / 2), p.technique) : ramp(dout / (s / 2), p.technique)
    default:
      return din > 0 ? ramp(din / s, p.technique) : 0
  }
}

/**
 * Highlight and shadow strength (0..255) for every pixel of a w x h area, from the shape's
 * edge distances. Flat areas get neither; slopes facing the light get highlight.
 */
export function bevelShading(inside: Float32Array, outside: Float32Array, w: number, h: number, p: BevelParams): { highlight: Uint8ClampedArray; shadow: Uint8ClampedArray } {
  const n = w * h
  const height = new Float32Array(n)
  for (let i = 0; i < n; i++) height[i] = bevelHeight(inside[i], outside[i], p)
  const k = (Math.max(0.5, p.size) * Math.max(1, p.depth)) / 100 / (p.style === 'emboss' || p.style === 'pillow emboss' ? 0.5 : 1)
  const sign = p.up ? 1 : -1
  const a = (p.angle * Math.PI) / 180
  const alt = (Math.min(90, Math.max(0, p.altitude)) * Math.PI) / 180
  // Light direction in screen space (y grows downward).
  const lx = Math.cos(a) * Math.cos(alt)
  const ly = -Math.sin(a) * Math.cos(alt)
  const lz = Math.sin(alt)
  const highlight = new Uint8ClampedArray(n)
  const shadow = new Uint8ClampedArray(n)
  const hiRange = Math.max(0.15, 1 - lz)
  const shRange = Math.max(0.15, lz)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      const l = height[x > 0 ? i - 1 : i]
      const r = height[x < w - 1 ? i + 1 : i]
      const u = height[y > 0 ? i - w : i]
      const d = height[y < h - 1 ? i + w : i]
      const gx = ((r - l) / 2) * k * sign
      const gy = ((d - u) / 2) * k * sign
      if (gx === 0 && gy === 0) continue
      // Surface normal (-gx, -gy, 1), normalized.
      const len = Math.sqrt(gx * gx + gy * gy + 1)
      const dot = (-gx * lx - gy * ly + lz) / len
      const s = dot - lz
      if (s > 0) highlight[i] = Math.round(Math.min(1, s / hiRange) * 255)
      else shadow[i] = Math.round(Math.min(1, -s / shRange) * 255)
    }
  }
  return { highlight, shadow }
}

export interface UiStop {
  /** 0..1 along the gradient. */
  location: number
  /** #rrggbb */
  color: string
  /** 0..1 */
  opacity: number
}

interface PsdColorStop {
  color: unknown
  location: number
}
interface PsdOpacityStop {
  opacity: number
  location: number
}

function hexRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return [0, 0, 0]
  const v = parseInt(m[1], 16)
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255]
}

function toHex(r: number, g: number, b: number): string {
  return '#' + [r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')
}

function normLoc(l: number): number {
  const v = l > 1 ? l / 4096 : l
  return Math.min(1, Math.max(0, v))
}

function sampleColor(stops: { location: number; rgb: [number, number, number] }[], t: number): [number, number, number] {
  if (stops.length === 0) return [0, 0, 0]
  if (t <= stops[0].location) return stops[0].rgb
  for (let i = 1; i < stops.length; i++) {
    const b = stops[i]
    if (t <= b.location) {
      const a = stops[i - 1]
      const f = b.location === a.location ? 1 : (t - a.location) / (b.location - a.location)
      return [0, 1, 2].map((k) => a.rgb[k] + (b.rgb[k] - a.rgb[k]) * f) as [number, number, number]
    }
  }
  return stops[stops.length - 1].rgb
}

function sampleOpacity(stops: { location: number; opacity: number }[], t: number): number {
  if (stops.length === 0) return 1
  if (t <= stops[0].location) return stops[0].opacity
  for (let i = 1; i < stops.length; i++) {
    const b = stops[i]
    if (t <= b.location) {
      const a = stops[i - 1]
      const f = b.location === a.location ? 1 : (t - a.location) / (b.location - a.location)
      return a.opacity + (b.opacity - a.opacity) * f
    }
  }
  return stops[stops.length - 1].opacity
}

/**
 * One list of stops (color and opacity at each place) from Photoshop's separate color and
 * opacity stops. `rgbOf` turns a PSD color into RGB.
 */
export function mergeStops(colorStops: PsdColorStop[] | undefined, opacityStops: PsdOpacityStop[] | undefined, rgbOf: (c: unknown) => { r: number; g: number; b: number }): UiStop[] {
  const cs = (colorStops ?? []).map((s) => {
    const c = rgbOf(s.color)
    return { location: normLoc(s.location), rgb: [c.r, c.g, c.b] as [number, number, number] }
  })
  cs.sort((a, b) => a.location - b.location)
  const os = (opacityStops ?? []).map((s) => ({ location: normLoc(s.location), opacity: Math.min(1, Math.max(0, s.opacity)) }))
  os.sort((a, b) => a.location - b.location)
  const locs = [...new Set([...cs.map((s) => s.location), ...os.map((s) => s.location)])].sort((a, b) => a - b)
  if (locs.length === 0) return []
  return locs.map((t) => {
    const [r, g, b] = sampleColor(cs, t)
    return { location: t, color: toHex(r, g, b), opacity: sampleOpacity(os, t) }
  })
}

/** Photoshop's color and opacity stops from one list of stops. */
export function splitStops(stops: UiStop[]): { colorStops: { color: { r: number; g: number; b: number }; location: number; midpoint: number }[]; opacityStops: { opacity: number; location: number; midpoint: number }[] } {
  const sorted = [...stops].sort((a, b) => a.location - b.location)
  return {
    colorStops: sorted.map((s) => {
      const [r, g, b] = hexRgb(s.color)
      return { color: { r, g, b }, location: s.location, midpoint: 50 }
    }),
    opacityStops: sorted.map((s) => ({ opacity: s.opacity, location: s.location, midpoint: 50 }))
  }
}
