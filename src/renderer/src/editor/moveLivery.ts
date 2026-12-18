import { newLayerId, type Game, type LiveryDocument } from '../doc/document'
import type { Layer, TextData } from '../doc/types'
import { isTemplateItem } from './templateUpdate'

// Moving a finished livery to another car, or the same car in another sim: the design's layers
// (not the old template's wire, stickers or material map) are copied into the other car's
// template and carried there through the two 3D cars (see uvTransfer.ts).

/** A template a livery can move to. */
export interface MoveTarget {
  path: string
  name: string
  game: 'lmu' | 'iracing' | 'acc'
  /** An LMU template from the template list that is downloaded when picked. */
  remote?: boolean
}

export const GAME_LABEL: Record<MoveTarget['game'], string> = { lmu: 'Le Mans Ultimate', iracing: 'iRacing', acc: 'Assetto Corsa Competizione' }

/** The design: the file's top-level layers that are not the template's own or a material map. */
export function designLayers(doc: LiveryDocument): Layer[] {
  return doc.root.children.filter((l) => !l.role && !isTemplateItem(l))
}

/**
 * A copy of a layer and everything in it, with new ids, that can be changed without touching the
 * original (pixels are shared until replaced, as the carry replaces them). Between games, a finish
 * means something else (LMU's region colors against iRacing's spec map), so it is left off.
 */
export function copyLayer(l: Layer, sameGame: boolean): Layer {
  const c = { ...l, id: newLayerId() } as Layer
  if (l.mask) c.mask = { ...l.mask }
  if (!sameGame) {
    delete c.finish
    delete c.finishTexture
    delete c.ghost
  }
  if (c.kind === 'pixel' && l.kind === 'pixel') {
    if (l.source) c.source = { ...l.source, xf: { ...l.source.xf } }
    if (l.textData) c.textData = { ...l.textData }
    // Stripes were drawn from the old car: on another car they are plain paint (draw them again to edit).
    delete c.stripes
  }
  if (c.kind === 'group' && l.kind === 'group') c.children = l.children.map((k) => copyLayer(k, sameGame))
  return c
}

/**
 * Where the design goes in the new template: right above the template's own paint (its base
 * color), under its carbon, stickers, number plates, Levels, wire and material map, as a
 * painter would put it. Index into root.children (bottom first).
 */
export function designIndex(tpl: LiveryDocument): number {
  const kids = tpl.root.children
  let at = 0
  for (let i = 0; i < kids.length; i++) {
    const l = kids[i]
    if (!l.role && !isTemplateItem(l)) at = i + 1
    else break
  }
  return at
}

/** Text set again at another size: the type, its outlines, stroke, shadow and number panel. */
export function scaleText(t: TextData, k: number): TextData {
  const r = (v: number): number => Math.max(0.5, Math.round(v * k * 10) / 10)
  return {
    ...t,
    size: Math.max(1, Math.round(t.size * k)),
    ...(t.strokeWidth ? { strokeWidth: r(t.strokeWidth) } : {}),
    ...(t.outlines ? { outlines: t.outlines.map((o) => ({ ...o, width: r(o.width) })) } : {}),
    ...(t.shadow ? { shadow: { ...t.shadow, x: Math.round(t.shadow.x * k), y: Math.round(t.shadow.y * k) } } : {}),
    ...(t.panel?.border ? { panel: { ...t.panel, border: { ...t.panel.border, width: r(t.panel.border.width) } } } : {})
  }
}

/** A name for the moved file: the design's name and the car it is on now. */
export function movedName(docName: string, target: string): string {
  const base = docName.replace(/\.(psd|psb|png|jpe?g|tga)$/i, '')
  return `${base} on ${target}`
}

export function gameOf(source: string): Game | null {
  return source === 'lmu' || source === 'iracing' || source === 'acc' ? source : null
}
