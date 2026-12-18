// Finish textures for iRacing's spec map: metal flake, glitter, brushed metal and carbon weave
// vary the metallic (red) and roughness (green) of a layer's finish pixel by pixel, which can't
// be painted by hand. The clear coat (blue) stays as the finish sets it. Seeded, so every
// export is the same. Based on the spec textures in Clearcoat (OblivionsPeak/clearcoat), used
// with its developer's agreement.

export type FinishTextureKind = 'flake' | 'glitter' | 'brushed' | 'carbon' | 'weathered'

export interface FinishTexture {
  kind: FinishTextureKind
  /** Glitter chip size, brushed band height or carbon weave cell, in pixels. */
  scale: number
  /** Share of pixels that sparkle (flake, glitter), 1 to 80. */
  density: number
  /** How strong the variation is, 0 to 100. */
  contrast: number
  /** Weathered: the bright parts of the paint weather instead of the dark ones. */
  invert?: boolean
}

export const FINISH_TEXTURES: { kind: FinishTextureKind; label: string; scale: number; density: number }[] = [
  { kind: 'flake', label: 'Metal flake', scale: 1, density: 18 },
  { kind: 'glitter', label: 'Glitter', scale: 4, density: 30 },
  { kind: 'brushed', label: 'Brushed metal', scale: 2, density: 0 },
  { kind: 'carbon', label: 'Carbon weave', scale: 16, density: 0 },
  { kind: 'weathered', label: 'Weathered (from the paint)', scale: 0, density: 0 }
]

/** Fully weathered metal: no metal, rough, almost no clear coat (Clearcoat's oxide, in this map's blue). */
export const OXIDE: [number, number, number] = [0, 235, 227]

/**
 * Weathering: the finish taken from the paint's brightness, pixel by pixel, in place. Dark paint
 * (rust, patina, dirt) gets rough oxide; bright paint keeps the layer's finish. `amount` 0 to 100
 * goes from the plain finish to the full swing. Alpha is kept.
 */
export function weatherPixels(d: Uint8ClampedArray, rgb: [number, number, number], amount: number, invert = false): void {
  const k = Math.max(0, Math.min(100, amount)) / 100
  for (let i = 0; i < d.length; i += 4) {
    const lum = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255
    const w = (invert ? lum : 1 - lum) * k
    d[i] = clamp(rgb[0] + (OXIDE[0] - rgb[0]) * w)
    d[i + 1] = clamp(rgb[1] + (OXIDE[1] - rgb[1]) * w)
    d[i + 2] = clamp(rgb[2] + (OXIDE[2] - rgb[2]) * w)
  }
}

export function defaultTexture(kind: FinishTextureKind): FinishTexture {
  const d = FINISH_TEXTURES.find((t) => t.kind === kind) ?? FINISH_TEXTURES[0]
  return { kind: d.kind, scale: d.scale, density: d.density, contrast: 100 }
}

function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const clamp = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v))

/** The texture as RGBA pixels, `w` by `h`, around the finish `rgb` (metallic, roughness, clear coat). */
export function specTexturePixels(t: FinishTexture, rgb: [number, number, number], w: number, h: number): Uint8ClampedArray {
  const [met, rough, clear] = rgb
  const d = new Uint8ClampedArray(w * h * 4)
  const rand = rng(0xc0ffee)
  const k = Math.max(0, Math.min(100, t.contrast)) / 100
  const fill = (): void => {
    for (let i = 0; i < d.length; i += 4) {
      d[i] = met
      d[i + 1] = rough
      d[i + 2] = clear
      d[i + 3] = 255
    }
  }
  if (t.kind === 'flake') {
    // Single pixels flash: more metallic and smoother.
    const density = Math.max(0.01, Math.min(80, t.density) / 100)
    const thr = 1 - density
    for (let i = 0; i < d.length; i += 4) {
      const f = rand()
      const s = (f > thr ? (f - thr) / density : 0) * k
      d[i] = clamp(met + (255 - met) * s)
      d[i + 1] = clamp(rough * (1 - 0.85 * s))
      d[i + 2] = clear
      d[i + 3] = 255
    }
  } else if (t.kind === 'glitter') {
    // Chips a few pixels across, each with its own roughness, so they catch the light at
    // different angles.
    fill()
    const size = Math.max(2, Math.round(t.scale))
    const density = Math.max(1, Math.min(80, t.density))
    const count = Math.round((w * h * (density / 100)) / (size * size))
    for (let n = 0; n < count; n++) {
      const x0 = Math.floor(rand() * w)
      const y0 = Math.floor(rand() * h)
      const flash = rand() * k
      const m = clamp(met + (255 - met) * (0.4 + 0.6 * flash))
      const r = clamp(rough * (1 - 0.9 * flash) + rand() * 30)
      const s = Math.max(1, Math.round(size * (0.7 + rand() * 0.6)))
      for (let y = y0; y < Math.min(h, y0 + s); y++)
        for (let x = x0; x < Math.min(w, x0 + s); x++) {
          const i = (y * w + x) * 4
          d[i] = m
          d[i + 1] = r
        }
    }
  } else if (t.kind === 'brushed') {
    // Grain: bands of rougher and smoother metal with fine noise.
    const band = Math.max(1, Math.round(t.scale))
    let row = 0
    for (let y = 0; y < h; y++) {
      if (y % band === 0) row = (rand() - 0.5) * 140 * k
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4
        d[i] = met
        d[i + 1] = clamp(rough + row + (rand() - 0.5) * 40 * k)
        d[i + 2] = clear
        d[i + 3] = 255
      }
    }
  } else {
    // 2x2 twill: neighboring cells have opposite roughness ramps.
    const cell = Math.max(2, Math.round(t.scale))
    for (let y = 0; y < h; y++) {
      const cy = Math.floor(y / cell)
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4
        const weave = (Math.floor(x / cell) + cy) % 2 === 0
        const fx = (x % cell) / cell
        const swing = weave ? -35 + fx * 70 : 35 - fx * 70
        d[i] = met
        d[i + 1] = clamp(rough + swing * k)
        d[i + 2] = clear
        d[i + 3] = 255
      }
    }
  }
  return d
}

export function textureKey(t: FinishTexture, rgb: [number, number, number], w: number, h: number): string {
  return `${t.kind}|${t.scale}|${t.density}|${t.contrast}|${t.invert ? 1 : 0}|${rgb.join(',')}|${w}x${h}`
}

export function cleanTexture(v: unknown): FinishTexture | undefined {
  if (!v || typeof v !== 'object') return undefined
  const o = v as Record<string, unknown>
  if (!FINISH_TEXTURES.some((t) => t.kind === o.kind)) return undefined
  const num = (x: unknown, d: number): number => (typeof x === 'number' && Number.isFinite(x) ? x : d)
  const d = defaultTexture(o.kind as FinishTextureKind)
  return { kind: d.kind, scale: num(o.scale, d.scale), density: num(o.density, d.density), contrast: num(o.contrast, d.contrast), ...(o.invert === true ? { invert: true } : {}) }
}
