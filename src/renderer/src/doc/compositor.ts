import { LiveryDocument, createCanvas, ctx2d, layerRev } from './document'
import type { Layer, LayerMask, PixelLayer, AdjustmentLayer, FillLayer, GroupLayer, Rect } from './types'
import { compositeOp } from './blend'
import { adjustmentFilter } from './adjustments'
import { applyEffects, hasRenderableEffects, type EffectsContext, type Placed } from './effects'
import { DEFAULT_SPEC } from '../iracing/spec'
import { specTexturePixels, textureKey, weatherPixels, type FinishTexture } from '../iracing/specTexture'

// Renders the layer tree the way Photoshop does for the features LMU templates use:
// blend modes, opacity, layer masks, clipping masks, pass-through and isolated groups,
// adjustment layers (Levels etc.), fill layers and the common layer effects.


interface ContentCache {
  rev: number
  canvas: HTMLCanvasElement
  maskCanvas?: HTMLCanvasElement
  maskDisabled?: boolean
  maskX?: number
  maskY?: number
  effects: unknown
  fill: number
  wrapped: boolean
  placed: Placed
  dx: number
  dy: number
}
const contentCache = new WeakMap<Layer, ContentCache>()

/** Draws a wrapped logo's layer style before wrapping it; null when the car isn't loaded. */
export type StyledDecal = (layer: PixelLayer, ctx: EffectsContext) => Placed | null
let styledDecal: StyledDecal | null = null
export function setStyledDecalRenderer(f: StyledDecal | null): void {
  styledDecal = f
}
const fillCache = new WeakMap<Layer, { key: string; maskCanvas?: HTMLCanvasElement; effects: unknown; placed: Placed }>()

class CanvasPool {
  private free = new Map<string, HTMLCanvasElement[]>()
  acquire(w: number, h: number): HTMLCanvasElement {
    const key = `${w}x${h}`
    const list = this.free.get(key)
    const c = list?.pop() ?? createCanvas(w, h)
    const g = ctx2d(c)
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.globalAlpha = 1
    g.globalCompositeOperation = 'source-over'
    g.filter = 'none'
    g.clearRect(0, 0, w, h)
    return c
  }
  release(c: HTMLCanvasElement): void {
    const key = `${c.width}x${c.height}`
    const list = this.free.get(key) ?? []
    // A spare document-size canvas is 64 MB at 4096: keep only as many as one composite uses.
    if (list.length < (c.width * c.height >= 4_000_000 ? 3 : 6)) list.push(c)
    this.free.set(key, list)
  }
  clear(): void {
    this.free.clear()
  }
}

export interface CompositeOptions {
  /** Skip layers with these roles (and everything inside them). */
  skipRoles: Set<string>
  /** Layers drawn even when hidden (the region group when rendering the region map). */
  forceVisible?: Layer | null
  /** Leave out ghost layers (they show only through their finish). */
  skipGhost?: boolean
}

export class Compositor {
  readonly pool = new CanvasPool()

  /**
   * The part of the document being drawn: its top left corner. Canvases made while drawing are
   * only as big as that part (see renderLiveryArea); everything is drawn shifted by it.
   */
  private ox = 0
  private oy = 0
  private vw = 0
  private vh = 0

  constructor(public doc: LiveryDocument) {}

  /** Width and height of the part of the document being drawn (all of it unless renderLiveryArea runs). */
  private get viewW(): number {
    return this.vw || this.doc.width
  }
  private get viewH(): number {
    return this.vh || this.doc.height
  }

  /** Mask as an alpha canvas in the frame whose origin sits at (ox, oy) in document space. */
  private maskIn(mask: LayerMask, w: number, h: number, ox: number, oy: number): HTMLCanvasElement {
    const c = this.pool.acquire(w, h)
    const g = ctx2d(c)
    if (mask.defaultColor >= 128) {
      g.fillStyle = '#000'
      g.fillRect(0, 0, w, h)
      g.clearRect(mask.x - ox, mask.y - oy, mask.canvas.width, mask.canvas.height)
    }
    g.drawImage(mask.canvas, mask.x - ox, mask.y - oy)
    return c
  }

  /** A pixel layer's pixels with its mask and effects applied (cached until the layer changes). */
  private pixelContent(layer: PixelLayer): Placed {
    const needsMask = !!layer.mask && !layer.mask.disabled
    const fill = layer.fillOpacity ?? 1
    const needsFx = hasRenderableEffects(layer.effects) || fill < 1
    if (!needsMask && !needsFx) return { canvas: layer.canvas, x: layer.x, y: layer.y }
    const rev = layerRev(layer)
    const cached = contentCache.get(layer)
    if (
      cached &&
      cached.rev === rev &&
      cached.canvas === layer.canvas &&
      cached.maskCanvas === layer.mask?.canvas &&
      cached.maskDisabled === layer.mask?.disabled &&
      cached.maskX === (layer.mask ? layer.mask.x - layer.x : undefined) &&
      cached.maskY === (layer.mask ? layer.mask.y - layer.y : undefined) &&
      cached.effects === layer.effects &&
      cached.fill === fill &&
      // Drawn flat while the logo's car wasn't loaded: try wrapping the style again.
      (cached.wrapped || !needsFx || !layer.source?.decal || layer.source.decal.stale)
    ) {
      return { canvas: cached.placed.canvas, x: layer.x + cached.dx, y: layer.y + cached.dy }
    }
    let placed: Placed = { canvas: layer.canvas, x: layer.x, y: layer.y }
    // A logo wrapped on the car gets its style drawn on the logo itself, then wrapped, so a stroke
    // or shadow follows the logo across the template's seams instead of outlining every UV island.
    const wrapped = needsFx && layer.source?.decal && !layer.source.decal.stale && styledDecal ? styledDecal(layer, { fillOpacity: fill }) : null
    if (wrapped) placed = wrapped
    if (needsMask && layer.mask) {
      const c = createCanvas(placed.canvas.width, placed.canvas.height)
      const g = ctx2d(c)
      g.drawImage(placed.canvas, 0, 0)
      const m = this.maskIn(layer.mask, c.width, c.height, placed.x, placed.y)
      g.globalCompositeOperation = 'destination-in'
      g.drawImage(m, 0, 0)
      this.pool.release(m)
      placed = { canvas: c, x: placed.x, y: placed.y }
    }
    if (needsFx && !wrapped) placed = applyEffects(placed, layer.effects ?? {}, this.doc.patterns, { fillOpacity: fill })
    contentCache.set(layer, {
      rev,
      canvas: layer.canvas,
      maskCanvas: layer.mask?.canvas,
      maskDisabled: layer.mask?.disabled,
      maskX: layer.mask ? layer.mask.x - layer.x : undefined,
      maskY: layer.mask ? layer.mask.y - layer.y : undefined,
      effects: layer.effects,
      fill,
      wrapped: !!wrapped,
      placed,
      dx: placed.x - layer.x,
      dy: placed.y - layer.y
    })
    return placed
  }

  private isVisible(layer: Layer, opts: CompositeOptions): boolean {
    if (layer.role && opts.skipRoles.has(layer.role)) return false
    if (opts.skipGhost && layer.ghost && layer.finish) return false
    return layer.visible || layer === opts.forceVisible
  }

  /** Draws `layer` (and nothing clipped to it) into an empty doc-size canvas. */
  private renderIsolated(layer: Layer, opts: CompositeOptions): HTMLCanvasElement {
    const c = this.pool.acquire(this.viewW, this.viewH)
    const g = ctx2d(c)
    switch (layer.kind) {
      case 'pixel': {
        const p = this.pixelContent(layer)
        g.drawImage(p.canvas, p.x - this.ox, p.y - this.oy)
        break
      }
      case 'fill':
        this.drawFill(layer, c, 'source-over', 1)
        break
      case 'group':
        this.compositeChildren(layer.children, c, opts)
        this.applyMaskTo(c, layer.mask)
        break
      case 'adjustment':
        break
    }
    return c
  }

  private applyMaskTo(c: HTMLCanvasElement, mask: LayerMask | undefined): void {
    if (!mask || mask.disabled) return
    const m = this.maskIn(mask, c.width, c.height, this.ox, this.oy)
    const g = ctx2d(c)
    g.save()
    g.globalCompositeOperation = 'destination-in'
    g.drawImage(m, 0, 0)
    g.restore()
    this.pool.release(m)
  }

  /** A fill layer with layer effects (LMU templates put a Color Overlay on the base layer). */
  private fillContent(layer: FillLayer): Placed {
    const m = layer.mask
    const key = `${layerRev(layer)}:${layer.fillOpacity ?? 1}:${layer.color.r},${layer.color.g},${layer.color.b}:${m ? `${m.x},${m.y},${m.disabled},${m.defaultColor}` : '-'}`
    const cached = fillCache.get(layer)
    if (cached && cached.key === key && cached.maskCanvas === m?.canvas && cached.effects === layer.effects) return cached.placed
    const c = createCanvas(this.doc.width, this.doc.height)
    const g = ctx2d(c)
    g.fillStyle = `rgb(${layer.color.r},${layer.color.g},${layer.color.b})`
    g.fillRect(0, 0, c.width, c.height)
    if (m && !m.disabled) {
      const mc = this.maskIn(m, c.width, c.height, 0, 0)
      g.globalCompositeOperation = 'destination-in'
      g.drawImage(mc, 0, 0)
      g.globalCompositeOperation = 'source-over'
      this.pool.release(mc)
    }
    const placed = applyEffects({ canvas: c, x: 0, y: 0 }, layer.effects ?? {}, this.doc.patterns, { fillOpacity: layer.fillOpacity ?? 1 })
    fillCache.set(layer, { key, maskCanvas: m?.canvas, effects: layer.effects, placed })
    return placed
  }

  private drawFill(layer: FillLayer, target: HTMLCanvasElement, op: GlobalCompositeOperation, alpha: number): void {
    const g = ctx2d(target)
    if (hasRenderableEffects(layer.effects) || (layer.fillOpacity ?? 1) < 1) {
      const p = this.fillContent(layer)
      g.save()
      g.globalAlpha = alpha
      g.globalCompositeOperation = op
      g.drawImage(p.canvas, p.x - this.ox, p.y - this.oy)
      g.restore()
      return
    }
    const color = `rgb(${layer.color.r},${layer.color.g},${layer.color.b})`
    if (!layer.mask || layer.mask.disabled) {
      g.save()
      g.globalAlpha = alpha
      g.globalCompositeOperation = op
      g.fillStyle = color
      g.fillRect(0, 0, target.width, target.height)
      g.restore()
      return
    }
    const m = this.maskIn(layer.mask, target.width, target.height, this.ox, this.oy)
    const mg = ctx2d(m)
    mg.globalCompositeOperation = 'source-in'
    mg.fillStyle = color
    mg.fillRect(0, 0, m.width, m.height)
    g.save()
    g.globalAlpha = alpha
    g.globalCompositeOperation = op
    g.drawImage(m, 0, 0)
    g.restore()
    this.pool.release(m)
  }

  /** Applies an adjustment layer to everything already in `target` (exact masked mix). */
  private applyAdjustment(layer: AdjustmentLayer, target: HTMLCanvasElement, clipTo?: HTMLCanvasElement): void {
    const filter = adjustmentFilter(layer.adjustment)
    if (!filter) return
    const { width, height } = target
    const adj = this.pool.acquire(width, height)
    const ag = ctx2d(adj)
    ag.filter = filter
    ag.drawImage(target, 0, 0)
    ag.filter = 'none'
    const tg = ctx2d(target)
    const masked = (layer.mask && !layer.mask.disabled) || clipTo
    if (!masked && layer.opacity >= 1) {
      tg.save()
      tg.globalCompositeOperation = 'copy'
      tg.drawImage(adj, 0, 0)
      tg.restore()
      this.pool.release(adj)
      return
    }
    // weight k = mask * opacity: target = target * (1 - k) + adjusted * k
    let weight: HTMLCanvasElement
    if (layer.mask && !layer.mask.disabled) weight = this.maskIn(layer.mask, width, height, this.ox, this.oy)
    else {
      weight = this.pool.acquire(width, height)
      const wg = ctx2d(weight)
      wg.fillStyle = '#000'
      wg.fillRect(0, 0, width, height)
    }
    if (clipTo) {
      const wg = ctx2d(weight)
      wg.globalCompositeOperation = 'destination-in'
      wg.drawImage(clipTo, 0, 0)
      wg.globalCompositeOperation = 'source-over'
    }
    ag.globalCompositeOperation = 'destination-in'
    ag.drawImage(weight, 0, 0)
    tg.save()
    tg.globalAlpha = layer.opacity
    tg.globalCompositeOperation = 'destination-out'
    tg.drawImage(weight, 0, 0)
    tg.globalCompositeOperation = 'lighter'
    tg.drawImage(adj, 0, 0)
    tg.restore()
    this.pool.release(weight)
    this.pool.release(adj)
  }

  /**
   * Photoshop's Advanced Blending channel checkboxes (the PSD's channel blending
   * restrictions): the layer only changes the channels left on. iRacing's templates build
   * the spec map's red, green and blue this way.
   */
  private allowedChannels(layer: Layer): [boolean, boolean, boolean] | null {
    const r = layer.psdExtra?.channelBlendingRestrictions as number[] | undefined
    if (!r || !r.length) return null
    const allowed: [boolean, boolean, boolean] = [!r.includes(0), !r.includes(1), !r.includes(2)]
    return allowed.every(Boolean) ? null : allowed
  }

  /** Runs `draw` on `target`, then puts back the channels the layer may not change. */
  private withChannels(layer: Layer, target: HTMLCanvasElement, draw: () => void): void {
    const allowed = this.allowedChannels(layer)
    if (!allowed) return draw()
    const { width, height } = target
    const before = this.pool.acquire(width, height)
    ctx2d(before).drawImage(target, 0, 0)
    draw()
    const pick = (src: HTMLCanvasElement, keep: boolean[]): HTMLCanvasElement => {
      const c = this.pool.acquire(width, height)
      const g = ctx2d(c)
      g.drawImage(src, 0, 0)
      g.globalCompositeOperation = 'multiply'
      g.fillStyle = `rgb(${keep[0] ? 255 : 0},${keep[1] ? 255 : 0},${keep[2] ? 255 : 0})`
      g.fillRect(0, 0, width, height)
      g.globalCompositeOperation = 'destination-in'
      g.drawImage(src, 0, 0)
      g.globalCompositeOperation = 'source-over'
      return c
    }
    const a = pick(target, allowed)
    const b = pick(before, allowed.map((v) => !v))
    const tg = ctx2d(target)
    tg.save()
    tg.globalCompositeOperation = 'copy'
    tg.drawImage(a, 0, 0)
    tg.globalCompositeOperation = 'lighter'
    tg.drawImage(b, 0, 0)
    tg.restore()
    for (const c of [before, a, b]) this.pool.release(c)
  }

  private drawLayer(layer: Layer, target: HTMLCanvasElement, opts: CompositeOptions): void {
    this.withChannels(layer, target, () => this.drawLayerPlain(layer, target, opts))
  }

  private drawLayerPlain(layer: Layer, target: HTMLCanvasElement, opts: CompositeOptions): void {
    const g = ctx2d(target)
    switch (layer.kind) {
      case 'adjustment':
        this.applyAdjustment(layer, target)
        return
      case 'fill':
        this.drawFill(layer, target, compositeOp(layer.blendMode), layer.opacity)
        return
      case 'pixel': {
        const p = this.pixelContent(layer)
        g.save()
        g.globalAlpha = layer.opacity
        g.globalCompositeOperation = compositeOp(layer.blendMode)
        g.drawImage(p.canvas, p.x - this.ox, p.y - this.oy)
        g.restore()
        return
      }
      case 'group': {
        const passThrough = layer.blendMode === 'pass through' && layer.opacity >= 1 && (!layer.mask || layer.mask.disabled)
        if (passThrough) {
          this.compositeChildren(layer.children, target, opts)
          return
        }
        const iso = this.renderIsolated(layer, opts)
        g.save()
        g.globalAlpha = layer.opacity
        g.globalCompositeOperation = compositeOp(layer.blendMode === 'pass through' ? 'normal' : layer.blendMode)
        g.drawImage(iso, 0, 0)
        g.restore()
        this.pool.release(iso)
        return
      }
    }
  }

  compositeChildren(children: Layer[], target: HTMLCanvasElement, opts: CompositeOptions): void {
    let i = 0
    while (i < children.length) {
      const base = children[i]
      const clipped: Layer[] = []
      let j = i + 1
      while (j < children.length && children[j].clipping) clipped.push(children[j++])
      i = j
      if (!this.isVisible(base, opts)) continue
      const visibleClips = clipped.filter((c) => this.isVisible(c, opts))
      if (visibleClips.length === 0 || base.kind === 'adjustment') {
        this.drawLayer(base, target, opts)
        continue
      }
      // Clipping group: everything clipped is limited to the base layer's pixels.
      const baseCanvas = this.renderIsolated(base, opts)
      const shape = this.pool.acquire(baseCanvas.width, baseCanvas.height)
      ctx2d(shape).drawImage(baseCanvas, 0, 0)
      for (const c of visibleClips) {
        if (c.kind === 'adjustment') {
          this.applyAdjustment(c, baseCanvas, shape)
          continue
        }
        const iso = this.renderIsolated(c, opts)
        const ig = ctx2d(iso)
        ig.globalCompositeOperation = 'destination-in'
        ig.drawImage(shape, 0, 0)
        const bg = ctx2d(baseCanvas)
        bg.save()
        bg.globalAlpha = c.opacity
        bg.globalCompositeOperation = compositeOp(c.blendMode === 'pass through' ? 'normal' : c.blendMode)
        bg.drawImage(iso, 0, 0)
        bg.restore()
        this.pool.release(iso)
      }
      this.pool.release(shape)
      this.withChannels(base, target, () => {
        const g = ctx2d(target)
        g.save()
        g.globalAlpha = base.opacity
        g.globalCompositeOperation = compositeOp(base.blendMode === 'pass through' ? 'normal' : base.blendMode)
        g.drawImage(baseCanvas, 0, 0)
        g.restore()
      })
      this.pool.release(baseCanvas)
    }
  }

  /** The livery as LMU sees it: no region map, wireframe or export mask. */
  renderLivery(target: HTMLCanvasElement): void {
    const g = ctx2d(target)
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.globalCompositeOperation = 'source-over'
    g.globalAlpha = 1
    g.clearRect(0, 0, target.width, target.height)
    this.compositeChildren(this.doc.root.children, target, { skipRoles: new Set(['region', 'guide', 'exportMask', 'spec']), skipGhost: true })
  }

  /**
   * Draws again only `area` of the livery in `target` (which holds the rest already): for a
   * brush stroke, a dab's worth of pixels instead of the whole document. Every layer step works
   * per pixel inside the area; a layer with effects that spread (shadows, strokes) needs the
   * whole document drawn instead.
   */
  renderLiveryArea(target: HTMLCanvasElement, area: Rect): void {
    this.drawArea(target, area, (part) => this.compositeChildren(this.doc.root.children, part, { skipRoles: new Set(['region', 'guide', 'exportMask', 'spec']), skipGhost: true }))
  }

  /**
   * The template's guide layers (wireframe, export mask) blended over `livery` in `area` of
   * `target`, the 2D view's image; see renderLiveryArea.
   */
  renderOverlaysArea(target: HTMLCanvasElement, livery: HTMLCanvasElement, roles: string[], area: Rect): void {
    this.drawArea(target, area, (part, x, y, w, h) => {
      ctx2d(part).drawImage(livery, x, y, w, h, 0, 0, w, h)
      this.renderOverlays(part, roles)
    })
  }

  /**
   * Runs `draw` on a canvas holding just the area (grown to a size the canvas pool can reuse),
   * with every layer shifted to it, then puts the result in `target`.
   */
  private drawArea(target: HTMLCanvasElement, area: Rect, draw: (part: HTMLCanvasElement, x: number, y: number, w: number, h: number) => void): void {
    const { width: W, height: H } = this.doc
    const step = 256
    const w = Math.min(W, Math.ceil((Math.ceil(area.w) + 2) / step) * step)
    const h = Math.min(H, Math.ceil((Math.ceil(area.h) + 2) / step) * step)
    const x = Math.max(0, Math.min(W - w, Math.floor(area.x) - 1))
    const y = Math.max(0, Math.min(H - h, Math.floor(area.y) - 1))
    const part = this.pool.acquire(w, h)
    this.ox = x
    this.oy = y
    this.vw = w
    this.vh = h
    try {
      draw(part, x, y, w, h)
    } finally {
      this.ox = this.oy = this.vw = this.vh = 0
    }
    const g = ctx2d(target)
    g.save()
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.globalAlpha = 1
    g.globalCompositeOperation = 'source-over'
    g.clearRect(x, y, w, h)
    g.drawImage(part, x, y)
    g.restore()
    this.pool.release(part)
  }

  /**
   * The material map: LMU's region map, or iRacing's spec map for an iRacing document.
   * Black where nothing is painted.
   */
  renderRegion(target: HTMLCanvasElement): boolean {
    const g = ctx2d(target)
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.globalCompositeOperation = 'source-over'
    g.globalAlpha = 1
    const root = this.doc.materialRoot()
    // Without a spec map group, iRacing's car is gloss paint where no layer sets a finish.
    g.fillStyle = !root && this.doc.game === 'iracing' ? `rgb(${DEFAULT_SPEC.join(',')})` : '#000'
    g.fillRect(0, 0, target.width, target.height)
    if (root) {
      const opts: CompositeOptions = { skipRoles: new Set(['guide', 'exportMask']), forceVisible: root }
      if (root.kind === 'group') this.compositeChildren(root.children, target, opts)
      else this.drawLayer(root, target, opts)
    }
    const fin = this.renderFinishes()
    if (fin) {
      g.drawImage(fin, 0, 0)
      this.pool.release(fin)
    }
    return !!root || !!fin
  }

  /**
   * Layer finishes: each layer with one is drawn in its finish color where it shows, in stack
   * order. A normal layer over it without a finish takes the finish away where it covers it, and
   * layers in a group with a finish take the group's. Null when no layer has a finish.
   */
  renderFinishes(): HTMLCanvasElement | null {
    if (this.doc.game === 'image' || this.doc.game === 'acc' || !this.doc.hasFinishes()) return null
    const out = this.pool.acquire(this.doc.width, this.doc.height)
    const st = { any: false }
    this.finishChildren(this.doc.root.children, out, undefined, [], 1, st)
    if (st.any) return out
    this.pool.release(out)
    return null
  }

  private finishChildren(children: Layer[], out: HTMLCanvasElement, inherited: Rgb | undefined, masks: LayerMask[], alpha: number, st: { any: boolean }, inheritedTex?: FinishTexture): void {
    const opts: CompositeOptions = { skipRoles: new Set(['region', 'spec', 'guide', 'exportMask']) }
    let i = 0
    while (i < children.length) {
      const base = children[i]
      const clipped: Layer[] = []
      let j = i + 1
      while (j < children.length && children[j].clipping) clipped.push(children[j++])
      i = j
      if (!this.isVisible(base, opts) || base.kind === 'adjustment') continue
      const fin = base.finish ?? inherited
      const tex = base.finish ? base.finishTexture : inheritedTex
      const a = alpha * base.opacity
      if (base.kind === 'group' && ownFinishInside(base.children)) {
        const inner = base.mask && !base.mask.disabled ? [...masks, base.mask] : masks
        this.finishChildren(base.children, out, fin, inner, a, st, tex)
      } else if (fin || (st.any && coversBelow(base))) {
        const p = this.footprintAt(base, masks, opts)
        this.stamp(out, p.canvas, fin, a, p.x, p.y, tex)
        this.pool.release(p.canvas)
        if (fin) st.any = true
      }
      // A layer clipped to this one can set its own finish, inside this one's shape.
      const own = clipped.filter((c) => c.finish && c.kind !== 'adjustment' && this.isVisible(c, opts))
      if (!own.length) continue
      const shape = this.footprint(base, masks, opts)
      for (const c of own) {
        const iso = this.renderIsolated(c, opts)
        const ig = ctx2d(iso)
        ig.globalCompositeOperation = 'destination-in'
        ig.drawImage(shape, 0, 0)
        ig.globalCompositeOperation = 'source-over'
        this.stamp(out, iso, c.finish, a * c.opacity, 0, 0, c.finishTexture)
        this.pool.release(iso)
        st.any = true
      }
      this.pool.release(shape)
    }
  }

  /** Where a layer shows, as alpha in a doc-size canvas, inside the masks of the groups around it. */
  private footprint(layer: Layer, masks: LayerMask[], opts: CompositeOptions): HTMLCanvasElement {
    const c = this.renderIsolated(layer, opts)
    for (const m of masks) this.applyMaskTo(c, m)
    return c
  }

  /** The same, in a canvas only as big as a pixel layer's pixels where that is enough. */
  private footprintAt(layer: Layer, masks: LayerMask[], opts: CompositeOptions): Placed {
    if (layer.kind !== 'pixel' || masks.length) return { canvas: this.footprint(layer, masks, opts), x: 0, y: 0 }
    const p = this.pixelContent(layer)
    const c = this.pool.acquire(p.canvas.width, p.canvas.height)
    ctx2d(c).drawImage(p.canvas, 0, 0)
    return { canvas: c, x: p.x, y: p.y }
  }

  /** Writes a finish into `out` where `shape` shows, or takes the finish away there (no color). */
  private stamp(out: HTMLCanvasElement, shape: HTMLCanvasElement, rgb: Rgb | undefined, alpha: number, x = 0, y = 0, tex?: FinishTexture): void {
    if (rgb && tex?.kind === 'weathered' && this.doc.game === 'iracing') {
      // The shape still holds the layer's paint: its brightness sets the finish pixel by pixel.
      const sg = ctx2d(shape)
      const img = sg.getImageData(0, 0, shape.width, shape.height)
      weatherPixels(img.data, rgb, tex.contrast, tex.invert)
      sg.putImageData(img, 0, 0)
    } else if (rgb) {
      const sg = ctx2d(shape)
      sg.globalCompositeOperation = 'source-in'
      const t = tex && this.doc.game === 'iracing' ? this.texture(tex, rgb) : null
      if (t) sg.drawImage(t, -x, -y)
      else {
        sg.fillStyle = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`
        sg.fillRect(0, 0, shape.width, shape.height)
      }
      sg.globalCompositeOperation = 'source-over'
    }
    const g = ctx2d(out)
    g.save()
    g.globalAlpha = alpha
    g.globalCompositeOperation = rgb ? 'source-over' : 'destination-out'
    g.drawImage(shape, x, y)
    g.restore()
  }

  private textures = new Map<string, HTMLCanvasElement>()

  /** A finish texture over the whole document, made once per setting. */
  private texture(t: FinishTexture, rgb: Rgb): HTMLCanvasElement {
    const { width: w, height: h } = this.doc
    const key = textureKey(t, rgb, w, h)
    let c = this.textures.get(key)
    if (!c) {
      if (this.textures.size >= 6) this.textures.clear()
      c = createCanvas(w, h)
      ctx2d(c).putImageData(new ImageData(specTexturePixels(t, rgb, w, h) as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0)
      this.textures.set(key, c)
    }
    return c
  }

  /** Guide layers (wireframe, export mask) drawn over a 2D view, in stack order. */
  renderOverlays(target: HTMLCanvasElement, roles: string[] = ['guide', 'exportMask']): void {
    const want = new Set(roles)
    const walk = (children: Layer[]): void => {
      for (const l of children) {
        if (!l.visible) continue
        if (l.role && want.has(l.role)) {
          this.drawLayer(l, target, { skipRoles: new Set() })
          continue
        }
        if (l.kind === 'group' && !l.role) walk(l.children)
      }
    }
    walk(this.doc.root.children)
  }

  /** Renders a single layer (with its children) on its own, e.g. for thumbnails. */
  renderSingle(layer: Layer, target: HTMLCanvasElement): void {
    const iso = this.renderIsolated(layer, { skipRoles: new Set(), forceVisible: layer })
    const g = ctx2d(target)
    g.clearRect(0, 0, target.width, target.height)
    g.drawImage(iso, 0, 0, target.width, target.height)
    this.pool.release(iso)
  }
}

type Rgb = [number, number, number]

/** A finish set on a layer somewhere in these, so the group can't be taken as one shape. */
function ownFinishInside(children: Layer[]): boolean {
  return children.some((l) => !!l.finish || (l.kind === 'group' && ownFinishInside(l.children)))
}

/** Hides what is under it: normal blending (shadows and highlights in Multiply or Screen don't). */
function coversBelow(l: Layer): boolean {
  return l.blendMode === 'normal' || l.blendMode === 'pass through'
}

export function hasGroupChildren(l: Layer): l is GroupLayer {
  return l.kind === 'group'
}
