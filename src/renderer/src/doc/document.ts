import type { AccMaterial } from '../editor/carPaints'
import type { TemplateMarks } from '../editor/templateGuard'
import type { Roster } from '../editor/roster'
import type { Team } from '../editor/team'
import type { Zone } from '../editor/zones'
import type { SwatchGroup } from '../editor/swatches'
import type { GroupLayer, Layer, LayerRole, PixelLayer, FillLayer, Rect } from './types'

let nextId = 1
export function newLayerId(): number {
  return nextId++
}

export function createCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w))
  c.height = Math.max(1, Math.round(h))
  return c
}

export function ctx2d(c: HTMLCanvasElement, willRead = false): CanvasRenderingContext2D {
  const ctx = c.getContext('2d', { willReadFrequently: willRead })
  if (!ctx) throw new Error('2D canvas unavailable')
  return ctx
}

/** Per-layer revision counters: bumped whenever pixels, mask or effects change. */
const revs = new WeakMap<Layer, number>()
export function touchLayer(layer: Layer): void {
  revs.set(layer, (revs.get(layer) ?? 0) + 1)
}
export function layerRev(layer: Layer): number {
  return revs.get(layer) ?? 0
}

export type ChangeKind = 'pixels' | 'structure' | 'props' | 'region'

/** What a document is for: an LMU livery, an iRacing paint, or a plain image (standalone editing). */
export type Game = 'lmu' | 'iracing' | 'acc' | 'image'

/** Metadata from the source PSD kept for a faithful save. */
export interface PsdExtras {
  linkedFiles?: unknown
  imageResources?: unknown
  patterns?: unknown
  globalLayerMaskInfo?: unknown
}

export class LiveryDocument {
  root: GroupLayer
  name: string
  path: string | null = null
  /** Bumped on every change: the compositor and 3D view re-render when it moves. */
  version = 1
  /** Bumped only when something inside the region group changes. */
  regionVersion = 1
  /** Bumped when paint changes in a document with layer finishes: the material map follows, a little later. */
  finishVersion = 1
  private hadFinishes = false
  extras: PsdExtras = {}
  /** Pattern pixel data for Pattern Overlay effects, by pattern id. */
  patterns = new Map<string, HTMLCanvasElement>()
  /** Pattern names, by pattern id (shown in Layer Style and saved in the PSD). */
  patternNames = new Map<string, string>()
  dirty = false
  /** Which sim the livery is for: decides the material map (region or spec) and the export. */
  game: Game = 'lmu'
  /** LMU's protected template layers as they were when the template first opened here. */
  templateMarks?: TemplateMarks
  /** The template file the livery was made on, or last updated to. */
  templateName?: string
  /** The stock livery (its id in the stock livery list) this file was started from, so its car's model loads with it. */
  stockLivery?: string
  /** Numbers, names and sponsors for a set of cars made from this design (File > Team Set). */
  roster?: Roster
  /** The team (drivers, numbers, flags, lineups) the roster is made from. */
  team?: Team
  /** Number, sponsor and keep-clear zones on the template (the Zones panel). */
  zones?: Zone[]
  /** Brand swatch groups kept with the file. */
  swatches?: SwatchGroup[]
  /** ACC: the material written to decals.json or sponsors.json next to the exported PNG. */
  accMaterial?: AccMaterial
  private listeners = new Set<(kind: ChangeKind) => void>()

  constructor(
    public width: number,
    public height: number,
    name = 'Untitled'
  ) {
    this.name = name
    this.root = {
      id: newLayerId(),
      kind: 'group',
      name: 'root',
      visible: true,
      opacity: 1,
      blendMode: 'pass through',
      clipping: false,
      locked: false,
      children: [],
      open: true
    }
  }

  /** The area changed since the last call, or null for everything; then starts over. */
  takeDirtyArea(): Rect | null {
    const a = this.dirtyAll ? null : this.dirtyArea
    this.dirtyAll = false
    this.dirtyArea = null
    return a
  }

  subscribe(fn: (kind: ChangeKind) => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  /** What changed since the livery was last drawn: an area, or everything (null). */
  private dirtyArea: Rect | null = null
  private dirtyAll = true

  /**
   * Call after any edit. Pass the layer so region edits refresh the material map. A paint edit
   * can pass the document area it changed, so only that area of the livery is drawn again.
   */
  changed(kind: ChangeKind, layer?: Layer | null, markDirty = true, area?: Rect | null): void {
    this.version++
    if (area && kind === 'pixels' && !this.dirtyAll) this.dirtyArea = this.dirtyArea ? unionRect(this.dirtyArea, area) : area
    else {
      this.dirtyAll = true
      this.dirtyArea = null
    }
    if (layer) touchLayer(layer)
    if (kind === 'structure' || kind === 'region' || (layer && this.isInRegion(layer))) this.regionVersion++
    else {
      // Also once the last finish is gone, so the map loses it.
      const f = this.hasFinishes()
      if (f || this.hadFinishes) {
        if (kind === 'props') this.regionVersion++
        else this.finishVersion++
      }
      this.hadFinishes = f
    }
    if (markDirty) this.dirty = true
    for (const fn of this.listeners) fn(kind)
  }

  /** Every layer, depth first, top of the stack first (as the Layers panel lists them). */
  *walk(group: GroupLayer = this.root, depth = 0): Generator<{ layer: Layer; depth: number; parent: GroupLayer }> {
    for (let i = group.children.length - 1; i >= 0; i--) {
      const layer = group.children[i]
      yield { layer, depth, parent: group }
      if (layer.kind === 'group') yield* this.walk(layer, depth + 1)
    }
  }

  findById(id: number): Layer | null {
    for (const { layer } of this.walk()) if (layer.id === id) return layer
    return null
  }

  parentOf(layer: Layer): GroupLayer | null {
    for (const { layer: l, parent } of this.walk()) if (l === layer) return parent
    return null
  }

  /** Nearest ancestor (or the layer itself) carrying a role. */
  roleOf(layer: Layer): LayerRole | undefined {
    let cur: Layer | null = layer
    while (cur && cur !== this.root) {
      if (cur.role) return cur.role
      cur = this.parentOf(cur)
    }
    return undefined
  }

  /** Inside the material map: LMU's Region group or iRacing's spec map group. */
  isInRegion(layer: Layer): boolean {
    const r = this.roleOf(layer)
    return r === 'region' || r === 'spec'
  }

  regionRoot(): Layer | null {
    for (const { layer } of this.walk()) if (layer.role === 'region') return layer
    return null
  }

  specRoot(): Layer | null {
    for (const { layer } of this.walk()) if (layer.role === 'spec') return layer
    return null
  }

  /** Does any layer outside the material map carry a finish? */
  hasFinishes(): boolean {
    const look = (children: Layer[]): boolean => {
      for (const l of children) {
        if (l.role === 'region' || l.role === 'spec') continue
        if (l.finish) return true
        if (l.kind === 'group' && look(l.children)) return true
      }
      return false
    }
    return look(this.root.children)
  }

  /** The material map for this document's game. */
  materialRoot(): Layer | null {
    return this.game === 'iracing' ? this.specRoot() : this.regionRoot()
  }

  insertAbove(layer: Layer, reference: Layer | null): void {
    if (!reference) {
      this.root.children.push(layer)
      return
    }
    if (reference.kind === 'group' && reference.open && reference !== this.root) {
      reference.children.push(layer)
      return
    }
    const parent = this.parentOf(reference) || this.root
    const idx = parent.children.indexOf(reference)
    parent.children.splice(idx + 1, 0, layer)
  }

  remove(layer: Layer): { parent: GroupLayer; index: number } | null {
    const parent = this.parentOf(layer)
    if (!parent) return null
    const index = parent.children.indexOf(layer)
    parent.children.splice(index, 1)
    return { parent, index }
  }

  /** Deep snapshot of the layer tree (canvases shared) for undo of structural edits. */
  snapshotTree(): GroupLayer {
    const copy = (l: Layer): Layer => {
      if (l.kind === 'group') return { ...l, children: l.children.map(copy) }
      return { ...l }
    }
    return copy(this.root) as GroupLayer
  }

  restoreTree(tree: GroupLayer): void {
    // Keep object identity for layers that still exist so selections stay valid.
    const byId = new Map<number, Layer>()
    for (const { layer } of this.walk()) byId.set(layer.id, layer)
    const rebuild = (snap: Layer): Layer => {
      const live = byId.get(snap.id)
      const target = (live && live.kind === snap.kind ? live : ({} as Layer)) as Layer
      for (const k of Object.keys(target)) delete (target as unknown as Record<string, unknown>)[k]
      Object.assign(target, snap)
      if (snap.kind === 'group') (target as GroupLayer).children = snap.children.map(rebuild)
      return target
    }
    const kids = tree.children.map(rebuild)
    this.root.children = kids
  }
}

export function makePixelLayer(name: string, canvas: HTMLCanvasElement, x = 0, y = 0): PixelLayer {
  return {
    id: newLayerId(),
    kind: 'pixel',
    name,
    visible: true,
    opacity: 1,
    blendMode: 'normal',
    clipping: false,
    locked: false,
    canvas,
    x,
    y
  }
}

export function makeGroup(name: string, children: Layer[] = []): GroupLayer {
  return {
    id: newLayerId(),
    kind: 'group',
    name,
    visible: true,
    opacity: 1,
    blendMode: 'pass through',
    clipping: false,
    locked: false,
    children,
    open: true
  }
}

export function makeFill(name: string, r: number, g: number, b: number): FillLayer {
  return {
    id: newLayerId(),
    kind: 'fill',
    name,
    visible: true,
    opacity: 1,
    blendMode: 'normal',
    clipping: false,
    locked: false,
    color: { r, g, b }
  }
}

/** Bounds of a layer's pixels in document space (groups: union of children). */
export function layerBounds(layer: Layer, doc: LiveryDocument): Rect | null {
  switch (layer.kind) {
    case 'pixel':
      return { x: layer.x, y: layer.y, w: layer.canvas.width, h: layer.canvas.height }
    case 'fill':
    case 'adjustment':
      if (layer.mask && layer.mask.defaultColor === 0)
        return { x: layer.mask.x, y: layer.mask.y, w: layer.mask.canvas.width, h: layer.mask.canvas.height }
      return { x: 0, y: 0, w: doc.width, h: doc.height }
    case 'group': {
      let r: Rect | null = null
      for (const c of layer.children) {
        const b = layerBounds(c, doc)
        if (!b) continue
        r = r ? unionRect(r, b) : b
      }
      return r
    }
  }
}

export function unionRect(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }
}

export function intersectRect(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x)
  const y = Math.max(a.y, b.y)
  const r = Math.min(a.x + a.w, b.x + b.w)
  const bt = Math.min(a.y + a.h, b.y + b.h)
  if (r <= x || bt <= y) return null
  return { x, y, w: r - x, h: bt - y }
}

/** Grows a pixel layer's canvas to cover the whole document so it can be painted anywhere. */
export function ensureFullCanvas(layer: PixelLayer, doc: LiveryDocument): { canvas: HTMLCanvasElement; x: number; y: number } | null {
  const minX = Math.min(0, layer.x)
  const minY = Math.min(0, layer.y)
  const maxX = Math.max(doc.width, layer.x + layer.canvas.width)
  const maxY = Math.max(doc.height, layer.y + layer.canvas.height)
  if (minX === layer.x && minY === layer.y && maxX - minX === layer.canvas.width && maxY - minY === layer.canvas.height)
    return null
  const old = { canvas: layer.canvas, x: layer.x, y: layer.y }
  const c = createCanvas(maxX - minX, maxY - minY)
  ctx2d(c).drawImage(layer.canvas, layer.x - minX, layer.y - minY)
  layer.canvas = c
  layer.x = minX
  layer.y = minY
  return old
}
