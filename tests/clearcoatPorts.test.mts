import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fadeBand, fadeDotFrac, glitchSlices, ripProfile, ripShreds, RIP_DEPTH, clampCell } from '../src/renderer/src/editor/fade.ts'
import { layoutRow, rowOrder, unionRect } from '../src/renderer/src/editor/rowLayout.ts'
import { specTexturePixels, defaultTexture, cleanTexture, textureKey } from '../src/renderer/src/iracing/specTexture.ts'
import { findCarPatterns, recolorPixels, patternLabel } from '../src/renderer/src/iracing/carPatterns.ts'

const near = (a: number, b: number, eps = 1e-6): void => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`)

test('the fade band runs along the chosen direction', () => {
  const r = { x: 100, y: 50, w: 200, h: 40 }
  const right = fadeBand(r, 0, 50)
  near(right.u0, 100)
  near(right.u1, 300)
  near(right.uStart, 200)
  near(right.v0, 50)
  near(right.v1, 90)
  const down = fadeBand(r, 90, 25)
  near(down.u0, 50)
  near(down.u1, 90)
  near(down.uStart, 80)
  // Nothing fades at 0 %, everything at 100 %.
  near(fadeBand(r, 0, 0).uStart, 300)
  near(fadeBand(r, 0, 100).uStart, 100)
  near(fadeBand(r, 0, 500).uStart, 100)
})

test('dots are full where the fade starts and gone at the end', () => {
  const b = fadeBand({ x: 0, y: 0, w: 100, h: 10 }, 0, 50)
  assert.equal(fadeDotFrac(40, b), 1)
  assert.equal(fadeDotFrac(50, b), 1)
  assert.equal(fadeDotFrac(100, b), 0)
  near(fadeDotFrac(75, b), Math.sqrt(0.5))
  let last = 1
  for (let u = 50; u <= 100; u += 5) {
    const f = fadeDotFrac(u, b)
    assert.ok(f <= last)
    last = f
  }
})

test('the torn edge stays in the band and is the same for the same seed', () => {
  const b = fadeBand({ x: 0, y: 0, w: 400, h: 100 }, 0, 60)
  const p = ripProfile(7, b, 14)
  assert.ok(p.length > 10)
  for (const q of p) assert.ok(q.u >= b.uStart - 1e-9 && q.u <= b.uStart + (b.u1 - b.uStart) * RIP_DEPTH + 1e-9)
  assert.deepEqual(ripProfile(7, b, 14), p)
  assert.notDeepEqual(ripProfile(8, b, 14), p)
  const s = ripShreds(7, b, 14)
  assert.ok(s.length > 0)
  for (const x of s) assert.ok(x.u >= b.uStart && x.u <= b.u1 + 1e-9)
  assert.deepEqual(ripShreds(7, b, 14), s)
})

test('glitch rows cover the band with whole-pixel runs and shifts', () => {
  const b = fadeBand({ x: 10, y: 20, w: 300, h: 80 }, 0, 50)
  const strips = glitchSlices(3, b, 10)
  assert.ok(strips.length > 3)
  for (let i = 1; i < strips.length; i++) assert.equal(strips[i].v, strips[i - 1].v + strips[i - 1].h)
  assert.ok(strips[0].v <= b.v0 - 10)
  for (const s of strips) {
    assert.ok(Number.isInteger(s.v) && Number.isInteger(s.h))
    let u = Math.floor(b.uStart)
    for (const g of s.segs) {
      assert.equal(g.u, u)
      assert.ok(Number.isInteger(g.w) && Number.isInteger(g.shift))
      u += g.w
    }
    assert.ok(u >= b.u1)
  }
  assert.deepEqual(glitchSlices(3, b, 10), strips)
  assert.equal(clampCell(1), 4)
  assert.equal(clampCell(999), 64)
})

test('row puts logos at the same visible height, evenly, inside the box', () => {
  const boxes = [
    { x: 0, y: 0, w: 200, h: 50 }, // wide wordmark
    { x: 300, y: 0, w: 80, h: 80 }, // round crest
    { x: 500, y: 0, w: 60, h: 120 } // tall logo
  ]
  const rect = { x: 0, y: 100, w: 1000, h: 100 }
  const p = layoutRow(boxes, rect, { direction: 'horizontal', spacing: 'even', align: 'center' })
  const heights = p.map((q, i) => boxes[i].h * q.scale)
  for (const h of heights) near(h, heights[0])
  assert.ok(heights[0] <= 100 + 1e-9)
  const widths = p.map((q, i) => boxes[i].w * q.scale)
  near(p[0].cx - widths[0] / 2, 0)
  near(p[2].cx + widths[2] / 2, 1000)
  const gap1 = p[1].cx - widths[1] / 2 - (p[0].cx + widths[0] / 2)
  const gap2 = p[2].cx - widths[2] / 2 - (p[1].cx + widths[1] / 2)
  near(gap1, gap2)
  for (const q of p) near(q.cy, 150)
  // Centers spacing: equal distance between centers.
  const c = layoutRow(boxes, rect, { direction: 'horizontal', spacing: 'centers', align: 'start' })
  near(c[1].cx - c[0].cx, c[2].cx - c[1].cx)
  // Vertical rows share a width.
  const v = layoutRow(boxes, { x: 0, y: 0, w: 100, h: 1000 }, { direction: 'vertical', spacing: 'even', align: 'center' })
  const vw = v.map((q, i) => boxes[i].w * q.scale)
  for (const w of vw) near(w, vw[0])
  assert.deepEqual(rowOrder([{ x: 50, y: 0, w: 10, h: 10 }, { x: 0, y: 0, w: 10, h: 10 }], 'horizontal'), [1, 0])
  assert.deepEqual(unionRect(boxes), { x: 0, y: 0, w: 560, h: 120 })
})

test('finish textures keep the clear coat and vary metallic and roughness', () => {
  const rgb: [number, number, number] = [160, 45, 16]
  for (const kind of ['flake', 'glitter', 'brushed', 'carbon'] as const) {
    const t = defaultTexture(kind)
    const d = specTexturePixels(t, rgb, 64, 64)
    assert.equal(d.length, 64 * 64 * 4)
    const reds = new Set<number>()
    const greens = new Set<number>()
    for (let i = 0; i < d.length; i += 4) {
      assert.equal(d[i + 2], 16, kind)
      assert.equal(d[i + 3], 255)
      reds.add(d[i])
      greens.add(d[i + 1])
    }
    assert.ok(reds.size > 1 || greens.size > 1, `${kind} varies`)
    assert.deepEqual(specTexturePixels(t, rgb, 64, 64), d, `${kind} is the same every time`)
    // No strength: the plain finish.
    const flat = specTexturePixels({ ...t, contrast: 0 }, rgb, 32, 32)
    if (kind !== 'glitter') for (let i = 0; i < flat.length; i += 4) assert.deepEqual([flat[i], flat[i + 1], flat[i + 2]], rgb, kind)
  }
  assert.equal(cleanTexture({ kind: 'nope' }), undefined)
  assert.deepEqual(cleanTexture({ kind: 'carbon', scale: 8 }), { kind: 'carbon', scale: 8, density: 0, contrast: 100 })
  assert.notEqual(textureKey(defaultTexture('flake'), rgb, 8, 8), textureKey(defaultTexture('flake'), [0, 0, 0], 8, 8))
})

test('car patterns are found in the template and recolored by their keys', () => {
  const px = (id: number, name: string, w = 4) => ({ id, name, kind: 'pixel', canvas: { width: w, height: w }, x: 0, y: 0, visible: false, opacity: 1, blendMode: 'normal', clipping: false, locked: false }) as never
  const root = [
    px(1, 'Base'),
    { id: 2, name: 'Car Patterns', kind: 'group', open: false, visible: false, opacity: 1, blendMode: 'normal', clipping: false, locked: false, children: [px(3, 'car_pattern_000.tga'), px(4, 'car_pattern_001.tga'), px(5, 'car_pattern_001_spec.tga')] } as never,
    px(6, 'car_pattern_009.tga')
  ]
  assert.deepEqual(
    findCarPatterns(root).map((l) => l.id),
    [6, 4, 3]
  )
  const d = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 128, 128, 0, 255, 0, 0, 0, 255, 9, 9, 9, 0])
  recolorPixels(d, ['#102030', '#a0b0c0', '#ffffff'])
  assert.deepEqual([...d.slice(0, 4)], [16, 32, 48, 255])
  assert.deepEqual([...d.slice(4, 8)], [160, 176, 192, 255])
  assert.deepEqual([...d.slice(8, 12)], [255, 255, 255, 255])
  assert.deepEqual([...d.slice(12, 16)], [88, 104, 120, 255])
  assert.deepEqual([...d.slice(16, 20)], [16, 32, 48, 255])
  assert.deepEqual([...d.slice(20, 24)], [9, 9, 9, 0])
  assert.equal(patternLabel('car_pattern_007.tga', 0), 'Pattern 7')
  assert.equal(patternLabel('Stripes.tga', 2), 'Stripes')
})
