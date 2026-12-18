import type { LiveryDocument } from '../doc/document'
import type { GroupLayer, Layer } from '../doc/types'
import { createCanvas, ctx2d } from '../doc/document'

// LMU's template parts that must not change: its livery guide names the number plates, the
// Levels layer and the carbon areas; the class and car stickers and the display panel are the
// series' own. They are locked the first time a template opens here, and the state they had then
// is kept in the file, so the export check can say when one has been moved, changed or hidden.

// Names as LMU's templates spell them, typos included ("Nimber Plates", "Dsiplay Panel"); the GTE
// templates call the Levels layer "Albedo".
const PARTS: RegExp[] = [
  /n[ui]mber\s*(plates?|boards?)/i,
  /^num\s*plates?\b/i,
  /^(levels|albedo)\b/i,
  /^carbon\b/i,
  /\bclass\s*(stickers?|icons?)/i,
  /\bcar\s*(stickers?|icons?)/i,
  /d(is|si)play\s*panel/i,
]

export interface TemplateMark {
  /** Shown when the template was opened. */
  v: boolean
  /** Position, size, opacity, blend and pixels. */
  h: string
}

export type TemplateMarks = Record<string, TemplateMark>

export interface TemplateIssue {
  name: string
  what: 'changed' | 'hidden' | 'missing'
}

export function isTemplatePart(name: string): boolean {
  return PARTS.some((p) => p.test(name.trim()))
}

/** Layers with a path that names them: the template parts only, or every layer. */
function layerPaths(doc: LiveryDocument, partsOnly: boolean): { path: string; layer: Layer }[] {
  const out: { path: string; layer: Layer }[] = []
  const seen = new Map<string, number>()
  const visit = (g: GroupLayer, pre: string): void => {
    for (const l of [...g.children].reverse()) {
      if (l.role) continue
      const base = pre ? `${pre} / ${l.name}` : l.name
      const n = (seen.get(base) ?? 0) + 1
      seen.set(base, n)
      const path = n > 1 ? `${base} #${n}` : base
      const part = partsOnly && isTemplatePart(l.name)
      if (part || !partsOnly) out.push({ path, layer: l })
      if (!part && l.kind === 'group') visit(l, path)
    }
  }
  visit(doc.root, '')
  return out
}

/** The template parts with a path that names them; a matching group covers its children. */
export function templateParts(doc: LiveryDocument): { path: string; layer: Layer }[] {
  return layerPaths(doc, true)
}

function fnv(h: number, v: number): number {
  return Math.imul(h ^ v, 16777619) >>> 0
}

export function hashString(h: number, s: string): number {
  for (let i = 0; i < s.length; i++) h = fnv(h, s.charCodeAt(i))
  return h
}

/** oldMasks: a mask's colour channels counted too, as in files saved by earlier builds. */
function layerHash(l: Layer, h: number, oldMasks = false): number {
  h = hashString(h, `${l.kind}|${l.visible ? 1 : 0}|${l.opacity.toFixed(3)}|${l.blendMode}`)
  if (l.mask) {
    h = hashString(h, `m${l.mask.x},${l.mask.y},${l.mask.canvas.width},${l.mask.canvas.height},${l.mask.disabled ? 1 : 0}`)
    h = pixelsHash(l.mask.canvas, h, HASH_MAX, !oldMasks)
  }
  switch (l.kind) {
    case 'pixel':
      h = hashString(h, `${l.x},${l.y},${l.canvas.width},${l.canvas.height}`)
      return pixelsHash(l.canvas, h)
    case 'group':
      for (const c of l.children) h = layerHash(c, h, oldMasks)
      return h
    case 'fill':
      return hashString(h, `${l.color.r},${l.color.g},${l.color.b}`)
    case 'adjustment':
      return hashString(h, JSON.stringify(l.adjustment))
  }
}

// Pixels are hashed from a copy at most this size: reading whole layers back from the GPU takes
// seconds on a template, and a moved, hidden or painted-over part still changes the hash.
const HASH_MAX = 256
let scratch: HTMLCanvasElement | null = null

/** A mask's colour channels are not part of it (a PSD round trip turns white masks black): pass alphaOnly. */
export function pixelsHash(c: HTMLCanvasElement, h: number, max = HASH_MAX, alphaOnly = false): number {
  if (c.width < 1 || c.height < 1) return h
  const k = Math.min(1, max / Math.max(c.width, c.height))
  const w = Math.max(1, Math.round(c.width * k))
  const hh = Math.max(1, Math.round(c.height * k))
  if (!scratch) scratch = createCanvas(1, 1)
  scratch.width = w
  scratch.height = hh
  const g = ctx2d(scratch)
  g.imageSmoothingEnabled = true
  g.imageSmoothingQuality = 'high'
  g.drawImage(c, 0, 0, w, hh)
  const px = g.getImageData(0, 0, w, hh).data
  if (alphaOnly) {
    for (let i = 3; i < px.length; i += 4) h = fnv(h, px[i])
    return h
  }
  const d = new Uint32Array(px.buffer)
  for (let i = 0; i < d.length; i++) h = fnv(h, d[i])
  return h
}

export function markOf(layer: Layer): TemplateMark {
  return { v: layer.visible, h: layerHash(layer, 2166136261).toString(36) }
}

export function markTemplate(doc: LiveryDocument): TemplateMarks {
  const marks: TemplateMarks = {}
  for (const { path, layer } of templateParts(doc)) marks[path] = markOf(layer)
  return marks
}

/** Template parts that differ from when the template was opened. */
export function checkTemplate(doc: LiveryDocument, marks: TemplateMarks): TemplateIssue[] {
  // Every layer, as files from earlier builds can mark a part's children by their own paths.
  const now = new Map(layerPaths(doc, false).map((p) => [p.path, p.layer]))
  const issues: TemplateIssue[] = []
  for (const [path, m] of Object.entries(marks)) {
    const l = now.get(path)
    const name = path.split(' / ').pop()!.replace(/ #\d+$/, '')
    if (!l) issues.push({ name, what: 'missing' })
    else if (m.v && !l.visible) issues.push({ name, what: 'hidden' })
    else if (layerHash(l, 2166136261).toString(36) !== m.h && layerHash(l, 2166136261, true).toString(36) !== m.h) issues.push({ name, what: 'changed' })
  }
  return issues
}

/** Locks the template parts (the first time a template opens here) and returns their marks. */
export function guardTemplate(doc: LiveryDocument): TemplateMarks {
  for (const { layer } of templateParts(doc)) layer.locked = true
  return markTemplate(doc)
}
