import * as THREE from 'three'
import { Compositor } from '../doc/compositor'
import { LiveryDocument, createCanvas, ctx2d, makeFill, makeGroup, makePixelLayer, newLayerId, layerBounds, type ChangeKind } from '../doc/document'
import type { AdjustmentLayer, GroupLayer, Layer, PixelLayer, TextData } from '../doc/types'
import type { AdjustmentLayer as PsdAdjustment } from 'ag-psd'
import type { AppSettings, Game, IracingExportSettings, LiveLinkFrameHeader, LiveLinkStatus, MenuCommand, PartRole, TemplateEntry, TemplateSource } from '../../../shared/ipc'
import { History, type HistoryEntry } from './history'
import { PixelEdit, crop, parseColor } from './pixels'
import { BrushStroke } from './brush'
import { Selection, type SelShape, type SelMode, featherMask, growMask, borderMask, smoothMask } from './selection'
import { FILTERS, filterById, defaultValues, filterMaskCanvas, type FilterDef, type FilterValues } from './filters'
import { drawPattern, type PatternOptions } from './patterns'
import { DEFAULT_SPEC, iracingFileNames } from '../iracing/spec'
import { guessGame } from '../io/psdImport'
import { TransformSession, alphaBounds } from './transform'
import { floodMask } from './floodFill'
import { defaultText, renderText, updateTextLayer } from './text'
import { openDocument, decodeImage, extOf, baseName, dirName, joinPath, MODEL_EXTS, DOC_EXTS, IMAGE_EXTS, encodeCanvas, scaledCanvas, canvasRgba, quantizeRegion, type ImageFormat } from '../io/files'
import { exportPsd } from '../io/psdExport'
import { writeTga } from '../io/tga'
import type { Viewer, PartInfo, CameraView } from '../three/Viewer'
import { buildDemoSetup } from '../three/demoTemplate'
import { loadModel } from '../three/modelLoader'
import { drawUvWire, drawUvCoverage, coverageToOutsideMask } from '../three/uvRaster'
import { DEFAULT_REGION_FINISHES } from '../three/liveryMaterial'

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
  | 'text'
  | 'eyedropper'
  | 'hand'
  | 'zoom'
  | 'lasso'
  | 'poly-lasso'
  | 'magic-wand'
  | 'clone'

export type Layout = '2d' | 'split' | '3d'
export type DialogId =
  | null
  | 'export-lmu'
  | 'export-image'
  | 'settings'
  | 'about'
  | 'new'
  | 'livelink'
  | 'templates'
  | 'export-iracing'
  | 'filter'
  | 'select-modify'
  | 'pattern'
  | 'grid'
  | 'color-range'
  | 'save-template'

export type SelectModifyOp = 'feather' | 'grow' | 'shrink' | 'border' | 'smooth'
export type Symmetry = 'off' | 'x' | 'y' | 'xy'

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
    cloneAll: true
  }
  /** Symmetry axes in document space (the vertical axis's x, the horizontal axis's y). */
  symmetryX = 0
  symmetryY = 0
  showGrid = false
  gridSize = 128
  snapToGrid = false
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
  busy: string | null = null
  toasts: Toast[] = []
  followPath: string | null = null
  liveStatus: LiveLinkStatus | null = null
  liveDocName: string | null = null
  app: AppSettings | null = null
  regionFinishes: string[] = [...DEFAULT_REGION_FINISHES]
  model: ModelState | null = null
  /** True while the open document is the demo car's own template. */
  demoDoc = false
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
  private emitQueued = false
  private lastPixelsEmit = 0
  private texTimer: number | null = null
  private lastTexUpdate = 0
  private interacting = false
  private stroke: BrushStroke | null = null
  private gradientEdit: { edit: PixelEdit; x0: number; y0: number } | null = null
  private pendingModel: { object: THREE.Object3D; flipY: boolean; uvChannel: 0 | 1; roles?: Record<string, PartRole> } | null = null
  private propCoalesce: { layer: Layer; label: string; time: number; before: Record<string, unknown>; entry: HistoryEntry & { after: Record<string, unknown> } } | null = null
  private clipboard: { canvas: HTMLCanvasElement; x: number; y: number } | null = null
  private smooth: { x: number; y: number; p: number; tx: number; ty: number; tp: number } | null = null
  private filterTimer: number | null = null
  private toastId = 0
  private followReloading = false

  constructor() {
    this.texLivery = createCanvas(2048, 2048)
    this.texRegion = createCanvas(2048, 2048)
    ctx2d(this.texLivery).fillStyle = '#777'
    ctx2d(this.texLivery).fillRect(0, 0, 2048, 2048)
    ctx2d(this.texRegion).fillStyle = '#000'
    ctx2d(this.texRegion).fillRect(0, 0, 2048, 2048)
    this.history.onChange = () => this.emit()
  }

  // ---------------------------------------------------------------- store

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  getVersion = (): number => this.version

  emit(): void {
    this.version++
    for (const fn of this.listeners) fn()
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
    this.setTexSize(a.textureResolution3D ?? 2048)
    window.api.onMenuCommand((cmd) => void this.command(cmd))
    window.api.onWatchChanged((paths) => void this.onFollowChanged(paths))
    window.api.onOpenPath((p) => void this.openPath(p))
    window.api.onLiveLinkFrame((h, px) => this.onLiveFrame(h, px))
    window.api.onLiveLinkStatus((s) => {
      this.liveStatus = s
      this.emit()
    })
    this.liveStatus = (await window.api.liveLinkStatus()) ?? null
    this.emit()
    const pending = await window.api.takePendingOpen()
    if (pending) await this.openPath(pending)
  }

  async saveAppSettings(patch: Partial<AppSettings>): Promise<void> {
    this.app = await window.api.setSettings(patch)
    this.emit()
  }

  // ---------------------------------------------------------------- document

  setDocument(doc: LiveryDocument, keepView = false): void {
    this.cancelTransform()
    this.unsubDoc?.()
    this.doc = doc
    this.demoDoc = false
    this.compositor = new Compositor(doc)
    this.liveryCanvas = createCanvas(doc.width, doc.height)
    this.regionCanvas = createCanvas(doc.width, doc.height)
    this.overlayCanvas = null
    this.lastLivery = -1
    this.lastRegion = -1
    this.selection = null
    this.editMask = false
    this.history.clear()
    this.cancelFilter()
    this.cloneSource = null
    this.cloneOffset = null
    this.templateOrigin = null
    this.symmetryX = doc.width / 2
    this.symmetryY = doc.height / 2
    if (this.viewer) {
      this.viewer.docWidth = doc.width
      this.viewer.docHeight = doc.height
      this.viewer.setSpecMode(doc.game === 'iracing')
    }
    this.unsubDoc = doc.subscribe((kind) => this.onDocChanged(kind))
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
    void window.api.setDirty(doc.dirty)
    if (!keepView) setTimeout(() => this.viewCommand('fit'), 0)
    this.emit()
  }

  private onDocChanged(kind: ChangeKind): void {
    this.requestComposite()
    if (this.doc?.dirty) void window.api.setDirty(true)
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
    void window.api.setTitle(d ? `${d.name}${d.dirty ? ' *' : ''} - LMU Paint Booth` : 'LMU Paint Booth')
  }

  requestComposite(): void {
    if (this.compositeQueued) return
    this.compositeQueued = true
    requestAnimationFrame(() => {
      this.compositeQueued = false
      this.compositeNow()
    })
  }

  compositeNow(): void {
    const doc = this.doc
    const comp = this.compositor
    if (!doc || !comp) return
    let liveryChanged = false
    let regionChanged = false
    if (doc.version !== this.lastLivery) {
      comp.renderLivery(this.liveryCanvas)
      this.lastLivery = doc.version
      liveryChanged = true
      this.renderOverlay()
    }
    if (doc.regionVersion !== this.lastRegion) {
      this.hasRegion = comp.renderRegion(this.regionCanvas)
      this.lastRegion = doc.regionVersion
      regionChanged = true
    }
    for (const fn of this.compositeListeners) fn()
    if (liveryChanged || regionChanged) this.schedule3D(liveryChanged, regionChanged)
    this.updateTitle()
  }

  /**
   * The 2D view's image: the livery with the template's wire and export-mask layers blended
   * on top with their own blend modes (the wire is usually opaque black in Screen mode, so it
   * can't be laid over the livery as a plain overlay). Null when no such layer is shown.
   */
  private renderOverlay(): void {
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
    if (!this.overlayCanvas || this.overlayCanvas.width !== doc.width || this.overlayCanvas.height !== doc.height) this.overlayCanvas = createCanvas(doc.width, doc.height)
    const g = ctx2d(this.overlayCanvas)
    g.globalCompositeOperation = 'copy'
    g.drawImage(this.liveryCanvas, 0, 0)
    g.globalCompositeOperation = 'source-over'
    this.compositor!.renderOverlays(this.overlayCanvas, roles)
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

  private schedule3D(livery: boolean, region: boolean): void {
    this.pending3D.livery ||= livery
    this.pending3D.region ||= region
    if (this.texTimer !== null) return
    const wait = this.interacting ? Math.max(0, 90 - (performance.now() - this.lastTexUpdate)) : 0
    this.texTimer = window.setTimeout(() => {
      this.texTimer = null
      this.lastTexUpdate = performance.now()
      const { livery: l, region: r } = this.pending3D
      this.pending3D = { livery: false, region: false }
      if (l) {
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
    }, wait)
  }

  attachViewer(v: Viewer | null): void {
    this.viewer = v
    if (!v) return
    v.setCanvases(this.texLivery, this.texRegion)
    v.setRegionFinishes(this.regionFinishes)
    v.setShowRegion(this.regionView3D)
    v.setSpecMode(this.doc?.game === 'iracing')
    if (this.app?.background3D) v.setBackground(this.app.background3D)
    if (this.doc) {
      v.docWidth = this.doc.width
      v.docHeight = this.doc.height
    }
    if (this.pendingModel) {
      const p = this.pendingModel
      this.pendingModel = null
      this.applyModel(p.object, p.flipY, p.uvChannel, this.model?.name ?? 'Model', this.model?.path ?? null, this.model?.format ?? '', p.roles)
    } else if (!this.model) {
      this.useDemoModel(false)
    }
    this.schedule3D(true, true)
  }

  get activeLayer(): Layer | null {
    return this.doc && this.activeId !== null ? this.doc.findById(this.activeId) : null
  }

  selectLayer(id: number, mask = false): void {
    this.commitTransform()
    this.activeId = id
    const l = this.activeLayer
    this.editMask = !!(mask && l?.mask)
    this.emit()
  }

  setTool(t: ToolId): void {
    if (this.transform && t !== 'move') this.commitTransform()
    this.tool = t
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
    void this.saveAppSettings({ layout: l })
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
    this.regionView = on
    this.regionView3D = on
    this.viewer?.setShowRegion(on)
    for (const fn of this.compositeListeners) fn()
    this.emit()
  }

  setRegionFinish(index: number, id: string): void {
    this.regionFinishes = this.regionFinishes.map((f, i) => (i === index ? id : f))
    this.viewer?.setRegionFinishes(this.regionFinishes)
    void this.saveAppSettings({ regionFinishes: this.regionFinishes })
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
      if (l.mask) base.mask = { ...l.mask, canvas: cloneCanvas(l.mask.canvas) }
      if (l.kind === 'pixel') return { ...(base as PixelLayer), canvas: cloneCanvas(l.canvas) }
      if (l.kind === 'group') return { ...(base as GroupLayer), children: l.children.map(clone) }
      return base as Layer
    }
    const copy = clone(a)
    copy.name = `${a.name} copy`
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
    if (below.kind !== 'pixel') return this.toast('Merge Down needs a pixel layer below. Rasterize it first.', 'error')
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
      below.textData = undefined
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
    if (a.kind !== 'fill') return this.toast('Only fill and text layers can be rasterized.', 'info')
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
    if (a.kind === 'pixel') return { layer: a, which: 'pixels' }
    if (a.mask) return { layer: a, which: 'mask' }
    if (a.kind === 'fill') return fail(`"${a.name}" is a colour fill. Add a mask to paint where it shows, or rasterize it.`)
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
        this.toast('Alt+click where to copy from first.', 'error')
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
    const edit = new PixelEdit(this.doc, t.layer, t.which)
    const sym = this.settings.symmetry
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
      clone: cloneOpt
    })
    this.interacting = true
    this.smooth = { x, y, p: pressure, tx: x, ty: y, tp: pressure }
    this.stroke.add(x, y, pressure)
    this.doc.changed('pixels', t.layer)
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
    if (r) this.doc!.changed('pixels', s.edit.layer)
  }

  /** Alt+click with the clone stamp: where to copy from. */
  setCloneSource(x: number, y: number): void {
    this.cloneSource = { x, y }
    this.cloneOffset = null
    this.toast('Clone source set. Paint to copy from it.', 'info', 2000)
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
    const e = s.edit.commit(this.tool === 'eraser' ? 'Eraser' : this.tool === 'clone' ? 'Clone Stamp' : 'Brush', () => this.doc?.changed('pixels', s.edit.layer))
    if (e) this.history.push(e)
    this.doc!.changed('pixels', s.edit.layer)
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

  setText(layer: PixelLayer, patch: Partial<TextData>): void {
    if (!layer.textData) return
    const before = { canvas: layer.canvas, x: layer.x, y: layer.y, textData: layer.textData, name: layer.name }
    const t = { ...layer.textData, ...patch }
    updateTextLayer(layer, t)
    if (patch.text !== undefined) layer.name = (t.text.split('\n')[0] || 'Text').slice(0, 40)
    const after = { canvas: layer.canvas, x: layer.x, y: layer.y, textData: layer.textData, name: layer.name }
    const now = performance.now()
    const c = this.propCoalesce
    if (c && c.layer === layer && c.label === 'Edit Type' && now - c.time < 1500 && this.history.undoLabel === 'Edit Type') {
      Object.assign(c.entry.after, after)
      c.time = now
    } else {
      const doc = this.doc!
      const entry = {
        label: 'Edit Type',
        bytes: after.canvas.width * after.canvas.height * 4,
        after: after as unknown as Record<string, unknown>,
        undo: () => {
          Object.assign(layer, before)
          doc.changed('pixels', layer)
        },
        redo: () => {
          Object.assign(layer, entry.after)
          doc.changed('pixels', layer)
        }
      }
      this.history.push(entry)
      this.propCoalesce = { layer, label: 'Edit Type', time: now, before: before as unknown as Record<string, unknown>, entry }
    }
    this.doc!.changed('pixels', layer)
  }

  // ---------------------------------------------------------------- move and transform

  /** Moves a layer (and everything in a group) by whole pixels, live. */
  nudge(layer: Layer, dx: number, dy: number): void {
    const visit = (l: Layer): void => {
      if (l.kind === 'pixel') {
        l.x += dx
        l.y += dy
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

  moveWithHistory(layer: Layer, dx: number, dy: number): void {
    if (!dx && !dy) return
    this.history.push({
      label: 'Move',
      bytes: 100,
      undo: () => this.nudge(layer, -dx, -dy),
      redo: () => this.nudge(layer, dx, dy)
    })
  }

  beginTransform(): boolean {
    const doc = this.doc
    const a = this.activeLayer
    if (!doc || !a) return false
    if (this.transform) return true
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
    t.preview()
    this.doc?.changed('pixels', t.layer)
  }

  commitTransform(): void {
    const t = this.transform
    if (!t) return
    this.transform = null
    this.interacting = false
    const e = t.commit(() => this.doc?.changed('pixels', t.layer))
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

  flip(axis: 'h' | 'v'): void {
    if (!this.beginTransform()) return
    const t = this.transform!
    if (axis === 'h') t.xf.sx *= -1
    else t.xf.sy *= -1
    t.preview()
    this.commitTransform()
  }

  rotate90(dir: 1 | -1): void {
    if (!this.beginTransform()) return
    const t = this.transform!
    t.xf.rot += (dir * Math.PI) / 2
    t.preview()
    this.commitTransform()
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
    for (const { layer } of doc.walk()) {
      if (layer.role !== 'exportMask') continue
      const c = createCanvas(doc.width, doc.height)
      const g = ctx2d(c)
      if (layer.mask) {
        // The mask shows the grey cover outside the UVs: the islands are where it is clear.
        g.fillStyle = '#fff'
        g.fillRect(0, 0, doc.width, doc.height)
        g.globalCompositeOperation = 'destination-out'
        const m = layer.mask
        if (m.defaultColor >= 128) {
          const full = createCanvas(doc.width, doc.height)
          const fg = ctx2d(full)
          fg.fillStyle = '#fff'
          fg.fillRect(0, 0, doc.width, doc.height)
          fg.clearRect(m.x, m.y, m.canvas.width, m.canvas.height)
          fg.drawImage(m.canvas, m.x, m.y)
          g.drawImage(full, 0, 0)
        } else g.drawImage(m.canvas, m.x, m.y)
        return c
      }
      if (layer.kind === 'pixel') {
        g.fillStyle = '#fff'
        g.fillRect(0, 0, doc.width, doc.height)
        g.globalCompositeOperation = 'destination-out'
        g.drawImage(layer.canvas, layer.x, layer.y)
        return c
      }
    }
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

  /** Select > Colour Range: every pixel near a colour, across the image (GIMP's By Colour). */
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
    this.selectMask(c, mode, 'Colour range')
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
    this.clipboard = { canvas: crop(src, r), x: r.x, y: r.y }
    this.toast(merged ? 'Copied merged' : 'Copied', 'info', 1500)
  }

  paste(): void {
    const c = this.clipboard
    if (!c) return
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
    await this.run(`Opening ${baseName(path)}...`, async () => {
      const doc = await openDocument(path, data)
      if (ext !== 'psd' && ext !== 'psb') doc.path = null
      this.setDocument(doc)
      await window.api.addRecent(path)
      if (ext === 'psd' || ext === 'psb') {
        if (this.app && !this.app.templatesFolder) void this.saveAppSettings({ templatesFolder: dirName(path) })
      }
      await this.autoModelFor(doc)
      if (doc.game === 'lmu' && !doc.regionRoot() && (ext === 'psd' || ext === 'psb')) this.toast('This file has no Region group. Layer > Create Region Group (LMU) adds one.', 'info', 7000)
    })
    this.app = await window.api.getSettings()
    this.emit()
  }

  /** Loads the model linked to this template, if one is. */
  private async autoModelFor(doc: LiveryDocument): Promise<void> {
    const profiles = this.app?.carProfiles ?? {}
    const key = templateKey(doc.name)
    const p = Object.values(profiles).find((pr) => pr.templates.some((t) => templateKey(t) === key))
    if (p?.modelPath && (await window.api.exists(p.modelPath))) {
      if (this.model?.path !== p.modelPath) await this.loadModelPath(p.modelPath, p)
    }
  }

  async placeImageDialog(): Promise<void> {
    const f = await window.api.openFile('image')
    if (!f) return
    await this.placeImage(f.path, f.data)
  }

  async placeImage(path: string, data: Uint8Array): Promise<void> {
    const doc = this.doc
    if (!doc) return
    await this.run('Placing image...', async () => {
      let canvas: HTMLCanvasElement
      if (extOf(path) === 'psd') {
        const sub = await openDocument(path, data)
        canvas = createCanvas(sub.width, sub.height)
        new Compositor(sub).renderLivery(canvas)
      } else canvas = await decodeImage(path, data)
      // Big images come in scaled to half the document, like Photoshop's Place.
      const fit = Math.min(1, (doc.width * 0.5) / canvas.width, (doc.height * 0.5) / canvas.height)
      if (fit < 1) canvas = scaledCanvas(canvas, Math.round(canvas.width * fit), Math.round(canvas.height * fit))
      const layer = this.newLayer(baseName(path), canvas, Math.round((doc.width - canvas.width) / 2), Math.round((doc.height - canvas.height) / 2), 'Place')
      if (layer) this.beginTransform()
    })
  }

  async dropFiles(paths: string[]): Promise<void> {
    for (const p of paths) {
      const ext = extOf(p)
      if (MODEL_EXTS.includes(ext)) await this.loadModelPath(p)
      else if (this.doc && IMAGE_EXTS.includes(ext)) {
        const f = await window.api.readFile(p)
        await this.placeImage(p, f.data)
      } else if (DOC_EXTS.includes(ext)) await this.openPath(p)
    }
  }

  newDemo = async (): Promise<void> => {
    if (!(await this.confirmDiscard())) return
    await this.run('Building the demo car...', async () => {
      const { doc, model } = buildDemoSetup()
      this.setDocument(doc)
      this.demoDoc = true
      this.applyModel(model, true, 0, 'Demo prototype', null, 'built-in')
    })
  }

  newBlank(w: number, h: number, color: string, game: Game = 'lmu'): void {
    const doc = new LiveryDocument(w, h, game === 'iracing' ? 'Untitled iRacing paint' : 'Untitled')
    doc.game = game
    const [r, g, b] = parseColor(color)
    const base = makeFill('Base colour', r, g, b)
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

  async save(saveAs: boolean): Promise<boolean> {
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
      const bytes = exportPsd(doc, this.viewComposite())
      // Ignore our own write in follow mode.
      this.followReloading = true
      await window.api.writeFile(target, bytes)
      setTimeout(() => (this.followReloading = false), 2500)
      doc.path = target
      doc.name = baseName(target)
      this.templateOrigin = null
      doc.dirty = false
      void window.api.setDirty(false)
      void window.api.addRecent(target)
      this.updateTitle()
      this.toast(`Saved ${baseName(target)}.psd`, 'ok')
      return true
    })
    if (ok && this.app?.autoExportOnSave) {
      if (doc.game === 'iracing' && this.app.lastIracingExport) await this.exportIracingQuick()
      else if (doc.game === 'lmu' && this.app.exportFolder && this.app.lastExportName) await this.exportLmuQuick()
    }
    return !!ok
  }

  lmuDefaultName(): string {
    const n = this.doc?.name ?? 'livery'
    return n.replace(/^template_?/i, '').replace(/[^\w\- ]+/g, '').trim() || 'livery'
  }

  /** Writes <name>.tga and <name>_region.tga where LMU reads them. */
  async exportLmu(folder: string, name: string, size: number, snap: boolean): Promise<void> {
    const doc = this.doc
    if (!doc) return
    this.commitTransform()
    await this.run('Exporting to LMU...', async () => {
      this.compositeNow()
      const livery = scaledCanvas(this.liveryCanvas, size, size)
      const liveryBytes = writeTga(canvasRgba(livery), { bits: 32, opaque: true })
      let regionBytes: Uint8Array | null = null
      if (this.hasRegion) {
        const region = scaledCanvas(this.regionCanvas, size, size)
        const img = canvasRgba(region)
        regionBytes = writeTga(snap ? quantizeRegion(img) : img, { bits: 32, opaque: true })
      }
      const res = await window.api.exportLmu({ folder, baseName: name, livery: liveryBytes, region: regionBytes })
      await this.saveAppSettings({ exportFolder: folder, lastExportName: name, exportSize: size as 4096 | 2048, snapRegionColors: snap })
      this.toast(`Exported ${baseName(res.liveryPath)}.tga${res.regionPath ? ` and ${baseName(res.regionPath)}.tga` : ' (no region map in this file)'} at ${fmtTime()}. Press RELOAD in LMU's showroom.`, 'ok', 7000)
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
      this.toast(`Exported ${path.split(/[\\/]/).pop()}`, 'ok')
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
    this.toast(`Following ${baseName(path)}. Save it in Photoshop and the preview updates.`, 'ok', 6000)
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

  useDemoModel(withTemplate: boolean): void {
    if (withTemplate) {
      void this.newDemo()
      return
    }
    const { model } = buildDemoSetup()
    this.applyModel(model, true, 0, 'Demo prototype', null, 'built-in')
  }

  async loadModelDialog(): Promise<void> {
    const f = await window.api.pickPath('model')
    if (f) await this.loadModelPath(f)
  }

  async loadModelPath(path: string, profile?: { flipV: boolean; uvChannel: number; parts: Record<string, PartRole>; rotation?: [number, number, number] }): Promise<void> {
    await this.run(`Loading ${baseName(path)}...`, async () => {
      const m = await loadModel(path)
      const flipY = profile?.flipV ? !m.flipY : m.flipY
      if (profile?.rotation) m.object.rotation.set(...profile.rotation)
      this.applyModel(m.object, flipY, (profile?.uvChannel ?? 0) as 0 | 1, baseName(path), path, m.format, profile?.parts)
      for (const w of m.warnings) this.toast(w, 'error', 6000)
      void this.saveAppSettings({ lastModelPath: path })
      if (!profile) this.toast('Model loaded. Check the parts list in the 3D panel: livery parts must use the template\'s UV layout.', 'info', 8000)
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
    this.emit()
  }

  setPartRole(key: string, role: PartRole): void {
    this.viewer?.setPartRole(key, role)
    if (this.model && this.viewer) this.model.parts = this.viewer.partInfo()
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
      // Alpha lock: the filter changes colour only.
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
    this.toast(this.settings.symmetry === 'off' ? 'Symmetry off' : `Symmetry on (${this.settings.symmetry === 'x' ? 'left/right' : this.settings.symmetry === 'y' ? 'top/bottom' : 'four ways'})`, 'info', 1800)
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
    doc.game = game
    doc.regionVersion++
    this.lastRegion = -1
    this.viewer?.setSpecMode(game === 'iracing')
    this.compositeNow()
    if (game === 'iracing' && !doc.specRoot()) this.toast('iRacing mode. Add a spec map with Layer > Create Spec Map Group (iRacing) to set metallic, roughness and clear coat.', 'info', 7000)
    else this.toast(game === 'iracing' ? 'iRacing mode' : 'Le Mans Ultimate mode', 'info', 2000)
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
    this.toast('Paint the spec map with the presets in the Materials panel. Red is metallic, green roughness, blue clear coat.', 'info', 8000)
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
      const paint = scaledCanvas(this.liveryCanvas, s.size, s.size)
      await window.api.writeFile(joinPath(folder, names.paint), writeTga(canvasRgba(paint), { bits: 24 }))
      const written = [names.paint]
      if (s.spec && names.spec) {
        const spec = createCanvas(s.size, s.size)
        const g = ctx2d(spec)
        g.fillStyle = `rgb(${DEFAULT_SPEC.join(',')})`
        g.fillRect(0, 0, s.size, s.size)
        if (this.hasRegion && doc.specRoot()) {
          g.imageSmoothingQuality = 'high'
          g.drawImage(this.regionCanvas, 0, 0, s.size, s.size)
        }
        await window.api.writeFile(joinPath(folder, names.spec), writeTga(canvasRgba(spec), { bits: 24 }))
        written.push(names.spec)
      }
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
      this.toast(`Exported ${written.join(' and ')} to ${where} at ${fmtTime()}. In the sim, press Ctrl+R to reload paints.`, 'ok', 8000)
    })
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
  }

  /** Ctrl+E: export for the game this file is for. */
  async exportQuick(): Promise<void> {
    if (this.doc?.game === 'iracing') return this.exportIracingQuick()
    return this.exportLmuQuick()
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
      this.dialog = null
      this.setDocument(doc)
      this.templateOrigin = { path, source: entry.source }
      await this.autoModelFor(doc)
      if (makeThumb) await this.saveThumbnail(path)
      if (doc.game === 'lmu' && !doc.regionRoot()) this.toast('This template has no Region group. Layer > Create Region Group (LMU) adds one.', 'info', 7000)
      if (doc.game === 'iracing' && !doc.specRoot()) this.toast('No spec map in this template. Layer > Create Spec Map Group (iRacing) adds one.', 'info', 7000)
    })
    this.app = await window.api.getSettings()
    this.emit()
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
      await window.api.writeFile(path, exportPsd(doc, this.viewComposite()))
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
      case 'new-demo':
        return this.newDemo()
      case 'new-blank':
        this.dialog = 'new'
        return this.emit()
      case 'open':
        return this.openDialog('livery')
      case 'open-template':
        return this.openDialog('template')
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
      case 'toggle-game':
        return this.setGame(this.doc?.game === 'iracing' ? 'lmu' : 'iracing')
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
        if (!this.selection) return this.toast('Make a selection first.', 'info', 2500)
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
      case 'toggle-uv-wire':
        return this.toggleWire()
      case 'reset-3d-view':
        return this.setView('front34')
      case 'settings':
        this.dialog = 'settings'
        return this.emit()
      case 'about':
        this.dialog = 'about'
        return this.emit()
      case 'install-ps-plugin':
        this.dialog = 'livelink'
        return this.emit()
      case 'free-transform':
        this.beginTransform()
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
        if (cmd === 'paste') return this.paste()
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
export function templateKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\.(psd|tga|png)$/, '')
    .replace(/\s*(copy|\(\d+\))\s*$/, '')
    .trim()
}

export const editor = new Editor()
