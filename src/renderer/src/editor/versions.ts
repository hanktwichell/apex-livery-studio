import type { Game, LiveryDocument } from '../doc/document'
import { createCanvas, ctx2d, layerRev } from '../doc/document'
import type { GroupLayer, Layer } from '../doc/types'
import { baseName, dirName, joinPath } from '../io/files'
import { hashString, pixelsHash } from './templateGuard'

// Named versions of a file: each one a copy of the PSD, its flat livery and material map as PNGs,
// a thumbnail, and a fingerprint of every layer, kept in a "<name> versions" folder beside the
// file. The fingerprints say which layers were added, removed, moved, changed or hidden between
// two versions without opening either PSD.

/** One layer as it was when a version was saved. */
export interface LayerMark {
  /** Kind: pixel, group, fill, adjustment. */
  k: string
  v: boolean
  o: number
  b: string
  /** Position and size (pixel layers). */
  p?: string
  /** Pixels, colour or settings; for a group, its children's. */
  h: string
  /** Mask. */
  m?: string
  /** The words of a text layer. */
  t?: string
}

export type LayerMarks = Record<string, LayerMark>

export interface VersionEntry {
  n: number
  label: string
  note: string
  /** ISO time. */
  date: string
  psd: string
  livery: string
  region?: string
  thumb: string
  width: number
  height: number
  game: Game
  layers: LayerMarks
}

interface VersionIndex {
  app: 'lmu-paint-booth'
  v: 1
  versions: VersionEntry[]
}

export const INDEX_FILE = 'versions.json'

export function versionsFolder(docPath: string): string {
  return joinPath(dirName(docPath), `${baseName(docPath)} versions`)
}

/** A label as part of a file name: no characters Windows or macOS refuse. */
export function safeLabel(label: string): string {
  const s = label
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '')
  return s.slice(0, 60) || 'version'
}

export function versionStem(n: number, label: string): string {
  return `${String(n).padStart(3, '0')} ${safeLabel(label)}`
}

function isEntry(e: unknown): e is VersionEntry {
  const x = e as VersionEntry
  return !!x && typeof x.n === 'number' && typeof x.label === 'string' && typeof x.psd === 'string' && typeof x.livery === 'string'
}

export async function readVersions(folder: string): Promise<VersionEntry[]> {
  const path = joinPath(folder, INDEX_FILE)
  if (!(await window.api.exists(path))) return []
  try {
    const f = await window.api.readFile(path)
    const idx = JSON.parse(new TextDecoder().decode(f.data)) as VersionIndex
    return (Array.isArray(idx.versions) ? idx.versions : []).filter(isEntry).map((e) => ({ ...e, note: e.note ?? '', layers: e.layers ?? {} }))
  } catch {
    return []
  }
}

export async function writeVersions(folder: string, versions: VersionEntry[]): Promise<void> {
  const idx: VersionIndex = { app: 'lmu-paint-booth', v: 1, versions }
  await window.api.writeFile(joinPath(folder, INDEX_FILE), new TextEncoder().encode(JSON.stringify(idx, null, 1)))
}

// ---------------------------------------------------------------- layer fingerprints

// Pixels are hashed from a copy at most this size (see templateGuard); a layer's hash is kept
// until its pixels change, so comparing against the open file is quick after the first time.
const MARK_MAX = 512
const hashCache = new WeakMap<Layer, { rev: number; canvas: HTMLCanvasElement | null; mask?: HTMLCanvasElement; key: string; h: string; m?: string }>()

function leafHashes(l: Layer): { h: string; m?: string } {
  const rev = layerRev(l)
  const canvas = l.kind === 'pixel' ? l.canvas : null
  // Settings that change without a pixel edit (fill colour, adjustment, mask placement).
  const key = `${l.kind === 'fill' ? `${l.color.r},${l.color.g},${l.color.b}` : l.kind === 'adjustment' ? JSON.stringify(l.adjustment) : ''}|${l.effects ? JSON.stringify(l.effects) : ''}|${l.mask ? `${l.mask.x},${l.mask.y},${l.mask.defaultColor},${l.mask.disabled ? 1 : 0}` : ''}`
  const hit = hashCache.get(l)
  if (hit && hit.rev === rev && hit.canvas === canvas && hit.mask === l.mask?.canvas && hit.key === key) return { h: hit.h, m: hit.m }
  let m: string | undefined
  if (l.mask) {
    let mh = hashString(2166136261, `${l.mask.x},${l.mask.y},${l.mask.canvas.width},${l.mask.canvas.height},${l.mask.defaultColor},${l.mask.disabled ? 1 : 0}`)
    mh = pixelsHash(l.mask.canvas, mh, MARK_MAX, true)
    m = mh.toString(36)
  }
  let h = hashString(2166136261, `${l.kind}|${l.effects ? JSON.stringify(l.effects) : ''}`)
  switch (l.kind) {
    case 'pixel':
      h = pixelsHash(l.canvas, hashString(h, `${l.canvas.width},${l.canvas.height}`), MARK_MAX)
      break
    case 'fill':
      h = hashString(h, `${l.color.r},${l.color.g},${l.color.b}`)
      break
    case 'adjustment':
      h = hashString(h, JSON.stringify(l.adjustment))
      break
    case 'group':
      break
  }
  hashCache.set(l, { rev, canvas, mask: l.mask?.canvas, key, h: h.toString(36), m })
  return { h: h.toString(36), m }
}

/** Every layer by path ("Group / Layer", with " #2" for a repeated name), top of the stack first. */
export function layerMarks(doc: LiveryDocument): LayerMarks {
  const out: LayerMarks = {}
  const visit = (g: GroupLayer, pre: string): string => {
    const seen = new Map<string, number>()
    let groupHash = 2166136261
    for (const l of [...g.children].reverse()) {
      const base = pre ? `${pre} / ${l.name}` : l.name
      const n = (seen.get(base) ?? 0) + 1
      seen.set(base, n)
      const path = n > 1 ? `${base} #${n}` : base
      const mark: LayerMark = { k: l.kind, v: l.visible, o: Math.round(l.opacity * 100), b: l.blendMode, h: '' }
      out[path] = mark
      if (l.kind === 'group') {
        const { m } = leafHashes(l)
        mark.h = visit(l, path)
        if (m) mark.m = m
      } else {
        const { h, m } = leafHashes(l)
        mark.h = h
        if (m) mark.m = m
        if (l.kind === 'pixel') {
          mark.p = `${l.x},${l.y},${l.canvas.width},${l.canvas.height}`
          if (l.textData) mark.t = l.textData.text
        }
      }
      groupHash = hashString(groupHash, `${l.name}|${mark.k}|${mark.v ? 1 : 0}|${mark.o}|${mark.b}|${mark.p ?? ''}|${mark.h}|${mark.m ?? ''}`)
    }
    return groupHash.toString(36)
  }
  visit(doc.root, '')
  return out
}

export type ChangeWhat = 'added' | 'removed' | 'renamed' | 'hidden' | 'shown' | 'moved' | 'changed' | 'text' | 'opacity' | 'blend' | 'mask'

export interface LayerChange {
  path: string
  what: ChangeWhat
  from?: string
  to?: string
}

const under = (path: string, group: string): boolean => path.startsWith(group + ' / ')

/** What changed from a to b, in b's layer order, removed layers last. */
export function diffLayers(a: LayerMarks, b: LayerMarks): LayerChange[] {
  const out: LayerChange[] = []
  const added = Object.keys(b).filter((p) => !(p in a))
  const removed = Object.keys(a).filter((p) => !(p in b))
  // A layer or group that was only renamed keeps its pixels, position and contents. A text
  // layer is named by its words, so a new text in the same group is the same layer.
  const renamedTo = new Map<string, string>()
  const used = new Set<string>()
  for (const p of added) {
    const m = b[p]
    const from = removed.find((r) => !used.has(r) && a[r].k === m.k && a[r].h === m.h && a[r].p === m.p && parentOf(r) === parentOf(p))
    if (from) {
      renamedTo.set(p, from)
      used.add(from)
    }
  }
  for (const p of added) {
    const m = b[p]
    if (renamedTo.has(p) || m.t === undefined) continue
    const from = removed.find((r) => !used.has(r) && a[r].t !== undefined && parentOf(r) === parentOf(p))
    if (from) {
      renamedTo.set(p, from)
      used.add(from)
    }
  }
  const skipAdded: string[] = []
  const skipRemoved: string[] = []
  for (const p of Object.keys(b)) {
    if (skipAdded.some((g) => under(p, g))) continue
    const mb = b[p]
    const ma = a[p] ?? (renamedTo.has(p) ? a[renamedTo.get(p)!] : undefined)
    if (!ma) {
      out.push({ path: p, what: 'added' })
      if (mb.k === 'group') skipAdded.push(p)
      continue
    }
    const textRename = renamedTo.has(p) && ma.t !== undefined && mb.t !== undefined && ma.t !== mb.t && renamedTo.get(p)!.split(' / ').pop() === ma.t
    if (renamedTo.has(p) && !textRename) {
      const from = renamedTo.get(p)!
      out.push({ path: p, what: 'renamed', from: from.split(' / ').pop() })
      if (mb.k === 'group') {
        // The children came along under the new name, unchanged (the group's hash matched).
        skipAdded.push(p)
        skipRemoved.push(from)
      }
    }
    if (ma.v !== mb.v) out.push({ path: p, what: mb.v ? 'shown' : 'hidden' })
    if (ma.o !== mb.o) out.push({ path: p, what: 'opacity', from: `${ma.o}%`, to: `${mb.o}%` })
    if (ma.b !== mb.b) out.push({ path: p, what: 'blend', from: ma.b, to: mb.b })
    if ((ma.m ?? '') !== (mb.m ?? '')) out.push({ path: p, what: 'mask' })
    if (mb.k === 'group') continue
    if (ma.t !== undefined && mb.t !== undefined && ma.t !== mb.t) out.push({ path: p, what: 'text', from: ma.t, to: mb.t })
    else if (ma.h !== mb.h || ma.k !== mb.k) out.push({ path: p, what: 'changed' })
    else if (ma.p !== mb.p) out.push({ path: p, what: 'moved' })
  }
  for (const p of removed) {
    if (used.has(p) || skipRemoved.some((g) => p === g || under(p, g))) continue
    if (out.some((c) => c.what === 'removed' && under(p, c.path))) continue
    out.push({ path: p, what: 'removed' })
  }
  return out
}

function parentOf(path: string): string {
  const i = path.lastIndexOf(' / ')
  return i < 0 ? '' : path.slice(0, i)
}

const WHAT_TEXT: Record<ChangeWhat, string> = {
  added: 'Added',
  removed: 'Removed',
  renamed: 'Renamed',
  hidden: 'Hidden',
  shown: 'Shown',
  moved: 'Moved',
  changed: 'Edited',
  text: 'Text',
  opacity: 'Opacity',
  blend: 'Blend mode',
  mask: 'Mask edited'
}

export function changeText(c: LayerChange): string {
  const what = WHAT_TEXT[c.what]
  if (c.what === 'renamed') return `${what} (was ${c.from})`
  if (c.from !== undefined && c.to !== undefined) return `${what}: ${c.from} to ${c.to}`
  return what
}

// ---------------------------------------------------------------- pixel difference

export interface PixelDiff {
  /** B in grey with the changed pixels marked. */
  image: HTMLCanvasElement
  changed: number
  total: number
}

export const DIFF_COLOR = [255, 43, 214]

/**
 * Pixels that differ between two images of the same size. Changes too small to see when the
 * image is fitted to the window are also marked by a tinted cell around them.
 */
export function pixelDiff(a: HTMLCanvasElement, b: HTMLCanvasElement): PixelDiff {
  const w = b.width
  const h = b.height
  const A = ctx2d(a.width === w && a.height === h ? a : scaleTo(a, w, h), true).getImageData(0, 0, w, h).data
  const B = ctx2d(b, true).getImageData(0, 0, w, h).data
  const out = createCanvas(w, h)
  const g = ctx2d(out)
  const img = g.createImageData(w, h)
  const O = img.data
  const cell = Math.max(8, Math.round(Math.max(w, h) / 96))
  const cw = Math.ceil(w / cell)
  const cells = new Uint8Array(cw * Math.ceil(h / cell))
  let changed = 0
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i += 4) {
      const aa = A[i + 3]
      const ba = B[i + 3]
      // Colour under full transparency is not part of the image; PNG and canvas round trips
      // can move semi-transparent colours by a step.
      const d = aa === 0 && ba === 0 ? 0 : Math.max(Math.abs(A[i] - B[i]), Math.abs(A[i + 1] - B[i + 1]), Math.abs(A[i + 2] - B[i + 2]), Math.abs(aa - ba))
      if (d > 2) {
        changed++
        cells[((y / cell) | 0) * cw + ((x / cell) | 0)] = 1
        O[i] = DIFF_COLOR[0]
        O[i + 1] = DIFF_COLOR[1]
        O[i + 2] = DIFF_COLOR[2]
      } else {
        const l = ((B[i] * 77 + B[i + 1] * 150 + B[i + 2] * 29) >> 8) * (ba / 255)
        O[i] = O[i + 1] = O[i + 2] = 24 + l * 0.42
      }
      O[i + 3] = 255
    }
  }
  g.putImageData(img, 0, 0)
  g.fillStyle = `rgba(${DIFF_COLOR.join(',')},0.28)`
  for (let i = 0; i < cells.length; i++) {
    if (!cells[i]) continue
    const x = (i % cw) * cell
    const y = Math.floor(i / cw) * cell
    g.fillRect(x, y, cell, cell)
  }
  return { image: out, changed, total: w * h }
}

export function scaleTo(c: HTMLCanvasElement, w: number, h: number): HTMLCanvasElement {
  if (c.width === w && c.height === h) return c
  const o = createCanvas(w, h)
  const g = ctx2d(o)
  g.imageSmoothingQuality = 'high'
  g.drawImage(c, 0, 0, w, h)
  return o
}
