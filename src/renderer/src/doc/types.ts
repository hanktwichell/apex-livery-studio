import type { BlendMode, LayerEffectsInfo, AdjustmentLayer as PsdAdjustment } from 'ag-psd'

export type { BlendMode }

/**
 * What a layer is for in an LMU template:
 * - region: the group (or layer) that holds the material map, exported as <name>_region.tga
 * - guide: the UV wireframe, shown in 2D only
 * - exportMask: the "Mask (Disable for export)" layer, shown in 2D only
 * - spec: an iRacing spec map group (R metallic, G roughness, B clear coat), exported as car_spec_<id>.tga
 */
export type LayerRole = 'region' | 'guide' | 'exportMask' | 'spec'

export interface LayerMask {
  /** Alpha channel holds the mask value (255 = shows the layer). */
  canvas: HTMLCanvasElement
  x: number
  y: number
  /** Mask value outside the canvas, 0 or 255. */
  defaultColor: number
  disabled: boolean
}

export interface TextData {
  text: string
  font: string
  size: number
  bold: boolean
  italic: boolean
  color: string
  align: CanvasTextAlign
  letterSpacing: number
  strokeColor?: string
  strokeWidth?: number
}

interface LayerBase {
  id: number
  name: string
  visible: boolean
  /** 0..1 */
  opacity: number
  blendMode: BlendMode
  clipping: boolean
  locked: boolean
  /** Painting keeps the layer's transparency (Krita's alpha lock, Photoshop's lock transparent pixels). */
  lockAlpha?: boolean
  mask?: LayerMask
  effects?: LayerEffectsInfo
  role?: LayerRole
  /** ag-psd fields kept so a PSD saved back keeps what this app doesn't edit. */
  psdExtra?: Record<string, unknown>
}

export interface PixelLayer extends LayerBase {
  kind: 'pixel'
  canvas: HTMLCanvasElement
  x: number
  y: number
  /** Present on layers made with the Text tool; editing re-renders the canvas. */
  textData?: TextData
}

export interface GroupLayer extends LayerBase {
  kind: 'group'
  children: Layer[]
  open: boolean
}

export interface FillLayer extends LayerBase {
  kind: 'fill'
  color: { r: number; g: number; b: number }
}

export interface AdjustmentLayer extends LayerBase {
  kind: 'adjustment'
  adjustment: PsdAdjustment
}

export type Layer = PixelLayer | GroupLayer | FillLayer | AdjustmentLayer

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export const REGION_COLORS = [
  { key: 'black', label: 'Black', rgb: [0, 0, 0] as [number, number, number], hint: 'Base paint (the only region that can be metallic/flake)' },
  { key: 'red', label: 'Red', rgb: [255, 0, 0] as [number, number, number], hint: 'Carbon (overrides the design under it)' },
  { key: 'green', label: 'Green', rgb: [0, 255, 0] as [number, number, number], hint: 'Chrome, sticker or wrap finish' },
  { key: 'blue', label: 'Blue', rgb: [0, 0, 255] as [number, number, number], hint: 'Chrome, sticker or wrap finish' },
  { key: 'white', label: 'White', rgb: [255, 255, 255] as [number, number, number], hint: 'Logos and number plates' }
] as const

export type RegionKey = (typeof REGION_COLORS)[number]['key']
