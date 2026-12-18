import { createCanvas, ctx2d } from '../doc/document'
import type { CameraView } from '../three/Viewer'

// One image to send for sign-off: the car from several sides, the flat livery, and a header
// with the livery's name, version, date and designer, as teams approve paint schemes from renders.

export const SHEET_VIEWS: { id: CameraView; label: string }[] = [
  { id: 'front34', label: '3/4 front' },
  { id: 'left', label: 'Left side' },
  { id: 'right', label: 'Right side' },
  { id: 'rear34', label: '3/4 rear' },
  { id: 'front', label: 'Front' },
  { id: 'rear', label: 'Rear' },
  { id: 'top', label: 'Top' }
]

export interface SheetOptions {
  title: string
  subtitle: string
  version: string
  designer: string
  notes: string
  date: string
  views: CameraView[]
  texture: boolean
  /** Tiles when the renders are given as they are (overrides views and texture). */
  tiles?: number
  width: number
  height: number
}

export interface SheetLayout {
  header: number
  pad: number
  label: number
  cols: number
  rows: number
  tileW: number
  tileH: number
  top: number
}

export function sheetLayout(o: SheetOptions): SheetLayout {
  const n = o.tiles ?? o.views.length + (o.texture ? 1 : 0)
  const cols = n <= 1 ? 1 : n <= 4 ? 2 : n <= 6 ? 3 : n <= 12 ? 4 : n <= 20 ? 5 : n <= 30 ? 6 : Math.ceil(Math.sqrt(n * 1.6))
  const rows = Math.max(1, Math.ceil(n / cols))
  const u = o.height / 1080
  const header = Math.round((o.notes.trim() ? 150 : 118) * u)
  const pad = Math.round(18 * u)
  const label = Math.round(30 * u)
  const tileW = Math.floor((o.width - pad * (cols + 1)) / cols)
  const tileH = Math.floor((o.height - header - pad * (rows + 1) - label * rows) / rows)
  return { header, pad, label, cols, rows, tileW, tileH, top: header + pad }
}

function fit(g: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (g.measureText(text).width <= maxW) return text
  let s = text
  while (s.length > 1 && g.measureText(s + '...').width > maxW) s = s.slice(0, -1)
  return s + '...'
}

export function composeSheet(o: SheetOptions, renders: HTMLCanvasElement[], livery: HTMLCanvasElement | null, background: string, labels?: string[]): HTMLCanvasElement {
  const L = sheetLayout(o)
  const u = o.height / 1080
  const c = createCanvas(o.width, o.height)
  const g = ctx2d(c)
  const font = (px: number, weight = 400): string => `${weight} ${Math.round(px * u)}px "Segoe UI", system-ui, -apple-system, Helvetica, Arial, sans-serif`
  g.fillStyle = '#1b1d21'
  g.fillRect(0, 0, o.width, o.height)

  // Header.
  g.fillStyle = '#111317'
  g.fillRect(0, 0, o.width, L.header)
  g.fillStyle = '#ff7a1a'
  g.fillRect(0, L.header - Math.max(2, Math.round(4 * u)), o.width, Math.max(2, Math.round(4 * u)))
  const x0 = L.pad + Math.round(6 * u)
  const right = o.width - x0
  g.textBaseline = 'alphabetic'
  // Right block first, so the title can use what is left.
  g.textAlign = 'right'
  g.fillStyle = '#ffffff'
  g.font = font(34, 700)
  const ver = o.version.trim()
  if (ver) g.fillText(ver, right, Math.round(56 * u))
  g.font = font(19)
  g.fillStyle = '#b4b8c0'
  const meta = [o.date, o.designer.trim()].filter(Boolean).join('   ')
  g.fillText(meta, right, Math.round(90 * u))
  const rightW = Math.max(ver ? (g.font = font(34, 700), g.measureText(ver).width) : 0, (g.font = font(19), g.measureText(meta).width))
  g.textAlign = 'left'
  const titleW = right - rightW - x0 - Math.round(40 * u)
  g.fillStyle = '#ffffff'
  g.font = font(38, 700)
  g.fillText(fit(g, o.title.trim() || 'Livery', titleW), x0, Math.round(58 * u))
  g.fillStyle = '#b4b8c0'
  g.font = font(19)
  g.fillText(fit(g, o.subtitle, titleW), x0, Math.round(90 * u))
  if (o.notes.trim()) {
    g.fillStyle = '#e6e7ea'
    g.font = font(19)
    g.fillText(fit(g, o.notes.trim(), right - x0), x0, Math.round(126 * u))
  }

  // Tiles.
  const tiles: { img: HTMLCanvasElement; label: string; flat?: boolean }[] = renders.map((img, i) => ({ img, label: labels?.[i] ?? SHEET_VIEWS.find((v) => v.id === o.views[i])?.label ?? o.views[i] }))
  if (livery) tiles.push({ img: livery, label: 'Livery', flat: true })
  tiles.forEach((t, i) => {
    const col = i % L.cols
    const row = Math.floor(i / L.cols)
    const x = L.pad + col * (L.tileW + L.pad)
    const y = L.top + row * (L.tileH + L.label + L.pad)
    g.save()
    g.beginPath()
    g.roundRect(x, y, L.tileW, L.tileH, Math.round(6 * u))
    g.clip()
    g.fillStyle = t.flat ? '#26282d' : background
    g.fillRect(x, y, L.tileW, L.tileH)
    if (t.flat) {
      // The flat livery, whole, centered in the tile.
      const k = Math.min(L.tileW / t.img.width, L.tileH / t.img.height) * 0.94
      const w = t.img.width * k
      const h = t.img.height * k
      g.imageSmoothingQuality = 'high'
      g.drawImage(t.img, x + (L.tileW - w) / 2, y + (L.tileH - h) / 2, w, h)
    } else g.drawImage(t.img, x, y, L.tileW, L.tileH)
    g.restore()
    g.fillStyle = '#c9ccd2'
    g.font = font(18, 600)
    g.textAlign = 'left'
    g.fillText(fit(g, t.label, L.tileW - Math.round(8 * u)), x + Math.round(4 * u), y + L.tileH + Math.round(22 * u))
  })
  return c
}

/** Text in the tile at `index` (a free cell of the grid): a heading and one line per entry. */
export function drawTextTile(c: HTMLCanvasElement, o: SheetOptions, index: number, heading: string, lines: string[]): void {
  const L = sheetLayout(o)
  const u = o.height / 1080
  const g = ctx2d(c)
  const font = (px: number, weight = 400): string => `${weight} ${Math.round(px * u)}px "Segoe UI", system-ui, -apple-system, Helvetica, Arial, sans-serif`
  const x = L.pad + (index % L.cols) * (L.tileW + L.pad)
  const y = L.top + Math.floor(index / L.cols) * (L.tileH + L.label + L.pad)
  g.fillStyle = '#26282d'
  g.beginPath()
  g.roundRect(x, y, L.tileW, L.tileH, Math.round(6 * u))
  g.fill()
  const left = x + Math.round(20 * u)
  const maxW = L.tileW - Math.round(40 * u)
  const step = Math.round(27 * u)
  let ty = y + Math.round(40 * u)
  g.textAlign = 'left'
  g.textBaseline = 'alphabetic'
  g.fillStyle = '#ffffff'
  g.font = font(22, 700)
  g.fillText(fit(g, heading, maxW), left, ty)
  ty += Math.round(14 * u)
  g.font = font(18)
  const room = Math.max(1, Math.floor((y + L.tileH - Math.round(16 * u) - ty) / step))
  const shown = lines.length > room ? lines.slice(0, room - 1) : lines
  for (const line of shown) {
    ty += step
    g.fillStyle = '#d8dade'
    g.fillText(fit(g, line, maxW), left, ty)
  }
  if (shown.length < lines.length) {
    ty += step
    g.fillStyle = '#9ea2ab'
    g.fillText(`and ${lines.length - shown.length} more`, left, ty)
  }
}

export function today(): string {
  const d = new Date()
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** v3 -> v4, "Round 2" -> "Round 3"; otherwise the same label. */
export function nextVersion(v: string): string {
  const m = v.match(/^(.*?)(\d+)(\D*)$/)
  return m ? `${m[1]}${+m[2] + 1}${m[3]}` : v
}
