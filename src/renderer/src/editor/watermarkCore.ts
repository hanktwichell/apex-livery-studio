/**
 * Watermarks on exports from alpha and beta builds (Hank, Dec 18). The full release (RELEASE_STAGE
 * '') exports clean files. Saving the project (.psd, autosave, versions) is never watermarked, and
 * neither are region or spec maps, since the game reads those as masks.
 *
 * Livery files (game files, flat images) get the build name tiled across the whole texture, so it
 * shows on the car whatever the template's layout. The app itself never shows it, and pictures
 * (Photo Mode, screenshots, sheets) stay clean so demos look right (Hank, Dec 18).
 *
 * It always draws onto a copy: the canvas passed in is never changed. No runtime imports, so the Node tests can load it; watermark.ts fills in this build's stage.
 */

/** "LIVERYHAUS BETA", or '' when this build exports clean files. */
export function watermarkText(stage: string): string {
  return stage ? `LIVERYHAUS ${stage.toUpperCase()}` : ''
}

function createCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

const ctx2d = (c: HTMLCanvasElement): CanvasRenderingContext2D => c.getContext('2d')!

function copyOf(src: HTMLCanvasElement): HTMLCanvasElement {
  const c = createCanvas(src.width, src.height)
  ctx2d(c).drawImage(src, 0, 0)
  return c
}

const FONT = '"Saira Condensed Black", "Arial Black", Impact, sans-serif'

/** The texture with the build name tiled across it, on a copy; the same canvas in a full release. */
export function watermarkTexture(src: HTMLCanvasElement, stage: string): HTMLCanvasElement {
  const text = watermarkText(stage)
  if (!text) return src
  const c = copyOf(src)
  const g = ctx2d(c)
  const size = Math.max(12, Math.round(c.width / 22))
  g.save()
  g.font = `900 ${size}px ${FONT}`
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.lineJoin = 'round'
  g.lineWidth = Math.max(2, size * 0.12)
  const stepX = g.measureText(text).width + size * 2.5
  const stepY = size * 3.2
  g.translate(c.width / 2, c.height / 2)
  g.rotate(-Math.PI / 6)
  const reach = Math.hypot(c.width, c.height)
  for (let y = -reach, row = 0; y <= reach; y += stepY, row++) {
    for (let x = -reach + (row % 2) * (stepX / 2); x <= reach; x += stepX) {
      g.globalAlpha = 0.28
      g.strokeStyle = '#000'
      g.strokeText(text, x, y)
      g.globalAlpha = 0.42
      g.fillStyle = '#fff'
      g.fillText(text, x, y)
    }
  }
  g.restore()
  return c
}
