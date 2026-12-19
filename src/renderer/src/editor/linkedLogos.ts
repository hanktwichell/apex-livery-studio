// Linked logos: copies of one sponsor logo (on the doors, the hood, the rear wing) that share
// their file. Swapping the file, changing its colors or resizing one copy does the same to the
// others; each copy keeps its own place, angle, flip and wrap on the car. Kept free of the DOM so
// it can be unit tested in Node.

import type { LayerSource } from '../doc/types'

/** A new id for a set of linked logos. */
export function newLogoLinkId(): string {
  const c = globalThis.crypto as Crypto | undefined
  if (c?.randomUUID) return c.randomUUID()
  return `link-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}

/** True when two placed logos show the same file (the same smart object, markup or bytes). */
export function sameLogoFile(a: LayerSource, b: LayerSource): boolean {
  if (!a.placed || !b.placed) return false
  if (a.image === b.image) return true
  if (a.uid && a.uid === b.uid) return true
  if (a.kind !== b.kind || a.width !== b.width || a.height !== b.height) return false
  if (a.svg && b.svg) return a.svg === b.svg
  if (a.data && b.data) return sameBytes(a.data, b.data)
  return false
}

/** True when the file itself changed (swapped, recolored or traced), not just its placement. */
export function fileChanged(before: LayerSource, after: LayerSource): boolean {
  return (
    before.kind !== after.kind ||
    before.image !== after.image ||
    before.svg !== after.svg ||
    before.data !== after.data ||
    before.width !== after.width ||
    before.height !== after.height
  )
}

/**
 * How much bigger one logo's box got, across and up, between two versions of its source. A new
 * file fitted into the old box gives the box's change, so the copies keep their own sizes.
 */
export function boxChange(before: LayerSource, after: LayerSource): { kw: number; kh: number } {
  const w0 = Math.abs(before.xf.sx) * before.width
  const h0 = Math.abs(before.xf.sy) * before.height
  const w1 = Math.abs(after.xf.sx) * after.width
  const h1 = Math.abs(after.xf.sy) * after.height
  return { kw: w0 > 0 ? w1 / w0 : 1, kh: h0 > 0 ? h1 / h0 : 1 }
}

const SAME = 1e-9

/**
 * The source a linked copy gets when its partner changed from `before` to `after`: the partner's
 * file, and the box scaled as the partner's box was. Its own center, angle, skew, flip, corner pin
 * and place on the car stay. Null when nothing it shares changed (a move, a turn, a flip).
 */
export function linkedCopySource(before: LayerSource, after: LayerSource, copy: LayerSource): LayerSource | null {
  const file = fileChanged(before, after)
  const { kw, kh } = boxChange(before, after)
  if (!file && Math.abs(kw - 1) < SAME && Math.abs(kh - 1) < SAME) return null
  const base: LayerSource = file
    ? {
        ...copy,
        kind: after.kind,
        image: after.image,
        width: after.width,
        height: after.height,
        svg: after.svg,
        data: after.data,
        fileName: after.fileName,
        // One embedded file for the set when saved as a PSD.
        uid: after.uid
      }
    : { ...copy }
  const bw = Math.abs(copy.xf.sx) * copy.width * kw
  const bh = Math.abs(copy.xf.sy) * copy.height * kh
  const sign = (n: number): number => (n < 0 ? -1 : 1)
  const xf = { ...copy.xf, sx: (sign(copy.xf.sx) * bw) / Math.max(1e-9, base.width), sy: (sign(copy.xf.sy) * bh) / Math.max(1e-9, base.height) }
  base.xf = xf
  // A logo wrapped on the car grows on the car by the same share; its anchor stays.
  if (copy.decal) base.decal = { ...copy.decal, width: copy.decal.width * kw, height: copy.decal.height * kh, xf: { ...xf } }
  return base
}
