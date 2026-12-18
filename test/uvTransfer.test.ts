import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { CLEAR, KEEP, PointMapper, PixelKind, alignment, buildTransfer, transferPixels, transformSurface, type TriSurface } from '../src/renderer/src/editor/uvTransfer.ts'

// A 1 x 1 sheet facing +z, cut into n x n squares, with UVs from uvOf(x, y) for x, y in 0..1.
function sheet(n: number, uvOf: (x: number, y: number) => [number, number], at: (x: number, y: number) => [number, number, number] = (x, y) => [x, y, 0]): TriSurface {
  const pos: number[] = []
  const nrm: number[] = []
  const uv: number[] = []
  const put = (x: number, y: number): void => {
    pos.push(...at(x, y))
    nrm.push(0, 0, 1)
    uv.push(...uvOf(x, y))
  }
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const x0 = i / n
      const x1 = (i + 1) / n
      const y0 = j / n
      const y1 = (j + 1) / n
      put(x0, y0)
      put(x1, y0)
      put(x1, y1)
      put(x0, y0)
      put(x1, y1)
      put(x0, y1)
    }
  return { count: pos.length / 9, pos: new Float32Array(pos), nrm: new Float32Array(nrm), uv: new Float32Array(uv) }
}

const W = 128
// Old layout: the sheet fills the top-left 64 x 64 square. New: turned 90° and halved, at (80, 80).
const oldS = sheet(8, (x, y) => [x * 64, y * 64])
const newS = sheet(8, (x, y) => [80 + (1 - y) * 32, 80 + x * 32])

test('each new pixel takes the paint from the same spot on the car', async () => {
  const t = await buildTransfer(oldS, newS, W, W)
  assert.equal(t.stats.unmatched, 0)
  assert.equal(t.stats.exact, t.stats.pixels)
  // Old layout: red left half (car x < 0.5), blue right half.
  const img = new Uint8ClampedArray(W * W * 4)
  for (let y = 0; y < 64; y++)
    for (let x = 0; x < 64; x++) {
      const o = (y * W + x) * 4
      if (x < 32) img[o] = 255
      else img[o + 2] = 255
      img[o + 3] = 255
    }
  // A mark outside both layouts stays.
  img[(120 * W + 4) * 4 + 1] = 200
  img[(120 * W + 4) * 4 + 3] = 255
  const out = transferPixels(t, img)
  const px = (x: number, y: number): number[] => Array.from(out.slice((y * W + x) * 4, (y * W + x) * 4 + 4))
  // Car point (0.25, 0.5) is red; in the new layout it is at (80 + 16, 80 + 8).
  assert.deepEqual(px(96, 88), [255, 0, 0, 255])
  // Car point (0.75, 0.5) is blue, at (96, 104).
  assert.deepEqual(px(96, 104), [0, 0, 255, 255])
  // The old square is cleared (no part of the new layout is there), the mark is kept.
  assert.equal(px(20, 20)[3], 0)
  assert.deepEqual(px(4, 120), [0, 200, 0, 255])
  assert.equal(t.src[120 * W + 4], KEEP)
  assert.equal(t.src[20 * W + 20], CLEAR)
  // Bleed around the new square is filled from its edge.
  assert.equal(t.kind[78 * W + 96], PixelKind.Bleed)
  assert.equal(px(96, 78)[3], 255)
})

test('a reshaped car is matched by the nearest surface', async () => {
  // The new car's sheet is bent a little and cut into other triangles: nothing is shared.
  const bent = sheet(5, (x, y) => [80 + (1 - y) * 32, 80 + x * 32], (x, y) => [x, y, 0.01 * Math.sin(x * 3)])
  const t = await buildTransfer(oldS, bent, W, W)
  assert.equal(t.stats.exact, 0)
  assert.equal(t.stats.unmatched, 0)
  const F = 1 << t.frac
  const s = t.src[88 * W + 96]
  // Car point (0.25, 0.5) sits at (16, 32) in the old layout.
  assert.ok(Math.abs((s & 0xffff) / F - 15.5) < 1.5)
  assert.ok(Math.abs((s >>> 16) / F - 31.5) < 1.5)
})

test('a model in other units, turned, is lined up with the old car', () => {
  const m = new THREE.Matrix4().makeRotationY(Math.PI / 2).premultiply(new THREE.Matrix4().makeScale(100, 100, 100)).premultiply(new THREE.Matrix4().makeTranslation(5, 0, 3))
  // Curved along x and y differently, so only one placement fits.
  const shape = (x: number, y: number): [number, number, number] => [x, 0.6 * y, 0.3 * x * x + 0.1 * y]
  const a = sheet(8, (x, y) => [x * 64, y * 64], shape)
  const b = sheet(6, (x, y) => [80 + (1 - y) * 32, 80 + x * 32], shape)
  const moved = transformSurface(b, m)
  const al = alignment(a, moved)
  assert.ok(al.error < 0.002, `error ${al.error}`)
  const back = transformSurface(moved, al.matrix)
  for (const i of [0, 4, 50]) assert.ok(Math.abs(back.pos[i] - b.pos[i]) < 2e-3, `${i}: ${back.pos[i]} vs ${b.pos[i]}`)
})

test('a logo keeps its spot, turn and size on the car', () => {
  const pm = new PointMapper(oldS, newS, W, W)
  const p = pm.place(16, 32, 4)!
  assert.ok(Math.abs(p.x - 96) < 0.6 && Math.abs(p.y - 88) < 0.6, `${p.x}, ${p.y}`)
  assert.ok(Math.abs(p.rot - 90) < 1, `${p.rot}`)
  assert.ok(Math.abs(p.scale - 0.5) < 0.02, `${p.scale}`)
  assert.equal(pm.map(110, 10), null)
})
