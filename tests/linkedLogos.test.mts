import { test } from 'node:test'
import assert from 'node:assert/strict'
import { boxChange, fileChanged, linkedCopySource, sameLogoFile } from '../src/renderer/src/editor/linkedLogos.ts'
import type { LayerSource } from '../src/renderer/src/doc/types.ts'

const img = (n: string) => ({ n }) as unknown as HTMLCanvasElement
const A = img('a')
const src = (o: Partial<LayerSource>): LayerSource => ({
  kind: 'svg',
  image: A,
  width: 200,
  height: 100,
  xf: { tx: 0, ty: 0, sx: 1, sy: 1, rot: 0, skew: 0 },
  placed: true,
  svg: '<svg/>',
  ...o
})

test('a resize goes to the copy by the same share; its place, turn and flip stay', () => {
  const before = src({})
  const after = src({ xf: { ...before.xf, sx: 1.5, sy: 1.5 } })
  const copy = src({ xf: { tx: 900, ty: 40, sx: -0.5, sy: 0.5, rot: 30, skew: 0 } })
  const next = linkedCopySource(before, after, copy)!
  assert.deepEqual(next.xf, { tx: 900, ty: 40, sx: -0.75, sy: 0.75, rot: 30, skew: 0 })
})

test('a move or a turn of one copy leaves the others alone', () => {
  const before = src({})
  const copy = src({ xf: { tx: 9, ty: 9, sx: 2, sy: 2, rot: 0, skew: 0 } })
  assert.equal(linkedCopySource(before, src({ xf: { ...before.xf, tx: 50, rot: 45 } }), copy), null)
  assert.equal(linkedCopySource(before, src({ xf: { ...before.xf, sx: -1 } }), copy), null)
})

test('a swapped file takes the copy, fitted into its own box', () => {
  const before = src({})
  // New file 100 x 100 fitted into the 200 x 100 box: 100 x 100 at scale 1.
  const after = src({ image: img('b'), svg: '<svg id="b"/>', width: 100, height: 100, uid: 'u2', fileName: 'shell.svg' })
  const copy = src({ xf: { tx: 5, ty: 6, sx: 0.5, sy: 0.5, rot: 90, skew: 0 }, uid: 'u1' })
  const next = linkedCopySource(before, after, copy)!
  assert.equal(next.image, after.image)
  assert.equal(next.svg, after.svg)
  assert.equal(next.fileName, 'shell.svg')
  assert.equal(next.uid, 'u2')
  // Copy's box was 100 x 50; scaled by kw 0.5, kh 1: 50 x 50 for a 100 x 100 file.
  assert.equal(next.xf.sx, 0.5)
  assert.equal(next.xf.sy, 0.5)
  assert.equal(next.xf.rot, 90)
  assert.equal(next.xf.tx, 5)
})

test('a recolor (same size, new markup) changes the copy file only', () => {
  const before = src({})
  const after = src({ image: img('c'), svg: '<svg fill="red"/>' })
  const copy = src({ xf: { tx: 1, ty: 2, sx: 3, sy: 3, rot: 0, skew: 0 } })
  const next = linkedCopySource(before, after, copy)!
  assert.equal(next.svg, '<svg fill="red"/>')
  assert.equal(next.xf.sx, 3)
})

test('a wrapped copy grows on the car by the same share', () => {
  const before = src({})
  const after = src({ xf: { ...before.xf, sx: 2, sy: 2 } })
  const decal = { origin: [0, 0, 0], normal: [1, 0, 0], up: [0, 1, 0], width: 0.4, height: 0.2, depth: 0.5, maxAngle: 80, flip: false, model: 'm', xf: { tx: 1, ty: 1, sx: 1, sy: 1, rot: 0, skew: 0 } } as LayerSource['decal']
  const copy = src({ xf: { tx: 1, ty: 1, sx: 1, sy: 1, rot: 0, skew: 0 }, decal })
  const next = linkedCopySource(before, after, copy)!
  assert.equal(next.decal!.width, 0.8)
  assert.equal(next.decal!.height, 0.4)
  assert.deepEqual(next.decal!.xf, next.xf)
  assert.deepEqual(next.decal!.origin, [0, 0, 0])
})

test('copies of one file are found by smart object, markup or bytes', () => {
  assert.ok(sameLogoFile(src({ uid: 'x', image: img('1') }), src({ uid: 'x', image: img('2') })))
  assert.ok(sameLogoFile(src({ image: img('1') }), src({ image: img('2') })))
  assert.ok(!sameLogoFile(src({ image: img('1') }), src({ image: img('2'), svg: '<svg a/>' })))
  const r = (d: number[]) => src({ kind: 'raster', svg: undefined, image: img(String(d)), data: new Uint8Array(d) })
  assert.ok(sameLogoFile(r([1, 2, 3]), r([1, 2, 3])))
  assert.ok(!sameLogoFile(r([1, 2, 3]), r([1, 2, 4])))
  assert.ok(!sameLogoFile(src({ placed: false }), src({})))
})

test('fileChanged and boxChange', () => {
  const a = src({})
  assert.ok(!fileChanged(a, { ...a, xf: { ...a.xf, sx: 3 } }))
  assert.ok(fileChanged(a, { ...a, svg: 'x' }))
  assert.deepEqual(boxChange(a, { ...a, xf: { ...a.xf, sx: 2, sy: 3 } }), { kw: 2, kh: 3 })
})
