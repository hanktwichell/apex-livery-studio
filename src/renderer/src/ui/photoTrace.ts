// A photo of a real car laid over the 3D view, to line the model up with and recreate its
// livery. Positions are kept in units of the pane's height, measured from the pane's center,
// because the 3D view keeps its vertical field of view when the pane is resized: the car grows
// and shrinks with the pane's height and stays centered, so the photo does too.

export interface TracePlacement {
  /** Center of the photo from the pane's center, in pane heights (right and down are positive). */
  x: number
  y: number
  /** Height of the photo in pane heights. */
  scale: number
  /** Turn in degrees, clockwise. */
  rot: number
  /** Mirrored left to right. */
  flip: boolean
  /** 0 to 1. */
  opacity: number
}

export interface TracePhoto {
  name: string
  url: string
  width: number
  height: number
}

export const TRACE_MIN_SCALE = 0.05
export const TRACE_MAX_SCALE = 20

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

/** Turns any angle into -180 to 180. */
export function wrapAngle(deg: number): number {
  const a = (((deg + 180) % 360) + 360) % 360 - 180
  return a === -180 ? 180 : a
}

/** The photo fitted inside the pane, centered, at half opacity. */
export function fitPlacement(photoW: number, photoH: number, paneW: number, paneH: number): TracePlacement {
  const aspect = photoW / Math.max(1, photoH)
  const paneAspect = paneW / Math.max(1, paneH)
  // Height that fits the pane both ways.
  const scale = aspect > paneAspect ? paneAspect / aspect : 1
  return { x: 0, y: 0, scale: clamp(scale, TRACE_MIN_SCALE, TRACE_MAX_SCALE), rot: 0, flip: false, opacity: 0.5 }
}

/** The photo's box on screen: center and size in pixels, for a pane of the given size. */
export function screenBox(p: TracePlacement, photoW: number, photoH: number, paneW: number, paneH: number): { cx: number; cy: number; w: number; h: number } {
  const h = p.scale * paneH
  const w = (h * photoW) / Math.max(1, photoH)
  return { cx: paneW / 2 + p.x * paneH, cy: paneH / 2 + p.y * paneH, w, h }
}

/** The CSS for an element of the photo's own size placed at the pane's top left. */
export function cssTransform(p: TracePlacement, photoW: number, photoH: number, paneW: number, paneH: number): string {
  const b = screenBox(p, photoW, photoH, paneW, paneH)
  const k = b.h / Math.max(1, photoH)
  const tx = b.cx - photoW / 2
  const ty = b.cy - photoH / 2
  return `translate(${round(tx)}px, ${round(ty)}px) rotate(${round(p.rot)}deg) scale(${p.flip ? -round(k, 6) : round(k, 6)}, ${round(k, 6)})`
}

/** Moves the photo by a drag of dx, dy pixels. */
export function moveBy(p: TracePlacement, dx: number, dy: number, paneH: number): TracePlacement {
  return { ...p, x: p.x + dx / paneH, y: p.y + dy / paneH }
}

/** Scales the photo by a factor, keeping the point under the pointer (px, py in pane pixels) still. */
export function zoomAt(p: TracePlacement, factor: number, px: number, py: number, paneW: number, paneH: number): TracePlacement {
  const scale = clamp(p.scale * factor, TRACE_MIN_SCALE, TRACE_MAX_SCALE)
  const k = scale / p.scale
  // Pointer and photo center in pane heights from the pane's center.
  const ux = (px - paneW / 2) / paneH
  const uy = (py - paneH / 2) / paneH
  return { ...p, scale, x: ux + (p.x - ux) * k, y: uy + (p.y - uy) * k }
}

/** Turns the photo by deg degrees about the point under the pointer. */
export function rotateAt(p: TracePlacement, deg: number, px: number, py: number, paneW: number, paneH: number): TracePlacement {
  const ux = (px - paneW / 2) / paneH
  const uy = (py - paneH / 2) / paneH
  const r = (deg * Math.PI) / 180
  const c = Math.cos(r)
  const s = Math.sin(r)
  const dx = p.x - ux
  const dy = p.y - uy
  return { ...p, rot: wrapAngle(p.rot + deg), x: ux + dx * c - dy * s, y: uy + dx * s + dy * c }
}

/**
 * The camera distance that keeps the subject the same size on screen when the field of view
 * changes from oldFov to newFov (both vertical, in degrees). A longer lens with the camera
 * further back flattens the car the way most race photos do.
 */
export function dollyDistance(distance: number, oldFov: number, newFov: number): number {
  const t = (deg: number): number => Math.tan((clamp(deg, 1, 120) * Math.PI) / 360)
  return (distance * t(oldFov)) / t(newFov)
}

/** The 35 mm focal length for a vertical field of view, and back (24 mm tall frame). */
export function fovToFocal(fov: number): number {
  return 12 / Math.tan((clamp(fov, 1, 120) * Math.PI) / 360)
}

export function focalToFov(mm: number): number {
  return (360 / Math.PI) * Math.atan(12 / Math.max(1, mm))
}

function round(v: number, digits = 3): number {
  const m = 10 ** digits
  return Math.round(v * m) / m
}

// The photo and its placement live here rather than in a component, so they carry over when
// the 3D view moves to its own window and back.

interface TraceState {
  photo: TracePhoto | null
  placement: TracePlacement | null
  adjusting: boolean
  difference: boolean
  hidden: boolean
  /** The tracing options are showing. */
  open: boolean
  /** The 3D view's field of view in degrees, once the user has changed it. */
  fov: number | null
}

export const DEFAULT_FOV = 32

const state: TraceState = { photo: null, placement: null, adjusting: false, difference: false, hidden: false, open: false, fov: null }
let version = 0
const listeners = new Set<() => void>()

export const trace = {
  get: (): Readonly<TraceState> => state,
  set(patch: Partial<TraceState>): void {
    Object.assign(state, patch)
    version++
    for (const f of listeners) f()
  },
  version: (): number => version,
  subscribe(f: () => void): () => void {
    listeners.add(f)
    return () => listeners.delete(f)
  },
  clear(): void {
    if (state.photo) URL.revokeObjectURL(state.photo.url)
    trace.set({ photo: null, placement: null, adjusting: false, hidden: false })
  }
}
