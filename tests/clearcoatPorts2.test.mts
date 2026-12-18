import { test } from 'node:test'
import assert from 'node:assert/strict'
import { alphaComponents, blockKind, detectMirrorAxis, findTemplateZones, fitToZone, offPaintFraction, pairTwins, twinRelation, blobGray } from '../src/renderer/src/editor/templateZones.ts'
import { UNPINNED, warpPixels, pinSourceSize, homography, isConvexQuad, isUnpinned, pinnedCorners, project, type Quad } from '../src/renderer/src/editor/cornerPin.ts'
import { detectPalette, splitByPalette } from '../src/renderer/src/editor/separate.ts'
import { OXIDE, weatherPixels, cleanTexture, textureKey, defaultTexture } from '../src/renderer/src/iracing/specTexture.ts'
import { SPEC_PRESETS, clearToBlue } from '../src/renderer/src/iracing/spec.ts'
import { STARTER_GRAPHICS } from '../src/renderer/src/editor/starterGraphics.ts'

const near = (a: number, b: number, eps = 1e-6): void => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`)

/** A w x h RGBA image with the given boxes filled opaque. */
function sheet(w: number, h: number, boxes: { x: number; y: number; w: number; h: number; v?: (x: number, y: number) => number }[]) {
  const data = new Uint8ClampedArray(w * h * 4)
  for (const b of boxes)
    for (let y = b.y; y < b.y + b.h; y++)
      for (let x = b.x; x < b.x + b.w; x++) {
        const i = (y * w + x) * 4
        const v = b.v ? b.v(x - b.x, y - b.y) : 255
        data[i] = data[i + 1] = data[i + 2] = v
        data[i + 3] = 255
      }
  return { width: w, height: h, data }
}

test('template block layers are told apart by name', () => {
  assert.equal(blockKind('Sponsor Blocks'), 'sponsor')
  assert.equal(blockKind('Number Blocks'), 'number')
  assert.equal(blockKind('Official Number Blocks'), null)
  assert.equal(blockKind('Car Paint'), null)
})

test('blocks are found as boxes and paired across the fold', () => {
  const img = sheet(200, 200, [
    { x: 10, y: 20, w: 40, h: 20 },
    { x: 10, y: 160, w: 40, h: 20 },
    { x: 120, y: 50, w: 30, h: 30 },
    { x: 120, y: 120, w: 30, h: 30 }
  ])
  const boxes = alphaComponents(img, 50)
  assert.equal(boxes.length, 4)
  assert.deepEqual(boxes[0], { x: 10, y: 20, w: 40, h: 20, area: 800 })
  const axis = detectMirrorAxis(boxes, 100)
  assert.equal(axis, 100)
  const pairs = pairTwins(boxes, axis)
  assert.equal(pairs.length, 2)
  const found = findTemplateZones([{ kind: 'sponsor', img }], null, 200)
  assert.equal(found.zones.length, 4)
  for (const z of found.zones) {
    assert.ok(z.twin !== undefined)
    assert.equal(found.zones[z.twin!].twin, found.zones.indexOf(z))
    assert.equal(z.twinKind, 'flipV')
  }
})

test('small specks are left out', () => {
  const img = sheet(50, 50, [{ x: 1, y: 1, w: 3, h: 3 }])
  assert.equal(alphaComponents(img, 300).length, 0)
})

test('a twin turned upside down reads as turned, a mirrored one as mirrored', () => {
  const ramp = (x: number, y: number): number => Math.min(255, x * 8 + y * 2)
  const a = sheet(40, 40, [{ x: 0, y: 0, w: 30, h: 20, v: ramp }])
  const turned = sheet(40, 40, [{ x: 0, y: 0, w: 30, h: 20, v: (x, y) => ramp(29 - x, 19 - y) }])
  const flipped = sheet(40, 40, [{ x: 0, y: 0, w: 30, h: 20, v: (x, y) => ramp(x, 19 - y) }])
  const box = { x: 0, y: 0, w: 30, h: 20 }
  assert.equal(twinRelation(blobGray(a, box), blobGray(turned, box)).kind, 'rot180')
  assert.equal(twinRelation(blobGray(a, box), blobGray(flipped, box)).kind, 'flipV')
})

test('a logo fits inside a zone with a margin, turned or not', () => {
  const f = fitToZone(100, 50, { x: 0, y: 0, w: 200, h: 200 }, 0, 0)
  near(f.scale, 2)
  near(f.cx, 100)
  const t = fitToZone(100, 50, { x: 0, y: 0, w: 200, h: 100 }, 90, 0)
  near(t.scale, 1)
})

test('overspray share counts the pixels where the paint does not show', () => {
  const layer = sheet(10, 10, [{ x: 0, y: 0, w: 10, h: 2 }])
  const mask = sheet(10, 10, [{ x: 0, y: 0, w: 5, h: 10 }])
  near(offPaintFraction(layer, mask)!, 0.5)
  assert.equal(offPaintFraction(sheet(10, 10, []), mask), null)
})

test('corner pin: the homography puts the unit square on the four corners', () => {
  const q: Quad = [
    [10, 10],
    [110, 30],
    [100, 90],
    [20, 80]
  ]
  const H = homography(q)!
  const corners: [number, number][] = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1]
  ]
  corners.forEach(([u, v], k) => {
    const p = project(H, u, v)
    near(p[0], q[k][0], 1e-6)
    near(p[1], q[k][1], 1e-6)
  })
  // A plain rectangle is affine: the middle maps to the middle.
  const R = homography([
    [0, 0],
    [4, 0],
    [4, 2],
    [0, 2]
  ])!
  const m = project(R, 0.5, 0.5)
  near(m[0], 2)
  near(m[1], 1)
})

test('corner pin: crossed or folded corners are refused, the plain box is not a pin', () => {
  assert.ok(isConvexQuad(UNPINNED))
  assert.ok(
    !isConvexQuad([
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1]
    ])
  )
  assert.ok(isUnpinned(undefined))
  assert.ok(isUnpinned(UNPINNED))
  assert.ok(
    !isUnpinned([
      [0, 0],
      [1, 0.2],
      [1, 0.8],
      [0, 1]
    ])
  )
  const doc = pinnedCorners(UNPINNED, 50, 20, (x, y) => [x + 100, y + 10])
  assert.deepEqual(doc, [
    [100, 10],
    [150, 10],
    [150, 30],
    [100, 30]
  ])
})

test('color separation finds the main colors and splits every pixel to one of them', () => {
  const w = 20
  const h = 10
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      const red = x < 12
      data[i] = red ? 230 : 20
      data[i + 1] = red ? 20 : 40
      data[i + 2] = red ? 30 : 220
      data[i + 3] = 255
    }
  // One edge pixel close to red.
  data[0] = 220
  data[1] = 35
  const pal = detectPalette(data, { step: 1 })
  assert.equal(pal.length, 2)
  assert.ok(pal[0].r > 200 && pal[1].b > 200)
  const parts = splitByPalette(data, pal)
  assert.equal(parts.length, 2)
  assert.equal(parts[0].count + parts[1].count, w * h)
  assert.equal(parts[0].count, 12 * h)
  // Pixels keep their own color.
  assert.equal(parts[0].data[0], 220)
  assert.equal(parts[1].data[3], 0)
})

test('weathering: dark paint gets rough oxide, bright paint keeps the finish', () => {
  const d = new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 128])
  weatherPixels(d, [200, 40, 16], 100)
  assert.deepEqual([...d.slice(0, 4)], [...OXIDE, 255])
  assert.deepEqual([...d.slice(4, 8)], [200, 40, 16, 128])
  const inv = new Uint8ClampedArray([0, 0, 0, 255])
  weatherPixels(inv, [200, 40, 16], 100, true)
  assert.deepEqual([...inv.slice(0, 3)], [200, 40, 16])
  const half = new Uint8ClampedArray([0, 0, 0, 255])
  weatherPixels(half, [200, 40, 16], 50)
  assert.deepEqual([...half.slice(0, 3)], [100, 138, 122])
})

test('the weathered texture keeps its setting through a save', () => {
  const t = { ...defaultTexture('weathered'), invert: true }
  assert.deepEqual(cleanTexture(JSON.parse(JSON.stringify(t))), t)
  assert.notEqual(textureKey(t, [0, 0, 0], 4, 4), textureKey({ ...t, invert: undefined }, [0, 0, 0], 4, 4))
})

test('the new spec presets are there, with the clear coat turned into the blue channel', () => {
  for (const id of ['candy', 'pearl-deep', 'pearl-soft', 'glaze', 'neon']) assert.ok(SPEC_PRESETS.some((p) => p.id === id), id)
  assert.equal(new Set(SPEC_PRESETS.map((p) => p.id)).size, SPEC_PRESETS.length)
  assert.equal(clearToBlue(255), 16)
  assert.equal(clearToBlue(0), 0)
  assert.equal(clearToBlue(174), 92)
})

test('starter graphics: 40 SVGs with sizes', () => {
  assert.equal(STARTER_GRAPHICS.length, 40)
  assert.equal(new Set(STARTER_GRAPHICS.map((g) => g.id)).size, 40)
  for (const g of STARTER_GRAPHICS) {
    assert.match(g.svg, /^<svg [^>]*xmlns="http:\/\/www.w3.org\/2000\/svg"/, g.id)
    assert.match(g.svg, /viewBox="[\d.\s]+"/, g.id)
    assert.ok(g.svg.trim().endsWith('</svg>'), g.id)
  }
})

test('corner pin: the warp has no seams inside and soft edges', () => {
  const sw = 40
  const sh = 20
  const src = new Uint8ClampedArray(sw * sh * 4)
  for (let i = 0; i < src.length; i += 4) {
    src[i] = 200
    src[i + 3] = 255
  }
  const q: Quad = [
    [5, 5],
    [95, 15],
    [90, 45],
    [8, 55]
  ]
  const out = new Uint8ClampedArray(100 * 60 * 4)
  assert.ok(warpPixels(src, sw, sh, q, out, 100, 60))
  // Every pixel well inside is fully opaque and keeps its color.
  for (let y = 15; y < 40; y++)
    for (let x = 20; x < 80; x++) {
      assert.equal(out[(y * 100 + x) * 4 + 3], 255, `${x},${y}`)
      assert.equal(out[(y * 100 + x) * 4], 200)
    }
  // Outside the quad stays empty.
  assert.equal(out[(2 * 100 + 2) * 4 + 3], 0)
  assert.equal(out[(58 * 100 + 98) * 4 + 3], 0)
  // A crossed quad is refused.
  assert.ok(!warpPixels(src, sw, sh, [q[0], q[2], q[1], q[3]], out, 100, 60))
  const size = pinSourceSize(q, sw, sh, { w: 40, h: 20 })
  assert.deepEqual(size, { w: 40, h: 20 })
})
