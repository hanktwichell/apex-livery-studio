// Types shared by the main process, the preload bridge and the renderer.

export interface FileFilter {
  name: string
  extensions: string[]
}

export interface OpenFileResult {
  path: string
  name: string
  data: Uint8Array
}

export interface AppSettings {
  lmuInstallPath: string | null
  exportFolder: string | null
  templatesFolder: string | null
  recentFiles: string[]
  carProfiles: Record<string, CarProfile>
  liveLinkPort: number
  autoExportOnSave: boolean
  lastExportName: string | null
  textureResolution3D: 1024 | 2048 | 4096
  /** Finish per region (black, red, green, blue, white) for the 3D preview. */
  regionFinishes: string[]
  exportSize: 4096 | 2048
  snapRegionColors: boolean
  layout: 'split' | '2d' | '3d'
  showWire: boolean
  showExportMask: boolean
  background3D: string
  /** The 3D view's lighting. */
  lighting3D?: Lighting3D
  /** Car parts per model (by model signature): body style and surfaces moved to another part. */
  carParts?: Record<string, CarPartsEdits>
  fg: string
  bg: string
  /**
   * 3D models the user has loaded that are cars in the model catalog, by catalog id
   * (CatalogCar.id): opening that car's template loads its model.
   */
  carModels?: Record<string, string>
  /** Model used last, kept loaded when a template has no linked model. */
  lastModelPath: string | null
  /** Game a new document is for when the file doesn't say. */
  defaultGame: Game
  iracingCustomerId: string
  iracingTeamId: string
  /** Documents\iRacing\paint, found or picked. */
  iracingPaintFolder: string | null
  /** Where the user keeps iRacing's paint templates (unzipped from the member site). */
  iracingTemplatesFolder: string | null
  /** Car folder (under paint) last used for each template, by template key. */
  iracingCarFolders: Record<string, string>
  lastIracingExport: IracingExportSettings | null
  showGrid: boolean
  gridSize: number
  snapToGrid: boolean
  /** Move tool: what a click picks (off: the active layer stays). */
  autoSelect: 'off' | 'layer' | 'group'
  /** Move tool: the active layer's box and handles, without Ctrl+T. */
  showTransformControls: boolean
  /** Moving and scaling snap to the canvas, the selection and other layers' edges and centres. */
  smartGuides: boolean
  /** Lines between pixels when zoomed in to 800% and more. */
  pixelGrid: boolean
  /** The approval sheet's last settings. */
  approvalSheet?: ApprovalSheetSettings
  /** The share package's last settings. */
  sharePackage?: SharePackageSettings
  /** Zones per template (by zoneKey: template name and size). */
  zonePresets?: Record<string, ZonePreset[]>
  /** Zones drawn over the 2D view. */
  showZones?: boolean
  /** Swatch groups shown in every file. */
  swatchLibrary?: SwatchGroupData[]
  /** Minutes between autosave copies of a changed file; 0 turns autosave off. Unset: 1. */
  autosaveMinutes?: number
}

export interface SwatchGroupData {
  id: string
  name: string
  colors: { hex: string; name?: string }[]
}

/** An item of a menu shown at the pointer. */
export interface PopupItem {
  id?: string
  label?: string
  enabled?: boolean
  type?: 'separator'
}

/** A zone as kept in settings and zone files (zones.ts's Zone). */
export interface ZonePreset {
  id: string
  name: string
  kind: 'number' | 'sponsor' | 'clear'
  x: number
  y: number
  w: number
  h: number
  minHeight?: number
  minContrast?: number
}

export interface CarPartsEdits {
  style?: 'gt' | 'ic' | 'prototype'
  /** Surface key to part key ('door:left'). */
  moves: Record<string, string>
}

export interface Lighting3D {
  mode: 'studio' | 'track'
  /** Clock time at Le Mans in race week, in hours. */
  time: number
  /** The car's compass heading in degrees. */
  heading: number
  /** An id from WEATHER in three/lighting.ts. */
  weather: string
}

export interface ApprovalSheetSettings {
  designer: string
  version: string
  views: string[]
  texture: boolean
  height: 1080 | 2160
}

export interface SharePackageSettings {
  designer: string
  psd: boolean
  flat: boolean
  renders: boolean
}

/** What a document is for: an LMU livery, an iRacing paint, or a plain image (standalone editing). */
export type Game = 'lmu' | 'iracing' | 'image'

export type IracingPaintKind = 'car' | 'car_num' | 'team' | 'helmet' | 'suit'

export interface IracingExportSettings {
  kind: IracingPaintKind
  carFolder: string
  size: 2048 | 1024
  spec: boolean
}

export type TemplateSource = 'lmu' | 'iracing' | 'library'

export interface TemplateEntry {
  path: string
  name: string
  source: TemplateSource
  folder: string
  size: number
  mtime: number
  /** An LMU template from the template list that is not on disk yet; path is where it will go. */
  remote?: { download: number }
}

/** A download in progress: bytes received of the total. */
export interface TemplateProgress {
  name: string
  got: number
  total: number
}

/** How a 3D model maps onto a livery template. Stored per model in settings. */
export interface CarProfile {
  id: string
  name: string
  modelPath: string | null
  /** Template file names (without extension) this model is used for, e.g. Template_GT3_Porsche911LMGT3R_2025 */
  templates: string[]
  flipV: boolean
  uvChannel: number
  /** mesh or material name -> role */
  parts: Record<string, PartRole>
  rotation: [number, number, number]
  scale: number
}

export type PartRole = 'livery' | 'original' | 'glass' | 'tyre' | 'rim' | 'black' | 'hidden'

export interface LiveLinkFrameHeader {
  kind: 'livery' | 'region'
  width: number
  height: number
  docName: string
  docPath?: string
  frameId: number
}

export interface LiveLinkStatus {
  listening: boolean
  port: number
  clients: number
  lastClientName: string | null
  error?: string
}

export interface LmuExportRequest {
  folder: string
  baseName: string
  livery: Uint8Array
  region: Uint8Array | null
}

export interface LmuExportResult {
  liveryPath: string
  regionPath: string | null
}

export type MenuCommand =
  | 'new-blank'
  | 'new-image'
  | 'open'
  | 'open-template'
  | 'close'
  | 'save'
  | 'save-as'
  | 'export-lmu'
  | 'export-lmu-quick'
  | 'export-image'
  | 'export-region'
  | 'follow-file'
  | 'stop-follow'
  | 'import-image'
  | 'import-model'
  | 'undo'
  | 'redo'
  | 'layout-2d'
  | 'layout-split'
  | 'layout-3d'
  | 'zoom-in'
  | 'zoom-out'
  | 'zoom-fit'
  | 'toggle-region-view'
  | 'toggle-uv-wire'
  | 'reset-3d-view'
  | 'settings'
  | 'about'
  | 'install-ps-plugin'
  | 'free-transform'
  | 'duplicate-layer'
  | 'delete-layer'
  | 'new-layer'
  | 'new-group'
  | 'merge-down'
  | 'screenshot-3d'
  | 'approval-sheet'
  | 'share-package'
  | 'roster'
  | 'save-version'
  | 'compare-versions'
  | 'open-autosave'
  | 'update-template'
  | 'cut'
  | 'copy'
  | 'copy-merged'
  | 'paste'
  | 'clear'
  | 'fill-fg'
  | 'flip-h'
  | 'flip-v'
  | 'rotate-cw'
  | 'rotate-ccw'
  | 'new-fill'
  | 'group-layer'
  | 'add-mask'
  | 'delete-mask'
  | 'rasterize'
  | 'bring-forward'
  | 'send-backward'
  | 'create-region'
  | 'generate-guides'
  | 'select-all'
  | 'deselect'
  | 'invert-selection'
  | 'new-from-template'
  | 'save-as-template'
  | 'new-iracing'
  | 'export-iracing'
  | 'export-iracing-quick'
  | 'select-color-range'
  | 'select-layer-alpha'
  | 'select-feather'
  | 'select-grow'
  | 'select-shrink'
  | 'select-border'
  | 'select-smooth'
  | 'filter-gaussian-blur'
  | 'filter-motion-blur'
  | 'filter-sharpen'
  | 'filter-noise'
  | 'filter-pixelate'
  | 'filter-hue-saturation'
  | 'filter-brightness-contrast'
  | 'filter-levels'
  | 'filter-colorize'
  | 'filter-posterize'
  | 'filter-threshold'
  | 'filter-color-to-alpha'
  | 'filter-desaturate'
  | 'filter-invert'
  | 'filter-repeat'
  | 'adj-hue-saturation'
  | 'adj-brightness-contrast'
  | 'adj-levels'
  | 'adj-invert'
  | 'new-pattern-layer'
  | 'lock-alpha'
  | 'toggle-grid'
  | 'toggle-zones'
  | 'fill-number-zones'
  | 'toggle-snap'
  | 'grid-settings'
  | 'view-flip'
  | 'logo-replace'
  | 'logo-reset'
  | 'logo-colors'
  | 'align-left'
  | 'align-hcenter'
  | 'align-right'
  | 'align-top'
  | 'align-vcenter'
  | 'align-bottom'
  | 'toggle-pixel-grid'
  | 'new-image'
  | 'image-size'
  | 'canvas-size'
  | 'crop-selection'
  | 'trim'
  | 'canvas-rot-cw'
  | 'canvas-rot-ccw'
  | 'canvas-rot-180'
  | 'canvas-flip-h'
  | 'canvas-flip-v'
  | 'view-rotate-left'
  | 'view-rotate-right'
  | 'view-rotate-reset'
  | 'toggle-symmetry'
  | 'mirror-left-to-right'
  | 'mirror-right-to-left'
  | 'pop-out-3d'
  | 'create-spec-map'
  | 'toggle-game'
