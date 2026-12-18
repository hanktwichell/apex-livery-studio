import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cssTransform, dollyDistance, fitPlacement, focalToFov, fovToFocal, moveBy, rotateAt, screenBox, trace, wrapAngle, zoomAt } from '../src/renderer/src/ui/photoTrace.ts'

const near = (a: number, b: number, eps = 1e-9): void => assert.ok(Math.abs(a - b) < eps, `${a} is not ${b}`)

test('a wide photo fits the pane width, a tall one its height', () => {
  const wide = fitPlacement(3000, 1000, 800, 600)
  const b = screenBox(wide, 3000, 1000, 800, 600)
  near(b.w, 800)
  near(b.cx, 400)
  near(b.cy, 300)
  const tall = fitPlacement(1000, 3000, 800, 600)
  near(screenBox(tall, 1000, 3000, 800, 600).h, 600)
  assert.equal(tall.opacity, 0.5)
})

test('the photo keeps its place on the car when the pane is resized', () => {
  // The 3D view keeps its vertical field of view, so the car scales with the pane height.
  const p = { ...fitPlacement(1600, 900, 800, 600), x: 0.2, y: -0.1 }
  const a = screenBox(p, 1600, 900, 800, 600)
  const b = screenBox(p, 1600, 900, 1600, 1200)
  near(b.h, a.h * 2)
  near(b.cx - 800, (a.cx - 400) * 2)
  near(b.cy - 600, (a.cy - 300) * 2)
})

test('dragging moves the photo by the same number of pixels', () => {
  const p = fitPlacement(1000, 1000, 800, 600)
  const m = moveBy(p, 30, -12, 600)
  const b = screenBox(m, 1000, 1000, 800, 600)
  near(b.cx, 430)
  near(b.cy, 288)
})

test('zooming keeps the point under the pointer still', () => {
  const p = { ...fitPlacement(1000, 500, 800, 600), x: 0.1, y: 0.05 }
  const W = 800
  const H = 600
  const px = 650
  const py = 120
  // Where the pointer sits in the photo's own pixels, before and after.
  const inPhoto = (q: typeof p): [number, number] => {
    const b = screenBox(q, 1000, 500, W, H)
    const k = b.h / 500
    return [(px - b.cx) / k, (py - b.cy) / k]
  }
  const before = inPhoto(p)
  const z = zoomAt(p, 1.7, px, py, W, H)
  const after = inPhoto(z)
  near(z.scale, p.scale * 1.7)
  near(before[0], after[0], 1e-6)
  near(before[1], after[1], 1e-6)
})

test('zoom stops at its limits without moving the photo', () => {
  const p = { ...fitPlacement(1000, 1000, 800, 600), scale: 20 }
  const z = zoomAt(p, 3, 100, 100, 800, 600)
  assert.equal(z.scale, 20)
  near(z.x, p.x)
  near(z.y, p.y)
})

test('turning about the photo center leaves it in place, about another point moves it', () => {
  const p = fitPlacement(1000, 1000, 800, 600)
  const r = rotateAt(p, 30, 400, 300, 800, 600)
  near(r.rot, 30)
  near(r.x, 0)
  near(r.y, 0)
  const q = rotateAt(p, 90, 400 + 60, 300, 800, 600)
  // The center was 60 px left of the pivot; a quarter turn clockwise puts it 60 px above.
  near(q.x * 600, 60, 1e-9)
  near(q.y * 600, -60, 1e-9)
  // Twelve turns of 30 degrees come back to where they started.
  let s = p
  for (let i = 0; i < 12; i++) s = rotateAt(s, 30, 123, 456, 800, 600)
  near(s.rot, 0, 1e-9)
  near(s.x, p.x, 1e-9)
  near(s.y, p.y, 1e-9)
})

test('angles wrap into -180 to 180', () => {
  assert.equal(wrapAngle(190), -170)
  assert.equal(wrapAngle(-190), 170)
  assert.equal(wrapAngle(540), 180)
  assert.equal(wrapAngle(0), 0)
})

test('the CSS puts the photo center where the placement says, and flips it', () => {
  const p = { ...fitPlacement(400, 200, 800, 600), x: 0.25, flip: true, rot: 12 }
  const css = cssTransform(p, 400, 200, 800, 600)
  const b = screenBox(p, 400, 200, 800, 600)
  const m = /translate\(([-\d.]+)px, ([-\d.]+)px\) rotate\(([-\d.]+)deg\) scale\(([-\d.]+), ([-\d.]+)\)/.exec(css)
  assert.ok(m, css)
  near(Number(m[1]) + 200, b.cx, 1e-3)
  near(Number(m[2]) + 100, b.cy, 1e-3)
  assert.equal(Number(m[3]), 12)
  assert.ok(Number(m[4]) < 0)
  near(-Number(m[4]) * 200, b.h, 1e-3)
})

test('a longer lens moves the camera back so the car keeps its size', () => {
  const d = dollyDistance(10, 32, 8)
  near(d * Math.tan((8 * Math.PI) / 360), 10 * Math.tan((32 * Math.PI) / 360))
  near(dollyDistance(10, 20, 20), 10)
})

test('lens and field of view convert both ways', () => {
  near(fovToFocal(focalToFov(200)), 200, 1e-9)
  // A 50 mm lens on full frame sees about 27 degrees vertically.
  near(focalToFov(50), 26.99, 0.01)
})

test('the store tells listeners and bumps its version', () => {
  let calls = 0
  const off = trace.subscribe(() => calls++)
  const v = trace.version()
  trace.set({ open: true })
  assert.equal(calls, 1)
  assert.equal(trace.get().open, true)
  assert.ok(trace.version() > v)
  off()
  trace.set({ open: false })
  assert.equal(calls, 1)
})
