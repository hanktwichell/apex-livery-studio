import { createCanvas, ctx2d, type LiveryDocument } from '../doc/document'
import { REGION_COLORS } from '../doc/types'
import { checkTemplate } from './templateGuard'

// What to look at before a livery goes to the sim. Each of these fails silently in game:
// transparent paint exports as black, in-between region colours, a moved number plate, a
// logo wrapped on another model. The notes on online use and sim settings come from LMU's
// livery guide and Trading Paints' help pages.

export type CheckLevel = 'ok' | 'warn' | 'info'

export interface ExportCheck {
  level: CheckLevel
  text: string
  /** A fix the dialog can offer. */
  action?: 'accept-template'
}

export interface CheckInput {
  doc: LiveryDocument
  game: 'lmu' | 'iracing'
  livery: HTMLCanvasElement
  /** The material map, when the file has one. */
  region: HTMLCanvasElement | null
  size: number
  snap: boolean
  spec: boolean
  /** The car's UV area at `coverSize` square: 1 where the model has a face. */
  cover: Uint8Array | null
  coverSize: number
  /** Wrapped logos last drawn without their model. */
  staleLogos: number
  /** The zones' rules, checked by the editor (see zones.ts). */
  zones?: ExportCheck[]
}

const SAMPLE = 512

function pct(n: number, of: number): string {
  const p = (n / Math.max(1, of)) * 100
  return p < 0.1 ? '<0.1' : p < 10 ? p.toFixed(1) : Math.round(p).toString()
}

/** The canvas at n x n, nearest pixel, so colours aren't blended. */
function sampled(c: HTMLCanvasElement, n: number, smooth: boolean): Uint8ClampedArray {
  const s = createCanvas(n, n)
  const g = ctx2d(s)
  g.imageSmoothingEnabled = smooth
  if (smooth) g.imageSmoothingQuality = 'high'
  g.drawImage(c, 0, 0, n, n)
  return g.getImageData(0, 0, n, n).data
}

/** Covered cells at n x n, resampled from the cover mask. */
function coverAt(input: CheckInput, n: number): (i: number) => boolean {
  const { cover, coverSize } = input
  if (!cover) return () => true
  return (i) => {
    const x = i % n
    const y = (i - x) / n
    return cover[Math.floor((y * coverSize) / n) * coverSize + Math.floor((x * coverSize) / n)] === 1
  }
}

export function runExportChecks(input: CheckInput): ExportCheck[] {
  const { doc, game, size } = input
  const out: ExportCheck[] = []
  const onCar = !!input.cover

  // Size and shape.
  if (doc.width !== doc.height) out.push({ level: 'warn', text: `The file is ${doc.width} x ${doc.height}. The export stretches it to ${size} x ${size}.` })
  else if (doc.width < size) out.push({ level: 'warn', text: `The file is ${doc.width} x ${doc.height}, so the ${size} x ${size} export is scaled up and softer.` })
  else out.push({ level: 'ok', text: `Exports at ${size} x ${size}${doc.width > size ? `, scaled down from ${doc.width}` : ''}.` })

  // Transparent paint: both exports write it as black.
  {
    const d = sampled(input.livery, SAMPLE, true)
    const inside = coverAt(input, SAMPLE)
    let n = 0
    let clear = 0
    for (let i = 0; i < SAMPLE * SAMPLE; i++) {
      if (!inside(i)) continue
      n++
      if (d[i * 4 + 3] < 128) clear++
    }
    if (clear / Math.max(1, n) > 0.002)
      out.push({
        level: onCar ? 'warn' : 'info',
        text: onCar
          ? `${pct(clear, n)}% of the car's painted area is transparent and exports as black. Fill it, or add a base colour layer under the design.`
          : `${pct(clear, n)}% of the livery is transparent and exports as black. That only matters where it is on the car; load the car model to check.`
      })
    else out.push({ level: 'ok', text: onCar ? 'No transparent paint on the car.' : 'No transparent areas.' })
  }

  if (game === 'lmu') {
    // The region map.
    if (!input.region) out.push({ level: 'warn', text: 'This file has no Region group, so only the livery TGA is written and LMU treats the whole car as base paint.' })
    else {
      const d = sampled(input.region, 1024, false)
      const inside = coverAt(input, 1024)
      const cols = REGION_COLORS.map((c) => c.rgb)
      let n = 0
      let off = 0
      for (let i = 0; i < 1024 * 1024; i++) {
        if (!inside(i)) continue
        n++
        const a = d[i * 4 + 3]
        if (a === 0) continue
        const r = d[i * 4]
        const g = d[i * 4 + 1]
        const b = d[i * 4 + 2]
        if (a !== 255 || !cols.some((c) => c[0] === r && c[1] === g && c[2] === b)) off++
      }
      if (!off) out.push({ level: 'ok', text: 'The region map uses only the five region colours.' })
      else if (input.snap) out.push({ level: 'info', text: `${pct(off, n)}% of the region map is between the five colours (soft edges, blends). Snapping sets each pixel to the nearest one.` })
      else out.push({ level: 'warn', text: `${pct(off, n)}% of the region map is between the five colours, and snapping is off. LMU expects pure black, red, green, blue and white.` })
    }

    // The template's protected parts.
    if (doc.templateMarks) {
      const issues = checkTemplate(doc, doc.templateMarks)
      if (!issues.length) {
        if (Object.keys(doc.templateMarks).length) out.push({ level: 'ok', text: 'Number plates, Levels, carbon and stickers are as in the template.' })
      } else {
        const say = { changed: 'moved or changed', hidden: 'hidden', missing: 'deleted or renamed' }
        const groups = (['changed', 'hidden', 'missing'] as const).map((w) => issues.filter((i) => i.what === w))
        const lines = groups.filter((g) => g.length).map((g) => `${g.map((i) => `"${i.name}"`).join(', ')} ${g.length > 1 ? 'were' : 'was'} ${say[g[0].what]}`)
        out.push({
          level: 'warn',
          text: `Since the template was opened, ${lines.join('; ')}. LMU's livery guide says the number plates, the Levels layer and the carbon areas must not change.`,
          action: 'accept-template'
        })
      }
    }
  }

  if (input.zones) out.push(...input.zones)

  if (input.staleLogos)
    out.push({
      level: 'warn',
      text: `${input.staleLogos} wrapped logo${input.staleLogos > 1 ? 's were' : ' was'} last drawn without the car model it was placed on, so ${input.staleLogos > 1 ? 'they' : 'it'} may not follow the bodywork. Load that model to wrap ${input.staleLogos > 1 ? 'them' : 'it'} again.`
    })

  if (game === 'iracing') {
    out.push({ level: 'info', text: 'If the paint shows all black in the sim, turn on 2048 paint textures in iRacing\'s graphics options and restart it.' })
    if (input.spec) out.push({ level: 'info', text: 'Spec maps show only with Shader Quality at Medium or higher and Shadow Maps on.' })
    out.push({ level: 'info', text: 'Other drivers see this paint only through a paint sharing service such as Trading Paints.' })
  } else {
    out.push({ level: 'info', text: 'Everyone can try a livery in the showroom. To race it online it must be assigned to a driver line-up, and uploading needs RaceControl Pro or Pro+.' })
  }
  return out
}

/** The car's UV area from its triangles (uv in document pixels, 6 per triangle) at n x n. */
export function uvCover(uv: Float32Array | number[], count: number, docW: number, docH: number, n = 512): Uint8Array {
  const c = createCanvas(n, n)
  const g = ctx2d(c)
  g.fillStyle = '#fff'
  g.beginPath()
  const sx = n / docW
  const sy = n / docH
  for (let t = 0; t < count; t++) {
    const o = t * 6
    g.moveTo(uv[o] * sx, uv[o + 1] * sy)
    g.lineTo(uv[o + 2] * sx, uv[o + 3] * sy)
    g.lineTo(uv[o + 4] * sx, uv[o + 5] * sy)
    g.closePath()
  }
  g.fill('nonzero')
  // Edges a little wider, so anti-aliasing on the islands' borders counts as inside.
  g.strokeStyle = '#fff'
  g.lineWidth = 1
  g.stroke()
  const d = g.getImageData(0, 0, n, n).data
  const out = new Uint8Array(n * n)
  for (let i = 0; i < n * n; i++) out[i] = d[i * 4 + 3] > 127 ? 1 : 0
  return out
}
