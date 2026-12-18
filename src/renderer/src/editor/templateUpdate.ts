import { createCanvas, ctx2d, type LiveryDocument } from '../doc/document'
import { PixelKind, type Transfer } from './uvTransfer'
import type { GroupLayer, Layer } from '../doc/types'
import { isTemplatePart } from './templateGuard'

// Moving a livery onto a newer version of its template. The template's own layers (wire, export
// mask, number plates, stickers, Levels, carbon) are swapped for the new template's; the paint
// stays. When the new template's UV layout has parts in other places, the paint on each part
// that kept its shape moves with it.

// ---------------------------------------------------------------- template layers

export type RowStatus = 'same' | 'changed' | 'new' | 'removed'

export interface UpdateRow {
  key: string
  name: string
  status: RowStatus
  /** Take the new template's layer (or drop the old one when it is gone). */
  use: boolean
  /** One of the template's protected parts, the wire or the export mask. */
  part: boolean
  mine?: Layer
  theirs?: Layer
}

/** A layer that belongs to the template rather than the design. */
export function isTemplateItem(l: Layer): boolean {
  return l.role === 'guide' || l.role === 'exportMask' || isTemplatePart(l.name)
}

const norm = (s: string): string => s.trim().toLowerCase().replace(/\s+/g, ' ')

/** Pairs the open file's top-level layers with the new template's. */
export function planRows(doc: LiveryDocument, tpl: LiveryDocument): UpdateRow[] {
  const mine = doc.root.children
  const theirs = tpl.root.children
  const taken = new Set<Layer>()
  const pairOf = new Map<Layer, Layer>()
  // The same role first (a wire renamed from "Layer 0" to "Wire" is still the wire), then the name.
  for (const t of theirs) {
    if (!t.role) continue
    const m = mine.find((l) => !taken.has(l) && l.role === t.role)
    if (m) {
      taken.add(m)
      pairOf.set(t, m)
    }
  }
  for (const t of theirs) {
    if (pairOf.has(t)) continue
    const m = mine.find((l) => !taken.has(l) && !l.role && norm(l.name) === norm(t.name))
    if (m) {
      taken.add(m)
      pairOf.set(t, m)
    }
  }
  const pairs: [Layer, Layer][] = []
  for (const [t, m] of pairOf) pairs.push([m, t])
  const pairsSame = sameLayers(pairs)
  const rows: UpdateRow[] = []
  for (const t of [...theirs].reverse()) {
    const m = pairOf.get(t)
    const part = isTemplateItem(t) || (!!m && isTemplateItem(m))
    if (!m) {
      const material = t.role === 'region' || t.role === 'spec'
      rows.push({ key: `t${t.id}`, name: t.name, status: 'new', use: !material || !mine.some((l) => l.role === t.role), part, theirs: t })
      continue
    }
    const same = pairsSame[pairs.findIndex((p) => p[0] === m && p[1] === t)]
    rows.push({ key: `t${t.id}`, name: t.name === m.name ? t.name : `${m.name} → ${t.name}`, status: same ? 'same' : 'changed', use: !same && part, part, mine: m, theirs: t })
  }
  for (const m of [...mine].reverse()) {
    if (taken.has(m) || !isTemplateItem(m)) continue
    rows.push({ key: `m${m.id}`, name: m.name, status: 'removed', use: true, part: true, mine: m })
  }
  return rows
}

/** A layer's settings, positions and sizes, children included, without its pixels. */
function layerMeta(l: Layer): string {
  const m = l.mask ? `m${l.mask.x},${l.mask.y},${l.mask.canvas.width},${l.mask.canvas.height},${l.mask.defaultColor},${l.mask.disabled ? 1 : 0}` : ''
  const head = `${l.kind}|${l.visible ? 1 : 0}|${l.opacity.toFixed(3)}|${l.blendMode}|${l.clipping ? 1 : 0}|${m}`
  switch (l.kind) {
    case 'pixel':
      return `${head}|${l.x},${l.y},${l.canvas.width},${l.canvas.height}`
    case 'group':
      return `${head}[${l.children.map(layerMeta).join(';')}]`
    case 'fill':
      return `${head}|${l.color.r},${l.color.g},${l.color.b}`
    case 'adjustment':
      return `${head}|${JSON.stringify(l.adjustment)}`
  }
}

/** The pixels a layer draws from: its own and its mask's, children included. */
function layerPixels(l: Layer, out: { c: HTMLCanvasElement; mask: boolean }[] = []): { c: HTMLCanvasElement; mask: boolean }[] {
  if (l.mask) out.push({ c: l.mask.canvas, mask: true })
  if (l.kind === 'pixel') out.push({ c: l.canvas, mask: false })
  if (l.kind === 'group') for (const c of l.children) layerPixels(c, out)
  return out
}

/** Pixels are compared at this size: whole parts redrawn or moved show, a stray pixel may not. */
const CELL = 128

/**
 * Whether each pair of layers is the same. Pixels are compared from copies drawn into one sheet
 * read back once: reading each layer back on its own takes seconds on a template.
 */
export function sameLayers(pairs: [Layer, Layer][]): boolean[] {
  const out = pairs.map(([a, b]) => layerMeta(a) === layerMeta(b))
  const cells: { i: number; a: HTMLCanvasElement; b: HTMLCanvasElement; mask: boolean }[] = []
  pairs.forEach(([a, b], i) => {
    if (!out[i]) return
    const pa = layerPixels(a)
    const pb = layerPixels(b)
    pa.forEach((p, k) => {
      if (p.c !== pb[k].c && p.c.width > 0 && p.c.height > 0) cells.push({ i, a: p.c, b: pb[k].c, mask: p.mask })
    })
  })
  if (!cells.length) return out
  const cols = Math.max(1, Math.min(cells.length * 2, Math.floor(4096 / CELL)))
  const rows = Math.ceil((cells.length * 2) / cols)
  const sheet = createCanvas(cols * CELL, rows * CELL)
  const g = ctx2d(sheet)
  g.imageSmoothingEnabled = true
  g.imageSmoothingQuality = 'high'
  const at = (n: number): [number, number] => [(n % cols) * CELL, Math.floor(n / cols) * CELL]
  cells.forEach((c, k) => {
    for (const [n, src] of [[k * 2, c.a], [k * 2 + 1, c.b]] as const) {
      const s = Math.min(1, CELL / Math.max(src.width, src.height))
      const [x, y] = at(n)
      g.drawImage(src, x, y, Math.max(1, Math.round(src.width * s)), Math.max(1, Math.round(src.height * s)))
    }
  })
  const px = g.getImageData(0, 0, sheet.width, sheet.height).data
  const W = sheet.width
  cells.forEach((c, k) => {
    if (!out[c.i]) return
    const [ax, ay] = at(k * 2)
    const [bx, by] = at(k * 2 + 1)
    // A mask's color channels are not part of it (a PSD round trip turns white masks black).
    const from = c.mask ? 3 : 0
    for (let y = 0; y < CELL && out[c.i]; y++) {
      let i = ((ay + y) * W + ax) * 4
      let j = ((by + y) * W + bx) * 4
      for (let x = 0; x < CELL; x++, i += 4, j += 4) {
        let ch = from
        for (; ch < 4; ch++) if (px[i + ch] !== px[j + ch]) break
        if (ch < 4) {
          out[c.i] = false
          break
        }
      }
    }
  })
  return out
}

/** Swaps the rows in use into the file. Returns the layers that came from the new template. */
export function applyRows(doc: LiveryDocument, tpl: LiveryDocument, rows: UpdateRow[]): Layer[] {
  const root = doc.root
  const added: Layer[] = []
  const order = tpl.root.children
  // Where each of the new template's layers sits in the file once updated.
  const placed = new Map<Layer, Layer>()
  for (const r of rows) if (r.mine && r.theirs) placed.set(r.theirs, r.mine)
  for (const r of rows) {
    if (!r.use) continue
    if (r.status === 'removed' && r.mine) {
      const i = root.children.indexOf(r.mine)
      if (i >= 0) root.children.splice(i, 1)
    } else if (r.status === 'changed' && r.mine && r.theirs) {
      const i = root.children.indexOf(r.mine)
      if (i < 0) continue
      const t = r.theirs
      // A guide's or mask's visibility is how the painter likes to work: keep it.
      if (t.role === 'guide' || t.role === 'exportMask') t.visible = r.mine.visible
      root.children[i] = t
      placed.set(t, t)
      added.push(t)
    }
  }
  for (const r of rows) {
    if (!r.use || r.status !== 'new' || !r.theirs) continue
    const t = r.theirs
    const k = order.indexOf(t)
    const below = (): number => {
      for (let j = k - 1; j >= 0; j--) {
        const p = placed.get(order[j])
        const i = p ? root.children.indexOf(p) : -1
        if (i >= 0) return i + 1
      }
      return -1
    }
    const above = (): number => {
      for (let j = k + 1; j < order.length; j++) {
        const p = placed.get(order[j])
        const i = p ? root.children.indexOf(p) : -1
        if (i >= 0) return i
      }
      return -1
    }
    // A template part goes under the next template layer above it, so it stays over the paint;
    // anything else over the next one below it, so a new base stays under the paint.
    let at = r.part ? above() : below()
    // A new base with nothing of the template under it (a new Background fill) goes to the bottom.
    if (at < 0 && !r.part) at = 0
    if (at < 0) at = below()
    if (at < 0) at = root.children.length
    root.children.splice(at, 0, t)
    placed.set(t, t)
    added.push(t)
  }
  return added
}

// ---------------------------------------------------------------- UV islands

/** The template's UV islands: where its export mask leaves the texture open. Null without one. */
export function islandMaskOf(doc: LiveryDocument): HTMLCanvasElement | null {
  for (const { layer } of doc.walk()) {
    if (layer.role !== 'exportMask') continue
    const c = createCanvas(doc.width, doc.height)
    const g = ctx2d(c)
    if (layer.mask) {
      // The mask shows the gray cover outside the UVs: the islands are where it is clear.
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
  return null
}

export interface Island {
  id: number
  x0: number
  y0: number
  /** Inclusive. */
  x1: number
  y1: number
  area: number
}

export interface Islands {
  w: number
  h: number
  /** Per pixel: the island's id, minus the id of the island within BLEED pixels, or 0. */
  lab: Int32Array
  list: Island[]
}

/** Paint this far outside a part moves with it: the bleed painters leave around each part. */
const BLEED = 8
/** Smaller specks are left where they are. */
const MIN_AREA = 40

export function findIslands(mask: HTMLCanvasElement): Islands {
  const w = mask.width
  const h = mask.height
  const px = ctx2d(mask, true).getImageData(0, 0, w, h).data
  const lab = new Int32Array(w * h)
  const parent: number[] = [0]
  const find = (a: number): number => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]]
      a = parent[a]
    }
    return a
  }
  const union = (a: number, b: number): number => {
    a = find(a)
    b = find(b)
    if (a === b) return a
    if (a < b) {
      parent[b] = a
      return a
    }
    parent[a] = b
    return b
  }
  // Two passes, 8-connected.
  for (let y = 0; y < h; y++) {
    const row = y * w
    for (let x = 0; x < w; x++) {
      const i = row + x
      if (px[i * 4 + 3] < 128) continue
      let l = 0
      const nb = (j: number): void => {
        const v = lab[j]
        if (v) l = l ? union(l, v) : v
      }
      if (x > 0) nb(i - 1)
      if (y > 0) {
        if (x > 0) nb(i - w - 1)
        nb(i - w)
        if (x < w - 1) nb(i - w + 1)
      }
      if (!l) {
        l = parent.length
        parent.push(l)
      }
      lab[i] = l
    }
  }
  const remap = new Int32Array(parent.length)
  const list: Island[] = []
  for (let i = 0; i < lab.length; i++) {
    const v = lab[i]
    if (!v) continue
    const r = find(v)
    let id = remap[r]
    const x = i % w
    const y = (i - x) / w
    if (!id) {
      id = remap[r] = list.length + 1
      list.push({ id, x0: x, y0: y, x1: x, y1: y, area: 0 })
    }
    const s = list[id - 1]
    s.area++
    if (x < s.x0) s.x0 = x
    if (x > s.x1) s.x1 = x
    if (y > s.y1) s.y1 = y
    lab[i] = id
  }
  // The bleed around each island, ring by ring.
  let front: number[] = []
  for (let i = 0; i < lab.length; i++) {
    if (lab[i] <= 0) continue
    const x = i % w
    if ((x > 0 && !lab[i - 1]) || (x < w - 1 && !lab[i + 1]) || (i >= w && !lab[i - w]) || (i + w < lab.length && !lab[i + w])) front.push(i)
  }
  for (let ring = 0; ring < BLEED && front.length; ring++) {
    const next: number[] = []
    for (const i of front) {
      const id = Math.abs(lab[i])
      const x = i % w
      const grow = (j: number): void => {
        if (lab[j] === 0) {
          lab[j] = -id
          next.push(j)
        }
      }
      if (x > 0) grow(i - 1)
      if (x < w - 1) grow(i + 1)
      if (i >= w) grow(i - w)
      if (i + w < lab.length) grow(i + w)
    }
    front = next
  }
  return { w, h, lab, list }
}

export interface IslandMatch {
  /** Old island (0 for one only in the new layout). */
  a: number
  /** New island (0 for one the new layout no longer has). */
  b: number
  dx: number
  dy: number
  status: 'same' | 'moved' | 'changed' | 'new'
}

export interface LayoutDiff {
  old: Islands
  next: Islands
  matches: IslandMatch[]
  moved: number
  changed: number
  added: number
  /** Offset of each new island's paint, by new island id; null where nothing moves. */
  offsets: ({ dx: number; dy: number } | null)[]
  /** Old islands whose paint moves away, by old island id. */
  leaving: boolean[]
}

/** Share of the two islands that overlaps when the old one is moved by (dx, dy). */
function overlap(A: Islands, a: Island, B: Islands, b: Island, dx: number, dy: number): number {
  let inter = 0
  const w = A.w
  for (let y = a.y0; y <= a.y1; y++) {
    const ny = y + dy
    if (ny < 0 || ny >= B.h) continue
    for (let x = a.x0; x <= a.x1; x++) {
      if (A.lab[y * w + x] !== a.id) continue
      const nx = x + dx
      if (nx >= 0 && nx < B.w && B.lab[ny * B.w + nx] === b.id) inter++
    }
  }
  return inter / (a.area + b.area - inter)
}

/** Share of each island's pixels that lies on the other layout's islands. */
function coverage(X: Islands, Y: Islands): Float32Array {
  const n = new Float32Array(X.list.length + 1)
  const x = X.lab
  const y = Y.lab
  for (let i = 0; i < x.length; i++) if (x[i] > 0 && y[i] > 0) n[x[i]]++
  for (const s of X.list) n[s.id] /= s.area
  return n
}

/** Parts on the old layout's parts count as staying. */
const STAYS = 0.85

/**
 * The two layouts compared part by part. A new part mostly on the old parts stays; one that is
 * off them and has the shape of an old part that left its place has moved; any other is new, or
 * changed where it partly covers old parts. Edges redrawn a little differently, and parts that
 * now touch or no longer touch, count as staying.
 */
export function compareLayouts(oldMask: HTMLCanvasElement, newMask: HTMLCanvasElement): LayoutDiff {
  const A = findIslands(oldMask)
  const B = findIslands(newMask)
  const covA = coverage(A, B)
  const covB = coverage(B, A)
  const goneA = A.list.filter((a) => a.area >= MIN_AREA && covA[a.id] < STAYS)
  const offB = B.list.filter((b) => b.area >= MIN_AREA && covB[b.id] < STAYS)
  const cands: { a: Island; b: Island; dx: number; dy: number; iou: number }[] = []
  for (const a of goneA) {
    const aw = a.x1 - a.x0
    const ah = a.y1 - a.y0
    const tol = (v: number): number => Math.max(6, v * 0.05)
    for (const b of offB) {
      const r = b.area / a.area
      if (r < 0.85 || r > 1.18) continue
      if (Math.abs(b.x1 - b.x0 - aw) > tol(aw) || Math.abs(b.y1 - b.y0 - ah) > tol(ah)) continue
      const cx = Math.round((b.x0 + b.x1 - a.x0 - a.x1) / 2)
      const cy = Math.round((b.y0 + b.y1 - a.y0 - a.y1) / 2)
      let best = { dx: cx, dy: cy, iou: overlap(A, a, B, b, cx, cy) }
      // A few pixels either way where the edges were drawn a little differently.
      for (let step = 2; step >= 1; step--) {
        const c = best
        for (let oy = -step; oy <= step; oy += step)
          for (let ox = -step; ox <= step; ox += step) {
            if (!ox && !oy) continue
            const v = overlap(A, a, B, b, c.dx + ox, c.dy + oy)
            if (v > best.iou) best = { dx: c.dx + ox, dy: c.dy + oy, iou: v }
          }
      }
      if (best.iou >= 0.8) cands.push({ a, b, ...best })
    }
  }
  // Best fits first.
  cands.sort((p, q) => q.iou - p.iou)
  const usedA = new Set<number>()
  const usedB = new Set<number>()
  const matches: IslandMatch[] = []
  for (const c of cands) {
    if (usedA.has(c.a.id) || usedB.has(c.b.id)) continue
    usedA.add(c.a.id)
    usedB.add(c.b.id)
    matches.push({ a: c.a.id, b: c.b.id, dx: c.dx, dy: c.dy, status: 'moved' })
  }
  for (const b of B.list) {
    if (b.area < MIN_AREA || usedB.has(b.id)) continue
    const c = covB[b.id]
    matches.push({ a: 0, b: b.id, dx: 0, dy: 0, status: c >= STAYS ? 'same' : c > 0.1 ? 'changed' : 'new' })
  }
  // Old parts that went and came back nowhere: drawn as changed on the old layout.
  for (const a of goneA) if (!usedA.has(a.id) && covA[a.id] <= 0.1) matches.push({ a: a.id, b: 0, dx: 0, dy: 0, status: 'changed' })
  const offsets: ({ dx: number; dy: number } | null)[] = new Array(B.list.length + 1).fill(null)
  const leaving: boolean[] = new Array(A.list.length + 1).fill(false)
  for (const m of matches) {
    if (m.status !== 'moved') continue
    offsets[m.b] = { dx: m.dx, dy: m.dy }
    leaving[m.a] = true
  }
  const count = (s: IslandMatch['status']): number => matches.filter((m) => m.status === s).length
  return { old: A, next: B, matches, moved: count('moved'), changed: count('changed'), added: count('new'), offsets, leaving }
}

/** Where each pixel of the updated layer comes from: an index, KEEP or CLEAR. */
export const KEEP = -2
export const CLEAR = -1

export function remapTable(d: LayoutDiff): Int32Array {
  const { w, h } = d.next
  const A = d.old.lab
  const B = d.next.lab
  const from = new Int32Array(w * h).fill(KEEP)
  for (let i = 0; i < from.length; i++) {
    const nb = B[i]
    const o = nb ? d.offsets[Math.abs(nb)] : null
    // A pixel inside a new part wins over the bleed of a neighbor.
    if (o && !(nb < 0 && A[i] > 0 && !d.leaving[A[i]])) {
      const x = (i % w) - o.dx
      const y = Math.floor(i / w) - o.dy
      from[i] = x >= 0 && y >= 0 && x < w && y < h ? y * w + x : CLEAR
      continue
    }
    const oa = A[i]
    // Paint left behind by a part that moved away, unless a part that stayed is here.
    if (oa && d.leaving[Math.abs(oa)] && !(nb > 0 && !d.offsets[nb] && oa < 0)) from[i] = CLEAR
  }
  return from
}

/** The box of pixels the table changes, or null when it changes none. */
export function remapBounds(from: Int32Array, w: number): { x: number; y: number; w: number; h: number } | null {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -1
  let y1 = -1
  for (let i = 0; i < from.length; i++) {
    if (from[i] === KEEP || from[i] === i) continue
    const x = i % w
    const y = (i - x) / w
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (y < y0) y0 = y
    if (y > y1) y1 = y
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
}

/** A full-size copy of a layer's pixels with each part's paint moved to its new place. */
export function remapPixels(src: HTMLCanvasElement, sx: number, sy: number, from: Int32Array, w: number, h: number): HTMLCanvasElement {
  const full = createCanvas(w, h)
  const g = ctx2d(full, true)
  g.drawImage(src, sx, sy)
  const img = g.getImageData(0, 0, w, h)
  const a = new Uint32Array(img.data.buffer)
  const b = new Uint32Array(a)
  for (let i = 0; i < a.length; i++) {
    const f = from[i]
    if (f === KEEP) continue
    a[i] = f === CLEAR ? 0 : b[f]
  }
  g.putImageData(img, 0, 0)
  return full
}

/** How far the part under (x, y) moves, or null where nothing moves. */
export function offsetAt(d: LayoutDiff, x: number, y: number): { dx: number; dy: number } | null {
  const { w, h } = d.old
  const xi = Math.round(x)
  const yi = Math.round(y)
  if (xi < 0 || yi < 0 || xi >= w || yi >= h) return null
  const a = Math.abs(d.old.lab[yi * w + xi])
  if (!a || !d.leaving[a]) return null
  const m = d.matches.find((k) => k.a === a && k.status === 'moved')
  return m ? { dx: m.dx, dy: m.dy } : null
}

// ---------------------------------------------------------------- preview

const STATUS_COLOURS: Record<IslandMatch['status'], [number, number, number] | null> = {
  same: null,
  moved: [70, 200, 110],
  changed: [240, 150, 40],
  new: [70, 150, 240]
}

/** The livery dimmed, with the new layout's parts colored: moved, changed shape, new. */
export function partsPreview(d: LayoutDiff, livery: HTMLCanvasElement, size: number): HTMLCanvasElement {
  const { w, h } = d.next
  const k = Math.min(1, size / Math.max(w, h))
  const pw = Math.max(1, Math.round(w * k))
  const ph = Math.max(1, Math.round(h * k))
  const out = createCanvas(pw, ph)
  const g = ctx2d(out, true)
  g.fillStyle = '#1b1c1f'
  g.fillRect(0, 0, pw, ph)
  g.globalAlpha = 0.45
  g.drawImage(livery, 0, 0, pw, ph)
  g.globalAlpha = 1
  const img = g.getImageData(0, 0, pw, ph)
  const px = img.data
  const colOld = new Array<[number, number, number] | null>(d.old.list.length + 1).fill(null)
  const colNew = new Array<[number, number, number] | null>(d.next.list.length + 1).fill(null)
  for (const m of d.matches) {
    if (m.b) colNew[m.b] = STATUS_COLOURS[m.status]
    else if (m.a) colOld[m.a] = STATUS_COLOURS.changed
  }
  for (let y = 0; y < ph; y++) {
    const sy = Math.min(h - 1, Math.floor(y / k))
    for (let x = 0; x < pw; x++) {
      const sx = Math.min(w - 1, Math.floor(x / k))
      const nb = d.next.lab[sy * w + sx]
      const oa = d.old.lab[sy * w + sx]
      const c = (nb > 0 ? colNew[nb] : null) ?? (oa > 0 ? colOld[oa] : null)
      if (!c) continue
      const i = (y * pw + x) * 4
      px[i] = (px[i] + c[0] * 2) / 3
      px[i + 1] = (px[i + 1] + c[1] * 2) / 3
      px[i + 2] = (px[i + 2] + c[2] * 2) / 3
    }
  }
  g.putImageData(img, 0, 0)
  // An arrow from each moved part's old place to its new one.
  g.strokeStyle = 'rgba(255,255,255,0.9)'
  g.fillStyle = 'rgba(255,255,255,0.9)'
  g.lineWidth = Math.max(1, pw / 700)
  for (const m of d.matches) {
    if (m.status !== 'moved') continue
    const a = d.old.list[m.a - 1]
    const x0 = ((a.x0 + a.x1) / 2) * k
    const y0 = ((a.y0 + a.y1) / 2) * k
    const x1 = x0 + m.dx * k
    const y1 = y0 + m.dy * k
    g.beginPath()
    g.moveTo(x0, y0)
    g.lineTo(x1, y1)
    g.stroke()
    const t = Math.atan2(y1 - y0, x1 - x0)
    const s = g.lineWidth * 5
    g.beginPath()
    g.moveTo(x1, y1)
    g.lineTo(x1 - s * Math.cos(t - 0.4), y1 - s * Math.sin(t - 0.4))
    g.lineTo(x1 - s * Math.cos(t + 0.4), y1 - s * Math.sin(t + 0.4))
    g.closePath()
    g.fill()
  }
  return out
}

/** All layers under a group, depth first. */
export function layersUnder(g: GroupLayer): Layer[] {
  const out: Layer[] = []
  const visit = (l: Layer): void => {
    out.push(l)
    if (l.kind === 'group') l.children.forEach(visit)
  }
  g.children.forEach(visit)
  return out
}

/**
 * Car Match view: the livery as it lands on the new layout, with the parts whose paint came
 * from another place in green and the parts the old car has nothing for in red.
 */
export function carPartsPreview(t: Transfer, carried: HTMLCanvasElement, size: number): HTMLCanvasElement {
  const { w, h, src, kind, frac } = t
  const F = 1 << frac
  const k = Math.min(1, size / Math.max(w, h))
  const pw = Math.max(1, Math.round(w * k))
  const ph = Math.max(1, Math.round(h * k))
  const out = createCanvas(pw, ph)
  const g = ctx2d(out, true)
  g.fillStyle = '#1b1c1f'
  g.fillRect(0, 0, pw, ph)
  g.globalAlpha = 0.55
  g.drawImage(carried, 0, 0, pw, ph)
  g.globalAlpha = 1
  const img = g.getImageData(0, 0, pw, ph)
  const px = img.data
  for (let y = 0; y < ph; y++) {
    const sy = Math.min(h - 1, Math.floor(y / k))
    for (let x = 0; x < pw; x++) {
      const sx = Math.min(w - 1, Math.floor(x / k))
      const i = sy * w + sx
      const kd = kind[i]
      let c: [number, number, number] | null = null
      if (kd === PixelKind.Unmatched) c = [235, 60, 60]
      else if (kd === PixelKind.Exact || kd === PixelKind.Nearest) {
        const s = src[i]
        const dx = (s & 0xffff) / F - sx
        const dy = (s >>> 16) / F - sy
        if (dx * dx + dy * dy > 2.25) c = STATUS_COLOURS.moved
      }
      if (!c) continue
      const o = (y * pw + x) * 4
      px[o] = (px[o] + c[0]) / 2
      px[o + 1] = (px[o + 1] + c[1]) / 2
      px[o + 2] = (px[o + 2] + c[2]) / 2
    }
  }
  g.putImageData(img, 0, 0)
  return out
}
