// Fades: a layer breaks up along one direction, the way race liveries fade out. Dots, bars and
// scanlines shrink to nothing, a torn edge rips off in slivers, and a glitch cuts the end into
// shifted rows that drop out. Dots, bars, scanlines and the torn edge are drawn into the layer's
// mask, so finishes in the region or spec map follow them and the layer itself is untouched.
// The geometry and noise are based on the fades in Clearcoat (OblivionsPeak/clearcoat), used
// with its developer's agreement.

import type { Rect } from '../doc/types'

export type FadeStyle = 'dots' | 'lines' | 'scan' | 'rip' | 'glitch'

export const FADE_STYLES: { id: FadeStyle; label: string }[] = [
  { id: 'dots', label: 'Halftone dots' },
  { id: 'lines', label: 'Bars' },
  { id: 'scan', label: 'Scanlines' },
  { id: 'rip', label: 'Torn edge' },
  { id: 'glitch', label: 'Glitch' }
]

export interface FadeOptions {
  style: FadeStyle
  /** Direction the layer fades toward, in degrees: 0 right, 90 down, 180 left, 270 up. */
  angle: number
  /** How much of the layer, from the far end, breaks up (0 to 100). */
  length: number
  /** Dot, bar or row size in pixels. */
  cell: number
  /** Picks the tear or glitch pattern. */
  seed: number
  /** Glitch only: red and blue drawn this many pixels apart. */
  split?: number
}

export const DEFAULT_FADE: FadeOptions = { style: 'dots', angle: 0, length: 50, cell: 14, seed: 1 }

export interface FadeBand {
  /** Along the fade: u0 at the start of the layer, u1 at its far end; solid up to uStart. */
  u0: number
  u1: number
  uStart: number
  /** Across the fade. */
  v0: number
  v1: number
  /** The fade direction. */
  dx: number
  dy: number
}

export function clampCell(cell: number): number {
  return Math.max(4, Math.min(64, Math.round(cell) || 14))
}

/** The band a rectangle covers along the fade direction. */
export function fadeBand(rect: Rect, angleDeg: number, lengthPct: number): FadeBand {
  const a = (angleDeg * Math.PI) / 180
  const dx = Math.cos(a)
  const dy = Math.sin(a)
  let u0 = Infinity
  let u1 = -Infinity
  let v0 = Infinity
  let v1 = -Infinity
  for (const [x, y] of [
    [rect.x, rect.y],
    [rect.x + rect.w, rect.y],
    [rect.x, rect.y + rect.h],
    [rect.x + rect.w, rect.y + rect.h]
  ]) {
    const u = x * dx + y * dy
    const v = -x * dy + y * dx
    u0 = Math.min(u0, u)
    u1 = Math.max(u1, u)
    v0 = Math.min(v0, v)
    v1 = Math.max(v1, v)
  }
  const f = Math.max(0, Math.min(100, lengthPct)) / 100
  return { u0, u1, v0, v1, uStart: u1 - (u1 - u0) * f, dx, dy }
}

/**
 * How big a dot is at u, as a share of a full one: full where the fade starts, nothing at the
 * end. The square root keeps the covered area falling evenly.
 */
export function fadeDotFrac(u: number, band: FadeBand): number {
  const span = band.u1 - band.uStart
  if (span <= 0) return u < band.u1 ? 1 : 0
  const t = (band.u1 - u) / span
  return t <= 0 ? 0 : t >= 1 ? 1 : Math.sqrt(t)
}

function latticeHash(seed: number, i: number, k: number): number {
  let h = (seed ^ Math.imul(i | 0, 0x9e3779b1) ^ Math.imul((k | 0) + 1, 0x85ebca77)) >>> 0
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d)
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39)
  h ^= h >>> 15
  return (h >>> 0) / 4294967296
}

export function seededRng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Value noise from -1 to 1, with sharp creases, the same for the same seed and t. */
export function ripNoise(seed: number, t: number, octaves = 3, persistence = 0.5): number {
  let sum = 0
  let norm = 0
  let amp = 1
  let f = 1
  for (let k = 0; k < octaves; k++) {
    const x = t * f
    const i = Math.floor(x)
    const fr = x - i
    const a = latticeHash(seed, i, k) * 2 - 1
    const b = latticeHash(seed, i + 1, k) * 2 - 1
    sum += (a + (b - a) * fr) * amp
    norm += amp
    amp *= persistence
    f *= 2
  }
  return sum / norm
}

/** How far into the band the tear can reach. */
export const RIP_DEPTH = 0.7

/** The torn edge, sampled across the band: u is always between uStart and uStart + RIP_DEPTH of the band. */
export function ripProfile(seed: number, band: FadeBand, cell: number): { u: number; v: number }[] {
  const L = Math.max(0, band.u1 - band.uStart)
  const step = Math.max(1.5, cell / 5)
  const wave = cell * 8
  const pts: { u: number; v: number }[] = []
  for (let v = band.v0 - cell; v <= band.v1 + cell + step; v += step) {
    pts.push({ v, u: band.uStart + L * RIP_DEPTH * 0.5 * (1 + ripNoise(seed, v / wave, 4, 0.55)) })
  }
  return pts
}

export interface Shred {
  u: number
  v: number
  w: number
  h: number
  rot: number
  skew: [number, number, number, number]
}

/** Slivers torn off past the edge, fewer toward the end. */
export function ripShreds(seed: number, band: FadeBand, cell: number): Shred[] {
  const L = Math.max(0, band.u1 - band.uStart)
  const span = band.v1 - band.v0 + cell * 2
  if (L <= 0 || span <= 0) return []
  const rng = seededRng(seed ^ 0x5bd1e995)
  const wave = cell * 8
  const candidates = Math.min(6000, Math.round(((L * span) / (cell * cell)) * 0.25))
  const out: Shred[] = []
  for (let i = 0; i < candidates; i++) {
    const t = rng()
    const keep = rng()
    const v = band.v0 - cell + rng() * span
    const w = cell * (0.25 + rng() * 1.3)
    const h = cell * (0.08 + rng() * 0.4)
    const rot = (rng() - 0.5) * 0.9
    const skew = [rng(), rng(), rng(), rng()].map((x) => (x - 0.5) * 0.8) as Shred['skew']
    if (keep > (1 - t) * (1 - t)) continue
    const edge = band.uStart + L * RIP_DEPTH * 0.5 * (1 + ripNoise(seed, v / wave, 4, 0.55))
    out.push({ u: edge + w * 0.6 + t * Math.max(0, band.u1 - edge - w * 0.6), v, w, h, rot, skew })
  }
  return out
}

export interface GlitchStrip {
  v: number
  h: number
  segs: { u: number; w: number; shift: number; keep: boolean }[]
}

/**
 * Rows across the band, each cut into runs that shift along the fade more toward the end and
 * drop out more often toward it. Whole pixels, so nothing is resampled.
 */
export function glitchSlices(seed: number, band: FadeBand, cell: number): GlitchStrip[] {
  const L = Math.max(0, band.u1 - band.uStart)
  const vA = Math.floor(band.v0 - cell)
  const vB = band.v1 + cell
  const rng = seededRng(seed ^ 0x27d4eb2f)
  const maxShift = Math.max(cell, Math.min(L * 0.35, cell * 8))
  const strips: GlitchStrip[] = []
  if (L <= 0) return strips
  for (let v = vA; v < vB; ) {
    const r = rng()
    const h = Math.max(1, Math.round(cell * (0.5 + 2.5 * r * r)))
    const dir = rng() < 0.3 ? 0 : rng() < 0.5 ? -1 : 1
    const amt = 0.2 + rng() * 0.8
    const segs: GlitchStrip['segs'] = []
    for (let u = Math.floor(band.uStart); u < band.u1; ) {
      const w = Math.max(1, Math.min(Math.ceil(band.u1 - u), Math.round(cell * (6 + rng() * 14))))
      const t = (u + w / 2 - band.uStart) / L
      segs.push({ u, w, shift: Math.round(dir * amt * t * maxShift), keep: rng() < 1 - t })
      u += w
    }
    strips.push({ v, h: Math.min(h, Math.ceil(vB - v)), segs })
    v += h
  }
  return strips
}

/**
 * Draws the fade into `ctx` (its origin at document 0,0): opaque where the layer stays, clear
 * where it breaks up. `rect` is the layer's visible box in document pixels.
 */
export function drawFadeMask(ctx: CanvasRenderingContext2D, rect: Rect, o: FadeOptions): void {
  const band = fadeBand(rect, o.angle, o.length)
  const cell = clampCell(o.cell)
  const pad = cell
  const half = cell / 2
  ctx.save()
  ctx.transform(band.dx, band.dy, -band.dy, band.dx, 0, 0)
  ctx.fillStyle = '#fff'
  ctx.fillRect(band.u0 - pad, band.v0 - pad, band.uStart - band.u0 + pad, band.v1 - band.v0 + pad * 2)
  const path = new Path2D()
  if (o.style === 'rip') {
    const prof = ripProfile(o.seed, band, cell)
    path.moveTo(band.uStart - 1, prof[0].v)
    for (const p of prof) path.lineTo(p.u, p.v)
    path.lineTo(band.uStart - 1, prof[prof.length - 1].v)
    path.closePath()
    for (const s of ripShreds(o.seed, band, cell)) {
      const c = Math.cos(s.rot)
      const sn = Math.sin(s.rot)
      const hw = s.w / 2
      const hh = s.h / 2
      const k = s.skew
      const corners = [
        [-hw, -hh * (1 + k[0])],
        [hw * (1 + k[1]), -hh],
        [hw, hh * (1 + k[2])],
        [-hw * (1 + k[3]), hh]
      ]
      corners.forEach(([a, b], i) => {
        const x = s.u + a * c - b * sn
        const y = s.v + a * sn + b * c
        if (i === 0) path.moveTo(x, y)
        else path.lineTo(x, y)
      })
      path.closePath()
    }
  } else if (o.style === 'scan') {
    const L = band.u1 - band.uStart
    const steps = Math.max(2, Math.ceil(L / Math.max(2, cell / 2)))
    const thick = (u: number): number => {
      const t = L > 0 ? Math.max(0, Math.min(1, (band.u1 - u) / L)) : 0
      return t > 0 ? cell * t + 0.6 : 0
    }
    for (let v = band.v0 - pad + half; v < band.v1 + pad; v += cell) {
      path.moveTo(band.uStart - 1, v - thick(band.uStart) / 2)
      for (let i = 0; i <= steps; i++) {
        const u = band.uStart + (L * i) / steps
        path.lineTo(u, v - thick(u) / 2)
      }
      for (let i = steps; i >= 0; i--) {
        const u = band.uStart + (L * i) / steps
        path.lineTo(u, v + thick(u) / 2)
      }
      path.lineTo(band.uStart - 1, v + thick(band.uStart) / 2)
      path.closePath()
    }
  } else if (o.style === 'lines') {
    for (let u = band.uStart; u < band.u1 + cell; u += cell) {
      const t = fadeDotFrac(u + half, band)
      if (t <= 0) continue
      const w = cell * t * t
      path.rect(u + half - w / 2, band.v0 - pad, w, band.v1 - band.v0 + pad * 2)
    }
  } else {
    // A staggered screen; the dots overlap where the fade starts so it meets the solid part
    // without a seam, and come apart further on.
    let row = 0
    for (let v = band.v0 - pad; v < band.v1 + pad; v += cell, row++) {
      const off = row % 2 ? half : 0
      for (let u = band.uStart + off; u < band.u1 + cell; u += cell) {
        const t = fadeDotFrac(u, band)
        if (t <= 0) continue
        const r = half * 1.5 * t
        path.moveTo(u + r, v)
        path.arc(u, v, r, 0, Math.PI * 2)
      }
    }
  }
  ctx.fill(path)
  ctx.restore()
}

/**
 * The glitch, drawn from `src` (the layer's pixels, placed at sx, sy in the document) into a
 * new canvas the same size and place. With `split`, red and blue are drawn apart.
 */
export function glitchCanvas(src: HTMLCanvasElement, sx: number, sy: number, rect: Rect, o: FadeOptions, make: (w: number, h: number) => HTMLCanvasElement): HTMLCanvasElement {
  const band = fadeBand(rect, o.angle, o.length)
  const cell = clampCell(o.cell)
  const out = make(src.width, src.height)
  const og = out.getContext('2d')!
  og.drawImage(src, 0, 0)
  const L = band.u1 - band.uStart
  if (L <= 0) return out
  const pad = cell
  const margin = 16
  const bu0 = Math.floor(band.uStart - margin)
  const bv0 = Math.floor(band.v0 - pad)
  const W = Math.min(8192, Math.ceil(band.u1 + pad - bu0))
  const H = Math.min(8192, Math.ceil(band.v1 + pad - bv0))
  // The layer turned so the fade runs left to right.
  const a = make(W, H)
  const ag = a.getContext('2d')!
  ag.setTransform(band.dx, -band.dy, band.dy, band.dx, -bu0, -bv0)
  ag.drawImage(src, sx, sy)
  let from = a
  const split = Math.max(0, Math.min(12, Math.round(o.split ?? 0)))
  if (split > 0) {
    const b = make(W, H)
    const c = make(W, H)
    const bg = b.getContext('2d')!
    const cg = c.getContext('2d')!
    cg.globalCompositeOperation = 'lighter'
    for (const [color, off] of [
      ['#ff0000', split],
      ['#00ff00', 0],
      ['#0000ff', -split]
    ] as const) {
      bg.globalCompositeOperation = 'source-over'
      bg.clearRect(0, 0, W, H)
      bg.drawImage(a, off, 0)
      bg.globalCompositeOperation = 'multiply'
      bg.fillStyle = color
      bg.fillRect(0, 0, W, H)
      bg.globalCompositeOperation = 'destination-in'
      bg.drawImage(a, off, 0)
      cg.drawImage(b, 0, 0)
    }
    from = c
  }
  og.save()
  // Document space, then turned into band space: x along u, y along v.
  og.translate(-sx, -sy)
  og.transform(band.dx, band.dy, -band.dy, band.dx, 0, 0)
  og.clearRect(band.uStart, bv0, band.u1 + pad - band.uStart, H)
  for (const strip of glitchSlices(o.seed, band, cell)) {
    const ry = strip.v - bv0
    for (const seg of strip.segs) {
      if (!seg.keep) continue
      og.drawImage(from, seg.u - bu0, ry, seg.w, strip.h, seg.u + seg.shift, strip.v, seg.w, strip.h)
    }
  }
  og.restore()
  return out
}
