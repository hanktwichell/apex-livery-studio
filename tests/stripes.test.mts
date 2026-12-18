import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bakeStripes, defaultStripes, planStripes, stripeCover, stripeDistance, stripeOffsets, type CarMetrics, type StripeSurface } from '../src/renderer/src/editor/stripes.ts'

// A car 4.6 m long, roof at 1.1 m, 2 m wide, modeled in meters.
const M: CarMetrics = { length: 4.6, roof: 1.1, halfWidth: 1, perCm: 0.01 }

test('stripe offsets are centered and spaced by width plus gap', () => {
  assert.deepEqual(stripeOffsets(1, 0.2, 0.05), [0])
  const two = stripeOffsets(2, 0.2, 0.06)
  assert.ok(Math.abs(two[0] + 0.13) < 1e-12 && Math.abs(two[1] - 0.13) < 1e-12)
})

test('twin center stripes cover the top either side of the center line, not the middle gap or the floor', () => {
  const p = planStripes({ ...defaultStripes('center'), width: 20, gap: 10 }, M)
  // Stripe centers at +-0.15 m.
  assert.ok(stripeDistance(p, 2, 1.1, 0.15, 0, 1, 0).d < 0)
  assert.ok(stripeDistance(p, 2, 1.1, -0.15, 0, 1, 0).d < 0)
  assert.ok(stripeDistance(p, 2, 1.1, 0, 0, 1, 0).d > 0)
  assert.ok(stripeDistance(p, 2, 1.1, 0.5, 0, 1, 0).d > 0)
  assert.equal(stripeDistance(p, 2, 0.05, 0.15, 0, -1, 0).mask, 0)
})

test('a side stripe sits at its height on the sides only, and both sides match', () => {
  const p = planStripes({ ...defaultStripes('side'), height: 0.5, width: 10 }, M)
  const l = stripeDistance(p, 2.3, 0.55, -1, 0, 0, -1)
  const r = stripeDistance(p, 2.3, 0.55, 1, 0, 0, 1)
  assert.ok(l.d < 0 && r.d < 0)
  assert.equal(l.mask, 1)
  assert.equal(r.d, l.d)
  assert.ok(stripeDistance(p, 2.3, 0.7, 1, 0, 0, 1).d > 0)
  assert.equal(stripeDistance(p, 2.3, 0.55, 0.3, 0, 1, 0).mask, 0)
})

test('two-tone splits at the height; flip puts the color on top', () => {
  const d = defaultStripes('two-tone')
  const p = planStripes({ ...d, height: 0.5 }, M)
  assert.ok(stripeDistance(p, 1, 0.3, 1, 0, 0, 1).d < 0)
  assert.ok(stripeDistance(p, 1, 0.8, 1, 0, 0, 1).d > 0)
  const f = planStripes({ ...d, height: 0.5, flip: true }, M)
  assert.ok(stripeDistance(f, 1, 0.8, 1, 0, 0, 1).d < 0)
})

test('the diagonal cut leans rearward going up', () => {
  const p = planStripes({ ...defaultStripes('diagonal'), position: 0.5, height: 0.5, angle: 30 }, M)
  // At the pivot height the cut is at 2.3 m; higher up it is further back.
  assert.ok(stripeDistance(p, 2.4, 0.55, 1, 0, 0, 1).d < 0)
  assert.ok(stripeDistance(p, 2.2, 0.55, 1, 0, 0, 1).d > 0)
  assert.ok(stripeDistance(p, 2.2, 1.1, 1, 0, 1, 0).d < 0)
})

test('the hockey stick runs along the side and turns up at the bend', () => {
  const p = planStripes({ ...defaultStripes('hockey'), position: 0.25, height: 0.4, width: 14, angle: 0 }, M)
  const bendS = 0.25 * 4.6
  const y = 0.4 * 1.1
  assert.ok(stripeDistance(p, 3, y, 1, 0, 0, 1).d < 0, 'along the side toward the front')
  assert.ok(stripeDistance(p, bendS, 0.9, 1, 0, 0, 1).d < 0, 'up from the bend')
  assert.ok(stripeDistance(p, 0.4, y, 1, 0, 0, 1).d > 0, 'not behind the bend')
  assert.ok(stripeDistance(p, 3, 0.9, 1, 0, 0, 1).d > 0)
})

test('the chevron points forward with its tip on the center line', () => {
  const p = planStripes({ ...defaultStripes('chevron'), position: 0.9, angle: 45, width: 14, count: 1 }, M)
  const tip = 0.9 * 4.6
  assert.ok(stripeDistance(p, tip - 0.08, 0.8, 0, 0, 1, 0).d < 0)
  assert.ok(stripeDistance(p, tip + 0.05, 0.8, 0, 0, 1, 0).d > 0)
  // Half a meter out, the arm is half a meter further back.
  assert.ok(stripeDistance(p, tip - 0.08 - 0.5, 0.8, 0.5, 0, 1, 0).d < 0)
  assert.ok(stripeDistance(p, tip - 0.08 - 0.5, 0.8, -0.5, 0, 1, 0).d < 0)
})

test('cover shares add up to one, with the pinstripe outside the color', () => {
  const p = planStripes({ ...defaultStripes('two-tone'), outline: '#ffffff', outlineWidth: 2 }, M)
  const inside = stripeCover(p, -0.05, 1, 0.001)
  assert.deepEqual(inside.map((v) => Math.round(v)), [1, 0, 0])
  const pin = stripeCover(p, 0.01, 1, 0.001)
  assert.deepEqual(pin.map((v) => Math.round(v)), [0, 1, 0])
  const out = stripeCover(p, 0.05, 1, 0.001)
  assert.deepEqual(out.map((v) => Math.round(v)), [0, 0, 1])
  const edge = stripeCover(p, 0, 1, 0.001)
  assert.ok(Math.abs(edge[0] + edge[1] + edge[2] - 1) < 1e-9 && edge[0] > 0.4 && edge[0] < 0.6)
})

test('baking draws through the UVs and bleeds into the gap but not into another island', () => {
  // Two triangles: one on the hood at the center line, one high on the side.
  const surf: StripeSurface = {
    count: 2,
    uv: new Float32Array([2, 2, 30, 2, 2, 30, 40, 40, 62, 40, 40, 62]),
    pos: new Float32Array([2, 1, -0.05, 2.5, 1, -0.05, 2, 1, 0.05, 2, 1.0, 1, 2.5, 1.0, 1, 2, 1.05, 1]),
    nrm: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1])
  }
  const data = { ...defaultStripes('center', '#ff0000'), count: 1, width: 40 }
  const b = bakeStripes(surf, 64, 64, data, M)
  const at = (x: number, y: number): number[] => Array.from(b.data.slice((y * 64 + x) * 4, (y * 64 + x) * 4 + 4))
  assert.deepEqual(at(8, 8), [255, 0, 0, 255])
  // The side triangle (r = 1 m) is outside a 40 cm center stripe.
  assert.equal(at(45, 45)[3], 0)
  // Bleed: a texel just left of the hood triangle's edge takes its color.
  assert.equal(at(1, 8)[3], 255)
  assert.equal(at(20, 60)[3], 0)
})
