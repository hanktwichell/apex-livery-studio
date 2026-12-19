import type { ShowcaseSettings } from '../../../shared/ipc'

// Showcase videos: a 360 degree turntable of the car, or a build timelapse that steps through
// the file's saved versions on the 3D car. This file holds the settings, sizes and the frame
// plans (pure math, tested in Node); Editor.recordShowcase renders the frames and
// io/videoWriter.ts encodes them as MP4 or GIF.

export const SHOWCASE_SHAPES: { id: string; label: string; w: number; h: number; hint: string }[] = [
  { id: 'wide', label: 'Wide 16:9', w: 16, h: 9, hint: 'YouTube, Discord, a desktop screen' },
  { id: 'square', label: 'Square 1:1', w: 1, h: 1, hint: 'Instagram and forum posts' },
  { id: 'portrait', label: 'Portrait 4:5', w: 4, h: 5, hint: 'Instagram feed' },
  { id: 'vertical', label: 'Vertical 9:16', w: 9, h: 16, hint: 'Reels, TikTok, Shorts and phone screens' }
]

export const MP4_SIZES = [720, 1080, 2160]
export const GIF_SIZES = [480, 640, 800]
export const TURN_SECONDS = [6, 8, 12, 20]

/** Frames per second: MP4 plays smoothly at 30; a GIF counts in hundredths of a second, so 20 (5/100 s). */
export const MP4_FPS = 30
export const GIF_FPS = 20

export const SHOWCASE_DEFAULTS: ShowcaseSettings = {
  kind: 'turntable',
  format: 'mp4',
  shape: 'wide',
  mp4Size: 1080,
  gifSize: 640,
  turnSeconds: 8,
  direction: 1,
  spin: true,
  hold: 1.5,
  fade: 0.6,
  includeNow: true,
  caption: true
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))
const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d)

/** Saved settings with anything missing or out of range put back to the defaults. */
export function cleanShowcaseSettings(s: Partial<ShowcaseSettings> | undefined): ShowcaseSettings {
  const o = { ...SHOWCASE_DEFAULTS, ...(s ?? {}) }
  if (o.kind !== 'turntable' && o.kind !== 'timelapse') o.kind = SHOWCASE_DEFAULTS.kind
  if (o.format !== 'mp4' && o.format !== 'gif') o.format = SHOWCASE_DEFAULTS.format
  if (!SHOWCASE_SHAPES.some((x) => x.id === o.shape)) o.shape = SHOWCASE_DEFAULTS.shape
  if (!MP4_SIZES.includes(o.mp4Size)) o.mp4Size = SHOWCASE_DEFAULTS.mp4Size
  if (!GIF_SIZES.includes(o.gifSize)) o.gifSize = SHOWCASE_DEFAULTS.gifSize
  o.turnSeconds = clamp(num(o.turnSeconds, SHOWCASE_DEFAULTS.turnSeconds), 2, 60)
  o.direction = o.direction === -1 ? -1 : 1
  o.hold = clamp(num(o.hold, SHOWCASE_DEFAULTS.hold), 0.3, 10)
  o.fade = clamp(num(o.fade, SHOWCASE_DEFAULTS.fade), 0, 3)
  o.spin = o.spin !== false
  o.includeNow = o.includeNow !== false
  o.caption = o.caption !== false
  return o
}

const even = (v: number): number => Math.max(2, Math.round(v / 2) * 2)

/** The video's size in pixels: even numbers (H.264 needs them), MP4 by its short side, GIF by its long side. */
export function showcaseSize(s: ShowcaseSettings): { w: number; h: number } {
  const shape = SHOWCASE_SHAPES.find((x) => x.id === s.shape) ?? SHOWCASE_SHAPES[0]
  const r = shape.w / shape.h
  if (s.format === 'gif') {
    const long = s.gifSize
    return r >= 1 ? { w: even(long), h: even(long / r) } : { w: even(long * r), h: even(long) }
  }
  const short = s.mp4Size
  return r >= 1 ? { w: even(short * r), h: even(short) } : { w: even(short), h: even(short / r) }
}

export function showcaseFps(s: ShowcaseSettings): number {
  return s.format === 'gif' ? GIF_FPS : MP4_FPS
}

/**
 * The car's turn for each frame of a turntable, in degrees: one full turn with the last frame
 * one step short of where the first starts, so the video loops without a stutter.
 */
export function turntableAngles(s: ShowcaseSettings): number[] {
  const n = Math.max(2, Math.round(s.turnSeconds * showcaseFps(s)))
  return Array.from({ length: n }, (_, i) => (s.direction * 360 * i) / n)
}

/** One frame of a timelapse: the version shown (a), the next one fading in (b) by t, and the car's turn. */
export interface TimelapseFrame {
  a: number
  b: number
  /** 0 shows a only, 1 shows b only. */
  t: number
  spin: number
}

/**
 * The frames of a build timelapse of `count` pictures (oldest first): each is held for `hold`
 * seconds and cross fades into the next over `fade` seconds. The last is held twice as long, so
 * the finished livery has time on screen. With spin on, the car turns at the turntable's speed.
 */
export function timelapseFrames(count: number, s: ShowcaseSettings): TimelapseFrame[] {
  const fps = showcaseFps(s)
  const hold = Math.max(1, Math.round(s.hold * fps))
  const fade = count > 1 ? Math.round(s.fade * fps) : 0
  const out: TimelapseFrame[] = []
  const step = s.spin ? (s.direction * 360) / Math.max(1, s.turnSeconds * fps) : 0
  const push = (a: number, b: number, t: number): void => {
    out.push({ a, b, t, spin: out.length * step })
  }
  for (let i = 0; i < count; i++) {
    const last = i === count - 1
    for (let k = 0; k < (last ? hold * 2 : hold); k++) push(i, i, 0)
    if (last) break
    for (let k = 1; k <= fade; k++) {
      // Ease in and out, so the change starts and settles gently.
      const x = k / (fade + 1)
      push(i, i + 1, x * x * (3 - 2 * x))
    }
  }
  return out
}

/** Seconds of video the settings make (for the dialog). */
export function showcaseSeconds(s: ShowcaseSettings, pictures: number): number {
  const n = s.kind === 'turntable' ? turntableAngles(s).length : timelapseFrames(Math.max(1, pictures), s).length
  return n / showcaseFps(s)
}

/**
 * H.264 codec strings to try for a size, best first: High profile at the level the frame size
 * needs (4.0 up to 1920 x 1088, 5.1 up to 4096 x 2304), then Main and Baseline.
 */
export function avcCodecs(w: number, h: number): string[] {
  const mbs = Math.ceil(w / 16) * Math.ceil(h / 16)
  const level = mbs <= 3600 ? '1f' : mbs <= 8192 ? '28' : '33'
  return [`avc1.6400${level}`, `avc1.4d00${level}`, `avc1.4200${level}`]
}

/** Bits per second: plenty for paint detail and logos at 30 frames a second. */
export function videoBitrate(w: number, h: number, fps: number): number {
  return Math.round(Math.min(50e6, Math.max(4e6, w * h * fps * 0.2)))
}

/** Words at the bottom of a frame: the livery and car, or a version's name and note. */
export interface ShowcaseCaption {
  title: string
  sub: string
  /** Fades the words while one version changes into the next. */
  alpha?: number
}

/** A timelapse caption fades out as the next version comes in, and its words fade in. */
export function captionAlpha(f: TimelapseFrame): number {
  return f.a === f.b ? 1 : Math.min(1, Math.abs(1 - 2 * f.t) * 1.5)
}

/** Draws the caption at the bottom left, on a soft shade so it reads on any backdrop. */
export function drawShowcaseCaption(g: CanvasRenderingContext2D, w: number, h: number, c: ShowcaseCaption, lightScene: boolean): void {
  const unit = Math.min(w, h)
  const pad = Math.round(unit * 0.05)
  const big = Math.max(12, Math.round(unit * 0.045))
  const small = Math.max(10, Math.round(unit * 0.026))
  const band = pad + big + (c.sub ? small * 1.6 : 0) + pad * 0.6
  g.save()
  const shade = g.createLinearGradient(0, h - band * 1.6, 0, h)
  const tone = lightScene ? '255,255,255' : '0,0,0'
  shade.addColorStop(0, `rgba(${tone},0)`)
  shade.addColorStop(1, `rgba(${tone},${lightScene ? 0.75 : 0.6})`)
  g.fillStyle = shade
  g.fillRect(0, h - band * 1.6, w, band * 1.6)
  g.globalAlpha = c.alpha ?? 1
  g.fillStyle = lightScene ? '#15171a' : '#ffffff'
  g.textBaseline = 'alphabetic'
  const maxW = w - pad * 2
  let y = h - pad - (c.sub ? small * 1.6 : 0)
  g.font = `700 ${big}px "Inter", "Segoe UI", system-ui, sans-serif`
  g.fillText(c.title, pad, y, maxW)
  if (c.sub) {
    y += small * 1.6
    g.font = `500 ${small}px "Inter", "Segoe UI", system-ui, sans-serif`
    g.fillStyle = lightScene ? 'rgba(21,23,26,0.75)' : 'rgba(255,255,255,0.78)'
    g.fillText(c.sub, pad, y, maxW)
  }
  g.restore()
}
