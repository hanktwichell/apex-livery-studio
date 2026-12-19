import type { BlendMode, LayerEffectsInfo, AdjustmentLayer as PsdAdjustment } from 'ag-psd'
import type { FinishTexture } from '../iracing/specTexture'
import type { StripeData } from '../editor/stripes'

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
  /** Outlines from the inside out, each `width` px wide around the type and the outlines inside it. */
  outlines?: TextOutline[]
  /** Slant in degrees, positive leaning right. Set into the type, so outlines keep an even width. */
  skew?: number
  /** Width as a fraction of the font's own (1 = as drawn). */
  stretch?: number
  /** A hard shadow of the type and its outlines, offset in px. */
  shadow?: TextShadow
  /** A racing number, edited with the number controls. */
  number?: boolean
  /**
   * Bend in degrees: how much of a circle the widest line spans. Positive bends the type up
   * like a bridge, negative bends it down like a smile. 0 or missing is straight type.
   */
  arc?: number
  /** A plate or roundel drawn behind a number. */
  panel?: NumberPanel
  /** Race numbers made together share this: a change to one is made to all of them. */
  link?: string
}

export interface NumberPanel {
  shape: 'rect' | 'roundel'
  color: string
  /** A border around the panel, `width` px wide. */
  border?: TextOutline
  /** Space round the digits as a share of the type size (default 0.2). */
  pad?: number
}

export interface TextOutline {
  color: string
  width: number
}

export interface TextShadow {
  color: string
  x: number
  y: number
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
  /** Photoshop's Fill Opacity (0..1): fades the layer's own pixels but not its layer style. */
  fillOpacity?: number
  role?: LayerRole
  /**
   * The finish this layer gives the car where it shows: the color written into LMU's region
   * map or iRacing's spec map over the material group. Normal layers above without one take it away.
   */
  finish?: [number, number, number]
  /** iRacing: the finish varies pixel by pixel (metal flake, glitter, brushed metal, carbon weave). */
  finishTexture?: FinishTexture
  /** Shown only through its finish: left out of the paint, so the design is seen only in reflections. */
  ghost?: boolean
  /** ag-psd fields kept so a PSD saved back keeps what this app doesn't edit. */
  psdExtra?: Record<string, unknown>
}

/** Where a layer's original sits: center in document pixels, scale, rotation and skew in degrees. */
export interface XForm {
  tx: number
  ty: number
  sx: number
  sy: number
  rot: number
  skew: number
}

/**
 * A logo wrapped onto the car in 3D. The layer's pixels are the logo projected along the
 * surface normal at its center. Positions and directions are in the model's own space.
 */
export interface Decal {
  origin: [number, number, number]
  normal: [number, number, number]
  /** The logo's up; squared against the normal where it is used. */
  up: [number, number, number]
  /** Size in model units. */
  width: number
  height: number
  /** How far either side of the surface the projection reaches, as a share of the longer side. */
  depth: number
  /** Faces turned further than this from the projection are left clear, in degrees. */
  maxAngle: number
  /** Mirrored left to right. */
  flip: boolean
  /** The model it was placed on (its geometry's signature). */
  model: string
  /** The 2D placement it was last projected for; a different source.xf means it moved in 2D. */
  xf: XForm
  /** Drawn flat because no matching model was loaded; projected again once one is. */
  stale?: boolean
}

/**
 * The original of a placed logo, or of a layer that has been scaled or rotated. The layer's
 * pixels are rendered from it, so transforms never lose quality. Treated as immutable: a
 * change makes a new object, so undo steps can keep the old one.
 */
export interface LayerSource {
  /** pdf: a PDF or Illustrator file, drawn from a picture of its page made at about the size it is used. */
  kind: 'raster' | 'svg' | 'pdf'
  /** What is drawn: the original pixels, the decoded SVG, or the picture of a PDF's page. */
  image: HTMLCanvasElement | HTMLImageElement
  /** Size of the original in its own pixels (an SVG's intrinsic size). */
  width: number
  height: number
  xf: XForm
  /** The SVG markup, for re-coloring and saving. */
  svg?: string
  /** The file as imported (PNG, JPEG, SVG...), written into a PSD as the smart object's contents. */
  data?: Uint8Array
  fileName?: string
  /** An imported file (a logo). False when a transform kept the layer's own pixels. */
  placed: boolean
  /** Photoshop smart object id, kept when saving again. */
  uid?: string
  /** The last render was cut to the area around the document. */
  clipped?: boolean
  /** Wrapped onto the car in 3D. */
  decal?: Decal
  /** Corner pin: the four corners (top-left, top-right, bottom-right, bottom-left) in the box, 0 to 1. */
  pin?: [number, number][]
}

export interface PixelLayer extends LayerBase {
  kind: 'pixel'
  canvas: HTMLCanvasElement
  x: number
  y: number
  /** Present on layers made with the Text tool; editing re-renders the canvas. */
  textData?: TextData
  /** Present on placed logos and on layers that have been transformed. */
  source?: LayerSource
  /** Present on layers made with Preset Design Elements and Shapes: editing draws them again from the car. */
  stripes?: StripeData
  /**
   * Team Set: the drivers (or lineups) this field layer is unlinked for, by profile id, each with
   * its own placement there once moved (null until then). Other profiles follow the design's.
   */
  teamPlacement?: Record<string, TeamPlacement | null>
  /**
   * Linked logos: copies of one logo share this id. Swapping the file, changing its colors or
   * resizing one copy does the same to the others (`editor/linkedLogos.ts`).
   */
  logoLink?: string
}

/** Where an unlinked Team Set layer sits for one driver or lineup. */
export interface TeamPlacement {
  x: number
  y: number
  xf?: XForm
  decal?: Decal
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
  { key: 'green', label: 'Green', rgb: [0, 255, 0] as [number, number, number], hint: 'Sticker, chrome or wrap finish (number boards and class stickers in LMU templates)' },
  { key: 'blue', label: 'Blue', rgb: [0, 0, 255] as [number, number, number], hint: 'Chrome, sticker or wrap finish' },
  { key: 'white', label: 'White', rgb: [255, 255, 255] as [number, number, number], hint: 'Logos and number plates' }
] as const

export type RegionKey = (typeof REGION_COLORS)[number]['key']
