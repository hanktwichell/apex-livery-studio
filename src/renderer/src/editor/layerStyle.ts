import type { BlendMode, LayerEffectsInfo } from 'ag-psd'
import type { Editor } from './Editor'
import type { Layer } from '../doc/types'
import { createCanvas, ctx2d } from '../doc/document'
import { PATTERNS } from './patterns'

// Layer > Layer Style (double-click a layer): Photoshop's Layer Style dialog. The effects are
// ag-psd's LayerEffectsInfo, so they save in the PSD as Photoshop's own layer styles and render
// through doc/effects.ts into the paint every game reads (LMU, iRacing and ACC alike).

export type StyleTab =
  | 'styles'
  | 'blending'
  | 'bevel'
  | 'stroke'
  | 'innerShadow'
  | 'innerGlow'
  | 'satin'
  | 'solidFill'
  | 'gradientOverlay'
  | 'patternOverlay'
  | 'outerGlow'
  | 'dropShadow'

export interface StyleState {
  effects?: LayerEffectsInfo
  fillOpacity?: number
  opacity: number
  blendMode: BlendMode
}

interface Session {
  layerId: number
  before: StyleState
  tab: StyleTab
}

let session: Session | null = null
let clipboard: { effects?: LayerEffectsInfo; fillOpacity?: number } | null = null

/** A deep copy, so the dialog's edits never reach the state kept for Cancel and undo. */
export function cloneEffects(fx: LayerEffectsInfo | undefined): LayerEffectsInfo | undefined {
  return fx ? (structuredClone(fx) as LayerEffectsInfo) : undefined
}

function stateOf(l: Layer): StyleState {
  return { effects: l.effects, fillOpacity: l.fillOpacity, opacity: l.opacity, blendMode: l.blendMode }
}

function canStyle(ed: Editor, l: Layer | null): l is Layer {
  if (!ed.doc || !l) return false
  if (l.kind === 'group' || l.kind === 'adjustment') {
    ed.toast('Layer Style works on a single layer, not a group or adjustment layer.', 'info', 4000)
    return false
  }
  if (l.locked) {
    ed.toast('The layer is locked.', 'info', 3000)
    return false
  }
  return true
}

export function styleSession(): Session | null {
  return session
}

export function styleLayer(ed: Editor): Layer | null {
  if (!session || !ed.doc) return null
  return ed.doc.findById(session.layerId)
}

export function openLayerStyle(ed: Editor, tab: StyleTab = 'blending', layerId?: number): void {
  if (layerId != null && layerId !== ed.activeId) ed.selectLayer(layerId)
  const l = ed.activeLayer
  if (!canStyle(ed, l)) return
  ed.commitTransform()
  session = { layerId: l.id, before: { ...stateOf(l), effects: cloneEffects(l.effects) }, tab }
  l.effects = cloneEffects(l.effects)
  ed.dialog = 'layer-style'
  ed.emit()
}

/** Shows the dialog's current settings on the layer (2D and 3D) without an undo step. */
export function previewLayerStyle(ed: Editor, s: StyleState): void {
  const l = styleLayer(ed)
  if (!l || !ed.doc) return
  // A new object each time: the compositor's cache keys on the effects object.
  l.effects = s.effects && Object.keys(s.effects).length ? { ...s.effects } : undefined
  l.fillOpacity = s.fillOpacity !== undefined && s.fillOpacity < 1 ? s.fillOpacity : undefined
  l.opacity = s.opacity
  l.blendMode = s.blendMode
  ed.doc.changed('props', l)
}

function pushStyle(ed: Editor, l: Layer, before: StyleState, label: string): void {
  const doc = ed.doc!
  const after = stateOf(l)
  const set = (s: StyleState): void => {
    l.effects = s.effects
    l.fillOpacity = s.fillOpacity
    l.opacity = s.opacity
    l.blendMode = s.blendMode
    doc.changed('props', l)
  }
  ed.history.push({ label, bytes: 400, undo: () => set(before), redo: () => set(after) })
}

/** Closes the dialog: OK keeps the style as one undo step, Cancel puts the layer back. */
export function endLayerStyle(ed: Editor, keep: boolean): void {
  const s = session
  session = null
  const l = s && ed.doc ? ed.doc.findById(s.layerId) : null
  if (ed.dialog === 'layer-style') ed.dialog = null
  if (!s || !l || !ed.doc) return ed.emit()
  if (!keep) {
    l.effects = s.before.effects
    l.fillOpacity = s.before.fillOpacity
    l.opacity = s.before.opacity
    l.blendMode = s.before.blendMode
    ed.doc.changed('props', l)
  } else if (JSON.stringify(stateOf(l)) !== JSON.stringify(s.before)) {
    pushStyle(ed, l, s.before, 'Layer Style')
  }
  ed.emit()
}

export function copyLayerStyle(ed: Editor): void {
  const l = ed.activeLayer
  if (!l) return
  clipboard = { effects: cloneEffects(l.effects), fillOpacity: l.fillOpacity }
  ed.toast(l.effects ? 'Layer style copied.' : 'The layer has no style; pasting it clears the style.', 'info', 2500)
}

export function hasCopiedStyle(): boolean {
  return !!clipboard
}

export function pasteLayerStyle(ed: Editor): void {
  if (!clipboard) return ed.toast('Copy a layer style first (Layer > Layer Style > Copy Layer Style).', 'info', 3500)
  const l = ed.activeLayer
  if (!canStyle(ed, l)) return
  const before = stateOf(l)
  l.effects = cloneEffects(clipboard.effects)
  l.fillOpacity = clipboard.fillOpacity
  ed.doc!.changed('props', l)
  pushStyle(ed, l, before, 'Paste Layer Style')
  ed.emit()
}

export function clearLayerStyle(ed: Editor): void {
  const l = ed.activeLayer
  if (!l || (!l.effects && l.fillOpacity === undefined)) return
  const before = stateOf(l)
  l.effects = undefined
  l.fillOpacity = undefined
  ed.doc!.changed('props', l)
  pushStyle(ed, l, before, 'Clear Layer Style')
  ed.emit()
}

/** Turns all of a layer's effects off or on (the eye next to "Effects" in Photoshop). */
export function toggleEffects(ed: Editor, l: Layer): void {
  if (!l.effects || !ed.doc) return
  const before = stateOf(l)
  l.effects = { ...l.effects, disabled: !l.effects.disabled }
  ed.doc.changed('props', l)
  pushStyle(ed, l, before, l.effects.disabled ? 'Hide Layer Effects' : 'Show Layer Effects')
  ed.emit()
}

// ---------------------------------------------------------------- patterns

/** The tiling patterns from New Pattern Layer (the halftone fade is drawn across an area, so it is left out). */
export const STYLE_PATTERNS = PATTERNS.filter((p) => p.tile)

/** Pattern size each built-in tile is drawn at; the dialog's Scale sizes it from there. */
const BASE_TILE = 48

function hashString(s: string): string {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0
  return h.toString(16)
}

/** Adds a built-in pattern in two colors to the document; returns its id. */
export function builtInPattern(ed: Editor, defId: string, fg: string, bg: string | null): { id: string; name: string } | null {
  const doc = ed.doc
  const def = STYLE_PATTERNS.find((p) => p.id === defId)
  if (!doc || !def?.tile) return null
  const id = `lh-${def.id}-${fg.slice(1)}-${bg ? bg.slice(1) : 'clear'}`
  const name = def.label.replace(/\s*\(.*\)$/, '')
  if (!doc.patterns.has(id)) {
    const t = def.tile(BASE_TILE, fg, bg ?? 'rgba(0,0,0,0)')
    // Keep a copy: some tiles are cached and shared.
    const c = createCanvas(t.width, t.height)
    ctx2d(c).drawImage(t, 0, 0)
    doc.patterns.set(id, c)
    doc.patternNames.set(id, name)
  }
  return { id, name }
}

/** Adds a picture (a real carbon weave, camo or texture photo) to the document as a pattern. */
export function imagePattern(ed: Editor, img: CanvasImageSource & { width: number; height: number }, name: string): { id: string; name: string } | null {
  const doc = ed.doc
  if (!doc) return null
  const k = Math.min(1, 1024 / Math.max(img.width, img.height))
  const c = createCanvas(img.width * k, img.height * k)
  const g = ctx2d(c, true)
  g.imageSmoothingQuality = 'high'
  g.drawImage(img, 0, 0, c.width, c.height)
  const d = g.getImageData(0, 0, Math.min(64, c.width), Math.min(64, c.height)).data
  let sample = `${c.width}x${c.height}:`
  for (let i = 0; i < d.length; i += 97) sample += d[i].toString(36)
  const id = `lh-img-${hashString(sample + name)}`
  doc.patterns.set(id, c)
  doc.patternNames.set(id, name)
  return { id, name }
}

/** Patterns already in the document (from a PSD or added here), for the picker. */
export function documentPatterns(ed: Editor): { id: string; name: string; canvas: HTMLCanvasElement }[] {
  const doc = ed.doc
  if (!doc) return []
  return [...doc.patterns.entries()].map(([id, canvas]) => ({ id, name: doc.patternNames.get(id) ?? 'Pattern', canvas }))
}
