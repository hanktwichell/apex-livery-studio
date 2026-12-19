import { createCanvas, ctx2d, type LiveryDocument } from '../doc/document'
import type { Layer, PixelLayer } from '../doc/types'
import { densityIn, logoCapBytes, logoSharpness, type DensityField, type LogoSharpness } from '../three/texelDensity'

// Texture sharpness (View > Texture Sharpness): which picture logos are drawn bigger than their
// own pixels, for the 3D view's heat map and the list beside it. SVG, PDF and type are drawn at
// the size they are used, so only picture logos (PNG, JPEG...) can be soft by themselves.

/** Layers that show on the car, bottom of the stack first, leaving out the template's guide, mask and material map. */
function shownLayers(doc: LiveryDocument): PixelLayer[] {
  const out: PixelLayer[] = []
  const visit = (children: Layer[]): void => {
    for (const l of children) {
      if (!l.visible || l.opacity < 0.2) continue
      if (l.role === 'guide' || l.role === 'exportMask' || l.role === 'region' || l.role === 'spec') continue
      if (l.kind === 'group') visit(l.children)
      else if (l.kind === 'pixel' && !l.ghost) out.push(l)
    }
  }
  visit(doc.root.children)
  return out
}

/** A picture logo: a placed or transformed layer whose original is pixels. */
export function isPictureLogo(l: PixelLayer): boolean {
  return l.source?.kind === 'raster' && !l.textData
}

/** File pixels per picture pixel of a flat logo, in its most stretched direction. */
function flatScale(l: PixelLayer): number {
  const xf = l.source!.xf
  return Math.max(Math.abs(xf.sx), Math.abs(xf.sy))
}

/** A wrapped logo's own pixels per centimeter on the car (the fewer of across and down). */
function wrappedPerCm(l: PixelLayer, cmPerUnit: number): number | null {
  const s = l.source!
  const d = s.decal
  if (!d || !(d.width > 0) || !(d.height > 0)) return null
  return Math.min(s.width / (d.width * cmPerUnit), s.height / (d.height * cmPerUnit))
}

/**
 * The logo map for the 3D view (texelDensity.logoCapBytes per pixel), at most `maxSize` on its
 * long side; layers above a picture logo hide it again. Null when the file has no picture logo.
 */
export function logoCapMap(doc: LiveryDocument, cmPerUnit: number, maxSize = 1024): HTMLCanvasElement | null {
  const layers = shownLayers(doc)
  const first = layers.findIndex(isPictureLogo)
  if (first < 0) return null
  const k = Math.min(1, maxSize / Math.max(doc.width, doc.height))
  const W = Math.max(1, Math.round(doc.width * k))
  const H = Math.max(1, Math.round(doc.height * k))
  const map = createCanvas(W, H)
  const g = ctx2d(map)
  g.fillStyle = 'rgb(255,255,255)'
  g.fillRect(0, 0, W, H)
  const tmp = createCanvas(W, H)
  const t = ctx2d(tmp)
  for (const l of layers.slice(first)) {
    let rgb = [255, 255, 255]
    if (isPictureLogo(l)) {
      const [r, gg] = l.source!.decal ? logoCapBytes({ logoPerCm: wrappedPerCm(l, cmPerUnit) ?? undefined }) : logoCapBytes({ scale: flatScale(l) })
      rgb = [r, gg, 255]
    }
    t.globalCompositeOperation = 'copy'
    t.drawImage(l.canvas, l.x * k, l.y * k, l.canvas.width * k, l.canvas.height * k)
    const m = l.mask
    if (m && !m.disabled && m.defaultColor === 0) {
      t.globalCompositeOperation = 'destination-in'
      t.drawImage(m.canvas, m.x * k, m.y * k, m.canvas.width * k, m.canvas.height * k)
    }
    t.globalCompositeOperation = 'source-in'
    t.fillStyle = `rgb(${rgb.join(',')})`
    t.fillRect(0, 0, W, H)
    g.drawImage(tmp, 0, 0)
  }
  return map
}

export interface LogoReport {
  id: number
  name: string
  wrapped: boolean
  /** The picture's own width in pixels. */
  width: number
  sharp: LogoSharpness
}

/**
 * Every shown picture logo with how sharp it comes out where it sits, softest first. Logos over
 * no part of the car are left out.
 */
export function logoReports(doc: LiveryDocument, field: DensityField, cmPerUnit: number): LogoReport[] {
  const out: LogoReport[] = []
  for (const l of shownLayers(doc)) {
    if (!isPictureLogo(l)) continue
    const s = l.source!
    const template = densityIn(field, l.x, l.y, l.canvas.width, l.canvas.height)
    if (!(template > 0)) continue
    const sharp = s.decal
      ? logoSharpness({ width: s.width, logoPerCm: wrappedPerCm(l, cmPerUnit) ?? undefined, cmPerUnit, template })
      : logoSharpness({ width: s.width, scale: flatScale(l), cmPerUnit, template })
    if (sharp) out.push({ id: l.id, name: l.name, wrapped: !!s.decal, width: s.width, sharp })
  }
  return out.sort((a, b) => b.sharp.upscale - a.sharp.upscale)
}
