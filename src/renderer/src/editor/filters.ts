import { createCanvas, ctx2d } from '../doc/document'
import { parseColor } from './pixels'

// Destructive filters, as in GIMP's and Krita's Filter menus. Each takes a canvas and
// returns a new one of the same size; the editor previews it live on the layer, limits it
// to the selection and records it as one undo step.

export interface FilterParam {
  key: string
  label: string
  type?: 'number' | 'bool' | 'color'
  min?: number
  max?: number
  step?: number
  unit?: string
  default: number | boolean | string
}

export type FilterValues = Record<string, number | boolean | string>

export interface FilterDef {
  id: string
  label: string
  params: FilterParam[]
  apply(src: HTMLCanvasElement, v: FilterValues): HTMLCanvasElement
}

function pixels(src: HTMLCanvasElement): { out: HTMLCanvasElement; img: ImageData; d: Uint8ClampedArray } {
  const out = createCanvas(src.width, src.height)
  const img = ctx2d(src, true).getImageData(0, 0, src.width, src.height)
  return { out, img, d: img.data }
}

function finish(out: HTMLCanvasElement, img: ImageData): HTMLCanvasElement {
  ctx2d(out, true).putImageData(img, 0, 0)
  return out
}

function lutFilter(src: HTMLCanvasElement, lut: Uint8ClampedArray | Uint8Array): HTMLCanvasElement {
  const { out, img, d } = pixels(src)
  for (let i = 0; i < d.length; i += 4) {
    d[i] = lut[d[i]]
    d[i + 1] = lut[d[i + 1]]
    d[i + 2] = lut[d[i + 2]]
  }
  return finish(out, img)
}

function filtered(src: HTMLCanvasElement, filter: string): HTMLCanvasElement {
  const out = createCanvas(src.width, src.height)
  const g = ctx2d(out)
  g.filter = filter
  g.drawImage(src, 0, 0)
  g.filter = 'none'
  return out
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255
  g /= 255
  b /= 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const dd = max - min
  const s = l > 0.5 ? dd / (2 - max - min) : dd / (max + min)
  let h: number
  if (max === r) h = (g - b) / dd + (g < b ? 6 : 0)
  else if (max === g) h = (b - r) / dd + 2
  else h = (r - g) / dd + 4
  return [h / 6, s, l]
}

function hue2rgb(p: number, q: number, t: number): number {
  if (t < 0) t += 1
  if (t > 1) t -= 1
  if (t < 1 / 6) return p + (q - p) * 6 * t
  if (t < 1 / 2) return q
  if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
  return p
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) return [l * 255, l * 255, l * 255]
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  return [hue2rgb(p, q, h + 1 / 3) * 255, hue2rgb(p, q, h) * 255, hue2rgb(p, q, h - 1 / 3) * 255]
}

/** A small seeded random generator, so a noise preview doesn't flicker. */
function rng(seed: number): () => number {
  let s = seed >>> 0 || 1
  return () => {
    s ^= s << 13
    s ^= s >>> 17
    s ^= s << 5
    return (s >>> 0) / 4294967296
  }
}

export const FILTERS: FilterDef[] = [
  {
    id: 'gaussian-blur',
    label: 'Gaussian Blur',
    params: [{ key: 'radius', label: 'Radius', min: 0.5, max: 250, step: 0.5, unit: 'px', default: 6 }],
    apply: (src, v) => filtered(src, `blur(${v.radius}px)`)
  },
  {
    id: 'motion-blur',
    label: 'Motion Blur',
    params: [
      { key: 'angle', label: 'Angle', min: -180, max: 180, unit: '°', default: 0 },
      { key: 'distance', label: 'Distance', min: 1, max: 600, unit: 'px', default: 40 }
    ],
    apply: (src, v) => {
      const dist = v.distance as number
      const a = ((v.angle as number) * Math.PI) / 180
      const n = Math.max(2, Math.min(96, Math.round(dist)))
      const out = createCanvas(src.width, src.height)
      const g = ctx2d(out)
      g.globalCompositeOperation = 'lighter'
      g.globalAlpha = 1 / n
      for (let i = 0; i < n; i++) {
        const t = (i / (n - 1) - 0.5) * dist
        g.drawImage(src, Math.cos(a) * t, -Math.sin(a) * t)
      }
      return out
    }
  },
  {
    id: 'sharpen',
    label: 'Sharpen (Unsharp Mask)',
    params: [
      { key: 'amount', label: 'Amount', min: 1, max: 500, unit: '%', default: 80 },
      { key: 'radius', label: 'Radius', min: 0.5, max: 64, step: 0.5, unit: 'px', default: 2 },
      { key: 'threshold', label: 'Threshold', min: 0, max: 255, default: 0 }
    ],
    apply: (src, v) => {
      const blur = ctx2d(filtered(src, `blur(${v.radius}px)`), true).getImageData(0, 0, src.width, src.height).data
      const { out, img, d } = pixels(src)
      const k = (v.amount as number) / 100
      const th = v.threshold as number
      for (let i = 0; i < d.length; i += 4) {
        for (let c = 0; c < 3; c++) {
          const diff = d[i + c] - blur[i + c]
          if (Math.abs(diff) > th) d[i + c] = d[i + c] + diff * k
        }
      }
      return finish(out, img)
    }
  },
  {
    id: 'noise',
    label: 'Add Noise',
    params: [
      { key: 'amount', label: 'Amount', min: 1, max: 100, unit: '%', default: 12 },
      { key: 'mono', label: 'Monochromatic', type: 'bool', default: true }
    ],
    apply: (src, v) => {
      const { out, img, d } = pixels(src)
      const r = rng(397)
      const amt = ((v.amount as number) / 100) * 255
      const mono = !!v.mono
      for (let i = 0; i < d.length; i += 4) {
        if (!d[i + 3]) continue
        if (mono) {
          const n = (r() - 0.5) * 2 * amt
          d[i] += n
          d[i + 1] += n
          d[i + 2] += n
        } else {
          d[i] += (r() - 0.5) * 2 * amt
          d[i + 1] += (r() - 0.5) * 2 * amt
          d[i + 2] += (r() - 0.5) * 2 * amt
        }
      }
      return finish(out, img)
    }
  },
  {
    id: 'pixelate',
    label: 'Pixelate',
    params: [{ key: 'size', label: 'Cell size', min: 2, max: 256, unit: 'px', default: 16 }],
    apply: (src, v) => {
      const s = v.size as number
      const small = createCanvas(Math.ceil(src.width / s), Math.ceil(src.height / s))
      const sg = ctx2d(small)
      sg.imageSmoothingEnabled = true
      sg.imageSmoothingQuality = 'high'
      sg.drawImage(src, 0, 0, small.width * s, small.height * s, 0, 0, small.width, small.height)
      const out = createCanvas(src.width, src.height)
      const g = ctx2d(out)
      g.imageSmoothingEnabled = false
      g.drawImage(small, 0, 0, small.width * s, small.height * s)
      return out
    }
  },
  {
    id: 'hue-saturation',
    label: 'Hue / Saturation',
    params: [
      { key: 'hue', label: 'Hue', min: -180, max: 180, unit: '°', default: 0 },
      { key: 'saturation', label: 'Saturation', min: -100, max: 100, default: 0 },
      { key: 'lightness', label: 'Lightness', min: -100, max: 100, default: 0 }
    ],
    apply: (src, v) => {
      const { out, img, d } = pixels(src)
      const dh = (v.hue as number) / 360
      const ds = (v.saturation as number) / 100
      const dl = (v.lightness as number) / 100
      for (let i = 0; i < d.length; i += 4) {
        if (!d[i + 3]) continue
        let [h, s, l] = rgbToHsl(d[i], d[i + 1], d[i + 2])
        h = (h + dh + 1) % 1
        s = ds >= 0 ? s + (1 - s) * ds * (s > 0 ? 1 : 0) : s * (1 + ds)
        let [r, g, b] = hslToRgb(h, Math.min(1, Math.max(0, s)), l)
        if (dl > 0) {
          r += (255 - r) * dl
          g += (255 - g) * dl
          b += (255 - b) * dl
        } else if (dl < 0) {
          r *= 1 + dl
          g *= 1 + dl
          b *= 1 + dl
        }
        d[i] = r
        d[i + 1] = g
        d[i + 2] = b
      }
      return finish(out, img)
    }
  },
  {
    id: 'brightness-contrast',
    label: 'Brightness / Contrast',
    params: [
      { key: 'brightness', label: 'Brightness', min: -150, max: 150, default: 0 },
      { key: 'contrast', label: 'Contrast', min: -100, max: 100, default: 0 }
    ],
    apply: (src, v) => {
      const b = v.brightness as number
      const c = (v.contrast as number) / 100
      const slope = c >= 0 ? 1 / Math.max(0.01, 1 - c * 0.99) : 1 + c
      const lut = new Uint8ClampedArray(256)
      for (let i = 0; i < 256; i++) lut[i] = (i + b - 127.5) * slope + 127.5
      return lutFilter(src, lut)
    }
  },
  {
    id: 'levels',
    label: 'Levels',
    params: [
      { key: 'inBlack', label: 'Input black', min: 0, max: 254, default: 0 },
      { key: 'inWhite', label: 'Input white', min: 1, max: 255, default: 255 },
      { key: 'gamma', label: 'Midtones (gamma)', min: 0.1, max: 4, step: 0.01, default: 1 },
      { key: 'outBlack', label: 'Output black', min: 0, max: 255, default: 0 },
      { key: 'outWhite', label: 'Output white', min: 0, max: 255, default: 255 }
    ],
    apply: (src, v) => {
      const i0 = v.inBlack as number
      const i1 = Math.max(i0 + 1, v.inWhite as number)
      const o0 = v.outBlack as number
      const o1 = v.outWhite as number
      const gm = v.gamma as number
      const lut = new Uint8ClampedArray(256)
      for (let i = 0; i < 256; i++) {
        const t = Math.min(1, Math.max(0, (i - i0) / (i1 - i0)))
        lut[i] = o0 + Math.pow(t, 1 / gm) * (o1 - o0)
      }
      return lutFilter(src, lut)
    }
  },
  {
    id: 'colorize',
    label: 'Colorize',
    params: [
      { key: 'hue', label: 'Hue', min: 0, max: 360, unit: '°', default: 210 },
      { key: 'saturation', label: 'Saturation', min: 0, max: 100, default: 60 },
      { key: 'lightness', label: 'Lightness', min: -100, max: 100, default: 0 }
    ],
    apply: (src, v) => {
      const { out, img, d } = pixels(src)
      const h = (v.hue as number) / 360
      const s = (v.saturation as number) / 100
      const dl = (v.lightness as number) / 100
      for (let i = 0; i < d.length; i += 4) {
        if (!d[i + 3]) continue
        let l = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255
        l = dl >= 0 ? l + (1 - l) * dl : l * (1 + dl)
        const [r, g, b] = hslToRgb(h, s, l)
        d[i] = r
        d[i + 1] = g
        d[i + 2] = b
      }
      return finish(out, img)
    }
  },
  {
    id: 'posterize',
    label: 'Posterize',
    params: [{ key: 'levels', label: 'Levels', min: 2, max: 64, default: 6 }],
    apply: (src, v) => {
      const n = (v.levels as number) - 1
      const lut = new Uint8ClampedArray(256)
      for (let i = 0; i < 256; i++) lut[i] = (Math.round((i / 255) * n) / n) * 255
      return lutFilter(src, lut)
    }
  },
  {
    id: 'threshold',
    label: 'Threshold',
    params: [{ key: 'level', label: 'Level', min: 1, max: 255, default: 128 }],
    apply: (src, v) => {
      const { out, img, d } = pixels(src)
      const t = v.level as number
      for (let i = 0; i < d.length; i += 4) {
        const y = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2] >= t ? 255 : 0
        d[i] = d[i + 1] = d[i + 2] = y
      }
      return finish(out, img)
    }
  },
  {
    id: 'color-to-alpha',
    label: 'Colour to Alpha',
    params: [{ key: 'color', label: 'Colour', type: 'color', default: '#ffffff' }],
    apply: (src, v) => {
      // GIMP's Color to Alpha: the least opacity that, laid over the colour, gives the pixel.
      const { out, img, d } = pixels(src)
      const c = parseColor(v.color as string).map((x) => x / 255)
      for (let i = 0; i < d.length; i += 4) {
        if (!d[i + 3]) continue
        const p = [d[i] / 255, d[i + 1] / 255, d[i + 2] / 255]
        let a = 0
        for (let k = 0; k < 3; k++) {
          let ak = 0
          if (p[k] > c[k] + 1e-6) ak = (p[k] - c[k]) / (1 - c[k])
          else if (p[k] < c[k] - 1e-6) ak = (c[k] - p[k]) / c[k]
          if (ak > a) a = ak
        }
        if (a < 1e-4) {
          d[i + 3] = 0
          continue
        }
        for (let k = 0; k < 3; k++) d[i + k] = ((p[k] - c[k]) / a + c[k]) * 255
        d[i + 3] = d[i + 3] * a
      }
      return finish(out, img)
    }
  },
  {
    id: 'desaturate',
    label: 'Desaturate',
    params: [],
    apply: (src) => {
      const { out, img, d } = pixels(src)
      for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]
      return finish(out, img)
    }
  },
  {
    id: 'invert',
    label: 'Invert',
    params: [],
    apply: (src) => {
      const lut = new Uint8ClampedArray(256)
      for (let i = 0; i < 256; i++) lut[i] = 255 - i
      return lutFilter(src, lut)
    }
  }
]

export function filterById(id: string): FilterDef | undefined {
  return FILTERS.find((f) => f.id === id)
}

export function defaultValues(f: FilterDef): FilterValues {
  const v: FilterValues = {}
  for (const p of f.params) v[p.key] = p.default
  return v
}

/** Layer masks keep their value in alpha: run a filter on it as a grey image. */
export function filterMaskCanvas(src: HTMLCanvasElement, f: FilterDef, v: FilterValues): HTMLCanvasElement {
  const { out, img, d } = pixels(src)
  for (let i = 0; i < d.length; i += 4) {
    d[i] = d[i + 1] = d[i + 2] = d[i + 3]
    d[i + 3] = 255
  }
  ctx2d(out, true).putImageData(img, 0, 0)
  const res = f.apply(out, v)
  const r = pixels(res)
  for (let i = 0; i < r.d.length; i += 4) {
    const a = (0.299 * r.d[i] + 0.587 * r.d[i + 1] + 0.114 * r.d[i + 2]) * (r.d[i + 3] / 255)
    r.d[i] = r.d[i + 1] = r.d[i + 2] = 255
    r.d[i + 3] = a
  }
  return finish(r.out, r.img)
}
