import * as THREE from 'three'
import { Compositor, setStyledDecalRenderer } from '../doc/compositor'
import { applyEffects, hasRenderableEffects, type EffectsContext } from '../doc/effects'
import { LiveryDocument, createCanvas, ctx2d, makeFill, makeGroup, makePixelLayer, newLayerId, layerBounds, type ChangeKind } from '../doc/document'
import type { AdjustmentLayer, FillLayer, GroupLayer, Layer, LayerMask, LayerSource, PixelLayer, TeamPlacement, TextData } from '../doc/types'
import type { AdjustmentLayer as PsdAdjustment } from 'ag-psd'
import { accCarText, accRaceNumber, customsFromPick, encodeUtf16le, mergeAccCar } from '../../../shared/accCustoms'
import type { AccInstallSettings, AccLibraryCar, AppSettings, AssetPackProgress, AssetPackResult, Game, IracingExportSettings, LiveLinkFrameHeader, LiveLinkStatus, MenuCommand, PartRole, PhotoSettings, ShowcaseSettings, LibraryLogo, StockLivery, TemplateEntry, TemplateSource } from '../../../shared/ipc'
import { History, type HistoryEntry } from './history'
import { PixelEdit, crop, parseColor } from './pixels'
import { BrushStroke } from './brush'
import { Selection, type SelShape, type SelMode, featherMask, growMask, borderMask, smoothMask } from './selection'
import { FILTERS, filterById, defaultValues, filterMaskCanvas, type FilterDef, type FilterValues } from './filters'
import { drawPattern, type PatternOptions } from './patterns'
import { DEFAULT_SPEC, SPEC_PRESETS, iracingFileNames } from '../iracing/spec'
import { LiveScheduler, liveTarget } from '../iracing/livePreview'
import type { FinishTexture } from '../iracing/specTexture'
import { findCarPatterns, patternLabel, recolorPixels } from '../iracing/carPatterns'
import { layoutRow, rowOrder, unionRect, type RowDirection } from './rowLayout'
import { DEFAULT_FADE, drawFadeMask, glitchCanvas, type FadeOptions } from './fade'
import { DECAL_LAYER, blockKind, findTemplateZones, fitToZone, offPaintFraction } from './templateZones'
import { guessGame } from '../io/psdImport'
import { LIFTED_OVERLAYS, hasOverlayLayers, overlayLayers, sinkBelowOverlays } from './overlayParts'
import { guardTemplate, isTemplatePart, markOf, markTemplate, templateParts, type TemplateMarks } from './templateGuard'
import { applyRows, carPartsPreview, compareLayouts, isTemplateItem, islandMaskOf, layersUnder, offsetAt, planRows, remapBounds, remapPixels, remapTable, type LayoutDiff, type UpdateRow } from './templateUpdate'
import { PointMapper, alignment, buildTransfer, fitCars, texelRatio, surfaceTree, transferBounds, transferLayer, transferPixels, transformSurface, type Transfer, type TriSurface } from './uvTransfer'
import { runExportChecks, uvCover, type ExportCheck } from './exportCheck'
import { composeSheet, drawTextTile, nextVersion, sheetLayout, today, type SheetOptions } from './approvalSheet'
import { changeText, diffLayers, layerMarks, pixelDiff, readVersions, versionStem, versionsFolder, writeVersions, type LayerChange, type LayerMarks, type VersionEntry } from './versions'
import { numberData, numberToken, type NumberStyleId } from './numbers'
import { NAME_SPOTS, NUMBER_SPOTS, findSpot, mirrorSpot, newLinkId, spotLabel, spotSize, type NameSpotId, type NumberSpotDef, type NumberSpotId, type ReadFrom, type SpotAnchor } from './raceNumbers'
import { cleanGroups, imageColors, layerColors, newSwatchId, normHex, withColors, type Swatch, type SwatchGroup, type SwatchPlace } from './swatches'
import { brandByName, brandSwatches } from './brandColors'
import { readSwatchFile, writeAco, writeAse, writeGpl } from '../io/swatchFiles'
import { DEFAULT_MIN_CONTRAST, contrast, contrastWithPaint, isNumberLayer, layerRect, newZoneId, nextZoneName, zoneChecks, zoneContains, zoneKey, type NumberMeasure, type Zone, type ZoneKind } from './zones'
import { applyRosterRow } from './rosterApply'
import { SWITCH, flagMarker, isFlagField } from './roster'
import { cleanTeam, teamProfiles, teamRoster, type Profile, type Team } from './team'
import { loadFlags, setCustomFlags } from './flags'
import { fieldKey as fieldKeyOf, fillText, fillTokens, rowAccent, rowValues, iracingRowId, lmuRowName, rosterFields, rowLabel, type Roster, type RosterExport, type RosterFields, type RosterResult } from './roster'
import { TransformSession, alphaBounds, applySnap, renderInto, renderPlaced, setDecalProjector, snapLayer, type LayerSnap } from './transform'
import { traceLogo, type TraceOptions, type TraceResult } from './trace/traceLogo'
import { describeXf, normDeg, recolorSvg, scaling, sourceMatrix, svgColors, svgSource, translation, xfMatrix } from './layerSource'
import { keepContentRect, layerBox, pickLayerAt } from './bounds'
import { canvasTurn, captureDoc, cropToDocument, extendBackground, restoreDoc, stateBytes, transformDocument } from './docOps'
import { floodMask } from './floodFill'
import { defaultText, renderText, setLayerText, updateTextLayer } from './text'
import { buildHeal, checkSeams, findSeams, healLayer, seamRibbons, sidePoints, DEFAULT_TOLERANCE, type SeamInfo, type SeamReport, type Seams } from './seamCheck'
import { copyLayer, designIndex, designLayers, gameOf, movedName, scaleText, type MoveTarget } from './moveLivery'
import { runLinkTool } from './aiLivery'
import { linkedCopySource, fileChanged, newLogoLinkId, sameLogoFile } from './linkedLogos'
import { PRO_FEATURES, STORE, type LicenseView, type ProFeature } from '../../../shared/license'
import { readTga } from '../io/tga'
import { openDocument, decodeImage, extOf, baseName, dirName, joinPath, MODEL_EXTS, DOC_EXTS, LOGO_EXTS, encodeCanvas, scaledCanvas, canvasRgba, quantizeRegion, type ImageFormat } from '../io/files'
import { exportPsd } from '../io/psdExport'
import { Autosaver, DEFAULT_AUTOSAVE_MINUTES, type AutosaveEntry } from './autosave'
import { sourceFileData, sourceFromFile } from '../io/sourceFile'
import { extForType } from './logoLibrary'
import { PAINT_TYPE_LABEL, accMaterialFor, accMaterialJson, accPreviewFinish, lmuRegionFor, paintLabel, paintSwatches, type AccMaterial, type CarPaint } from './carPaints'
import { iracingSpecFor, regionIndex } from './carPaintList'
import { allInArea, anyInArea, ColorTally, detailMask, hexToRgb, keepOutsideArea, makeColorMap, mapChanges, mapHex, mapPixels, mapPixelsHeld, onlyInArea, paletteTargets, type Area, type ColorMap, type LiveryColor } from './liveryColors'
import { pdfScale, sharpenPdf } from '../io/pdfLogo'
import { writeTga } from '../io/tga'
import { writeZip, type ZipEntry } from '../io/zip'
import { cleanShareName, readmeText, type ShareOptions } from './sharePackage'
import { captionAlpha, cleanShowcaseSettings, drawShowcaseCaption, showcaseFps, showcaseSize, timelapseFrames, turntableAngles, type ShowcaseCaption } from './showcase'
import { createGifWriter, createMp4Writer, type VideoWriter } from '../io/videoWriter'
import { cleanPhotoSettings, composeContactSheet, contactLayout, isLightLook, lensFov, photoAngle, photoScene, photoSize, sceneLook, type ContactCaption } from '../three/photo'
import { liveryMeshesOf, type Viewer, type PartInfo, type CameraView, type PhotoShot } from '../three/Viewer'
import { loadModel } from '../three/modelLoader'
import { carById, carForModel, carLabel, carsForTemplate, templatesForPrint, wirePrint } from '../three/carMatch'
import { CATALOG_CARS, type CatalogCar } from '../three/carCatalog'
import { orderStockModels } from '../three/stockModelPick'
import { drawUvWire, drawUvCoverage, coverageToOutsideMask } from '../three/uvRaster'
import { DEFAULT_REGION_FINISHES, finishById } from '../three/liveryMaterial'
import { CarMirror, type CarSide } from '../three/carMirror'
import { countKept, drawPanelLines, findPanelEdges, type PanelEdges, type PanelLineOptions, type PanelLineStyle } from '../three/panelLines'
import { bakeStripes, defaultStripes, LAYOUTS, type CarMetrics, type StripeData, type StripeLayout, type StripeSurface } from './stripes'
import { stripeSurface } from '../three/stripeSurface'
import { analyseCar, carBoxes, drawSurfaces, meshRanges, partKeys, type BodyStyle, type CarParts } from '../three/carParts'
import { densityField, type DensityField } from '../three/texelDensity'
import { logoCapMap, logoReports, type LogoReport } from './sharpness'
import { Surface, arr, bakeDecal, cmPerUnit, descriptorXf, frameFromXf, frameOf, mirrorFrame, modelSignature, tangentUp, uvOrientation, vec, type Frame, type SurfaceHit } from '../three/decals'
import type { Decal, Rect, XForm } from '../doc/types'
import { REGION_COLORS } from '../doc/types'
import { detectPalette, splitByPalette } from './separate'
import { STARTER_GRAPHICS } from './starterGraphics'
import { presetShape } from './presetShapes'
import { UNPINNED, isConvexQuad, isUnpinned, type Quad } from './cornerPin'
import { cloneShape, fitShape, parseShapeSvg, shapeSvg, type VectorShape } from './vectorPath'
import { svgToShape } from './svgShapes'
import { clearLayerStyle, copyLayerStyle, openLayerStyle, pasteLayerStyle, type StyleTab } from './layerStyle'

export type ToolId =
  | 'move'
  | 'marquee'
  | 'ellipse-marquee'
  | 'brush'
  | 'eraser'
  | 'fill'
  | 'gradient'
  | 'rect'
  | 'ellipse'
  | 'line'
  | 'pen'
  | 'text'
  | 'number'
  | 'eyedropper'
  | 'hand'
  | 'zoom'
  | 'lasso'
  | 'poly-lasso'
  | 'magic-wand'
  | 'clone'
  | 'crop'

export type Layout = '2d' | 'split' | '3d'
/** A saved version by number, or the open file. */
export type VersionRef = number | 'now'
export interface VersionImages {
  livery: HTMLCanvasElement
  region: HTMLCanvasElement | null
}

/** An image centered in a w x h canvas of the given color, as large as it fits. */
function fitInto(img: HTMLCanvasElement, w: number, h: number, bg: string): HTMLCanvasElement {
  const c = createCanvas(w, h)
  const g = ctx2d(c)
  g.fillStyle = bg
  g.fillRect(0, 0, w, h)
  const k = Math.min(w / img.width, h / img.height) * 0.96
  g.imageSmoothingQuality = 'high'
  g.drawImage(img, (w - img.width * k) / 2, (h - img.height * k) / 2, img.width * k, img.height * k)
  return c
}
export type DialogId =
  | null
  | 'export-lmu'
  | 'export-image'
  | 'settings'
  | 'about'
  | 'license'
  | 'unlock-pro'
  | 'new'
  | 'livelink'
  | 'templates'
  | 'export-iracing'
  | 'install-acc'
  | 'filter'
  | 'select-modify'
  | 'pattern'
  | 'grid'
  | 'color-range'
  | 'save-template'
  | 'svg-colors'
  | 'sharpen-logo'
  | 'livery-colors'
  | 'car-paints'
  | 'image-size'
  | 'canvas-size'
  | 'approval-sheet'
  | 'share-package'
  | 'photo-mode'
  | 'roster'
  | 'save-version'
  | 'compare'
  | 'update-template'
  | 'move-livery'
  | 'prompt'
  | 'panel-lines'
  | 'brand-colors'
  | 'logo-library'
  | 'stripes'
  | 'presets'
  | 'layer-style'
  | 'livery-assistant'
  | 'assistant-link'
  | 'autosave'
  | 'fade'
  | 'car-patterns'
  | 'starter-graphics'
  | 'race-numbers'
  | 'command-search'
  | 'seam-check'

/** Seam Check's window: its settings and the last check. */
export interface SeamCheckState {
  report: SeamReport | null
  /** Color difference (RGB distance) above which the sides of a seam do not match. */
  tolerance: number
  /** How far the fix reaches onto the other side, in document pixels. */
  band: number
  /** Shows every seam, not only the broken ones. */
  showAll: boolean
  /** Keeps the smaller part's paint and changes the larger one. */
  keepSmaller: boolean
  /** The seam the 3D view was turned to. */
  focus: number | null
  /** What the last fix did. */
  fixed: string | null
}

/** What the Race Numbers window places. */
export interface RaceNumberOptions {
  text: string
  font: string
  style: NumberStyleId
  color: string
  outline: string
  shadow: boolean
  skew: number
  panel: 'none' | 'rect' | 'roundel'
  panelColor: string
  panelBorder?: string
  spots: NumberSpotId[]
  noseFrom: ReadFrom
  roofFrom: ReadFrom
  /** 1 is the usual size for each spot. */
  scale: number
  /** Wrapped to the car's shape, or laid flat on the texture. */
  wrap: boolean
}

/** What Team Set's Add Driver Names places. */

interface TeamSavedLayer {
  canvas: HTMLCanvasElement
  x: number
  y: number
  source: LayerSource | undefined
  textData: TextData
  /** As it was right after the driver's values went in, to see what was changed since. */
  shown: { canvas: HTMLCanvasElement; x: number; y: number; source: LayerSource | undefined; textData: TextData }
}

interface TeamView {
  id: string
  layers: Map<PixelLayer, TeamSavedLayer>
  shows: { layer: Layer; visible: boolean }[]
}

/** A linked logo copy changed along with its partner: how it was and how it is now. */
interface LinkedChange {
  layer: PixelLayer
  before: LayerSnap
  after: LayerSnap
}

function linkedBytes(list: LinkedChange[]): number {
  return list.reduce((n, c) => n + c.after.canvas.width * c.after.canvas.height * 4, 0)
}

function undoLinked(list: LinkedChange[], doc: LiveryDocument): void {
  for (const c of list) {
    applySnap(c.layer, c.before)
    doc.changed('pixels', c.layer)
  }
}

function redoLinked(list: LinkedChange[], doc: LiveryDocument): void {
  for (const c of list) {
    applySnap(c.layer, c.after)
    doc.changed('pixels', c.layer)
  }
}

/** Links a placed logo with its new copy (each logo in a copied group with its own copy). */
function linkCopies(orig: Layer, copy: Layer): void {
  if (orig.kind === 'group' && copy.kind === 'group') {
    orig.children.forEach((c, i) => copy.children[i] && linkCopies(c, copy.children[i]))
    return
  }
  if (orig.kind !== 'pixel' || copy.kind !== 'pixel' || !orig.source?.placed || !copy.source?.placed || orig.textData) return
  if (!orig.logoLink) orig.logoLink = newLogoLinkId()
  copy.logoLink = orig.logoLink
}

/** Where a layer sits now, for an unlinked driver. */
function teamPlacementOf(l: PixelLayer): TeamPlacement {
  const s = l.source
  return { x: l.x, y: l.y, ...(s ? { xf: { ...s.xf }, ...(s.decal ? { decal: s.decal } : {}) } : {}) }
}

/** Puts a layer where an unlinked driver has it. */
function placeTeamLayer(l: PixelLayer, p: TeamPlacement, doc: LiveryDocument): void {
  const s = l.source
  if (s && p.xf) {
    const { decal: _d, ...rest } = s
    renderInto(l, { ...rest, xf: { ...p.xf }, ...(p.decal ? { decal: p.decal } : {}) }, doc)
  } else {
    l.x = p.x
    l.y = p.y
  }
}

export interface TeamTextOptions {
  /** A board with the drivers' names on each side of the car. */
  names: boolean
  /** The team's name on the windshield banner. */
  banner: boolean
  font: string
  color: string
  /** The board's color behind the names, or '' for none. */
  board: string
  /** Each driver's flag (the table's flag column) before their name. */
  flags?: boolean
  /** Wrapped to the car's shape, or laid flat on the texture. */
  wrap: boolean
}

/** How far from the accent color a pixel still counts as it (the Livery Colors dialog's default). */
const ACCENT_TOLERANCE = 48

export type SelectModifyOp = 'feather' | 'grow' | 'shrink' | 'border' | 'smooth'
/** Mirror axes on the image, or 'car': across the car's center line, through the model's UVs. */
export type Symmetry = 'off' | 'x' | 'y' | 'xy' | 'car'

export interface ToolSettings {
  size: number
  hardness: number
  opacity: number
  flow: number
  tolerance: number
  contiguous: boolean
  sampleAll: boolean
  gradient: 'linear' | 'radial'
  gradientTransparent: boolean
  shapeFill: boolean
  strokeWidth: number
  pressureSize: boolean
  /** Selection mode from the options bar; Shift, Alt and Shift+Alt override it per drag. */
  selMode: SelMode
  /** What the magic wand reads: the active layer, the whole image, or the template's UV islands. */
  wandSample: 'layer' | 'all' | 'islands'
  /** Stroke smoothing, 0 to 100 (Krita's stabiliser, GIMP's Smooth stroke). */
  smoothing: number
  symmetry: Symmetry
  /** The clone stamp copies from the whole image instead of the active layer. */
  cloneAll: boolean
  /** The Number tool's preset and font for new numbers. */
  numberStyle: NumberStyleId
  numberFont: string
}

export interface TemplateUpdate {
  path: string
  name: string
  tpl: LiveryDocument
  rows: UpdateRow[]
  /** The two UV layouts compared; null when either file has no export mask. */
  layout: LayoutDiff | null
  /** Carrying the paint through the old and new 3D cars. */
  car: CarTransfer
  /** Models that can be picked as the old or new car. */
  carChoices: { path: string; label: string }[]
}

/** How paint follows a new UV layout: not at all, with parts that only moved, or through the 3D cars. */
export type UpdatePaintMode = 'none' | 'parts' | 'car'

export interface CarTransfer {
  /** The model the file was painted for, and the one the new template is for. */
  oldPath: string | null
  newPath: string | null
  status: 'idle' | 'working' | 'ready' | 'error'
  /** 0 to 1 while working. */
  progress: number
  /** An error, or a warning about models that do not fit. */
  message: string
  transfer?: Transfer
  mapper?: PointMapper
  /** From the new car's space to the old car's. */
  align?: THREE.Matrix4
  /** The new car's signature, for logos wrapped on the car. */
  newKey?: string
  /** The livery carried to the new layout, full size, for the preview. */
  preview?: HTMLCanvasElement
}

/** File > Move Livery to Another Car: the template picked and the two cars matched. */
export interface LiveryMove {
  targets: MoveTarget[]
  target: MoveTarget | null
  /** The picked template, read; null while it loads or before one is picked. */
  tpl: LiveryDocument | null
  loading: boolean
  car: CarTransfer
  carChoices: { path: string; label: string }[]
}

export interface ModelState {
  name: string
  path: string | null
  flipY: boolean
  uvChannel: 0 | 1
  format: string
  parts: PartInfo[]
}

export type ViewCommand = 'fit' | 'zoom-in' | 'zoom-out' | 'actual' | 'flip' | 'rotate-left' | 'rotate-right' | 'rotate-reset'

export type AdjustmentKind = 'hue/saturation' | 'brightness/contrast' | 'levels' | 'invert'

interface Toast {
  id: number
  text: string
  kind: 'info' | 'error' | 'ok'
}

const PIXEL_TOOLS: ToolId[] = ['brush', 'eraser', 'fill', 'gradient']

function fmtTime(): string {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

function yieldUi(): Promise<void> {
  return new Promise((r) => setTimeout(r, 30))
}

export class Editor {
  doc: LiveryDocument | null = null
  compositor: Compositor | null = null
  /** Full-size composites. */
  liveryCanvas: HTMLCanvasElement = createCanvas(1, 1)
  regionCanvas: HTMLCanvasElement = createCanvas(1, 1)
  /** The 2D view's image (livery with wire and mask blended on), or null to show the livery. */
  overlayCanvas: HTMLCanvasElement | null = null
  /** Scaled copies uploaded to the 3D view. */
  texLivery: HTMLCanvasElement
  texRegion: HTMLCanvasElement
  hasRegion = false

  activeId: number | null = null
  editMask = false
  tool: ToolId = 'brush'
  settings: ToolSettings = {
    size: 40,
    hardness: 0.8,
    opacity: 1,
    flow: 1,
    tolerance: 24,
    contiguous: true,
    sampleAll: true,
    gradient: 'linear',
    gradientTransparent: false,
    shapeFill: true,
    strokeWidth: 8,
    pressureSize: true,
    selMode: 'replace',
    wandSample: 'all',
    smoothing: 0,
    symmetry: 'off',
    cloneAll: true,
    numberStyle: 'double',
    numberFont: 'Saira Condensed Black'
  }
  /** Symmetry axes in document space (the vertical axis's x, the horizontal axis's y). */
  symmetryX = 0
  symmetryY = 0
  showGrid = false
  gridSize = 128
  snapToGrid = false
  /** Move tool options (kept in the app's settings). */
  autoSelect: 'off' | 'layer' | 'group' = 'off'
  showTransformControls = true
  smartGuides = true
  pixelGrid = true
  /** Zones drawn over the 2D view (View > Show Zones). */
  showZones = true
  /** The zone picked in the Zones panel. */
  activeZoneId: string | null = null
  private zoneCoalesce: { doc: LiveryDocument; label: string; key: string; time: number; entry: { after: Zone[] | undefined } } | null = null
  /** The zones as they were when a drag on the canvas began. */
  private zoneDragBefore: Zone[] | null = null
  /** The layer whose corners are being pinned (Layer > Corner Pin), with how it was before. */
  pinLayerId: number | null = null
  private pinBefore: LayerSnap | null = null
  /** The Zones panel is open: zones take pointer drags on the canvas. */
  zonesPanelOpen = false
  /** The name prompt that is open (Swatch Name, Group Name). */
  promptState: { title: string; label: string; value: string; resolve: (v: string | null) => void } | null = null
  private libraryCache: { src: unknown; groups: SwatchGroup[] } | null = null
  /** Saved logos (see openLogoLibrary); null until first read. */
  logoLibrary: LibraryLogo[] | null = null
  /** The company open in the logo and palette library. */
  libraryCompany: string | null = null
  /** Clone stamp: where Alt+click set the source, and the offset once painting starts. */
  cloneSource: { x: number; y: number } | null = null
  cloneOffset: { dx: number; dy: number } | null = null
  filterSession: { def: FilterDef; edit: PixelEdit; values: FilterValues } | null = null
  lastFilter: { id: string; values: FilterValues } | null = null
  modifyOp: SelectModifyOp = 'feather'
  /** Template the open document came from (its thumbnail is drawn from the first composite). */
  templateOrigin: { path: string; source: TemplateSource } | null = null
  fg = '#ffffff'
  bg = '#000000'
  layout: Layout = 'split'
  showWire = true
  showExportMask = true
  regionView = false
  regionView3D = false
  paintOn3D = true
  selection: Selection | null = null
  transform: TransformSession | null = null
  history = new History()
  dialog: DialogId = null
  /** When Search Commands last opened or closed (ms). */
  private commandSearchToggled = -1e9
  /** Liveryhaus Pro on this computer. Until the main process answers, everything is unlocked. */
  license: LicenseView = {
    pro: true,
    paywall: false,
    state: 'none',
    checkoutUrl: STORE.checkoutUrl || STORE.storeUrl,
    myOrdersUrl: STORE.myOrdersUrl,
    buyMeACoffeeUrl: STORE.buyMeACoffeeUrl
  }
  /** The Pro feature the Unlock Pro prompt was opened for. */
  unlockFeature: ProFeature | null = null
  /** Copies of open files in the app's Autosave folder (File > Open Autosaved File). */
  readonly autosave = new Autosaver()
  /** Files the last session lost in a crash, offered back when the app starts. */
  autosaveLost: AutosaveEntry[] | null = null
  private pointerHeld = false
  /** The kind of file the New dialog starts on, when something other than the open document's asks for it. */
  newDialogGame: Game | null = null
  busy: string | null = null
  toasts: Toast[] = []
  /** Templates whose "load its model once" hint was shown this run. */
  private carHintShown = new Set<string>()
  followPath: string | null = null
  liveStatus: LiveLinkStatus | null = null
  liveDocName: string | null = null
  app: AppSettings | null = null
  regionFinishes: string[] = [...DEFAULT_REGION_FINISHES]
  fleet: Awaited<ReturnType<typeof window.api.fleet>> = []
  /** An asset pack import in progress. */
  packProgress: AssetPackProgress | null = null
  /** Goes up after each asset pack import, so the galleries list again. */
  assetsVersion = 0
  model: ModelState | null = null
  viewer: Viewer | null = null
  cursorDoc: { x: number; y: number } | null = null
  version = 0

  private listeners = new Set<() => void>()
  private compositeListeners = new Set<() => void>()
  private viewListeners = new Set<(cmd: ViewCommand) => void>()
  private unsubDoc: (() => void) | null = null
  private compositeQueued = false
  private lastLivery = -1
  private lastRegion = -1
  private lastFinish = -1
  private finishTimer = 0
  private emitQueued = false
  private lastPixelsEmit = 0
  private texTimer: number | null = null
  private lastTexUpdate = 0
  private interacting = false
  private stroke: BrushStroke | null = null
  private gradientEdit: { edit: PixelEdit; x0: number; y0: number } | null = null
  private pendingModel: { object: THREE.Object3D; flipY: boolean; uvChannel: 0 | 1; roles?: Record<string, PartRole> } | null = null
  private propCoalesce: { layer: Layer; label: string; time: number; before: Record<string, unknown>; entry: HistoryEntry & { after: Record<string, unknown> } } | null = null
  private clipboard: { canvas: HTMLCanvasElement; x: number; y: number; source?: LayerSource; name?: string } | null = null
  private smooth: { x: number; y: number; p: number; tx: number; ty: number; tp: number } | null = null
  private filterTimer: number | null = null
  private toastId = 0
  private followReloading = false
  /** Live preview in iRacing: the paint is written to iRacing's paint folder as it changes. */
  iracingLive = false
  iracingLiveStatus: { time: string | null; where: string; error?: string; putBack?: number } | null = null
  private liveGuardTimer: number | null = null
  private liveGuardBusy = false
  private liveScheduler = new LiveScheduler(
    () => this.writeIracingLive(),
    () => {
      const d = this.doc
      return d ? `${d.version}:${d.regionVersion}:${d.finishVersion}` : ''
    }
  )

  constructor() {
    this.texLivery = createCanvas(2048, 2048)
    this.texRegion = createCanvas(2048, 2048)
    ctx2d(this.texLivery).fillStyle = '#777'
    ctx2d(this.texLivery).fillRect(0, 0, 2048, 2048)
    ctx2d(this.texRegion).fillStyle = '#000'
    ctx2d(this.texRegion).fillRect(0, 0, 2048, 2048)
    this.history.onChange = () => this.emit()
    setDecalProjector((source, xf) => this.projectDecal(source, xf))
    setStyledDecalRenderer((layer, ctx) => this.styledDecal(layer, ctx))
  }

  // ---------------------------------------------------------------- store

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  getVersion = (): number => this.version

  emit(): void {
    this.version++
    if (this.viewer && this.selection !== this.selectionOnCar) this.syncSelection3D()
    for (const fn of this.listeners) fn()
  }

  private selectionOnCar: Selection | null | undefined = undefined

  /** Shows the selection on the car: the 3D view shades what is outside it. */
  syncSelection3D(): void {
    const v = this.viewer
    this.selectionOnCar = this.selection
    if (!v) return
    const sel = this.doc?.game === 'image' ? null : this.selection
    if (!sel) return v.setSelectionMask(null)
    const m = sel.mask()
    const k = Math.min(1, 2048 / Math.max(m.width, m.height))
    const c = createCanvas(Math.max(1, Math.round(m.width * k)), Math.max(1, Math.round(m.height * k)))
    const g = ctx2d(c)
    g.imageSmoothingEnabled = true
    g.drawImage(m, 0, 0, c.width, c.height)
    v.setSelectionMask(c)
  }

  private emitSoon(): void {
    if (this.emitQueued) return
    this.emitQueued = true
    queueMicrotask(() => {
      this.emitQueued = false
      this.emit()
    })
  }

  onComposite(fn: () => void): () => void {
    this.compositeListeners.add(fn)
    return () => this.compositeListeners.delete(fn)
  }

  onViewCommand(fn: (cmd: ViewCommand) => void): () => void {
    this.viewListeners.add(fn)
    return () => this.viewListeners.delete(fn)
  }

  viewCommand(cmd: ViewCommand): void {
    for (const fn of this.viewListeners) fn(cmd)
  }

  toast(text: string, kind: Toast['kind'] = 'info', ms = 4200): void {
    const id = ++this.toastId
    // At most four on screen: the newest replace the oldest.
    this.toasts = [...this.toasts.slice(-3), { id, text, kind }]
    this.emit()
    setTimeout(() => {
      this.toasts = this.toasts.filter((t) => t.id !== id)
      this.emit()
    }, ms)
  }

  async init(): Promise<void> {
    this.fleet = await window.api.fleet()
    this.app = await window.api.getSettings()
    const a = this.app
    this.regionFinishes = a.regionFinishes?.length === 5 ? [...a.regionFinishes] : [...DEFAULT_REGION_FINISHES]
    this.layout = a.layout ?? 'split'
    this.showWire = a.showWire ?? true
    this.showExportMask = a.showExportMask ?? true
    this.fg = a.fg ?? '#ffffff'
    this.bg = a.bg ?? '#000000'
    this.showGrid = a.showGrid ?? false
    this.gridSize = a.gridSize ?? 128
    this.snapToGrid = a.snapToGrid ?? false
    this.autoSelect = a.autoSelect ?? 'off'
    this.showTransformControls = a.showTransformControls ?? true
    this.smartGuides = a.smartGuides ?? true
    this.pixelGrid = a.pixelGrid ?? true
    this.showZones = a.showZones ?? true
    this.setTexSize(a.textureResolution3D ?? 2048)
    window.api.onMenuCommand((cmd) => void this.command(cmd))
    void window.api.licenseGet().then((v) => this.setLicense(v))
    window.api.onLicenseChanged((v) => this.setLicense(v))
    window.api.onAssetPackProgress((p) => {
      this.packProgress = p.running ? p : null
      this.emit()
    })
    window.api.onWatchChanged((paths) => void this.onFollowChanged(paths))
    window.api.onOpenPath((p) => void this.openPath(p))
    window.api.onLiveLinkFrame((h, px) => this.onLiveFrame(h, px))
    window.api.onLinkCall((id, name, args) => {
      void runLinkTool(this, name, args)
        .catch((e) => ({ content: [{ type: 'text' as const, text: String((e as Error)?.message ?? e) }], isError: true }))
        .then((r) => window.api.linkResult(id, r))
    })
    window.api.onLiveLinkStatus((s) => {
      this.liveStatus = s
      this.emit()
    })
    this.liveStatus = (await window.api.liveLinkStatus()) ?? null
    this.emit()
    await this.startAutosave()
    const pending = await window.api.takePendingOpen()
    if (pending) await this.openPath(pending)
  }

  // ---------------------------------------------------------------- autosave

  private async startAutosave(): Promise<void> {
    window.addEventListener('pointerdown', () => (this.pointerHeld = true), true)
    window.addEventListener('pointerup', () => (this.pointerHeld = false), true)
    window.addEventListener('pointercancel', () => (this.pointerHeld = false), true)
    window.addEventListener('blur', () => (this.pointerHeld = false))
    let lost: AutosaveEntry[] = []
    try {
      lost = await this.autosave.start()
    } catch (err) {
      console.error('Autosave could not start', err)
      return
    }
    setInterval(() => void this.autosaveTick(), 2000)
    if (lost.length) {
      this.autosaveLost = lost
      this.dialog = 'autosave'
      this.emit()
    }
  }

  get autosaveMinutes(): number {
    const m = this.app?.autosaveMinutes
    return typeof m === 'number' && m >= 0 ? m : DEFAULT_AUTOSAVE_MINUTES
  }

  private async autosaveTick(): Promise<void> {
    const doc = this.doc
    const busy = !!this.busy || !!this.dialog || !!this.transform || this.pointerHeld
    await this.autosave.tick(doc, this.autosaveMinutes, busy, () => this.withBaseDesign(() => exportPsd(doc!, this.viewComposite())))
  }

  openAutosaveList(): void {
    this.autosaveLost = null
    this.dialog = 'autosave'
    this.emit()
  }

  /** Opens a copy from the Autosave folder, with its changes not yet saved. */
  async restoreAutosave(entry: AutosaveEntry): Promise<void> {
    if (!(await this.confirmDiscard())) return
    if (this.dialog === 'autosave') this.dialog = null
    this.autosaveLost = null
    await this.run(`Opening ${entry.name}...`, async () => {
      const data = await this.autosave.read(entry)
      const doc = await openDocument(`${entry.name}.psd`, data)
      doc.name = entry.name
      doc.path = entry.path && /\.psd$/i.test(entry.path) ? entry.path : null
      if (entry.game === 'lmu' || entry.game === 'iracing' || entry.game === 'acc' || entry.game === 'image') doc.game = entry.game
      doc.dirty = true
      this.autosave.adopt(doc, entry.key)
      this.setDocument(doc)
      await this.autoModelFor(doc)
      this.toast(`Opened the autosaved copy of ${entry.name}. Save it to keep it.`, 'info', 6000)
    })
  }

  /** The user said no to restoring after a crash: the copies stay in File > Open Autosaved File. */
  async dismissAutosaveLost(): Promise<void> {
    const lost = this.autosaveLost
    this.autosaveLost = null
    if (this.dialog === 'autosave') this.dialog = null
    this.emit()
    if (lost) await this.autosave.dismiss(lost)
  }

  async deleteAutosave(entry: AutosaveEntry): Promise<void> {
    await this.autosave.remove(entry)
    if (this.autosaveLost) this.autosaveLost = this.autosaveLost.filter((e) => e.key !== entry.key)
    this.emit()
  }

  async saveAppSettings(patch: Partial<AppSettings>): Promise<void> {
    this.app = await window.api.setSettings(patch)
    this.emit()
  }

  // ---------------------------------------------------------------- document

  setDocument(doc: LiveryDocument, keepView = false): void {
    this.cancelTransform()
    this.recolor = null
    this.liveryColors = null
    this.unsubDoc?.()
    // The file being closed was saved or its changes thrown away: not a lost change any more.
    if (this.doc && this.doc !== doc) void this.autosave.settle(this.doc)
    // Live preview writes to one car's files: another file must not land there unasked.
    if (this.doc !== doc && this.iracingLive) this.stopIracingLive('Live preview in iRacing is off: another file was opened.')
    this.doc = doc
    this.teamView = null
    void this.loadTeamImages()
    this.attachSize(doc)
    this.cropRect = this.tool === 'crop' ? { x: 0, y: 0, w: doc.width, h: doc.height } : null
    this.editMask = false
    this.history.clear()
    this.cancelFilter()
    this.templateOrigin = null
    this.viewer?.setSpecMode(doc.game === 'iracing')
    this.applyViewerFinishes()
    // A plain image is edited in 2D; a livery opens in the layout last used.
    this.layout = doc.game === 'image' ? '2d' : (this.app?.layout ?? this.layout)
    this.unsubDoc = doc.subscribe((kind) => this.onDocChanged(kind))
    // Logos wrapped on the car but drawn flat when saved are projected again if their car is loaded.
    const wasDirty = doc.dirty
    this.refreshDecals()
    // The first time an LMU template opens here, its protected parts are locked and noted.
    if (doc.game === 'lmu' && !doc.templateMarks && templateParts(doc).length) {
      doc.templateMarks = guardTemplate(doc)
      doc.templateName ??= doc.path ? baseName(doc.path) : doc.name
    }
    // A file with no zones starts with its template's.
    this.activeZoneId = null
    if (!doc.zones?.length && doc.game !== 'image') {
      const p = this.app?.zonePresets?.[zoneKey(doc)]
      if (p?.length) doc.zones = p.map((z) => ({ ...z }))
    }
    doc.dirty = wasDirty
    // Select the top design layer, as Photoshop selects the top layer.
    this.activeId = null
    for (const { layer } of doc.walk()) {
      if (doc.roleOf(layer)) continue
      if (layer.kind === 'pixel' || layer.kind === 'fill') {
        this.activeId = layer.id
        break
      }
    }
    this.compositeNow()
    this.updateTitle()
    this.sendDirty(doc.dirty)
    void this.loadVersions()
    if (!keepView) setTimeout(() => this.viewCommand('fit'), 0)
    this.emit()
  }

  /**
   * Closes the open file and goes back to the start screen, where the user picks another car's template.
   * Unsaved changes are offered for saving first. Answers false when the user canceled.
   */
  async closeDocument(): Promise<boolean> {
    const doc = this.doc
    if (!doc) return true
    if (this.busy) return false
    if (!(await this.confirmDiscard())) return false
    if (this.followPath) await this.stopFollow()
    this.cancelTransform()
    this.cancelFilter()
    this.recolor = null
    this.unsubDoc?.()
    this.unsubDoc = null
    // Saved or thrown away on purpose: not a lost change after a crash.
    void this.autosave.settle(doc)
    this.doc = null
    this.history.clear()
    this.selection = null
    this.cropRect = null
    this.editMask = false
    this.activeId = null
    this.activeZoneId = null
    this.templateOrigin = null
    this.place3D = false
    // The start screen shows a clean 3D pane; picking a template loads its car again.
    this.viewer?.releaseModel()
    this.pendingModel = null
    this.model = null
    this.updateTitle()
    this.sendDirty(false)
    void this.loadVersions()
    this.emit()
    return true
  }

  /** Everything sized to the document: the composite buffers, the selection, symmetry axes, the 3D link. */
  private attachSize(doc: LiveryDocument): void {
    this.compositor = new Compositor(doc)
    this.liveryCanvas = createCanvas(doc.width, doc.height)
    this.regionCanvas = createCanvas(doc.width, doc.height)
    this.overlayCanvas = null
    this.lastLivery = -1
    this.lastRegion = -1
    this.lastFinish = -1
    this.selection = null
    this.cloneSource = null
    this.cloneOffset = null
    this.symmetryX = doc.width / 2
    this.symmetryY = doc.height / 2
    if (this.viewer) {
      this.viewer.docWidth = doc.width
      this.viewer.docHeight = doc.height
    }
  }

  private sentDirty: boolean | null = null
  private sentTitle: string | null = null

  /** Tells the main process whether there is unsaved work; only when that changes, not on every brush dab. */
  private sendDirty(dirty: boolean): void {
    if (dirty === this.sentDirty) return
    this.sentDirty = dirty
    void window.api.setDirty(dirty)
  }

  private onDocChanged(kind: ChangeKind): void {
    this.requestComposite()
    this.autosave.noteChange()
    if (this.doc?.dirty) this.sendDirty(true)
    if (kind === 'pixels') {
      const now = performance.now()
      if (now - this.lastPixelsEmit > 400) {
        this.lastPixelsEmit = now
        this.emitSoon()
      }
    } else this.emitSoon()
  }

  private updateTitle(): void {
    const d = this.doc
    const title = d ? `${d.name}${d.dirty ? ' *' : ''} - Liveryhaus` : 'Liveryhaus'
    // Called on every composite: only a new title goes to the main process.
    if (title === this.sentTitle) return
    this.sentTitle = title
    void window.api.setTitle(title)
  }

  requestComposite(): void {
    if (this.compositeQueued) return
    this.compositeQueued = true
    requestAnimationFrame(() => {
      this.compositeQueued = false
      this.compositeNow(false)
    })
  }

  /** Brings the livery and material map up to date. `now` false: paint under layer finishes waits for a pause. */
  compositeNow(now = true): void {
    const doc = this.doc
    const comp = this.compositor
    if (!doc || !comp) return
    let liveryChanged = false
    let regionChanged = false
    if (doc.version !== this.lastLivery) {
      // A brush stroke changes a small area: only that is drawn again, in 2D and on the car.
      const area = doc.takeDirtyArea()
      const partial = area && area.w * area.h < doc.width * doc.height * 0.35 && this.liveryCanvas.width === doc.width && this.liveryCanvas.height === doc.height && this.lastLivery >= 0
      if (partial) comp.renderLiveryArea(this.liveryCanvas, area)
      else comp.renderLivery(this.liveryCanvas)
      this.lastLivery = doc.version
      liveryChanged = true
      this.renderOverlay(partial ? area : null)
      this.pending3DArea = partial ? (this.pending3DArea === undefined ? area : this.pending3DArea && unionRect([this.pending3DArea, area])) : null
    }
    const finishDue = doc.finishVersion !== this.lastFinish
    window.clearTimeout(this.finishTimer)
    if (doc.regionVersion !== this.lastRegion || (finishDue && now)) {
      this.hasRegion = comp.renderRegion(this.regionCanvas)
      this.lastRegion = doc.regionVersion
      this.lastFinish = doc.finishVersion
      regionChanged = true
    } else if (finishDue) this.finishTimer = window.setTimeout(() => this.compositeNow(), 300)
    for (const fn of this.compositeListeners) fn()
    if (liveryChanged || regionChanged) this.schedule3D(liveryChanged, regionChanged)
    if (this.iracingLive && (liveryChanged || regionChanged)) this.liveScheduler.poke()
    if (liveryChanged) this.sharpenVectors()
    if (liveryChanged && this.sharpnessView) this.scheduleSharpness()
    this.updateTitle()
  }

  /**
   * PDF logos shown bigger than their picture holds: the page is drawn again from the file, at
   * the new size, and every layer showing it is redrawn. Waits until a transform is done.
   */
  private sharpenVectors(): void {
    const doc = this.doc
    if (!doc || this.transform) return
    const maxLong = 2 * Math.max(doc.width, doc.height)
    for (const { layer } of doc.walk()) {
      if (layer.kind !== 'pixel' || layer.source?.kind !== 'pdf' || layer.source.decal) continue
      const s = layer.source
      const m = sourceMatrix(s)
      const need = Math.max(Math.hypot(m.a, m.b), Math.hypot(m.c, m.d))
      if (need <= pdfScale(s) * 1.01) continue
      const img = s.image
      void sharpenPdf(s, need, maxLong).then((ok) => {
        if (ok && this.doc === doc) this.redrawFrom(img)
      })
    }
  }

  /** Draws again every flat layer placed from this picture, after the picture changed. */
  private redrawFrom(img: LayerSource['image']): void {
    const doc = this.doc
    if (!doc) return
    for (const { layer } of doc.walk()) {
      if (layer.kind !== 'pixel' || layer.source?.image !== img || layer.source.decal) continue
      if (this.transform?.layer === layer) continue
      const { r } = renderPlaced(layer.source, doc)
      const c = layer.canvas
      if (r.x === layer.x && r.y === layer.y && r.canvas.width === c.width && r.canvas.height === c.height) {
        // In place: undo steps holding this canvas get the sharper pixels too.
        const g = c.getContext('2d')!
        g.save()
        g.setTransform(1, 0, 0, 1, 0, 0)
        g.globalAlpha = 1
        g.globalCompositeOperation = 'copy'
        g.drawImage(r.canvas, 0, 0)
        g.restore()
      } else {
        layer.canvas = r.canvas
        layer.x = r.x
        layer.y = r.y
      }
      doc.changed('pixels', layer, false)
    }
  }

  /**
   * The 2D view's image: the livery with the template's wire and export-mask layers blended
   * on top with their own blend modes (the wire is usually opaque black in Screen mode, so it
   * can't be laid over the livery as a plain overlay). Null when no such layer is shown.
   */
  private renderOverlay(area: Rect | null = null): void {
    const doc = this.doc!
    const roles: string[] = []
    if (this.showWire) roles.push('guide')
    if (this.showExportMask) roles.push('exportMask')
    let any = false
    for (const { layer } of doc.walk()) if ((layer.role === 'guide' || layer.role === 'exportMask') && layer.visible) any = true
    if (!any || !roles.length) {
      this.overlayCanvas = null
      return
    }
    const fresh = !this.overlayCanvas || this.overlayCanvas.width !== doc.width || this.overlayCanvas.height !== doc.height
    if (fresh) this.overlayCanvas = createCanvas(doc.width, doc.height)
    if (area && !fresh && this.overlayRoles === roles.join()) {
      this.compositor!.renderOverlaysArea(this.overlayCanvas!, this.liveryCanvas, roles, area)
      return
    }
    this.overlayRoles = roles.join()
    const g = ctx2d(this.overlayCanvas!)
    g.globalCompositeOperation = 'copy'
    g.drawImage(this.liveryCanvas, 0, 0)
    g.globalCompositeOperation = 'source-over'
    this.compositor!.renderOverlays(this.overlayCanvas!, roles)
  }

  /** The document as Photoshop shows it: the livery with its visible guide layers. */
  viewComposite(): HTMLCanvasElement {
    const doc = this.doc!
    this.compositeNow()
    const c = createCanvas(doc.width, doc.height)
    ctx2d(c).drawImage(this.liveryCanvas, 0, 0)
    this.compositor!.renderOverlays(c, ['guide', 'exportMask'])
    return c
  }

  invalidateOverlay(): void {
    this.renderOverlay()
    for (const fn of this.compositeListeners) fn()
  }

  setTexSize(size: number): void {
    if (this.texLivery.width === size) return
    this.texLivery = createCanvas(size, size)
    this.texRegion = createCanvas(size, size)
    this.viewer?.setCanvases(this.texLivery, this.texRegion)
    this.schedule3D(true, true)
  }

  private pending3D = { livery: false, region: false }
  /** The livery area to send to the car: undefined for none yet, null for all of it. */
  private pending3DArea: Rect | null | undefined = undefined
  /** Which guide layers the 2D view's image was last drawn with in full. */
  private overlayRoles = ''

  /**
   * The document area a brush dab changed, for drawing only that again; null (draw it all) when
   * the layer, or a group around it, has a style that spreads past its pixels.
   */
  private paintArea(layer: Layer, r: Rect): Rect | null {
    const doc = this.doc
    if (!doc) return null
    for (let l: Layer | null = layer; l && l !== doc.root; l = doc.parentOf(l)) if (hasRenderableEffects(l.effects)) return null
    return r
  }

  private schedule3D(livery: boolean, region: boolean): void {
    this.pending3D.livery ||= livery
    this.pending3D.region ||= region
    if (this.texTimer !== null) return
    const wait = this.interacting ? Math.max(0, 90 - (performance.now() - this.lastTexUpdate)) : 0
    this.texTimer = window.setTimeout(() => this.apply3D(), wait)
  }

  /** Sends pending livery and region changes to the 3D view now. */
  flush3D(): void {
    if (this.texTimer === null) return
    clearTimeout(this.texTimer)
    this.apply3D()
  }

  private apply3D(): void {
    {
      this.texTimer = null
      this.lastTexUpdate = performance.now()
      const { livery: l, region: r } = this.pending3D
      this.pending3D = { livery: false, region: false }
      const area = this.pending3DArea
      this.pending3DArea = undefined
      if (l && area && this.viewer && this.sendLiveryArea(area)) {
        /* sent */
      } else if (l) {
        const g = ctx2d(this.texLivery)
        g.imageSmoothingQuality = 'high'
        g.clearRect(0, 0, this.texLivery.width, this.texLivery.height)
        g.drawImage(this.liveryCanvas, 0, 0, this.texLivery.width, this.texLivery.height)
        this.viewer?.updateLivery()
      }
      if (r) {
        const g = ctx2d(this.texRegion)
        // An iRacing paint with no spec map previews as plain gloss paint.
        g.fillStyle = this.doc?.game === 'iracing' && !this.hasRegion ? `rgb(${DEFAULT_SPEC.join(',')})` : '#000'
        g.fillRect(0, 0, this.texRegion.width, this.texRegion.height)
        if (this.hasRegion) g.drawImage(this.regionCanvas, 0, 0, this.texRegion.width, this.texRegion.height)
        this.viewer?.updateRegion()
      }
    }
  }

  /**
   * Scales just `area` of the livery into the car's texture and sends only that part to the
   * GPU (a whole 2048 texture is 16 MB a time). False when it can't, so all of it goes.
   */
  private sendLiveryArea(area: Rect): boolean {
    const doc = this.doc
    const v = this.viewer
    if (!doc || !v) return false
    const tex = this.texLivery
    const sx = tex.width / doc.width
    const sy = tex.height / doc.height
    // Whole texture pixels, with a pixel to spare for the smoothing at the edges.
    const x0 = Math.max(0, Math.floor(area.x * sx) - 2)
    const y0 = Math.max(0, Math.floor(area.y * sy) - 2)
    const x1 = Math.min(tex.width, Math.ceil((area.x + area.w) * sx) + 2)
    const y1 = Math.min(tex.height, Math.ceil((area.y + area.h) * sy) + 2)
    if (x1 <= x0 || y1 <= y0) return true
    if ((x1 - x0) * (y1 - y0) > tex.width * tex.height * 0.35) return false
    // The part sent is grown to a size the scratch canvas can be reused at.
    const w = Math.min(tex.width, Math.ceil((x1 - x0) / 64) * 64)
    const h = Math.min(tex.height, Math.ceil((y1 - y0) / 64) * 64)
    const px = Math.min(x0, tex.width - w)
    const py = Math.min(y0, tex.height - h)
    const g = ctx2d(tex)
    g.save()
    g.imageSmoothingQuality = 'high'
    g.beginPath()
    g.rect(x0, y0, x1 - x0, y1 - y0)
    g.clip()
    g.clearRect(x0, y0, x1 - x0, y1 - y0)
    g.drawImage(this.liveryCanvas, x0 / sx, y0 / sy, (x1 - x0) / sx, (y1 - y0) / sy, x0, y0, x1 - x0, y1 - y0)
    g.restore()
    if (!this.texPart || this.texPart.width !== w || this.texPart.height !== h) this.texPart = createCanvas(w, h)
    const pg = ctx2d(this.texPart)
    pg.globalCompositeOperation = 'copy'
    pg.drawImage(tex, px, py, w, h, 0, 0, w, h)
    return v.updateLiveryArea(this.texPart, px, py)
  }

  private texPart: HTMLCanvasElement | null = null

  /** The 3D view's own window, while it is out of the main window. */
  view3DWindow: Window | null = null
  view3DOnTop = false

  /** Moves the 3D view into a window of its own (another screen, or kept on top), or back. */
  setView3DWindow(open: boolean): void {
    const cur = this.view3DWindow
    if (!open) {
      if (!cur) return
      this.view3DWindow = null
      this.emit()
      // After React has taken the view out of it.
      setTimeout(() => {
        if (!cur.closed) cur.close()
      }, 50)
      return
    }
    if (cur && !cur.closed) {
      cur.focus()
      return
    }
    if (this.doc?.game === 'image') return
    const w = window.open('about:blank', 'lmu-3d-view')
    if (!w) return this.toast('Could not open a window for the 3D view.', 'error')
    const d = w.document
    d.title = '3D View'
    // The same styles as the main window.
    for (const n of Array.from(document.querySelectorAll('style, link[rel="stylesheet"]'))) {
      const c = n.cloneNode(true) as HTMLElement
      if (c.tagName === 'LINK') (c as HTMLLinkElement).href = (n as HTMLLinkElement).href
      d.head.appendChild(c)
    }
    d.body.className = document.body.className
    d.body.style.margin = '0'
    d.body.style.overflow = 'hidden'
    const root = d.createElement('div')
    root.id = 'view3d-root'
    root.className = 'view3d-window'
    d.body.appendChild(root)
    // Shortcuts pressed in the 3D window work as in the main one.
    const forward = (e: KeyboardEvent): void => {
      const t = e.target as HTMLElement | null
      if (t && /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)) return
      const ev = new KeyboardEvent(e.type, { key: e.key, code: e.code, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, altKey: e.altKey, metaKey: e.metaKey, repeat: e.repeat, bubbles: true, cancelable: true })
      window.dispatchEvent(ev)
      if (ev.defaultPrevented) e.preventDefault()
    }
    d.addEventListener('keydown', forward)
    d.addEventListener('keyup', forward)
    const gone = (): void => {
      if (this.view3DWindow !== w) return
      this.view3DWindow = null
      this.view3DOnTop = false
      this.emit()
    }
    w.addEventListener('pagehide', gone)
    w.addEventListener('beforeunload', gone)
    // Closed with the main window, reloads included.
    window.addEventListener('pagehide', () => w.close(), { once: true })
    this.view3DWindow = w
    this.view3DOnTop = false
    this.emit()
  }

  async setView3DOnTop(on: boolean): Promise<void> {
    if (!this.view3DWindow) return
    if (await window.api.setView3DOnTop(on)) this.view3DOnTop = on
    this.emit()
  }

  /** The camera of the last view, for the next (the 3D view moving between windows). */
  private carriedCamera: ReturnType<Viewer['cameraState']> | null = null

  attachViewer(v: Viewer | null): void {
    const old = this.viewer
    if (old && old !== v && this.model) {
      // Keep the model for the next view: the same object, its parts' roles and the camera.
      const r = old.releaseModel()
      if (r) {
        this.pendingModel = { object: r.object, flipY: this.model.flipY, uvChannel: this.model.uvChannel, roles: r.roles }
        this.carriedCamera = old.cameraState()
      }
      this.surfaceCache = null
      this.mirrorCache = null
    }
    this.viewer = v
    if (!v) return
    v.setCanvases(this.texLivery, this.texRegion)
    this.applyViewerFinishes(v)
    v.setShowRegion(this.regionView3D)
    v.setSpecMode(this.doc?.game === 'iracing')
    this.scheduleSharpness()
    if (this.app?.background3D) v.setBackground(this.app.background3D)
    if (this.app?.lighting3D) v.setLighting(this.app.lighting3D)
    if (this.doc) {
      v.docWidth = this.doc.width
      v.docHeight = this.doc.height
    }
    this.selectionOnCar = undefined
    if (this.pendingModel) {
      const p = this.pendingModel
      this.pendingModel = null
      this.applyModel(p.object, p.flipY, p.uvChannel, this.model?.name ?? 'Model', this.model?.path ?? null, this.model?.format ?? '', p.roles)
      if (this.carriedCamera) v.setCameraState(this.carriedCamera)
    }
    this.carriedCamera = null
    this.schedule3D(true, true)
  }

  get activeLayer(): Layer | null {
    return this.doc && this.activeId !== null ? this.doc.findById(this.activeId) : null
  }

  selectLayer(id: number, mask = false): void {
    if (this.pinLayerId != null && this.pinLayerId !== id) this.endCornerPin()
    this.commitTransform()
    this.activeId = id
    const l = this.activeLayer
    this.editMask = !!(mask && l?.mask)
    this.emit()
  }

  setTool(t: ToolId): void {
    if (this.transform && t !== 'move') this.commitTransform()
    this.tool = t
    // The Crop tool starts from the whole canvas, as in Photoshop.
    this.cropRect = t === 'crop' && this.doc ? { x: 0, y: 0, w: this.doc.width, h: this.doc.height } : null
    this.emit()
  }

  /** The Crop tool's box (document pixels), or null when the tool isn't in use. */
  cropRect: { x: number; y: number; w: number; h: number } | null = null
  /** Width over height the Crop tool keeps, or null for free. */
  cropRatio: number | null = null

  setCropRect(r: { x: number; y: number; w: number; h: number }): void {
    this.cropRect = { x: Math.round(r.x), y: Math.round(r.y), w: Math.max(1, Math.round(r.w)), h: Math.max(1, Math.round(r.h)) }
    this.emit()
  }

  applyCrop(): void {
    const r = this.cropRect
    const doc = this.doc
    if (!r || !doc) return
    if (r.x === 0 && r.y === 0 && r.w === doc.width && r.h === doc.height) return
    this.cropTo(r, 'Crop')
  }

  cancelCrop(): void {
    const doc = this.doc
    this.cropRect = doc && this.tool === 'crop' ? { x: 0, y: 0, w: doc.width, h: doc.height } : null
    this.emit()
  }

  setColor(which: 'fg' | 'bg', c: string): void {
    this[which] = c
    this.emit()
    void window.api.setSettings({ [which]: c })
  }

  swapColors(): void {
    ;[this.fg, this.bg] = [this.bg, this.fg]
    this.emit()
  }

  setLayout(l: Layout): void {
    this.layout = l
    this.emit()
    // Plain images open in 2D whatever is picked for them; liveries keep the choice.
    if (this.doc?.game !== 'image') void this.saveAppSettings({ layout: l })
  }

  toggleWire(on = !this.showWire): void {
    this.showWire = on
    this.invalidateOverlay()
    this.emit()
    void window.api.setSettings({ showWire: on })
  }

  toggleExportMask(on = !this.showExportMask): void {
    this.showExportMask = on
    this.invalidateOverlay()
    this.emit()
    void window.api.setSettings({ showExportMask: on })
  }

  setRegionView(on: boolean): void {
    if (on && this.sharpnessView) {
      this.sharpnessView = false
      this.refreshSharpness()
    }
    this.regionView = on
    this.regionView3D = on
    this.viewer?.setShowRegion(on)
    for (const fn of this.compositeListeners) fn()
    this.emit()
  }

  /** View > Texture Sharpness: the car colored by how many of the file's pixels cover each centimeter. */
  sharpnessView = false
  /** Picture logos and how sharp they come out, softest first (while the view is on). */
  sharpnessLogos: LogoReport[] = []
  /** The car's median file pixels per centimeter, with the low and high tenths (0 with no car). */
  sharpnessStats = { median: 0, low: 0, high: 0 }
  private sharpCache: { surf: Surface; field: DensityField; cm: number } | null = null
  private sharpTimer = 0

  setSharpnessView(on: boolean): void {
    if (on && !this.model) {
      this.toast('Load the car model to see texture sharpness.', 'info')
      return
    }
    this.sharpnessView = on
    if (on && this.regionView) this.setRegionView(false)
    this.refreshSharpness()
    this.emit()
  }

  private scheduleSharpness(): void {
    if (!this.sharpnessView && !this.viewer?.sharpnessOn) return
    window.clearTimeout(this.sharpTimer)
    this.sharpTimer = window.setTimeout(() => {
      this.refreshSharpness()
      this.emit()
    }, 200)
  }

  /** The template's pixels per centimeter over the file, for the loaded car (cached per model and file size). */
  sharpnessField(): { field: DensityField; cm: number } | null {
    const surf = this.decalSurface()
    const doc = this.doc
    if (!surf || !doc) return null
    if (this.sharpCache?.surf === surf) return this.sharpCache
    const cm = cmPerUnit(surf) ?? this.viewer?.cmPerWorldUnit ?? 100
    const field = densityField({ pos: surf.pos, uv: surf.uv }, doc.width, doc.height, cm)
    this.sharpCache = { surf, field, cm }
    return this.sharpCache
  }

  private refreshSharpness(): void {
    const v = this.viewer
    const doc = this.doc
    if (!v) return
    const f = this.sharpnessView && doc ? this.sharpnessField() : null
    if (!f || !doc || !(f.field.median > 0)) {
      v.setSharpness(null)
      v.setLogoCaps(null)
      this.sharpnessLogos = []
      this.sharpnessStats = { median: 0, low: 0, high: 0 }
      return
    }
    v.docWidth = doc.width
    v.docHeight = doc.height
    v.setSharpness(f.field.median)
    v.setLogoCaps(logoCapMap(doc, f.cm))
    this.sharpnessLogos = logoReports(doc, f.field, f.cm)
    this.sharpnessStats = { median: f.field.median, low: f.field.low, high: f.field.high }
  }

  setRegionFinish(index: number, id: string): void {
    this.regionFinishes = this.regionFinishes.map((f, i) => (i === index ? id : f))
    this.applyViewerFinishes()
    void this.saveAppSettings({ regionFinishes: this.regionFinishes })
  }

  /** The 3D view's finishes: LMU's five regions, or for ACC the file's material on the whole car. */
  applyViewerFinishes(v = this.viewer): void {
    if (!v) return
    const finishes = this.regionFinishes.map(finishById)
    const m = this.doc?.game === 'acc' ? this.doc.accMaterial : undefined
    if (m) finishes[0] = accPreviewFinish(m)
    v.setFinishes(finishes)
  }

  /** ACC: the material written next to the exported PNG (decals.json or sponsors.json); undefined writes none. */
  setAccMaterial(m: AccMaterial | undefined): void {
    const doc = this.doc
    if (!doc || doc.game !== 'acc') return
    const before = doc.accMaterial
    const after = m ? { ...m } : undefined
    const set = (x: AccMaterial | undefined): void => {
      doc.accMaterial = x ? { ...x } : undefined
      doc.dirty = true
      this.applyViewerFinishes()
      this.emit()
    }
    set(after)
    this.history.push({ label: 'ACC Material', bytes: 100, undo: () => set(before), redo: () => set(after) })
  }

  /**
   * Paints a factory color with the finish that paint needs in the file's game: a fill layer
   * takes the color, any other layer a color overlay (so a logo or shape keeps its outline),
   * and with a selection, or no layer that can take it, a new fill layer is made (masked to
   * the selection). iRacing gets the spec map
   * finish on the layer, LMU the region whose material fits (and that material in the 3D
   * view), ACC the file's decals.json material.
   */
  applyCarPaint(p: CarPaint, target: 'layer' | 'new' = 'layer'): void {
    const doc = this.doc
    if (!doc) return
    this.commitTransform()
    const mark = this.history.mark
    const [r, g, b] = parseColor(p.hex)
    const label = `${p.make} ${paintLabel(p)}`
    let a = this.activeLayer
    const usable = !!a && !a.role && !doc.isInRegion(a) && a.kind !== 'adjustment' && a.kind !== 'group' && !a.locked
    const sel = this.selection
    if (target === 'new' || !usable || sel) {
      // With a selection (say Select > Color Range on the base color) the paint goes there only.
      const f = makeFill(`Paint: ${label}`, r, g, b)
      if (sel) {
        const m = createCanvas(doc.width, doc.height)
        ctx2d(m).drawImage(sel.mask(), 0, 0)
        f.mask = { canvas: m, x: 0, y: 0, defaultColor: 0, disabled: false }
      }
      this.structural('New Paint Layer', () => {
        doc.insertAbove(f, this.insertionPoint())
        this.activeId = f.id
      })
      a = f
    }
    if (!a) return
    let finish = a.finish
    let note = ''
    if (doc.game === 'iracing') finish = iracingSpecFor(p.type)
    else if (doc.game === 'lmu') {
      const want = lmuRegionFor(p.type)
      const i = regionIndex(want.region)
      finish = [...REGION_COLORS[i].rgb] as [number, number, number]
      if (this.regionFinishes[i] !== want.finish) this.setRegionFinish(i, want.finish)
      const mat = finishById(want.finish).label
      note = ` Set the ${REGION_COLORS[i].label.toLowerCase()} region to ${mat} in LMU's livery showroom.`
    }
    const patch: Partial<Layer> = { finish }
    if (a.kind === 'fill') (patch as Partial<FillLayer>).color = { r, g, b }
    else {
      const keep = (a.effects?.solidFill ?? []).slice(1)
      patch.effects = { ...(a.effects ?? {}), solidFill: [{ present: true, showInDialog: true, enabled: true, color: { r, g, b }, blendMode: 'normal' as const, opacity: 1 }, ...keep] }
    }
    this.setProps(a, patch, 'Car Paint')
    if (doc.game === 'acc') {
      this.setAccMaterial(accMaterialFor(p.type))
      note = ` ${PAINT_TYPE_LABEL[p.type]} finish, saved to decals.json on export.`
    }
    this.propCoalesce = null
    this.history.joinSince(mark, 'Car Paint')
    this.fg = p.hex
    void window.api.setSettings({ fg: p.hex })
    this.toast(`${label} on ${a.name}.${note}`, 'ok', note ? 7000 : 3000)
    this.emit()
  }

  /** Adds paints to a swatch group named for their make, in the file or the library. */
  addPaintSwatches(paints: CarPaint[], place: SwatchPlace = this.doc ? 'file' : 'library'): number {
    if (place === 'file' && !this.doc) place = 'library'
    if (!paints.length) return 0
    const groups = this.swatchGroups(place).map((g) => ({ ...g }))
    let added = 0
    for (const make of [...new Set(paints.map((p) => p.make))]) {
      const name = `${make} Factory Paints`
      const colors = paintSwatches(paints.filter((p) => p.make === make))
      const i = groups.findIndex((g) => g.name === name)
      if (i < 0) {
        groups.push({ id: newSwatchId(), name, colors, company: make })
        added += colors.length
      } else {
        const g = withColors(groups[i], colors)
        added += g.colors.length - groups[i].colors.length
        groups[i] = g
      }
    }
    const where = place === 'library' ? 'the library' : 'the file'
    if (!added) {
      this.toast(`Already in ${where}.`, 'info', 2000)
      return 0
    }
    this.setSwatchGroups(place, groups, 'Add Factory Paints')
    this.toast(`${added} paint${added === 1 ? '' : 's'} added to ${where}.`, 'ok', 2000)
    return added
  }

  // ---------------------------------------------------------------- history helpers

  private notifyStructure = (): void => {
    this.doc?.changed('structure')
  }

  /** Records a structural change made by `fn` (add, delete, reorder, group...). */
  structural(label: string, fn: () => void): void {
    const doc = this.doc
    if (!doc) return
    this.commitTransform()
    const before = doc.snapshotTree()
    const activeBefore = this.activeId
    fn()
    const after = doc.snapshotTree()
    const activeAfter = this.activeId
    this.history.push({
      label,
      bytes: 1000,
      undo: () => {
        doc.restoreTree(before)
        this.activeId = activeBefore
        this.notifyStructure()
      },
      redo: () => {
        doc.restoreTree(after)
        this.activeId = activeAfter
        this.notifyStructure()
      }
    })
    doc.changed('structure')
  }

  /** Changes layer properties with undo; slider drags fold into one step. */
  setProps(layer: Layer, patch: Partial<Layer>, label: string): void {
    const doc = this.doc
    if (!doc) return
    const keys = Object.keys(patch)
    const now = performance.now()
    const rec = layer as unknown as Record<string, unknown>
    const c = this.propCoalesce
    if (c && c.layer === layer && c.label === label && now - c.time < 900 && this.history.undoLabel === label) {
      Object.assign(layer, patch)
      for (const k of keys) c.entry.after[k] = rec[k]
      c.time = now
    } else {
      const before: Record<string, unknown> = {}
      for (const k of keys) before[k] = rec[k]
      Object.assign(layer, patch)
      const after: Record<string, unknown> = {}
      for (const k of keys) after[k] = rec[k]
      const entry = {
        label,
        bytes: 200,
        after,
        undo: () => {
          Object.assign(layer, before)
          doc.changed('props', layer)
        },
        redo: () => {
          Object.assign(layer, entry.after)
          doc.changed('props', layer)
        }
      }
      this.history.push(entry)
      this.propCoalesce = { layer, label, time: now, before, entry }
    }
    doc.changed('props', layer)
  }

  /** The finish a layer gives the car in the region or spec map; undefined clears it. */
  setFinish(layer: Layer, rgb: [number, number, number] | undefined): void {
    if (!this.doc || layer.role || this.doc.isInRegion(layer) || layer.kind === 'adjustment') return
    this.setProps(layer, { finish: rgb ? [rgb[0], rgb[1], rgb[2]] : undefined }, 'Layer Finish')
  }

  /** iRacing: a finish that varies pixel by pixel (flake, glitter, brushed metal, carbon). */
  setFinishTexture(layer: Layer, t: FinishTexture | undefined): void {
    if (!this.doc || !layer.finish) return
    this.setProps(layer, { finishTexture: t ? { ...t } : undefined }, 'Finish Texture')
  }

  /** A ghost layer shows only through its finish: in reflections, not in the paint. */
  setGhost(layer: Layer, on: boolean): void {
    if (!this.doc || !layer.finish) return
    this.setProps(layer, { ghost: on || undefined }, on ? 'Ghost Layer' : 'Not a Ghost Layer')
  }

  /** Visibility isn't an undo step in Photoshop either. */
  toggleVisible(layer: Layer): void {
    layer.visible = !layer.visible
    this.doc?.changed('props', layer)
    if (layer.role === 'guide' || layer.role === 'exportMask') this.invalidateOverlay()
  }

  undo(): void {
    if (this.stroke || this.gradientEdit) return
    if (this.transform) {
      this.cancelTransform()
      return
    }
    const e = this.history.undo()
    if (e) this.toast(`Undo ${e.label}`, 'info', 1500)
  }

  redo(): void {
    const e = this.history.redo()
    if (e) this.toast(`Redo ${e.label}`, 'info', 1500)
  }

  // ---------------------------------------------------------------- layer commands

  private insertionPoint(): Layer | null {
    const a = this.activeLayer
    if (!a || !this.doc) return null
    return a
  }

  newLayer(name?: string, canvas?: HTMLCanvasElement, x = 0, y = 0, label = 'New Layer'): PixelLayer | null {
    const doc = this.doc
    if (!doc) return null
    const n = name ?? `Layer ${this.countLayers() + 1}`
    const layer = makePixelLayer(n, canvas ?? createCanvas(1, 1), x, y)
    this.structural(label, () => {
      const ref = this.insertionPoint()
      if (ref && ref.kind === 'group' && !ref.open) {
        const parent = doc.parentOf(ref) ?? doc.root
        parent.children.splice(parent.children.indexOf(ref) + 1, 0, layer)
      } else doc.insertAbove(layer, ref)
      this.activeId = layer.id
      this.editMask = false
    })
    return layer
  }

  private countLayers(): number {
    let n = 0
    if (this.doc) for (const { layer } of this.doc.walk()) if (layer.kind === 'pixel') n++
    return n
  }

  /** Adds layers (bottom first) in a new group above the active layer, as one undo step. */
  addLayerGroup(name: string, layers: Layer[]): GroupLayer | null {
    const doc = this.doc
    if (!doc || !layers.length) return null
    const g = makeGroup(name, layers)
    // Above the active layer, unless that is in the template's own parts (stickers, carbon,
    // region map, guides): then above the topmost paint layer at the top level, so the
    // template's parts stay on top of the design.
    const fixed = (l: Layer): boolean => !!l.role || this.isTemplatePart(l)
    let top: Layer | null = this.activeLayer
    while (top && doc.parentOf(top) && doc.parentOf(top) !== doc.root) top = doc.parentOf(top)!
    this.structural(name, () => {
      const ref = this.insertionPoint()
      if (ref && top && !fixed(top)) {
        if (ref.kind === 'group' && !ref.open) {
          const parent = doc.parentOf(ref) ?? doc.root
          parent.children.splice(parent.children.indexOf(ref) + 1, 0, g)
        } else doc.insertAbove(g, ref)
      } else {
        const list = doc.root.children
        let i = -1
        for (let k = list.length - 1; k >= 0; k--)
          if (!fixed(list[k])) {
            i = k
            break
          }
        if (i < 0) i = list.findIndex(fixed) - 1
        list.splice(Math.max(0, i + 1), 0, g)
      }
      this.activeId = g.id
      this.editMask = false
    })
    for (const l of layers) doc.changed('pixels', l)
    doc.changed('structure', g)
    this.emit()
    return g
  }

  newGroup(): void {
    const doc = this.doc
    if (!doc) return
    const g = makeGroup(`Group ${[...doc.walk()].filter((w) => w.layer.kind === 'group').length + 1}`)
    this.structural('New Group', () => {
      doc.insertAbove(g, this.insertionPoint())
      this.activeId = g.id
    })
  }

  newFillLayer(color = this.fg): void {
    const doc = this.doc
    if (!doc) return
    const [r, g, b] = parseColor(color)
    const f = makeFill('Color Fill', r, g, b)
    this.structural('New Fill Layer', () => {
      doc.insertAbove(f, this.insertionPoint())
      this.activeId = f.id
    })
  }

  groupSelected(): void {
    const doc = this.doc
    const a = this.activeLayer
    if (!doc || !a) return
    this.structural('Group Layers', () => {
      const parent = doc.parentOf(a) ?? doc.root
      const idx = parent.children.indexOf(a)
      const g = makeGroup(`Group ${[...doc.walk()].filter((w) => w.layer.kind === 'group').length + 1}`, [a])
      parent.children.splice(idx, 1, g)
      this.activeId = g.id
    })
  }

  duplicateLayer(): void {
    const doc = this.doc
    const a = this.activeLayer
    if (!doc || !a) return
    const clone = (l: Layer): Layer => {
      const base = { ...l, id: newLayerId(), psdExtra: l.psdExtra ? { ...l.psdExtra } : undefined }
      // A copy of a smart object is a new instance of the same embedded file.
      const placed = base.psdExtra?.placedLayer as Record<string, unknown> | undefined
      if (placed) base.psdExtra!.placedLayer = { ...placed, id: undefined }
      if (l.mask) base.mask = { ...l.mask, canvas: cloneCanvas(l.mask.canvas) }
      if (l.kind === 'pixel') return { ...(base as PixelLayer), canvas: cloneCanvas(l.canvas) }
      if (l.kind === 'group') return { ...(base as GroupLayer), children: l.children.map(clone) }
      return base as Layer
    }
    const copy = clone(a)
    copy.name = `${a.name} copy`
    // A copy of a logo is linked with it, as Photoshop's copies of a smart object share their file.
    linkCopies(a, copy)
    this.structural('Duplicate Layer', () => {
      const parent = doc.parentOf(a) ?? doc.root
      parent.children.splice(parent.children.indexOf(a) + 1, 0, copy)
      this.activeId = copy.id
    })
  }

  deleteLayer(): void {
    const doc = this.doc
    const a = this.activeLayer
    if (!doc || !a) return
    this.structural('Delete Layer', () => {
      const parent = doc.parentOf(a) ?? doc.root
      const idx = parent.children.indexOf(a)
      parent.children.splice(idx, 1)
      const next = parent.children[Math.max(0, idx - 1)] ?? (parent !== doc.root ? parent : null)
      this.activeId = next ? next.id : null
      this.editMask = false
    })
  }

  /** Moves a layer to sit above/below another, or into a group. */
  moveLayer(id: number, targetId: number, where: 'above' | 'below' | 'into'): void {
    const doc = this.doc
    if (!doc || id === targetId) return
    const layer = doc.findById(id)
    const target = doc.findById(targetId)
    if (!layer || !target) return
    // Not into itself.
    if (layer.kind === 'group') {
      for (const { layer: l } of doc.walk(layer)) if (l === target) return
    }
    this.structural('Move Layer', () => {
      doc.remove(layer)
      if (where === 'into' && target.kind === 'group') {
        target.children.push(layer)
        target.open = true
      } else {
        const parent = doc.parentOf(target) ?? doc.root
        const idx = parent.children.indexOf(target)
        parent.children.splice(where === 'above' ? idx + 1 : idx, 0, layer)
      }
    })
  }

  /** Raise or lower the active layer one step (Ctrl+] / Ctrl+[). */
  arrange(dir: 1 | -1): void {
    const doc = this.doc
    const a = this.activeLayer
    if (!doc || !a) return
    const parent = doc.parentOf(a) ?? doc.root
    const idx = parent.children.indexOf(a)
    const j = idx + dir
    if (j < 0 || j >= parent.children.length) return
    this.structural(dir > 0 ? 'Bring Forward' : 'Send Backward', () => {
      parent.children.splice(idx, 1)
      parent.children.splice(j, 0, a)
    })
  }

  mergeDown(): void {
    const doc = this.doc
    const a = this.activeLayer
    if (!doc || !a || !this.compositor) return
    const parent = doc.parentOf(a) ?? doc.root
    const idx = parent.children.indexOf(a)
    const below = parent.children[idx - 1]
    if (!below) return this.toast('There is no layer below to merge into.', 'error')
    if (below.kind !== 'pixel') return this.toast('Could not merge down because the layer below is not a pixel layer.', 'error')
    const merged = createCanvas(doc.width, doc.height)
    const tmp = new LiveryDocument(doc.width, doc.height)
    tmp.patterns = doc.patterns
    tmp.root.children = [{ ...below, visible: true }, { ...a, visible: a.visible }] as Layer[]
    new Compositor(tmp).renderLivery(merged)
    this.structural('Merge Down', () => {
      parent.children.splice(idx, 1)
      below.canvas = merged
      below.x = 0
      below.y = 0
      below.mask = undefined
      below.effects = undefined
      below.fillOpacity = undefined
      below.textData = undefined
      below.source = undefined
      if (below.psdExtra) below.psdExtra.__pixelsEdited = true
      this.activeId = below.id
    })
    doc.changed('pixels', below)
  }

  rasterize(): void {
    const doc = this.doc
    const a = this.activeLayer
    if (!doc || !a) return
    if (a.kind === 'pixel' && a.textData) {
      this.setProps(a, { textData: undefined } as Partial<Layer>, 'Rasterize Type')
      return
    }
    if (a.kind === 'pixel' && a.source) {
      // The pixels stay as rendered; the original and its placement are let go.
      const label = a.source.placed ? 'Rasterize Logo' : 'Rasterize Transform'
      this.setProps(a, { source: undefined } as Partial<Layer>, label)
      if (a.psdExtra) a.psdExtra.__pixelsEdited = true
      return
    }
    if (a.kind !== 'fill') return this.toast('Only fill, text and logo layers can be rasterized.', 'info')
    const c = createCanvas(doc.width, doc.height)
    const g = ctx2d(c)
    g.fillStyle = `rgb(${a.color.r},${a.color.g},${a.color.b})`
    g.fillRect(0, 0, doc.width, doc.height)
    const px: PixelLayer = { ...a, kind: 'pixel', canvas: c, x: 0, y: 0 } as unknown as PixelLayer
    delete (px as unknown as Record<string, unknown>).color
    this.structural('Rasterize Layer', () => {
      const parent = doc.parentOf(a) ?? doc.root
      parent.children.splice(parent.children.indexOf(a), 1, px)
      this.activeId = px.id
    })
  }

  addMask(hideAll = false): void {
    const doc = this.doc
    const a = this.activeLayer
    if (!doc || !a) return
    if (a.mask) {
      this.editMask = true
      this.emit()
      return
    }
    const c = createCanvas(doc.width, doc.height)
    const g = ctx2d(c)
    g.fillStyle = '#fff'
    if (this.selection) g.drawImage((hideAll ? this.selection.invert() : this.selection).mask(), 0, 0)
    else if (!hideAll) g.fillRect(0, 0, doc.width, doc.height)
    this.structural('Add Layer Mask', () => {
      a.mask = { canvas: c, x: 0, y: 0, defaultColor: 0, disabled: false }
    })
    this.editMask = true
    doc.changed('props', a)
  }

  deleteMask(): void {
    const a = this.activeLayer
    if (!a?.mask) return
    this.structural('Delete Layer Mask', () => {
      a.mask = undefined
    })
    this.editMask = false
    this.doc?.changed('props', a)
  }

  // ---------------------------------------------------------------- pixel tools

  /** Where pixel tools paint: the layer's mask when editing it, otherwise its pixels. */
  editTarget(silent = false): { layer: Layer; which: 'pixels' | 'mask' } | null {
    const a = this.activeLayer
    const fail = (msg: string): null => {
      if (!silent) this.toast(msg, 'error')
      return null
    }
    if (!a) return fail('Select a layer to paint on.')
    if (!a.visible) return fail(`"${a.name}" is hidden. Show it to paint on it.`)
    if (a.locked) return fail(`"${a.name}" is locked.`)
    if (this.editMask && a.mask) return { layer: a, which: 'mask' }
    if (a.kind === 'pixel' && a.source?.placed) return fail(`"${a.name}" is a logo. Rasterize it to paint on it, or add a mask.`)
    if (a.kind === 'pixel') return { layer: a, which: 'pixels' }
    // A pixel layer of one color, kept as a fill while it stays that way: pixels again when painted on.
    if (a.kind === 'fill' && a.psdExtra?.__wasPixelLayer) {
      if (silent) return { layer: a, which: 'pixels' }
      this.rasterize()
      const px = this.activeLayer
      return px?.kind === 'pixel' ? { layer: px, which: 'pixels' } : null
    }
    if (a.mask) return { layer: a, which: 'mask' }
    if (a.kind === 'fill') return fail(`"${a.name}" is a color fill. Add a mask to paint where it shows, or rasterize it.`)
    if (a.kind === 'group') return fail('Select a layer inside the group to paint on.')
    return fail('Adjustment layers can only be painted through a mask.')
  }

  beginStroke(x: number, y: number, pressure: number, erase: boolean, clone = false): boolean {
    const t = this.editTarget()
    if (!t || !this.doc) return false
    this.commitTransform()
    let cloneOpt: { source: HTMLCanvasElement; dx: number; dy: number } | null = null
    if (clone) {
      if (!this.cloneSource) {
        this.toast('Could not use the Clone Stamp because no source is set (Alt+click).', 'error')
        return false
      }
      // Aligned, as in Photoshop: the first stroke fixes the offset to the source.
      if (!this.cloneOffset) this.cloneOffset = { dx: this.cloneSource.x - x, dy: this.cloneSource.y - y }
      this.compositeNow()
      const src = createCanvas(this.doc.width, this.doc.height)
      const sg = ctx2d(src)
      const a = t.layer
      if (this.settings.cloneAll || a.kind !== 'pixel' || t.which === 'mask') sg.drawImage(this.liveryCanvas, 0, 0)
      else sg.drawImage(a.canvas, a.x, a.y)
      cloneOpt = { source: src, ...this.cloneOffset }
    }
    const sym = this.settings.symmetry
    const cm = sym === 'car' ? this.carMirror() : null
    if (sym === 'car' && !cm) this.toast('Could not mirror the stroke because no car model with livery parts is loaded.', 'error', 4000)
    const edit = new PixelEdit(this.doc, t.layer, t.which)
    this.stroke = new BrushStroke(edit, {
      size: this.settings.size,
      hardness: this.settings.hardness,
      opacity: this.settings.opacity,
      flow: this.settings.flow,
      color: this.fg,
      erase,
      mask: t.which === 'mask',
      selection: this.selection,
      pressureSize: this.settings.pressureSize,
      lockAlpha: t.which === 'pixels' && !!t.layer.lockAlpha,
      eraseColor: this.bg,
      mirrorX: sym === 'x' || sym === 'xy' ? this.symmetryX : null,
      mirrorY: sym === 'y' || sym === 'xy' ? this.symmetryY : null,
      mirrorFn: cm ? (px, py) => cm.map(px, py) : null,
      clone: cloneOpt
    })
    this.interacting = true
    this.smooth = { x, y, p: pressure, tx: x, ty: y, tp: pressure }
    const r0 = this.stroke.add(x, y, pressure)
    this.doc.changed('pixels', t.layer, true, r0 && this.paintArea(t.layer, r0))
    return true
  }

  strokeTo(x: number, y: number, pressure: number): void {
    const s = this.stroke
    if (!s) return
    const sm = this.smooth
    const k = this.settings.smoothing / 100
    if (sm && k > 0) {
      // Lazy follow: the brush moves part of the way to the pointer each event.
      sm.tx = x
      sm.ty = y
      sm.tp = pressure
      const f = 1 - Math.min(0.97, k * 0.95)
      sm.x += (x - sm.x) * f
      sm.y += (y - sm.y) * f
      sm.p += (pressure - sm.p) * f
      x = sm.x
      y = sm.y
      pressure = sm.p
    }
    const r = s.add(x, y, pressure)
    if (r) this.doc!.changed('pixels', s.edit.layer, true, this.paintArea(s.edit.layer, r))
  }

  /** Alt+click with the clone stamp: where to copy from. */
  setCloneSource(x: number, y: number): void {
    this.cloneSource = { x, y }
    this.cloneOffset = null
    this.toast('Clone source set.', 'info', 2000)
    this.emit()
  }

  /** Starts a new segment without joining it to the last point (crossing a UV seam in 3D). */
  breakStroke(): void {
    const s = this.stroke as unknown as { last: unknown; carry: number } | null
    if (s) {
      s.last = null
      s.carry = 0
    }
  }

  endStroke(): void {
    const s = this.stroke
    if (!s) return
    // Smoothing trails the pointer: finish the line to where it was let go.
    const sm = this.smooth
    if (sm && this.settings.smoothing > 0 && Math.hypot(sm.tx - sm.x, sm.ty - sm.y) > 0.5) s.add(sm.tx, sm.ty, sm.tp)
    this.smooth = null
    this.stroke = null
    this.interacting = false
    // The stroke's pixels are already drawn: only its area needs drawing again (the layer may be cut back to what it holds).
    const d = s.edit.dirty
    const area = d && this.paintArea(s.edit.layer, { x: d.x + s.edit.ox, y: d.y + s.edit.oy, w: d.w, h: d.h })
    const e = s.edit.commit(this.tool === 'eraser' ? 'Eraser' : this.tool === 'clone' ? 'Clone Stamp' : 'Brush', () => this.doc?.changed('pixels', s.edit.layer))
    if (e) this.history.push(e)
    this.doc!.changed('pixels', s.edit.layer, true, area)
  }

  get stroking(): boolean {
    return !!this.stroke
  }

  fillAt(x: number, y: number): void {
    const doc = this.doc
    const t = this.editTarget()
    if (!doc || !t) return
    this.compositeNow()
    const src = this.settings.sampleAll && t.which === 'pixels' ? this.liveryCanvas : null
    let sample: ImageData
    if (src) sample = ctx2d(src, true).getImageData(0, 0, doc.width, doc.height)
    const edit = new PixelEdit(doc, t.layer, t.which)
    if (!src) {
      const full = createCanvas(doc.width, doc.height)
      ctx2d(full).drawImage(edit.canvas, edit.ox, edit.oy)
      sample = ctx2d(full, true).getImageData(0, 0, doc.width, doc.height)
    }
    const m = floodMask(sample!, x, y, this.settings.tolerance, this.settings.contiguous)
    // Car Sides symmetry: the same fill at the twin point on the other side.
    const twin = this.settings.symmetry === 'car' ? this.carMirror()?.map(x, y) : null
    if (twin && twin[0] >= 0 && twin[1] >= 0 && twin[0] < doc.width && twin[1] < doc.height) {
      ctx2d(m).drawImage(floodMask(sample!, twin[0], twin[1], this.settings.tolerance, this.settings.contiguous), 0, 0)
    }
    const fillC = createCanvas(doc.width, doc.height)
    const g = ctx2d(fillC)
    g.fillStyle = t.which === 'mask' ? '#fff' : this.fg
    g.fillRect(0, 0, doc.width, doc.height)
    g.globalCompositeOperation = 'destination-in'
    g.drawImage(m, 0, 0)
    if (this.selection) {
      g.globalCompositeOperation = 'destination-in'
      g.drawImage(this.selection.mask(), 0, 0)
    }
    const tg = ctx2d(edit.canvas)
    tg.save()
    tg.translate(-edit.ox, -edit.oy)
    this.layDown(tg, fillC, t.which === 'mask', false, t.which === 'pixels' && !!t.layer.lockAlpha)
    tg.restore()
    edit.markAll()
    const e = edit.commit('Paint Bucket', () => doc.changed('pixels', t.layer))
    if (e) this.history.push(e)
    doc.changed('pixels', t.layer)
  }

  /** Lays a coverage canvas onto a target at the tool opacity, as paint or as mask value. */
  private layDown(g: CanvasRenderingContext2D, src: HTMLCanvasElement, mask: boolean, erase: boolean, lockAlpha = false): void {
    const op = this.settings.opacity
    if (mask) {
      const v = erase ? 0 : luminanceOf(this.fg)
      g.globalCompositeOperation = 'destination-out'
      g.globalAlpha = op
      g.drawImage(src, 0, 0)
      if (v > 0) {
        g.globalCompositeOperation = 'lighter'
        g.globalAlpha = op * v
        g.drawImage(src, 0, 0)
      }
    } else {
      g.globalCompositeOperation = erase ? 'destination-out' : lockAlpha ? 'source-atop' : 'source-over'
      g.globalAlpha = op
      g.drawImage(src, 0, 0)
    }
    g.globalAlpha = 1
    g.globalCompositeOperation = 'source-over'
  }

  beginGradient(x: number, y: number): boolean {
    const t = this.editTarget()
    if (!t || !this.doc) return false
    this.gradientEdit = { edit: new PixelEdit(this.doc, t.layer, t.which), x0: x, y0: y }
    this.interacting = true
    return true
  }

  updateGradient(x: number, y: number): void {
    const ge = this.gradientEdit
    const doc = this.doc
    if (!ge || !doc) return
    const { edit, x0, y0 } = ge
    edit.restore({ x: 0, y: 0, w: edit.canvas.width, h: edit.canvas.height })
    const c = createCanvas(doc.width, doc.height)
    const g = ctx2d(c)
    const mask = edit.which === 'mask'
    const a = mask ? '#ffffff' : this.fg
    const b = mask ? '#000000' : this.bg
    const grad = this.settings.gradient === 'radial' ? g.createRadialGradient(x0, y0, 0, x0, y0, Math.max(1, Math.hypot(x - x0, y - y0))) : g.createLinearGradient(x0, y0, x, y)
    const [ar, ag, ab] = parseColor(a)
    const [br, bgc, bb] = parseColor(b)
    grad.addColorStop(0, `rgba(${ar},${ag},${ab},1)`)
    grad.addColorStop(1, this.settings.gradientTransparent ? `rgba(${ar},${ag},${ab},0)` : `rgba(${br},${bgc},${bb},1)`)
    g.fillStyle = grad
    g.fillRect(0, 0, doc.width, doc.height)
    if (this.selection) {
      g.globalCompositeOperation = 'destination-in'
      g.drawImage(this.selection.mask(), 0, 0)
      g.globalCompositeOperation = 'source-over'
    }
    const tg = ctx2d(edit.canvas)
    tg.save()
    tg.translate(-edit.ox, -edit.oy)
    if (mask) {
      // Mask gradient: the gradient's brightness is the mask value.
      const op = this.settings.opacity
      const lum = createCanvas(doc.width, doc.height)
      const lg = ctx2d(lum)
      lg.drawImage(c, 0, 0)
      const id = lg.getImageData(0, 0, doc.width, doc.height)
      const d = id.data
      for (let i = 0; i < d.length; i += 4) {
        const v = ((0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) * d[i + 3]) / 255
        d[i] = d[i + 1] = d[i + 2] = 255
        d[i + 3] = v
      }
      lg.putImageData(id, 0, 0)
      const cover = createCanvas(doc.width, doc.height)
      const cg = ctx2d(cover)
      cg.fillStyle = '#fff'
      if (this.selection) cg.drawImage(this.selection.mask(), 0, 0)
      else cg.fillRect(0, 0, doc.width, doc.height)
      tg.globalCompositeOperation = 'destination-out'
      tg.globalAlpha = op
      tg.drawImage(cover, 0, 0)
      tg.globalCompositeOperation = 'lighter'
      tg.drawImage(lum, 0, 0)
    } else {
      tg.globalAlpha = this.settings.opacity
      if (edit.layer.lockAlpha) tg.globalCompositeOperation = 'source-atop'
      tg.drawImage(c, 0, 0)
    }
    tg.restore()
    edit.markAll()
    doc.changed('pixels', edit.layer)
  }

  endGradient(): void {
    const ge = this.gradientEdit
    if (!ge) return
    this.gradientEdit = null
    this.interacting = false
    const e = ge.edit.commit('Gradient', () => this.doc?.changed('pixels', ge.edit.layer))
    if (e) this.history.push(e)
    this.doc?.changed('pixels', ge.edit.layer)
  }

  eyedrop(x: number, y: number): void {
    const doc = this.doc
    if (!doc) return
    this.compositeNow()
    const src = this.regionView ? this.regionCanvas : this.liveryCanvas
    const px = ctx2d(src, true).getImageData(Math.floor(Math.min(doc.width - 1, Math.max(0, x))), Math.floor(Math.min(doc.height - 1, Math.max(0, y))), 1, 1).data
    this.setColor('fg', '#' + [px[0], px[1], px[2]].map((v) => v.toString(16).padStart(2, '0')).join(''))
  }

  /** Draws a rectangle, ellipse or line on a new layer. */
  addShape(kind: 'rect' | 'ellipse' | 'line', x0: number, y0: number, x1: number, y1: number): void {
    const doc = this.doc
    if (!doc) return
    const sw = this.settings.strokeWidth
    const pad = Math.ceil(sw) + 2
    const minX = Math.floor(Math.min(x0, x1)) - pad
    const minY = Math.floor(Math.min(y0, y1)) - pad
    const w = Math.ceil(Math.abs(x1 - x0)) + pad * 2
    const h = Math.ceil(Math.abs(y1 - y0)) + pad * 2
    if (w < 3 && h < 3) return
    const c = createCanvas(Math.max(1, w), Math.max(1, h))
    const g = ctx2d(c)
    g.translate(-minX, -minY)
    g.fillStyle = this.fg
    g.strokeStyle = this.fg
    g.lineWidth = sw
    g.lineCap = 'round'
    g.lineJoin = 'round'
    g.beginPath()
    if (kind === 'line') {
      g.moveTo(x0, y0)
      g.lineTo(x1, y1)
      g.stroke()
    } else {
      const rx = Math.min(x0, x1)
      const ry = Math.min(y0, y1)
      const rw = Math.abs(x1 - x0)
      const rh = Math.abs(y1 - y0)
      if (kind === 'rect') g.rect(rx, ry, rw, rh)
      else g.ellipse(rx + rw / 2, ry + rh / 2, rw / 2, rh / 2, 0, 0, Math.PI * 2)
      if (this.settings.shapeFill) g.fill()
      else g.stroke()
    }
    const names = { rect: 'Rectangle', ellipse: 'Ellipse', line: 'Line' }
    this.newLayer(`${names[kind]} ${this.countLayers() + 1}`, c, minX, minY, `${names[kind]} Tool`)
  }

  // ---------------------------------------------------------------- vector shapes (Pen tool)

  private shapeCache = new WeakMap<LayerSource, VectorShape | null>()

  /** A layer's editable shape (in its SVG's units), or null when it is not a vector layer. */
  vectorShapeOf(l: Layer | null): VectorShape | null {
    if (!l || l.kind !== 'pixel' || !l.source || l.source.kind !== 'svg' || !l.source.svg) return null
    const s = l.source
    if (!this.shapeCache.has(s)) this.shapeCache.set(s, parseShapeSvg(s.svg!))
    return this.shapeCache.get(s) ?? null
  }

  /** The active layer when the Pen tool can edit its points. */
  get vectorLayer(): PixelLayer | null {
    const a = this.activeLayer
    if (!a || a.kind !== 'pixel' || a.locked || !a.visible) return null
    return this.vectorShapeOf(a) ? a : null
  }

  /** A new shape layer from a shape drawn in document pixels. */
  async addVectorLayer(shape: VectorShape, name: string, label = 'Pen Tool'): Promise<PixelLayer | null> {
    const doc = this.doc
    if (!doc) return null
    this.commitTransform()
    const f = fitShape(shape)
    const src = await svgSource(shapeSvg(f.shape), `${name}.svg`, { tx: -f.dx + f.shape.w / 2, ty: -f.dy + f.shape.h / 2, sx: 1, sy: 1, rot: 0, skew: 0 })
    this.shapeCache.set(src, cloneShape(f.shape))
    const layer = makePixelLayer(name, createCanvas(1, 1))
    renderInto(layer, src, doc)
    // On LMU the shape is paint where it shows, so a carbon area of the region map can't hide it.
    if (doc.game === 'lmu') layer.finish = [0, 0, 0]
    this.structural(label, () => {
      const ref = this.insertionPoint()
      if (ref && ref.kind === 'group' && !ref.open) {
        const parent = doc.parentOf(ref) ?? doc.root
        parent.children.splice(parent.children.indexOf(ref) + 1, 0, layer)
      } else doc.insertAbove(layer, ref)
      this.activeId = layer.id
      this.editMask = false
    })
    doc.changed('pixels', layer)
    return layer
  }

  nextShapeName(base = 'Shape'): string {
    return `${base} ${this.countLayers() + 1}`
  }

  private vecEdit: { layer: PixelLayer; base: LayerSource; before: LayerSnap; seq: number; busy: Promise<void> } | null = null

  /**
   * Starts changing a vector layer's points. Returns false (with a message) when it can't be:
   * a shape wrapped on the car is edited flat.
   */
  beginVectorEdit(layer: PixelLayer): boolean {
    if (layer.source?.decal) {
      this.toast(`"${layer.name}" is wrapped on the car. Set it flat (Place Flat) to edit its points, then wrap it again.`, 'error', 6000)
      return false
    }
    this.commitTransform()
    if (!this.vecEdit || this.vecEdit.layer !== layer) this.vecEdit = { layer, base: layer.source!, before: snapLayer(layer), seq: 0, busy: Promise.resolve() }
    return true
  }

  /**
   * Draws a vector layer from a changed shape (in its current SVG units). The box is fitted to the
   * shape again and the placement moved to match, so nothing else on the layer shifts.
   */
  private async renderVector(layer: PixelLayer, local: VectorShape, seq: number): Promise<void> {
    const doc = this.doc
    const s = this.vecEdit?.layer === layer ? this.vecEdit.base : layer.source
    if (!doc || !s) return
    const f = fitShape(local)
    const m = xfMatrix(s.xf, s.width, s.height)
    // New center in the old SVG units, then through the old placement.
    const c = m.transformPoint(new DOMPoint(-f.dx + f.shape.w / 2, -f.dy + f.shape.h / 2))
    const o = m.transformPoint(new DOMPoint(s.width / 2, s.height / 2))
    const xf = { ...s.xf, tx: s.xf.tx + c.x - o.x, ty: s.xf.ty + c.y - o.y }
    const next = await svgSource(shapeSvg(f.shape), s.fileName ?? `${layer.name}.svg`, xf)
    if (!this.vecEdit || this.vecEdit.layer !== layer || this.vecEdit.seq !== seq) return
    this.shapeCache.set(next, cloneShape(f.shape))
    renderInto(layer, { ...next, uid: undefined, pin: s.pin }, doc)
    doc.changed('pixels', layer)
  }

  /** Shows a shape while a point is being dragged (no undo step yet). */
  previewVector(local: VectorShape): void {
    const e = this.vecEdit
    if (!e) return
    const seq = ++e.seq
    const shape = cloneShape(local)
    e.busy = e.busy.then(() => (e.seq === seq ? this.renderVector(e.layer, shape, seq) : undefined)).catch(() => undefined)
  }

  /** Finishes a change to a vector layer's points as one undo step. */
  async endVectorEdit(local: VectorShape | null, label: string): Promise<void> {
    const e = this.vecEdit
    if (!e) return
    if (local) {
      const seq = ++e.seq
      const shape = cloneShape(local)
      e.busy = e.busy.then(() => this.renderVector(e.layer, shape, seq)).catch((err) => this.toast(String(err), 'error'))
    }
    await e.busy
    if (this.vecEdit !== e) return
    this.vecEdit = null
    if (e.layer.source !== e.before.source) this.pushSnapEntry(e.layer, e.before, label)
    this.emit()
  }

  /** Changes the fill or stroke of the active vector layer's paths (all of them, or one). */
  async styleVector(patch: { fill?: string | null; stroke?: string | null; width?: number }, path?: number): Promise<void> {
    const layer = this.vectorLayer
    const shape = layer && this.vectorShapeOf(layer)
    if (!layer || !shape || !this.beginVectorEdit(layer)) return
    const next = cloneShape(shape)
    next.paths.forEach((p, i) => {
      if (path !== undefined && path !== i) return
      if (patch.fill !== undefined) p.fill = patch.fill
      if (patch.stroke !== undefined) p.stroke = patch.stroke
      if (patch.width !== undefined) p.width = patch.width
      if (p.stroke && !p.width) p.width = 1
    })
    if (next.paths.every((p) => !p.fill && !p.stroke)) {
      this.vecEdit = null
      return this.toast('A shape needs a fill or a stroke.', 'error')
    }
    await this.endVectorEdit(next, 'Shape Style')
  }

  /** File > Place SVG as Shapes: the file's shapes as one vector layer whose points can be edited. */
  async placeSvgShapesDialog(): Promise<void> {
    if (!this.doc) return
    const f = await window.api.openFile('image')
    if (!f) return
    const fileName = f.path.split(/[\\/]/).pop() || f.path
    if (!/\.svg$/i.test(fileName)) return this.toast('Choose an .svg file. Other files are placed with Place Logo or Image.', 'error', 6000)
    await this.placeSvgShapes(fileName, new TextDecoder().decode(f.data))
  }

  async placeSvgShapes(fileName: string, text: string): Promise<void> {
    const doc = this.doc
    if (!doc) return
    await this.run(`Placing ${fileName}...`, async () => {
      const r = svgToShape(text)
      if (!r.shape) throw new Error(r.skipped.length ? `${fileName} has no shapes the app can edit (${r.skipped.join(', ')}). Place it as a logo instead.` : `${fileName} has no shapes.`)
      if (r.skipped.some((x) => !x.startsWith('dashed'))) {
        throw new Error(`${fileName} uses ${r.skipped.join(', ')}, which can't be edited as shapes. Place it with Place Logo or Image to keep everything.`)
      }
      // As Place Logo: SVG units at their size, scaled up to a quarter of the canvas if small.
      const src = await svgSource(shapeSvg(r.shape), fileName)
      this.shapeCache.set(src, cloneShape(r.shape))
      const layer = this.placeSource({ ...src, placed: true }, baseName(fileName), { label: 'Place SVG as Shapes', transform: false })
      // On LMU a logo shows as a sticker (white in the region map), as the Livery Assistant's logos do.
      if (layer && doc.game === 'lmu') {
        layer.finish = [255, 255, 255]
        doc.changed('props', layer)
      }
      if (r.skipped.length) this.toast(`Dashed lines in ${fileName} are drawn solid.`, 'info', 5000)
      this.setTool('pen')
    })
  }

  /** Layer > Make Shapes Editable: an SVG logo layer becomes a vector layer with the same look. */
  async makeShapesEditable(): Promise<void> {
    const layer = this.activeLayer
    if (!layer || layer.kind !== 'pixel' || !layer.source || layer.source.kind !== 'svg' || !layer.source.svg) return this.toast('Choose an SVG logo or shape layer first.', 'error')
    if (this.vectorShapeOf(layer)) {
      this.setTool('pen')
      return this.toast('Its points can be edited with the Pen tool (P).', 'info')
    }
    const s = layer.source
    const r = svgToShape(s.svg!, s.width, s.height)
    if (!r.shape) return this.toast(`This logo has no shapes the app can edit${r.skipped.length ? ` (${r.skipped.join(', ')})` : ''}.`, 'error', 6000)
    if (r.skipped.some((x) => !x.startsWith('dashed'))) return this.toast(`This logo uses ${r.skipped.join(', ')}, which can't be edited as shapes.`, 'error', 6000)
    if (!this.beginVectorEdit(layer)) return
    await this.endVectorEdit(r.shape, 'Make Shapes Editable')
    this.setTool('pen')
  }

  addText(x: number, y: number): void {
    const t: TextData = defaultText(this.fg)
    t.size = Math.max(24, Math.round(this.settings.size * 2.5))
    const c = renderText(t)
    const layer = this.newLayer(t.text, c, Math.round(x - c.width * 0.05), Math.round(y - c.height / 2), 'Type Tool')
    if (layer) {
      layer.textData = t
      this.emit()
    }
  }

  /**
   * A number in the Number tool's style for a click at (x, y): the roster's number when there is a
   * roster. Inside a number zone it is sized to fill the zone and centered in it.
   */
  private numberAt(x: number, y: number): { t: TextData; c: HTMLCanvasElement; x: number; y: number; name: string } {
    const doc = this.doc!
    const s = this.settings
    const text = doc.roster?.rows.length ? numberToken(doc.roster) : '00'
    let size = Math.max(24, Math.round(Math.min(doc.width, doc.height) * 0.12))
    let t = numberData(s.numberStyle, s.numberFont, size, this.fg, this.bg, text)
    const zone = this.numberZoneAt(x, y)
    if (zone) {
      // Sized on the longest number the roster gives, or on the digits themselves.
      const probe = renderText({ ...t, text: this.sampleNumber(text) })
      const ink = alphaBounds(probe)
      if (ink) {
        size = Math.max(4, Math.round(size * Math.min((zone.w * 0.9) / ink.w, (zone.h * 0.9) / ink.h) * 10) / 10)
        t = numberData(s.numberStyle, s.numberFont, size, this.fg, this.bg, text)
      }
      const c = renderText(t)
      const fit = alphaBounds(renderText({ ...t, text: this.sampleNumber(text) }))
      const cx = zone.x + zone.w / 2
      const cy = zone.y + zone.h / 2
      return { t, c, x: Math.round(cx - c.width / 2), y: Math.round(cy - (fit ? fit.y + fit.h / 2 : c.height / 2)), name: `#${text}` }
    }
    const c = renderText(t)
    return { t, c, x: Math.round(x - c.width / 2), y: Math.round(y - c.height / 2), name: `#${text}` }
  }

  /** The longest number a roster token stands for, or the text itself. */
  private sampleNumber(text: string): string {
    const r = this.doc?.roster
    if (!r?.rows.length || !/\{[^{}]+\}/.test(text)) return text
    let best = ''
    for (let i = 0; i < r.rows.length; i++) {
      const v = fillTokens(text, rowValues(r, i)).trim()
      if (v.length > best.length) best = v
    }
    return best || '00'
  }

  /** A racing number centered on (x, y), or fitted to the number zone there. */
  addNumber(x: number, y: number): PixelLayer | null {
    if (!this.doc) return null
    const n = this.numberAt(x, y)
    const layer = this.newLayer(n.name, n.c, n.x, n.y, 'Number Tool')
    if (layer) {
      layer.textData = n.t
      this.emit()
    }
    return layer
  }

  /** The spots a race number can go on the loaded car, with their names for its body style. */
  raceNumberSpots(): { id: NumberSpotId; label: string; found: boolean }[] {
    const parts = this.carParts()
    const surf = this.decalSurface()
    const v = this.viewer
    if (!parts || !surf || !v) return []
    const mm = v.modelMatrix()
    return NUMBER_SPOTS.filter((d) => !d.proto || parts.style === 'prototype').map((d) => ({ id: d.id as NumberSpotId, label: spotLabel(d, parts.style), found: !!findSpot(surf, parts, mm, d, 'left', 1, true) }))
  }

  /**
   * Race Numbers: one number at every chosen spot on the car (sides, nose or hood, roof, fin), found
   * on the 3D model and wrapped to it, as linked number layers in one group. With no car loaded,
   * the number goes into each number zone instead.
   */
  placeRaceNumbers(o: RaceNumberOptions): PixelLayer[] {
    const doc = this.doc
    if (!doc) return []
    this.commitTransform()
    const link = newLinkId()
    const size = Math.max(48, Math.round(Math.min(doc.width, doc.height) * 0.06))
    const t: TextData = { ...numberData(o.style, o.font, size, o.color, o.outline, o.text.trim() || '0'), link }
    if (o.shadow && !t.shadow) t.shadow = { color: '#000000', x: Math.round(size * 0.03), y: Math.round(size * 0.03) }
    if (!o.shadow) delete t.shadow
    if (o.skew) t.skew = Math.max(-45, Math.min(45, o.skew))
    if (o.panel !== 'none') t.panel = { shape: o.panel, color: o.panelColor, ...(o.panelBorder ? { border: { color: o.panelBorder, width: Math.max(1, Math.round(size * 0.04)) } } : {}) }
    const img0 = renderText(t)
    // Sized on a number the table gives when the text is a Team Set field ({number}): the field's
    // own letters are much wider than the digits that replace them. `img` is that number's picture
    // and `k0` turns its size into the layer's.
    const sampleText = this.sampleNumber(t.text)
    const sampleT = sampleText === t.text ? t : { ...t, text: /\{[^{}]+\}/.test(sampleText) ? '00' : sampleText }
    const img = sampleT === t ? img0 : renderText(sampleT)
    const k0 = img0.width / img.width
    // The digits alone, for sizing: the panel and outlines are round them.
    const digits = alphaBounds(renderText({ ...sampleT, panel: undefined, outlines: undefined, shadow: undefined })) ?? { x: 0, y: 0, w: img.width, h: img.height }
    const inkAll = alphaBounds(img) ?? { x: 0, y: 0, w: img.width, h: img.height }
    const name = `#${t.text}`
    const layers: PixelLayer[] = []
    const missed: string[] = []
    const parts = this.carParts()
    const surf = this.decalSurface()
    const v = this.viewer
    if (parts && surf && v) {
      const mm = v.modelMatrix()
      const aspect = img.width / img.height
      const lift = Math.max(0.05, this.carLength(surf) * 0.03)
      const covered = (p: THREE.Vector3, n: THREE.Vector3): boolean => v.coveredAt(p, n, lift)
      const anchors = new Map<NumberSpotId, SpotAnchor | null>()
      for (const id of o.spots) {
        const def = NUMBER_SPOTS.find((d) => d.id === id)
        if (!def || (def.proto && parts.style !== 'prototype')) continue
        anchors.set(id, findSpot(surf, parts, mm, def, id === 'nose' ? o.noseFrom : o.roofFrom, aspect, false, undefined, covered))
      }
      // The two sides match: the side that takes the bigger number is mirrored to the other, so
      // both numbers sit in the same place on the car.
      for (const [l, r] of [['side:left', 'side:right'], ['fin:left', 'fin:right']] as [NumberSpotId, NumberSpotId][]) {
        const al = anchors.get(l)
        const ar = anchors.get(r)
        if (!al && !ar) continue
        const [weak, strong] = !ar || (al && al.size >= ar.size) ? [r, al!] : [l, ar]
        if (!anchors.has(weak)) continue
        const m = mirrorSpot(surf, parts, mm, strong)
        if (m) anchors.set(weak, m)
      }
      // Sizes per spot, the two sides of a pair made the same (the smaller of the two).
      const sizes = new Map<NumberSpotId, { width: number; height: number }>()
      for (const [id, a] of anchors) {
        const def = NUMBER_SPOTS.find((d) => d.id === id)!
        if (!a) continue
        // The whole number (panel and outlines too) fills this much of the part.
        const fill = def.face === 'top' ? 0.6 : def.id.startsWith('fin') ? 0.8 : 0.62
        const sz = spotSize(a.room, a.flat, { w: img.width, h: img.height }, o.panel === 'none' ? digits : inkAll, fill)
        // The Size slider goes past the fit on purpose: the user can see the result and undo.
        sizes.set(id, { width: sz.width * o.scale, height: sz.height * o.scale })
      }
      for (const [l, r] of [['side:left', 'side:right'], ['fin:left', 'fin:right']] as [NumberSpotId, NumberSpotId][]) {
        const sl = sizes.get(l)
        const sr = sizes.get(r)
        if (sl && sr) sizes.set(sl.height < sr.height ? r : l, sl.height < sr.height ? sl : sr)
      }
      for (const id of o.spots) {
        const def = NUMBER_SPOTS.find((d) => d.id === id)
        if (!def || !anchors.has(id)) continue
        const label = spotLabel(def, parts.style)
        const a = anchors.get(id)
        if (!a) {
          missed.push(label)
          continue
        }
        const s0 = sizes.get(id)!
        // The layer's own picture (the field's letters) at the scale the number was sized at.
        const sz = { width: s0.width * k0, height: (s0.width * k0 * img0.height) / img0.width }
        const normal = a.hit.normal.clone().normalize()
        const up = tangentUp(a.up, normal)
        const right = new THREE.Vector3().crossVectors(up, normal).normalize()
        const f: Frame = { origin: a.hit.point.clone(), normal, up, right, width: sz.width, height: sz.height, depth: 0.5 * Math.max(sz.width, sz.height), maxAngle: 80, flip: false }
        const xf = descriptorXf(surf, a.hit, f, img0.width, img0.height)
        const src: LayerSource = { kind: 'raster', image: img0, width: img0.width, height: img0.height, xf, placed: false, ...(o.wrap ? { decal: this.newDecal(f, surf.key, xf) } : {}) }
        const layer = makePixelLayer(`${name} ${label}`, createCanvas(1, 1))
        layer.textData = { ...t }
        renderInto(layer, src, doc)
        layers.push(layer)
      }
    } else {
      for (const z of this.zones.filter((q) => q.kind === 'number')) {
        const k = Math.min((z.w * 0.9) / (o.panel === 'none' ? digits.w : inkAll.w), (z.h * 0.9) / (o.panel === 'none' ? digits.h : inkAll.h))
        const cx = z.x + z.w / 2
        const cy = z.y + z.h / 2
        const xf: XForm = { tx: cx, ty: cy, sx: k / k0, sy: k / k0, rot: 0, skew: 0 }
        const layer = makePixelLayer(`${name} ${z.name}`, createCanvas(1, 1))
        layer.textData = { ...t }
        renderInto(layer, { kind: 'raster', image: img0, width: img0.width, height: img0.height, xf, placed: false }, doc)
        layers.push(layer)
      }
      if (!layers.length) {
        this.toast('Load the car model to place race numbers on it, or add number zones to the template.', 'error', 6000)
        return []
      }
    }
    if (!layers.length) {
      this.toast(`No place for a number was found on this car (${missed.join(', ')}). Check the car's parts in the Parts panel.`, 'error', 7000)
      return []
    }
    // LMU: the white region (logos and number plates), so carbon or chrome in the region map
    // under a spot doesn't take the number away.
    if (doc.game === 'lmu') for (const l of layers) l.finish = [255, 255, 255]
    this.addLayerGroup(`Race Number ${name}`, layers)
    this.activeId = layers[0].id
    if (missed.length) this.toast(`No ${missed.join(', ').toLowerCase()} was found on this car, so no number was put there.`, 'info', 6000)
    this.emit()
    return layers
  }

  /** Takes a race number out of its linked set, so changes to it stay with it. */
  unlinkNumber(layer: PixelLayer): void {
    if (!layer.textData?.link) return
    const t = { ...layer.textData }
    delete t.link
    this.setProps(layer, { textData: t } as Partial<Layer>, 'Unlink Number')
  }

  // ---------------------------------------------------------------- team set

  /** The text a Team Set name board or banner gets: the table's driver or team columns as fields. */
  teamTextFields(r: Roster | undefined, flags = false): { names: string; team: string } {
    const cols = r?.columns ?? []
    const drivers = cols.filter((c) => /^driver/.test(fieldKeyOf(c)))
    const team = cols.find((c) => /^team(_name)?$/.test(fieldKeyOf(c)))
    // Each driver's flag column: flag 1 for driver 1, flag for driver.
    const flagOf = (d: string): string => {
      const n = fieldKeyOf(d).match(/_(\d+)$/)?.[1]
      const want = n ? `flag_${n}` : 'flag'
      return cols.find((c) => fieldKeyOf(c) === want) ?? (n ? `flag ${n}` : 'flag')
    }
    const list = drivers.length ? drivers : ['driver 1', 'driver 2', 'driver 3']
    const one = (c: string): string => (flags ? `{${flagOf(c)}} {${c}}` : `{${c}}`)
    return {
      names: list.map(one).join('\n'),
      team: `{${team ?? 'team'}}`
    }
  }

  /** Loads the flags a table names, so the type can draw them. */
  async loadTeamFlags(r: Roster | null | undefined): Promise<void> {
    if (!r) return
    const idx = r.columns.map((c, i) => (isFlagField(fieldKeyOf(c)) ? i : -1)).filter((i) => i >= 0)
    if (idx.length) await loadFlags(r.rows.flatMap((row) => idx.map((i) => row[i] ?? '')))
  }

  /** The longest text the table makes from `text` (most lines, then most letters), for sizing. */
  private sampleTeamText(text: string, fallback: string): string {
    const doc = this.doc
    // A team's drivers one per car and in their lineups, so either way the names fit.
    const tables = doc?.team ? (['drivers', 'lineups'] as const).map((mode) => teamRoster({ ...doc.team!, mode }, this.lmuDefaultName())) : doc?.roster ? [doc.roster] : []
    let best = ''
    const score = (s: string): number => s.split('\n').length * 1000 + Math.max(...s.split('\n').map((l) => l.length))
    for (const r of tables)
      for (let i = 0; i < r.rows.length; i++) {
        const v = fillText(text, rowValues(r, i)).trim()
        if (v && !/\{[^{}]+\}/.test(v) && (!best || score(v) > score(best))) best = v
      }
    return best || fallback
  }

  /** The spots Team Set can put names on, on the loaded car. */
  teamTextSpots(): { names: boolean; banner: boolean } | null {
    const parts = this.carParts()
    const surf = this.decalSurface()
    const v = this.viewer
    if (!parts || !surf || !v) return null
    const mm = v.modelMatrix()
    const has = (id: string): boolean => !!findSpot(surf, parts, mm, NAME_SPOTS.find((d) => d.id === id)!, 'left', 4, true)
    return { names: has('name:left') || has('name:right'), banner: has('banner') }
  }

  /**
   * Team Set: the drivers' names on a board on each side of the car and the team's name on the
   * windshield banner, found on the 3D model like race numbers. The layers hold the table's fields
   * ({driver 1}, {team}) and are linked, so each car gets its own names.
   */
  placeTeamText(o: TeamTextOptions): PixelLayer[] {
    const doc = this.doc
    if (!doc) return []
    const parts = this.carParts()
    const surf = this.decalSurface()
    const v = this.viewer
    if (!parts || !surf || !v) {
      this.toast('Load the car model to put names on it.', 'error', 6000)
      return []
    }
    this.commitTransform()
    // The new groups go at the top level, above the group of the active layer (not inside it).
    let top = this.activeLayer
    while (top && doc.parentOf(top) && doc.parentOf(top) !== doc.root) top = doc.parentOf(top)!
    if (top) this.activeId = top.id
    const f = this.teamTextFields(doc.roster, !!o.flags)
    const mm = v.modelMatrix()
    const lift = Math.max(0.05, this.carLength(surf) * 0.03)
    const covered = (p: THREE.Vector3, n: THREE.Vector3): boolean => v.coveredAt(p, n, lift)
    const size = Math.max(32, Math.round(Math.min(doc.width, doc.height) * 0.03))
    const made: PixelLayer[] = []
    const missed: string[] = []
    const jobs: { ids: NameSpotId[]; text: string; sample: string; label: string; fill: number }[] = []
    const sampleNames = o.flags ? `${flagMarker('fr')} A. DRIVER\n${flagMarker('fr')} B. DRIVER\n${flagMarker('fr')} C. DRIVER` : 'A. DRIVER\nB. DRIVER\nC. DRIVER'
    if (o.names) jobs.push({ ids: ['name:left', 'name:right'], text: f.names, sample: this.sampleTeamText(f.names, sampleNames), label: 'Driver Names', fill: 0.5 })
    if (o.banner) jobs.push({ ids: ['banner'], text: f.team, sample: this.sampleTeamText(f.team, 'TEAM NAME RACING'), label: 'Team Name', fill: 0.8 })
    const spotDef = (id: string): NumberSpotDef => NAME_SPOTS.find((d) => d.id === id)!
    for (const job of jobs) {
      const link = newLinkId()
      const t: TextData = { text: job.text, font: o.font, size, bold: false, italic: false, color: o.color, align: 'center', letterSpacing: Math.round(size * 0.04), link }
      if (o.board && job.ids[0] !== 'banner') t.panel = { shape: 'rect', color: o.board, pad: 0.35 }
      const img = renderText(t)
      // Sized on the longest names in the table, so every car's names fit the spot.
      const sample = renderText({ ...t, text: job.sample })
      const ink = alphaBounds(sample) ?? { x: 0, y: 0, w: sample.width, h: sample.height }
      const aspect = sample.width / sample.height
      const anchors = new Map<string, SpotAnchor | null>()
      // The banner is seen through the windshield glass, so glass over it doesn't count as covered.
      for (const id of job.ids) anchors.set(id, findSpot(surf, parts, mm, spotDef(id), 'left', aspect, false, undefined, id === 'banner' ? undefined : covered))
      if (job.ids.length === 2) {
        const [idL, idR] = job.ids
        const al = anchors.get(idL)
        const ar = anchors.get(idR)
        if (al || ar) {
          const [weak, strong] = !ar || (al && al.size >= ar.size) ? [idR, al!] : [idL, ar]
          const m = mirrorSpot(surf, parts, mm, strong)
          if (m) anchors.set(weak, m)
        }
      }
      // One size for the job: the smallest that fits every spot, model units per pixel of the sample.
      let k = Infinity
      for (const a of anchors.values()) {
        if (!a) continue
        const sz = spotSize(a.room, a.flat, { w: sample.width, h: sample.height }, ink, job.fill)
        // Names stay a band, not a block: at most a third of the part's height.
        k = Math.min(k, sz.width / sample.width, (a.room.h * 0.34) / ink.h)
      }
      const layers: PixelLayer[] = []
      for (const id of job.ids) {
        const def = spotDef(id)
        const a = anchors.get(id)
        if (!a || !Number.isFinite(k)) {
          missed.push(spotLabel(def, parts.style))
          continue
        }
        const width = img.width * k
        const height = img.height * k
        const normal = a.hit.normal.clone().normalize()
        const up = tangentUp(a.up, normal)
        const right = new THREE.Vector3().crossVectors(up, normal).normalize()
        const fr: Frame = { origin: a.hit.point.clone(), normal, up, right, width, height, depth: 0.5 * Math.max(width, height), maxAngle: 80, flip: false }
        const xf = descriptorXf(surf, a.hit, fr, img.width, img.height)
        const src: LayerSource = { kind: 'raster', image: img, width: img.width, height: img.height, xf, placed: false, ...(o.wrap ? { decal: this.newDecal(fr, surf.key, xf) } : {}) }
        const layer = makePixelLayer(`${job.label} ${spotLabel(def, parts.style)}`, createCanvas(1, 1))
        layer.textData = { ...t }
        renderInto(layer, src, doc)
        if (doc.game === 'lmu') layer.finish = [255, 255, 255]
        layers.push(layer)
      }
      if (layers.length) {
        // An open group as the active layer would take the new group inside it.
        const at = this.activeLayer
        const open = at?.kind === 'group' ? at.open : null
        if (at?.kind === 'group') at.open = false
        this.addLayerGroup(job.label, layers)
        if (at?.kind === 'group' && open !== null) at.open = open
        made.push(...layers)
      }
    }
    if (!made.length) {
      this.toast(`No place for ${missed.join(', ').toLowerCase()} was found on this car. Check the car's parts in the Parts panel.`, 'error', 7000)
      return []
    }
    this.activeId = made[0].id
    if (missed.length) this.toast(`No ${missed.join(', ').toLowerCase()} was found on this car, so nothing was put there.`, 'info', 6000)
    this.restartTeamColors()
    this.emit()
    return made
  }

  /** The design's colors while the Team Set window is open (for picking the accent). */
  get teamColors(): LiveryColor[] {
    return this.liveryColorList
  }

  /** Opens Team Set's color session: the design's colors, so one can be each car's accent. */
  beginTeamSet(): void {
    const doc = this.doc
    if (!doc) return
    const dirty = doc.dirty
    this.endLiveryColors(false)
    this.beginLiveryColors()
    doc.dirty = dirty
    this.emit()
  }

  /** Puts the design back as it was and closes the color session. */
  async endTeamSet(): Promise<void> {
    await this.previewTeamRow(null, null)
    const doc = this.doc
    const dirty = doc?.dirty
    this.endLiveryColors(false)
    if (doc && dirty !== undefined) doc.dirty = dirty
    this.emit()
  }

  /** New layers were added: the color session starts again so they take the accent too. */
  private restartTeamColors(): void {
    if (!this.liveryColors || this.dialog !== 'roster') return
    this.previewRosterRow(null, null)
    this.beginTeamSet()
  }

  /** The swap for a row's accent: the design's accent color to the row's. */
  private accentTargets(r: Roster | null, i: number | null): Record<string, string> {
    if (!r?.accent || i === null) return {}
    const a = rowAccent(r, i)
    return a && a !== r.accent ? { [r.accent]: a } : {}
  }

  private teamSeq = 0

  /** Shows a row's car (its fields and its accent color) in 2D and 3D, or the design as it is. */
  async previewTeamRow(r: Roster | null, i: number | null): Promise<void> {
    const doc = this.doc
    if (!doc) return
    const seq = ++this.teamSeq
    this.previewRosterRow(null, null)
    await this.loadTeamFlags(r)
    if (this.liveryColors) {
      const dirty = doc.dirty
      await this.previewLiveryColors(this.accentTargets(r, i), ACCENT_TOLERANCE)
      doc.dirty = dirty
    }
    if (seq !== this.teamSeq) return
    if (r && i !== null && r.rows[i]) this.previewRosterRow(r, i)
    else this.emit()
  }

  // ---------------------------------------------------------------- team profiles

  /** The driver or lineup shown in the editor, and what puts the design's own fields back. */
  private teamView: TeamView | null = null

  get teamProfileId(): string | null {
    return this.teamView?.id ?? null
  }

  /** The team's drivers (one car each) or lineups, in order. */
  teamProfiles(): Profile[] {
    const t = this.doc?.team
    return t ? teamProfiles(t) : []
  }

  /** Makes the team's flags (its own files and the built-in ones) ready to draw. */
  async loadTeamImages(): Promise<void> {
    const t = this.doc?.team
    if (!t) return
    await setCustomFlags(t.flagImages)
    await loadFlags(t.drivers.map((d) => d.flag))
  }

  /**
   * Keeps the team with the file; its drivers or lineups fill the design's fields. The driver
   * shown stays shown when it is still in the team.
   */
  async setTeam(team: Team | undefined): Promise<void> {
    const doc = this.doc
    if (!doc) return
    const keep = team && (team.drivers.length || team.lineups.length || team.name.trim()) ? team : undefined
    const before = JSON.stringify(doc.team ?? null)
    if (JSON.stringify(keep ?? null) === before) return
    doc.team = keep ? cleanTeam(JSON.parse(JSON.stringify(keep))) : undefined
    await this.loadTeamImages()
    const shown = this.teamView?.id ?? null
    this.commitTransform()
    this.leaveTeamProfile()
    doc.roster = doc.team ? teamRoster(doc.team, this.lmuDefaultName()) : undefined
    if (shown && this.teamProfiles().some((p) => p.id === shown)) this.enterTeamProfile(shown)
    doc.dirty = true
    this.sendDirty(true)
    this.compositeNow()
    this.emit()
  }

  /**
   * Shows one driver's (or lineup's) car in 2D and 3D, or the design with its fields (null). The
   * names, numbers and flags are edited in place: moving one moves it for every driver, unless the
   * layer is unlinked for the driver shown. Switching is a step in the undo list.
   */
  async showTeamProfile(id: string | null, record = true): Promise<void> {
    const doc = this.doc
    if (!doc) return
    const prev = this.teamView?.id ?? null
    if (prev === id) return
    await this.loadTeamImages()
    if ((this.teamView?.id ?? null) !== prev || this.doc !== doc) return
    this.switchTeamView(id)
    const now = this.teamView?.id ?? null
    if (record && now !== prev) {
      const name = this.teamProfiles().find((p) => p.id === now)?.label ?? 'Design'
      this.history.push({ label: `Show ${name}`, bytes: 0, undo: () => this.switchTeamView(prev), redo: () => this.switchTeamView(now) })
    }
  }

  /** The next or previous driver or lineup. */
  async stepTeamProfile(dir: 1 | -1): Promise<void> {
    const list = this.teamProfiles()
    if (!list.length) return
    const i = list.findIndex((p) => p.id === this.teamView?.id)
    const next = i < 0 ? (dir > 0 ? 0 : list.length - 1) : (i + dir + list.length) % list.length
    await this.showTeamProfile(list[next].id)
  }

  private switchTeamView(id: string | null): void {
    this.commitTransform()
    this.textRevision++
    this.leaveTeamProfile()
    if (id) this.enterTeamProfile(id)
    this.compositeNow()
    this.emit()
  }

  private enterTeamProfile(id: string): boolean {
    const doc = this.doc
    const team = doc?.team
    if (!doc || !team) return false
    const i = teamProfiles(team).findIndex((p) => p.id === id)
    if (i < 0) return false
    const r = teamRoster(team, this.lmuDefaultName())
    const values = rowValues(r, i)
    const { texts, switches } = rosterFields(doc)
    const dirty = doc.dirty
    const view: TeamView = { id, layers: new Map(), shows: [] }
    for (const layer of texts) {
      const t = layer.textData!
      const saved = { canvas: layer.canvas, x: layer.x, y: layer.y, source: layer.source, textData: t }
      setLayerText(layer, { ...t, text: fillText(t.text, values) }, doc)
      const p = layer.teamPlacement?.[id]
      if (p) placeTeamLayer(layer, p, doc)
      view.layers.set(layer, { ...saved, shown: { canvas: layer.canvas, x: layer.x, y: layer.y, source: layer.source, textData: layer.textData! } })
      doc.changed('pixels', layer, false)
    }
    for (const g of switches) {
      const k = fieldKeyOf(g.name.match(SWITCH)![1])
      if (!(k in values)) continue
      const want = fieldKeyOf(values[k])
      for (const c of g.children) {
        const show = !!want && fieldKeyOf(c.name) === want
        if (c.visible === show) continue
        view.shows.push({ layer: c, visible: c.visible })
        c.visible = show
        doc.changed('props', c, false)
      }
    }
    this.teamView = view
    doc.dirty = dirty
    return true
  }

  /**
   * Puts the design's fields back. A field layer moved while a driver was shown takes the move
   * for every driver, or keeps it for that driver alone when it is unlinked for them. A change of
   * font, size or color goes to every driver; the fields themselves stay.
   */
  private leaveTeamProfile(): void {
    const v = this.teamView
    const doc = this.doc
    this.teamView = null
    if (!v || !doc) return
    const dirty = doc.dirty
    let changed = false
    for (const [layer, s] of v.layers) {
      if (doc.findById(layer.id) !== layer) continue
      const cur = layer.textData ?? s.shown.textData
      const moved = layer.source !== s.shown.source || layer.x !== s.shown.x || layer.y !== s.shown.y
      const styled = cur !== s.shown.textData
      const unlinked = !!layer.teamPlacement && v.id in layer.teamPlacement
      const base: TextData = { ...cur, text: s.textData.text }
      if (moved && unlinked) layer.teamPlacement = { ...layer.teamPlacement, [v.id]: teamPlacementOf(layer) }
      if (moved && !unlinked) setLayerText(layer, base, doc)
      else {
        layer.canvas = s.canvas
        layer.x = s.x
        layer.y = s.y
        layer.source = s.source
        layer.textData = s.textData
        if (styled) setLayerText(layer, base, doc)
      }
      changed ||= moved || styled
      doc.changed('pixels', layer, false)
    }
    for (const sh of v.shows.reverse()) {
      sh.layer.visible = sh.visible
      doc.changed('props', sh.layer, false)
    }
    doc.dirty = dirty || changed
  }

  /** Runs `fn` with the design's own fields in place (saving the file), then shows the driver again. */
  private withBaseDesign<T>(fn: () => T): T {
    const id = this.teamView?.id ?? null
    if (!id) return fn()
    this.commitTransform()
    this.leaveTeamProfile()
    this.compositeNow()
    try {
      return fn()
    } finally {
      this.enterTeamProfile(id)
      this.compositeNow()
    }
  }

  /** Team field layers the unlink button works on: the active one, or those in the active group. */
  teamLinkTargets(): PixelLayer[] {
    const v = this.teamView
    const a = this.activeLayer
    if (!v || !a) return []
    if (a.kind === 'group') {
      const out: PixelLayer[] = []
      const walk = (g: GroupLayer): void => g.children.forEach((c) => (c.kind === 'group' ? walk(c) : c.kind === 'pixel' && v.layers.has(c) && out.push(c)))
      walk(a)
      return out
    }
    return a.kind === 'pixel' && v.layers.has(a) ? [a] : []
  }

  /** Whether the layers are unlinked for the driver shown: 'all', 'some' or 'none'. */
  teamUnlinkState(layers = this.teamLinkTargets()): 'all' | 'some' | 'none' {
    const id = this.teamView?.id
    if (!id || !layers.length) return 'none'
    const n = layers.filter((l) => !!l.teamPlacement && id in l.teamPlacement).length
    return n === layers.length ? 'all' : n ? 'some' : 'none'
  }

  /**
   * Unlinks the active field layer (or a group's) for the driver shown, so it can be moved for
   * them alone (a long name, a flag of another shape). Linking it again puts it back where the
   * other drivers have it.
   */
  setTeamUnlinked(unlinked: boolean, layers = this.teamLinkTargets()): void {
    const doc = this.doc
    const id = this.teamView?.id
    if (!doc || !id || !layers.length) return
    this.commitTransform()
    if (unlinked) {
      for (const l of layers) if (!l.teamPlacement || !(id in l.teamPlacement)) l.teamPlacement = { ...(l.teamPlacement ?? {}), [id]: null }
    } else {
      this.leaveTeamProfile()
      for (const l of layers) {
        if (!l.teamPlacement) continue
        const { [id]: _drop, ...rest } = l.teamPlacement
        l.teamPlacement = Object.keys(rest).length ? rest : undefined
      }
      this.enterTeamProfile(id)
      this.compositeNow()
    }
    doc.dirty = true
    this.sendDirty(true)
    this.emit()
  }

  /** The design's colors (most used first), for picking the color each car's accent replaces. */
  teamDesignColors(): LiveryColor[] {
    const doc = this.doc
    if (!doc) return []
    const { layers } = this.recolorLayers(doc)
    const tally = new ColorTally()
    for (const l of layers) {
      if (l.kind === 'fill') tally.addColor([l.color.r, l.color.g, l.color.b], l.id, doc.width * doc.height)
      else {
        const c = l.canvas
        const data = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data
        tally.addPixels(data, l.id, Math.max(1, Math.floor((c.width * c.height) / 1_000_000)))
      }
    }
    return tally.colors()
  }

  /** Bumped when type changes outside the Type panel (a team field set, a driver shown), so the panel shows it. */
  textRevision = 0

  /**
   * What a text layer can be in the team: a driver's name, flag or both, every driver one per line
   * (a prototype's stack), the number or the team's name. The text is the fields it is filled from.
   */
  teamSlots(): { id: string; label: string; text: string }[] {
    const team = this.doc?.team
    if (!team) return []
    const n = Math.max(1, team.mode === 'lineups' ? Math.max(1, ...team.lineups.map((l) => l.drivers.length)) : 1)
    const out: { id: string; label: string; text: string }[] = []
    for (let i = 1; i <= n; i++) {
      const who = n === 1 ? 'Driver' : `Driver ${i}`
      out.push({ id: `fn${i}`, label: `${who}: flag and name`, text: `{flag ${i}} {driver ${i}}` })
      out.push({ id: `n${i}`, label: `${who}: name`, text: `{driver ${i}}` })
      out.push({ id: `f${i}`, label: `${who}: flag`, text: `{flag ${i}}` })
    }
    if (n > 1) {
      const lines = (flags: boolean): string => Array.from({ length: n }, (_, i) => (flags ? `{flag ${i + 1}} {driver ${i + 1}}` : `{driver ${i + 1}}`)).join('\n')
      out.push({ id: 'stackf', label: 'Every driver, one per line, with flags', text: lines(true) })
      out.push({ id: 'stack', label: 'Every driver, one per line', text: lines(false) })
    }
    out.push({ id: 'number', label: 'Race number', text: '{number}' })
    out.push({ id: 'team', label: 'Team name', text: '{team}' })
    return out
  }

  /** The text layers a team slot goes to: the active text layer, or every text layer in the active group. */
  teamSlotTargets(): PixelLayer[] {
    const a = this.activeLayer
    if (!a) return []
    if (a.kind === 'group') {
      const out: PixelLayer[] = []
      const walk = (g: GroupLayer): void => g.children.forEach((c) => (c.kind === 'group' ? walk(c) : c.kind === 'pixel' && c.textData && out.push(c)))
      walk(a)
      return out
    }
    return a.kind === 'pixel' && a.textData ? [a] : []
  }

  /** The slot the targets have now, when they all have the same one. */
  teamSlotOf(layers = this.teamSlotTargets()): string {
    if (!layers.length) return ''
    const v = this.teamView
    const texts = layers.map((l) => (v?.layers.get(l)?.textData ?? l.textData!).text)
    const slot = this.teamSlots().find((s) => texts.every((t) => t === s.text))
    return slot?.id ?? ''
  }

  /**
   * Makes the selected text layers (or every text layer in the selected group) a team field:
   * their text becomes the slot's fields, so each driver or car fills it in, and the layer
   * switches, links and exports like any field. Font, size, color, arc and place are kept.
   */
  async useForTeam(slotId: string): Promise<void> {
    const doc = this.doc
    const slot = this.teamSlots().find((s) => s.id === slotId)
    const layers = this.teamSlotTargets()
    if (!doc?.team || !slot || !layers.length) return
    await this.loadTeamImages()
    this.commitTransform()
    const shown = this.teamView?.id ?? null
    const mark = this.history.mark
    if (shown) {
      this.switchTeamView(null)
      this.history.push({ label: 'Show Design', bytes: 0, undo: () => this.switchTeamView(shown), redo: () => this.switchTeamView(null) })
    }
    for (const l of layers) {
      this.setText(l, { text: slot.text })
      l.name = slot.label.replace(/:/, '').replace(/^Driver: /, 'Driver ')
    }
    const show = shown ?? this.teamProfiles()[0]?.id ?? null
    if (show) {
      this.switchTeamView(show)
      this.history.push({ label: 'Show Driver', bytes: 0, undo: () => this.switchTeamView(null), redo: () => this.switchTeamView(show) })
    }
    this.history.joinSince(mark, `Use for ${slot.label}`)
    this.textRevision++
    this.emit()
  }

  // ---------------------------------------------------------------- zones

  get zones(): Zone[] {
    return this.doc?.zones ?? []
  }

  /**
   * Zones from the template's own sponsor and number blocks (hidden layers named Sponsor or
   * Number in iRacing's templates, and any template that has them), each paired with its twin
   * on the other side of the car. Zones already there are kept; a block a zone already covers
   * is skipped.
   */
  zonesFromTemplate(): void {
    const doc = this.doc
    const comp = this.compositor
    if (!doc || !comp) return
    const blocks: { kind: 'sponsor' | 'number'; layers: Layer[] }[] = [
      { kind: 'sponsor', layers: [] },
      { kind: 'number', layers: [] }
    ]
    const decals: Layer[] = []
    for (const { layer } of doc.walk()) {
      if (layer.kind === 'group' || layer.role) continue
      const k = blockKind(layer.name)
      if (k) blocks.find((b) => b.kind === k)!.layers.push(layer)
      else if (layer.visible && DECAL_LAYER.test(layer.name)) decals.push(layer)
    }
    if (!blocks.some((b) => b.layers.length))
      return this.toast('No sponsor or number block layers in this file. Templates that have them (such as iRacing\'s) name them Sponsor and Number.', 'info', 7000)
    const W = doc.width
    const H = doc.height
    const compose = (layers: Layer[]): ImageData => {
      const out = createCanvas(W, H)
      const g = ctx2d(out, true)
      const one = createCanvas(W, H)
      for (const l of layers) {
        comp.renderSingle(l, one)
        g.drawImage(one, 0, 0)
      }
      return g.getImageData(0, 0, W, H)
    }
    const found = findTemplateZones(
      blocks.filter((b) => b.layers.length).map((b) => ({ kind: b.kind, img: compose(b.layers) })),
      decals.length ? compose(decals) : null,
      H
    )
    const existing = this.zones
    const covered = (r: Rect): boolean => existing.some((z) => zoneContains(z, r.x + r.w / 2, r.y + r.h / 2))
    const ids = found.zones.map(() => newZoneId())
    const made: Zone[] = []
    let names = [...existing]
    found.zones.forEach((f, i) => {
      if (covered(f)) return
      const z: Zone = { id: ids[i], name: nextZoneName(names, f.kind), kind: f.kind, x: f.x, y: f.y, w: f.w, h: f.h }
      if (f.kind === 'number') z.minContrast = DEFAULT_MIN_CONTRAST
      if (f.twin !== undefined) {
        z.twin = ids[f.twin]
        z.twinKind = f.twinKind
      }
      if (f.turn) z.turn = f.turn
      made.push(z)
      names = [...names, z]
    })
    const kept = new Set(made.map((z) => z.id))
    for (const z of made) if (z.twin && !kept.has(z.twin)) delete z.twin
    if (!made.length) return this.toast('The template\'s blocks are all covered by zones already.', 'info', 4000)
    this.setZones([...existing, ...made], 'Zones From Template')
    if (!this.showZones) this.setShowZones(true)
    const pairs = made.filter((z) => z.twin).length / 2
    this.toast(`Added ${made.length} zones from the template${pairs ? `, ${pairs} of them pairs across the car` : ''}.`, 'ok', 5000)
  }

  /**
   * Fits the active logo into a zone: the active zone, else the one under the logo's center.
   * With a twin zone, a copy goes into the twin the way that side reads.
   */
  fitLogoToZone(): void {
    const doc = this.doc
    const a = this.activeLayer
    if (!doc || !a || a.kind !== 'pixel') return this.toast('Select a logo layer.', 'info', 3000)
    if (a.source?.decal) return this.toast('This logo is wrapped on the car. Fit to Zone works on flat logos.', 'info', 5000)
    this.commitTransform()
    const box = layerRect(a)
    if (!box) return
    const zone =
      this.zones.find((z) => z.id === this.activeZoneId) ??
      this.zones.filter((z) => zoneContains(z, box.x + box.w / 2, box.y + box.h / 2)).sort((p, q) => p.w * p.h - q.w * q.h)[0]
    if (!zone) return this.toast('Pick a zone (click it in the Zones panel) or move the logo over one.', 'info', 5000)
    const src = this.sourceOf(a)
    if (!src) return
    // Fit the logo's visible box, then move the source so that box is centered.
    const place = (layer: PixelLayer, z: Zone, turn: number, flipV: boolean): void => {
      const s = layer === a ? src : layer.source!
      const f = fitToZone(box.w, box.h, z, turn)
      const k = f.scale
      const rot = normDeg(s.xf.rot + turn)
      // Offset of the visible center from the source center, scaled and turned with it.
      let ox = (box.x + box.w / 2 - src.xf.tx) * k
      let oy = (box.y + box.h / 2 - src.xf.ty) * k
      if (turn === 180) {
        ox = -ox
        oy = -oy
      }
      if (flipV) oy = -oy
      const sy = src.xf.sy * k * (flipV ? -1 : 1)
      renderInto(layer, { ...s, xf: { ...src.xf, sx: src.xf.sx * k, sy, rot, tx: f.cx - ox, ty: f.cy - oy } }, doc)
    }
    const twin = zone.twin ? this.zones.find((z) => z.id === zone.twin) : undefined
    const before = snapLayer(a)
    place(a, zone, zone.turn ?? 0, false)
    const after = snapLayer(a)
    this.history.push({
      label: 'Fit to Zone',
      bytes: a.canvas.width * a.canvas.height * 4,
      undo: () => {
        applySnap(a, before)
        doc.changed('pixels', a)
      },
      redo: () => {
        applySnap(a, after)
        doc.changed('pixels', a)
      }
    })
    doc.changed('pixels', a)
    if (twin) {
      const copy = makePixelLayer(`${a.name} (${twin.name})`, a.canvas, a.x, a.y)
      copy.source = a.source
      copy.opacity = a.opacity
      copy.blendMode = a.blendMode
      if (a.finish) copy.finish = [...a.finish] as [number, number, number]
      if (a.finishTexture) copy.finishTexture = { ...a.finishTexture }
      const kind = zone.twinKind ?? 'flipV'
      place(copy, twin, kind === 'rot180' ? normDeg((zone.turn ?? 0) + 180) : (twin.turn ?? 0), kind === 'flipV')
      this.structural('Fit to Twin Zone', () => {
        doc.insertAbove(copy, a)
        this.activeId = a.id
      })
    }
    this.emit()
    this.toast(twin ? `Fitted to ${zone.name} and put a copy in ${twin.name}.` : `Fitted to ${zone.name}.`, 'ok', 3000)
  }

  /** Layers that mostly land where the template's mask says the paint doesn't show. */
  oversprayLayers(): { name: string; share: number }[] {
    const doc = this.doc
    const comp = this.compositor
    if (!doc || !comp) return []
    let mask: Layer | null = null
    for (const { layer } of doc.walk()) if (layer.role === 'exportMask') mask = layer
    if (!mask) return []
    const S = 512
    const m = createCanvas(S, S)
    comp.renderSingle(mask, m)
    const md = ctx2d(m, true).getImageData(0, 0, S, S)
    const out: { name: string; share: number }[] = []
    const c = createCanvas(S, S)
    const g = ctx2d(c, true)
    for (const { layer } of doc.walk()) {
      if (layer.kind !== 'pixel' || !layer.visible || layer.role || doc.isInRegion(layer) || this.isTemplatePart(layer)) continue
      if (layer.canvas.width * layer.canvas.height < 64) continue
      g.clearRect(0, 0, S, S)
      g.drawImage(layer.canvas, (layer.x * S) / doc.width, (layer.y * S) / doc.height, (layer.canvas.width * S) / doc.width, (layer.canvas.height * S) / doc.height)
      const f = offPaintFraction(g.getImageData(0, 0, S, S), md)
      if (f !== null && f > 0.5) out.push({ name: layer.name, share: f })
    }
    return out
  }

  /** The smallest number zone at a point. */
  numberZoneAt(x: number, y: number): Zone | null {
    let best: Zone | null = null
    for (const z of this.zones) if (z.kind === 'number' && zoneContains(z, x, y) && (!best || z.w * z.h < best.w * best.h)) best = z
    return best
  }

  /** Sets the document's zones with undo; edits with the same fold key in a row become one step. */
  private setZones(next: Zone[], label: string, foldKey = ''): void {
    const doc = this.doc
    if (!doc) return
    const copy = (zs: Zone[] | undefined): Zone[] | undefined => (zs?.length ? zs.map((z) => ({ ...z })) : undefined)
    const after = copy(next)
    const now = performance.now()
    const c = this.zoneCoalesce
    if (foldKey && c && c.doc === doc && c.key === foldKey && now - c.time < 900 && this.history.undoLabel === label) {
      c.entry.after = after
      c.time = now
    } else {
      const before = copy(doc.zones)
      const entry = {
        label,
        bytes: 200,
        after,
        undo: () => {
          doc.zones = copy(before)
          this.zonesChanged()
        },
        redo: () => {
          doc.zones = copy(entry.after)
          this.zonesChanged()
        }
      }
      this.history.push(entry)
      this.zoneCoalesce = { doc, label, key: foldKey, time: now, entry }
    }
    doc.zones = copy(after)
    this.zonesChanged()
  }

  private zonesChanged(): void {
    const doc = this.doc
    if (!doc) return
    if (this.activeZoneId && !this.zones.some((z) => z.id === this.activeZoneId)) this.activeZoneId = null
    doc.dirty = true
    this.sendDirty(true)
    this.updateTitle()
    this.emit()
  }

  /** A new zone over the selection's bounds, or in the middle of the view's file when there is none. */
  addZone(kind: ZoneKind): void {
    const doc = this.doc
    if (!doc) return
    const b = this.selection && !this.selection.inverted ? this.selection.bounds() : null
    const w = Math.round(doc.width / 6)
    const h = Math.round(doc.height / 10)
    const r = b && b.w >= 1 && b.h >= 1 ? b : { x: Math.round((doc.width - w) / 2), y: Math.round((doc.height - h) / 2), w, h }
    const z: Zone = { id: newZoneId(), name: nextZoneName(this.zones, kind), kind, x: r.x, y: r.y, w: r.w, h: r.h }
    if (kind === 'number') z.minContrast = DEFAULT_MIN_CONTRAST
    this.setZones([...this.zones, z], 'New Zone')
    this.activeZoneId = z.id
    if (!this.showZones) this.setShowZones(true)
    this.emit()
  }

  updateZone(id: string, patch: Partial<Zone>): void {
    this.setZones(
      this.zones.map((z) => (z.id === id ? { ...z, ...patch } : z)),
      'Edit Zone',
      `${id}:${Object.keys(patch).sort().join(',')}`
    )
  }

  /** A zone moved or resized by a drag on the canvas; endZoneDrag makes the drag one step. */
  dragZone(id: string, r: Rect): void {
    const doc = this.doc
    if (!doc) return
    if (!this.zoneDragBefore) this.zoneDragBefore = this.zones.map((z) => ({ ...z }))
    doc.zones = this.zones.map((z) => (z.id === id ? { ...z, x: r.x, y: r.y, w: r.w, h: r.h } : z))
    this.emit()
  }

  endZoneDrag(label: string): void {
    const before = this.zoneDragBefore
    this.zoneDragBefore = null
    const doc = this.doc
    if (!before || !doc) return
    const after = this.zones
    if (JSON.stringify(before) === JSON.stringify(after)) return
    doc.zones = before
    this.setZones(after, label)
  }

  /**
   * Splits the active layer into one layer per main color, in a group above it, and hides the
   * original. Works for any game: a paint imported from the game, or a flat logo.
   */
  separateColors(maxColors = 8): void {
    const doc = this.doc
    const a = this.activeLayer
    if (!doc || !a) return
    this.commitTransform()
    if (a.kind !== 'pixel') return this.toast('Separate Colors works on a picture layer.', 'info', 4000)
    const rect = layerRect(a)
    if (!rect) return this.toast('The layer is empty.', 'info', 3000)
    const src = ctx2d(a.canvas).getImageData(rect.x - a.x, rect.y - a.y, rect.w, rect.h)
    const palette = detectPalette(src.data, { maxColors, step: rect.w * rect.h > 4_000_000 ? 8 : 4 })
    if (palette.length < 2) return this.toast('The layer has only one main color.', 'info', 4000)
    const parts = splitByPalette(src.data, palette)
    const layers = parts.map((p) => {
      const c = createCanvas(rect.w, rect.h)
      ctx2d(c).putImageData(new ImageData(p.data as Uint8ClampedArray<ArrayBuffer>, rect.w, rect.h), 0, 0)
      const l = makePixelLayer(`${a.name} ${p.color}`, c, rect.x, rect.y)
      if (a.finish) l.finish = [...a.finish] as [number, number, number]
      l.opacity = a.opacity
      l.blendMode = a.blendMode
      return l
    })
    // Children run bottom to top: the most common color (the base) at the bottom.
    const group = makeGroup(`${a.name} (colors)`, layers)
    this.structural('Separate Colors', () => {
      doc.insertAbove(group, a)
      a.visible = false
      this.activeId = layers[layers.length - 1].id
    })
    this.toast(`Split into ${layers.length} colors in "${group.name}". The original is hidden under it.`, 'ok', 5000)
  }

  /**
   * Neon: a glow around the layer in its own main color, written into the paint (no game has a
   * light-emitting paint channel). On iRacing the layer also gets the Neon spec finish.
   */
  neonGlow(): void {
    const doc = this.doc
    const a = this.activeLayer
    if (!doc || !a) return
    if (a.kind === 'group' || a.kind === 'adjustment') return this.toast('Neon Glow works on a single layer.', 'info', 4000)
    if (a.effects?.outerGlow && a.effects.outerGlow.enabled !== false) {
      const { outerGlow: _, ...rest } = a.effects
      return this.setProps(a, { effects: Object.keys(rest).length ? rest : undefined }, 'Remove Neon Glow')
    }
    let col = { r: 255, g: 60, b: 200 }
    if (a.kind === 'fill') col = { r: a.color.r, g: a.color.g, b: a.color.b }
    else if (a.kind === 'pixel') {
      const rect = layerRect(a)
      if (!rect) return this.toast('The layer is empty.', 'info', 3000)
      const p = detectPalette(ctx2d(a.canvas).getImageData(rect.x - a.x, rect.y - a.y, rect.w, rect.h).data, { maxColors: 1, minShare: 0 })[0]
      if (p) col = { r: p.r, g: p.g, b: p.b }
    }
    const effects = { ...(a.effects ?? {}), outerGlow: { present: true, showInDialog: true, enabled: true, size: { units: 'Pixels' as const, value: 26 }, color: col, blendMode: 'screen' as const, opacity: 0.85 } }
    const neon = SPEC_PRESETS.find((p) => p.id === 'neon')!.rgb
    const finish = doc.game === 'iracing' && !a.role && !doc.isInRegion(a) ? ([...neon] as [number, number, number]) : a.finish
    this.setProps(a, { effects, finish }, 'Neon Glow')
  }

  /**
   * Vanta: the layer's paint goes black (a black Color Overlay, so the artwork is kept) and its
   * finish goes fully rough with no clear coat. LMU uses the region set to Matte, if there is one.
   * ACC has one finish per file, so there the paint goes black only.
   */
  vantaBlack(): void {
    const doc = this.doc
    const a = this.activeLayer
    if (!doc || !a) return
    if (a.kind === 'group' || a.kind === 'adjustment') return this.toast('Vanta Black works on a single layer.', 'info', 4000)
    const fills = (a.effects?.solidFill ?? []).filter((f) => !(f.color && 'r' in f.color && f.color.r === 0 && f.color.g === 0 && f.color.b === 0))
    const effects = { ...(a.effects ?? {}), solidFill: [{ present: true, showInDialog: true, enabled: true, color: { r: 0, g: 0, b: 0 }, blendMode: 'normal' as const, opacity: 1 }, ...fills] }
    let finish = a.finish
    let note = ''
    const canFinish = !a.role && !doc.isInRegion(a)
    if (canFinish && doc.game === 'iracing') finish = [...SPEC_PRESETS.find((p) => p.id === 'rubber')!.rgb] as [number, number, number]
    else if (canFinish && doc.game === 'lmu') {
      const i = this.regionFinishes.indexOf('matte')
      if (i >= 0) finish = [...REGION_COLORS[i].rgb] as [number, number, number]
      else note = ' No region is set to Matte, so the finish is unchanged.'
    } else if (doc.game === 'acc') note = ' ACC has one finish per file: set File finish to Matte.'
    this.setProps(a, { effects, finish }, 'Vanta Black')
    if (note) this.toast(`Paint set to black.${note}`, 'info', 6000)
  }

  /** The layer being corner pinned, if it still exists. */
  get pinLayer(): PixelLayer | null {
    const doc = this.doc
    if (!doc || this.pinLayerId == null) return null
    const l = doc.findById(this.pinLayerId)
    return l && l.kind === 'pixel' && l.source ? l : null
  }

  /** Starts corner pinning the active layer: its four corners get handles on the canvas. */
  startCornerPin(): void {
    const doc = this.doc
    const a = this.activeLayer
    if (!doc || !a) return
    this.commitTransform()
    if (this.pinLayerId != null) return this.endCornerPin()
    if (a.kind !== 'pixel') return this.toast('Corner Pin works on a logo or picture layer.', 'info', 4000)
    if (a.textData) return this.toast('Rasterize the text first (Layer > Rasterize), then corner pin it.', 'info', 5000)
    if (a.source?.decal) return this.toast('A logo wrapped on the car follows the car. Place it flat to corner pin it.', 'info', 5000)
    if (a.locked) return this.toast('The layer is locked.', 'info', 3000)
    const src = this.sourceOf(a)
    if (!src) return this.toast('The layer is empty.', 'info', 3000)
    if (!a.source) {
      const before = snapLayer(a)
      renderInto(a, src, doc)
      this.pushSnapEntry(a, before, 'Corner Pin')
    }
    this.pinLayerId = a.id
    this.toast('Drag the corners. Press Enter or pick Corner Pin again when done.', 'info', 5000)
    this.emit()
  }

  endCornerPin(): void {
    this.pinLayerId = null
    this.pinBefore = null
    this.emit()
  }

  /** The pinned corners of the pin layer in document space. */
  pinCorners(): Quad | null {
    const l = this.pinLayer
    if (!l?.source) return null
    const s = l.source
    const m = sourceMatrix(s)
    const pin = (s.pin as Quad | undefined) ?? UNPINNED
    return pin.map(([u, v]) => {
      const p = m.transformPoint(new DOMPoint(u * s.width, v * s.height))
      return [p.x, p.y]
    }) as Quad
  }

  /** Moves corner k (0 top-left, clockwise) to a document point; endPinDrag makes the drag one step. */
  dragPin(k: number, x: number, y: number): void {
    const doc = this.doc
    const l = this.pinLayer
    if (!doc || !l?.source) return
    const s = l.source
    const inv = sourceMatrix(s).inverse()
    const p = inv.transformPoint(new DOMPoint(x, y))
    const pin = ((s.pin as Quad | undefined) ?? UNPINNED).map((c) => [c[0], c[1]]) as Quad
    pin[k] = [p.x / s.width, p.y / s.height]
    if (!isConvexQuad(pin)) return
    if (!this.pinBefore) this.pinBefore = snapLayer(l)
    renderInto(l, { ...s, pin: isUnpinned(pin) ? undefined : pin }, doc)
    doc.changed('pixels', l)
  }

  endPinDrag(): void {
    const doc = this.doc
    const l = this.pinLayer
    const before = this.pinBefore
    this.pinBefore = null
    if (!doc || !l || !before) return
    this.pushSnapEntry(l, before, 'Corner Pin')
  }

  /** Takes the corner pin off the active layer. */
  resetCornerPin(): void {
    const doc = this.doc
    const a = this.activeLayer
    if (!doc || a?.kind !== 'pixel' || !a.source?.pin) return this.toast('The layer has no corner pin.', 'info', 3000)
    const before = snapLayer(a)
    renderInto(a, { ...a.source, pin: undefined }, doc)
    this.pushSnapEntry(a, before, 'Remove Corner Pin')
  }

  /** The zone moved to the selection's bounds. */
  zoneToSelection(id: string): void {
    const b = this.selection && !this.selection.inverted ? this.selection.bounds() : null
    if (!b || b.w < 1 || b.h < 1) return this.toast('No selection.', 'info', 2000)
    this.setZones(
      this.zones.map((z) => (z.id === id ? { ...z, x: b.x, y: b.y, w: b.w, h: b.h } : z)),
      'Move Zone'
    )
  }

  removeZone(id: string): void {
    this.setZones(
      this.zones.filter((z) => z.id !== id),
      'Delete Zone'
    )
  }

  pickZone(id: string | null): void {
    this.activeZoneId = id
    this.emit()
  }

  /** Selects the zone's area, as Load Selection does. */
  selectZone(id: string): void {
    const z = this.zones.find((v) => v.id === id)
    if (!z) return
    this.select({ type: 'rect', x: z.x, y: z.y, w: z.w, h: z.h }, 'replace')
  }

  setZonesPanelOpen(on: boolean): void {
    if (this.zonesPanelOpen === on) return
    this.zonesPanelOpen = on
    this.emit()
  }

  setShowZones(on: boolean): void {
    this.showZones = on
    void this.saveAppSettings({ showZones: on })
    this.emit()
  }

  /** A number in each number zone that has none, as one step. */
  fillNumberZones(): void {
    const doc = this.doc
    if (!doc) return
    const zs = this.zones.filter((z) => z.kind === 'number')
    if (!zs.length) return this.toast('No number zones.', 'info', 2000)
    const taken = [...doc.walk()]
      .map((w) => w.layer)
      .filter((l): l is PixelLayer => isNumberLayer(l) && l.visible)
      .map((l) => layerRect(l))
      .filter((r): r is Rect => !!r)
    const empty = zs.filter((z) => !taken.some((r) => zoneContains(z, r.x + r.w / 2, r.y + r.h / 2)))
    if (!empty.length) return this.toast('Every number zone has a number.', 'info', 2000)
    this.structural('Fill Number Zones', () => {
      for (const z of empty) {
        const n = this.numberAt(z.x + z.w / 2, z.y + z.h / 2)
        const layer = makePixelLayer(n.name, n.c, n.x, n.y)
        layer.textData = n.t
        doc.insertAbove(layer, this.insertionPoint())
        this.activeId = layer.id
      }
    })
    this.emit()
  }

  /** Saves the zones as the template's preset, for every file made from it. */
  async saveZonePreset(): Promise<void> {
    const doc = this.doc
    if (!doc) return
    // The key needs the template's name kept in the file.
    if (!doc.templateName) {
      doc.templateName = doc.name
      doc.dirty = true
      this.sendDirty(true)
      this.updateTitle()
    }
    const all = { ...(this.app?.zonePresets ?? {}) }
    const key = zoneKey(doc)
    if (this.zones.length) all[key] = this.zones.map((z) => ({ ...z }))
    else delete all[key]
    await this.saveAppSettings({ zonePresets: all })
    this.toast(this.zones.length ? `Zones saved for ${doc.templateName}.` : `Zones for ${doc.templateName} removed.`, 'ok', 2500)
  }

  hasZonePreset(): boolean {
    return !!this.doc && !!this.app?.zonePresets?.[zoneKey(this.doc)]?.length
  }

  loadZonePreset(): void {
    const doc = this.doc
    const p = doc ? this.app?.zonePresets?.[zoneKey(doc)] : undefined
    if (p?.length) this.setZones(p, 'Load Template Zones')
  }

  /** Writes the zones to a .json file another painter can load (a league's rules, say). */
  async exportZones(): Promise<void> {
    const doc = this.doc
    if (!doc || !this.zones.length) return
    const path = await window.api.saveDialog(`${baseName(doc.templateName ?? doc.name).replace(/\.[^.]+$/, '')} zones.json`, [{ name: 'Zones', extensions: ['json'] }])
    if (!path) return
    const data = { app: 'Liveryhaus', kind: 'zones', template: doc.templateName ?? doc.name, width: doc.width, height: doc.height, zones: this.zones }
    const ok = await window.api.writeFile(path, new TextEncoder().encode(JSON.stringify(data, null, 2)))
    this.toast(ok ? `Saved ${baseName(path)}.` : `Could not save ${baseName(path)}.`, ok ? 'ok' : 'error')
  }

  /** Loads zones from a .json file, scaled when it was made on a template of another size. */
  async importZones(): Promise<void> {
    const doc = this.doc
    if (!doc) return
    const f = await window.api.openFile('zones')
    if (f) this.loadZonesFile(f.name, f.data)
  }

  /** Zones from a zones .json file's bytes. */
  loadZonesFile(name: string, data: Uint8Array): void {
    const doc = this.doc
    if (!doc) return
    const f = { name, data }
    let zs: Zone[] = []
    let w = doc.width
    let h = doc.height
    try {
      const d = JSON.parse(new TextDecoder().decode(f.data)) as { zones?: Zone[]; width?: number; height?: number }
      if (!Array.isArray(d.zones)) throw new Error('no zones')
      zs = d.zones.filter((z) => z && typeof z.x === 'number' && typeof z.y === 'number' && typeof z.w === 'number' && typeof z.h === 'number' && z.w > 0 && z.h > 0 && ['number', 'sponsor', 'clear'].includes(z.kind))
      if (d.width && d.height) {
        w = d.width
        h = d.height
      }
    } catch {
      return this.toast(`${f.name} is not a zones file.`, 'error')
    }
    if (!zs.length) return this.toast(`${f.name} has no zones.`, 'info')
    const kx = doc.width / w
    const ky = doc.height / h
    // Only the fields zones have; the rest of the file is ignored.
    const scaled = zs.map((z) => {
      const o: Zone = { id: newZoneId(), name: String(z.name ?? 'Zone').slice(0, 40), kind: z.kind, x: z.x * kx, y: z.y * ky, w: z.w * kx, h: z.h * ky }
      if (typeof z.minHeight === 'number' && z.minHeight > 0) o.minHeight = Math.round(z.minHeight * ky * 100) / 100
      if (typeof z.minContrast === 'number' && z.minContrast > 0) o.minContrast = Math.min(21, z.minContrast)
      return o
    })
    this.setZones(scaled, 'Load Zones')
    if (!this.showZones) this.setShowZones(true)
    this.toast(`${scaled.length} zone${scaled.length > 1 ? 's' : ''} from ${f.name}.`, 'ok', 2500)
  }

  // ---------------------------------------------------------------- prompt

  /** Asks for a name in a small dialog; null when it is canceled. */
  prompt(title: string, label: string, value: string): Promise<string | null> {
    this.promptState?.resolve(null)
    // The dialog the prompt was opened from comes back after it.
    const back = this.dialog === 'prompt' ? null : this.dialog
    return new Promise((resolve) => {
      this.promptState = {
        title,
        label,
        value,
        resolve: (v) => {
          this.promptState = null
          if (this.dialog === 'prompt') this.dialog = back
          this.emit()
          resolve(v)
        }
      }
      this.dialog = 'prompt'
      this.emit()
    })
  }

  // ---------------------------------------------------------------- swatches

  /** Swatch groups kept in the app's settings, shown in every file. */
  get swatchLibrary(): SwatchGroup[] {
    const src = this.app?.swatchLibrary
    if (!this.libraryCache || this.libraryCache.src !== src) this.libraryCache = { src, groups: cleanGroups(src) }
    return this.libraryCache.groups
  }

  swatchGroups(place: SwatchPlace): SwatchGroup[] {
    return place === 'file' ? (this.doc?.swatches ?? []) : this.swatchLibrary
  }

  private putSwatchGroups(place: SwatchPlace, groups: SwatchGroup[]): void {
    const copy = groups.map((g) => ({ ...g, colors: g.colors.map((c) => ({ ...c })) }))
    if (place === 'file') {
      const doc = this.doc
      if (!doc) return
      doc.swatches = copy.length ? copy : undefined
      doc.dirty = true
      this.sendDirty(true)
      this.updateTitle()
    } else {
      if (this.app) this.app = { ...this.app, swatchLibrary: copy }
      void window.api.setSettings({ swatchLibrary: copy })
    }
    this.emit()
  }

  /** Changes a place's groups, as one step to undo. */
  private setSwatchGroups(place: SwatchPlace, next: SwatchGroup[], label: string): void {
    if (place === 'file' && !this.doc) return
    const before = this.swatchGroups(place).map((g) => ({ ...g, colors: g.colors.map((c) => ({ ...c })) }))
    const after = next.map((g) => ({ ...g, colors: g.colors.map((c) => ({ ...c })) }))
    if (this.doc) {
      this.history.push({
        label,
        bytes: 200,
        undo: () => this.putSwatchGroups(place, before),
        redo: () => this.putSwatchGroups(place, after)
      })
    }
    this.putSwatchGroups(place, after)
  }

  private editGroup(place: SwatchPlace, id: string, label: string, fn: (g: SwatchGroup) => SwatchGroup | null): void {
    const groups = this.swatchGroups(place)
    if (!groups.some((g) => g.id === id)) return
    const next: SwatchGroup[] = []
    for (const g of groups) {
      if (g.id !== id) next.push(g)
      else {
        const n = fn(g)
        if (n) next.push(n)
      }
    }
    this.setSwatchGroups(place, next, label)
  }

  /** A new group in the file (in the library with no file open); returns its id. */
  newSwatchGroup(place: SwatchPlace = 'file', name?: string, colors: Swatch[] = []): string | null {
    if (place === 'file' && !this.doc) place = 'library'
    const all = [...this.swatchGroups('file'), ...this.swatchLibrary]
    let n = name?.trim().slice(0, 60)
    if (!n) for (let i = 1; !n || all.some((g) => g.name === n); i++) n = `Group ${i}`
    const g: SwatchGroup = { id: newSwatchId(), name: n, colors }
    this.setSwatchGroups(place, [...this.swatchGroups(place), g], 'New Swatch Group')
    return g.id
  }

  addSwatch(place: SwatchPlace, id: string, hex: string, name?: string): void {
    const h = normHex(hex)
    if (!h) return
    this.editGroup(place, id, 'New Swatch', (g) => (g.colors.some((c) => c.hex === h) ? g : { ...g, colors: [...g.colors, name ? { hex: h, name } : { hex: h }] }))
  }

  removeSwatch(place: SwatchPlace, id: string, index: number): void {
    this.editGroup(place, id, 'Delete Swatch', (g) => ({ ...g, colors: g.colors.filter((_, i) => i !== index) }))
  }

  renameSwatch(place: SwatchPlace, id: string, index: number, name: string): void {
    const n = name.trim().slice(0, 60)
    this.editGroup(place, id, 'Rename Swatch', (g) => ({ ...g, colors: g.colors.map((c, i) => (i !== index ? c : n ? { ...c, name: n } : { hex: c.hex })) }))
  }

  renameSwatchGroup(place: SwatchPlace, id: string, name: string): void {
    const n = name.trim().slice(0, 60)
    if (n) this.editGroup(place, id, 'Rename Swatch Group', (g) => ({ ...g, name: n }))
  }

  deleteSwatchGroup(place: SwatchPlace, id: string): void {
    this.editGroup(place, id, 'Delete Swatch Group', () => null)
  }

  /** A copy of a group in the other place: the library from the file, the file from the library. */
  copySwatchGroup(place: SwatchPlace, id: string): void {
    const g = this.swatchGroups(place).find((v) => v.id === id)
    const to: SwatchPlace = place === 'file' ? 'library' : 'file'
    if (!g || (to === 'file' && !this.doc)) return
    this.setSwatchGroups(to, [...this.swatchGroups(to), { ...g, id: newSwatchId() }], to === 'library' ? 'Add Group to Library' : 'Add Group to File')
    this.toast(to === 'library' ? `${g.name} added to the library.` : `${g.name} added to the file.`, 'ok', 2000)
  }

  /** The active layer's colors into a group, or into a new group named after the layer. */
  addLayerColors(place: SwatchPlace, id?: string): number {
    const l = this.activeLayer
    if (!l || l.kind !== 'pixel') {
      this.toast('No pixel layer selected.', 'info', 2000)
      return 0
    }
    const colors = layerColors(l).map((hex) => ({ hex }))
    if (!colors.length) {
      this.toast(`No solid colors in "${l.name}".`, 'info', 2000)
      return 0
    }
    if (id) {
      const before = this.swatchGroups(place).find((g) => g.id === id)?.colors.length ?? 0
      this.editGroup(place, id, 'Add Layer Colors', (g) => withColors(g, colors))
      return (this.swatchGroups(place).find((g) => g.id === id)?.colors.length ?? 0) - before
    }
    this.newSwatchGroup(place, l.name.replace(/\.(svg|png|pdf|ai|jpe?g)$/i, ''), withColors({ id: '', name: '', colors: [] }, colors).colors)
    return colors.length
  }

  /** Brands from the built-in list as swatch groups, one step to undo; a brand already there gains any missing colors. */
  addBrandGroups(names: string[], place: SwatchPlace = this.doc ? 'file' : 'library'): number {
    if (place === 'file' && !this.doc) place = 'library'
    const groups = this.swatchGroups(place).map((g) => ({ ...g }))
    const added: string[] = []
    const there: string[] = []
    for (const n of names) {
      const b = brandByName(n)
      if (!b) continue
      const colors = brandSwatches(b)
      const i = groups.findIndex((g) => g.name === b.name)
      if (i < 0) groups.push({ id: newSwatchId(), name: b.name, colors, company: b.name })
      else {
        const g = withColors(groups[i], colors)
        if (g.colors.length === groups[i].colors.length) {
          there.push(b.name)
          continue
        }
        groups[i] = g
      }
      added.push(b.name)
    }
    const where = place === 'library' ? 'the library' : 'the file'
    if (!added.length) {
      if (there.length) this.toast(there.length === 1 ? `${there[0]} is already in ${where}.` : `${there.length} brands are already in ${where}.`, 'info', 2000)
      return 0
    }
    this.setSwatchGroups(place, groups, 'Add Brand Colors')
    this.toast(`${added.length === 1 ? added[0] : `${added.length} brands`} added to ${where}.`, 'ok', 2000)
    return added.length
  }

  /** Swatch groups from an .ase, .aco or .gpl file. */
  async importSwatches(): Promise<void> {
    const f = await window.api.openFile('swatches')
    if (f) this.loadSwatchFile(f.name, f.data)
  }

  loadSwatchFile(name: string, data: Uint8Array, place: SwatchPlace = this.doc ? 'file' : 'library'): number {
    let groups: SwatchGroup[]
    try {
      groups = cleanGroups(readSwatchFile(name, data)).filter((g) => g.colors.length)
    } catch {
      this.toast(`Could not open "${baseName(name)}" because it is not a swatch file.`, 'error')
      return 0
    }
    if (!groups.length) {
      this.toast(`${baseName(name)} has no colors.`, 'info')
      return 0
    }
    this.setSwatchGroups(place, [...this.swatchGroups(place), ...groups], 'Import Swatches')
    const n = groups.reduce((s, g) => s + g.colors.length, 0)
    this.toast(`${n} color${n > 1 ? 's' : ''} from ${baseName(name)}.`, 'ok', 2500)
    return groups.length
  }

  /** A group as the bytes of a .ase, .aco or .gpl file. */
  swatchFileBytes(place: SwatchPlace, id: string, ext: 'ase' | 'aco' | 'gpl'): Uint8Array | null {
    const g = this.swatchGroups(place).find((v) => v.id === id)
    return g ? swatchBytes(`x.${ext}`, g) : null
  }

  /** Saves a group as .ase, .aco or .gpl (by the extension picked). */
  async exportSwatchGroup(place: SwatchPlace, id: string): Promise<void> {
    const g = this.swatchGroups(place).find((v) => v.id === id)
    if (!g) return
    const path = await window.api.saveDialog(`${g.name.replace(/[\\/:*?"<>|]/g, '_')}.ase`, [
      { name: 'Adobe Swatch Exchange', extensions: ['ase'] },
      { name: 'Photoshop Swatches', extensions: ['aco'] },
      { name: 'GIMP and Krita Palette', extensions: ['gpl'] }
    ])
    if (!path) return
    const ok = await window.api.writeFile(path, swatchBytes(path, g))
    this.toast(ok ? `Saved ${baseName(path)}.` : `Could not save ${baseName(path)}.`, ok ? 'ok' : 'error')
  }

  // ---------------------------------------------------------------- logo and palette library

  async openLogoLibrary(company?: string): Promise<void> {
    if (company) this.libraryCompany = company
    this.dialog = 'logo-library'
    this.emit()
    await this.refreshLogos()
  }

  async refreshLogos(): Promise<LibraryLogo[]> {
    try {
      this.logoLibrary = await window.api.listLogos()
    } catch {
      this.logoLibrary = this.logoLibrary ?? []
    }
    this.emit()
    return this.logoLibrary
  }

  /** Places a saved logo in the open file, named after its company and variant. */
  async placeLibraryLogo(logo: LibraryLogo): Promise<void> {
    if (!this.doc) {
      this.toast('Open a file to place a logo in.', 'info', 2500)
      return
    }
    const name = logo.variant && logo.variant !== logo.company ? `${logo.company} ${logo.variant}` : logo.company
    await this.run(`Placing ${name}...`, async () => {
      const f = await window.api.readFile(logo.path)
      const src = await sourceFromFile(`${logo.variant}.${logo.ext}`, f.data, { pdf: { long: (w, h) => Math.ceil(this.placeScale(w, h, 'pdf') * Math.max(w, h) * 1.25) } })
      if (this.dialog === 'logo-library') this.dialog = null
      this.placeSource(src, name)
    })
  }

  /** Asks for logo files and copies them into a company's folder. */
  async importLibraryLogos(company: string): Promise<number> {
    const added = await window.api.importLogos(company)
    if (added.length) {
      this.libraryCompany = added[0].company
      await this.refreshLogos()
      this.toast(`${added.length} logo${added.length > 1 ? 's' : ''} added to ${added[0].company}.`, 'ok', 2500)
    }
    return added.length
  }

  /** The active logo layer's original file (or its pixels as PNG) saved as a variant of a company. */
  async saveLayerLogo(company: string, variant?: string): Promise<LibraryLogo | null> {
    const l = this.activeLayer
    if (!l || l.kind !== 'pixel') {
      this.toast('Select a logo layer to save.', 'info', 2500)
      return null
    }
    let data: Uint8Array
    let ext: string
    if (l.source) {
      const f = sourceFileData(l.source)
      data = f.data
      ext = extForType(f.type, l.source.fileName)
    } else {
      // The layer's own pixels, cut to what shows.
      const b = alphaBounds(l.canvas, 1)
      if (!b || b.w < 1 || b.h < 1) {
        this.toast(`"${l.name}" is empty.`, 'info', 2500)
        return null
      }
      const c = createCanvas(b.w, b.h)
      c.getContext('2d')!.drawImage(l.canvas, -b.x, -b.y)
      data = await encodeCanvas(c, 'png')
      ext = 'png'
    }
    const name = (variant ?? l.name.replace(/\.(svg|png|pdf|ai|jpe?g|webp|gif|bmp|psd)$/i, '')).trim() || 'Logo'
    try {
      const saved = await window.api.saveLogo(company, name, ext, data)
      this.libraryCompany = saved.company
      await this.refreshLogos()
      this.toast(`Saved ${saved.variant} to ${saved.company}.`, 'ok', 2500)
      return saved
    } catch (err) {
      this.toast(`Could not save the logo: ${(err as Error).message}`, 'error')
      return null
    }
  }

  async renameLibraryLogo(logo: LibraryLogo, company: string, variant: string): Promise<void> {
    const moved = await window.api.moveLogo(logo.path, company, variant)
    if (!moved) {
      this.toast('Could not move the logo.', 'error')
      return
    }
    this.libraryCompany = moved.company
    await this.refreshLogos()
  }

  async removeLibraryLogo(logo: LibraryLogo): Promise<void> {
    if (await window.api.removeLogo(logo.path)) {
      await this.refreshLogos()
      this.toast(`${logo.variant} moved to the trash.`, 'ok', 2500)
    }
  }

  /** Renames a company: its logo folder and the palettes tied to it. */
  async renameLibraryCompany(from: string, to: string): Promise<void> {
    const name = to.trim().slice(0, 80)
    if (!name || name === from) return
    await window.api.renameLogoCompany(from, name)
    const groups = this.swatchLibrary
    if (groups.some((g) => g.company === from)) this.setSwatchGroups('library', groups.map((g) => (g.company === from ? { ...g, company: name } : g)), 'Rename Company')
    this.libraryCompany = name
    await this.refreshLogos()
  }

  /** A logo pack (.zip or folder): its logos copied into the library, its palette files added as palettes. */
  async importLogoPack(folder = false): Promise<void> {
    const res = await window.api.importLogoPack(folder)
    if (!res) return
    let palettes = 0
    const add: SwatchGroup[] = []
    for (const p of res.palettes) {
      try {
        const groups = cleanGroups(readSwatchFile(p.file, p.data)).filter((g) => g.colors.length)
        for (const g of groups) {
          const name = groups.length === 1 ? p.name : g.name
          if (this.swatchLibrary.some((h) => h.company === p.company && h.name === name)) continue
          add.push({ ...g, name, company: p.company })
          palettes++
        }
      } catch {
        /* not a palette */
      }
    }
    if (add.length) this.setSwatchGroups('library', [...this.swatchLibrary, ...add], 'Import Logo Pack')
    if (res.companies.length === 1) this.libraryCompany = res.companies[0]
    await this.refreshLogos()
    const parts = [`${res.logos} logo${res.logos === 1 ? '' : 's'}`]
    if (palettes) parts.push(`${palettes} palette${palettes === 1 ? '' : 's'}`)
    const tail = res.skipped ? ` ${res.skipped} already in the library.` : ''
    if (!res.logos && !palettes && !res.skipped) this.toast('No logos or palettes found. A pack has a folder per company with the logo files in it.', 'info', 5000)
    else if (!res.logos && !palettes) this.toast(`Nothing new: the ${res.skipped} logo${res.skipped === 1 ? ' is' : 's are'} already in the library.`, 'info', 3000)
    else this.toast(`Added ${parts.join(' and ')} for ${res.companies.length} compan${res.companies.length === 1 ? 'y' : 'ies'}.${tail}`, 'ok', 4000)
  }

  /**
   * Asset packs (.zip parts or folders): car models, blank templates, stock liveries, ACC files,
   * templates, logos and palettes, each installed where the app looks for it.
   */
  async importAssetPacks(paths?: string[]): Promise<void> {
    if (this.packProgress) return void window.api.cancelAssetPackImport()
    let res: AssetPackResult | null
    try {
      res = await window.api.importAssetPacks(paths)
    } catch (err) {
      this.packProgress = null
      this.toast(`Could not import the pack: ${String((err as Error)?.message ?? err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`, 'error', 8000)
      return
    }
    this.packProgress = null
    if (!res) return this.emit()
    // Palette files, and company palettes not already the same as the company's built-in colors.
    const add: SwatchGroup[] = []
    const have = (company: string, name: string): boolean =>
      this.swatchLibrary.some((h) => h.company === company && h.name === name) || add.some((h) => h.company === company && h.name === name)
    for (const p of res.palettes) {
      try {
        const groups = cleanGroups(readSwatchFile(p.file, p.data)).filter((g) => g.colors.length)
        for (const g of groups) {
          const name = groups.length === 1 ? p.name : g.name
          if (!have(p.company, name)) add.push({ ...g, name, company: p.company })
        }
      } catch {
        /* not a palette */
      }
    }
    const key = (hexes: string[]): string => hexes.map((h) => h.toUpperCase()).sort().join(',')
    for (const c of res.companyPalettes) {
      const brand = brandByName(c.company)
      if (brand && key(brand.colors.map((x) => x.hex)) === key(c.colors.map((x) => x.hex))) continue
      if (have(c.company, c.company)) continue
      add.push({ id: newSwatchId(), name: c.company, company: c.company, colors: c.colors.map((x) => ({ hex: x.hex.toLowerCase(), ...(x.name ? { name: x.name } : {}) })) })
    }
    if (add.length) this.setSwatchGroups('library', [...this.swatchLibrary, ...add], 'Import Asset Packs')
    this.fleet = await window.api.fleet()
    await this.refreshLogos()
    this.assetsVersion++
    this.emit()
    const n = (k: number, one: string, many: string): string => `${k} ${k === 1 ? one : many}`
    const parts: string[] = []
    if (res.models) parts.push(n(res.models, 'car model', 'car models'))
    if (res.templates) parts.push(n(res.templates, 'LMU template', 'LMU templates'))
    if (res.stock) parts.push(n(res.stock, 'stock livery', 'stock liveries'))
    if (res.acc) parts.push(n(res.acc, 'ACC file', 'ACC files'))
    if (res.library) parts.push(n(res.library, 'template for your library', 'templates for your library'))
    if (res.logos) parts.push(n(res.logos, 'logo', 'logos'))
    if (add.length) parts.push(n(add.length, 'palette', 'palettes'))
    const notes: string[] = []
    if (res.already) notes.push(`${res.already} already in the app`)
    const miss = [
      res.missing.models ? n(res.missing.models, 'car model', 'car models') : '',
      res.missing.templates ? n(res.missing.templates, 'template', 'templates') : '',
      res.missing.stock ? n(res.missing.stock, 'stock livery', 'stock liveries') : ''
    ].filter(Boolean)
    if (miss.length) notes.push(`${miss.join(', ')} still to come from the other parts`)
    if (res.bad.length) notes.push(`${n(res.bad.length, 'file', 'files')} did not match ${res.bad.length === 1 ? 'its' : 'their'} list and ${res.bad.length === 1 ? 'was' : 'were'} left out (${res.bad.slice(0, 3).map((b) => b.split('/').pop()).join(', ')}${res.bad.length > 3 ? ', ...' : ''})`)
    const tail = notes.length ? ` ${notes.join('. ')}.` : ''
    if (res.cancelled) this.toast(`Import stopped.${parts.length ? ` Added ${parts.join(', ')}.` : ''}`, 'info', 8000)
    else if (parts.length) this.toast(`Added ${parts.join(', ')}.${tail}`, res.bad.length ? 'error' : 'ok', 12000)
    else if (res.already) this.toast(`Nothing new.${tail}`, 'info', 8000)
    else this.toast('Nothing in that pack is something the app uses: car models, templates, stock liveries, ACC files, logos or palettes.', 'error', 9000)
  }

  /** Swatch files (.ase, .aco, .gpl) as palettes of a company, in the library. */
  async importCompanyPalette(company: string): Promise<void> {
    const f = await window.api.openFile('swatches')
    if (!f) return
    let groups: SwatchGroup[]
    try {
      groups = cleanGroups(readSwatchFile(f.name, f.data)).filter((g) => g.colors.length)
    } catch {
      this.toast(`Could not open "${baseName(f.name)}" because it is not a swatch file.`, 'error')
      return
    }
    if (!groups.length) {
      this.toast(`${baseName(f.name)} has no colors.`, 'info')
      return
    }
    const stem = baseName(f.name).replace(/\.[^.]+$/, '')
    this.setSwatchGroups('library', [...this.swatchLibrary, ...groups.map((g) => ({ ...g, name: groups.length === 1 ? stem : g.name, company }))], 'Import Palette')
    this.toast(`Palette added to ${company}.`, 'ok', 2500)
  }

  /** A new palette for a company, in the library; returns its id. */
  saveCompanyPalette(company: string, colors: Swatch[], name?: string): string | null {
    if (!colors.length) return null
    const taken = this.swatchLibrary.filter((g) => g.company === company).map((g) => g.name)
    let n = name?.trim().slice(0, 60) || company
    for (let i = 2; taken.includes(n); i++) n = `${name?.trim() || company} ${i}`
    const g: SwatchGroup = { id: newSwatchId(), name: n, colors, company }
    this.setSwatchGroups('library', [...this.swatchLibrary, g], 'Save Palette')
    this.toast(`Saved the palette ${n}.`, 'ok', 2000)
    return g.id
  }

  /** The palette's company, or none. */
  setPaletteCompany(id: string, company: string | null): void {
    this.editGroup('library', id, 'Set Palette Company', (g) => {
      const { company: _old, ...rest } = g
      return company ? { ...rest, company } : rest
    })
  }

  /** The colors of a saved logo: an SVG's own values, other files from their pixels. */
  async libraryLogoColors(logo: LibraryLogo): Promise<string[]> {
    const f = await window.api.readFile(logo.path)
    const src = await sourceFromFile(`${logo.variant}.${logo.ext}`, f.data, { pdf: { long: () => 1024 } })
    if (src.kind === 'svg' && src.svg) {
      const cs = svgColors(src.svg)
      if (cs.length) return cs.slice(0, 24)
    }
    let c = src.image as HTMLCanvasElement
    if (!(c instanceof HTMLCanvasElement)) {
      c = createCanvas(src.image.width, src.image.height)
      c.getContext('2d')!.drawImage(src.image, 0, 0)
    }
    return imageColors(c)
  }

  /** A saved logo's colors as a new palette of its company. */
  async paletteFromLibraryLogo(logo: LibraryLogo): Promise<void> {
    try {
      const colors = (await this.libraryLogoColors(logo)).map((hex) => ({ hex }))
      if (!colors.length) {
        this.toast(`No solid colors in ${logo.variant}.`, 'info', 2500)
        return
      }
      this.saveCompanyPalette(logo.company, colors, `${logo.company} ${logo.variant}`)
    } catch (err) {
      this.toast(`Could not read ${logo.variant}: ${(err as Error).message}`, 'error')
    }
  }

  /** A library palette copied into the open file. */
  addPaletteToFile(g: SwatchGroup): void {
    if (!this.doc) return
    this.setSwatchGroups('file', [...this.swatchGroups('file'), { ...g, id: newSwatchId() }], 'Add Group to File')
    this.toast(`${g.name} added to the file.`, 'ok', 2000)
  }

  /** The paint under a layer: everything below it in the stack, without it or anything above. */
  private paintBelow(layer: Layer): HTMLCanvasElement {
    const doc = this.doc!
    // walk() goes from the top: the layer and everything before it but its own groups is hidden.
    const order = [...doc.walk()].map((w) => w.layer)
    const i = order.indexOf(layer)
    const own = new Set<Layer>()
    for (let p = doc.parentOf(layer); p && p !== doc.root; p = doc.parentOf(p)) own.add(p)
    const hidden = order.slice(0, i + 1).filter((l) => l.visible && !own.has(l))
    for (const l of hidden) l.visible = false
    const c = createCanvas(doc.width, doc.height)
    try {
      this.compositor!.renderLivery(c)
    } finally {
      for (const l of hidden) l.visible = true
    }
    return c
  }

  /** A number layer's digit height in the document, and the contrast the digits have. */
  measureNumber(l: PixelLayer): NumberMeasure | null {
    const t = l.textData
    if (!t) return null
    const sample = this.sampleNumber(t.text)
    const ink = alphaBounds(renderText({ ...t, text: sample, outlines: undefined, shadow: undefined, panel: undefined }))
    if (!ink) return null
    const m = l.source ? sourceMatrix(l.source) : null
    const digits = ink.h * (m ? Math.hypot(m.c, m.d) : 1)
    const outline = t.outlines?.find((o) => o.width > 0)
    if (outline) return { digits, contrast: contrast(parseColor(t.color), parseColor(outline.color)), against: 'outline' }
    if (t.panel) return { digits, contrast: contrast(parseColor(t.color), parseColor(t.panel.color)), against: 'outline' }
    const below = this.paintBelow(l)
    const { x, y } = l
    const w = l.canvas.width
    const h = l.canvas.height
    const bd = ctx2d(below, true).getImageData(x, y, w, h).data
    const cd = ctx2d(l.canvas, true).getImageData(0, 0, w, h).data
    return { digits, contrast: contrastWithPaint(t.color, bd, cd), against: 'paint' }
  }

  /** The zones' rules against the file, for the export window and the Zones panel. */
  zoneChecks(): ExportCheck[] {
    const doc = this.doc
    if (!doc || !this.zones.length) return []
    return zoneChecks(doc, this.zones, (l) => this.measureNumber(l), (l) => this.isTemplatePart(l))
  }

  /** The race numbers made together with this one (itself included), or just itself. */
  linkedNumbers(layer: PixelLayer): PixelLayer[] {
    const link = layer.textData?.link
    const doc = this.doc
    if (!link || !doc) return [layer]
    const out: PixelLayer[] = []
    for (const { layer: l } of doc.walk()) if (l.kind === 'pixel' && l.textData?.link === link) out.push(l)
    return out.includes(layer) ? out : [layer, ...out]
  }

  /** Changes a text layer's type; a linked race number changes all the numbers it is linked with. */
  setText(layer: PixelLayer, patch: Partial<TextData>): void {
    if (!layer.textData) return
    const doc = this.doc!
    const layers = this.linkedNumbers(layer).filter((l) => l.textData)
    const snap = (l: PixelLayer): Record<string, unknown> => ({ canvas: l.canvas, x: l.x, y: l.y, textData: l.textData, name: l.name, source: l.source })
    const before = layers.map(snap)
    for (const l of layers) {
      const t = { ...l.textData!, ...patch }
      setLayerText(l, t, doc)
      if (patch.text !== undefined) {
        const name = t.number ? `#${t.text.trim() || '?'}` : t.text.split('\n')[0] || 'Text'
        // A linked number keeps the spot in its name ("#27 Left Door").
        const spot = t.link ? / [A-Z][A-Za-z]*( [A-Z][A-Za-z]*)*$/.exec(l.name.replace(/^#\S*/, ''))?.[0] ?? '' : ''
        l.name = `${name}${spot}`.slice(0, 40)
      }
    }
    const after = layers.map(snap)
    const now = performance.now()
    const c = this.propCoalesce
    if (c && c.layer === layer && c.label === 'Edit Type' && now - c.time < 1500 && this.history.undoLabel === 'Edit Type') {
      ;(c.entry.after as unknown as { list: Record<string, unknown>[] }).list = after
      c.time = now
    } else {
      const state = { list: after }
      const entry = {
        label: 'Edit Type',
        bytes: after.reduce((n, a) => n + (a.canvas as HTMLCanvasElement).width * (a.canvas as HTMLCanvasElement).height * 4, 0),
        after: state as unknown as Record<string, unknown>,
        undo: () => {
          layers.forEach((l, i) => {
            Object.assign(l, before[i])
            doc.changed('pixels', l)
          })
        },
        redo: () => {
          layers.forEach((l, i) => {
            Object.assign(l, state.list[i])
            doc.changed('pixels', l)
          })
        }
      }
      this.history.push(entry)
      this.propCoalesce = { layer, label: 'Edit Type', time: now, before: {}, entry }
    }
    for (const l of layers) doc.changed('pixels', l)
    if (layers.length > 1) this.emit()
  }

  // ---------------------------------------------------------------- move and transform

  /** Moves a layer (and everything in a group) by whole pixels, live. */
  nudge(layer: Layer, dx: number, dy: number): void {
    const visit = (l: Layer): void => keepContentRect(l, () => move(l))
    const move = (l: Layer): void => {
      if (l.kind === 'pixel' && l.source?.decal && this.canProject(l.source)) {
        // Wrapped on the car: projected again at the new place.
        renderInto(l, { ...l.source, xf: { ...l.source.xf, tx: l.source.xf.tx + dx, ty: l.source.xf.ty + dy } }, this.doc!)
      } else if (l.kind === 'pixel') {
        l.x += dx
        l.y += dy
        // The original moves with the pixels; a new object, so undo steps keep the old one.
        if (l.source) {
          const decal = l.source.decal ? { ...l.source.decal, stale: true } : undefined
          l.source = { ...l.source, xf: { ...l.source.xf, tx: l.source.xf.tx + dx, ty: l.source.xf.ty + dy }, ...(decal ? { decal } : {}) }
        }
      }
      if (l.mask) {
        l.mask.x += dx
        l.mask.y += dy
      }
      if (l.kind === 'group') l.children.forEach(visit)
      this.doc?.changed('pixels', l, true)
    }
    visit(layer)
  }

  private lastNudge: { layer: Layer; entry: HistoryEntry; d: { x: number; y: number }; time: number } | null = null

  /** Records a move already made. Arrow-key nudges in a row on one layer are one step. */
  moveWithHistory(layer: Layer, dx: number, dy: number, label = 'Move'): void {
    if (!dx && !dy) return
    this.refreshClipped(layer)
    const now = performance.now()
    const ln = this.lastNudge
    if (label === 'Nudge' && ln && ln.layer === layer && now - ln.time < 1500 && this.history.undoLabel === 'Nudge' && this.history.top === ln.entry) {
      ln.d.x += dx
      ln.d.y += dy
      ln.time = now
      return
    }
    const d = { x: dx, y: dy }
    const entry: HistoryEntry = {
      label,
      bytes: 100,
      undo: () => {
        this.nudge(layer, -d.x, -d.y)
        this.refreshClipped(layer)
      },
      redo: () => {
        this.nudge(layer, d.x, d.y)
        this.refreshClipped(layer)
      }
    }
    this.history.push(entry)
    this.lastNudge = label === 'Nudge' ? { layer, entry, d, time: now } : null
  }

  /** Lines a layer up with the selection's bounds, or the canvas when nothing is selected. */
  alignLayer(edge: 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom'): void {
    const doc = this.doc
    const a = this.activeLayer
    if (!doc || !a) return
    if (a.locked) return this.toast(`"${a.name}" is locked.`, 'error')
    if (this.transform) {
      const t = this.transform
      const r = this.alignTarget()
      const cs = t.corners()
      const b = { x: Math.min(...cs.map((c) => c[0])), y: Math.min(...cs.map((c) => c[1])) }
      const bw = Math.max(...cs.map((c) => c[0])) - b.x
      const bh = Math.max(...cs.map((c) => c[1])) - b.y
      const [dx, dy] = alignDelta(edge, { ...b, w: bw, h: bh }, r)
      t.xf.tx += dx
      t.xf.ty += dy
      this.updateTransform()
      this.emit()
      return
    }
    const box = layerBox(a, doc)
    if (!box) return this.toast('The layer is empty.', 'error')
    const [dx, dy] = alignDelta(edge, box.rect, this.alignTarget())
    if (!dx && !dy) return
    this.nudge(a, dx, dy)
    this.moveWithHistory(a, dx, dy, 'Align')
    this.emit()
  }

  private alignTarget(): { x: number; y: number; w: number; h: number } {
    const doc = this.doc!
    const b = this.selection && !this.selection.inverted ? this.selection.bounds() : null
    return b && b.w > 0 && b.h > 0 ? b : { x: 0, y: 0, w: doc.width, h: doc.height }
  }

  /** The move tool's auto-select: makes the layer under a point active. Returns it, or null. */
  pickAt(x: number, y: number, mode: 'layer' | 'group'): Layer | null {
    const doc = this.doc
    if (!doc) return null
    const l = pickLayerAt(doc, x, y, { region: this.regionView, group: mode === 'group' })
    if (l && l.id !== this.activeId) this.selectLayer(l.id)
    return l
  }

  setMoveOptions(patch: Partial<Pick<AppSettings, 'autoSelect' | 'showTransformControls' | 'smartGuides' | 'pixelGrid'>>): void {
    Object.assign(this, patch)
    for (const fn of this.compositeListeners) fn()
    this.emit()
    void window.api.setSettings(patch)
  }

  /** Renders again the layers whose last render was cut short at the document's margin. */
  refreshClipped(layer: Layer): void {
    const doc = this.doc
    if (!doc) return
    const visit = (l: Layer): void => {
      if (l.kind === 'pixel' && l.source?.clipped) {
        renderInto(l, l.source, doc)
        doc.changed('pixels', l)
      }
      if (l.kind === 'group') l.children.forEach(visit)
    }
    visit(layer)
  }

  beginTransform(): boolean {
    const doc = this.doc
    const a = this.activeLayer
    if (!doc || !a) return false
    if (this.transform) return true
    if (this.pinLayerId != null) this.endCornerPin()
    if (a.kind !== 'pixel') {
      this.toast('Free Transform works on pixel and text layers.', 'error')
      return false
    }
    if (a.locked) {
      this.toast(`"${a.name}" is locked.`, 'error')
      return false
    }
    const t = new TransformSession(doc, a)
    if (t.empty) {
      this.toast('The layer is empty.', 'error')
      return false
    }
    this.transform = t
    this.tool = 'move'
    this.emit()
    return true
  }

  updateTransform(): void {
    const t = this.transform
    if (!t) return
    this.interacting = true
    const before = this.layerArea(t.layer)
    t.preview()
    const after = this.layerArea(t.layer)
    // Only where the layer was and is now is drawn again.
    const area = before && after ? this.paintArea(t.layer, unionRect([before, after])!) : null
    this.doc?.changed('pixels', t.layer, true, area)
  }

  /** Where a pixel layer's pixels are in the document, or null for any other layer. */
  private layerArea(l: Layer): Rect | null {
    return l.kind === 'pixel' ? { x: l.x, y: l.y, w: l.canvas.width, h: l.canvas.height } : null
  }

  commitTransform(): void {
    const t = this.transform
    if (!t) return
    this.transform = null
    this.interacting = false
    let e = t.commit(() => this.doc?.changed('pixels', t.layer))
    const linked = e ? this.syncLinkedLogos(t.layer, t.orig.source) : []
    if (e && linked.length) {
      const doc = this.doc!
      const own = e
      e = { label: own.label, bytes: own.bytes + linkedBytes(linked), undo: () => (own.undo(), undoLinked(linked, doc)), redo: () => (own.redo(), redoLinked(linked, doc)) }
    }
    if (e) this.history.push(e)
    this.doc?.changed('pixels', t.layer)
    this.emit()
  }

  cancelTransform(): void {
    const t = this.transform
    if (!t) return
    this.transform = null
    this.interacting = false
    t.cancel()
    this.doc?.changed('pixels', t.layer)
    this.emit()
  }

  // ---------------------------------------------------------------- logos

  /** The active layer when it is a placed logo. */
  get activeLogo(): PixelLayer | null {
    const a = this.activeLayer
    return a?.kind === 'pixel' && a.source?.placed ? a : null
  }

  /** Scale, angle and skew of a logo or transformed layer, for the panel. */
  describeSource(l: PixelLayer): string {
    return l.source ? describeXf(l.source) : ''
  }

  /** Gives a layer a new original (or none), rendered at once, as one undo step. */
  private setLayerSource(layer: PixelLayer, src: LayerSource | undefined, label: string): void {
    const doc = this.doc
    if (!doc) return
    this.commitTransform()
    const before = snapLayer(layer)
    if (src) renderInto(layer, src, doc)
    else layer.source = undefined
    this.pushSnapEntry(layer, before, label)
  }

  private pushSnapEntry(layer: PixelLayer, before: LayerSnap, label: string): void {
    const doc = this.doc!
    const after = snapLayer(layer)
    const linked = this.syncLinkedLogos(layer, before.source, true)
    this.history.push({
      label,
      bytes: after.canvas.width * after.canvas.height * 4 + linkedBytes(linked),
      undo: () => {
        applySnap(layer, before)
        doc.changed('pixels', layer)
        undoLinked(linked, doc)
      },
      redo: () => {
        applySnap(layer, after)
        doc.changed('pixels', layer)
        redoLinked(linked, doc)
      }
    })
    doc.changed('pixels', layer)
    this.emit()
  }

  // ---------------------------------------------------------------- linked logos

  /** The logos linked with this one, itself first; just itself when it is not linked. */
  linkedLogos(layer: PixelLayer): PixelLayer[] {
    const link = layer.logoLink
    const doc = this.doc
    if (!link || !doc) return [layer]
    const out: PixelLayer[] = [layer]
    for (const { layer: l } of doc.walk()) if (l !== layer && l.kind === 'pixel' && l.logoLink === link && l.source?.placed) out.push(l)
    return out
  }

  /**
   * After a linked logo's file or size changed (from `before`), the same change made to the
   * other copies: the new file and the box scaled by the same share, each copy keeping its own
   * place, angle, flip and wrap. Locked copies are left as they are. Returns the copies changed.
   */
  private syncLinkedLogos(layer: PixelLayer, before: LayerSource | undefined, tell = false): LinkedChange[] {
    const doc = this.doc
    const after = layer.source
    if (!doc || !layer.logoLink || !before || !after || before === after || !after.placed) return []
    const file = fileChanged(before, after)
    // One embedded file for the whole set when saved as a PSD.
    if (file && !after.uid) after.uid = newLogoLinkId()
    const out: LinkedChange[] = []
    let locked = 0
    for (const l of this.linkedLogos(layer)) {
      if (l === layer || !l.source) continue
      const next = linkedCopySource(before, after, l.source)
      if (!next) continue
      if (l.locked) {
        locked++
        continue
      }
      const b = snapLayer(l)
      renderInto(l, next, doc)
      out.push({ layer: l, before: b, after: snapLayer(l) })
      doc.changed('pixels', l)
    }
    if (tell && file && (out.length || locked)) {
      const n = out.length
      this.toast(`${n ? `Changed ${n} linked cop${n === 1 ? 'y' : 'ies'} too.` : ''}${locked ? ` ${locked} locked cop${locked === 1 ? 'y' : 'ies'} kept ${locked === 1 ? 'its' : 'their'} logo.` : ''} Unlink a copy in the Layers panel to change it alone.`.trim(), 'info', 5000)
    }
    return out
  }

  /** Takes a logo out of its linked set, so changes to it stay with it. */
  unlinkLogo(layer: PixelLayer | null = this.activeLogo): void {
    if (!layer?.logoLink) return
    const n = this.linkedLogos(layer).length
    this.setProps(layer, { logoLink: undefined } as Partial<Layer>, 'Unlink Logo')
    // The last one left in a set is unlinked too.
    if (n === 2) {
      const doc = this.doc
      for (const { layer: l } of doc?.walk() ?? []) if (l !== layer && l.kind === 'pixel' && l.logoLink && !this.linkedLogos(l).slice(1).length) l.logoLink = undefined
    }
    this.emit()
  }

  /**
   * Layer > Logo > Link Copies of This Logo: every placed logo in the file showing the same
   * file as the active one (the same smart object, SVG or picture) joins its linked set.
   */
  linkMatchingLogos(layer: PixelLayer | null = this.activeLogo): number {
    const doc = this.doc
    if (!doc || !layer?.source?.placed) {
      this.toast('Select a placed logo to link its copies.', 'error')
      return 0
    }
    const src = layer.source
    const matches: PixelLayer[] = []
    for (const { layer: l } of doc.walk()) if (l !== layer && l.kind === 'pixel' && l.source && !l.role && sameLogoFile(src, l.source)) matches.push(l)
    const link = layer.logoLink ?? newLogoLinkId()
    const joining = matches.filter((l) => l.logoLink !== link)
    if (!joining.length) {
      this.toast(matches.length ? 'Its copies are already linked.' : 'No other layer in the file uses this logo\'s file.', 'info')
      return 0
    }
    const all = [layer, ...joining]
    const before = all.map((l) => l.logoLink)
    const apply = (v: (string | undefined)[]): void => all.forEach((l, i) => (l.logoLink = v[i]))
    const after = all.map(() => link)
    apply(after)
    this.history.push({ label: 'Link Logo Copies', bytes: 100, undo: () => (apply(before), this.emit()), redo: () => (apply(after), this.emit()) })
    doc.dirty = true
    void window.api.setDirty(true)
    this.toast(`Linked ${all.length} copies of this logo. Swap, recolor or resize one and the others follow.`, 'ok')
    this.emit()
    return all.length
  }

  /** Swaps a logo's file for another, fitted into the same box (same center, turn and skew). */
  async replaceLogoContents(): Promise<void> {
    const l = this.activeLayer
    if (!this.doc || l?.kind !== 'pixel') return this.toast('Select a logo or pixel layer to replace.', 'error')
    const f = await window.api.openFile('image')
    if (!f) return
    await this.run('Replacing contents...', async () => {
      const fileName = f.path.split(/[\\/]/).pop() || f.path
      const old = l.source
      const box = old ? { w: Math.abs(old.xf.sx) * old.width, h: Math.abs(old.xf.sy) * old.height } : (this.contentBounds(l) ?? { w: l.canvas.width, h: l.canvas.height })
      const next = await sourceFromFile(fileName, f.data, { pdf: { long: (w, h) => Math.ceil(Math.min(box.w / w, box.h / h) * Math.max(w, h) * 1.25) } })
      let xf: LayerSource['xf']
      if (old) {
        const bw = Math.abs(old.xf.sx) * old.width
        const bh = Math.abs(old.xf.sy) * old.height
        const k = Math.min(bw / next.width, bh / next.height)
        xf = { ...old.xf, sx: (old.xf.sx < 0 ? -1 : 1) * k, sy: (old.xf.sy < 0 ? -1 : 1) * k }
      } else {
        const b = this.contentBounds(l) ?? { x: l.x, y: l.y, w: l.canvas.width, h: l.canvas.height }
        const k = Math.min(b.w / next.width, b.h / next.height)
        xf = { tx: b.x + b.w / 2, ty: b.y + b.h / 2, sx: k, sy: k, rot: 0, skew: 0 }
      }
      let decal = old?.decal
      if (old && decal) {
        // Same box on the car, sized as the new file's box is to the old one.
        const kw = (Math.abs(xf.sx) * next.width) / (Math.abs(old.xf.sx) * old.width)
        const kh = (Math.abs(xf.sy) * next.height) / (Math.abs(old.xf.sy) * old.height)
        decal = { ...decal, width: decal.width * kw, height: decal.height * kh, xf }
      }
      this.setLayerSource(l, { ...next, xf, decal }, 'Replace Contents')
    })
  }

  /** Back to the logo's own size, unturned and unskewed, about its center. */
  resetLogoTransform(): void {
    const l = this.activeLayer
    if (l?.kind !== 'pixel' || !l.source) return
    const s = l.source
    let xf = { ...s.xf, sx: 1, sy: 1, rot: 0, skew: 0 }
    xf = { ...xf, tx: Math.round(xf.tx - s.width / 2) + s.width / 2, ty: Math.round(xf.ty - s.height / 2) + s.height / 2 }
    this.setLayerSource(l, { ...s, xf }, 'Reset Transform')
  }

  private recolor: { layer: PixelLayer; before: LayerSnap; source: LayerSource; seq: number; colors: string[] } | null = null

  /** The colors of the logo whose colors are being edited. */
  get recolorColors(): string[] {
    return this.recolor?.colors ?? []
  }

  /** Opens the SVG color editor for the active logo; returns its colors, most used first. */
  beginRecolor(): string[] | null {
    const l = this.activeLayer
    if (l?.kind !== 'pixel' || l.source?.kind !== 'svg' || !l.source.svg) {
      this.toast('Select an SVG logo to change its colors.', 'error')
      return null
    }
    this.commitTransform()
    const colors = svgColors(l.source.svg)
    this.recolor = { layer: l, before: snapLayer(l), source: l.source, seq: 0, colors }
    return colors
  }

  /** Shows the logo with colors swapped (old #rrggbb to new). */
  async previewRecolor(map: Record<string, string>): Promise<void> {
    const r = this.recolor
    const doc = this.doc
    if (!r || !doc) return
    const seq = ++r.seq
    const changed = Object.entries(map).filter(([a, b]) => a !== b.toLowerCase())
    const src = changed.length
      ? { ...(await svgSource(recolorSvg(r.source.svg!, Object.fromEntries(changed)), r.source.fileName ?? 'logo.svg', r.source.xf)), uid: undefined, decal: r.source.decal }
      : r.source
    if (seq !== r.seq || this.recolor !== r) return
    renderInto(r.layer, src, doc)
    doc.changed('pixels', r.layer)
  }

  endRecolor(apply: boolean): void {
    const r = this.recolor
    this.recolor = null
    if (!r) return
    if (apply && r.layer.source !== r.source) this.pushSnapEntry(r.layer, r.before, 'Logo Colors')
    else {
      applySnap(r.layer, r.before)
      this.doc?.changed('pixels', r.layer)
    }
    this.emit()
  }

  // ---------------------------------------------------------------- sharpen logo

  /** The open Sharpen Logo dialog: the layer, how it was, and the picture being traced. */
  private sharpen: {
    layer: PixelLayer
    before: LayerSnap
    source: LayerSource | undefined
    pixels: ImageData
    xf: XForm
    fileName: string
    seq: number
    result: TraceResult | null
  } | null = null

  /** The picture the open Sharpen Logo dialog traces, as a canvas for the before view. */
  get sharpenPicture(): HTMLCanvasElement | null {
    const s = this.sharpen
    if (!s) return null
    const c = createCanvas(s.pixels.width, s.pixels.height)
    ctx2d(c).putImageData(s.pixels, 0, 0)
    return c
  }

  /**
   * Layer > Logo > Sharpen Logo: a picture logo (or a plain pixel layer) is traced into an SVG
   * of clean shapes in its own colors, background left out. The layer keeps its place, size,
   * turn, corner pin and wrap on the car.
   */
  beginSharpen(): boolean {
    const l = this.activeLayer
    const doc = this.doc
    if (!doc || l?.kind !== 'pixel') {
      this.toast('Select a logo layer to sharpen.', 'error')
      return false
    }
    if (l.textData) {
      this.toast('Text layers are drawn from the font and are already sharp.', 'error')
      return false
    }
    if (l.source && l.source.kind !== 'raster') {
      this.toast(`This logo is already a ${l.source.kind === 'svg' ? 'SVG' : 'PDF'}, made of shapes.`, 'error')
      return false
    }
    this.commitTransform()
    let pixels: ImageData
    let xf: XForm
    if (l.source) {
      const src = l.source
      const c = createCanvas(src.width, src.height)
      ctx2d(c).drawImage(src.image, 0, 0, src.width, src.height)
      pixels = ctx2d(c).getImageData(0, 0, src.width, src.height)
      xf = src.xf
    } else {
      const b = this.contentBounds(l)
      if (!b) {
        this.toast('This layer is empty.', 'error')
        return false
      }
      pixels = ctx2d(l.canvas).getImageData(b.x - l.x, b.y - l.y, b.w, b.h)
      xf = { tx: b.x + b.w / 2, ty: b.y + b.h / 2, sx: 1, sy: 1, rot: 0, skew: 0 }
    }
    if (pixels.width * pixels.height > 2400 * 2400) {
      this.toast('This picture is large and should already be sharp. Sharpen Logo is for small or blurry logos.', 'error', 6000)
      return false
    }
    const base = (l.source?.fileName ?? l.name).replace(/\.[a-z0-9]+$/i, '')
    this.sharpen = { layer: l, before: snapLayer(l), source: l.source, pixels, xf, fileName: `${base} (sharpened).svg`, seq: 0, result: null }
    return true
  }

  /** Traces with these settings and shows the result on the layer. Returns what was found. */
  async previewSharpen(opts: TraceOptions): Promise<TraceResult | null> {
    const s = this.sharpen
    const doc = this.doc
    if (!s || !doc) return null
    const seq = ++s.seq
    const r = traceLogo(s.pixels.data, s.pixels.width, s.pixels.height, opts)
    if (!r.outlines) {
      if (seq === s.seq) {
        applySnap(s.layer, s.before)
        doc.changed('pixels', s.layer)
        s.result = r
      }
      return r
    }
    const src = await svgSource(r.svg, s.fileName, s.xf)
    if (seq !== s.seq || this.sharpen !== s) return r
    renderInto(s.layer, { ...src, decal: s.source?.decal, pin: s.source?.pin }, doc)
    doc.changed('pixels', s.layer)
    s.result = r
    return r
  }

  endSharpen(apply: boolean): void {
    const s = this.sharpen
    this.sharpen = null
    if (!s) return
    if (apply && s.result?.outlines && s.layer.source !== s.source) {
      if (!s.source) s.layer.name = s.layer.name.endsWith('(sharpened)') ? s.layer.name : `${s.layer.name} (sharpened)`
      this.pushSnapEntry(s.layer, s.before, 'Sharpen Logo')
    } else {
      applySnap(s.layer, s.before)
      this.doc?.changed('pixels', s.layer)
    }
    this.emit()
  }

  // ---------------------------------------------------------------- livery colors

  private liveryColors: LiveryColorsSession | null = null

  /** The livery's colors while the Livery Colors dialog is open, most used first. */
  get liveryColorList(): LiveryColor[] {
    return this.liveryColors?.colors ?? []
  }

  /** How many layers the Livery Colors dialog can change, and how many it leaves (locked, template parts). */
  get liveryColorLayers(): { used: number; skipped: number } {
    const s = this.liveryColors
    return { used: s?.items.length ?? 0, skipped: s?.skipped ?? 0 }
  }

  /** Layers whose colors Livery Colors changes: shown design layers, not the material map, guides or locked parts. */
  private recolorLayers(doc: LiveryDocument): { layers: (PixelLayer | FillLayerT)[]; skipped: number } {
    const layers: (PixelLayer | FillLayerT)[] = []
    let skipped = 0
    const walk = (g: GroupLayer): void => {
      for (let i = g.children.length - 1; i >= 0; i--) {
        const l = g.children[i]
        if (!l.visible || l.role) continue
        if (l.kind === 'group') {
          walk(l)
          continue
        }
        if (l.kind !== 'pixel' && l.kind !== 'fill') continue
        if (l.locked || isTemplatePart(l.name)) {
          skipped++
          continue
        }
        if (l.kind === 'pixel' && (!l.canvas.width || !l.canvas.height)) continue
        layers.push(l)
      }
    }
    walk(doc.root)
    return { layers, skipped }
  }

  /** Counts the colors of every design layer and opens a session that can swap them. */
  beginLiveryColors(inSelection = false): LiveryColor[] | null {
    const doc = this.doc
    if (!doc) return null
    this.commitTransform()
    const { layers, skipped } = this.recolorLayers(doc)
    const area = inSelection ? this.selectionArea() : null
    const tally = new ColorTally()
    const items: LiveryColorItem[] = []
    // With a selection: fills (one color over the whole file) and logos or text only partly in
    // it are left as they are, and said so.
    let left = 0
    for (const l of layers) {
      if (l.kind === 'fill') {
        if (area) {
          left++
          continue
        }
        tally.addColor([l.color.r, l.color.g, l.color.b], l.id, doc.width * doc.height)
        items.push({ layer: l, fill: { ...l.color } })
        continue
      }
      const c = l.canvas
      let data: Uint8ClampedArray = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data
      if (area) {
        if (!anyInArea(data, c.width, c.height, l.x, l.y, area)) continue
        if ((l.textData || l.source) && !allInArea(data, c.width, c.height, l.x, l.y, area)) {
          left++
          continue
        }
        data = onlyInArea(data, c.width, c.height, l.x, l.y, area)
      }
      tally.addPixels(data, l.id, Math.max(1, Math.floor((c.width * c.height) / 1_000_000)))
      items.push({ layer: l, snap: snapLayer(l) })
    }
    const colors = tally.colors()
    if (!colors.length) {
      this.toast(area ? 'Nothing in the selection has a color to change.' : 'No shown, unlocked layer has any color to change.', 'error')
      return null
    }
    // Which colors each layer has, so a swap only redraws the layers it touches.
    for (const it of items) it.colors = new Set(colors.flatMap((c, i) => (c.layers.includes(it.layer.id) ? [i] : [])))
    this.liveryColors = { colors, items, skipped, seq: 0, changed: new Set(), area, left }
    return colors
  }

  /** The selection as one byte a pixel (see Area), or null with none. */
  private selectionArea(): Area | null {
    const sel = this.selection
    const doc = this.doc
    if (!sel || !doc || sel.isEmpty()) return null
    const m = sel.mask()
    const d = m.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, doc.width, doc.height).data
    const a = new Uint8Array(doc.width * doc.height)
    for (let i = 0, p = 0; p < a.length; i += 4, p++) a[p] = d[i + 3]
    return { a, w: doc.width, h: doc.height }
  }

  /** While Livery Colors is open on a selection: true, and how many layers it leaves as they are (fills, logos or text partly outside). */
  get liveryColorArea(): { on: boolean; left: number } {
    const s = this.liveryColors
    return { on: !!s?.area, left: s?.left ?? 0 }
  }

  /** New colors for the livery's colors from a palette (see paletteTargets): the colors over 1% of the livery take it. */
  liveryPaletteTargets(palette: string[], keepNeutrals: boolean): Record<string, string> {
    // Specks under 1% (small sticker colors) keep theirs, so the palette goes to the paint.
    const list = this.liveryColorList
    const main = paletteTargets(list.filter((c) => c.share >= 0.01).map((c) => c.hex), palette, keepNeutrals)
    return Object.fromEntries(list.map((c) => [c.hex, main[c.hex] ?? c.hex]))
  }

  /** True while Livery Colors is looking for the logos and lettering painted into the livery. */
  liveryColorsFinding = false

  /**
   * Shows the livery with colors swapped (old #rrggbb to new), in 2D and on the car. With
   * `keepLogos`, logo and text layers keep their colors, and logos and lettering painted into a
   * flat layer (a stock livery) are found and kept too, so only the paint changes.
   */
  async previewLiveryColors(targets: Record<string, string>, tolerance: number, keepLogos = false): Promise<void> {
    const s = this.liveryColors
    const doc = this.doc
    if (!s || !doc) return
    const seq = ++s.seq
    const hexes = s.colors.map((c) => c.hex)
    const map = makeColorMap(hexes, targets, tolerance)
    const moved = new Set(hexes.flatMap((h, i) => ((targets[h] ?? h).toLowerCase() !== h ? [i] : [])))
    const touched = new Set<Layer>()
    const doing = mapChanges(map)
    for (const it of s.items) {
      const hit = doing && (!keepLogos || !isLogoOrText(it.layer)) && [...(it.colors ?? [])].some((i) => moved.has(i))
      if (!hit && !s.changed.has(it)) continue
      const apply = await this.recolorItem(it, hit ? map : null, doc, keepLogos ? s : null)
      if (seq !== s.seq || this.liveryColors !== s) return
      apply()
      if (hit) s.changed.add(it)
      else s.changed.delete(it)
      touched.add(it.layer)
    }
    for (const l of touched) doc.changed(l.kind === 'fill' ? 'props' : 'pixels', l)
    this.emit()
  }

  /**
   * Works out one layer with its colors swapped (or as it was, with no map). The answer puts it in
   * the layer, so a newer preview that started meanwhile can drop it.
   */
  private async recolorItem(it: LiveryColorItem, map: ColorMap | null, doc: LiveryDocument, keep: LiveryColorsSession | null = null): Promise<() => void> {
    const l = it.layer
    if (l.kind === 'fill') {
      const c = it.fill!
      let next = { ...c }
      if (map) {
        const [r, g, b] = parseColor(mapHex(map, toHex6(c.r, c.g, c.b)))
        next = { r, g, b }
      }
      return () => {
        l.color = next
      }
    }
    const snap = it.snap!
    const reset = (): void => applySnap(l, snap)
    if (!map) return reset
    const t = snap.textData
    if (t) {
      const m = (h: string | undefined): string | undefined => (h && /^#[0-9a-f]{6}$/i.test(h) ? mapHex(map, h.toLowerCase()) : h)
      const next: TextData = {
        ...t,
        color: m(t.color) ?? t.color,
        strokeColor: m(t.strokeColor),
        outlines: t.outlines?.map((o) => ({ ...o, color: m(o.color) ?? o.color })),
        shadow: t.shadow ? { ...t.shadow, color: m(t.shadow.color) ?? t.shadow.color } : undefined
      }
      return () => {
        reset()
        setLayerText(l, next, doc)
      }
    }
    const src = snap.source
    if (src?.kind === 'svg' && src.svg) {
      const swap: Record<string, string> = {}
      for (const c of svgColors(src.svg)) {
        const n = mapHex(map, c)
        if (n !== c) swap[c] = n
      }
      if (!Object.keys(swap).length) return reset
      it.svgCache ??= new Map()
      const key = JSON.stringify(swap)
      let next = it.svgCache.get(key)
      if (!next) {
        next = { ...(await svgSource(recolorSvg(src.svg, swap), src.fileName ?? 'logo.svg', src.xf)), uid: undefined, decal: src.decal }
        it.svgCache.set(key, next)
      }
      const done = next
      return () => {
        reset()
        renderInto(l, done, doc)
      }
    }
    if (src && (src.kind === 'raster' || src.kind === 'pdf')) {
      // A logo or transformed layer: change its original, then draw it where it was.
      it.srcPixels ??= imageRgba(src.image)
      const out = recolorCanvas(map, it.srcPixels, keep ? await this.heldDetails(it, 'srcHeld', it.srcPixels, keep) : null)
      return () => {
        reset()
        renderInto(l, { ...src, kind: 'raster', image: out, data: undefined, uid: undefined }, doc)
      }
    }
    it.pixels ??= imageRgba(snap.canvas)
    const area = this.liveryColors?.area ?? null
    const out = recolorCanvas(map, it.pixels, keep ? await this.heldDetails(it, 'held', it.pixels, keep) : null, area ? { area, x: snap.x, y: snap.y } : null)
    return () => {
      reset()
      l.canvas = out
    }
  }

  /** The logos and lettering painted into a layer's pixels (see detailMask), found once a session. */
  private async heldDetails(it: LiveryColorItem, slot: 'held' | 'srcHeld', img: ImageData, s: LiveryColorsSession): Promise<Uint32Array | null> {
    const have = it[slot]
    if (have !== undefined) return have
    // Let the dialog say what is happening before the search holds the page for a moment.
    this.liveryColorsFinding = true
    this.emit()
    await new Promise((r) => setTimeout(r, 30))
    const found = detailMask(s.colors.map((c) => hexToRgb(c.hex)), img.data, img.width, img.height)
    it[slot] = found
    this.liveryColorsFinding = false
    this.emit()
    return found
  }

  /** Closes the Livery Colors dialog, keeping the swap as one step to undo or putting every layer back. */
  endLiveryColors(apply: boolean): void {
    const s = this.liveryColors
    this.liveryColors = null
    const doc = this.doc
    if (!s || !doc) return
    s.seq++
    const changed = [...s.changed]
    if (!changed.length) return this.emit()
    if (!apply) {
      for (const it of changed) {
        if (it.layer.kind === 'fill') it.layer.color = { ...it.fill! }
        else applySnap(it.layer, it.snap!)
        doc.changed(it.layer.kind === 'fill' ? 'props' : 'pixels', it.layer)
      }
      return this.emit()
    }
    const before = changed.map((it) => ({ it, fill: it.fill, snap: it.snap }))
    const after = changed.map((it) => ({ it, fill: it.layer.kind === 'fill' ? { ...it.layer.color } : undefined, snap: it.layer.kind === 'pixel' ? snapLayer(it.layer) : undefined }))
    const put = (list: typeof before): void => {
      for (const { it, fill, snap } of list) {
        if (it.layer.kind === 'fill' && fill) it.layer.color = { ...fill }
        else if (it.layer.kind === 'pixel' && snap) applySnap(it.layer, snap)
        doc.changed(it.layer.kind === 'fill' ? 'props' : 'pixels', it.layer)
      }
      this.emit()
    }
    this.history.push({
      label: 'Livery Colors',
      bytes: after.reduce((n, a) => n + (a.snap ? a.snap.canvas.width * a.snap.canvas.height * 4 : 16), 0),
      undo: () => put(before),
      redo: () => put(after)
    })
    doc.dirty = true
    this.emit()
  }

  /** Keep the width and height in proportion when one is typed in the transform bar. */
  transformLink = true

  /** Sets one transform value from the options bar, the pivot staying where it is. */
  setTransformValue(field: 'x' | 'y' | 'w' | 'h' | 'sx' | 'sy' | 'rot' | 'skew', v: number): void {
    const t = this.transform
    if (!t || !Number.isFinite(v)) return
    const [px, py] = t.pivot()
    const xf = t.xf
    const sign = (n: number): number => (n < 0 ? -1 : 1)
    const scaleTo = (axis: 'sx' | 'sy', k: number): void => {
      const mag = Math.max(1e-4, Math.abs(k))
      const ratio = mag / Math.abs(xf[axis])
      xf[axis] = sign(xf[axis]) * mag
      if (this.transformLink) {
        const other = axis === 'sx' ? 'sy' : 'sx'
        // The other side keeps the exact ratio (as in Photoshop, the percentages stay linked), so
        // typing a size and then the old one back gives the logo its old shape exactly.
        xf[other] = sign(xf[other]) * Math.max(1e-4, Math.abs(xf[other]) * ratio)
      }
    }
    switch (field) {
      case 'x':
        t.keep(t.ref[0], t.ref[1], v, py)
        break
      case 'y':
        t.keep(t.ref[0], t.ref[1], px, v)
        break
      case 'w':
        scaleTo('sx', v / t.w)
        break
      case 'h':
        scaleTo('sy', v / t.h)
        break
      case 'sx':
        scaleTo('sx', v / 100)
        break
      case 'sy':
        scaleTo('sy', v / 100)
        break
      case 'rot':
        xf.rot = v
        break
      case 'skew':
        xf.skew = Math.max(-89, Math.min(89, v))
        break
    }
    if (field !== 'x' && field !== 'y') t.keep(t.ref[0], t.ref[1], px, py)
    this.updateTransform()
    this.emit()
  }

  /** Back to the original's own size, unturned and unskewed, about the pivot. */
  resetTransform(): void {
    const t = this.transform
    if (!t) return
    const [px, py] = t.pivot()
    t.xf = { ...t.xf, sx: t.xf.sx < 0 ? -1 : 1, sy: t.xf.sy < 0 ? -1 : 1, rot: 0, skew: 0 }
    t.keep(t.ref[0], t.ref[1], px, py)
    this.updateTransform()
    this.emit()
  }

  setTransformRef(fx: number, fy: number): void {
    if (!this.transform) return
    this.transform.ref = [fx, fy]
    this.emit()
  }

  /** Flips the layer about its center; inside Free Transform it flips the box and stays open. */
  flip(axis: 'h' | 'v'): void {
    const open = !!this.transform
    if (!this.beginTransform()) return
    const t = this.transform!
    t.flip(axis)
    this.updateTransform()
    if (!open) this.commitTransform()
    else this.emit()
  }

  rotate90(dir: 1 | -1): void {
    const open = !!this.transform
    if (!this.beginTransform()) return
    const t = this.transform!
    const [px, py] = t.pivot()
    t.xf.rot += dir * 90
    t.keep(t.ref[0], t.ref[1], px, py)
    this.updateTransform()
    if (!open) this.commitTransform()
    else this.emit()
  }

  // ---------------------------------------------------------------- selection

  /** The selection mode for a drag or click: Shift adds, Alt subtracts, both intersect. */
  selModeFor(shift: boolean, alt: boolean): SelMode {
    if (shift && alt) return 'intersect'
    if (shift) return 'add'
    if (alt) return 'subtract'
    return this.settings.selMode
  }

  select(shape: SelShape, mode: SelMode | boolean): void {
    const doc = this.doc
    if (!doc) return
    const m: SelMode = typeof mode === 'boolean' ? (mode ? 'add' : 'replace') : mode
    if (shape.w < 1 || shape.h < 1) {
      if (m === 'replace') this.selection = null
    } else if (!this.selection && (m === 'subtract' || m === 'intersect')) {
      if (m === 'intersect') this.selection = null
    } else {
      const next = (this.selection ?? new Selection(doc.width, doc.height)).with(shape, this.selection ? m : 'replace')
      this.selection = next.isEmpty() ? null : next
    }
    this.emit()
  }

  /** Combines a pixel mask (alpha) with the selection. */
  selectMask(mask: HTMLCanvasElement, mode: SelMode, label?: string): void {
    const doc = this.doc
    if (!doc) return
    let next: Selection | null
    if (!this.selection) next = mode === 'subtract' || mode === 'intersect' ? null : Selection.fromMask(doc.width, doc.height, mask)
    else next = this.selection.combine(mask, mode)
    this.selection = next && !next.isEmpty() ? next : null
    if (label && !this.selection) this.toast(`${label}: nothing selected.`, 'info', 2500)
    this.emit()
  }

  /** Magic wand (GIMP's Fuzzy Select): the area around a point within the tolerance. */
  magicWand(x: number, y: number, mode: SelMode): void {
    const doc = this.doc
    if (!doc) return
    if (this.settings.wandSample === 'islands') return this.selectIsland(x, y, mode)
    this.compositeNow()
    let sample: ImageData
    const a = this.activeLayer
    if (this.settings.wandSample === 'layer' && a?.kind === 'pixel') {
      const full = createCanvas(doc.width, doc.height)
      ctx2d(full).drawImage(a.canvas, a.x, a.y)
      sample = ctx2d(full, true).getImageData(0, 0, doc.width, doc.height)
    } else sample = ctx2d(this.regionView ? this.regionCanvas : this.liveryCanvas, true).getImageData(0, 0, doc.width, doc.height)
    this.selectMask(floodMask(sample, x, y, this.settings.tolerance, this.settings.contiguous), mode, 'Magic wand')
  }

  /**
   * The template's UV islands as a mask: the areas its export mask leaves open, or, with
   * no export mask, the loaded model's UV coverage. Null when there is neither.
   */
  islandMask(): HTMLCanvasElement | null {
    const doc = this.doc
    if (!doc) return null
    const fromMask = islandMaskOf(doc)
    if (fromMask) return fromMask
    const v = this.viewer
    const m = this.model
    const root = v ? (v as unknown as { model: THREE.Object3D | null }).model : null
    if (root && m) {
      const live = new Set(m.parts.filter((p) => p.role === 'livery').map((p) => p.key))
      let i = 0
      const keys = new Map<THREE.Mesh, string>()
      root.traverse((o) => {
        const mesh = o as THREE.Mesh
        if (mesh.isMesh) keys.set(mesh, m.parts[i++]?.key ?? '')
      })
      return drawUvCoverage(root, { width: doc.width, height: doc.height, flipY: m.flipY, uvChannel: m.uvChannel, include: (mesh: THREE.Mesh) => live.has(keys.get(mesh) ?? '') }, 2)
    }
    return null
  }

  /** Selects the UV island under a point: one panel of the car. */
  selectIsland(x: number, y: number, mode: SelMode): void {
    const doc = this.doc
    if (!doc) return
    const islands = this.islandMask()
    if (!islands) return this.toast('This file has no export mask, and no model is loaded, so its UV islands are unknown.', 'error', 6000)
    const sample = ctx2d(islands, true).getImageData(0, 0, doc.width, doc.height)
    const d = sample.data
    const i = (Math.floor(y) * doc.width + Math.floor(x)) * 4 + 3
    if (x < 0 || y < 0 || x >= doc.width || y >= doc.height || d[i] < 128) return this.toast('That point is outside the UV islands.', 'info', 2500)
    // Binarise first so the island's soft edge is part of it.
    for (let k = 3; k < d.length; k += 4) {
      const v = d[k] >= 128 ? 255 : 0
      d[k - 3] = d[k - 2] = d[k - 1] = v
      d[k] = 255
    }
    this.selectMask(growMask(floodMask(sample, x, y, 0, true), 1), mode, 'Island')
  }

  /** Select > Color Range: every pixel near a color, across the image (GIMP's By Color). */
  selectColorRange(color: string, tolerance: number, mode: SelMode): void {
    const doc = this.doc
    if (!doc) return
    this.compositeNow()
    const src = ctx2d(this.regionView ? this.regionCanvas : this.liveryCanvas, true).getImageData(0, 0, doc.width, doc.height)
    const [r, g, b] = parseColor(color)
    const out = new ImageData(doc.width, doc.height)
    const s = src.data
    const o = out.data
    for (let i = 0; i < s.length; i += 4) {
      const dd = Math.max(Math.abs(s[i] - r), Math.abs(s[i + 1] - g), Math.abs(s[i + 2] - b))
      // Soft edge over the last quarter of the tolerance.
      const t = tolerance <= 0 ? (dd === 0 ? 1 : 0) : Math.min(1, Math.max(0, (tolerance - dd) / Math.max(1, tolerance * 0.25)))
      o[i] = o[i + 1] = o[i + 2] = 255
      o[i + 3] = t * 255
    }
    const c = createCanvas(doc.width, doc.height)
    ctx2d(c).putImageData(out, 0, 0)
    this.selectMask(c, mode, 'Color range')
  }

  /** The active layer's opaque pixels as the selection (GIMP's Alpha to Selection). */
  selectLayerAlpha(mode: SelMode = 'replace'): void {
    const doc = this.doc
    const a = this.activeLayer
    if (!doc || !a || !this.compositor) return
    const c = createCanvas(doc.width, doc.height)
    if (a.kind === 'pixel') {
      const g = ctx2d(c)
      g.drawImage(a.canvas, a.x, a.y)
      g.globalCompositeOperation = 'source-in'
      g.fillStyle = '#fff'
      g.fillRect(0, 0, doc.width, doc.height)
    } else this.compositor.renderSingle(a, c)
    this.selectMask(c, mode, 'Layer transparency')
  }

  /** Select > Feather, Grow, Shrink, Border, Smooth. */
  modifySelection(op: SelectModifyOp, px: number): void {
    const doc = this.doc
    const sel = this.selection
    if (!doc || !sel) return
    const run = (): void => {
      const m = sel.mask()
      const out =
        op === 'feather' ? featherMask(m, px) : op === 'grow' ? growMask(m, px) : op === 'shrink' ? growMask(m, -px) : op === 'border' ? borderMask(m, px) : smoothMask(m, px)
      const next = Selection.fromMask(doc.width, doc.height, out)
      this.selection = next.isEmpty() ? null : next
    }
    void this.run('Changing the selection...', async () => run())
  }

  selectAll(): void {
    if (!this.doc) return
    this.selection = Selection.all(this.doc.width, this.doc.height)
    this.emit()
  }

  deselect(): void {
    this.selection = null
    this.emit()
  }

  invertSelection(): void {
    if (!this.selection) return
    this.selection = this.selection.invert()
    this.emit()
  }

  /** Clears (or fills) the selected area of the active layer. */
  editSelection(mode: 'clear' | 'fill'): void {
    const doc = this.doc
    if (!doc) return
    const sel = this.selection ?? (mode === 'fill' ? Selection.all(doc.width, doc.height) : null)
    if (!sel) {
      if (mode === 'clear') this.deleteLayer()
      return
    }
    const t = this.editTarget()
    if (!t) return
    const edit = new PixelEdit(doc, t.layer, t.which)
    const g = ctx2d(edit.canvas)
    const cover = sel.mask()
    g.save()
    g.translate(-edit.ox, -edit.oy)
    if (t.which === 'mask') {
      g.globalCompositeOperation = 'destination-out'
      g.drawImage(cover, 0, 0)
      if (mode === 'fill') {
        g.globalCompositeOperation = 'lighter'
        g.globalAlpha = luminanceOf(this.fg)
        g.drawImage(cover, 0, 0)
      }
    } else if (mode === 'clear') {
      g.globalCompositeOperation = 'destination-out'
      g.drawImage(cover, 0, 0)
    } else {
      const fill = createCanvas(doc.width, doc.height)
      const fg = ctx2d(fill)
      fg.drawImage(cover, 0, 0)
      fg.globalCompositeOperation = 'source-in'
      fg.fillStyle = this.fg
      fg.fillRect(0, 0, doc.width, doc.height)
      g.globalCompositeOperation = t.layer.lockAlpha ? 'source-atop' : 'source-over'
      g.drawImage(fill, 0, 0)
    }
    g.restore()
    edit.markAll()
    const e = edit.commit(mode === 'clear' ? 'Clear' : 'Fill', () => doc.changed('pixels', t.layer))
    if (e) this.history.push(e)
    doc.changed('pixels', t.layer)
  }

  copy(merged = false): void {
    const doc = this.doc
    if (!doc) return
    this.compositeNow()
    const sel = this.selection ?? Selection.all(doc.width, doc.height)
    const r = sel.bounds()
    const src = createCanvas(doc.width, doc.height)
    const g = ctx2d(src)
    const a = this.activeLayer
    if (merged) g.drawImage(this.liveryCanvas, 0, 0)
    else if (a?.kind === 'pixel') g.drawImage(a.canvas, a.x, a.y)
    else return this.toast('Copy needs a pixel layer (or Copy Merged).', 'error')
    g.globalCompositeOperation = 'destination-in'
    g.drawImage(sel.mask(), 0, 0)
    // A whole logo layer is copied with its original, so the copy stays sharp too.
    const whole = !this.selection && !merged && a?.kind === 'pixel' && a.source
    this.clipboard = { canvas: crop(src, r), x: r.x, y: r.y, source: whole ? a.source : undefined, name: a?.name }
    this.toast(merged ? 'Copied merged' : 'Copied', 'info', 1500)
    // Other apps get the pixels too.
    const clip = this.clipboard.canvas
    clip.toBlob(async (b) => {
      if (b && this.clipboard?.canvas === clip) await window.api.writeClipboardImage(new Uint8Array(await b.arrayBuffer())).catch(() => undefined)
    }, 'image/png')
  }

  /**
   * Pastes what another app copied (an SVG, an image, image files) as a logo, or else the
   * app's own copy in place. With no document open, a copied image becomes a new one.
   */
  async paste(): Promise<void> {
    let ext: Awaited<ReturnType<typeof window.api.readClipboard>> = { kind: 'none' }
    try {
      ext = await window.api.readClipboard()
    } catch {
      ext = { kind: 'none' }
    }
    if (ext.kind === 'files') {
      for (const p of ext.paths) {
        const f = await window.api.readFile(p)
        if (this.doc && LOGO_EXTS.includes(extOf(p))) await this.placeImage(p, f.data)
        else if (!this.doc && DOC_EXTS.includes(extOf(p))) await this.openFileData(p, f.data)
      }
      return
    }
    if (ext.kind === 'svg' || ext.kind === 'image') {
      const name = ext.kind === 'svg' ? 'Pasted logo.svg' : 'Pasted image.png'
      if (!this.doc) {
        if (ext.kind === 'svg') return this.openFileData(name, ext.data)
        const c = await decodeImage('x.png', ext.data)
        this.newBlank(c.width, c.height, 'transparent', 'image')
        const l = this.activeLayer
        if (l?.kind === 'pixel') {
          l.canvas = c
          l.name = 'Pasted image'
          this.doc!.dirty = false
          this.doc!.changed('pixels', l)
        }
        return
      }
      await this.run('Pasting...', async () => {
        const src = await sourceFromFile(name, ext.data)
        this.placeSource(src, ext.kind === 'svg' ? 'Pasted logo' : 'Pasted image', { label: 'Paste', transform: true })
      })
      return
    }
    const c = this.clipboard
    if (!c || !this.doc) return
    if (c.source) {
      this.placeSource(c.source, `${c.name ?? 'Logo'} copy`, { at: [c.source.xf.tx, c.source.xf.ty], transform: false, label: 'Paste' })
      // Same size and turn as the copied logo.
      const l = this.activeLayer
      if (l?.kind === 'pixel') {
        renderInto(l, c.source, this.doc)
        this.doc.changed('pixels', l)
      }
      return
    }
    this.newLayer('Pasted', cloneCanvas(c.canvas), c.x, c.y, 'Paste')
  }

  layerViaCopy(): void {
    this.copy(false)
    if (this.clipboard) this.newLayer(`${this.activeLayer?.name ?? 'Layer'} copy`, cloneCanvas(this.clipboard.canvas), this.clipboard.x, this.clipboard.y, 'Layer Via Copy')
  }

  // ---------------------------------------------------------------- files

  async run<T>(label: string, fn: () => Promise<T>): Promise<T | undefined> {
    this.busy = label
    this.emit()
    await yieldUi()
    try {
      return await fn()
    } catch (err) {
      console.error(err)
      this.toast(`${label.replace(/\.+$/, '')} failed: ${(err as Error).message}`, 'error', 8000)
      return undefined
    } finally {
      this.busy = null
      this.emit()
    }
  }

  async confirmDiscard(): Promise<boolean> {
    if (!this.doc?.dirty) return true
    const r = await window.api.message({
      type: 'warning',
      message: `Save changes to "${this.doc.name}" before closing it?`,
      buttons: ['Save', "Don't Save", 'Cancel'],
      defaultId: 0,
      cancelId: 2
    })
    if (r.response === 2) return false
    if (r.response === 0) return await this.save(false)
    return true
  }

  async openDialog(kind = 'livery'): Promise<void> {
    const defaultPath = kind === 'template' ? (this.app?.templatesFolder ?? undefined) : undefined
    const f = await window.api.openFile(kind === 'template' ? 'psd' : 'livery', defaultPath)
    if (!f) return
    await this.openFileData(f.path, f.data)
  }

  async openPath(path: string): Promise<void> {
    const ext = extOf(path)
    if (MODEL_EXTS.includes(ext)) return this.loadModelPath(path)
    const f = await window.api.readFile(path)
    await this.openFileData(path, f.data)
  }

  private async openFileData(path: string, data: Uint8Array): Promise<void> {
    const ext = extOf(path)
    if (MODEL_EXTS.includes(ext)) return this.loadModelPath(path)
    if (!DOC_EXTS.includes(ext)) return this.toast(`Can't open .${ext} files.`, 'error')
    if (!(await this.confirmDiscard())) return
    if (ext === 'svg' || ext === 'pdf' || ext === 'ai') {
      await this.run(`Opening ${baseName(path)}...`, () => this.openVectorDocument(path, data))
      await window.api.addRecent(path)
      return
    }
    await this.run(`Opening ${baseName(path)}...`, async () => {
      const doc = await openDocument(path, data)
      if (ext !== 'psd' && ext !== 'psb') doc.path = null
      this.setDocument(doc)
      await window.api.addRecent(path)
      await this.autoModelFor(doc, path)
      if (doc.game === 'lmu' && !doc.regionRoot() && (ext === 'psd' || ext === 'psb')) this.toast('This file has no Region group. Layer > Create Region Group (LMU) adds one.', 'info', 7000)
    })
    this.app = await window.api.getSettings()
    this.emit()
  }

  /**
   * Loads the model linked to this template, if one is. Otherwise works out which car the
   * template is for (by its name, the template it was made from, or for a renamed copy of an LMU
   * template, its checksum) and loads that car's model if the user has loaded it before.
   */
  private async autoModelFor(doc: LiveryDocument, path?: string): Promise<void> {
    const profiles = this.app?.carProfiles ?? {}
    const key = templateKey(doc.name)
    const p = Object.values(profiles).find((pr) => pr.templates.some((t) => templateKey(t) === key))
    if (p?.modelPath && (await window.api.exists(p.modelPath))) {
      if (this.model?.path !== p.modelPath) await this.loadModelPath(p.modelPath, p)
      return
    }
    if (doc.game === 'acc' && (await this.accModelFor(doc, path))) return
    // A stock livery, or a file started from one: its car comes from the stock livery list.
    const stock = await this.stockLiveryFor(doc, path)
    if (stock) {
      doc.stockLivery = stock.id
      return this.stockModelFor(stock)
    }
    const cars = doc.game === 'lmu' ? await this.carsForDocument(doc, path) : []
    if (!cars.length) {
      // A stock livery copied and renamed: known by its checksum.
      const copy = doc.game === 'lmu' ? await this.stockLiveryFor(doc, path, true) : null
      if (copy) {
        doc.stockLivery = copy.id
        return this.stockModelFor(copy)
      }
      // A bundled car stays only with a template it fits.
      if (this.fleet.some((car) => car.path === this.model?.path)) {
        this.viewer?.releaseModel()
        this.pendingModel = null
        this.model = null
        this.emit()
      }
      if (doc.game === 'lmu' && !this.model && this.modelChoices().length) this.toast("Couldn't tell which car this file is for. Pick its car in the 3D view.", 'info', 7000)
      return
    }
    // The model already loaded, if it is one of them.
    const known = this.app?.carModels ?? {}
    const loaded = this.model?.path ? carForModel(this.model.path) : null
    if (loaded && cars.some((c) => c.id === loaded.id)) return
    if (this.model?.path && cars.some((c) => known[c.id] === this.model?.path)) return
    // Else the user's own copy, newest configuration first, then the copy bundled in a private beta.
    for (const c of cars) {
      const mp = known[c.id]
      if (mp && (await window.api.exists(mp))) {
        await this.loadModelPath(mp, undefined, `Loaded the ${carLabel(c)} model for this template.`)
        return
      }
    }
    for (const c of cars) {
      const fc = this.fleet.find((car) => carForModel(car.path)?.id === c.id)
      if (fc) {
        await this.loadModelPath(fc.path, undefined, `Loaded the ${carLabel(c)} model for this template.`)
        return
      }
    }
    // Only for someone who has loaded catalog models before: they have the model pack.
    const car = cars[0]
    if (Object.keys(known).length && !this.carHintShown.has(car.template ?? car.id)) {
      this.carHintShown.add(car.template ?? car.id)
      this.toast(`This template is for the ${car.name}. Load its 3D model once and it loads with this template from then on.`, 'info', 7000)
    }
  }

  /**
   * ACC: loads the model the user imported for the car this file is for, found by the folder of
   * the template it was opened from, or by its template's name in the ACC library.
   */
  private async accModelFor(doc: LiveryDocument, path?: string): Promise<boolean> {
    const lib = await window.api.accLibrary()
    const key = templateKey(doc.templateName ?? doc.name)
    const car =
      lib.find((c) => path && c.template && c.template.path === path) ??
      lib.find((c) => c.template && templateKey(c.template.name) === key) ??
      lib.find((c) => path && path.startsWith(c.folder))
    if (!car) return false
    if (!car.model) {
      this.toast(`No 3D model imported for the ${car.name} yet. Import one in the template gallery's ACC tab.`, 'info', 7000)
      return true
    }
    if (this.model?.path !== car.model) await this.loadModelPath(car.model, undefined, `Loaded your ${car.name} model.`)
    return true
  }

  /** Loads a car bundled with a private beta, picked in the Car panel. */
  async loadFleetCar(path: string): Promise<void> {
    if (this.fleet.some((car) => car.path === path)) await this.loadModelPath(path)
  }

  /** The cars the user can pick: the ones bundled with the app and the ones they have loaded. */
  modelChoices(): { path: string; label: string }[] {
    const out = new Map<string, { path: string; label: string }>()
    for (const c of this.fleet) out.set(c.path, { path: c.path, label: c.label })
    const bundled = new Set(this.fleet.map((c) => carForModel(c.path)?.id).filter(Boolean))
    for (const [id, path] of Object.entries(this.app?.carModels ?? {})) {
      const car = carById(id)
      if (car && !out.has(path)) out.set(path, { path, label: bundled.has(id) ? `${carLabel(car)} (your copy)` : carLabel(car) })
    }
    return [...out.values()].sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }))
  }

  /** Loads a picked car and, with a file open, opens it with this file's template from now on. */
  async pickCarModel(path: string): Promise<void> {
    if (!this.modelChoices().some((c) => c.path === path)) return
    await this.loadModelPath(path)
    if (this.doc && this.model?.path === path) await this.linkModelToTemplate()
  }

  /** The catalog cars a document's template is for, newest first. */
  private async carsForDocument(doc: LiveryDocument, path?: string): Promise<CatalogCar[]> {
    for (const name of [doc.templateName, doc.name, path ? baseName(path) : undefined]) {
      if (!name) continue
      const cars = carsForTemplate(name)
      if (cars.length) return cars
    }
    // A livery whose name says nothing: its wireframe layer shows the car's UV layout.
    for (const l of doc.root.children) {
      if (l.role !== 'guide' || l.kind !== 'pixel' || l.canvas.width < 64 || l.canvas.height < 64) continue
      const img = ctx2d(l.canvas).getImageData(0, 0, l.canvas.width, l.canvas.height)
      const names = await templatesForPrint(wirePrint(img.data, img.width, img.height, l.x, l.y, doc.width, doc.height))
      const seen = new Set<string>()
      const cars = names.flatMap((n) => carsForTemplate(n)).filter((c) => !seen.has(c.id) && !!seen.add(c.id))
      if (!cars.length) continue
      // A season in the file's name ("..._2025") picks that season's car, else the newest before it.
      const named = [doc.templateName, doc.name, path ? baseName(path) : ''].join(' ')
      const y = Number(/(?:^|[^0-9])(20[2-3]\d)(?![0-9])/.exec(named)?.[1] ?? 0)
      const cost = (c: CatalogCar): number => (y ? (c.year > y ? 100 : 0) + Math.abs(c.year - y) : -c.year)
      return cars.sort((a, b) => cost(a) - cost(b))
    }
    // A renamed copy of a template from the template list: known by its checksum.
    if (path && /\.psd$/i.test(path)) {
      const sha = await window.api.fileSha256(path)
      const name = sha ? await window.api.templateNameForHash(sha) : null
      if (name) return carsForTemplate(name)
    }
    return []
  }

  /**
   * Remembers a loaded model for its car in the catalog (by file name or checksum), and the
   * other cars of the model pack in the same folder, so their templates load them.
   */
  private async rememberCarModel(path: string): Promise<void> {
    if (!/\.(glb|gltf)$/i.test(path)) return
    if (this.fleet.some((car) => car.path === path)) return
    const app = this.app ?? (await window.api.getSettings())
    const known = { ...(app.carModels ?? {}) }
    let changed = false
    let car = carForModel(path)
    if (!car) {
      const sha = await window.api.fileSha256(path)
      car = carForModel(path, sha)
    }
    if (car && known[car.id] !== path) {
      known[car.id] = path
      changed = true
    }
    const folder = dirName(path)
    if (folder) {
      for (const f of await window.api.listFiles(folder, ['glb'])) {
        const c = carForModel(f.path)
        if (!c || c.id === car?.id) continue
        if (known[c.id] && known[c.id] !== f.path && (await window.api.exists(known[c.id]))) continue
        if (known[c.id] !== f.path) {
          known[c.id] = f.path
          changed = true
        }
      }
    }
    if (changed) await this.saveAppSettings({ carModels: known })
  }

  async placeImageDialog(): Promise<void> {
    const f = await window.api.openFile('image')
    if (!f) return
    await this.placeImage(f.path, f.data)
  }

  async placeImage(path: string, data: Uint8Array): Promise<void> {
    const doc = this.doc
    if (!doc) return
    const fileName = path.split(/[\\/]/).pop() || path
    await this.run(`Placing ${fileName}...`, async () => {
      const src = await sourceFromFile(fileName, data, { pdf: { long: (w, h) => Math.ceil(this.placeScale(w, h, 'pdf') * Math.max(w, h) * 1.25) } })
      this.placeSource(src, baseName(fileName))
    })
  }

  /** The scale a file of this size is placed at (see placeSource). */
  private placeScale(w: number, h: number, kind: LayerSource['kind'], at?: [number, number]): number {
    const doc = this.doc
    if (!doc) return 1
    let k = 1
    const sel = this.selection?.bounds()
    if (sel && sel.w >= 4 && sel.h >= 4 && !at) {
      k = Math.min(sel.w / w, sel.h / h)
      if (kind === 'raster') k = Math.min(1, k)
    } else {
      const short = Math.min(doc.width, doc.height)
      if (kind !== 'raster' && Math.max(w, h) < short * 0.25) k = (short * 0.25) / Math.max(w, h)
      const fit = Math.min((doc.width * 0.9) / w, (doc.height * 0.9) / h)
      if (fit < k) k = fit
    }
    // A vector file gets a whole number of pixels on its long side.
    if (kind !== 'raster' && k !== 1) {
      const long = Math.max(w, h)
      k = Math.max(1, Math.round(long * k)) / long
    }
    return k
  }

  /**
   * Adds a logo layer that keeps its original. A raster file comes in at 100% (fitted inside
   * the document if it is bigger); an SVG or PDF at its own size, scaled up to a quarter of the
   * document if it is small. With a selection, the logo is fitted into it.
   */
  placeSource(src: LayerSource, name: string, opts: { at?: [number, number]; transform?: boolean; label?: string; underOverlays?: boolean } = {}): PixelLayer | null {
    const doc = this.doc
    if (!doc) return null
    this.commitTransform()
    const w = src.width
    const h = src.height
    const k = this.placeScale(w, h, src.kind, opts.at)
    const sel = this.selection?.bounds()
    const [cx, cy] = opts.at ?? (sel && sel.w >= 4 && sel.h >= 4 ? [sel.x + sel.w / 2, sel.y + sel.h / 2] : [doc.width / 2, doc.height / 2])
    // The box's top-left corner sits on a pixel corner.
    const bw = w * k
    const bh = h * k
    const placed: LayerSource = { ...src, xf: { tx: Math.round(cx - bw / 2) + bw / 2, ty: Math.round(cy - bh / 2) + bh / 2, sx: k, sy: k, rot: 0, skew: 0 } }
    const layer = makePixelLayer(name || 'Logo', createCanvas(1, 1))
    renderInto(layer, placed, doc)
    this.structural(opts.label ?? 'Place Logo', () => {
      const ref = this.insertionPoint()
      if (ref && ref.kind === 'group' && !ref.open) {
        const parent = doc.parentOf(ref) ?? doc.root
        parent.children.splice(parent.children.indexOf(ref) + 1, 0, layer)
      } else doc.insertAbove(layer, ref)
      // LMU's number boards and series stickers stay on top of a design element.
      if (opts.underOverlays && doc.game === 'lmu') sinkBelowOverlays(doc.root, layer)
      this.activeId = layer.id
      this.editMask = false
    })
    doc.changed('pixels', layer)
    if (k !== 1) this.toast(`Placed at ${Math.round(k * 1000) / 10}%`, 'info', 2500)
    if (opts.transform !== false) this.beginTransform()
    return layer
  }

  /**
   * Opens an SVG, PDF or .ai file as a new document the size of the drawing: an SVG at least
   * 1024 px on its long side, a PDF's first page at 300 ppi (1024 to 8192 px on the long side).
   */
  private async openVectorDocument(path: string, data: Uint8Array): Promise<void> {
    const fileName = path.split(/[\\/]/).pop() || path
    const pdfLong = (w: number, h: number): number => Math.round(Math.min(8192, Math.max(1024, (Math.max(w, h) * 300) / 72)))
    const src = await sourceFromFile(fileName, data, { pdf: { long: pdfLong } })
    const long = Math.max(src.width, src.height)
    const k = src.kind === 'pdf' ? pdfLong(src.width, src.height) / long : Math.max(1, 1024 / long)
    const w = Math.max(1, Math.ceil(src.width * k))
    const h = Math.max(1, Math.ceil(src.height * k))
    const doc = new LiveryDocument(w, h, baseName(fileName))
    doc.game = 'image'
    const layer = makePixelLayer(baseName(fileName), createCanvas(1, 1))
    renderInto(layer, { ...src, xf: { tx: w / 2, ty: h / 2, sx: (w / src.width), sy: (h / src.height), rot: 0, skew: 0 } }, doc)
    doc.root.children = [layer]
    doc.dirty = false
    this.setDocument(doc)
    this.activeId = layer.id
    this.layout = '2d'
    this.emit()
  }

  async dropFiles(paths: string[]): Promise<void> {
    for (const p of paths) {
      const ext = extOf(p)
      if (MODEL_EXTS.includes(ext)) await this.loadModelPath(p)
      else if (this.doc && LOGO_EXTS.includes(ext)) {
        const f = await window.api.readFile(p)
        await this.placeImage(p, f.data)
      } else if (DOC_EXTS.includes(ext)) await this.openPath(p)
    }
  }

  newBlank(w: number, h: number, color: string, game: Game = 'lmu'): void {
    const doc = new LiveryDocument(w, h, game === 'iracing' ? 'Untitled iRacing paint' : game === 'acc' ? 'Untitled ACC livery' : 'Untitled')
    doc.game = game
    if (game === 'image') {
      // A plain image: a Background layer of the color (none when transparent) and an empty layer.
      const layer = makePixelLayer('Layer 1', createCanvas(1, 1))
      doc.root.children = [layer]
      if (color !== 'transparent') {
        const bgc = createCanvas(w, h)
        const g = ctx2d(bgc)
        g.fillStyle = color
        g.fillRect(0, 0, w, h)
        doc.root.children.unshift(makePixelLayer('Background', bgc))
      }
      doc.dirty = false
      this.setDocument(doc)
      this.activeId = layer.id
      this.emit()
      return
    }
    const [r, g, b] = parseColor(color)
    const base = makeFill('Base color', r, g, b)
    if (game === 'acc') {
      // ACC sets the finish in decals.json and sponsors.json, so there is no material group.
      const layer = makePixelLayer('Layer 1', createCanvas(1, 1))
      doc.root.children = [base, layer]
      this.setDocument(doc)
      this.activeId = layer.id
      this.emit()
      return
    }
    let material: GroupLayer
    if (game === 'iracing') {
      const [sr, sg, sb] = DEFAULT_SPEC
      material = makeGroup('Spec map', [makeFill('Spec base (gloss paint)', sr, sg, sb), makePixelLayer('Spec paint', createCanvas(1, 1))])
      material.role = 'spec'
    } else {
      material = makeGroup('Region', [makeFill('Region 0 (black, base paint)', 0, 0, 0)])
      material.role = 'region'
    }
    material.visible = false
    material.open = false
    const layer = makePixelLayer('Layer 1', createCanvas(1, 1))
    doc.root.children = [base, layer, material]
    this.setDocument(doc)
    this.activeId = layer.id
    this.emit()
  }

  createRegionGroup(): void {
    const doc = this.doc
    if (!doc) return
    if (doc.regionRoot()) {
      this.toast('The document already has a Region group.', 'info')
      return
    }
    const region = makeGroup('Region', [makeFill('Region 0 (black, base paint)', 0, 0, 0), makePixelLayer('Region paint', createCanvas(1, 1))])
    region.role = 'region'
    this.structural('Create Region Group', () => {
      doc.root.children.push(region)
      this.activeId = region.children[1].id
    })
    this.toast('Paint the Region group with pure red, green, blue or white. Black is the base paint.', 'info', 7000)
  }

  /** Saves the PSD; `also` gets the saved bytes (a named version keeps a copy of them). */
  async save(saveAs: boolean, also?: (bytes: Uint8Array) => Promise<void>): Promise<boolean> {
    const doc = this.doc
    if (!doc) return false
    this.commitTransform()
    let path = doc.path
    if (saveAs || !path || !/\.psd$/i.test(path)) {
      const from = this.templateOrigin
      const name = from ? this.lmuDefaultName() : doc.name
      path = await window.api.saveDialog(`${name}.psd`, [{ name: 'Photoshop', extensions: ['psd'] }], doc.path ? dirName(doc.path) : from ? undefined : (this.app?.templatesFolder ?? undefined))
      if (!path) return false
    }
    const target = path
    const ok = await this.run(`Saving ${baseName(target)}...`, async () => {
      const bytes = this.withBaseDesign(() => exportPsd(doc, this.viewComposite()))
      // Ignore our own write in follow mode.
      this.followReloading = true
      await window.api.writeFile(target, bytes)
      setTimeout(() => (this.followReloading = false), 2500)
      doc.path = target
      doc.name = baseName(target)
      this.templateOrigin = null
      doc.dirty = false
      this.sendDirty(false)
      void this.autosave.settle(doc)
      void window.api.addRecent(target)
      this.updateTitle()
      if (this.versionsFolder !== versionsFolder(target)) await this.loadVersions()
      if (also) await also(bytes)
      else this.toast(`Saved ${baseName(target)}.psd`, 'ok')
      return true
    })
    if (ok && this.app?.autoExportOnSave) {
      if (doc.game === 'iracing' && this.app.lastIracingExport) await this.exportIracingQuick()
      else if (doc.game === 'lmu' && this.app.exportFolder && this.app.lastExportName) await this.exportLmuQuick()
    }
    return !!ok
  }

  // ---------------------------------------------------------------- export check

  private coverCache: { key: string; cover: Uint8Array } | null = null
  private partIds: { doc: LiveryDocument; v: number; ids: Set<number> } | null = null

  /** True for LMU template parts the export check watches (number plates, Levels, carbon, stickers). */
  isTemplatePart(layer: Layer): boolean {
    const doc = this.doc
    if (!doc || doc.game !== 'lmu' || !doc.templateMarks) return false
    const c = this.partIds
    if (!c || c.doc !== doc || c.v !== doc.version) this.partIds = { doc, v: doc.version, ids: new Set(templateParts(doc).map((p) => p.layer.id)) }
    return this.partIds!.ids.has(layer.id)
  }

  /** What could go wrong in the sim with this export. */
  exportChecks(opts: { game: 'lmu' | 'iracing'; size: number; snap?: boolean; spec?: boolean }): ExportCheck[] {
    const doc = this.doc
    if (!doc) return []
    this.commitTransform()
    this.compositeNow()
    const surf = this.model ? this.decalSurface() : null
    let cover: Uint8Array | null = null
    if (surf) {
      const key = `${surf.key}|${doc.width}x${doc.height}`
      if (this.coverCache?.key !== key) this.coverCache = { key, cover: uvCover(surf.uv, surf.count, doc.width, doc.height, 512) }
      cover = this.coverCache.cover
    }
    let stale = 0
    for (const { layer } of doc.walk()) if (layer.kind === 'pixel' && layer.source?.decal?.stale && layer.visible) stale++
    return runExportChecks({
      doc,
      game: opts.game,
      livery: this.liveryCanvas,
      region: this.hasRegion ? this.regionCanvas : null,
      size: opts.size,
      snap: opts.snap ?? true,
      spec: opts.spec ?? false,
      cover,
      coverSize: 512,
      staleLogos: stale,
      zones: [...this.zoneChecks(), ...this.oversprayChecks()]
    })
  }

  private oversprayChecks(): ExportCheck[] {
    const list = this.oversprayLayers()
    if (!list.length) return []
    const names = list
      .slice(0, 4)
      .map((l) => `${l.name} (${Math.round(l.share * 100)}%)`)
      .join(', ')
    return [{ level: 'warn', text: `Mostly where the template's mask says the paint doesn't show: ${names}${list.length > 4 ? ` and ${list.length - 4} more` : ''}. The Mask button shows those areas.` }]
  }

  /** Takes the template parts as they are now as intended. */
  acceptTemplateChanges(): void {
    const doc = this.doc
    if (!doc) return
    doc.templateMarks = markTemplate(doc)
    doc.dirty = true
    this.sendDirty(true)
    this.updateTitle()
    this.toast('The template parts as they are now are kept as the reference.', 'ok')
    this.emit()
  }

  /** After a quick export (no dialog): a toast for anything the check warns about. */
  private warnAfterExport(opts: { game: 'lmu' | 'iracing'; size: number; snap?: boolean; spec?: boolean }): void {
    const warns = this.exportChecks(opts).filter((c) => c.level === 'warn')
    if (warns.length) this.toast(`Export check: ${warns[0].text}${warns.length > 1 ? ` (and ${warns.length - 1} more: see the export window)` : ''}`, 'error', 9000)
  }

  lmuDefaultName(): string {
    const n = this.doc?.name ?? 'livery'
    return n.replace(/^template_?/i, '').replace(/[^\w\- ]+/g, '').trim() || 'livery'
  }

  /** The livery and region map as LMU reads them, from the current composite. */
  private lmuBytes(size: number, snap: boolean): { livery: Uint8Array; region: Uint8Array | null } {
    const livery = writeTga(canvasRgba(scaledCanvas(this.liveryCanvas, size, size)), { bits: 32, opaque: true })
    let region: Uint8Array | null = null
    if (this.hasRegion) {
      const img = canvasRgba(scaledCanvas(this.regionCanvas, size, size))
      region = writeTga(snap ? quantizeRegion(img) : img, { bits: 32, opaque: true })
    }
    return { livery, region }
  }

  /** Writes <name>.tga and <name>_region.tga where LMU reads them. */
  async exportLmu(folder: string, name: string, size: number, snap: boolean): Promise<void> {
    const doc = this.doc
    if (!doc) return
    this.commitTransform()
    await this.run('Exporting to LMU...', async () => {
      this.compositeNow()
      const { livery: liveryBytes, region: regionBytes } = this.lmuBytes(size, snap)
      const res = await window.api.exportLmu({ folder, baseName: name, livery: liveryBytes, region: regionBytes })
      await this.saveAppSettings({ exportFolder: folder, lastExportName: name, exportSize: size as 4096 | 2048, snapRegionColors: snap })
      this.toast(`Exported ${baseName(res.liveryPath)}.tga${res.regionPath ? ` and ${baseName(res.regionPath)}.tga` : ' (no region map in this file)'} at ${fmtTime()}.`, 'ok', 7000)
    })
  }

  async exportLmuQuick(): Promise<void> {
    const a = this.app
    if (!this.doc) return
    if (!a?.exportFolder || !a.lastExportName) {
      this.dialog = 'export-lmu'
      this.emit()
      return
    }
    await this.exportLmu(a.exportFolder, a.lastExportName, a.exportSize ?? 4096, a.snapRegionColors ?? true)
    this.warnAfterExport({ game: 'lmu', size: a.exportSize ?? 4096, snap: a.snapRegionColors ?? true })
  }

  async exportImage(which: 'livery' | 'region' | 'view', format: ImageFormat, size: number, quality: number): Promise<void> {
    const doc = this.doc
    if (!doc) return
    this.compositeNow()
    const ext = format === 'jpg' ? 'jpg' : format
    const suffix = which === 'region' ? '_region' : ''
    const path = await window.api.saveDialog(`${this.lmuDefaultName()}${suffix}.${ext}`, [{ name: format.toUpperCase(), extensions: [ext] }], this.app?.exportFolder ?? undefined)
    if (!path) return
    await this.run('Exporting image...', async () => {
      let src: HTMLCanvasElement
      if (which === 'region') {
        src = scaledCanvas(this.regionCanvas, size, size)
      } else if (which === 'view') {
        src = scaledCanvas(this.viewComposite(), size, Math.round((size * doc.height) / doc.width))
      } else src = scaledCanvas(this.liveryCanvas, size, Math.round((size * doc.height) / doc.width))
      let bytes: Uint8Array
      if (which === 'region' && format === 'tga') bytes = writeTga(quantizeRegion(canvasRgba(src)), { bits: 32, opaque: true })
      else bytes = await encodeCanvas(src, format, quality)
      await window.api.writeFile(path, bytes)
      const json = which === 'livery' && format === 'png' && doc.game === 'acc' && doc.accMaterial ? path.replace(/\.png$/i, '.json') : null
      if (json) await window.api.writeFile(json, new TextEncoder().encode(accMaterialJson(doc.accMaterial!)))
      this.toast(`Exported ${path.split(/[\\/]/).pop()}${json ? ` and ${json.split(/[\\/]/).pop()}` : ''}`, 'ok')
    })
  }

  async screenshot3D(): Promise<void> {
    if (!this.viewer) return
    const path = await window.api.saveDialog(`${this.lmuDefaultName()}_3d.png`, [{ name: 'PNG', extensions: ['png'] }], this.app?.exportFolder ?? undefined)
    if (!path) return
    const url = this.viewer.screenshot(3840, 2160)
    const bytes = Uint8Array.from(atob(url.split(',')[1]), (c) => c.charCodeAt(0))
    await window.api.writeFile(path, bytes)
    this.toast('Saved the 3D view', 'ok')
  }

  /** Renders the car from several sides with the flat livery and a header, and saves it as a PNG. */
  async exportApprovalSheet(o: SheetOptions, to?: string): Promise<boolean> {
    const doc = this.doc
    const v = this.viewer
    if (!doc) return false
    if (!v || !v.modelObject) {
      if (o.views.length) {
        this.toast('Open the 3D view (2D + 3D or 3D) to render the car.', 'error', 6000)
        return false
      }
    }
    const name = `${this.lmuDefaultName()}${o.version.trim() ? '_' + o.version.trim().replace(/[^\w.-]+/g, '') : ''}_sheet.png`
    const path = to ?? (await window.api.saveDialog(name, [{ name: 'PNG', extensions: ['png'] }], this.app?.exportFolder ?? undefined))
    if (!path) return false
    let ok = false
    await this.run('Rendering the approval sheet...', async () => {
      this.commitTransform()
      this.compositeNow()
      this.flush3D()
      const L = sheetLayout(o)
      const renders = v && o.views.length ? v.renderViews(o.views, L.tileW, L.tileH) : []
      const sheet = composeSheet(o, renders, o.texture ? this.liveryCanvas : null, this.app?.background3D ?? '#2a2c31')
      await window.api.writeFile(path, await encodeCanvas(sheet, 'png'))
      await this.saveAppSettings({ approvalSheet: { designer: o.designer, version: o.version, views: o.views, texture: o.texture, height: o.height === 2160 ? 2160 : 1080 } })
      this.toast(`Saved ${baseName(path)}.png`, 'ok')
      ok = true
    })
    return ok
  }

  // ---------------------------------------------------------------- share package

  /** The car's name for the package: the model's, or the template's. */
  shareCarName(): string {
    if (this.model) return this.model.name.replace(/\.[^.]+$/, '').replace(/_+/g, ' ')
    return this.templateOrigin ? baseName(this.templateOrigin.path) : ''
  }

  /** Saves one .zip with the sim's files, pictures of the car and install steps. */
  async exportSharePackage(o: ShareOptions): Promise<boolean> {
    const doc = this.doc
    if (!doc) return false
    const name = cleanShareName(o.name)
    const path = await window.api.saveDialog(`${name}.zip`, [{ name: 'Zip', extensions: ['zip'] }], this.app?.exportFolder ?? undefined)
    if (!path) return false
    let ok = false
    await this.run('Making the share package...', async () => {
      this.commitTransform()
      this.compositeNow()
      this.flush3D()
      const game: Game = doc.game === 'iracing' ? 'iracing' : doc.game === 'acc' ? 'acc' : 'lmu'
      const zip = await this.sharePackageZip({ ...o, name }, game)
      await window.api.writeFile(path, zip.data)
      await this.saveAppSettings({ sharePackage: { designer: o.designer, psd: o.psd, flat: o.flat, renders: o.renders } })
      this.toast(`Saved ${baseName(path)}.zip with ${zip.count} files`, 'ok')
      ok = true
    })
    return ok
  }

  /** The share package's files for the livery as it is shown now, zipped. */
  private async sharePackageZip(o: ShareOptions, game: Game, acc?: { raceNumber?: number }): Promise<{ data: Uint8Array; count: number }> {
    const doc = this.doc!
    const name = cleanShareName(o.name)
    this.flush3D()
    const entries: ZipEntry[] = []
    let hasRegion = false
    let hasSpec = false
    let accCarFile = false
    if (game === 'acc') {
      // Laid out as ACC's Customs folder, so it unzips straight into Documents\Assetto Corsa Competizione.
      entries.push({ name: `Customs/Liveries/${name}/decals.png`, data: await encodeCanvas(scaledCanvas(this.liveryCanvas, o.size, o.size), 'png') })
      if (doc.accMaterial) entries.push({ name: `Customs/Liveries/${name}/decals.json`, data: new TextEncoder().encode(accMaterialJson(doc.accMaterial)) })
      const modelType = await this.accCarOfDoc()
      if (modelType != null) {
        entries.push({ name: `Customs/Cars/${name}.json`, data: encodeUtf16le(accCarText(mergeAccCar(null, { modelType, skinName: name, raceNumber: acc?.raceNumber }))) })
        accCarFile = true
      }
    } else if (game === 'iracing') {
      const b = this.iracingBytes(o.size, true)
      entries.push({ name: `${name}.tga`, data: b.paint })
      if (b.spec) {
        entries.push({ name: `${name}_spec.tga`, data: b.spec })
        hasSpec = true
      }
    } else {
      const b = this.lmuBytes(o.size, true)
      entries.push({ name: `${name}.tga`, data: b.livery })
      if (b.region) {
        entries.push({ name: `${name}_region.tga`, data: b.region })
        hasRegion = true
      }
    }
    const v = this.viewer
    if (o.renders && v?.modelObject) {
      const views: { id: CameraView; file: string }[] = [
        { id: 'front34', file: 'front' },
        { id: 'rear34', file: 'rear' },
        { id: 'left', file: 'left' },
        { id: 'right', file: 'right' }
      ]
      // The pictures use Photo Mode's look (scene, lens, depth of field), plus a contact sheet.
      const ph = this.photo
      const own = !v.inPhotoMode
      if (own) this.applyPhotoScene(ph)
      try {
        const renders = v.renderPhoto(views.map((x) => this.photoShot(ph, x.id)), 1920, 1080)
        renders.forEach(assertDrawn)
        for (let i = 0; i < renders.length; i++) entries.push({ name: `preview/${name}_${views[i].file}.png`, data: await encodeCanvas(renders[i], 'png') })
        const sheet = this.renderContactSheet({ ...ph, sheetWidth: 3840, caption: true })
        if (sheet) entries.push({ name: `preview/${name}_contact_sheet.png`, data: await encodeCanvas(sheet, 'png') })
      } finally {
        if (own) v.endPhoto()
      }
    }
    if (o.flat) entries.push({ name: `preview/${name}_flat.png`, data: await encodeCanvas(scaledCanvas(this.liveryCanvas, 2048, Math.round((2048 * doc.height) / doc.width)), 'png') })
    if (o.psd) entries.push({ name: `${name}.psd`, data: this.withBaseDesign(() => exportPsd(doc, this.viewComposite())) })
    const contents = { game, name, car: this.shareCarName(), files: [...entries.map((e) => e.name), 'README.txt'], hasRegion, hasSpec, accCarFile }
    entries.push({ name: 'README.txt', data: new TextEncoder().encode(readmeText(o, contents, today())) })
    return { data: await writeZip(entries), count: entries.length }
  }

  // ---------------------------------------------------------------- photo mode

  /** Photo Mode's settings (saved when the window closes and with each picture). */
  get photo(): PhotoSettings {
    return cleanPhotoSettings(this.app?.photoMode)
  }

  /** Liveryhaus Pro changed (signed in or out, a check, or the paywall switch). */
  setLicense(v: LicenseView): void {
    this.license = v
    if (!v.pro) {
      // Close what Pro opened, so nothing stays usable after signing out. Without Pro a left
      // drag on the car orbits; the Paint on car button offers Pro.
      this.paintOn3D = false
      this.place3D = false
      this.placePending = null
    }
    this.emit()
  }

  /** True when Pro features work; otherwise opens the Unlock Pro prompt for this feature. */
  requirePro(feature: ProFeature): boolean {
    if (this.license.pro) return true
    this.unlockFeature = feature
    this.dialog = 'unlock-pro'
    this.emit()
    return false
  }

  /** The name of a Pro feature, for prompts. */
  proFeatureName(feature: ProFeature): string {
    return PRO_FEATURES[feature]
  }

  /** The tab Photo Mode opens on. */
  photoTab: 'picture' | 'sheet' | 'video' = 'picture'

  /** Photo Mode on its Video tab (View > Showcase Video, or Record in the 3D view). */
  openShowcase(): void {
    this.photoTab = 'video'
    this.openPhotoMode(false)
  }

  openPhotoMode(resetTab = true): void {
    if (resetTab) this.photoTab = 'picture'
    if (!this.doc) return
    if (!this.requirePro('photo-mode')) return
    if (!this.viewer?.modelObject) {
      this.toast('Open the 3D view (2D + 3D or 3D) with a car model to take pictures of it.', 'error', 6000)
      return
    }
    this.commitTransform()
    this.dialog = 'photo-mode'
    this.emit()
  }

  /** Puts Photo Mode's scene (lighting, backdrop, exposure) on the 3D view. */
  applyPhotoScene(s: PhotoSettings): void {
    this.viewer?.setPhotoScene(sceneLook(s), photoScene(s.scene).lighting ?? null, s.exposure)
  }

  photoShot(s: PhotoSettings, angle?: string): PhotoShot {
    const a = angle ? photoAngle(angle) : null
    const pitch = a ? a.pitch : s.pitch
    // Seen from above, the ground is as far away as the car, so depth of field fades out
    // between 45 and 75 degrees (it only smeared the ground around the car).
    const dof = s.dof * Math.min(1, Math.max(0, (75 - pitch) / 30))
    return { yaw: a ? a.yaw : s.yaw, pitch, fov: lensFov(s.lens), fill: s.fill, dof, sharpCar: s.sharpCar }
  }

  /** A picture with the current settings, for Photo Mode's preview. */
  renderPhotoPreview(s: PhotoSettings, width: number, height: number): HTMLCanvasElement | null {
    const v = this.viewer
    if (!v?.modelObject) return null
    this.flush3D()
    return v.renderPhoto([this.photoShot(s)], width, height)[0]
  }

  /** Leaves Photo Mode: the 3D view's own light comes back and the settings are kept. */
  async closePhotoMode(s: PhotoSettings): Promise<void> {
    this.viewer?.endPhoto()
    if (this.dialog === 'photo-mode') this.dialog = null
    this.emit()
    await this.saveAppSettings({ photoMode: s })
  }

  private photoCaption(): ContactCaption {
    const game = this.doc?.game === 'iracing' ? 'iRacing' : this.doc?.game === 'acc' ? 'Assetto Corsa Competizione' : this.doc?.game === 'lmu' ? 'Le Mans Ultimate' : ''
    const designer = this.app?.sharePackage?.designer || this.app?.approvalSheet?.designer || ''
    return {
      title: this.lmuDefaultName().replace(/_+/g, ' '),
      subtitle: [(this.model?.path ? carForModel(this.model.path)?.name : null) ?? this.shareCarName(), game].filter(Boolean).join('  |  '),
      right: [designer && `Design: ${designer}`, today()].filter(Boolean).join('  |  ')
    }
  }

  /** Renders the four contact sheet angles and puts them in one image. */
  renderContactSheet(s: PhotoSettings): HTMLCanvasElement | null {
    const v = this.viewer
    if (!v?.modelObject) return null
    this.flush3D()
    const L = contactLayout(s.sheetWidth, s.caption)
    const tiles = v.renderPhoto(s.sheetAngles.map((a) => this.photoShot(s, a)), L.tileW, L.tileH)
    tiles.forEach(assertDrawn)
    return composeContactSheet(L, tiles, s.caption ? this.photoCaption() : null, isLightLook(sceneLook(s)))
  }

  /** Saves the picture Photo Mode shows as a PNG. */
  async exportPhoto(s: PhotoSettings): Promise<boolean> {
    const v = this.viewer
    if (!v?.modelObject) return false
    const { w, h } = photoSize(s.size)
    const path = await window.api.saveDialog(`${this.lmuDefaultName()}_${photoScene(s.scene).id}.png`, [{ name: 'PNG', extensions: ['png'] }], this.app?.exportFolder ?? undefined)
    if (!path) return false
    let ok = false
    await this.run(`Rendering ${w} x ${h}...`, async () => {
      this.commitTransform()
      this.compositeNow()
      this.flush3D()
      const [c] = v.renderPhoto([this.photoShot(s)], w, h)
      assertDrawn(c)
      await window.api.writeFile(path, await encodeCanvas(c, 'png'))
      await this.saveAppSettings({ photoMode: s })
      this.toast(`Saved ${baseName(path)}.png`, 'ok')
      ok = true
    })
    return ok
  }

  /** Saves four angles in one PNG. */
  async exportContactSheet(s: PhotoSettings): Promise<boolean> {
    if (!this.viewer?.modelObject) return false
    const path = await window.api.saveDialog(`${this.lmuDefaultName()}_contact_sheet.png`, [{ name: 'PNG', extensions: ['png'] }], this.app?.exportFolder ?? undefined)
    if (!path) return false
    let ok = false
    await this.run('Rendering the contact sheet...', async () => {
      this.commitTransform()
      this.compositeNow()
      const sheet = this.renderContactSheet(s)
      if (!sheet) return
      await window.api.writeFile(path, await encodeCanvas(sheet, 'png'))
      await this.saveAppSettings({ photoMode: s })
      this.toast(`Saved ${baseName(path)}.png`, 'ok')
      ok = true
    })
    return ok
  }

  // ---------------------------------------------------------------- showcase video

  /** Photo Mode's Video tab settings. */
  get showcase(): ShowcaseSettings {
    return cleanShowcaseSettings(this.app?.showcase)
  }

  /** The pictures a build timelapse steps through: saved versions oldest first, then the file as it is now. */
  timelapseSteps(s: ShowcaseSettings): { ref: VersionRef; label: string; note: string; date: string }[] {
    const out: { ref: VersionRef; label: string; note: string; date: string }[] = [...this.versions]
      .sort((a, b) => a.n - b.n)
      .map((e) => ({ ref: e.n, label: e.label, note: e.note, date: e.date }))
    if (s.includeNow) out.push({ ref: 'now', label: 'Finished', note: '', date: new Date().toISOString() })
    return out
  }

  /** One frame of the video as Photo Mode's Video tab shows it, `width` pixels wide. */
  renderShowcasePreview(ph: PhotoSettings, s: ShowcaseSettings, width: number, spin = 0): HTMLCanvasElement | null {
    const v = this.viewer
    if (!v?.modelObject) return null
    this.flush3D()
    const size = showcaseSize(s)
    const w = Math.max(2, Math.round(width))
    const h = Math.max(2, Math.round((width * size.h) / size.w))
    const out = createCanvas(w, h)
    const g = ctx2d(out)
    v.beginCapture(w, h)
    try {
      g.drawImage(v.captureFrame({ ...this.photoShot(ph), dof: 0 }, spin, s.kind === 'turntable' || s.spin), 0, 0)
    } finally {
      v.endCapture()
    }
    if (s.caption) {
      const light = isLightLook(sceneLook(ph))
      if (s.kind === 'turntable') {
        const c = this.photoCaption()
        drawShowcaseCaption(g, w, h, { title: c.title, sub: c.subtitle }, light)
      } else {
        const steps = this.timelapseSteps(s)
        const last = steps[steps.length - 1]
        if (last) drawShowcaseCaption(g, w, h, { title: last.label, sub: `${steps.length} of ${steps.length}` }, light)
      }
    }
    return out
  }

  /**
   * Records a turntable or a build timelapse of the car with Photo Mode's scene, camera, lens
   * and zoom, and saves it as MP4 or GIF. onProgress gets 0 to 1; the signal cancels. The open
   * file's paint goes back on the car after a timelapse.
   */
  async recordShowcase(ph: PhotoSettings, s: ShowcaseSettings, onProgress: (done: number) => void, signal: AbortSignal): Promise<boolean> {
    const v = this.viewer
    if (!v?.modelObject || !this.doc) return false
    const steps = s.kind === 'timelapse' ? this.timelapseSteps(s) : []
    if (s.kind === 'timelapse' && steps.length < 2) {
      this.toast('A build timelapse needs saved versions. Use File > Save Version as the livery comes together, then record it.', 'error', 8000)
      return false
    }
    const ext = s.format
    const kindName = s.kind === 'turntable' ? 'turntable' : 'timelapse'
    const path = await window.api.saveDialog(`${this.lmuDefaultName()}_${kindName}.${ext}`, [{ name: ext === 'mp4' ? 'MP4 video' : 'Animated GIF', extensions: [ext] }], this.app?.exportFolder ?? undefined)
    if (!path) return false
    const { w, h } = showcaseSize(s)
    const fps = showcaseFps(s)
    this.commitTransform()
    this.compositeNow()
    this.flush3D()
    const shot = { ...this.photoShot(ph), dof: 0 }
    const frame = createCanvas(w, h)
    const g = ctx2d(frame)
    const caption = s.caption ? this.photoCaption() : null
    const light = isLightLook(sceneLook(ph))
    let writer: VideoWriter | null = null
    let painted = false
    let ok = false
    try {
      writer = s.format === 'mp4' ? await createMp4Writer(w, h, fps) : createGifWriter(w, h, fps)
      const put = async (src: HTMLCanvasElement, text: ShowcaseCaption | null): Promise<void> => {
        g.drawImage(src, 0, 0, w, h)
        if (text) drawShowcaseCaption(g, w, h, text, light)
        await writer!.add(frame)
      }
      if (s.kind === 'turntable') {
        const angles = turntableAngles(s)
        v.beginCapture(w, h)
        for (let i = 0; i < angles.length; i++) {
          if (signal.aborted) return false
          await put(v.captureFrame(shot, angles[i]), caption && { title: caption.title, sub: caption.subtitle })
          onProgress((i + 1) / angles.length)
          if (i % 4 === 3) await yieldUi()
        }
      } else {
        const frames = timelapseFrames(steps.length, s)
        // Two versions are kept at the 3D texture's size; the one fading in is blended on top.
        const tw = this.texLivery.width
        const th = this.texLivery.height
        const pics = new Map<number, { livery: HTMLCanvasElement; region: HTMLCanvasElement | null }>()
        const pic = async (i: number): Promise<{ livery: HTMLCanvasElement; region: HTMLCanvasElement | null }> => {
          const hit = pics.get(i)
          if (hit) return hit
          const img = await this.loadVersionImages(steps[i].ref)
          if (!img) throw new Error(`the pictures of version "${steps[i].label}" are missing from its folder`)
          const own = { livery: scaledCanvas(img.livery, tw, th), region: img.region ? scaledCanvas(img.region, this.texRegion.width, this.texRegion.height) : null }
          for (const k of [...pics.keys()]) if (k < i - 1) pics.delete(k)
          pics.set(i, own)
          return own
        }
        // Load the pictures before the renderer changes size.
        await pic(0)
        v.beginCapture(w, h)
        painted = true
        let shown = ''
        for (let i = 0; i < frames.length; i++) {
          if (signal.aborted) return false
          const f = frames[i]
          const a = await pic(f.a)
          const b = f.b !== f.a ? await pic(f.b) : a
          const key = `${f.a}|${f.b}|${f.t.toFixed(4)}`
          if (key !== shown) {
            shown = key
            const gl = ctx2d(this.texLivery)
            gl.globalAlpha = 1
            gl.clearRect(0, 0, tw, th)
            gl.drawImage(a.livery, 0, 0)
            if (f.t > 0) {
              gl.globalAlpha = f.t
              gl.drawImage(b.livery, 0, 0)
              gl.globalAlpha = 1
            }
            // The material map can't be blended (each color is a material): it changes halfway.
            const region = f.t < 0.5 ? a.region : b.region
            const gr = ctx2d(this.texRegion)
            gr.fillStyle = this.doc.game === 'iracing' && !region ? `rgb(${DEFAULT_SPEC.join(',')})` : '#000'
            gr.fillRect(0, 0, this.texRegion.width, this.texRegion.height)
            if (region) gr.drawImage(region, 0, 0)
            v.updateLivery()
            v.updateRegion()
          }
          const step = steps[f.t < 0.5 ? f.a : f.b]
          const text: ShowcaseCaption | null = s.caption
            ? { title: step.label, sub: [step.note, `${(f.t < 0.5 ? f.a : f.b) + 1} of ${steps.length}`, step.ref === 'now' ? '' : step.date.slice(0, 10)].filter(Boolean).join('  |  '), alpha: captionAlpha(f) }
            : null
          await put(v.captureFrame(shot, f.spin, s.spin), text)
          onProgress((i + 1) / frames.length)
          if (i % 4 === 3) await yieldUi()
        }
      }
      v.endCapture()
      onProgress(1)
      const codec = writer.label
      const data = await writer.finish()
      writer = null
      await window.api.writeFile(path, data)
      await this.saveAppSettings({ photoMode: ph, showcase: s })
      const mb = data.length / 1048576
      this.toast(`Saved ${baseName(path)}.${ext} (${w} x ${h}, ${codec}, ${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB)`, 'ok', 6000)
      ok = true
    } catch (err) {
      console.error(err)
      this.toast(`Recording the video failed: ${(err as Error).message}`, 'error', 8000)
    } finally {
      writer?.close()
      v.endCapture()
      if (painted) {
        this.pending3D = { livery: true, region: true }
        this.apply3D()
      }
    }
    return ok
  }

  // ---------------------------------------------------------------- named versions

  /** Named versions of the open file, oldest first. */
  versions: VersionEntry[] = []
  versionsFolder: string | null = null
  /** What the Compare window shows first. */
  compareWith: { a: VersionRef; b: VersionRef } | null = null
  private versionImages = new Map<string, VersionImages>()
  private thumbUrls = new Map<string, string>()

  async loadVersions(): Promise<void> {
    const path = this.doc?.path
    const folder = path && /\.psd$/i.test(path) ? versionsFolder(path) : null
    if (folder !== this.versionsFolder) {
      for (const url of this.thumbUrls.values()) URL.revokeObjectURL(url)
      this.thumbUrls.clear()
      this.versionImages.clear()
    }
    this.versionsFolder = folder
    this.versions = folder ? await readVersions(folder) : []
    this.emit()
  }

  /** The label a new version gets unless one is typed: v1, then the last one's number plus one. */
  nextVersionLabel(): string {
    const last = this.versions[this.versions.length - 1]
    if (!last) return 'v1'
    const next = nextVersion(last.label)
    return next !== last.label ? next : `v${this.versions.length + 1}`
  }

  versionLabel(ref: VersionRef): string {
    return ref === 'now' ? 'Current' : (this.versions.find((e) => e.n === ref)?.label ?? `#${ref}`)
  }

  versionFile(file: string): string {
    return joinPath(this.versionsFolder!, file)
  }

  /** Saves the file, and keeps a copy of it under this name in the versions folder beside it. */
  async saveVersion(label: string, note = ''): Promise<boolean> {
    const doc = this.doc
    if (!doc) return false
    const name = label.trim() || this.nextVersionLabel()
    let saved: VersionEntry | null = null
    const ok = await this.save(false, async (bytes) => {
      const folder = versionsFolder(doc.path!)
      const list = await readVersions(folder)
      const n = list.reduce((m, e) => Math.max(m, e.n), 0) + 1
      const stem = versionStem(n, name)
      const e: VersionEntry = {
        n,
        label: name,
        note: note.trim(),
        date: new Date().toISOString(),
        psd: `${stem}.psd`,
        livery: `${stem} livery.png`,
        thumb: `${stem} thumb.png`,
        width: doc.width,
        height: doc.height,
        game: doc.game,
        layers: layerMarks(doc)
      }
      await window.api.writeFile(joinPath(folder, e.psd), bytes)
      await window.api.writeFile(joinPath(folder, e.livery), await encodeCanvas(this.liveryCanvas, 'png'))
      if (this.hasRegion) {
        e.region = `${stem} region.png`
        await window.api.writeFile(joinPath(folder, e.region), await encodeCanvas(this.regionCanvas, 'png'))
      }
      await window.api.writeFile(joinPath(folder, e.thumb), await encodeCanvas(this.versionThumb(), 'png'))
      list.push(e)
      await writeVersions(folder, list)
      this.versionsFolder = folder
      this.versions = list
      saved = e
    })
    if (ok && saved) this.toast(`Saved ${baseName(doc.path!)}.psd and version "${name}".`, 'ok')
    this.emit()
    return ok && !!saved
  }

  /** The car from the front three-quarter view when one is loaded, else the flat livery. */
  private versionThumb(): HTMLCanvasElement {
    const v = this.viewer
    if (v?.modelObject && this.doc?.game !== 'image') {
      this.flush3D()
      const [r] = v.renderViews(['front34'], 384, 216)
      if (r) return r
    }
    const src = this.liveryCanvas
    const k = Math.min(1, 256 / Math.max(src.width, src.height))
    return scaledCanvas(src, Math.max(1, Math.round(src.width * k)), Math.max(1, Math.round(src.height * k)))
  }

  /** A version's thumbnail as an object URL (null when its file is gone). */
  async versionThumbUrl(e: VersionEntry): Promise<string | null> {
    const path = this.versionFile(e.thumb)
    const hit = this.thumbUrls.get(path)
    if (hit) return hit
    if (!(await window.api.exists(path))) return null
    const f = await window.api.readFile(path)
    const url = URL.createObjectURL(new Blob([f.data as BlobPart], { type: 'image/png' }))
    this.thumbUrls.set(path, url)
    return url
  }

  /** Replaces the open file with a version. The file on disk is left as it is until it is saved. */
  async restoreVersion(n: number): Promise<boolean> {
    const doc = this.doc
    const e = this.versions.find((x) => x.n === n)
    if (!doc || !e || !doc.path) return false
    const r = await window.api.message({
      type: 'question',
      message: `Go back to "${e.label}"?`,
      detail: 'The open file is replaced by this version. The file on disk stays as it is until you save.',
      buttons: ['Go Back', 'Cancel'],
      defaultId: 0,
      cancelId: 1
    })
    if (r.response !== 0) return false
    if (!(await this.confirmDiscard())) return false
    const path = doc.path
    const name = doc.name
    const ok = await this.run(`Opening ${e.label}...`, async () => {
      const f = await window.api.readFile(this.versionFile(e.psd))
      const d = await openDocument(this.versionFile(e.psd), f.data)
      d.path = path
      d.name = name
      d.dirty = true
      this.setDocument(d, true)
      this.toast(`Reverted to "${e.label}".`, 'ok')
      return true
    })
    return !!ok
  }

  /** Moves a version's files to the trash and takes it off the list. */
  async removeVersion(n: number): Promise<boolean> {
    const folder = this.versionsFolder
    const e = this.versions.find((x) => x.n === n)
    if (!folder || !e) return false
    const bin = /Windows/i.test(navigator.userAgent) ? 'Recycle Bin' : 'Trash'
    const r = await window.api.message({
      type: 'warning',
      message: `Remove version "${e.label}"?`,
      detail: `Its PSD and pictures go to the ${bin}.`,
      buttons: ['Remove', 'Cancel'],
      defaultId: 1,
      cancelId: 1
    })
    if (r.response !== 0) return false
    const files = [e.psd, e.livery, e.region, e.thumb].filter((f): f is string => !!f).map((f) => joinPath(folder, f))
    for (const f of files) if (await window.api.exists(f)) await window.api.trashFile(f)
    if (await window.api.exists(joinPath(folder, e.psd))) {
      this.toast(`Couldn't move "${e.label}" to the ${bin}.`, 'error', 7000)
      return false
    }
    const list = (await readVersions(folder)).filter((x) => x.n !== n)
    await writeVersions(folder, list)
    this.versions = list
    this.versionImages.delete(`${folder}|${n}`)
    this.emit()
    return true
  }

  showVersionFile(n: number): void {
    const e = this.versions.find((x) => x.n === n)
    if (e) void window.api.showItem(this.versionFile(e.psd))
  }

  openCompare(a?: VersionRef, b?: VersionRef): void {
    if (!this.doc) return
    if (!this.versions.length) {
      this.toast('No saved versions.', 'info', 4000)
      return
    }
    this.commitTransform()
    this.compareWith = { a: a ?? this.versions[this.versions.length - 1].n, b: b ?? 'now' }
    this.dialog = 'compare'
    this.emit()
  }

  /** A version's flat livery and material map; for 'now', the open file's. */
  async loadVersionImages(ref: VersionRef): Promise<VersionImages | null> {
    if (ref === 'now') {
      this.compositeNow()
      return { livery: this.liveryCanvas, region: this.hasRegion ? this.regionCanvas : null }
    }
    const e = this.versions.find((x) => x.n === ref)
    if (!e || !this.versionsFolder) return null
    const key = `${this.versionsFolder}|${ref}`
    const hit = this.versionImages.get(key)
    if (hit) return hit
    const load = async (file?: string): Promise<HTMLCanvasElement | null> => {
      if (!file) return null
      const path = this.versionFile(file)
      if (!(await window.api.exists(path))) return null
      const f = await window.api.readFile(path)
      return decodeImage(path, f.data)
    }
    const livery = await load(e.livery)
    if (!livery) return null
    const out = { livery, region: await load(e.region) }
    // Each is a full-size picture: keep the last few.
    if (this.versionImages.size >= 4) this.versionImages.delete(this.versionImages.keys().next().value!)
    this.versionImages.set(key, out)
    return out
  }

  versionMarks(ref: VersionRef): LayerMarks | null {
    if (ref === 'now') return this.doc ? layerMarks(this.doc) : null
    return this.versions.find((x) => x.n === ref)?.layers ?? null
  }

  /** Layer changes from a to b. */
  versionChanges(a: VersionRef, b: VersionRef): LayerChange[] | null {
    const ma = this.versionMarks(a)
    const mb = this.versionMarks(b)
    return ma && mb ? diffLayers(ma, mb) : null
  }

  /** Renders the car painted with the given livery; the open file's paint goes back on after. */
  renderCarWith(img: VersionImages, views: CameraView[], width: number, height: number): HTMLCanvasElement[] {
    const v = this.viewer
    if (!v?.modelObject) return []
    this.flush3D()
    const gl = ctx2d(this.texLivery)
    gl.imageSmoothingQuality = 'high'
    gl.clearRect(0, 0, this.texLivery.width, this.texLivery.height)
    gl.drawImage(img.livery, 0, 0, this.texLivery.width, this.texLivery.height)
    const gr = ctx2d(this.texRegion)
    gr.fillStyle = this.doc?.game === 'iracing' && !img.region ? `rgb(${DEFAULT_SPEC.join(',')})` : '#000'
    gr.fillRect(0, 0, this.texRegion.width, this.texRegion.height)
    if (img.region) gr.drawImage(img.region, 0, 0, this.texRegion.width, this.texRegion.height)
    v.updateLivery()
    v.updateRegion()
    try {
      return v.renderViews(views, width, height)
    } finally {
      this.pending3D = { livery: true, region: true }
      this.apply3D()
    }
  }

  /** Two versions side by side (and their differences) in one PNG. */
  async exportCompare(a: VersionRef, b: VersionRef, view: CameraView | 'flat', withDiff: boolean): Promise<boolean> {
    const doc = this.doc
    if (!doc) return false
    const la = this.versionLabel(a)
    const lb = this.versionLabel(b)
    const clean = (s: string): string => s.replace(/[^\w.-]+/g, '')
    const path = await window.api.saveDialog(`${doc.name}_${clean(la)}_vs_${clean(lb)}.png`, [{ name: 'PNG', extensions: ['png'] }], this.versionsFolder ?? undefined)
    if (!path) return false
    let ok = false
    await this.run('Saving the comparison...', async () => {
      const ia = await this.loadVersionImages(a)
      const ib = await this.loadVersionImages(b)
      if (!ia || !ib) throw new Error('a version\'s pictures are missing')
      const o: SheetOptions = {
        title: doc.name,
        subtitle: `${la}  vs  ${lb}`,
        version: '',
        designer: this.app?.approvalSheet?.designer ?? '',
        notes: '',
        date: today(),
        views: [],
        texture: false,
        tiles: withDiff ? 3 : 2,
        width: 3840,
        height: 2160
      }
      const L = sheetLayout(o)
      const bg = this.app?.background3D ?? '#2a2c31'
      let tiles: HTMLCanvasElement[]
      let diff: ReturnType<typeof pixelDiff> | null = null
      if (view === 'flat') {
        const fb = ib.livery
        const fa = scaledCanvas(ia.livery, fb.width, fb.height)
        tiles = [fitInto(fa, L.tileW, L.tileH, '#26282d'), fitInto(fb, L.tileW, L.tileH, '#26282d')]
        if (withDiff) {
          diff = pixelDiff(fa, fb)
          tiles.push(fitInto(diff.image, L.tileW, L.tileH, '#26282d'))
        }
      } else {
        const [ra] = this.renderCarWith(ia, [view], L.tileW, L.tileH)
        const [rb] = this.renderCarWith(ib, [view], L.tileW, L.tileH)
        if (!ra || !rb) throw new Error('open the 3D view to render the car')
        tiles = [ra, rb]
        if (withDiff) {
          diff = pixelDiff(ra, rb)
          tiles.push(diff.image)
        }
      }
      const sheet = composeSheet(o, tiles, null, bg, [la, lb, 'Pixels that differ'])
      if (diff) {
        // The free cell lists what changed, layer by layer.
        const changes = this.versionChanges(a, b)
        const pct = (diff.changed / diff.total) * 100
        const lines = [diff.changed ? `${pct < 0.01 ? '<0.01' : pct < 10 ? pct.toFixed(2) : pct.toFixed(1)}% of the pixels differ` : 'No pixels differ', '']
        if (!changes) lines.push('No layer list for one of these versions.')
        else if (!changes.length) lines.push('No layer changes.')
        else for (const c of changes) lines.push(`${c.path}:  ${changeText(c)}`)
        drawTextTile(sheet, o, 3, 'Changes', lines)
      }
      await window.api.writeFile(path, await encodeCanvas(sheet, 'png'))
      this.toast(`Saved ${baseName(path)}.png`, 'ok')
      ok = true
    })
    return ok
  }

  // ---------------------------------------------------------------- roster

  private rosterRestore: (() => void) | null = null
  /** The roster row shown in the editor while the roster window is open. */
  rosterPreviewRow: number | null = null

  rosterFields(): RosterFields | null {
    return this.doc ? rosterFields(this.doc) : null
  }

  /** Shows a row's car in 2D and 3D until another row, or none, is picked. */
  previewRosterRow(r: Roster | null, i: number | null): void {
    const doc = this.doc
    if (!doc) return
    this.rosterRestore?.()
    this.rosterRestore = null
    this.rosterPreviewRow = null
    if (r && i !== null && r.rows[i]) {
      this.commitTransform()
      this.rosterRestore = applyRosterRow(doc, r, i)
      this.rosterPreviewRow = i
    }
    this.emit()
  }

  /** Keeps the table with the file (saved in the PSD). */
  setRoster(r: Roster | undefined): void {
    const doc = this.doc
    if (!doc) return
    const keep = r && r.rows.length ? r : undefined
    if (JSON.stringify(keep ?? null) === JSON.stringify(doc.roster ?? null)) return
    doc.roster = keep
    doc.dirty = true
    this.sendDirty(true)
    this.emit()
  }

  /**
   * One set of files per row: LMU's two TGAs, iRacing's paint and spec map, or a PNG. With a
   * fleet sheet, also one image of every car from the 3/4 front.
   */
  async exportRoster(r: Roster, rows: number[], o: RosterExport, sheetTo?: string): Promise<RosterResult | null> {
    const doc = this.doc
    if (!doc) return null
    await this.previewTeamRow(null, null)
    this.commitTransform()
    // The team's own drivers or lineups, each with the layers unlinked for it where it has them.
    const profiles = doc.team && r === doc.roster ? this.teamProfiles() : null
    const shownProfile = this.teamView?.id ?? null
    if (profiles) await this.loadTeamImages()
    const base = this.lmuDefaultName()
    const jobs: { i: number; name: string }[] = []
    const skipped: number[] = []
    const seen = new Set<string>()
    for (const i of rows) {
      let name = o.target === 'iracing' ? iracingRowId(r, i) : lmuRowName(r, i, base)
      if (!name || (o.target === 'iracing' && seen.has(name))) {
        skipped.push(i)
        continue
      }
      for (let k = 2, n0 = name; seen.has(name.toLowerCase()); k++) name = `${n0}_${k}`
      seen.add(name.toLowerCase())
      jobs.push({ i, name })
    }
    if (!jobs.length) {
      this.toast(o.target === 'iracing' ? 'No row has an iRacing ID (an "id" column, numbers only).' : 'No rows to export.', 'error', 7000)
      return null
    }
    let folder = o.folder
    if (o.target === 'iracing') {
      const s = o.iracing!
      const names = iracingFileNames(s.kind, jobs[0].name)
      if (names.inCarFolder && !s.carFolder.trim()) {
        this.toast("Choose the car's paint folder.", 'error', 5000)
        return null
      }
      folder = names.inCarFolder ? joinPath(o.folder, s.carFolder.trim()) : o.folder
    }
    if (!folder) {
      this.toast('Choose a folder to export to.', 'error', 5000)
      return null
    }
    const v = this.viewer?.modelObject ? this.viewer : null
    let sheetPath: string | null = null
    if (o.sheet && v) {
      sheetPath = sheetTo ?? (await window.api.saveDialog(`${base}_roster_sheet.png`, [{ name: 'PNG', extensions: ['png'] }], o.target === 'iracing' ? (this.app?.exportFolder ?? undefined) : folder))
    }
    const sheetOpts: SheetOptions = {
      title: base,
      subtitle: `${jobs.length} car${jobs.length === 1 ? '' : 's'}  |  ${doc.game === 'iracing' ? 'iRacing' : doc.game === 'acc' ? 'Assetto Corsa Competizione' : 'Le Mans Ultimate'}`,
      version: this.app?.approvalSheet?.version ?? '',
      designer: this.app?.approvalSheet?.designer ?? '',
      notes: '',
      date: today(),
      views: jobs.map(() => 'front34' as const),
      texture: false,
      width: jobs.length > 12 ? 3840 : 1920,
      height: jobs.length > 12 ? 2160 : 1080
    }
    const L = sheetLayout(sheetOpts)
    const tiles: HTMLCanvasElement[] = []
    const labels: string[] = []
    const written: string[] = []
    const label = `Exporting ${jobs.length} car${jobs.length === 1 ? '' : 's'}...`
    // ACC into its Customs\Liveries folder: the cars are installed with car files.
    const accInto = o.target === 'acc' && /^liveries$/i.test(baseName(folder.replace(/[\\/]+$/, ''))) ? { customs: customsFromPick(folder), modelType: await this.accCarOfDoc() } : null
    const packages: string[] = []
    let done = false
    // Each car's accent color, swapped in through a Livery Colors session (the Team Set window's, or one just for this).
    await this.loadTeamFlags(r)
    const ownColors = !!r.accent && !this.liveryColors && !!this.beginLiveryColors()
    const dirty = doc.dirty
    this.leaveTeamProfile()
    await this.run(label, async () => {
      for (const [n, j] of jobs.entries()) {
        this.busy = `Exporting car ${n + 1} of ${jobs.length}...`
        this.emit()
        await yieldUi()
        if (this.liveryColors) await this.previewLiveryColors(this.accentTargets(r, j.i), ACCENT_TOLERANCE)
        const pid = profiles?.[j.i]?.id
        const restore = pid && this.enterTeamProfile(pid) ? () => this.leaveTeamProfile() : applyRosterRow(doc, r, j.i)
        try {
          this.compositeNow()
          if (o.target === 'acc' && accInto) {
            // Customs\Liveries: install as Install in ACC does (car file with this car's number, old DDS removed).
            const v = rowValues(r, j.i)
            const res = await window.api.accInstall({
              customs: accInto.customs,
              skinName: j.name,
              modelType: accInto.modelType ?? undefined,
              raceNumber: accRaceNumber(v.number || v.no),
              file: 'decals',
              png: await encodeCanvas(scaledCanvas(this.liveryCanvas, o.size, o.size), 'png'),
              material: doc.accMaterial ? accMaterialJson(doc.accMaterial) : undefined
            })
            written.push(...res.written)
          } else if (o.target === 'acc') {
            const dir = joinPath(folder, j.name)
            await window.api.writeFile(joinPath(dir, 'decals.png'), await encodeCanvas(scaledCanvas(this.liveryCanvas, o.size, o.size), 'png'))
            written.push(`${j.name}/decals.png`)
          } else if (o.target === 'lmu') {
            const b = this.lmuBytes(o.size, o.snap)
            const res = await window.api.exportLmu({ folder, baseName: j.name, livery: b.livery, region: b.region })
            written.push(baseName(res.liveryPath) + '.tga')
          } else if (o.target === 'iracing') {
            written.push(...(await this.writeIracingFiles(folder, o.iracing!, j.name)))
          } else {
            await window.api.writeFile(joinPath(folder, `${j.name}.png`), await encodeCanvas(scaledCanvas(this.liveryCanvas, o.size, o.size), 'png'))
            written.push(`${j.name}.png`)
          }
          if (sheetPath && v) {
            this.flush3D()
            tiles.push(v.renderViews(['front34'], L.tileW, L.tileH)[0])
            labels.push(rowLabel(r, j.i))
          }
          if (o.share) {
            const values = rowValues(r, j.i)
            const name = cleanShareName(o.target === 'iracing' ? `${base}_${values.number || values.no || j.name}` : j.name)
            const drivers = Object.keys(values).filter((k) => /^driver/.test(k) && values[k].trim()).map((k) => values[k].trim())
            const notes = [rowLabel(r, j.i) !== `Row ${j.i + 1}` ? `Car ${rowLabel(r, j.i)}` : '', drivers.length ? `Drivers: ${drivers.join(', ')}` : '', o.target === 'iracing' ? `iRacing ID: ${j.name}` : ''].filter(Boolean).join('\r\n')
            const zip = await this.sharePackageZip({ name, designer: o.share.designer, notes, size: o.size, psd: false, flat: true, renders: o.share.renders }, o.target === 'iracing' ? 'iracing' : o.target === 'acc' ? 'acc' : 'lmu', { raceNumber: accRaceNumber(values.number || values.no) })
            const path = joinPath(o.share.folder, `${name}.zip`)
            await window.api.writeFile(path, zip.data)
            packages.push(`${name}.zip`)
          }
        } finally {
          restore()
        }
      }
      if (this.liveryColors) await this.previewLiveryColors({}, ACCENT_TOLERANCE)
      this.compositeNow()
      this.flush3D()
      if (sheetPath && tiles.length) {
        const sheet = composeSheet(sheetOpts, tiles, null, this.app?.background3D ?? '#2a2c31', labels)
        await window.api.writeFile(sheetPath, await encodeCanvas(sheet, 'png'))
      }
      if (o.target === 'lmu') await this.saveAppSettings({ exportFolder: o.folder, exportSize: o.size as 4096 | 2048, snapRegionColors: o.snap })
      if (o.target === 'iracing') await this.saveAppSettings({ iracingPaintFolder: o.folder, lastIracingExport: o.iracing! })
      if (o.target === 'acc') await this.saveAppSettings({ accLiveriesFolder: o.folder })
      if (o.share) await this.saveAppSettings({ sharePackage: { ...this.app?.sharePackage, designer: o.share.designer, psd: this.app?.sharePackage?.psd ?? false, flat: this.app?.sharePackage?.flat ?? true, renders: o.share.renders } })
      done = true
    })
    if (ownColors) this.endLiveryColors(false)
    if (shownProfile) this.enterTeamProfile(shownProfile)
    this.compositeNow()
    doc.dirty = dirty
    if (!done) return null
    const skip = skipped.length ? ` Skipped row${skipped.length === 1 ? '' : 's'} ${skipped.map((i) => i + 1).join(', ')}: ${o.target === 'iracing' ? 'no iRacing ID, or an ID already used' : 'no name'}.` : ''
    this.toast(`Exported ${jobs.length} car${jobs.length === 1 ? '' : 's'} (${written.length} files)${packages.length ? `, ${packages.length} share package${packages.length === 1 ? '' : 's'}` : ''}${sheetPath ? ' and the fleet sheet' : ''} at ${fmtTime()}.${skip}`, skipped.length ? 'error' : 'ok', 9000)
    return { written, skipped, folder, sheet: sheetPath, packages }
  }

  // ---------------------------------------------------------------- follow a file

  async followDialog(): Promise<void> {
    const p = await window.api.pickPath('livery', this.doc?.path ?? this.app?.exportFolder ?? undefined)
    if (p) await this.startFollow(p)
  }

  async startFollow(path: string): Promise<void> {
    const paths = [path]
    const region = /\.tga$/i.test(path) ? await import('../io/files').then((m) => m.findRegionFile(path)) : null
    if (region) paths.push(region)
    await this.openPath(path)
    await window.api.watchStart(paths)
    this.followPath = path
    this.toast(`Following ${baseName(path)}.`, 'ok', 4000)
    this.emit()
  }

  async stopFollow(): Promise<void> {
    await window.api.watchStop()
    this.followPath = null
    this.emit()
  }

  private async onFollowChanged(paths: string[]): Promise<void> {
    if (!this.followPath || this.followReloading) return
    const path = this.followPath
    try {
      const f = await window.api.readFile(path)
      const doc = await openDocument(path, f.data)
      const activeName = this.activeLayer?.name
      this.setDocument(doc, true)
      if (activeName) for (const { layer } of doc.walk()) if (layer.name === activeName) this.activeId = layer.id
      this.toast(`Updated from ${baseName(paths[0] ?? path)} at ${fmtTime()}`, 'ok', 2500)
    } catch (err) {
      this.toast(`Couldn't reload ${baseName(path)}: ${(err as Error).message}`, 'error')
    }
  }

  // ---------------------------------------------------------------- Photoshop live link

  private onLiveFrame(h: LiveLinkFrameHeader, pixels: Uint8Array): void {
    let doc = this.doc
    const name = `${h.docName} (Photoshop live)`
    if (!doc || this.liveDocName !== name || doc.width !== h.width || doc.height !== h.height) {
      doc = new LiveryDocument(h.width, h.height, name)
      const liv = makePixelLayer('Livery (from Photoshop)', createCanvas(h.width, h.height))
      const reg = makeGroup('Region', [makePixelLayer('Region (from Photoshop)', createCanvas(h.width, h.height))])
      reg.role = 'region'
      reg.visible = false
      reg.open = false
      doc.root.children = [liv, reg]
      this.liveDocName = name
      this.setDocument(doc)
    }
    const target = h.kind === 'region' ? (doc.regionRoot() as GroupLayer).children[0] : doc.root.children[0]
    if (target.kind !== 'pixel') return
    const arr = new Uint8ClampedArray(h.width * h.height * 4)
    arr.set(pixels.subarray(0, arr.length))
    const img = new ImageData(arr, h.width, h.height)
    ctx2d(target.canvas).putImageData(img, 0, 0)
    doc.changed('pixels', target, false)
  }

  // ---------------------------------------------------------------- 3D model

  async loadModelDialog(): Promise<void> {
    const f = await window.api.pickPath('model')
    if (f) await this.loadModelPath(f)
  }

  async loadModelPath(path: string, profile?: { flipV: boolean; uvChannel: number; parts: Record<string, PartRole>; rotation?: [number, number, number] }, message = 'Model loaded.'): Promise<void> {
    await this.run(`Loading ${baseName(path)}...`, async () => {
      const m = await loadModel(path)
      const flipY = profile?.flipV ? !m.flipY : m.flipY
      if (profile?.rotation) m.object.rotation.set(...profile.rotation)
      // The bundled cars are modelled nose to +z. The viewer's views and the mirror tools expect
      // the nose at +x (the width along z), so they are turned to face that way.
      else if (this.fleet.some((car) => car.path === path)) m.object.rotation.set(0, Math.PI / 2, 0)
      this.applyModel(m.object, flipY, (profile?.uvChannel ?? 0) as 0 | 1, baseName(path), path, m.format, profile?.parts)
      for (const w of m.warnings) this.toast(w, 'error', 6000)
      await this.saveAppSettings({ lastModelPath: path })
      await this.rememberCarModel(path)
      if (!profile) this.toast(message, 'info', 3000)
    })
  }

  private applyModel(object: THREE.Object3D, flipY: boolean, uvChannel: 0 | 1, name: string, path: string | null, format: string, roles?: Record<string, PartRole>): void {
    this.model = { name, path, flipY, uvChannel, format, parts: [] }
    if (!this.viewer) {
      this.pendingModel = { object, flipY, uvChannel, roles }
      this.emit()
      return
    }
    this.model.parts = this.viewer.setModel(object, { flipY, uvChannel, roles })
    this.selectionOnCar = undefined
    this.refreshDecals()
    this.scheduleSharpness()
    this.emit()
  }

  setModelOptions(patch: { flipY?: boolean; uvChannel?: 0 | 1 }): void {
    const v = this.viewer
    const m = this.model
    if (!v || !m) return
    Object.assign(m, patch)
    v.liveryTexture.flipY = m.flipY
    v.regionTexture.flipY = m.flipY
    v.liveryTexture.channel = m.uvChannel
    v.regionTexture.channel = m.uvChannel
    ;(v as unknown as { flipY: boolean }).flipY = m.flipY
    v.liveryTexture.needsUpdate = true
    v.regionTexture.needsUpdate = true
    v.liveryMaterial.needsUpdate = true
    v.requestRender()
    this.refreshDecals(true)
    this.selectionOnCar = undefined
    this.emit()
  }

  setPartRole(key: string, role: PartRole): void {
    this.viewer?.setPartRole(key, role)
    if (this.model && this.viewer) this.model.parts = this.viewer.partInfo()
    this.refreshDecals(true)
    this.emit()
  }

  /** Remembers this model for the open template (by file name). */
  async linkModelToTemplate(): Promise<void> {
    const doc = this.doc
    const m = this.model
    if (!doc || !m?.path || !this.app) return
    const roles: Record<string, PartRole> = {}
    for (const p of m.parts) roles[p.key] = p.role
    const id = templateKey(doc.name)
    const profiles = { ...this.app.carProfiles }
    profiles[id] = {
      id,
      name: doc.name,
      modelPath: m.path,
      templates: [doc.name],
      flipV: m.flipY !== (/\.(glb|gltf)$/i.test(m.path) ? false : true),
      uvChannel: m.uvChannel,
      parts: roles,
      rotation: this.viewer?.modelRotation() ?? [0, 0, 0],
      scale: 1
    }
    await this.saveAppSettings({ carProfiles: profiles })
    this.toast(`"${m.name}" opens with ${doc.name} from now on.`, 'ok')
  }

  /** Adds Wire and Mask layers drawn from the loaded model's UVs. */
  generateGuides(): void {
    const doc = this.doc
    const v = this.viewer
    const m = this.model
    if (!doc || !v || !m) return
    const root = (v as unknown as { model: THREE.Object3D | null }).model
    if (!root) return
    const liveryMeshes = new Set(m.parts.filter((p) => p.role === 'livery').map((p) => p.key))
    let i = 0
    const keys = new Map<THREE.Mesh, string>()
    root.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (mesh.isMesh) keys.set(mesh, m.parts[i++]?.key ?? '')
    })
    const opts = { width: doc.width, height: doc.height, flipY: m.flipY, uvChannel: m.uvChannel, include: (mesh: THREE.Mesh) => liveryMeshes.has(keys.get(mesh) ?? '') }
    const wire = makePixelLayer('Wire (from model)', drawUvWire(root, opts, Math.max(1, doc.width / 2730)))
    wire.role = 'guide'
    wire.opacity = 0.5
    const mask = makeFill('Mask (Disable for export) (from model)', 38, 38, 40)
    mask.role = 'exportMask'
    mask.mask = { canvas: coverageToOutsideMask(drawUvCoverage(root, opts, 8)), x: 0, y: 0, defaultColor: 0, disabled: false }
    this.structural('Generate UV Guides', () => {
      doc.root.children.push(wire, mask)
    })
    this.invalidateOverlay()
  }

  private panelCache: { surf: Surface; edges: PanelEdges } | null = null

  /** The loaded model's open edges, creases and UV island borders on this file, or null with no model. */
  panelEdges(): PanelEdges | null {
    const surf = this.decalSurface()
    if (!surf || !surf.count) return null
    if (this.panelCache?.surf === surf) return this.panelCache.edges
    const edges = findPanelEdges(surf)
    this.panelCache = { surf, edges }
    return edges
  }

  /** Layer > Panel Lines From Model: opens the dialog, or says why it can't. */
  panelLinesDialog(): void {
    if (!this.doc) return
    if (!this.panelEdges()) return this.toast('Load the car model first: panel lines are read from its 3D shape.', 'error', 5000)
    this.dialog = 'panel-lines'
    this.emit()
  }

  /** Adds the panel and shut lines read from the model as a new layer (inside the selection if there is one). */
  addPanelLines(o: PanelLineOptions, style: PanelLineStyle): PixelLayer | null {
    const doc = this.doc
    const edges = this.panelEdges()
    if (!doc || !edges) return null
    if (!countKept(edges, o)) {
      this.toast('No lines match these settings. Turn on more kinds of edge or lower the crease angle.', 'info', 5000)
      return null
    }
    const c = createCanvas(doc.width, doc.height)
    const g = ctx2d(c)
    drawPanelLines(g, edges, o, style)
    if (this.selection) {
      g.globalCompositeOperation = 'destination-in'
      g.drawImage(this.selection.mask(), 0, 0)
    }
    this.commitTransform()
    return this.newLayer('Panel lines (from model)', c, 0, 0, 'Panel Lines From Model')
  }

  // ---------------------------------------------------------------- seam check

  /** Seam Check: the seams of the loaded car and where the design breaks across them. */
  seamCheck: SeamCheckState | null = null
  private seamCache: { surf: Surface; seams: Seams } | null = null

  /** The loaded car's UV seams, found once per model. */
  private carSeams(): { surf: Surface; seams: Seams } | null {
    const surf = this.decalSurface()
    if (!surf || !surf.count) return null
    if (this.seamCache?.surf === surf) return this.seamCache
    this.seamCache = { surf, seams: findSeams(surf) }
    return this.seamCache
  }

  private seamImage: { doc: LiveryDocument; version: number; img: { data: Uint8ClampedArray; w: number; h: number } } | null = null

  /** The livery as the car shows it, read once per change. */
  private seamPixels(doc: LiveryDocument): { data: Uint8ClampedArray; w: number; h: number } {
    this.compositeNow()
    const c = this.seamImage
    if (c && c.doc === doc && c.version === doc.version) return c.img
    const img = { data: ctx2d(this.liveryCanvas, true).getImageData(0, 0, doc.width, doc.height).data, w: doc.width, h: doc.height }
    this.seamImage = { doc, version: doc.version, img }
    return img
  }

  /** Layer > Seam Check: opens the window and checks the livery, or says why it can't. */
  seamCheckDialog(): void {
    if (!this.doc) return
    if (!this.viewer?.modelObject) return this.toast('Load the car model first: Seam Check reads the seams from its 3D shape.', 'error', 5000)
    this.commitTransform()
    this.seamCheck = this.seamCheck ?? { report: null, tolerance: DEFAULT_TOLERANCE, band: 0, showAll: false, keepSmaller: false, focus: null, fixed: null }
    this.dialog = 'seam-check'
    this.emit()
    void this.runSeamCheck()
  }

  /** Checks the livery as it is now against the car's seams and shows the breaks on the car. */
  async runSeamCheck(): Promise<void> {
    const st = this.seamCheck
    const doc = this.doc
    if (!st || !doc) return
    await this.run('Checking seams...', async () => {
      const c = this.carSeams()
      if (!c) throw new Error('the car model has no livery parts')
      const img = this.seamPixels(doc)
      st.report = checkSeams(c.surf, c.seams, img, { tolerance: st.tolerance })
      if (!st.band) st.band = Math.max(8, Math.round(Math.max(doc.width, doc.height) / 48))
      if (st.focus !== null && !st.report.broken.some((b) => b.id === st.focus)) st.focus = null
      this.showSeamOverlay()
    })
  }

  /** Changes Seam Check's settings; a new tolerance checks again. */
  setSeamCheck(patch: Partial<Pick<SeamCheckState, 'tolerance' | 'band' | 'showAll' | 'keepSmaller'>>): void {
    const st = this.seamCheck
    if (!st) return
    const again = patch.tolerance !== undefined && patch.tolerance !== st.tolerance
    Object.assign(st, patch)
    if (again) void this.runSeamCheck()
    else this.showSeamOverlay()
    this.emit()
  }

  private showSeamOverlay(): void {
    const st = this.seamCheck
    const c = this.seamCache
    const v = this.viewer
    if (!v) return
    if (!st?.report || !c || c.surf !== this.decalSurface()) return v.setSeamOverlay(null)
    v.setSeamOverlay(seamRibbons(c.surf, c.seams, st.report, { all: st.showAll, focus: st.focus }))
  }

  /** Turns the 3D view to a broken seam and marks it. */
  showSeam(info: SeamInfo): void {
    const st = this.seamCheck
    const c = this.seamCache
    const v = this.viewer
    if (!st || !c || !v) return
    st.focus = info.id
    this.showSeamOverlay()
    const at = new THREE.Vector3(...info.center)
    const n = new THREE.Vector3(...info.normal)
    // Some models' normals point in: look from the outside of the car.
    if (n.dot(at.clone().sub(c.surf.bounds.getCenter(new THREE.Vector3()))) < 0) n.negate()
    v.lookAtModelPoint(at, n, c.seams.size * 0.3)
    this.emit()
  }

  /**
   * Fixes the broken seams (or one) through the 3D car: a new layer above the design carries the
   * kept side's paint across each seam onto the other side, fading into that side's own paint.
   * Logos, text and paint stay as they were, so the fix can be hidden, deleted or made again.
   */
  async fixSeams(only?: number): Promise<void> {
    const st = this.seamCheck
    const doc = this.doc
    if (!st?.report || !doc) return
    const c = this.carSeams()
    if (!c) return
    const before = only === undefined ? st.report.broken.length : 1
    if (!st.report.broken.length) return this.toast('No seams break the design.', 'info', 3000)
    const mark = this.history.mark
    let wrapped = 0
    let made: PixelLayer | null = null
    await this.run('Fixing seams...', async () => {
      // Logos, shapes and type laid flat across a seam are drawn again wrapped to the car, so
      // they carry on across the seam exactly, as if placed on the car.
      const ids = new Set((only === undefined ? st.report!.broken : st.report!.broken.filter((b) => b.id === only)).map((b) => b.id))
      for (const l of this.layersOnSeams(c, ids)) {
        this.setLogoWrap(l, true)
        if (l.source?.decal) wrapped++
      }
      let img = this.seamPixels(doc)
      if (wrapped) st.report = checkSeams(c.surf, c.seams, img, { tolerance: st.tolerance })
      const still = st.report!.broken.filter((b) => ids.has(b.id))
      if (!still.length) return
      // Paint that breaks at a seam: the kept side's paint carried across on a new layer.
      img = this.seamPixels(doc)
      const map = buildHeal(c.surf, c.seams, st.report!, img, { band: st.band, tolerance: st.tolerance, keepSmaller: st.keepSmaller, only: new Set(still.map((b) => b.id)) })
      const fix = healLayer(map, img)
      if (!fix) return
      const canvas = createCanvas(fix.w, fix.h)
      ctx2d(canvas).putImageData(new ImageData(fix.data, fix.w, fix.h), 0, 0)
      const layer = makePixelLayer(only === undefined ? 'Seam fix' : 'Seam fix (one seam)', canvas, fix.x, fix.y)
      this.structural('Fix Seams', () => {
        // Over the design, under the template's own parts (stickers, Levels, wire, material map).
        const kids = doc.root.children
        let at = 0
        for (let i = 0; i < kids.length; i++) if (!kids[i].role && !isTemplateItem(kids[i])) at = i + 1
        kids.splice(at, 0, layer)
        this.activeId = layer.id
        this.editMask = false
      })
      made = layer
    })
    this.history.joinSince(mark, 'Fix Seams')
    await this.runSeamCheck()
    const after = st.report?.broken.length ?? 0
    const parts: string[] = []
    if (wrapped) parts.push(`Wrapped ${wrapped} logo${wrapped === 1 ? '' : 's'} to the car so ${wrapped === 1 ? 'it carries' : 'they carry'} on across the seam.`)
    if (made) parts.push(`Carried the paint across ${only === undefined ? `the seams` : 'the seam'} on a new layer, "${(made as PixelLayer).name}". Hide or delete it to take the fix off.`)
    if (!wrapped && !made) parts.push('Nothing could be carried across.')
    parts.push(after ? `${after} seam${after === 1 ? '' : 's'} still break${after === 1 ? 's' : ''} the design.` : 'No seams break the design now.')
    void before
    st.fixed = parts.join(' ')
    this.emit()
  }

  /** Flat logos, shapes and type (not wrapped to the car) with paint on either side of these seams. */
  private layersOnSeams(c: { surf: Surface; seams: Seams }, ids: Set<number>): PixelLayer[] {
    const doc = this.doc
    if (!doc) return []
    const edges = c.seams.edges.filter((e) => ids.has(e.seam))
    const out: PixelLayer[] = []
    for (const { layer: l } of doc.walk()) {
      if (l.kind !== 'pixel' || !l.visible || l.role || this.isTemplatePart(l) || l.locked) continue
      if (!(l.source || l.textData) || l.source?.decal) continue
      const cw = l.canvas.width
      const ch = l.canvas.height
      if (!cw || !ch) continue
      let data: Uint8ClampedArray | null = null
      const alphaAt = (x: number, y: number): number => {
        const px = Math.floor(x - l.x)
        const py = Math.floor(y - l.y)
        if (px < 0 || py < 0 || px >= cw || py >= ch) return 0
        data ??= ctx2d(l.canvas, true).getImageData(0, 0, cw, ch).data
        return data[(py * cw + px) * 4 + 3]
      }
      let hits = 0
      for (const e of edges) {
        for (let k = 0; k < 4 && hits < 3; k++) {
          const [ax, ay, bx, by] = sidePoints(c.surf, e, (k + 0.5) / 4, 2)
          if (alphaAt(ax, ay) > 64 || alphaAt(bx, by) > 64) hits++
        }
        if (hits >= 3) break
      }
      if (hits >= 3) out.push(l)
    }
    return out
  }

  /** Closes Seam Check and takes its marks off the car. */
  closeSeamCheck(): void {
    this.viewer?.setSeamOverlay(null)
    if (this.seamCheck) {
      this.seamCheck.report = null
      this.seamCheck.focus = null
      this.seamCheck.fixed = null
    }
    this.seamImage = null
    if (this.dialog === 'seam-check') this.dialog = null
    this.emit()
  }

  // ---------------------------------------------------------------- template updates

  /** A newer template read for File > Update Template, with what would change. */
  templateUpdate: TemplateUpdate | null = null

  async updateTemplateDialog(path?: string): Promise<void> {
    const doc = this.doc
    if (!doc) return
    const f = path ?? (await window.api.pickPath('template', this.app?.templatesFolder ?? undefined))
    if (!f) return
    await this.run(`Reading ${baseName(f)}...`, async () => {
      const tpl = await openDocument(f, (await window.api.readFile(f)).data)
      if (tpl.width !== doc.width || tpl.height !== doc.height) {
        this.toast(`Could not update the template because "${baseName(f)}" is ${tpl.width} x ${tpl.height} and this file is ${doc.width} x ${doc.height}.`, 'error', 8000)
        return
      }
      this.commitTransform()
      const a = islandMaskOf(doc)
      const b = islandMaskOf(tpl)
      const layout = a && b ? compareLayouts(a, b) : null
      const rows = planRows(doc, tpl)
      const cars = await this.updateCars(doc, tpl, f)
      const car: CarTransfer = { ...cars, status: 'idle', progress: 0, message: '' }
      const carChoices = await this.updateCarChoices([cars.oldPath, cars.newPath])
      this.templateUpdate = { path: f, name: baseName(f), tpl, rows, layout, car, carChoices }
      this.dialog = 'update-template'
      if (car.oldPath && car.newPath && car.oldPath !== car.newPath) void this.matchUpdateCars()
    })
  }

  /** The model a catalog car, a saved car profile or the ACC library gives for a template. */
  private async modelForTemplate(name: string, path?: string, game?: Game): Promise<string | null> {
    const known = this.app?.carModels ?? {}
    for (const c of carsForTemplate(name)) {
      const mp = known[c.id]
      if (mp && (await window.api.exists(mp))) return mp
      const fc = this.fleet.find((car) => carForModel(car.path)?.id === c.id)
      if (fc) return fc.path
    }
    const key = templateKey(name)
    const p = Object.values(this.app?.carProfiles ?? {}).find((pr) => pr.templates.some((t) => templateKey(t) === key))
    if (p?.modelPath && (await window.api.exists(p.modelPath))) return p.modelPath
    if (game === 'acc') {
      const lib = await window.api.accLibrary().catch(() => [] as AccLibraryCar[])
      const car = lib.find((c) => path && c.template?.path === path) ?? lib.find((c) => c.template && templateKey(c.template.name) === key)
      if (car?.model) return car.model
    }
    return null
  }

  /** The cars to carry paint between: the one this file was painted for and the new template's. */
  private async updateCars(doc: LiveryDocument, tpl: LiveryDocument, tplPath: string): Promise<{ oldPath: string | null; newPath: string | null }> {
    const oldPath = await this.carOfFile(doc)
    let newPath: string | null = null
    for (const name of [baseName(tplPath), tpl.templateName, tpl.name]) {
      if (name && (newPath = await this.modelForTemplate(name, tplPath, doc.game))) break
    }
    return { oldPath, newPath }
  }

  /** The model a file was painted for: the car loaded now, else the one its template names. */
  private async carOfFile(doc: LiveryDocument, preferLoaded = false): Promise<string | null> {
    if (preferLoaded && this.model?.path && this.doc === doc) return this.model.path
    for (const name of [doc.templateName, doc.name, doc.path ? baseName(doc.path) : undefined]) {
      const p = name ? await this.modelForTemplate(name, doc.path ?? undefined, doc.game) : null
      if (p) return p
    }
    return this.model?.path ?? null
  }

  /** Every model the user could pick for either car. */
  private async updateCarChoices(extra: (string | null)[]): Promise<{ path: string; label: string }[]> {
    const out = new Map(this.modelChoices().map((c) => [c.path, c]))
    const lib = await window.api.accLibrary().catch(() => [] as AccLibraryCar[])
    for (const c of lib) if (c.model && !out.has(c.model)) out.set(c.model, { path: c.model, label: `${c.name} (ACC)` })
    // Models the user set up as car profiles (an iRacing car they imported, for one).
    for (const pr of Object.values(this.app?.carProfiles ?? {})) if (pr.modelPath && !out.has(pr.modelPath)) out.set(pr.modelPath, { path: pr.modelPath, label: pr.name || baseName(pr.modelPath) })
    for (const p of [this.model?.path ?? null, ...extra]) if (p && !out.has(p)) out.set(p, { path: p, label: baseName(p) })
    return [...out.values()].sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }))
  }

  /** Picks the old or new car for Update Template: a path, or null to browse for a model file. */
  async setUpdateCar(which: 'old' | 'new', path: string | null): Promise<void> {
    const u = this.templateUpdate
    if (!u) return
    const p = path ?? (await window.api.pickPath('model'))
    if (!p || this.templateUpdate !== u) return
    if (!u.carChoices.some((c) => c.path === p)) u.carChoices = [...u.carChoices, { path: p, label: baseName(p) }]
    if (which === 'old') u.car.oldPath = p
    else u.car.newPath = p
    this.emit()
    await this.matchUpdateCars()
  }

  private carRun = 0
  private updateModels = new Map<string, { surface: TriSurface; key: string }>()

  /** A model's livery triangles, loaded once per Update Template. */
  private async updateSurface(path: string, w: number, h: number): Promise<{ surface: TriSurface; key: string }> {
    const id = `${path}|${w}x${h}`
    const had = this.updateModels.get(id)
    if (had) return had
    const prof = Object.values(this.app?.carProfiles ?? {}).find((p) => p.modelPath === path)
    const m = await loadModel(path)
    const flipY = prof?.flipV ? !m.flipY : m.flipY
    const meshes = liveryMeshesOf(m.object, prof?.parts)
    if (!meshes.length) throw new Error(`${baseName(path)} has no livery parts`)
    const key = modelSignature(m.object)
    const surface = new Surface({ root: m.object, key, meshes, width: w, height: h, flipY, channel: (prof?.uvChannel ?? 0) as 0 | 1 })
    const out = { surface: { count: surface.count, pos: surface.pos, nrm: surface.nrm, uv: surface.uv }, key }
    this.updateModels.set(id, out)
    return out
  }

  /** Works out where each pixel of the new layout takes its paint from, through the two cars. */
  async matchUpdateCars(): Promise<void> {
    const u = this.templateUpdate
    const doc = this.doc
    if (!u || !doc) return
    const car = u.car
    const run = ++this.carRun
    car.transfer = car.mapper = car.align = car.preview = undefined
    car.message = ''
    if (!car.oldPath || !car.newPath) {
      car.status = 'idle'
      this.emit()
      return
    }
    car.status = 'working'
    car.progress = 0
    this.emit()
    try {
      const W = doc.width
      const H = doc.height
      const a = await this.updateSurface(car.oldPath, W, H)
      const b = await this.updateSurface(car.newPath, W, H)
      if (run !== this.carRun) return
      const tree = surfaceTree(a.surface)
      const al = alignment(a.surface, b.surface, tree)
      const nb = al.matrix.equals(new THREE.Matrix4()) ? b.surface : transformSurface(b.surface, al.matrix)
      let last = 0
      const transfer = await buildTransfer(
        a.surface,
        nb,
        W,
        H,
        {
          onProgress: (k) => {
            car.progress = k
            const now = performance.now()
            if (now - last > 150) {
              last = now
              this.emit()
            }
          },
          pause: () => new Promise((r) => setTimeout(r, 0))
        },
        tree
      )
      if (run !== this.carRun || this.templateUpdate !== u) return
      car.transfer = transfer
      car.mapper = new PointMapper(a.surface, nb, W, H)
      car.align = al.matrix
      car.newKey = b.key
      car.status = 'ready'
      const notes: string[] = []
      if (car.oldPath === car.newPath) notes.push('Both cars are the same model, so nothing moves. Pick the model the new template is for.')
      const fit = (s: TriSurface, lab: Int32Array | undefined): number | null => {
        if (!lab) return null
        let inside = 0
        let n = 0
        for (let t = 0; t < s.count; t += 7) {
          const x = Math.floor((s.uv[t * 6] + s.uv[t * 6 + 2] + s.uv[t * 6 + 4]) / 3)
          const y = Math.floor((s.uv[t * 6 + 1] + s.uv[t * 6 + 3] + s.uv[t * 6 + 5]) / 3)
          if (x < 0 || y < 0 || x >= W || y >= H) continue
          n++
          if (lab[y * W + x] !== 0) inside++
        }
        return n ? inside / n : null
      }
      const fo = fit(a.surface, u.layout?.old.lab)
      const fn = fit(b.surface, u.layout?.next.lab)
      if (fo !== null && fo < 0.8) notes.push(`The old car's UVs don't line up with this file's template (${Math.round(fo * 100)}%). Pick the car this file was painted for.`)
      if (fn !== null && fn < 0.8) notes.push(`The new car's UVs don't line up with ${u.name} (${Math.round(fn * 100)}%). Pick the car the new template is for.`)
      if (al.error > 0.01) notes.push('The two cars are not the same shape or size, so paint may land a little off.')
      const { pixels, unmatched } = transfer.stats
      if (pixels && unmatched / pixels > 0.01) notes.push(`${Math.round((unmatched / pixels) * 100)}% of the new car has no matching surface on the old car and is left unpainted (red in Car Match).`)
      car.message = notes.join(' ')
    } catch (err) {
      if (run !== this.carRun) return
      car.status = 'error'
      car.message = `Could not match the cars: ${(err as Error).message}`
    }
    this.emit()
  }

  /** The livery carried onto the new layout, for the preview. */
  private carPreviewFull(): HTMLCanvasElement | null {
    const u = this.templateUpdate
    const doc = this.doc
    const t = u?.car.transfer
    if (!u || !doc || !t) return null
    if (u.car.preview) return u.car.preview
    this.compositeNow()
    const g = ctx2d(this.liveryCanvas, true)
    const img = g.getImageData(0, 0, doc.width, doc.height)
    const out = createCanvas(doc.width, doc.height)
    ctx2d(out).putImageData(new ImageData(transferPixels(t, img.data), doc.width, doc.height), 0, 0)
    u.car.preview = out
    return out
  }

  /** Car Match view: how each part of the new layout found its paint. */
  templateUpdateCarMap(max: number): HTMLCanvasElement | null {
    const u = this.templateUpdate
    const full = this.carPreviewFull()
    if (!u?.car.transfer || !full) return null
    return carPartsPreview(u.car.transfer, full, max)
  }

  closeTemplateUpdate(): void {
    this.templateUpdate = null
    this.carRun++
    this.updateModels.clear()
    if (this.dialog === 'update-template') this.dialog = null
    this.emit()
  }

  /** The open file's livery and wire, and the same livery under the new template's wire. */
  templateUpdateImages(max: number, carried = false): { before: HTMLCanvasElement; after: HTMLCanvasElement } | null {
    const u = this.templateUpdate
    const doc = this.doc
    if (!u || !doc) return null
    const moved = carried ? this.carPreviewFull() : null
    this.compositeNow()
    const k = Math.min(1, max / Math.max(doc.width, doc.height))
    const w = Math.round(doc.width * k)
    const h = Math.round(doc.height * k)
    const draw = (d: LiveryDocument, livery: HTMLCanvasElement = this.liveryCanvas): HTMLCanvasElement => {
      // The wire over the livery with its own blend, as in the 2D view.
      const full = createCanvas(doc.width, doc.height)
      ctx2d(full).drawImage(livery, 0, 0)
      new Compositor(d).renderOverlays(full, ['guide'])
      const out = createCanvas(w, h)
      const g = ctx2d(out)
      g.imageSmoothingQuality = 'high'
      g.drawImage(full, 0, 0, w, h)
      return out
    }
    // The wire shows here whether or not it is switched on in the file.
    const show = (d: LiveryDocument): (() => void) => {
      const hidden = d.root.children.filter((l) => l.role === 'guide' && !l.visible)
      for (const l of hidden) l.visible = true
      return () => hidden.forEach((l) => (l.visible = false))
    }
    const r1 = show(doc)
    const before = draw(doc)
    r1()
    const r2 = show(u.tpl)
    const after = draw(u.tpl, moved ?? this.liveryCanvas)
    r2()
    return { before, after }
  }

  /** Swaps in the rows picked; with moveUv, paint on parts that moved in the new layout follows them. */
  async applyTemplateUpdate(mode: UpdatePaintMode): Promise<void> {
    const u = this.templateUpdate
    const doc = this.doc
    if (!u || !doc) return
    if (mode === 'car' && u.car.status !== 'ready') return
    const moveUv = mode === 'parts'
    this.dialog = null
    this.templateUpdate = null
    this.carRun++
    this.updateModels.clear()
    await this.run('Updating template...', async () => {
      this.commitTransform()
      const swapped = new Set<Layer>()
      for (const r of u.rows) if (r.use && r.mine && r.status !== 'same') swapped.add(r.mine)
      const before = doc.snapshotTree()
      const marksBefore = doc.templateMarks
      const nameBefore = doc.templateName
      const activeBefore = this.activeId
      let moved = { layers: 0, wrapped: 0 }
      let carried: { layers: number; logos: number; wrapped: number; lost: Layer[] } | null = null
      if (moveUv && u.layout?.moved) moved = this.followLayout(doc, u.layout, swapped)
      if (mode === 'car' && u.car.transfer && u.car.mapper) carried = this.followCar(doc, u.car, swapped)
      const added = applyRows(doc, u.tpl, u.rows)
      for (const l of added) if (isTemplatePart(l.name)) l.locked = true
      if (doc.game === 'lmu' && doc.templateMarks) {
        // The new template's parts become the reference; parts kept from the file keep theirs.
        const old = doc.templateMarks
        const inNew = new Set<Layer>()
        for (const l of added) [l, ...(l.kind === 'group' ? layersUnder(l) : [])].forEach((x) => inNew.add(x))
        const marks: TemplateMarks = {}
        for (const { path, layer } of templateParts(doc)) marks[path] = inNew.has(layer) || !old[path] ? markOf(layer) : old[path]
        doc.templateMarks = marks
      }
      doc.templateName = u.name
      if (this.activeId != null && !doc.findById(this.activeId)) this.activeId = null
      const after = doc.snapshotTree()
      const marksAfter = doc.templateMarks
      const activeAfter = this.activeId
      this.history.push({
        label: 'Update Template',
        bytes: 1000 + moved.layers * doc.width * doc.height * 4,
        undo: () => {
          doc.restoreTree(before)
          doc.templateMarks = marksBefore
          doc.templateName = nameBefore
          this.activeId = activeBefore
          this.invalidateOverlay()
          this.notifyStructure()
        },
        redo: () => {
          doc.restoreTree(after)
          doc.templateMarks = marksAfter
          doc.templateName = u.name
          this.activeId = activeAfter
          this.invalidateOverlay()
          this.notifyStructure()
        }
      })
      doc.changed('structure')
      this.invalidateOverlay()
      const n = added.length + u.rows.filter((r) => r.use && r.status === 'removed').length
      const parts = [`${n} template layer${n === 1 ? '' : 's'} updated`]
      if (moved.layers) parts.push(`paint moved on ${u.layout!.moved} UV part${u.layout!.moved === 1 ? '' : 's'}`)
      if (moved.wrapped) parts.push(`${moved.wrapped} wrapped logo${moved.wrapped === 1 ? '' : 's'} left in place`)
      if (carried) {
        const n = carried.layers + carried.logos + carried.wrapped
        parts.push(`paint on ${n} layer${n === 1 ? '' : 's'} carried to the new car`)
      }
      this.toast(`Updated to "${u.name}": ${parts.join(', ')}.`, 'ok', 5000)
    })
    // Show the new car, and wrap logos placed on the old car onto it.
    const np = u.car.newPath
    if (mode === 'car' && np && this.model?.path !== np) {
      const prof = Object.values(this.app?.carProfiles ?? {}).find((p) => p.modelPath === np)
      await this.loadModelPath(np, prof, `Loaded the model for ${u.name}.`)
    }
    if (mode === 'car') this.refreshDecals()
  }

  /**
   * Carries the design onto the new layout through the two cars: pixels and masks are moved
   * pixel by pixel; logos and text keep their source and are moved, turned and scaled to where
   * they sat on the old car; logos wrapped on the car keep their place in 3D.
   */
  private followCar(doc: LiveryDocument, car: CarTransfer, skip: Set<Layer>, roots: Layer[] = doc.root.children, rescaleText = false): { layers: number; logos: number; wrapped: number; lost: Layer[] } {
    const t = car.transfer!
    const mapper = car.mapper!
    const W = doc.width
    const H = doc.height
    const lost: Layer[] = []
    if (!transferBounds(t)) return { layers: 0, logos: 0, wrapped: 0, lost }
    const toNew = car.align ? car.align.clone().invert() : new THREE.Matrix4()
    const nm = new THREE.Matrix3().getNormalMatrix(toNew)
    // Logos wrapped on the car keep their size on the car (another game may use other units).
    const unit = Math.cbrt(Math.abs(toNew.determinant())) || 1
    // A layer's pixels on the new layout, cropped to what is left (a 1 x 1 clear canvas when nothing is).
    const carry = (c: HTMLCanvasElement, x: number, y: number, outside = 0): { canvas: HTMLCanvasElement; x: number; y: number } => {
      const data = c.width && c.height ? ctx2d(c, true).getImageData(0, 0, c.width, c.height).data : new Uint8ClampedArray(0)
      const r = transferLayer(t, { data, x, y, w: c.width, h: c.height }, outside)
      if (!r) return { canvas: createCanvas(1, 1), x: 0, y: 0 }
      const out = createCanvas(r.w, r.h)
      ctx2d(out).putImageData(new ImageData(r.data as Uint8ClampedArray<ArrayBuffer>, r.w, r.h), 0, 0)
      return { canvas: out, x: r.x, y: r.y }
    }
    let layers = 0
    let logos = 0
    let wrapped = 0
    const visit = (l: Layer): void => {
      if (skip.has(l) || l.role === 'guide' || l.role === 'exportMask') return
      if (l.mask) {
        const m = l.mask
        // A mask reads as its default color outside its own rectangle; that stays its default.
        const r = carry(m.canvas, m.x, m.y, m.defaultColor >= 128 ? 255 : 0)
        l.mask = { ...m, canvas: r.canvas, x: r.x, y: r.y }
      }
      if (l.kind === 'group') {
        l.children.forEach(visit)
        return
      }
      if (l.kind !== 'pixel') return
      if (l.source) {
        const s = l.source
        const xf = s.xf
        const r = Math.max(4, Math.min(64, Math.min(s.width * Math.abs(xf.sx), s.height * Math.abs(xf.sy)) / 4))
        const p = mapper.place(xf.tx, xf.ty, r)
        if (!p) {
          // Off the new car: left out rather than left at a spot that means something else there.
          if (rescaleText) lost.push(l)
          return
        }
        const nxf = { ...xf, tx: p.x, ty: p.y, rot: normDeg(xf.rot + p.rot), sx: xf.sx * p.scale, sy: xf.sy * p.scale }
        if (s.decal && car.newKey) {
          // Kept where it was on the car; drawn flat for now and wrapped again once the new car loads.
          const d = s.decal
          const decal = { ...d, width: d.width * unit, height: d.height * unit, origin: arr(vec(d.origin).applyMatrix4(toNew)), normal: arr(vec(d.normal).applyMatrix3(nm).normalize()), up: arr(vec(d.up).applyMatrix3(nm).normalize()), model: car.newKey, xf: { ...nxf }, stale: true }
          renderInto(l, { ...s, xf: nxf, decal }, doc)
          wrapped++
        } else {
          renderInto(l, { ...s, xf: nxf }, doc)
          logos++
        }
        return
      }
      if (l.textData && rescaleText) {
        // Another car: the type is set again at the size it has there, around the same spot.
        const r = Math.max(4, Math.min(64, Math.min(l.canvas.width, l.canvas.height) / 4))
        const p = mapper.place(l.x + l.canvas.width / 2, l.y + l.canvas.height / 2, r)
        if (!p) {
          lost.push(l)
          return
        }
        if (Math.abs(p.scale - 1) > 0.02) updateTextLayer(l, scaleText(l.textData, p.scale))
        l.x = Math.round(p.x - l.canvas.width / 2)
        l.y = Math.round(p.y - l.canvas.height / 2)
        logos++
        return
      }
      if (l.textData) {
        const p = mapper.map(l.x + l.canvas.width / 2, l.y + l.canvas.height / 2)
        if (p) {
          l.x = Math.round(p[0] - l.canvas.width / 2)
          l.y = Math.round(p[1] - l.canvas.height / 2)
          logos++
        }
        return
      }
      const r = carry(l.canvas, l.x, l.y)
      l.canvas = r.canvas
      l.x = r.x
      l.y = r.y
      layers++
    }
    roots.forEach(visit)
    return { layers, logos, wrapped, lost }
  }

  /** Moves the design's paint, logos and text with the UV parts that moved. */
  private followLayout(doc: LiveryDocument, d: LayoutDiff, skip: Set<Layer>): { layers: number; wrapped: number } {
    const from = remapTable(d)
    const W = doc.width
    const H = doc.height
    const box = remapBounds(from, W)
    if (!box) return { layers: 0, wrapped: 0 }
    const touches = (x: number, y: number, w: number, h: number): boolean => x < box.x + box.w && y < box.y + box.h && x + w > box.x && y + h > box.y
    let layers = 0
    let wrapped = 0
    const visit = (l: Layer): void => {
      if (skip.has(l) || l.role === 'guide' || l.role === 'exportMask') return
      if (l.mask && touches(l.mask.x, l.mask.y, l.mask.canvas.width, l.mask.canvas.height)) {
        const m = l.mask
        const full = createCanvas(W, H)
        const g = ctx2d(full)
        if (m.defaultColor >= 128) {
          g.fillStyle = '#fff'
          g.fillRect(0, 0, W, H)
          g.clearRect(m.x, m.y, m.canvas.width, m.canvas.height)
        }
        g.drawImage(m.canvas, m.x, m.y)
        l.mask = { ...m, canvas: remapPixels(full, 0, 0, from, W, H), x: 0, y: 0 }
      }
      if (l.kind === 'group') {
        l.children.forEach(visit)
        return
      }
      if (l.kind !== 'pixel') return
      if (l.source?.decal) {
        wrapped++
        return
      }
      if (l.source) {
        const o = offsetAt(d, l.source.xf.tx, l.source.xf.ty)
        if (o) {
          renderInto(l, { ...l.source, xf: { ...l.source.xf, tx: l.source.xf.tx + o.dx, ty: l.source.xf.ty + o.dy } }, doc)
          layers++
        }
        return
      }
      if (l.textData) {
        const o = offsetAt(d, l.x + l.canvas.width / 2, l.y + l.canvas.height / 2)
        if (o) {
          l.x += o.dx
          l.y += o.dy
          layers++
        }
        return
      }
      if (!touches(l.x, l.y, l.canvas.width, l.canvas.height)) return
      l.canvas = remapPixels(l.canvas, l.x, l.y, from, W, H)
      l.x = 0
      l.y = 0
      layers++
    }
    doc.root.children.forEach(visit)
    return { layers, wrapped }
  }

  // ---------------------------------------------------------------- moving a livery to another car

  /** File > Move Livery to Another Car, while its dialog is open. */
  liveryMove: LiveryMove | null = null
  private moveRun = 0
  /** The moved livery, built in the picked template once the cars are matched. */
  private moveResult: { doc: LiveryDocument; inserted: Layer[]; carried: { layers: number; logos: number; wrapped: number }; lost: number } | null = null

  async moveLiveryDialog(): Promise<void> {
    const doc = this.doc
    if (!doc) return
    if (doc.game === 'image') {
      this.toast('Move Livery works on a livery (Le Mans Ultimate, iRacing or ACC). This file is a plain image.', 'info', 6000)
      return
    }
    this.commitTransform()
    if (!designLayers(doc).length) {
      this.toast('Nothing to move: this file has only template layers.', 'info', 5000)
      return
    }
    await this.run('Finding templates...', async () => {
      const [local, feed, acc] = await Promise.all([
        window.api.listTemplates().catch(() => [] as TemplateEntry[]),
        window.api.templateFeed().catch(() => [] as TemplateEntry[]),
        window.api.accLibrary().catch(() => [] as AccLibraryCar[])
      ])
      const out = new Map<string, MoveTarget>()
      for (const e of local) {
        const g = gameOf(e.source)
        if (g && g !== 'image') out.set(e.path, { path: e.path, name: e.name, game: g })
      }
      const have = new Set(local.filter((e) => e.source === 'lmu').map((e) => e.name.toLowerCase()))
      for (const e of feed) if (!have.has(e.name.toLowerCase())) out.set(e.path, { path: e.path, name: e.name, game: 'lmu', remote: true })
      for (const c of acc) if (c.template && !out.has(c.template.path)) out.set(c.template.path, { path: c.template.path, name: c.name, game: 'acc' })
      const targets = [...out.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
      const oldPath = await this.carOfFile(doc, true)
      const carChoices = await this.updateCarChoices([oldPath])
      this.moveResult = null
      this.liveryMove = { targets, target: null, tpl: null, loading: false, car: { oldPath, newPath: null, status: 'idle', progress: 0, message: '' }, carChoices }
      this.dialog = 'move-livery'
    })
  }

  /** Picks the template to move the livery to, finds its car and matches the two cars. */
  async setMoveTarget(path: string): Promise<void> {
    const m = this.liveryMove
    const t = m?.targets.find((x) => x.path === path)
    if (!m || !t) return
    const run = ++this.moveRun
    m.target = t
    m.tpl = null
    m.loading = true
    this.moveResult = null
    this.carRun++
    Object.assign(m.car, { newPath: null, status: 'idle', progress: 0, message: '', transfer: undefined, mapper: undefined, align: undefined, preview: undefined })
    this.emit()
    try {
      if (t.remote) {
        t.path = await window.api.downloadTemplate(t.name)
        t.remote = false
      }
      const tpl = await openDocument(t.path, (await window.api.readFile(t.path)).data)
      if (run !== this.moveRun || this.liveryMove !== m) return
      tpl.game = t.game
      tpl.path = null
      tpl.templateName ??= baseName(t.path).replace(/\.[^.]+$/, '')
      m.tpl = tpl
      let np: string | null = null
      for (const name of [baseName(t.path), tpl.templateName, t.name]) {
        if (name && (np = await this.modelForTemplate(name, t.path, t.game))) break
      }
      if (!np && t.game === 'lmu') {
        // A template the catalog doesn't name (a year's variant, a renamed copy): found by its wire.
        const known = this.app?.carModels ?? {}
        for (const c of await this.carsForDocument(tpl, t.path)) {
          const mp = known[c.id]
          if (mp && (await window.api.exists(mp))) np = mp
          else np = this.fleet.find((car) => carForModel(car.path)?.id === c.id)?.path ?? null
          if (np) break
        }
      }
      if (run !== this.moveRun || this.liveryMove !== m) return
      if (np && !m.carChoices.some((c) => c.path === np)) m.carChoices = [...m.carChoices, { path: np, label: baseName(np) }]
      m.car.newPath = np
      m.loading = false
      this.emit()
      await this.matchMoveCars()
    } catch (err) {
      if (run !== this.moveRun) return
      m.loading = false
      m.car.status = 'error'
      m.car.message = `Could not open ${t.name}: ${(err as Error).message}`
      this.emit()
    }
  }

  /** Picks the car the livery is on now ('old') or the one it moves to ('new'); null browses for a model file. */
  async setMoveCar(which: 'old' | 'new', path: string | null): Promise<void> {
    const m = this.liveryMove
    if (!m) return
    const p = path ?? (await window.api.pickPath('model'))
    if (!p || this.liveryMove !== m) return
    if (!m.carChoices.some((c) => c.path === p)) m.carChoices = [...m.carChoices, { path: p, label: baseName(p) }]
    if (which === 'old') m.car.oldPath = p
    else m.car.newPath = p
    this.emit()
    await this.matchMoveCars()
  }

  /** Lines the two cars up and works out where each pixel of the new template takes its paint from. */
  async matchMoveCars(): Promise<void> {
    const m = this.liveryMove
    const doc = this.doc
    const tpl = m?.tpl
    if (!m || !doc || !tpl) return
    const car = m.car
    const run = ++this.carRun
    car.transfer = car.mapper = car.align = car.preview = undefined
    this.dropMoveResult()
    car.message = ''
    if (!car.oldPath || !car.newPath) {
      car.status = 'idle'
      if (!car.newPath && m.target) car.message = `No 3D model found for ${m.target.name}. Pick its car above.`
      else if (!car.oldPath) car.message = 'Pick the 3D car this livery was painted on.'
      this.emit()
      return
    }
    car.status = 'working'
    car.progress = 0
    this.emit()
    try {
      const a = await this.updateSurface(car.oldPath, doc.width, doc.height)
      const b = await this.updateSurface(car.newPath, tpl.width, tpl.height)
      if (run !== this.carRun) return
      const tree = surfaceTree(a.surface)
      // The same car in the same place (another version of it) is used as it is; another car, or
      // a model from another game, is turned and stretched over the old one.
      let al = alignment(a.surface, b.surface, tree)
      let other = false
      if (al.error > 0.003) {
        const f = fitCars(a.surface, b.surface, tree)
        if (f.error < al.error) {
          al = f
          other = true
        }
      }
      const nb = al.matrix.equals(new THREE.Matrix4()) ? b.surface : transformSurface(b.surface, al.matrix)
      // Between different cars every part of the new car takes paint from the nearest part of the old one.
      const reach = other || al.error > 0.003 ? 0.25 : undefined
      let last = 0
      const transfer = await buildTransfer(
        a.surface,
        nb,
        tpl.width,
        tpl.height,
        {
          srcW: doc.width,
          srcH: doc.height,
          clearRest: true,
          reach,
          onProgress: (k) => {
            car.progress = k
            const now = performance.now()
            if (now - last > 150) {
              last = now
              this.emit()
            }
          },
          pause: () => new Promise((r) => setTimeout(r, 0))
        },
        tree
      )
      if (run !== this.carRun || this.liveryMove !== m) return
      car.transfer = transfer
      car.mapper = new PointMapper(a.surface, nb, doc.width, doc.height, undefined, { reach, baseScale: texelRatio(a.surface, nb) })
      car.align = al.matrix
      car.newKey = b.key
      this.buildMoveResult()
      car.status = 'ready'
      const notes: string[] = []
      if (car.oldPath === car.newPath) notes.push('Both cars are the same model. Pick the car the new template is for.')
      else if (other && al.error > 0.02) notes.push('These cars have quite different shapes. Check the sides and nose on the 3D car after moving.')
      const { pixels, unmatched } = transfer.stats
      if (pixels && unmatched / pixels > 0.01) notes.push(`${Math.round((unmatched / pixels) * 100)}% of the new car has no matching surface on the old car and is left unpainted.`)
      const r = this.moveResult as { lost: number } | null
      if (r?.lost) notes.push(`${r.lost} logo or text layer${r.lost === 1 ? ' sits' : 's sit'} where the new car has no surface and ${r.lost === 1 ? 'is' : 'are'} left out.`)
      const finished = (l: Layer): boolean => !!l.finish || !!l.finishTexture || (l.kind === 'group' && l.children.some(finished))
      if (tpl.game !== doc.game && designLayers(doc).some(finished)) notes.push('Finishes (region or spec colors) are left off: the two games read them differently.')
      car.message = notes.join(' ')
    } catch (err) {
      if (run !== this.carRun) return
      car.status = 'error'
      car.message = `Could not match the cars: ${(err as Error).message}`
    }
    this.emit()
  }

  /** Takes the design out of the picked template again, so it can be carried afresh. */
  private dropMoveResult(): void {
    const r = this.moveResult
    if (!r) return
    r.doc.root.children = r.doc.root.children.filter((l) => !r.inserted.includes(l))
    this.moveResult = null
  }

  /** Copies the design into the picked template and carries it onto the new car. */
  private buildMoveResult(): void {
    const m = this.liveryMove
    const doc = this.doc
    const tpl = m?.tpl
    if (!m || !doc || !tpl || !m.car.transfer || !m.car.mapper) return
    this.dropMoveResult()
    const copies = designLayers(doc).map((l) => copyLayer(l, doc.game === tpl.game))
    const c = this.followCar(tpl, m.car, new Set(), copies, true)
    const lost = new Set(c.lost)
    const prune = (list: Layer[]): Layer[] =>
      list.filter((l) => {
        if (lost.has(l)) return false
        if (l.kind === 'group') l.children = prune(l.children)
        return true
      })
    const kept = prune(copies)
    tpl.root.children.splice(designIndex(tpl), 0, ...kept)
    this.moveResult = { doc: tpl, inserted: kept, carried: c, lost: c.lost.length }
  }

  /** The livery as it is now, and as it will be on the other car, each under its template's wire. */
  moveLiveryImages(max: number): { before: HTMLCanvasElement; after: HTMLCanvasElement | null } | null {
    const m = this.liveryMove
    const doc = this.doc
    if (!m || !doc) return null
    const draw = (d: LiveryDocument): HTMLCanvasElement => {
      const full = createCanvas(d.width, d.height)
      const comp = new Compositor(d)
      comp.renderLivery(full)
      const hidden = d.root.children.filter((l) => l.role === 'guide' && !l.visible)
      for (const l of hidden) l.visible = true
      comp.renderOverlays(full, ['guide'])
      for (const l of hidden) l.visible = false
      const k = Math.min(1, max / Math.max(d.width, d.height))
      const out = createCanvas(Math.round(d.width * k), Math.round(d.height * k))
      const g = ctx2d(out)
      g.imageSmoothingQuality = 'high'
      g.drawImage(full, 0, 0, out.width, out.height)
      return out
    }
    const r = this.moveResult
    return { before: draw(doc), after: r && m.car.status !== 'working' ? draw(r.doc) : null }
  }

  closeMoveLivery(): void {
    this.liveryMove = null
    this.moveResult = null
    this.moveRun++
    this.carRun++
    this.updateModels.clear()
    if (this.dialog === 'move-livery') this.dialog = null
    this.emit()
  }

  /** Opens the moved livery as a new, untitled file on the other car. The original file is not changed. */
  async applyMoveLivery(): Promise<void> {
    const m = this.liveryMove
    const doc = this.doc
    const r = this.moveResult
    if (!m || !doc || !r || !m.target || m.car.status !== 'ready') return
    if (!(await this.confirmDiscard())) return
    const target = m.target
    const np = m.car.newPath
    this.liveryMove = null
    this.moveResult = null
    this.carRun++
    this.updateModels.clear()
    this.dialog = null
    const moved = r.doc
    moved.name = movedName(doc.name, target.name)
    moved.path = null
    moved.dirty = true
    this.setDocument(moved)
    this.templateOrigin = { path: target.path, source: target.game }
    if (np && this.model?.path !== np) {
      const prof = Object.values(this.app?.carProfiles ?? {}).find((p) => p.modelPath === np)
      await this.loadModelPath(np, prof, `Loaded the model for ${target.name}.`)
    }
    this.refreshDecals()
    const c = r.carried
    const n = c.layers + c.logos + c.wrapped
    const parts = [`${n} layer${n === 1 ? '' : 's'} carried`]
    if (r.lost) parts.push(`${r.lost} left out (no surface there on this car)`)
    this.toast(`Moved the livery to ${target.name}: ${parts.join(', ')}.`, 'ok', 6000)
  }

  // ---------------------------------------------------------------- logos on the car

  /** "Place on car" mode of the 3D view. */
  place3D = false
  /** Logos placed from the 3D view wrap to the car's shape; off, they are placed flat. */
  placeWrap = true
  /** Width of a logo placed from the 3D view, as a share of the car's length. */
  placeWidth = 0.15
  /** A logo or shape waiting for a click on the car. */
  placePending: { source: LayerSource; name: string; underOverlays?: boolean } | null = null
  private surfaceCache: { key: string; viewer: Viewer; surf: Surface } | null = null
  private carDrag: { layer: PixelLayer; before: LayerSnap; moved: boolean } | null = null
  private logoCoalesce: { layer: PixelLayer; label: string; time: number; after: LayerSnap; linked: LinkedChange[]; entry: HistoryEntry } | null = null

  /** The loaded model's livery surface, for placing and wrapping logos. */
  decalSurface(): Surface | null {
    const v = this.viewer
    const m = this.model
    const doc = this.doc
    const root = v?.modelObject
    if (!v || !m || !doc || !root) return null
    const key = `${v.modelVersion}|${doc.width}x${doc.height}|${m.flipY}|${m.uvChannel}`
    const c = this.surfaceCache
    if (c && c.key === key && c.viewer === v) return c.surf
    const surf = new Surface({ root, key: modelSignature(root), meshes: v.liveryMeshes(), width: doc.width, height: doc.height, flipY: m.flipY, channel: m.uvChannel })
    this.surfaceCache = { key, viewer: v, surf }
    return surf
  }

  // ---------------------------------------------------------------- car parts

  private partsCache: { surf: Surface; key: string; base: CarParts; moves: string; parts: CarParts } | null = null
  /** Parts picked in the Parts panel ('hood', 'door:left'). */
  partsPicked: string[] = []
  /** Surfaces of the picked parts left out of the selection. */
  partsExcluded = new Set<string>()
  /** The selection the picked parts made: they are active while it is the selection. */
  private partsSelection: Selection | null = null

  /** The loaded car's surfaces sorted into parts, or null with no model. */
  carParts(): CarParts | null {
    const surf = this.decalSurface()
    const v = this.viewer
    const m = this.model
    const root = v?.modelObject
    if (!surf || !v || !m || !root || !surf.count) return null
    const edits = this.app?.carParts?.[surf.key]
    const mm = v.modelMatrix()
    const key = `${mm.elements.map((x) => x.toFixed(4)).join(',')}|${edits?.style ?? ''}|${this.doc?.templateName ?? ''}`
    const moves = edits?.moves ?? {}
    const movesKey = JSON.stringify(moves)
    let c = this.partsCache
    if (!c || c.surf !== surf || c.key !== key) {
      let tires = v.meshesWithRole('tyre')
      if (tires.length < 2) tires = v.meshesWithRole('rim')
      const base = analyseCar({
        surf,
        modelMatrix: mm,
        meshRanges: meshRanges(v.liveryMeshes(), m.uvChannel, (mesh) => `${mesh.name} ${v.originalMaterialName(mesh)}`.trim()),
        wheels: carBoxes(root, mm, tires),
        name: [m.path ?? '', this.doc?.templateName ?? ''].join(' '),
        style: edits?.style
      })
      c = this.partsCache = { surf, key, base, moves: '', parts: base }
    }
    if (c.moves !== movesKey || c.parts === c.base) {
      // The user's corrections on top of what the model gave.
      const valid = new Set(partKeys(c.base.style))
      c.parts = { ...c.base, surfaces: c.base.surfaces.map((sf) => ({ ...sf, part: valid.has(moves[sf.key]) ? moves[sf.key] : sf.auto })) }
      c.moves = movesKey
    }
    return c.parts
  }

  /** True once the parts of the loaded model are worked out. */
  get hasCarParts(): boolean {
    const surf = this.decalSurface()
    return !surf || !surf.count || (!!this.partsCache && this.partsCache.surf === surf)
  }

  /** Works the parts out with the busy indicator up (a large model takes a moment). */
  async prepareCarParts(): Promise<void> {
    if (this.hasCarParts || this.busy) return
    await this.run('Finding car parts...', async () => void this.carParts())
  }

  /** True while the picked parts are the selection. */
  get partsActive(): boolean {
    return !!this.selection && this.selection === this.partsSelection && this.partsPicked.length > 0
  }

  /** Picks parts: replace, add (Shift) or take away (Alt), and selects their surfaces. */
  pickParts(keys: string[], mode: 'replace' | 'add' | 'subtract' = 'replace'): void {
    const cur = this.partsActive ? this.partsPicked : []
    let next: string[]
    if (mode === 'add') next = [...cur, ...keys.filter((k) => !cur.includes(k))]
    else if (mode === 'subtract') next = cur.filter((k) => !keys.includes(k))
    else next = [...keys]
    if (mode === 'replace' || !this.partsActive) this.partsExcluded.clear()
    this.partsPicked = next
    this.selectPickedParts()
  }

  /** Leaves a surface of the picked parts in or out. */
  setPartSurfaceIncluded(key: string, on: boolean): void {
    if (on) this.partsExcluded.delete(key)
    else this.partsExcluded.add(key)
    this.selectPickedParts()
  }

  private selectPickedParts(): void {
    const doc = this.doc
    const parts = this.carParts()
    const surf = this.decalSurface()
    if (!doc || !parts || !surf || !this.partsPicked.length) {
      if (this.partsActive) this.selection = null
      this.partsSelection = null
      this.partsPicked = []
      this.emit()
      return
    }
    this.commitTransform()
    const list = parts.surfaces.filter((sf) => this.partsPicked.includes(sf.part) && !this.partsExcluded.has(sf.key))
    if (!list.length) {
      this.selection = null
      this.partsSelection = null
      this.emit()
      return
    }
    // Grown a little so paint reaches the edge pixels the car's texture filtering reads.
    const pad = Math.max(1, Math.round(doc.width / 2048))
    const sel = Selection.fromMask(doc.width, doc.height, drawSurfaces(surf, list, doc.width, doc.height, pad))
    this.selection = sel
    this.partsSelection = sel
    this.emit()
  }

  private async saveCarPartsEdits(fn: (e: { style?: BodyStyle; moves: Record<string, string> }) => void): Promise<void> {
    const surf = this.decalSurface()
    if (!surf || !this.app) return
    const all = { ...(this.app.carParts ?? {}) }
    const e = { style: all[surf.key]?.style, moves: { ...(all[surf.key]?.moves ?? {}) } }
    fn(e)
    all[surf.key] = e
    await this.saveAppSettings({ carParts: all })
    this.carParts()
    if (this.partsActive) this.selectPickedParts()
  }

  /** Moves a surface to another part; kept for this model. */
  async moveCarSurface(key: string, part: string): Promise<void> {
    await this.saveCarPartsEdits((e) => {
      const sf = this.carParts()?.surfaces.find((s) => s.key === key)
      if (sf && sf.auto === part) delete e.moves[key]
      else e.moves[key] = part
    })
  }

  async setBodyStyle(style: BodyStyle): Promise<void> {
    await this.run('Finding car parts...', () =>
      this.saveCarPartsEdits((e) => {
        e.style = style
      })
    )
  }

  /** Shows one surface on the car while the pointer is over it in the Parts panel; null puts the selection back. */
  previewCarSurface(key: string | null): void {
    const v = this.viewer
    const doc = this.doc
    const surf = this.decalSurface()
    const sf = key ? this.carParts()?.surfaces.find((s) => s.key === key) : null
    if (!v || !doc || !surf || !sf) return this.syncSelection3D()
    const k = Math.min(1, 2048 / Math.max(doc.width, doc.height))
    v.setSelectionMask(drawSurfaces(surf, [sf], doc.width, doc.height, 2, k))
  }

  /** Puts every surface of this model back in the part it was found in. */
  async resetCarParts(): Promise<void> {
    await this.saveCarPartsEdits((e) => {
      e.moves = {}
      e.style = undefined
    })
  }

  // ---------------------------------------------------------------- stripes and two-tone

  /** The open Preset Design Elements and Shapes dialog: the layer it draws into, and how to put things back. */
  stripesSession: {
    layer: PixelLayer
    isNew: boolean
    before: LayerSnap | null
    data: StripeData
    surface: StripeSurface
    metrics: CarMetrics
    pending: StripeData | null
    drawing: boolean
  } | null = null

  private stripeInputs(): { surface: StripeSurface; metrics: CarMetrics } | null {
    const surf = this.decalSurface()
    const parts = this.carParts()
    const v = this.viewer
    if (!surf || !parts || !v) return null
    return stripeSurface(surf, parts, v.modelMatrix())
  }

  /** Layer > Preset Design Elements and Shapes: a new layout, or the active stripes layer edited again. */
  async openStripes(layout: StripeLayout = 'center'): Promise<void> {
    const doc = this.doc
    if (!doc || this.stripesSession) return
    if (!this.model || !this.viewer?.modelObject) return this.toast('Preset Design Elements and Shapes needs the car loaded in the 3D view: the layouts follow its shape.', 'error', 6000)
    this.commitTransform()
    let inputs: ReturnType<Editor['stripeInputs']> = null
    await this.run('Measuring the car...', async () => {
      inputs = this.stripeInputs()
    })
    if (!inputs) return this.toast('Could not measure the car: the loaded model has no livery parts.', 'error', 6000)
    const { surface, metrics } = inputs as { surface: StripeSurface; metrics: CarMetrics }
    const a = this.activeLayer
    if (!(a && a.kind === 'pixel' && a.stripes)) await this.run('Finding the number boards...', () => this.liftOverlays())
    if (a && a.kind === 'pixel' && a.stripes) {
      this.stripesSession = { layer: a, isNew: false, before: snapLayer(a), data: a.stripes, surface, metrics, pending: null, drawing: false }
    } else {
      const data = defaultStripes(layout, /^#[0-9a-f]{6}$/i.test(this.fg) && this.fg.toLowerCase() !== '#ffffff' ? this.fg : '#d81f26')
      const layer = makePixelLayer('Stripes', createCanvas(1, 1), 0, 0)
      if (doc.game === 'lmu') layer.finish = [0, 0, 0]
      // Shown while the dialog is open; added with its undo step on OK.
      const ref = this.activeLayer
      const top = (l: Layer | null): Layer | null => {
        let t = l
        while (t && doc.parentOf(t) && doc.parentOf(t) !== doc.root) t = doc.parentOf(t)!
        return t
      }
      const fixed = (l: Layer | null): boolean => !!l && (!!l.role || this.isTemplatePart(l))
      if (ref && !fixed(top(ref)) && !(ref.kind === 'group' && !ref.open)) doc.insertAbove(layer, ref)
      else {
        const list = doc.root.children
        let i = -1
        for (let k = list.length - 1; k >= 0; k--)
          if (!fixed(list[k])) {
            i = k
            break
          }
        if (i < 0) i = list.findIndex((l) => fixed(l)) - 1
        list.splice(Math.max(0, i + 1), 0, layer)
      }
      // LMU's number boards and series stickers stay on top of the design, in 2D and on the car.
      if (doc.game === 'lmu') sinkBelowOverlays(doc.root, layer)
      doc.changed('structure', layer)
      this.stripesSession = { layer, isNew: true, before: null, data, surface, metrics, pending: null, drawing: false }
    }
    this.dialog = 'stripes'
    this.emit()
    this.previewStripes(this.stripesSession!.data)
  }

  private drawStripes(data: StripeData, full: boolean): void {
    const s = this.stripesSession
    const doc = this.doc
    if (!s || !doc) return
    const k = full ? 1 : Math.min(1, 1536 / Math.max(doc.width, doc.height))
    const b = bakeStripes(s.surface, doc.width, doc.height, data, s.metrics, k, full ? 3 : 2)
    const img = createCanvas(b.width, b.height)
    ctx2d(img).putImageData(new ImageData(b.data, b.width, b.height), 0, 0)
    let canvas = img
    if (k !== 1) {
      canvas = createCanvas(doc.width, doc.height)
      const g = ctx2d(canvas)
      g.imageSmoothingQuality = 'high'
      g.drawImage(img, 0, 0, doc.width, doc.height)
    }
    const r = alphaBounds(canvas, 0)
    const l = s.layer
    if (r) {
      l.canvas = r.x || r.y || r.w !== canvas.width || r.h !== canvas.height ? crop(canvas, r) : canvas
      l.x = r.x
      l.y = r.y
    } else {
      l.canvas = createCanvas(1, 1)
      l.x = 0
      l.y = 0
    }
    l.source = undefined
    l.textData = undefined
    l.stripes = data
    s.data = data
    doc.changed('pixels', l)
  }

  /** Draws the layout again at preview size; changes that come while it draws are merged. */
  previewStripes(data: StripeData): void {
    const s = this.stripesSession
    if (!s) return
    s.pending = data
    if (s.drawing) return
    s.drawing = true
    const step = (): void => {
      const cur = this.stripesSession
      if (!cur || cur !== s) return
      const next = cur.pending
      cur.pending = null
      if (!next) {
        cur.drawing = false
        return
      }
      this.drawStripes(next, false)
      this.emit()
      setTimeout(step, 0)
    }
    setTimeout(step, 0)
  }

  /** Closes the dialog: OK draws the layout at full size as one undo step; Cancel puts things back. */
  async endStripes(ok: boolean, data?: StripeData): Promise<void> {
    const s = this.stripesSession
    const doc = this.doc
    if (!s || !doc) return
    s.pending = null
    const final = data ?? s.data
    if (!ok) {
      this.stripesSession = null
      if (s.isNew) {
        const parent = doc.parentOf(s.layer) ?? doc.root
        const i = parent.children.indexOf(s.layer)
        if (i >= 0) parent.children.splice(i, 1)
        doc.changed('structure')
      } else if (s.before) {
        applySnap(s.layer, s.before)
        doc.changed('pixels', s.layer)
      }
      this.dialog = null
      this.emit()
      return
    }
    await this.run('Drawing the stripes...', async () => {
      this.drawStripes(final, true)
    })
    this.stripesSession = null
    this.dialog = null
    const label = LAYOUTS.find((x) => x.id === final.layout)?.label ?? 'Stripes'
    if (s.isNew) {
      const layer = s.layer
      const parent = doc.parentOf(layer) ?? doc.root
      const i = parent.children.indexOf(layer)
      parent.children.splice(i, 1)
      layer.name = label
      this.structural(`Add ${label}`, () => {
        parent.children.splice(i, 0, layer)
        this.activeId = layer.id
        this.editMask = false
      })
      doc.changed('pixels', layer)
    } else if (s.before) this.pushSnapEntry(s.layer, s.before, `Edit ${label}`)
    this.emit()
  }

  private mirrorCache: { surf: Surface; key: string; mirror: CarMirror } | null = null

  /** The car's two sides matched up (for Car Sides symmetry and Mirror Side), or null with no model. */
  carMirror(): CarMirror | null {
    const surf = this.decalSurface()
    const v = this.viewer
    if (!surf || !v || !surf.count) return null
    const key = v.modelMatrix().elements.map((n) => n.toFixed(5)).join(',')
    const c = this.mirrorCache
    if (c && c.surf === surf && c.key === key) return c.mirror
    const mirror = new CarMirror(surf, v.modelMatrix())
    this.mirrorCache = { surf, key, mirror }
    return mirror
  }

  /** Layer > Mirror Left Side to Right (or back): one side of the car copied onto the other's panels. */
  async mirrorSide(to: CarSide): Promise<void> {
    const doc = this.doc
    if (!doc) return
    const t = this.editTarget()
    if (!t) return
    const label = to === 'right' ? 'Mirror Left Side to Right' : 'Mirror Right Side to Left'
    const v = this.viewer
    if (!v || !this.carMirror()) return this.toast('Could not mirror the layer because no car model with livery parts is loaded.', 'error', 5000)
    this.commitTransform()
    await this.run(`${label}...`, async () => {
      const cm = this.carMirror()!
      const edit = new PixelEdit(doc, t.layer, t.which)
      const full = createCanvas(doc.width, doc.height)
      ctx2d(full).drawImage(edit.canvas, edit.ox, edit.oy)
      let r: ReturnType<CarMirror['copySide']>
      try {
        r = cm.copySide(v.renderer, full, this.selection ? this.selection.mask() : null, to)
      } catch (err) {
        edit.cancel()
        this.toast(`Could not mirror the layer. ${(err as Error).message}`, 'error', 6000)
        return
      }
      if (!r) {
        edit.cancel()
        this.toast(`Could not mirror the layer because no panels were found on the ${to === 'right' ? 'right' : 'left'} side of the car.`, 'error', 5000)
        return
      }
      const g = ctx2d(edit.canvas)
      g.save()
      g.translate(-edit.ox, -edit.oy)
      g.globalCompositeOperation = 'destination-out'
      g.drawImage(r.cover, 0, 0)
      g.globalCompositeOperation = 'lighter'
      g.drawImage(r.pixels, 0, 0)
      g.restore()
      edit.markAll()
      const e = edit.commit(label, () => doc.changed('pixels', t.layer))
      if (e) this.history.push(e)
      doc.changed('pixels', t.layer)
      const all = r.triangles + r.skipped
      if (r.skipped > all * 0.02) this.toast(`${r.skipped} of ${all} triangles have no match on the other side of the car and were left unchanged.`, 'info', 6000)
    })
  }

  /** True when the layer's logo is wrapped on the car and the loaded model is the one it was placed on. */
  canProject(s: LayerSource | undefined): boolean {
    if (!s?.decal) return false
    const surf = this.decalSurface()
    return !!surf && surf.key === s.decal.model
  }

  /** Moves a decal's 3D anchor to follow a change of its 2D placement. */
  private decalForXf(surf: Surface, d: Decal, xf: XForm): Decal {
    const old = d.xf
    let origin = vec(d.origin)
    let normal = vec(d.normal).normalize()
    const up = vec(d.up)
    let { width, height, flip } = d
    let tri: number | null = null
    if (xf.tx !== old.tx || xf.ty !== old.ty) {
      const hit = surf.locate(xf.tx, xf.ty, origin, 64)
      if (hit) {
        origin = hit.point
        normal = hit.normal
        tri = hit.tri
      }
    }
    const dRot = normDeg(xf.rot - old.rot)
    if (Math.abs(dRot) > 1e-9) {
      if (tri === null) tri = surf.locate(old.tx, old.ty, origin, 64)?.tri ?? null
      const f = frameOf({ ...d, origin: arr(origin), normal: arr(normal) })
      // A turn on the texture is a turn about the normal, the other way where the UVs are mirrored.
      const sigma = tri === null ? 1 : uvOrientation(surf, tri, f)
      const u = tangentUp(up, normal).applyAxisAngle(normal, THREE.MathUtils.degToRad(-dRot * sigma))
      up.copy(u)
    }
    if (Math.sign(xf.sx) !== Math.sign(old.sx)) flip = !flip
    if (Math.sign(xf.sy) !== Math.sign(old.sy)) {
      flip = !flip
      up.negate()
    }
    if (old.sx) width *= Math.abs(xf.sx / old.sx)
    if (old.sy) height *= Math.abs(xf.sy / old.sy)
    return { ...d, origin: arr(origin), normal: arr(normal), up: arr(up), width, height, flip }
  }

  /** Projects a wrapped logo for a 2D placement (the transform hook). */
  private projectDecal(source: LayerSource, xf: XForm): { canvas: HTMLCanvasElement; x: number; y: number; source: LayerSource } | null {
    const surf = this.decalSurface()
    const v = this.viewer
    const d = source.decal
    if (!surf || !v || !d || surf.key !== d.model) return null
    const next = this.decalForXf(surf, d, xf)
    const f = frameOf(next)
    const hit = surf.locate(xf.tx, xf.ty, f.origin, 64)
    let want = 512
    if (hit) {
      const a = surf.toUv(hit.tri, f.right.clone().multiplyScalar(f.width))
      want = Math.hypot(a[0], a[1])
    }
    const r = bakeDecal(v.renderer, surf, f, { image: source.image, kind: source.kind === 'svg' ? 'svg' : 'raster', width: source.width, height: source.height }, want)
    const decal: Decal = { ...next, xf: { ...xf } }
    delete decal.stale
    return { ...r, source: { ...source, xf, clipped: false, decal } }
  }

  /**
   * A wrapped logo with its layer style drawn on the flat logo first (at the size it covers on the
   * car, so a stroke of 8 px is 8 texture pixels), then wrapped like the logo with the frame grown
   * to hold the stroke, glow and shadow. Null when the logo's car isn't loaded.
   */
  private styledDecal(layer: PixelLayer, ctx: EffectsContext): { canvas: HTMLCanvasElement; x: number; y: number } | null {
    const source = layer.source
    const d = source?.decal
    const surf = this.decalSurface()
    const v = this.viewer
    const doc = this.doc
    if (!source || !d || !surf || !v || !doc || surf.key !== d.model || !layer.effects) return null
    const f = frameOf(d)
    const hit = surf.locate(d.xf.tx, d.xf.ty, f.origin, 64)
    let want = 512
    if (hit) {
      const a = surf.toUv(hit.tri, f.right.clone().multiplyScalar(f.width))
      want = Math.hypot(a[0], a[1])
    }
    const w = Math.max(1, Math.min(4096, Math.round(want)))
    const h = Math.max(1, Math.min(4096, Math.round((w * source.height) / Math.max(1, source.width))))
    const flat = createCanvas(w, h)
    const g = ctx2d(flat)
    g.imageSmoothingEnabled = true
    g.imageSmoothingQuality = 'high'
    g.drawImage(source.image, 0, 0, w, h)
    const styled = applyEffects({ canvas: flat, x: 0, y: 0 }, layer.effects, doc.patterns, ctx)
    const W = styled.canvas.width
    const H = styled.canvas.height
    // The effects pad the logo evenly on every side, so the frame keeps its center.
    const grown = { ...f, width: (f.width * W) / w, height: (f.height * H) / h }
    return bakeDecal(v.renderer, surf, grown, { image: styled.canvas, kind: 'raster', width: W, height: H }, (want * W) / w)
  }

  /** Projects wrapped logos again: those drawn flat while no model was loaded, or all of them. */
  refreshDecals(force = false): void {
    const doc = this.doc
    if (!doc) return
    const layers: PixelLayer[] = []
    for (const { layer } of doc.walk()) if (layer.kind === 'pixel' && layer.source?.decal && (force || layer.source.decal.stale)) layers.push(layer)
    if (!layers.length) return
    const surf = this.decalSurface()
    if (!surf) return
    for (const l of layers) {
      if (l.source!.decal!.model !== surf.key) continue
      renderInto(l, l.source!, doc)
      doc.changed('pixels', l)
    }
  }

  private newDecal(f: Frame, model: string, xf: XForm): Decal {
    return { origin: arr(f.origin), normal: arr(f.normal), up: arr(f.up), width: f.width, height: f.height, depth: 0.5, maxAngle: 80, flip: f.flip, model, xf: { ...xf } }
  }

  /** The livery surface under a point of the 3D view. */
  carHit(clientX: number, clientY: number): SurfaceHit | null {
    const v = this.viewer
    const surf = this.decalSurface()
    if (!v || !surf) return null
    const p = v.pick(clientX, clientY)
    if (!p) return null
    return surf.locate(p.x, p.y, v.toModel(p.point), 4)
  }

  /** The top logo (or transformed layer) with a visible pixel at a document point. */
  logoAt(x: number, y: number): PixelLayer | null {
    const doc = this.doc
    if (!doc) return null
    const l = pickLayerAt(doc, x, y, { region: false, group: false })
    return l?.kind === 'pixel' && l.source && !l.locked ? l : null
  }

  /** Car length in model units. */
  private carLength(surf: Surface): number {
    const s = surf.bounds.getSize(new THREE.Vector3())
    return Math.max(s.x, s.y, s.z) || 1
  }

  /** Centimeters per model unit, when the model's scale is clear. */
  carUnit(): number | null {
    const surf = this.decalSurface()
    return surf ? cmPerUnit(surf) : null
  }

  private insertLogoLayer(layer: PixelLayer, label: string, underOverlays = false): void {
    const doc = this.doc!
    this.structural(label, () => {
      const ref = this.insertionPoint()
      if (ref && ref.kind === 'group' && !ref.open) {
        const parent = doc.parentOf(ref) ?? doc.root
        parent.children.splice(parent.children.indexOf(ref) + 1, 0, layer)
      } else doc.insertAbove(layer, ref)
      if (underOverlays && doc.game === 'lmu') sinkBelowOverlays(doc.root, layer)
      this.activeId = layer.id
      this.editMask = false
    })
    doc.changed('pixels', layer)
  }

  /** Places a logo where the car was clicked, upright as seen from the current view. */
  placeOnCar(hit: SurfaceHit, src: LayerSource, name: string, wrap = this.placeWrap, underOverlays = false): PixelLayer | null {
    const doc = this.doc
    const v = this.viewer
    const surf = this.decalSurface()
    if (!doc || !v || !surf) return null
    this.commitTransform()
    const width = this.carLength(surf) * this.placeWidth
    const height = (width * src.height) / src.width
    const up = tangentUp(v.screenUp(), hit.normal)
    const right = new THREE.Vector3().crossVectors(up, hit.normal).normalize()
    const f: Frame = { origin: hit.point, normal: hit.normal, up, right, width, height, depth: 0.5 * Math.max(width, height), maxAngle: 80, flip: false }
    const xf = descriptorXf(surf, hit, f, src.width, src.height)
    const placed: LayerSource = { ...src, xf, placed: true, decal: wrap ? this.newDecal(f, surf.key, xf) : undefined }
    const layer = makePixelLayer(name || 'Logo', createCanvas(1, 1))
    renderInto(layer, placed, doc)
    this.insertLogoLayer(layer, wrap ? 'Place on Car' : 'Place Flat on Car', underOverlays)
    return layer
  }

  beginCarDrag(layer: PixelLayer): void {
    this.commitTransform()
    this.activeId = layer.id
    this.editMask = false
    this.carDrag = { layer, before: snapLayer(layer), moved: false }
    this.emit()
  }

  /** Slides the dragged logo over the car: a wrapped one is projected again at its new place. */
  dragOnCar(hit: SurfaceHit): void {
    const dr = this.carDrag
    const doc = this.doc
    const surf = this.decalSurface()
    if (!dr || !doc || !surf) return
    const l = dr.layer
    const s = l.source
    if (!s) return
    const before = this.layerArea(l)
    if (s.decal && s.decal.model === surf.key) {
      const d = s.decal
      const moved: Decal = { ...d, origin: arr(hit.point), normal: arr(hit.normal) }
      const xf = descriptorXf(surf, hit, frameOf(moved), s.width, s.height)
      renderInto(l, { ...s, xf, decal: { ...moved, xf } }, doc)
    } else {
      renderInto(l, { ...s, xf: { ...s.xf, tx: hit.x, ty: hit.y } }, doc)
    }
    dr.moved = true
    const after = this.layerArea(l)
    doc.changed('pixels', l, true, before && after ? this.paintArea(l, unionRect([before, after])!) : null)
  }

  endCarDrag(): void {
    const dr = this.carDrag
    this.carDrag = null
    if (dr?.moved) this.pushSnapEntry(dr.layer, dr.before, 'Move on Car')
  }

  get draggingOnCar(): boolean {
    return !!this.carDrag
  }

  /** A change to a logo's placement as an undo step; quick repeats on one layer are one step. */
  private logoStep(layer: PixelLayer, label: string, apply: () => void): void {
    const doc = this.doc
    if (!doc) return
    this.commitTransform()
    const now = performance.now()
    const c = this.logoCoalesce
    if (c && c.layer === layer && c.label === label && now - c.time < 1200 && this.history.top === c.entry) {
      const src = layer.source
      apply()
      c.after = snapLayer(layer)
      c.time = now
      // Linked copies: the first change keeps each copy's start, later ones its end.
      for (const ch of this.syncLinkedLogos(layer, src)) {
        const had = c.linked.find((x) => x.layer === ch.layer)
        if (had) had.after = ch.after
        else c.linked.push(ch)
      }
    } else {
      const before = snapLayer(layer)
      apply()
      const linked = this.syncLinkedLogos(layer, before.source)
      const state = { layer, label, time: now, after: snapLayer(layer), linked, entry: null as unknown as HistoryEntry }
      state.entry = {
        label,
        bytes: layer.canvas.width * layer.canvas.height * 4 + linkedBytes(linked),
        undo: () => {
          applySnap(layer, before)
          doc.changed('pixels', layer)
          undoLinked(state.linked, doc)
        },
        redo: () => {
          applySnap(layer, state.after)
          doc.changed('pixels', layer)
          redoLinked(state.linked, doc)
        }
      }
      this.history.push(state.entry)
      this.logoCoalesce = state
    }
    doc.changed('pixels', layer)
    this.emit()
  }

  /** Scales a logo about its center and/or turns it, flat or wrapped. */
  adjustLogo(layer: PixelLayer, change: { scale?: number; rotate?: number; angle?: number }, label = 'Adjust Logo'): void {
    const s = layer.source
    if (!s || !this.doc) return
    const k = change.scale ?? 1
    let rot = s.xf.rot
    if (change.rotate) rot = normDeg(rot + change.rotate)
    if (change.angle !== undefined) rot = normDeg(change.angle)
    const xf = { ...s.xf, sx: s.xf.sx * k, sy: s.xf.sy * k, rot }
    this.logoStep(layer, label, () => renderInto(layer, { ...s, xf }, this.doc!))
  }

  /**
   * Row: the logos in the active group (or the group the active layer is in) in one line, evenly
   * spaced, all at the same visible size. They fill the selection, else the active zone, else
   * the box they are in now. Text layers keep their size and are only moved.
   */
  rowLogos(direction: RowDirection): void {
    const doc = this.doc
    const a = this.activeLayer
    if (!doc || !a) return
    this.commitTransform()
    const group = a.kind === 'group' ? a : doc.parentOf(a)
    if (!group || group === doc.root || group.kind !== 'group') return this.toast('Put the logos in a group and select the group (or a logo in it).', 'info', 6000)
    const items = group.children
      .filter((l): l is PixelLayer => l.kind === 'pixel' && l.visible && !l.locked && !l.source?.decal)
      .map((layer) => ({ layer, box: layerRect(layer) }))
      .filter((x): x is { layer: PixelLayer; box: Rect } => !!x.box)
    if (items.length < 2) return this.toast('Row needs two or more logos in the group (wrapped and locked layers are left out).', 'info', 6000)
    const sel = this.selection && !this.selection.inverted ? this.selection.bounds() : null
    const zone = this.zones.find((z) => z.id === this.activeZoneId)
    const rect = sel ?? (zone ? { x: zone.x, y: zone.y, w: zone.w, h: zone.h } : unionRect(items.map((x) => x.box)))!
    const order = rowOrder(items.map((x) => x.box), direction)
    const sorted = order.map((i) => items[i])
    const places = layoutRow(sorted.map((x) => x.box), rect, { direction, spacing: 'even', align: 'center' })
    const before = sorted.map((x) => snapLayer(x.layer))
    sorted.forEach(({ layer, box }, i) => {
      const p = places[i]
      const ocx = box.x + box.w / 2
      const ocy = box.y + box.h / 2
      const src = layer.textData ? null : this.sourceOf(layer)
      if (!src) {
        const dx = Math.round(p.cx - ocx)
        const dy = Math.round(p.cy - ocy)
        layer.x += dx
        layer.y += dy
        return
      }
      // Scaling about the source's center moves the visible center by the same factor.
      const k = p.scale
      const tx = p.cx - (ocx - src.xf.tx) * k
      const ty = p.cy - (ocy - src.xf.ty) * k
      renderInto(layer, { ...src, xf: { ...src.xf, sx: src.xf.sx * k, sy: src.xf.sy * k, tx, ty } }, doc)
    })
    const after = sorted.map((x) => snapLayer(x.layer))
    const label = 'Row Logos'
    this.history.push({
      label,
      bytes: sorted.reduce((n, x) => n + x.layer.canvas.width * x.layer.canvas.height * 4, 0),
      undo: () => {
        sorted.forEach((x, i) => applySnap(x.layer, before[i]))
        for (const x of sorted) doc.changed('pixels', x.layer)
      },
      redo: () => {
        sorted.forEach((x, i) => applySnap(x.layer, after[i]))
        for (const x of sorted) doc.changed('pixels', x.layer)
      }
    })
    for (const x of sorted) doc.changed('pixels', x.layer)
    this.emit()
    const where = sel ? 'the selection' : zone ? `zone ${zone.name}` : 'the box they were in'
    this.toast(`Lined up ${sorted.length} logos in ${where}.`, 'ok', 3000)
  }

  // ---------------------------------------------------------------- car patterns

  /** The three colors last used for a car pattern. */
  patternColors: [string, string, string] = ['#e8e6e1', '#1a6cff', '#ffffff']

  /** The color-keyed designs hidden in the open iRacing template. */
  carPatterns(): PixelLayer[] {
    return this.doc ? findCarPatterns(this.doc.root.children) : []
  }

  openCarPatterns(): void {
    if (!this.doc) return
    if (!this.carPatterns().length)
      return this.toast("This file has no car patterns. iRacing's template .psd for a car has them in a hidden Car Patterns group: open the template with File > New From Template.", 'info', 8000)
    this.dialog = 'car-patterns'
    this.emit()
  }

  /** A pattern recolored with three colors, as a canvas the size of the document. */
  carPatternCanvas(layer: PixelLayer, colors: [string, string, string], scale = 1): HTMLCanvasElement {
    const doc = this.doc!
    const w = Math.max(1, Math.round(doc.width * scale))
    const h = Math.max(1, Math.round(doc.height * scale))
    const c = createCanvas(w, h)
    const g = ctx2d(c, true)
    g.imageSmoothingEnabled = scale !== 1
    g.drawImage(layer.canvas, layer.x * scale, layer.y * scale, layer.canvas.width * scale, layer.canvas.height * scale)
    const img = g.getImageData(0, 0, w, h)
    recolorPixels(img.data, colors)
    g.putImageData(img, 0, 0)
    return c
  }

  /** Adds a recolored car pattern near the bottom of the stack, as a base for the livery. */
  insertCarPattern(layer: PixelLayer, colors: [string, string, string]): void {
    const doc = this.doc
    if (!doc) return
    this.patternColors = [...colors]
    const index = this.carPatterns().indexOf(layer)
    const made = makePixelLayer(`${patternLabel(layer.name, index)} (${colors.join(' ')})`, this.carPatternCanvas(layer, colors), 0, 0)
    this.structural('Add Car Pattern', () => {
      const list = doc.root.children
      // Above the lowest layer that shows (the base paint), under the rest of the design.
      const base = list.findIndex((l) => l.visible && !l.role)
      list.splice(base + 1, 0, made)
      this.activeId = made.id
    })
    this.toast(`Added ${made.name} above the base layer.`, 'ok', 4000)
  }

  // ---------------------------------------------------------------- fades

  /** The fade dialog's last settings. */
  fadeOptions: FadeOptions = { ...DEFAULT_FADE }
  private fadeTrial: { layer: PixelLayer; before: LayerSnap; visible: boolean } | null = null

  openFade(): void {
    const a = this.activeLayer
    if (!a || a.kind !== 'pixel') return this.toast('Select a layer to fade (a logo, text or painted layer).', 'info', 5000)
    if (a.locked) return this.toast('The layer is locked.', 'info', 3000)
    this.commitTransform()
    this.dialog = 'fade'
    this.emit()
  }

  /** The layer's mask cut by the fade: opaque where the layer stays. */
  private fadeMask(layer: PixelLayer, rect: Rect, o: FadeOptions): LayerMask {
    const w = layer.canvas.width
    const h = layer.canvas.height
    const m = createCanvas(w, h)
    const g = ctx2d(m)
    const old = layer.mask && !layer.mask.disabled ? layer.mask : null
    if (!old || old.defaultColor >= 128) {
      g.fillStyle = '#fff'
      g.fillRect(0, 0, w, h)
    }
    if (old) {
      g.clearRect(old.x - layer.x, old.y - layer.y, old.canvas.width, old.canvas.height)
      g.drawImage(old.canvas, old.x - layer.x, old.y - layer.y)
    }
    const f = createCanvas(w, h)
    const fg = ctx2d(f)
    fg.translate(-layer.x, -layer.y)
    drawFadeMask(fg, rect, o)
    g.globalCompositeOperation = 'destination-in'
    g.drawImage(f, 0, 0)
    g.globalCompositeOperation = 'source-over'
    return { canvas: m, x: layer.x, y: layer.y, defaultColor: 0, disabled: false }
  }

  /** Shows the fade on the active layer while the dialog is open. */
  previewFade(o: FadeOptions): void {
    const doc = this.doc
    if (!doc) return
    const t = this.fadeTrial
    const layer = t?.layer ?? (this.activeLayer?.kind === 'pixel' ? (this.activeLayer as PixelLayer) : null)
    if (!layer) return
    if (t) {
      applySnap(layer, t.before)
      layer.visible = t.visible
    } else this.fadeTrial = { layer, before: snapLayer(layer), visible: layer.visible }
    const rect = layerRect(layer)
    if (rect) this.applyFadeTo(layer, rect, o)
    doc.changed('pixels', layer)
  }

  private applyFadeTo(layer: PixelLayer, rect: Rect, o: FadeOptions): void {
    if (o.style === 'glitch') {
      // Shown in place while trying; applying makes a new layer (see applyFade).
      layer.canvas = glitchCanvas(layer.canvas, layer.x, layer.y, rect, o, createCanvas)
    } else layer.mask = this.fadeMask(layer, rect, o)
  }

  cancelFade(): void {
    const t = this.fadeTrial
    this.fadeTrial = null
    if (t && this.doc) {
      applySnap(t.layer, t.before)
      t.layer.visible = t.visible
      this.doc.changed('pixels', t.layer)
    }
    if (this.dialog === 'fade') this.dialog = null
    this.emit()
  }

  /**
   * Applies the fade as one step. Dots, bars, scanlines and the torn edge go into the layer's
   * mask. A glitch moves pixels, so it is a new layer made from this one, and this one is
   * hidden under it, kept as it was.
   */
  applyFade(o: FadeOptions): void {
    const doc = this.doc
    const t = this.fadeTrial
    this.fadeTrial = null
    this.dialog = null
    this.fadeOptions = { ...o }
    const layer = t?.layer ?? (this.activeLayer?.kind === 'pixel' ? (this.activeLayer as PixelLayer) : null)
    if (!doc || !layer) return this.emit()
    if (t) {
      applySnap(layer, t.before)
      layer.visible = t.visible
    }
    const rect = layerRect(layer)
    if (!rect) {
      doc.changed('pixels', layer)
      return this.toast('The layer is empty.', 'info', 3000)
    }
    if (o.style === 'glitch') {
      const iso = createCanvas(layer.canvas.width, layer.canvas.height)
      const ig = ctx2d(iso)
      ig.drawImage(layer.canvas, 0, 0)
      if (layer.mask && !layer.mask.disabled) {
        const m = layer.mask
        const mc = createCanvas(iso.width, iso.height)
        const mg = ctx2d(mc)
        if (m.defaultColor >= 128) {
          mg.fillStyle = '#fff'
          mg.fillRect(0, 0, mc.width, mc.height)
          mg.clearRect(m.x - layer.x, m.y - layer.y, m.canvas.width, m.canvas.height)
        }
        mg.drawImage(m.canvas, m.x - layer.x, m.y - layer.y)
        ig.globalCompositeOperation = 'destination-in'
        ig.drawImage(mc, 0, 0)
      }
      const out = glitchCanvas(iso, layer.x, layer.y, rect, o, createCanvas)
      const copy = makePixelLayer(`${layer.name} (glitch)`, out, layer.x, layer.y)
      copy.opacity = layer.opacity
      copy.blendMode = layer.blendMode
      copy.clipping = layer.clipping
      if (layer.finish) copy.finish = [...layer.finish] as [number, number, number]
      this.structural('Glitch Fade', () => {
        doc.insertAbove(copy, layer)
        layer.visible = false
        this.activeId = copy.id
      })
      this.toast(`Made "${copy.name}" and hid the original under it.`, 'ok', 4000)
      return
    }
    const before = snapLayer(layer)
    this.applyFadeTo(layer, rect, o)
    const after = snapLayer(layer)
    this.history.push({
      label: 'Fade',
      bytes: layer.canvas.width * layer.canvas.height * 4,
      undo: () => {
        applySnap(layer, before)
        doc.changed('pixels', layer)
      },
      redo: () => {
        applySnap(layer, after)
        doc.changed('pixels', layer)
      }
    })
    doc.changed('pixels', layer)
    this.emit()
  }

  /** Width of a logo on the car: centimeters (or model units) when wrapped, pixels when flat. */
  logoWidth(layer: PixelLayer): { value: number; unit: string } | null {
    const s = layer.source
    if (!s) return null
    if (s.decal) {
      const cm = this.carUnit()
      return cm ? { value: s.decal.width * cm, unit: 'cm' } : { value: s.decal.width, unit: 'units' }
    }
    return { value: Math.abs(s.xf.sx) * s.width, unit: 'px' }
  }

  setLogoWidth(layer: PixelLayer, value: number): void {
    const now = this.logoWidth(layer)
    if (!now || !(value > 0) || !Number.isFinite(value)) return
    this.adjustLogo(layer, { scale: value / now.value }, 'Logo Size')
  }

  /** A pixel layer's original: its own if it has one, else its pixels cropped. */
  private sourceOf(layer: PixelLayer): LayerSource | null {
    if (layer.source) return layer.source
    // Type: its whole canvas, which is what setting the type again draws.
    if (layer.textData) {
      const c = layer.canvas
      return { kind: 'raster', image: c, width: c.width, height: c.height, xf: { tx: layer.x + c.width / 2, ty: layer.y + c.height / 2, sx: 1, sy: 1, rot: 0, skew: 0 }, placed: false }
    }
    const b = alphaBounds(layer.canvas, 0)
    if (!b) return null
    return { kind: 'raster', image: crop(layer.canvas, b), width: b.w, height: b.h, xf: { tx: layer.x + b.x + b.w / 2, ty: layer.y + b.y + b.h / 2, sx: 1, sy: 1, rot: 0, skew: 0 }, placed: false }
  }

  /** The 3D frame of a layer's logo: its own when wrapped, else read off the surface under it. */
  private frameOfLayer(surf: Surface, s: LayerSource, reach = 16): { frame: Frame; hit: SurfaceHit } | null {
    if (s.decal && s.decal.model === surf.key) {
      const f = frameOf(s.decal)
      const hit = surf.locate(s.xf.tx, s.xf.ty, f.origin, 64)
      return hit ? { frame: f, hit } : null
    }
    const hit = surf.locate(s.xf.tx, s.xf.ty, undefined, reach)
    if (!hit) return null
    const m = xfMatrix(s.xf, s.width, s.height)
    const r = frameFromXf(surf, hit, s.width, s.height, m)
    const up = r.up
    const right = new THREE.Vector3().crossVectors(up, hit.normal).normalize()
    const frame: Frame = { origin: hit.point, normal: hit.normal, up, right, width: r.width, height: r.height, depth: 0.5 * Math.max(r.width, r.height), maxAngle: 80, flip: r.flip }
    return { frame, hit }
  }

  /** Wraps a layer to the car's shape, or puts it back flat on the texture. */
  setLogoWrap(layer: PixelLayer, wrap: boolean): void {
    const doc = this.doc
    if (!doc) return
    this.commitTransform()
    const s = this.sourceOf(layer)
    if (!s) return this.toast('The layer is empty.', 'error')
    if (!wrap) {
      if (!s.decal) return
      const flat = { ...s }
      delete flat.decal
      return this.setLayerSource(layer, flat, 'Place Flat')
    }
    if (s.decal && this.canProject(s)) return
    const surf = this.decalSurface()
    if (!surf) return this.toast('Load the car model to wrap logos to it.', 'error')
    const fh = this.frameOfLayer(surf, { ...s, decal: undefined })
    if (!fh) return this.toast('The logo\'s center is not on the car\'s livery area.', 'error')
    // Wrapped, it is a logo (a smart object in the PSD), so its original is kept on save. Type stays type.
    this.setLayerSource(layer, { ...s, placed: !layer.textData, decal: this.newDecal(fh.frame, surf.key, s.xf) }, 'Wrap to Car')
  }

  /** A copy of a logo on the other side of the car, reading the right way round there. */
  mirrorLogo(layer: PixelLayer): void {
    this.mirrorToOtherSide(layer)
  }

  /** True when the layer can be copied to the other side of the car (a model is loaded). */
  canMirrorToOtherSide(layer: Layer | null): boolean {
    if (!layer || !this.viewer?.modelObject || layer.role || this.isTemplatePart(layer)) return false
    if (layer.kind === 'pixel') return true
    if (layer.kind === 'group') return layer.children.some((c) => this.canMirrorToOtherSide(c))
    return false
  }

  /**
   * Layer > Mirror to Other Side: a copy of a logo, text, number, shape or group placed at its
   * twin on the other side of the car, found through the 3D model, so it lands on the matching
   * panel wherever the template put it. By default the copy reads the right way round (text is
   * not reversed); with `flip` it is a true mirror image. Text and numbers stay editable.
   */
  mirrorToOtherSide(layer: Layer | null = this.activeLayer, flip = false): void {
    const doc = this.doc
    const v = this.viewer
    if (!doc || !v || !layer) return
    this.commitTransform()
    const surf = this.decalSurface()
    if (!surf) return this.toast('Load the car model to mirror layers across it.', 'error')
    const mm = v.modelMatrix()
    const tally = { made: 0, center: 0, off: 0, skipped: 0 }
    const label = flip ? 'Mirror Image to Other Side' : 'Mirror to Other Side'
    const suffix = flip ? ' (other side, mirrored)' : ' (other side)'
    const copyOf = (l: Layer): Layer | null => {
      if (l.kind === 'group') {
        const children = l.children.map(copyOf).filter((c): c is Layer => !!c)
        if (!children.length) return null
        return { ...l, id: newLayerId(), name: `${l.name}${suffix}`, children, mask: undefined, psdExtra: undefined }
      }
      if (l.kind !== 'pixel' || l.role) {
        tally.skipped++
        return null
      }
      const r = this.mirroredPixelLayer(l, surf, mm, flip, suffix)
      if (r === 'center') tally.center++
      else if (r === 'off') tally.off++
      else if (r) {
        tally.made++
        return r
      }
      return null
    }
    const copy = copyOf(layer)
    if (!copy) {
      if (tally.center) return this.toast('This sits on the car\'s center line, so its other side is itself. Move it off the center line first.', 'error', 5000)
      if (tally.off) return this.toast('Its center is not on the car\'s livery area, or there is no livery surface on the other side.', 'error', 5000)
      return this.toast('Nothing in this layer can be mirrored to the other side.', 'error')
    }
    if (copy.kind === 'pixel') this.insertLogoLayer(copy, label)
    else {
      this.structural(label, () => {
        doc.insertAbove(copy, layer)
        this.activeId = copy.id
        this.editMask = false
      })
      for (const { layer: l } of doc.walk()) if (l.kind === 'pixel') doc.changed('pixels', l)
    }
    const left = tally.center + tally.off + tally.skipped
    if (left) this.toast(`Mirrored ${tally.made} of ${tally.made + left} layers. ${tally.center ? `${tally.center} on the center line, ` : ''}${tally.off ? `${tally.off} off the livery area, ` : ''}${tally.skipped ? `${tally.skipped} fill, adjustment or template layers, ` : ''}left out.`.replace(', left out.', ' left out.'), 'info', 6000)
  }

  /** One pixel layer copied to its twin place on the other side of the car. */
  private mirroredPixelLayer(layer: PixelLayer, surf: Surface, mm: THREE.Matrix4, flip: boolean, suffix: string): PixelLayer | 'center' | 'off' | null {
    const doc = this.doc!
    let s = this.sourceOf(layer)
    // Type keeps its whole canvas as the original, so editing the copy's text sets it in place.
    if (layer.textData && !layer.source && layer.canvas.width && layer.canvas.height) {
      const w = layer.canvas.width
      const h = layer.canvas.height
      s = { kind: 'raster', image: layer.canvas, width: w, height: h, xf: { tx: layer.x + w / 2, ty: layer.y + h / 2, sx: 1, sy: 1, rot: 0, skew: 0 }, placed: false }
    }
    if (!s) return null
    // A center that falls in a gap between panels (type set wide of its panel, say) takes the
    // nearest point of the livery within a quarter of the layer's size.
    const fh = this.frameOfLayer(surf, s) ?? this.frameOfLayer(surf, s, Math.max(16, 0.25 * Math.min(Math.abs(s.width * s.xf.sx), Math.abs(s.height * s.xf.sy))))
    if (!fh) return 'off'
    const m = mirrorFrame(surf, fh.frame, mm, { flip })
    if (!m) return 'off'
    if (m.onCenter) return 'center'
    const { frame: mf, hit } = m
    const xf = descriptorXf(surf, hit, mf, s.width, s.height)
    const next: LayerSource = { ...s, xf }
    if (s.decal) next.decal = { ...this.newDecal(mf, surf.key, xf), depth: s.decal.depth, maxAngle: s.decal.maxAngle }
    else delete next.decal
    const copy: PixelLayer = { ...layer, id: newLayerId(), name: `${layer.name}${suffix}`.slice(0, 80), canvas: createCanvas(1, 1), psdExtra: undefined, mask: undefined, textData: layer.textData ? { ...layer.textData } : undefined }
    renderInto(copy, next, doc)
    linkCopies(layer, copy)
    return copy
  }

  /** A filled shape in the foreground color, as an SVG logo. */
  async shapeSource(kind: 'rect' | 'ellipse' | 'circle' | 'stripe'): Promise<{ source: LayerSource; name: string }> {
    const c = this.fg
    const shapes = {
      rect: ['Rectangle', 400, 200, `<rect width="400" height="200" fill="${c}"/>`],
      ellipse: ['Ellipse', 400, 240, `<ellipse cx="200" cy="120" rx="200" ry="120" fill="${c}"/>`],
      circle: ['Circle', 300, 300, `<circle cx="150" cy="150" r="150" fill="${c}"/>`],
      stripe: ['Stripe', 1600, 100, `<rect width="1600" height="100" fill="${c}"/>`]
    } as const
    const [name, w, h, body] = shapes[kind]
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`
    return { source: await svgSource(svg, `${name}.svg`), name }
  }

  /**
   * Layer > Preset Design Elements and Shapes: the picker of shapes, gradients and car layouts.
   * With a car layout layer active, it opens that layout to edit instead.
   */
  openPresets(): void {
    if (!this.doc) return
    const a = this.activeLayer
    if (a && a.kind === 'pixel' && a.stripes) return void this.openStripes()
    this.dialog = 'presets'
    this.emit()
  }

  /** Places a preset shape in colors a and b as an SVG logo, under LMU's number boards and stickers. */
  async placePresetShape(id: string, a: string, b: string): Promise<void> {
    const shape = presetShape(id)
    const doc = this.doc
    if (!shape || !doc) return
    await this.liftOverlays()
    try {
      const src = await svgSource(shape.svg(a, b), `${shape.name}.svg`)
      this.placeSource(src, shape.name, { label: `Place ${shape.name}`, underOverlays: true })
    } catch {
      this.toast(`Couldn't draw "${shape.name}".`, 'error', 4000)
    }
  }

  private overlayCache: { key: string; canvas: HTMLCanvasElement | null } | null = null

  /**
   * LMU: this car's blank template's number boards and series stickers, drawn at the file's size.
   * Stock liveries are one flat Body layer, so their stickers are only pixels; the template says
   * where they are. Null when no template is found for the loaded car.
   */
  private async templateOverlays(): Promise<HTMLCanvasElement | null> {
    const doc = this.doc
    if (!doc || doc.game !== 'lmu' || !this.model?.path) return null
    const car = carForModel(this.model.path)
    if (!car?.template) return null
    const key = `${car.template}|${doc.width}x${doc.height}`
    if (this.overlayCache?.key === key) return this.overlayCache.canvas
    let canvas: HTMLCanvasElement | null = null
    try {
      const want = car.template.toLowerCase()
      const local = await window.api.listTemplates().catch(() => [] as TemplateEntry[])
      let path = local.find((e) => e.source === 'lmu' && e.name.toLowerCase() === want)?.path ?? null
      if (!path) {
        const feed = await window.api.templateFeed().catch(() => [] as TemplateEntry[])
        if (feed.some((e) => e.name.toLowerCase() === want)) path = await window.api.downloadTemplate(car.template)
      }
      if (path) {
        const tpl = await openDocument(path, (await window.api.readFile(path)).data)
        const keep = overlayLayers(tpl.root)
        if (keep.length) {
          const tmp = new LiveryDocument(tpl.width, tpl.height)
          tmp.patterns = tpl.patterns
          tmp.root.children = keep
          const full = createCanvas(tpl.width, tpl.height)
          new Compositor(tmp).renderLivery(full)
          canvas = tpl.width === doc.width && tpl.height === doc.height ? full : scaledCanvas(full, doc.width, doc.height)
        }
      }
    } catch {
      canvas = null
    }
    this.overlayCache = { key, canvas }
    return canvas
  }

  /**
   * Before a preset design goes on an LMU file with no number board or sticker layers of its own
   * (a stock livery): copies the file's own number boards and stickers, where this car's template
   * has them, to a locked layer on top, so the design goes under them. Once per file; one undo step.
   */
  async liftOverlays(): Promise<void> {
    const doc = this.doc
    if (!doc || doc.game !== 'lmu' || hasOverlayLayers(doc.root)) return
    const where = await this.templateOverlays()
    if (!where || this.doc !== doc || hasOverlayLayers(doc.root)) return
    this.compositeNow()
    const lifted = createCanvas(doc.width, doc.height)
    const g = ctx2d(lifted)
    g.drawImage(this.liveryCanvas, 0, 0)
    g.globalCompositeOperation = 'destination-in'
    g.drawImage(where, 0, 0)
    g.globalCompositeOperation = 'source-over'
    const r = alphaBounds(lifted, 0)
    if (!r) return
    const layer = makePixelLayer(LIFTED_OVERLAYS, crop(lifted, r), r.x, r.y)
    layer.locked = true
    // On top of the paint, under the region map and the guides.
    const list = doc.root.children
    let i = list.length
    while (i > 0 && list[i - 1].role) i--
    const keepActive = this.activeId
    this.structural('Keep Number Boards and Stickers on Top', () => {
      list.splice(i, 0, layer)
      this.activeId = keepActive
    })
    doc.changed('pixels', layer)
    this.toast('Number boards and stickers are kept on a layer on top, so designs go under them.', 'info', 5000)
  }

  /** Arms a preset shape: the next click on the car places it (as the 3D view's Place on car does). */
  async armPresetShape(id: string, a: string, b: string): Promise<void> {
    const shape = presetShape(id)
    if (!shape || !this.doc || !this.requirePro('paint-3d')) return
    if (!this.model || !this.viewer?.modelObject) return this.toast('Load the car in the 3D view to place shapes on it.', 'error', 5000)
    await this.liftOverlays()
    this.placePending = { source: await svgSource(shape.svg(a, b), `${shape.name}.svg`), name: shape.name, underOverlays: true }
    this.place3D = true
    this.paintOn3D = false
    this.toast(`Click the car where the ${shape.name.toLowerCase()} goes.`, 'info', 4000)
    this.emit()
  }

  /** Places one of the starter graphics as an SVG logo, for any game. */
  async placeStarterGraphic(id: string): Promise<void> {
    const g = STARTER_GRAPHICS.find((x) => x.id === id)
    if (!g || !this.doc) return
    try {
      const src = await svgSource(g.svg, `${g.name}.svg`)
      this.placeSource(src, g.name, { label: 'Place Starter Graphic' })
    } catch {
      this.toast(`Couldn't draw "${g.name}".`, 'error', 4000)
    }
  }

  /** Arms a shape: the next click on the car places it. */
  async armShape(kind: 'rect' | 'ellipse' | 'circle' | 'stripe'): Promise<void> {
    if (!this.requirePro('paint-3d')) return
    this.placePending = await this.shapeSource(kind)
    this.place3D = true
    this.paintOn3D = false
    this.emit()
  }

  /** Asks for a logo file; the next click on the car places it. */
  async armLogoFile(): Promise<void> {
    if (!this.requirePro('paint-3d')) return
    const f = await window.api.openFile('image')
    if (!f) return
    const fileName = f.path.split(/[\\/]/).pop() || f.path
    await this.run(`Opening ${fileName}...`, async () => {
      this.placePending = { source: { ...(await sourceFromFile(fileName, f.data)), placed: true }, name: baseName(fileName) }
      this.place3D = true
      this.paintOn3D = false
    })
    this.emit()
  }

  /** Places the armed logo at a point of the 3D view. Returns false when the point is off the car. */
  placePendingAt(clientX: number, clientY: number, keep = false): boolean {
    const p = this.placePending
    if (!p) return false
    const hit = this.carHit(clientX, clientY)
    if (!hit) return false
    this.placeOnCar(hit, p.source, p.name, this.placeWrap, p.underOverlays)
    if (!keep) this.placePending = null
    this.emit()
    return true
  }

  setView(view: CameraView): void {
    this.viewer?.setView(view)
  }


  // ---------------------------------------------------------------- filters (GIMP's Filters, Krita's Filter menu)

  /** Opens a filter on the active layer (or its mask), with a live preview while its dialog is open. */
  openFilter(id: string): void {
    const def = filterById(id)
    const doc = this.doc
    if (!def || !doc) return
    this.commitTransform()
    this.cancelFilter()
    const t = this.editTarget()
    if (!t) return
    const values = this.lastFilter?.id === id ? { ...this.lastFilter.values } : defaultValues(def)
    if (!def.params.length) {
      void this.applyFilterNow(def, values)
      return
    }
    const edit = new PixelEdit(doc, t.layer, t.which)
    this.filterSession = { def, edit, values }
    this.dialog = 'filter'
    this.renderFilter()
    this.emit()
  }

  /** New values from the filter dialog: the preview follows shortly after. */
  previewFilter(values: FilterValues): void {
    const s = this.filterSession
    if (!s) return
    s.values = { ...values }
    if (this.filterTimer !== null) clearTimeout(this.filterTimer)
    this.filterTimer = window.setTimeout(() => {
      this.filterTimer = null
      this.renderFilter()
    }, 70)
    this.emit()
  }

  private renderFilter(): void {
    const s = this.filterSession
    if (!s) return
    this.filterInto(s.edit, s.def, s.values)
    s.edit.markAll()
    this.doc?.changed('pixels', s.edit.layer)
  }

  /** Runs a filter on the edit's starting pixels, keeping the original outside the selection. */
  private filterInto(edit: PixelEdit, def: FilterDef, values: FilterValues): void {
    const base = edit.base
    let out = edit.which === 'mask' ? filterMaskCanvas(base, def, values) : def.apply(base, values)
    if (edit.which === 'pixels' && edit.layer.lockAlpha) {
      // Alpha lock: the filter changes color only.
      const keep = cloneCanvas(base)
      const kg = ctx2d(keep)
      kg.globalCompositeOperation = 'source-in'
      kg.drawImage(out, 0, 0)
      out = keep
    }
    const g = ctx2d(edit.canvas)
    g.save()
    g.globalAlpha = 1
    g.globalCompositeOperation = 'copy'
    g.drawImage(out, 0, 0)
    g.restore()
    const sel = this.selection
    if (!sel) return
    // canvas = original outside the selection + result inside it (premultiplied, so a soft edge blends).
    const m = sel.mask()
    const inside = cloneCanvas(edit.canvas)
    const ig = ctx2d(inside)
    ig.globalCompositeOperation = 'destination-in'
    ig.drawImage(m, -edit.ox, -edit.oy)
    const outside = cloneCanvas(base)
    const og = ctx2d(outside)
    og.globalCompositeOperation = 'destination-out'
    og.drawImage(m, -edit.ox, -edit.oy)
    g.save()
    g.globalCompositeOperation = 'copy'
    g.drawImage(outside, 0, 0)
    g.globalCompositeOperation = 'lighter'
    g.drawImage(inside, 0, 0)
    g.restore()
  }

  applyFilter(): void {
    const s = this.filterSession
    if (!s) return
    if (this.filterTimer !== null) {
      clearTimeout(this.filterTimer)
      this.filterTimer = null
      this.renderFilter()
    }
    this.filterSession = null
    if (this.dialog === 'filter') this.dialog = null
    const layer = s.edit.layer
    s.edit.markAll()
    const e = s.edit.commit(s.def.label, () => this.doc?.changed('pixels', layer))
    if (e) this.history.push(e)
    this.lastFilter = { id: s.def.id, values: { ...s.values } }
    this.doc?.changed('pixels', layer)
    this.emit()
  }

  cancelFilter(): void {
    const s = this.filterSession
    if (this.filterTimer !== null) {
      clearTimeout(this.filterTimer)
      this.filterTimer = null
    }
    if (!s) return
    this.filterSession = null
    if (this.dialog === 'filter') this.dialog = null
    s.edit.cancel()
    s.edit.doc.changed('pixels', s.edit.layer, false)
    this.emit()
  }

  /** Runs a filter straight away (no dialog), as one undo step. */
  async applyFilterNow(def: FilterDef, values: FilterValues): Promise<void> {
    const doc = this.doc
    const t = this.editTarget()
    if (!doc || !t) return
    await this.run(`${def.label}...`, async () => {
      const edit = new PixelEdit(doc, t.layer, t.which)
      this.filterInto(edit, def, values)
      edit.markAll()
      const e = edit.commit(def.label, () => doc.changed('pixels', t.layer))
      if (e) this.history.push(e)
      this.lastFilter = { id: def.id, values: { ...values } }
      doc.changed('pixels', t.layer)
    })
  }

  /** Filter > Repeat: the last filter with the same settings. */
  repeatFilter(): void {
    const last = this.lastFilter
    const def = last ? filterById(last.id) : undefined
    if (!last || !def) return this.toast('No filter has been used yet.', 'info', 2500)
    void this.applyFilterNow(def, last.values)
  }

  // ---------------------------------------------------------------- adjustment and pattern layers

  newAdjustment(kind: AdjustmentKind): void {
    const doc = this.doc
    if (!doc) return
    const ch = (): { shadowInput: number; highlightInput: number; shadowOutput: number; highlightOutput: number; midtoneInput: number } => ({
      shadowInput: 0,
      highlightInput: 255,
      shadowOutput: 0,
      highlightOutput: 255,
      midtoneInput: 1
    })
    const adjustment: PsdAdjustment =
      kind === 'hue/saturation'
        ? { type: 'hue/saturation', master: { hue: 0, saturation: 0, lightness: 0 } }
        : kind === 'brightness/contrast'
          ? { type: 'brightness/contrast', brightness: 0, contrast: 0, useLegacy: false }
          : kind === 'levels'
            ? { type: 'levels', channels: [ch(), ch(), ch(), ch()] }
            : { type: 'invert' }
    const names: Record<AdjustmentKind, string> = { 'hue/saturation': 'Hue/Saturation', 'brightness/contrast': 'Brightness/Contrast', levels: 'Levels', invert: 'Invert' }
    const layer: AdjustmentLayer = {
      id: newLayerId(),
      kind: 'adjustment',
      name: `${names[kind]} 1`,
      visible: true,
      opacity: 1,
      blendMode: 'normal',
      clipping: false,
      locked: false,
      adjustment
    }
    // A selection becomes the adjustment's mask, as in Photoshop.
    if (this.selection) {
      const c = createCanvas(doc.width, doc.height)
      ctx2d(c).drawImage(this.selection.mask(), 0, 0)
      layer.mask = { canvas: c, x: 0, y: 0, defaultColor: 0, disabled: false }
    }
    this.structural(`New ${names[kind]} Layer`, () => {
      doc.insertAbove(layer, this.insertionPoint())
      this.activeId = layer.id
    })
  }

  /** Edits an adjustment layer's settings (slider drags fold into one undo step). */
  setAdjustment(layer: AdjustmentLayer, patch: Record<string, unknown>): void {
    this.setProps(layer, { adjustment: { ...layer.adjustment, ...patch } as PsdAdjustment } as Partial<Layer>, 'Edit Adjustment')
  }

  /** Fills a new layer with a pattern (carbon, hex, camo...), inside the selection if there is one. */
  newPatternLayer(o: PatternOptions, name: string): void {
    const doc = this.doc
    if (!doc) return
    const c = createCanvas(doc.width, doc.height)
    const area = this.selection?.bounds() ?? { x: 0, y: 0, w: doc.width, h: doc.height }
    drawPattern(c, area, o)
    if (this.selection) {
      const g = ctx2d(c)
      g.globalCompositeOperation = 'destination-in'
      g.drawImage(this.selection.mask(), 0, 0)
    }
    this.newLayer(name, c, 0, 0, 'Pattern Layer')
  }

  /** Lock transparent pixels (Krita's alpha lock): painting keeps the layer's coverage. */
  toggleLockAlpha(): void {
    const a = this.activeLayer
    if (!a) return
    if (a.kind !== 'pixel') return this.toast('Alpha lock works on pixel layers.', 'info', 2500)
    this.setProps(a, { lockAlpha: !a.lockAlpha } as Partial<Layer>, a.lockAlpha ? 'Unlock Transparency' : 'Lock Transparency')
    this.toast(a.lockAlpha ? `Alpha lock on: painting on "${a.name}" stays inside its pixels.` : 'Alpha lock off.', 'info', 2500)
  }

  // ---------------------------------------------------------------- image and canvas size

  /** Runs a change to the whole document (its size or orientation) as one undo step. */
  private docOp(label: string, fn: (doc: LiveryDocument) => boolean | void): void {
    const doc = this.doc
    if (!doc) return
    this.commitTransform()
    this.cancelFilter()
    const before = captureDoc(doc)
    if (fn(doc) === false) return
    const after = captureDoc(doc)
    const refresh = (): void => {
      this.attachSize(doc)
      if (this.tool === 'crop') this.cropRect = { x: 0, y: 0, w: doc.width, h: doc.height }
      doc.changed('structure')
      this.compositeNow()
      this.invalidateOverlay()
      setTimeout(() => this.viewCommand('fit'), 0)
      this.emit()
    }
    refresh()
    this.history.push({
      label,
      bytes: stateBytes(after),
      undo: () => {
        restoreDoc(doc, before)
        refresh()
      },
      redo: () => {
        restoreDoc(doc, after)
        refresh()
      }
    })
  }

  /** Scales the whole image. Logos and other originals are rendered again from their sources. */
  imageSize(w: number, h: number): void {
    w = Math.round(w)
    h = Math.round(h)
    const doc = this.doc
    if (!doc || w < 1 || h < 1 || (w === doc.width && h === doc.height)) return
    if (w > 16384 || h > 16384) return this.toast('The largest size is 16384 px a side.', 'error')
    this.docOp('Image Size', (d) => transformDocument(d, scaling(w / d.width, h / d.height), w, h))
  }

  /** Changes the canvas around the image. ax, ay: where the image stays, 0 (left/top) to 1 (right/bottom). */
  canvasSize(w: number, h: number, ax: number, ay: number, fill: string | null): void {
    w = Math.round(w)
    h = Math.round(h)
    const doc = this.doc
    if (!doc || w < 1 || h < 1 || (w === doc.width && h === doc.height)) return
    if (w > 16384 || h > 16384) return this.toast('The largest size is 16384 px a side.', 'error')
    const ox = Math.round((w - doc.width) * ax)
    const oy = Math.round((h - doc.height) * ay)
    this.docOp('Canvas Size', (d) => {
      const old = { x: ox, y: oy, w: d.width, h: d.height }
      transformDocument(d, translation(ox, oy), w, h)
      cropToDocument(d)
      extendBackground(d, old, fill)
    })
  }

  /** Crops the canvas to a rectangle (whole pixels). */
  cropTo(r: { x: number; y: number; w: number; h: number }, label = 'Crop'): void {
    const doc = this.doc
    if (!doc) return
    const x = Math.round(r.x)
    const y = Math.round(r.y)
    const w = Math.round(r.w)
    const h = Math.round(r.h)
    if (w < 1 || h < 1) return
    if (x === 0 && y === 0 && w === doc.width && h === doc.height) return
    this.docOp(label, (d) => {
      transformDocument(d, translation(-x, -y), w, h)
      cropToDocument(d)
    })
  }

  cropToSelection(): void {
    const sel = this.selection
    if (!sel || sel.inverted) return this.toast('Could not complete the command because there is no selection.', 'error')
    const b = sel.bounds()
    if (b.w < 1 || b.h < 1) return this.toast('The selection is empty.', 'error')
    this.cropTo(b, 'Crop to Selection')
  }

  /** Crops away the transparent edges of the visible image. */
  trim(): void {
    const doc = this.doc
    if (!doc) return
    this.compositeNow()
    const b = alphaBounds(this.liveryCanvas, 0)
    if (!b) return this.toast('The image is empty.', 'error')
    if (b.w === doc.width && b.h === doc.height) return this.toast('No transparent edges to trim.', 'info')
    this.cropTo(b, 'Trim')
  }

  /** Turns or mirrors the whole canvas. Pixels move exactly; nothing is resampled. */
  turnCanvas(kind: 'cw' | 'ccw' | '180' | 'flip-h' | 'flip-v'): void {
    const doc = this.doc
    if (!doc) return
    const t = canvasTurn(kind, doc.width, doc.height)
    const label = kind === 'flip-h' ? 'Flip Canvas Horizontal' : kind === 'flip-v' ? 'Flip Canvas Vertical' : 'Rotate Canvas'
    this.docOp(label, (d) => transformDocument(d, t.m, t.w, t.h))
  }

  // ---------------------------------------------------------------- grid, symmetry, view

  setGrid(patch: { showGrid?: boolean; gridSize?: number; snapToGrid?: boolean }): void {
    if (patch.showGrid !== undefined) this.showGrid = patch.showGrid
    if (patch.gridSize !== undefined) this.gridSize = Math.max(2, Math.round(patch.gridSize))
    if (patch.snapToGrid !== undefined) this.snapToGrid = patch.snapToGrid
    for (const fn of this.compositeListeners) fn()
    this.emit()
    void window.api.setSettings({ showGrid: this.showGrid, gridSize: this.gridSize, snapToGrid: this.snapToGrid })
  }

  /** A document point moved to the nearest grid line when Snap to Grid is on. */
  snap(x: number, y: number): [number, number] {
    if (!this.snapToGrid) return [x, y]
    const s = this.gridSize
    return [Math.round(x / s) * s, Math.round(y / s) * s]
  }

  setSymmetry(s: Symmetry): void {
    this.settings = { ...this.settings, symmetry: s }
    for (const fn of this.compositeListeners) fn()
    this.emit()
  }

  private lastSymmetry: Symmetry = 'x'

  toggleSymmetry(): void {
    if (this.settings.symmetry === 'off') this.setSymmetry(this.lastSymmetry)
    else {
      this.lastSymmetry = this.settings.symmetry
      this.setSymmetry('off')
    }
    const names: Record<Symmetry, string> = { off: '', x: 'left/right', y: 'top/bottom', xy: 'four ways', car: 'car sides' }
    this.toast(this.settings.symmetry === 'off' ? 'Symmetry off' : `Symmetry on (${names[this.settings.symmetry]})`, 'info', 1800)
  }

  setSymmetryAxis(x: number | null, y: number | null): void {
    if (x !== null) this.symmetryX = x
    if (y !== null) this.symmetryY = y
    for (const fn of this.compositeListeners) fn()
    this.emit()
  }

  // ---------------------------------------------------------------- game: LMU or iRacing

  setGame(game: Game): void {
    const doc = this.doc
    if (!doc || doc.game === game) return
    const was = doc.game
    doc.game = game
    if (game !== 'iracing' && this.iracingLive) this.stopIracingLive('Live preview in iRacing is off.')
    doc.regionVersion++
    this.lastRegion = -1
    this.lastFinish = -1
    this.viewer?.setSpecMode(game === 'iracing')
    this.applyViewerFinishes()
    this.compositeNow()
    if (game === 'image') this.layout = '2d'
    else if (was === 'image') this.layout = this.app?.layout ?? 'split'
    this.toast(game === 'image' ? 'Image mode' : game === 'iracing' ? 'iRacing mode' : game === 'acc' ? 'ACC mode' : 'Le Mans Ultimate mode', 'info', 2000)
    this.emit()
  }

  /** iRacing's spec map: R metallic, G roughness, B clear coat; exported as car_spec_<id>.tga. */
  createSpecMapGroup(): void {
    const doc = this.doc
    if (!doc) return
    if (doc.specRoot()) {
      this.toast('The document already has a spec map group.', 'info')
      return
    }
    const [r, g, b] = DEFAULT_SPEC
    const grp = makeGroup('Spec map', [makeFill('Spec base (gloss paint)', r, g, b), makePixelLayer('Spec paint', createCanvas(1, 1))])
    grp.role = 'spec'
    grp.visible = false
    this.structural('Create Spec Map Group', () => {
      doc.root.children.push(grp)
      this.activeId = grp.children[1].id
    })
    if (doc.game !== 'iracing') this.setGame('iracing')
  }

  async newIracing(color = '#d8d8d8'): Promise<void> {
    if (!(await this.confirmDiscard())) return
    this.newBlank(2048, 2048, color, 'iracing')
  }

  /** Which template (or saved file) a car folder is remembered for; none for an untitled paint. */
  private iracingCarKey(): string | null {
    const doc = this.doc
    if (!doc) return null
    if (this.templateOrigin) return templateKey(baseName(this.templateOrigin.path))
    return doc.path ? templateKey(doc.name) : null
  }

  iracingDefaults(): IracingExportSettings {
    const a = this.app
    const last = a?.lastIracingExport
    const key = this.iracingCarKey()
    const carFolder = (key && a?.iracingCarFolders?.[key]) || last?.carFolder || ''
    return { kind: last?.kind ?? 'car', carFolder, size: last?.size ?? 2048, spec: last?.spec ?? true }
  }

  /** Writes the paint and spec map from the current composite; returns the file names. */
  private async writeIracingFiles(folder: string, s: IracingExportSettings, id: string): Promise<string[]> {
    const names = iracingFileNames(s.kind, id)
    const bytes = this.iracingBytes(s.size, !!(s.spec && names.spec))
    await window.api.writeFile(joinPath(folder, names.paint), bytes.paint)
    const written = [names.paint]
    if (bytes.spec && names.spec) {
      await window.api.writeFile(joinPath(folder, names.spec), bytes.spec)
      written.push(names.spec)
    }
    return written
  }

  /** The paint and spec map as iRacing reads them (24-bit TGAs), from the current composite. */
  private iracingBytes(size: number, withSpec: boolean): { paint: Uint8Array; spec: Uint8Array | null } {
    const paint = writeTga(canvasRgba(scaledCanvas(this.liveryCanvas, size, size)), { bits: 24 })
    if (!withSpec) return { paint, spec: null }
    const spec = createCanvas(size, size)
    const g = ctx2d(spec)
    g.fillStyle = `rgb(${DEFAULT_SPEC.join(',')})`
    g.fillRect(0, 0, size, size)
    if (this.hasRegion) {
      g.imageSmoothingQuality = 'high'
      g.drawImage(this.regionCanvas, 0, 0, size, size)
    }
    return { paint, spec: writeTga(canvasRgba(spec), { bits: 24 }) }
  }

  /** Writes the paint (and spec map) where iRacing reads custom paints. */
  async exportIracing(paintFolder: string, s: IracingExportSettings, id: string): Promise<void> {
    const doc = this.doc
    if (!doc) return
    this.commitTransform()
    const cleanId = id.trim()
    if (!/^\d+$/.test(cleanId)) return this.toast(s.kind === 'team' ? 'Enter your iRacing team ID (numbers only).' : 'Enter your iRacing customer ID (numbers only).', 'error', 6000)
    const names = iracingFileNames(s.kind, cleanId)
    if (names.inCarFolder && !s.carFolder.trim()) return this.toast("Choose the car's paint folder.", 'error', 5000)
    const folder = names.inCarFolder ? joinPath(paintFolder, s.carFolder.trim()) : paintFolder
    await this.run('Exporting to iRacing...', async () => {
      this.compositeNow()
      const written = await this.writeIracingFiles(folder, s, cleanId)
      const cars = { ...(this.app?.iracingCarFolders ?? {}) }
      const key = this.iracingCarKey()
      if (names.inCarFolder && key) cars[key] = s.carFolder.trim()
      await this.saveAppSettings({
        iracingPaintFolder: paintFolder,
        iracingCarFolders: cars,
        lastIracingExport: s,
        ...(s.kind === 'team' ? { iracingTeamId: cleanId } : { iracingCustomerId: cleanId })
      })
      const where = names.inCarFolder ? `paint\\${s.carFolder.trim()}` : 'paint'
      this.toast(`Exported ${written.join(' and ')} to ${where} at ${fmtTime()}.`, 'ok', 6000)
    })
  }

  /** Turns live preview in iRacing on or off. */
  async toggleIracingLive(): Promise<void> {
    if (this.iracingLive) return this.stopIracingLive('Live preview in iRacing is off.')
    const doc = this.doc
    const a = this.app
    if (!doc) return
    if (doc.game !== 'iracing') return this.toast('Live preview works on iRacing paints. Switch this file to iRacing first.', 'error', 6000)
    const s = this.iracingDefaults()
    const folder = a?.iracingPaintFolder ?? (await window.api.iracingPaintFolder())
    const t = liveTarget(s, { customer: a?.iracingCustomerId ?? '', team: a?.iracingTeamId ?? '' }, folder, iracingFileNames)
    if (!t.ok || !a?.lastIracingExport) {
      this.toast(`${t.ok ? 'Export to iRacing once first.' : t.reason} Then turn on live preview.`, 'info', 7000)
      this.dialog = 'export-iracing'
      this.emit()
      return
    }
    this.commitTransform()
    this.iracingLive = true
    this.iracingLiveStatus = { time: null, where: t.where }
    this.emit()
    this.liveGuardTimer = window.setInterval(() => void this.liveGuardTick(), 3000)
    await this.liveScheduler.flush(true)
    if (!this.iracingLive) return
    const st = this.iracingLiveStatus
    if (st?.error) return
    let msg = `Live preview in iRacing is on: ${t.paint}${t.spec ? ` and ${t.spec}` : ''} in ${t.where} update about a second after each change. iRacing's car viewer (Cars, 3D view) shows each new file. In a session, press Ctrl+R in the sim to reload paints.`
    if (await window.api.tradingPaintsRunning()) {
      msg += ' Trading Paints is running and can replace these files with your Trading Paints paint. Pause it or close it while you preview.'
      this.toast(msg, 'error', 14000)
    } else this.toast(msg, 'ok', 10000)
  }

  stopIracingLive(message?: string): void {
    if (!this.iracingLive) return
    this.iracingLive = false
    this.liveScheduler.stop()
    if (this.liveGuardTimer !== null) window.clearInterval(this.liveGuardTimer)
    this.liveGuardTimer = null
    this.iracingLiveStatus = null
    if (message) this.toast(message, 'info', 4000)
    this.emit()
  }

  /** The files live preview writes to now, or null. */
  private liveFiles(): { folder: string; names: string[]; where: string } | null {
    const a = this.app
    const t = liveTarget(this.iracingDefaults(), { customer: a?.iracingCustomerId ?? '', team: a?.iracingTeamId ?? '' }, a?.iracingPaintFolder ?? null, iracingFileNames)
    if (!t.ok) return null
    return { folder: t.folder, names: t.spec ? [t.paint, t.spec] : [t.paint], where: t.where }
  }

  /**
   * While live preview is on, the files are the app's: the Trading Paints downloader can put its
   * paint back over them, and then the app writes the livery again.
   */
  private async liveGuardTick(): Promise<void> {
    if (!this.iracingLive || this.liveGuardBusy || this.liveScheduler.busy) return
    const f = this.liveFiles()
    if (!f) return
    this.liveGuardBusy = true
    try {
      const changed = await window.api.iracingLiveChanged(f.folder, f.names)
      if (!changed.length || !this.iracingLive) return
      await this.liveScheduler.flush(true)
      const st = this.iracingLiveStatus
      if (!st || st.error) return
      st.putBack = (st.putBack ?? 0) + 1
      if (st.putBack === 1) this.toast(`Something replaced ${changed.join(' and ')} in ${f.where} (usually the Trading Paints downloader). Put your livery back. Pause Trading Paints while you preview.`, 'info', 9000)
      this.emit()
    } finally {
      this.liveGuardBusy = false
    }
  }

  /** Puts back the paint that was in iRacing's folder before live preview replaced it. */
  async restoreIracingPaint(): Promise<void> {
    if (!this.doc || this.doc.game !== 'iracing') return this.toast('Open the iRacing paint whose files you want to restore.', 'info', 5000)
    const f = this.liveFiles()
    if (!f) return this.toast('Set up Export to iRacing first, so the app knows which files to restore.', 'info', 6000)
    this.stopIracingLive()
    const r = await window.api.iracingRestoreLive(f.folder, f.names)
    if (r.error) return this.toast(`Couldn't restore: ${r.error}`, 'error', 8000)
    if (!r.written.length) return this.toast(`No backup in ${f.where}\\Liveryhaus backup for these files.`, 'info', 6000)
    this.toast(`Put back ${r.written.join(' and ')} in ${f.where}. Live preview is off.`, 'ok', 7000)
  }

  /**
   * Adds the paint iRacing loads now (car_<ID>.tga in the car folder, often a Trading Paints
   * paint) as a layer, to work on top of it.
   */
  async importIracingPaint(): Promise<void> {
    const doc = this.doc
    if (!doc) return
    // LMU: the livery last exported for this file's game.
    if (doc.game !== 'iracing') {
      const a = this.app
      if (doc.game !== 'lmu' || !a?.exportFolder || !a.lastExportName)
        return this.toast(doc.game === 'lmu' ? 'Export to LMU once first, so the app knows which livery to read.' : 'This works for LMU and iRacing liveries.', 'info', 6000)
      const name = `${a.lastExportName}.tga`
      const p = joinPath(a.exportFolder, name)
      if (!(await window.api.exists(p))) return this.toast(`There is no ${name} in ${a.exportFolder}.`, 'info', 6000)
      return this.importPaintFile(p, `Exported livery (${name})`)
    }
    const f = this.liveFiles()
    if (!f) {
      this.toast('Set up Export to iRacing first, so the app knows which car and ID to read.', 'info', 6000)
      this.dialog = 'export-iracing'
      return this.emit()
    }
    const path = joinPath(f.folder, f.names[0])
    if (!(await window.api.exists(path))) return this.toast(`There is no ${f.names[0]} in ${f.where}.`, 'info', 6000)
    return this.importPaintFile(path, `Current iRacing paint (${f.names[0]})`)
  }

  private async importPaintFile(path: string, label: string): Promise<void> {
    const doc = this.doc
    if (!doc) return
    await this.run('Importing the current paint...', async () => {
      const file = await window.api.readFile(path)
      const img = readTga(file.data)
      let c = createCanvas(img.width, img.height)
      ctx2d(c).putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0)
      if (img.width !== doc.width || img.height !== doc.height) c = scaledCanvas(c, doc.width, doc.height)
      this.newLayer(label, c, 0, 0, 'Import Current Paint')
      this.toast(`Added ${label} as a layer.`, 'ok', 5000)
    })
  }

  /**
   * Trading Paints serves its own copy of a paint and puts it back over local files. Uploading
   * the livery there makes it the one Trading Paints serves: this saves the paint as a TGA (and
   * the spec map's .mip, which only the sim makes, when there is one) and opens the upload page.
   */
  async sendToTradingPaints(): Promise<void> {
    const doc = this.doc
    if (!doc) return
    this.commitTransform()
    const f = this.liveFiles()
    const name = `${(doc.name || 'paint').replace(/\.[a-z0-9]+$/i, '')}_paint.tga`
    const out = await window.api.saveDialog(name, [{ name: 'TGA', extensions: ['tga'] }], this.app?.exportFolder ?? undefined)
    if (!out) return
    let mip: string | null = null
    await this.run('Saving the paint for Trading Paints...', async () => {
      this.compositeNow()
      await window.api.writeFile(out, this.iracingBytes(2048, false).paint)
      if (f && f.names[1]) {
        const mipName = f.names[1].replace(/\.tga$/, '.mip')
        const src = joinPath(f.folder, mipName)
        if (await window.api.exists(src)) {
          mip = joinPath(dirName(out), mipName)
          await window.api.writeFile(mip, (await window.api.readFile(src)).data)
        }
      }
    })
    await window.api.openTradingPaintsUpload()
    const base = baseName(out)
    this.toast(
      mip
        ? `Saved ${base} (upload it as the paint) and ${baseName(mip)} (the spec map slot only). The Trading Paints upload page is open. Custom spec maps need Trading Paints Pro.`
        : `Saved ${base}: upload it as the paint on the Trading Paints page that just opened. For a spec map, export to iRacing and open the car in iRacing once so the sim makes car_spec_<ID>.mip, then send again.`,
      'ok',
      14000
    )
  }

  /** One live preview write: the current paint and spec map into the car's paint folder. */
  private async writeIracingLive(): Promise<void> {
    const doc = this.doc
    const a = this.app
    if (!doc || !this.iracingLive) return
    const s = this.iracingDefaults()
    const t = liveTarget(s, { customer: a?.iracingCustomerId ?? '', team: a?.iracingTeamId ?? '' }, a?.iracingPaintFolder ?? null, iracingFileNames)
    if (!t.ok) {
      this.stopIracingLive(`Live preview in iRacing stopped. ${t.reason}`)
      return
    }
    this.compositeNow()
    const bytes = this.iracingBytes(s.size, !!t.spec)
    const files = [{ name: t.paint, data: bytes.paint }]
    if (bytes.spec && t.spec) files.push({ name: t.spec, data: bytes.spec })
    const r = await window.api.iracingWriteLive(t.folder, files)
    if (!this.iracingLive) return
    if (r.error) {
      this.iracingLiveStatus = { time: null, where: t.where, error: r.error }
      this.toast(`Live preview couldn't write to ${t.where}: ${r.error}`, 'error', 8000)
    } else {
      this.iracingLiveStatus = { time: fmtTime(), where: t.where, putBack: this.iracingLiveStatus?.putBack }
      if (r.backups.length) this.toast(`Kept a copy of the ${r.backups.join(' and ')} that ${r.backups.length === 1 ? 'was' : 'were'} there in ${t.where}\\Liveryhaus backup. File > Restore iRacing Paint puts ${r.backups.length === 1 ? 'it' : 'them'} back.`, 'info', 8000)
    }
    this.emit()
  }

  async exportIracingQuick(): Promise<void> {
    const doc = this.doc
    const a = this.app
    if (!doc) return
    const s = this.iracingDefaults()
    const id = s.kind === 'team' ? a?.iracingTeamId : a?.iracingCustomerId
    const folder = a?.iracingPaintFolder ?? (await window.api.iracingPaintFolder())
    if (!a?.lastIracingExport || !id || !folder || (iracingFileNames(s.kind, id).inCarFolder && !s.carFolder)) {
      this.dialog = 'export-iracing'
      this.emit()
      return
    }
    await this.exportIracing(folder, s, id)
    this.warnAfterExport({ game: 'iracing', size: s.size, spec: s.spec })
  }

  /** Ctrl+E: export for the game this file is for. */
  async exportQuick(): Promise<void> {
    if (this.doc?.game === 'acc') return this.installAccQuick()
    if (this.doc?.game === 'image') {
      this.dialog = 'export-image'
      this.emit()
      return
    }
    if (this.doc?.game === 'iracing') return this.exportIracingQuick()
    return this.exportLmuQuick()
  }

  // ---------------------------------------------------------------- ACC install

  /** The key Install in ACC keeps a file's choices under. */
  accInstallKey(): string {
    const doc = this.doc
    return doc ? (doc.path ?? doc.name) : ''
  }

  /** What Install in ACC wrote last for this file. */
  accInstallFor(): AccInstallSettings | null {
    return this.app?.accInstalls?.[this.accInstallKey()] ?? null
  }

  /** The ACC car (carModelType) this file is for, from the template it was opened from; null when unknown. */
  async accCarOfDoc(): Promise<number | null> {
    const doc = this.doc
    if (!doc) return null
    const lib = await window.api.accLibrary().catch(() => [] as AccLibraryCar[])
    const key = templateKey(doc.templateName ?? doc.name)
    const path = doc.path ?? undefined
    const car =
      lib.find((c) => c.template && templateKey(c.template.name) === key) ??
      lib.find((c) => path && path.startsWith(c.folder)) ??
      lib.find((c) => this.model?.path && c.model === this.model.path)
    return car?.modelType ?? null
  }

  /** The livery as the PNG ACC reads, at the size given. */
  private async accPng(size: number): Promise<Uint8Array> {
    this.compositeNow()
    return encodeCanvas(scaledCanvas(this.liveryCanvas, size, size), 'png')
  }

  /**
   * Install in ACC: writes Customs\Liveries\<name>\decals.png (or sponsors.png) with its material,
   * the car file in Customs\Cars, and removes the DDS files ACC made from the old picture.
   */
  async installAcc(customs: string, o: AccInstallSettings): Promise<boolean> {
    const doc = this.doc
    if (!doc) return false
    this.commitTransform()
    const res = await this.run('Installing in ACC...', async () => {
      const png = await this.accPng(o.size)
      const r = await window.api.accInstall({
        customs,
        skinName: o.skinName,
        modelType: o.modelType ?? undefined,
        raceNumber: o.raceNumber ?? undefined,
        teamName: o.teamName || undefined,
        file: o.file,
        png,
        material: doc.accMaterial ? accMaterialJson(doc.accMaterial) : undefined
      })
      const key = this.accInstallKey()
      await this.saveAppSettings({ accCustomsFolder: customs, accInstalls: { ...(this.app?.accInstalls ?? {}), [key]: { ...o, skinName: lastPart(r.liveryFolder) } } })
      return r
    })
    if (!res) return false
    const car = res.carFile ? `${res.carFileNew ? 'a new car file' : 'its car file'} (${lastPart(res.carFile)})` : 'no car file (pick the car to make one)'
    const dds = res.removed.length ? ` Removed ${res.removed.length} old DDS file${res.removed.length === 1 ? '' : 's'} so ACC shows the new paint.` : ''
    this.toast(`Installed "${lastPart(res.liveryFolder)}" in ACC at ${fmtTime()}: ${o.file}.png and ${car}.${dds}`, 'ok', 8000)
    return true
  }

  /** Ctrl+E on an ACC file: repeats the last install of this file, or opens Install in ACC. */
  async installAccQuick(): Promise<void> {
    if (!this.doc) return
    const last = this.accInstallFor()
    const customs = this.app?.accCustomsFolder
    if (!last || !customs) {
      this.dialog = 'install-acc'
      this.emit()
      return
    }
    await this.installAcc(customs, last)
  }

  // ---------------------------------------------------------------- templates

  /** Opens a template as a new, untitled livery (the template file is never overwritten). */
  async openTemplate(entry: Pick<TemplateEntry, 'path' | 'source'>, makeThumb = false): Promise<void> {
    if (!(await this.confirmDiscard())) return
    const path = entry.path
    await this.run(`Opening ${baseName(path)}...`, async () => {
      const f = await window.api.readFile(path)
      const doc = await openDocument(path, f.data)
      doc.path = null
      doc.dirty = false
      if (entry.source === 'iracing') doc.game = 'iracing'
      else if (entry.source === 'lmu') doc.game = 'lmu'
      else if (entry.source === 'acc') {
        doc.game = 'acc'
        doc.templateName ??= baseName(path).replace(/\.[^.]+$/, '')
      }
      this.dialog = null
      this.setDocument(doc)
      this.templateOrigin = { path, source: entry.source }
      await this.autoModelFor(doc, path)
      if (makeThumb) await this.saveThumbnail(path)
      if (doc.game === 'lmu' && !doc.regionRoot()) this.toast('This template has no Region group. Layer > Create Region Group (LMU) adds one.', 'info', 7000)
      if (doc.game === 'iracing' && !doc.specRoot()) this.toast('No spec map in this template. Layer > Create Spec Map Group (iRacing) adds one.', 'info', 7000)
    })
    this.app = await window.api.getSettings()
    this.emit()
  }

  /**
   * Opens a stock livery from the stock livery pack as a new, untitled LMU file. The pack's copy
   * is left as it is. The car comes from the livery's entry in the list, not from its file name.
   */
  async openStockLivery(livery: StockLivery, path: string): Promise<void> {
    if (!(await this.confirmDiscard())) return
    await this.run(`Opening ${baseName(path)}...`, async () => {
      const f = await window.api.readFile(path)
      const doc = await openDocument(path, f.data)
      doc.path = null
      doc.dirty = false
      doc.game = 'lmu'
      doc.stockLivery = livery.id
      this.dialog = null
      this.setDocument(doc)
      this.templateOrigin = null
    })
    await this.stockModelFor(livery)
    this.app = await window.api.getSettings()
    this.emit()
  }

  /**
   * The stock livery a file is, or was started from: by the note saved in it, by where it is in
   * the stock livery folder, or for a copy kept elsewhere, by its file name (or with bySum, its checksum).
   */
  private async stockLiveryFor(doc: LiveryDocument, path?: string, bySum = false): Promise<StockLivery | null> {
    if (doc.game !== 'lmu' && !doc.stockLivery) return null
    let list: StockLivery[]
    try {
      list = await window.api.stockLiveries()
    } catch {
      return null
    }
    if (!list.length) return null
    if (doc.stockLivery) {
      const l = list.find((x) => x.id === doc.stockLivery)
      if (l) return l
    }
    if (!path || !/\.psd$/i.test(path)) return null
    const norm = (p: string): string => p.replace(/\\/g, '/').toLowerCase()
    const byPath = list.find((x) => norm(x.path) === norm(path))
    if (byPath) return byPath
    if (bySum) {
      const sha = await window.api.fileSha256(path)
      return (sha && list.find((x) => x.sha256 === sha.toLowerCase())) || null
    }
    // A copy under its own name, kept in a folder named for the car, as the stock folder has them.
    const file = (path.split(/[\\/]/).pop() ?? '').toLowerCase()
    const folder = (path.split(/[\\/]/).slice(-2, -1)[0] ?? '').toLowerCase()
    const byName = list.filter((x) => (x.path.split(/[\\/]/).pop() ?? '').toLowerCase() === file)
    return byName.find((x) => x.vehicleFolder.toLowerCase() === folder) ?? (byName.length === 1 ? byName[0] : null)
  }

  /**
   * Loads the 3D model for a stock livery: the car's model for the livery's season (a 2026 livery
   * gets the 2026 car, not the first model in the car's folder), the user's own copy first.
   */
  private async stockModelFor(livery: StockLivery): Promise<void> {
    const { order, exact } = orderStockModels(livery, CATALOG_CARS)
    const releaseBundled = (): void => {
      if (this.fleet.some((car) => car.path === this.model?.path)) {
        this.viewer?.releaseModel()
        this.pendingModel = null
        this.model = null
        this.emit()
      }
    }
    if (!order.length) {
      releaseBundled()
      this.toast(`There is no 3D model of the ${livery.displayName}. The livery opens in 2D only.`, 'info', 6000)
      return
    }
    // The whole file name, with its extension: the list names models as "<car>.glb".
    const file = (p: string): string => (p.split(/[\\/]/).pop() ?? p).toLowerCase()
    const known = this.app?.carModels ?? {}
    // The model already loaded, if it is the one for this livery. Another model of the same car
    // (an earlier season) is swapped, as its UV layout can differ.
    const best = order[0].toLowerCase()
    const bestCar = carForModel(order[0])
    if (this.model?.path && (file(this.model.path) === best || (!!bestCar && known[bestCar.id] === this.model.path))) return
    const pick = async (): Promise<{ path: string; car: CatalogCar | null } | null> => {
      // Best model first, the user's own copy or the bundled one, before any other season's.
      for (const m of order) {
        const car = carForModel(m)
        const own = car ? known[car.id] : undefined
        if (own && (await window.api.exists(own))) return { path: own, car }
        const fc = this.fleet.find((c) => file(c.path) === m.toLowerCase())
        if (fc) return { path: fc.path, car }
      }
      return null
    }
    const found = await pick()
    if (!found) {
      releaseBundled()
      const car = carForModel(order[0])
      this.toast(`This livery is for the ${car ? carLabel(car) : livery.displayName}. Load its 3D model in the Car panel to see it in 3D.`, 'info', 7000)
      return
    }
    const label = found.car ? carLabel(found.car) : livery.displayName
    const sure = order.length === 1 || (exact && found.car?.file.toLowerCase() === best)
    await this.loadModelPath(
      found.path,
      undefined,
      sure ? `Loaded the ${label} model for this livery.` : `Loaded the ${label} model. This car has ${order.length} models; pick another in the Car panel if the livery does not line up.`
    )
  }

  /** Stores a thumbnail of the open document for a template's gallery card. */
  async saveThumbnail(templatePath: string): Promise<void> {
    const doc = this.doc
    if (!doc) return
    const c = this.viewComposite()
    const s = 320 / Math.max(doc.width, doc.height)
    const small = scaledCanvas(c, Math.max(1, Math.round(doc.width * s)), Math.max(1, Math.round(doc.height * s)))
    await window.api.saveTemplateThumb(templatePath, await encodeCanvas(small, 'png'))
  }

  /** File > Save as Template: a copy of this document in the template library. */
  async saveAsTemplate(name: string): Promise<void> {
    const doc = this.doc
    if (!doc) return
    this.commitTransform()
    const clean = name.replace(/[<>:"/\\|?*\x00-\x1f]+/g, '').trim()
    if (!clean) return this.toast('Give the template a name.', 'error')
    const lib = await window.api.libraryFolder()
    const path = joinPath(lib, `${clean}.psd`)
    if (await window.api.exists(path)) {
      const r = await window.api.message({ type: 'question', message: `"${clean}" is already in your library. Replace it?`, buttons: ['Replace', 'Cancel'], defaultId: 1, cancelId: 1 })
      if (r.response !== 0) return
    }
    await this.run('Saving template...', async () => {
      await window.api.writeFile(path, this.withBaseDesign(() => exportPsd(doc, this.viewComposite())))
      await this.saveThumbnail(path)
      this.dialog = null
      this.toast(`Saved "${clean}" to your template library.`, 'ok')
    })
  }

  /** Adds PSD files to the template library. */
  async addTemplatesDialog(): Promise<string[]> {
    const f = await window.api.pickPath('template')
    if (!f) return []
    const out = await this.run('Adding template...', async () => [await window.api.addTemplate(f)])
    if (out?.length) this.toast(`Added ${baseName(f)} to your library.`, 'ok', 2500)
    return out ?? []
  }

  /** ACC: copies a template the user has into the car's folder in the ACC library. */
  async accImportTemplate(car: AccLibraryCar): Promise<boolean> {
    const f = await window.api.pickPath('psd')
    if (!f) return false
    const dest = await this.run(`Importing ${baseName(f)}...`, () => window.api.accImportTemplate(car.modelType, f))
    if (!dest) return false
    this.toast(`Imported the ${car.name} template. Click its card to start a livery.`, 'ok', 4000)
    return true
  }

  /**
   * ACC: copies a model the user has (with the files a .gltf or .obj refers to) into the car's
   * folder. It loads with that car's template from then on.
   */
  async accImportModel(car: AccLibraryCar): Promise<boolean> {
    const f = await window.api.pickPath('model')
    if (!f) return false
    const r = await this.run(`Importing ${baseName(f)}...`, () => window.api.accImportModel(car.modelType, f))
    if (!r) return false
    if (r.missing.length) this.toast(`Imported the ${car.name} model, but these files it uses were not next to it: ${r.missing.join(', ')}.`, 'error', 9000)
    else this.toast(`Imported the ${car.name} model. It loads with this car's template from now on.`, 'ok', 4000)
    // The open file is for this car: show the new model now.
    if (this.doc?.game === 'acc' && car.template && templateKey(this.doc.templateName ?? this.doc.name) === templateKey(car.template.name)) await this.loadModelPath(r.path)
    return true
  }

  /** Undo history panel: jump to a step. */
  historyGoto(count: number): void {
    if (this.stroke || this.gradientEdit) return
    this.commitTransform()
    this.cancelFilter()
    this.history.goto(count)
  }

  // ---------------------------------------------------------------- menu

  async command(cmd: MenuCommand | string): Promise<void> {
    switch (cmd) {
      case 'new-blank':
        this.newDialogGame = null
        this.dialog = 'new'
        return this.emit()
      case 'new-image':
        this.newDialogGame = 'image'
        this.dialog = 'new'
        return this.emit()
      case 'open':
        return this.openDialog('livery')
      case 'open-template':
        return this.openDialog('template')
      case 'open-autosave':
        return this.openAutosaveList()
      case 'close':
        await this.closeDocument()
        return
      case 'save':
        await this.save(false)
        return
      case 'save-as':
        await this.save(true)
        return
      case 'export-lmu':
        if (!this.doc) return
        this.dialog = 'export-lmu'
        return this.emit()
      case 'export-lmu-quick':
        return this.exportQuick()
      case 'export-iracing':
        if (!this.doc) return
        this.dialog = 'export-iracing'
        return this.emit()
      case 'export-iracing-quick':
        return this.exportIracingQuick()
      case 'iracing-live':
        return this.toggleIracingLive()
      case 'iracing-restore':
        return this.restoreIracingPaint()
      case 'iracing-import-paint':
        return this.importIracingPaint()
      case 'send-trading-paints':
        return this.sendToTradingPaints()
      case 'fade':
        return this.openFade()
      case 'car-patterns':
        return this.openCarPatterns()
      case 'row-logos':
        return this.rowLogos('horizontal')
      case 'separate-colors':
        return this.separateColors()
      case 'starter-graphics':
        if (!this.doc) return
        this.dialog = 'starter-graphics'
        return this.emit()
      case 'layer-style':
        return openLayerStyle(this, 'blending')
      case 'layer-style-bevel':
      case 'layer-style-stroke':
      case 'layer-style-inner-shadow':
      case 'layer-style-inner-glow':
      case 'layer-style-satin':
      case 'layer-style-color-overlay':
      case 'layer-style-gradient-overlay':
      case 'layer-style-pattern-overlay':
      case 'layer-style-outer-glow':
      case 'layer-style-drop-shadow':
        return openLayerStyle(this, LAYER_STYLE_TABS[cmd])
      case 'copy-layer-style':
        return copyLayerStyle(this)
      case 'paste-layer-style':
        return pasteLayerStyle(this)
      case 'clear-layer-style':
        return clearLayerStyle(this)
      case 'neon-glow':
        return this.neonGlow()
      case 'vanta-black':
        return this.vantaBlack()
      case 'corner-pin':
        return this.startCornerPin()
      case 'remove-corner-pin':
        return this.resetCornerPin()
      case 'row-logos-vertical':
        return this.rowLogos('vertical')
      case 'new-from-template':
        this.dialog = 'templates'
        return this.emit()
      case 'save-as-template':
        if (!this.doc) return
        this.dialog = 'save-template'
        return this.emit()
      case 'new-iracing':
        return this.newIracing()
      case 'create-spec-map':
        return this.createSpecMapGroup()
      case 'toggle-game': {
        const order: Game[] = ['lmu', 'iracing', 'acc', 'image']
        const g = this.doc?.game ?? 'lmu'
        return this.setGame(order[(order.indexOf(g) + 1) % order.length])
      }
      case 'select-color-range':
        if (!this.doc) return
        this.dialog = 'color-range'
        return this.emit()
      case 'select-layer-alpha':
        return this.selectLayerAlpha('replace')
      case 'select-feather':
      case 'select-grow':
      case 'select-shrink':
      case 'select-border':
      case 'select-smooth':
        if (!this.selection) return this.toast('Could not complete the command because there is no selection.', 'info', 2500)
        this.modifyOp = cmd.slice(7) as SelectModifyOp
        this.dialog = 'select-modify'
        return this.emit()
      case 'filter-repeat':
        return this.repeatFilter()
      case 'adj-hue-saturation':
        return this.newAdjustment('hue/saturation')
      case 'adj-brightness-contrast':
        return this.newAdjustment('brightness/contrast')
      case 'adj-levels':
        return this.newAdjustment('levels')
      case 'adj-invert':
        return this.newAdjustment('invert')
      case 'new-pattern-layer':
        if (!this.doc) return
        this.dialog = 'pattern'
        return this.emit()
      case 'lock-alpha':
        return this.toggleLockAlpha()
      case 'toggle-grid':
        return this.setGrid({ showGrid: !this.showGrid })
      case 'toggle-zones':
        return this.setShowZones(!this.showZones)
      case 'zones-from-template':
        return this.zonesFromTemplate()
      case 'fit-logo-zone':
        return this.fitLogoToZone()
      case 'race-numbers':
        if (!this.doc) return
        this.commitTransform()
        this.dialog = 'race-numbers'
        this.emit()
        return
      case 'fill-number-zones':
        return this.fillNumberZones()
      case 'toggle-snap':
        return this.setGrid({ snapToGrid: !this.snapToGrid })
      case 'grid-settings':
        this.dialog = 'grid'
        return this.emit()
      case 'view-flip':
        return this.viewCommand('flip')
      case 'view-rotate-left':
        return this.viewCommand('rotate-left')
      case 'view-rotate-right':
        return this.viewCommand('rotate-right')
      case 'view-rotate-reset':
        return this.viewCommand('rotate-reset')
      case 'toggle-symmetry':
        return this.toggleSymmetry()
      case 'mirror-left-to-right':
        return void this.mirrorSide('right')
      case 'mirror-right-to-left':
        return void this.mirrorSide('left')
      case 'mirror-other-side':
        return this.mirrorToOtherSide()
      case 'mirror-other-side-flipped':
        return this.mirrorToOtherSide(this.activeLayer, true)
      case 'pop-out-3d':
        return this.setView3DWindow(!this.view3DWindow)
      case 'install-acc':
        if (!this.doc) return
        this.commitTransform()
        this.dialog = 'install-acc'
        return this.emit()
      case 'export-image':
        if (!this.doc) return
        this.dialog = 'export-image'
        return this.emit()
      case 'export-region':
        return this.exportImage('region', 'tga', this.doc?.width ?? 4096, 1)
      case 'follow-file':
        return this.followDialog()
      case 'stop-follow':
        return this.stopFollow()
      case 'import-image':
        return this.placeImageDialog()
      case 'logo-library':
        return this.openLogoLibrary()
      case 'import-asset-packs':
        return this.importAssetPacks()
      case 'stripes':
        return this.openPresets()
      case 'place-svg-shapes':
        return void this.placeSvgShapesDialog()
      case 'make-shapes-editable':
        return void this.makeShapesEditable()
      case 'import-model':
        return this.loadModelDialog()
      case 'undo':
        return this.undo()
      case 'redo':
        return this.redo()
      case 'layout-2d':
        return this.setLayout('2d')
      case 'layout-split':
        return this.setLayout('split')
      case 'layout-3d':
        return this.setLayout('3d')
      case 'zoom-in':
      case 'zoom-out':
        return this.viewCommand(cmd)
      case 'zoom-fit':
        return this.viewCommand('fit')
      case 'toggle-region-view':
        return this.setRegionView(!this.regionView)
      case 'toggle-sharpness':
        return this.setSharpnessView(!this.sharpnessView)
      case 'toggle-uv-wire':
        return this.toggleWire()
      case 'reset-3d-view':
        return this.setView('front34')
      case 'settings':
        this.dialog = 'settings'
        return this.emit()
      case 'livery-assistant':
        if (!this.requirePro('livery-assistant')) return
        this.dialog = 'livery-assistant'
        return this.emit()
      case 'command-search':
        // Ctrl+K again closes it. Over another window it does nothing.
        if (this.dialog && this.dialog !== 'command-search') return
        // The key and the menu's shortcut can both arrive for one press.
        if (performance.now() - this.commandSearchToggled < 200) return
        this.commandSearchToggled = performance.now()
        this.dialog = this.dialog ? null : 'command-search'
        return this.emit()
      case 'about':
        this.dialog = 'about'
        return this.emit()
      case 'license':
        this.unlockFeature = null
        this.dialog = 'license'
        return this.emit()
      case 'install-ps-plugin':
        this.dialog = 'livelink'
        return this.emit()
      case 'free-transform':
        this.beginTransform()
        return
      case 'logo-replace':
        return this.replaceLogoContents()
      case 'logo-reset':
        return this.resetLogoTransform()
      case 'align-left':
      case 'align-hcenter':
      case 'align-right':
      case 'align-top':
      case 'align-vcenter':
      case 'align-bottom':
        return this.alignLayer(cmd.slice(6) as 'left')
      case 'image-size':
      case 'canvas-size':
        if (!this.doc) return
        this.commitTransform()
        this.dialog = cmd
        this.emit()
        return
      case 'crop-selection':
        return this.cropToSelection()
      case 'trim':
        return this.trim()
      case 'canvas-rot-cw':
        return this.turnCanvas('cw')
      case 'canvas-rot-ccw':
        return this.turnCanvas('ccw')
      case 'canvas-rot-180':
        return this.turnCanvas('180')
      case 'canvas-flip-h':
        return this.turnCanvas('flip-h')
      case 'canvas-flip-v':
        return this.turnCanvas('flip-v')
      case 'toggle-pixel-grid':
        return this.setMoveOptions({ pixelGrid: !this.pixelGrid })
      case 'car-paints':
        this.dialog = 'car-paints'
        this.emit()
        return
      case 'livery-colors':
        // With a selection, only the selected area changes.
        if (this.beginLiveryColors(true)) {
          this.dialog = 'livery-colors'
          this.emit()
        }
        return
      case 'logo-sharpen':
        if (this.beginSharpen()) {
          this.dialog = 'sharpen-logo'
          this.emit()
        }
        return
      case 'logo-link':
        this.linkMatchingLogos()
        return
      case 'logo-unlink':
        return this.unlinkLogo()
      case 'logo-colors':
        if (this.beginRecolor()) {
          this.dialog = 'svg-colors'
          this.emit()
        }
        return
      case 'duplicate-layer':
        return this.selection ? this.layerViaCopy() : this.duplicateLayer()
      case 'cut':
      case 'copy':
      case 'paste':
      case 'select-all': {
        // Text fields keep their own clipboard and select-all.
        const el = document.activeElement as HTMLElement | null
        if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) {
          document.execCommand(cmd === 'select-all' ? 'selectAll' : cmd)
          return
        }
        if (cmd === 'copy') return this.copy(false)
        if (cmd === 'paste') return void this.paste()
        if (cmd === 'select-all') return this.selectAll()
        this.copy(false)
        return this.editSelection('clear')
      }
      case 'copy-merged':
        return this.copy(true)
      case 'clear':
        return this.editSelection('clear')
      case 'fill-fg':
        return this.editSelection('fill')
      case 'flip-h':
        return this.flip('h')
      case 'flip-v':
        return this.flip('v')
      case 'rotate-cw':
        return this.rotate90(1)
      case 'rotate-ccw':
        return this.rotate90(-1)
      case 'new-fill':
        return this.newFillLayer()
      case 'group-layer':
        return this.groupSelected()
      case 'add-mask':
        return this.addMask()
      case 'delete-mask':
        return this.deleteMask()
      case 'rasterize':
        return this.rasterize()
      case 'bring-forward':
        return this.arrange(1)
      case 'send-backward':
        return this.arrange(-1)
      case 'create-region':
        return this.createRegionGroup()
      case 'generate-guides':
        return this.generateGuides()
      case 'panel-lines':
        return this.panelLinesDialog()
      case 'seam-check':
        return this.seamCheckDialog()
      case 'deselect':
        return this.deselect()
      case 'invert-selection':
        return this.invertSelection()
      case 'delete-layer':
        return this.deleteLayer()
      case 'new-layer':
        this.newLayer()
        return
      case 'new-group':
        return this.newGroup()
      case 'merge-down':
        return this.mergeDown()
      case 'screenshot-3d':
        return this.screenshot3D()
      case 'save-version':
        if (!this.doc) return
        this.commitTransform()
        this.dialog = 'save-version'
        this.emit()
        return
      case 'update-template':
        return this.updateTemplateDialog()
      case 'move-livery':
        return this.moveLiveryDialog()
      case 'compare-versions':
        return this.openCompare()
      case 'photo-mode':
        return this.openPhotoMode()
      case 'showcase-video':
        return this.openShowcase()
      case 'approval-sheet':
      case 'share-package':
      case 'roster':
        if (!this.doc) return
        if (cmd === 'roster' && !this.requirePro('team-set')) return
        this.commitTransform()
        this.dialog = cmd
        this.emit()
        return
    }
    if (typeof cmd === 'string' && cmd.startsWith('filter-')) return this.openFilter(cmd.slice(7))
  }

  get canPaint(): boolean {
    return PIXEL_TOOLS.includes(this.tool) && !!this.editTarget(true)
  }

  layerBoundsOf(layer: Layer): ReturnType<typeof layerBounds> {
    return this.doc ? layerBounds(layer, this.doc) : null
  }

  contentBounds(layer: PixelLayer): ReturnType<typeof alphaBounds> {
    const b = alphaBounds(layer.canvas)
    return b ? { x: b.x + layer.x, y: b.y + layer.y, w: b.w, h: b.h } : null
  }

  async exportPartsReport(): Promise<string> {
    return JSON.stringify(this.model?.parts ?? [], null, 2)
  }

  async writeFile(path: string, data: Uint8Array): Promise<void> {
    await window.api.writeFile(path, data)
  }

  async encode(c: HTMLCanvasElement, f: ImageFormat): Promise<Uint8Array> {
    return encodeCanvas(c, f)
  }
}

function cloneCanvas(c: HTMLCanvasElement): HTMLCanvasElement {
  const n = createCanvas(c.width, c.height)
  ctx2d(n).drawImage(c, 0, 0)
  return n
}

function luminanceOf(hex: string): number {
  const [r, g, b] = parseColor(hex)
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255
}

/** Template file names vary in case and suffixes ("Template_..._2025", "... copy"). */
/** The last part of a path, extension and all. */
function lastPart(path: string): string {
  return path.split(/[\\/]/).pop() ?? path
}

export function templateKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\.(psd|tga|png)$/, '')
    .replace(/\s*(copy|\(\d+\))\s*$/, '')
    .trim()
}

const LAYER_STYLE_TABS: Record<string, StyleTab> = {
  'layer-style-bevel': 'bevel',
  'layer-style-stroke': 'stroke',
  'layer-style-inner-shadow': 'innerShadow',
  'layer-style-inner-glow': 'innerGlow',
  'layer-style-satin': 'satin',
  'layer-style-color-overlay': 'solidFill',
  'layer-style-gradient-overlay': 'gradientOverlay',
  'layer-style-pattern-overlay': 'patternOverlay',
  'layer-style-outer-glow': 'outerGlow',
  'layer-style-drop-shadow': 'dropShadow'
}

export const editor = new Editor()

/** How far to move a box so one of its edges, or its center, lines up with a target's. */
function alignDelta(edge: 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom', b: { x: number; y: number; w: number; h: number }, r: { x: number; y: number; w: number; h: number }): [number, number] {
  switch (edge) {
    case 'left':
      return [Math.round(r.x - b.x), 0]
    case 'right':
      return [Math.round(r.x + r.w - (b.x + b.w)), 0]
    case 'hcenter':
      return [Math.round(r.x + r.w / 2 - (b.x + b.w / 2)), 0]
    case 'top':
      return [0, Math.round(r.y - b.y)]
    case 'bottom':
      return [0, Math.round(r.y + r.h - (b.y + b.h))]
    case 'vcenter':
      return [0, Math.round(r.y + r.h / 2 - (b.y + b.h / 2))]
  }
}

/** A swatch group in the format its file name asks for: .aco, .gpl, or .ase. */
export function swatchBytes(path: string, g: SwatchGroup): Uint8Array {
  const ext = extOf(path)
  return ext === 'aco' ? writeAco(g) : ext === 'gpl' ? writeGpl(g) : writeAse([g])
}

/** Photo Mode pictures are opaque; an empty one means the graphics card reset while drawing. */
function assertDrawn(c: HTMLCanvasElement): void {
  const g = c.getContext('2d', { willReadFrequently: true })!
  const a = [g.getImageData(0, 0, 1, 1).data[3], g.getImageData(c.width >> 1, c.height >> 1, 1, 1).data[3], g.getImageData(c.width - 1, c.height - 1, 1, 1).data[3]]
  if (a.every((x) => x === 0)) throw new Error('The graphics card stopped while drawing the picture. Try a smaller size or less blur.')
}

type FillLayerT = Extract<Layer, { kind: 'fill' }>

interface LiveryColorItem {
  layer: PixelLayer | FillLayerT
  /** A fill layer's color before. */
  fill?: { r: number; g: number; b: number }
  /** A pixel layer before. */
  snap?: LayerSnap
  /** Indexes of the livery colors found in this layer. */
  colors?: Set<number>
  pixels?: ImageData
  srcPixels?: ImageData
  svgCache?: Map<string, LayerSource>
  /** Logos and lettering found in `pixels` / `srcPixels` (null: none), for Keep logos and text. */
  held?: Uint32Array | null
  srcHeld?: Uint32Array | null
}

interface LiveryColorsSession {
  colors: LiveryColor[]
  items: LiveryColorItem[]
  skipped: number
  seq: number
  /** Layers shown with swapped colors now. */
  changed: Set<LiveryColorItem>
  /** The selection the swap stays inside, or null for the whole livery. */
  area: Area | null
  /** Layers left as they are because of the selection. */
  left: number
}

function toHex6(r: number, g: number, b: number): string {
  return '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')
}

function imageRgba(img: HTMLCanvasElement | HTMLImageElement): ImageData {
  const c = createCanvas(img.width, img.height)
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.drawImage(img, 0, 0)
  return g.getImageData(0, 0, c.width, c.height)
}

function recolorCanvas(map: ColorMap, src: ImageData, held: Uint32Array | null = null, inArea: { area: Area; x: number; y: number } | null = null): HTMLCanvasElement {
  const out = new ImageData(src.width, src.height)
  if (held) mapPixelsHeld(map, src.data, out.data, held)
  else mapPixels(map, src.data, out.data)
  if (inArea) keepOutsideArea(src.data, out.data, src.width, src.height, inArea.x, inArea.y, inArea.area)
  const c = createCanvas(src.width, src.height)
  c.getContext('2d')!.putImageData(out, 0, 0)
  return c
}

/** Shapes made in the app (Pen tool, built-in shapes, starter graphics): design, not a brand's logo. */
const MADE_SHAPES = new Set(['Rectangle', 'Ellipse', 'Circle', 'Stripe', ...STARTER_GRAPHICS.map((g) => g.name)])

/**
 * A text layer (race numbers and names too) or a placed logo, which Livery Colors leaves alone with
 * Keep logos and text. Stripes and shapes drawn in the app are paint and still change.
 */
export function isLogoOrText(l: Layer): boolean {
  if (l.kind !== 'pixel') return false
  if (l.textData) return true
  if (l.stripes) return false
  const src = l.source
  if (!src?.placed) return false
  const base = (src.fileName ?? '').replace(/\.svg$/i, '')
  if (src.kind === 'svg' && (MADE_SHAPES.has(base) || /^(Shape|Line) \d+$/.test(base))) return false
  return true
}
