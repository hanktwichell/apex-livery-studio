import * as THREE from 'three'
import { LiveryDocument, createCanvas, ctx2d, makeFill, makeGroup, makePixelLayer, newLayerId } from '../doc/document'
import type { AdjustmentLayer, Layer } from '../doc/types'
import { buildDemoCar } from './demoCar'
import { coverageToOutsideMask, drawUvCoverage, drawUvWire } from './uvRaster'

// A layered template for the demo prototype, built like the official LMU templates:
// design layers, a Levels layer, a Region group (black/red/green/white), the UV wireframe
// and a "Mask (Disable for export)" layer.

const SIZE = 4096
const X0 = 356
const LPX = 4.7 * 720

/** Side-island pixel for a body position: s 0 = tail, 1 = nose; y = height in metres. */
function sidePx(side: -1 | 1, s: number, y: number): [number, number] {
  return side < 0 ? [X0 + (1 - s) * LPX, 3990 - y * 720] : [X0 + s * LPX, 760 - y * 720]
}

function sidePoly(ctx: CanvasRenderingContext2D, side: -1 | 1, pts: [number, number][]): void {
  ctx.beginPath()
  pts.forEach(([s, y], i) => {
    const [x, py] = sidePx(side, s, y)
    if (i === 0) ctx.moveTo(x, py)
    else ctx.lineTo(x, py)
  })
  ctx.closePath()
  ctx.fill()
}

function sideText(ctx: CanvasRenderingContext2D, side: -1 | 1, s: number, y: number, text: string, px: number, color: string, weight = '900'): void {
  const [x, py] = sidePx(side, s, y)
  ctx.save()
  ctx.font = `italic ${weight} ${px}px "Arial Black", Arial, Helvetica, sans-serif`
  ctx.fillStyle = color
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, x, py)
  ctx.restore()
}

function roundel(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath()
  ctx.roundRect(x - w / 2, y - h / 2, w, h, r)
  ctx.fill()
}

export interface DemoSetup {
  doc: LiveryDocument
  model: THREE.Group
}

export function buildDemoSetup(): DemoSetup {
  const { group } = buildDemoCar()
  const doc = new LiveryDocument(SIZE, SIZE, 'Demo Prototype')
  const full = (): HTMLCanvasElement => createCanvas(SIZE, SIZE)

  const base = makeFill('Base colour', 14, 40, 86)

  // Two stripes down the middle of the car: top, nose, tail and wing.
  const stripes = full()
  {
    const g = ctx2d(stripes)
    g.fillStyle = 'rgb(255, 176, 0)'
    const band = (a: number, b: number): void => {
      g.fillRect(X0 - 10, 2048 - b, LPX + 20, b - a)
      g.fillRect(X0 - 10, 2048 + a, LPX + 20, b - a)
      g.fillRect(1020 - b, 700, b - a, 520)
      g.fillRect(1020 + a, 700, b - a, 520)
      g.fillRect(2720 - b, 700, b - a, 520)
      g.fillRect(2720 + a, 700, b - a, 520)
      const k = 518 / 720
      g.fillRect(782 - b * k, 2950, (b - a) * k, 120)
      g.fillRect(782 + a * k, 2950, (b - a) * k, 120)
    }
    band(26, 92)
    g.fillStyle = '#fff'
    band(8, 22)
  }

  // A swoosh along both sides.
  const swoosh = full()
  {
    const g = ctx2d(swoosh)
    for (const side of [-1, 1] as const) {
      g.fillStyle = 'rgb(255, 176, 0)'
      sidePoly(g, side, [
        [1.02, 0.2],
        [1.02, 0.36],
        [0.62, 0.48],
        [0.3, 0.86],
        [0.12, 0.95],
        [0.0, 0.95],
        [-0.02, 0.88],
        [0.24, 0.66],
        [0.58, 0.34]
      ])
      g.fillStyle = '#fff'
      sidePoly(g, side, [
        [1.02, 0.36],
        [1.02, 0.4],
        [0.63, 0.52],
        [0.32, 0.9],
        [0.12, 0.98],
        [0.12, 0.95],
        [0.3, 0.86],
        [0.62, 0.48]
      ])
    }
  }

  // Number plates and sponsor names (white region in the material map).
  const plates = full()
  const plateRegion = full()
  {
    const g = ctx2d(plates)
    const r = ctx2d(plateRegion)
    r.fillStyle = '#fff'
    for (const side of [-1, 1] as const) {
      const [x, y] = sidePx(side, 0.47, 0.58)
      g.fillStyle = '#fff'
      roundel(g, x, y, 300, 250, 34)
      roundel(r, x, y, 300, 250, 34)
      g.fillStyle = '#111'
      g.font = 'italic 900 210px "Arial Black", Arial, Helvetica, sans-serif'
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillText('24', x, y + 8)
      sideText(g, side, 0.6, 0.66, 'PAINT BOOTH', 84, '#fff')
      sideText(r, side, 0.6, 0.66, 'PAINT BOOTH', 84, '#fff')
      sideText(g, side, 0.37, 0.42, 'LMU', 120, '#fff')
      sideText(r, side, 0.37, 0.42, 'LMU', 120, '#fff')
    }
    // On the nose, reading from the front.
    g.save()
    g.translate(X0 + 0.86 * LPX, 2048)
    g.rotate(Math.PI / 2)
    g.fillStyle = '#fff'
    roundel(g, 0, 0, 360, 220, 30)
    g.fillStyle = '#111'
    g.font = 'italic 900 180px "Arial Black", Arial, Helvetica, sans-serif'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText('24', 0, 6)
    g.restore()
    r.save()
    r.translate(X0 + 0.86 * LPX, 2048)
    r.rotate(Math.PI / 2)
    roundel(r, 0, 0, 360, 220, 30)
    r.restore()
    // Wing top face.
    g.save()
    g.translate(782, 3045)
    g.fillStyle = '#fff'
    g.font = 'italic 900 64px "Arial Black", Arial, Helvetica, sans-serif'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText('PAINT BOOTH', -250, 0)
    g.fillText('PAINT BOOTH', 250, 0)
    g.restore()
    // Mirrors in silver (chrome in the region map).
    g.fillStyle = '#c9ccd2'
    g.fillRect(3590, 2950, 300, 140)
  }

  // Carbon sills, wing underside and pylons (red region, painted dark in the livery too).
  const carbon = full()
  const carbonRegion = full()
  for (const c of [carbon, carbonRegion]) {
    const g = ctx2d(c)
    g.fillStyle = c === carbon ? '#1b1c1e' : '#f00'
    for (const side of [-1, 1] as const) {
      sidePoly(g, side, [
        [-0.01, 0.06],
        [1.01, 0.06],
        [1.01, 0.2],
        [0.92, 0.2],
        [0.2, 0.24],
        [-0.01, 0.24]
      ])
    }
    g.fillRect(300 + 963 + 10, 2950, 990, 200) // wing underside
    g.fillRect(3290, 2950, 120, 320) // pylons
  }

  // Chrome mirrors (green region).
  const mirrorRegion = full()
  {
    const g = ctx2d(mirrorRegion)
    g.fillStyle = '#0f0'
    g.fillRect(3590, 2950, 300, 140)
  }

  const levels: AdjustmentLayer = {
    id: newLayerId(),
    kind: 'adjustment',
    name: 'Levels 1',
    visible: true,
    opacity: 1,
    blendMode: 'normal',
    clipping: false,
    locked: false,
    adjustment: { type: 'levels', channels: [{ shadowInput: 0, highlightInput: 255, shadowOutput: 10, highlightOutput: 210, midtoneInput: 1 }] }
  }

  const region = makeGroup('Region', [
    makeFill('Region 0 (black, base paint)', 0, 0, 0),
    makePixelLayer('Region 1 (red, carbon)', carbonRegion),
    makePixelLayer('Region 2 (green, chrome)', mirrorRegion),
    makePixelLayer('Region 4 (white, logos and numbers)', plateRegion)
  ])
  region.role = 'region'
  region.visible = false
  region.open = false

  const uvOpts = {
    width: SIZE,
    height: SIZE,
    flipY: true,
    uvChannel: 0 as const,
    include: (m: THREE.Mesh) => m.userData.role === 'livery'
  }
  const wire = makePixelLayer('Wire', drawUvWire(group, uvOpts, 1.5))
  wire.role = 'guide'
  wire.opacity = 0.4
  const mask = makeFill('Mask (Disable for export)', 38, 38, 40)
  mask.role = 'exportMask'
  mask.mask = { canvas: coverageToOutsideMask(drawUvCoverage(group, uvOpts, 10)), x: 0, y: 0, defaultColor: 255, disabled: false }

  const design = makeGroup('Design', [makePixelLayer('Stripes', stripes), makePixelLayer('Swoosh', swoosh), makePixelLayer('Carbon parts', carbon), makePixelLayer('Numbers and sponsors', plates)])
  const children: Layer[] = [base, design, levels, region, wire, mask]
  doc.root.children = children
  doc.dirty = false
  return { doc, model: group }
}
