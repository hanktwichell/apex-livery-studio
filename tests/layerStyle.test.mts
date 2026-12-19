import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bevelHeight, bevelShading, edgeDistances, mergeStops, splitStops, type BevelParams } from '../src/renderer/src/doc/effectsMath.ts'

// A 40 x 40 alpha mask with a 20 x 20 square in the middle (stride 1).
function square(): Uint8Array {
  const a = new Uint8Array(40 * 40)
  for (let y = 10; y < 30; y++) for (let x = 10; x < 30; x++) a[y * 40 + x] = 255
  return a
}

const P: BevelParams = { style: 'inner bevel', technique: 'chisel hard', size: 5, depth: 100, up: true, angle: 120, altitude: 30 }

test('edge distances grow away from the edge on both sides', () => {
  const { inside, outside } = edgeDistances(square(), 40, 40, 1, 20)
  assert.equal(outside[20 * 40 + 20], 0)
  assert.equal(inside[0], 0)
  assert.ok(inside[20 * 40 + 10] < inside[20 * 40 + 13])
  assert.ok(inside[20 * 40 + 13] < inside[20 * 40 + 19])
  assert.ok(outside[20 * 40 + 9] < outside[20 * 40 + 5])
  // The center of the square is 10 px from every edge.
  assert.ok(Math.abs(inside[20 * 40 + 20] - 10) <= 1)
})

test('inner bevel height rises over its size and is flat beyond it', () => {
  assert.equal(bevelHeight(0, 3, P), 0)
  assert.ok(bevelHeight(2, 0, P) < bevelHeight(4, 0, P))
  assert.equal(bevelHeight(5, 0, P), 1)
  assert.equal(bevelHeight(9, 0, P), 1)
  // Outer bevel: the layer is the top, the ramp is outside it.
  const outer = { ...P, style: 'outer bevel' as const }
  assert.equal(bevelHeight(3, 0, outer), 1)
  assert.ok(bevelHeight(0, 1, outer) > bevelHeight(0, 4, outer))
})

test('light from the upper left lights the top and left bevels and shades the bottom and right', () => {
  const { inside, outside } = edgeDistances(square(), 40, 40, 1, 20)
  const { highlight, shadow } = bevelShading(inside, outside, 40, 40, P)
  const at = (x: number, y: number): [number, number] => [highlight[y * 40 + x], shadow[y * 40 + x]]
  // Top edge inside the square, and left edge.
  assert.ok(at(20, 12)[0] > 0 && at(20, 12)[1] === 0)
  assert.ok(at(12, 20)[0] > 0)
  // Bottom and right edges.
  assert.ok(at(20, 27)[1] > 0 && at(20, 27)[0] === 0)
  assert.ok(at(27, 20)[1] > 0)
  // The flat middle gets neither.
  assert.deepEqual(at(20, 20), [0, 0])
  // Direction Down swaps them.
  const down = bevelShading(inside, outside, 40, 40, { ...P, up: false })
  assert.ok(down.shadow[12 * 40 + 20] > 0 && down.highlight[12 * 40 + 20] === 0)
})

test('more depth gives stronger shading', () => {
  const { inside, outside } = edgeDistances(square(), 40, 40, 1, 20)
  const soft = bevelShading(inside, outside, 40, 40, { ...P, depth: 30 })
  const hard = bevelShading(inside, outside, 40, 40, { ...P, depth: 300 })
  assert.ok(hard.highlight[12 * 40 + 20] > soft.highlight[12 * 40 + 20])
})

test("gradient stops merge Photoshop's color and opacity stops and split back", () => {
  const rgb = (c: unknown) => c as { r: number; g: number; b: number }
  const m = mergeStops(
    [
      { color: { r: 255, g: 0, b: 0 }, location: 0 },
      { color: { r: 0, g: 0, b: 255 }, location: 1 }
    ],
    [
      { opacity: 1, location: 0 },
      { opacity: 0, location: 0.5 }
    ],
    rgb
  )
  assert.deepEqual(
    m.map((s) => s.location),
    [0, 0.5, 1]
  )
  assert.equal(m[1].color, '#800080')
  assert.equal(m[1].opacity, 0)
  assert.equal(m[2].opacity, 0)
  const back = splitStops(m)
  assert.equal(back.colorStops.length, 3)
  assert.deepEqual(back.colorStops[2].color, { r: 0, g: 0, b: 255 })
  assert.equal(back.opacityStops[1].opacity, 0)
})

test('old 0..4096 stop locations are read as 0..1', () => {
  const m = mergeStops([{ color: { r: 0, g: 0, b: 0 }, location: 2048 }], [], (c) => c as { r: number; g: number; b: number })
  assert.equal(m[0].location, 0.5)
})
