import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  cmPerUnitForLength,
  triangleDensity,
  densityField,
  densityIn,
  logoSharpness,
  sharpnessColor,
  sharpnessRampGlsl,
  logoCapBytes,
  logoCapPerCm
} from '../src/renderer/src/three/texelDensity.ts'

const close = (a: number, b: number, eps = 1e-6): void => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`)

test('units from the car length', () => {
  assert.equal(cmPerUnitForLength(4.6), 100)
  assert.equal(cmPerUnitForLength(460), 1)
  assert.equal(cmPerUnitForLength(4600), 0.1)
  assert.equal(cmPerUnitForLength(40), null)
})

test('a triangle mapped evenly has one density in every direction', () => {
  // 1 x 1 unit, mapped to 100 x 100 pixels, in the y-z plane.
  const d = triangleDensity([0, 0, 0, 0, 1, 0, 0, 0, 1], [0, 0, 100, 0, 0, 100])!
  close(d.min, 100)
  close(d.max, 100)
})

test('a stretched triangle reports its fewest pixels', () => {
  // 2 units long but only 100 pixels that way; 1 unit and 100 pixels the other.
  const d = triangleDensity([0, 0, 0, 2, 0, 0, 0, 1, 0], [0, 0, 100, 0, 0, 100])!
  close(d.min, 50)
  close(d.max, 100)
  // Turned and skewed in 3D changes nothing.
  const s = Math.SQRT1_2
  const r = triangleDensity([1, 1, 1, 1 + 2 * s, 1 + 2 * s, 1, 1 - s, 1 + s, 1], [10, 10, 110, 10, 10, 110])!
  close(r.min, 50)
  close(r.max, 100)
})

test('degenerate triangles are skipped', () => {
  assert.equal(triangleDensity([0, 0, 0, 1, 0, 0, 2, 0, 0], [0, 0, 1, 0, 0, 1]), null)
  assert.equal(triangleDensity([0, 0, 0, 1, 0, 0, 0, 1, 0], [0, 0, 1, 1, 2, 2]), null)
})

test('density field: median weighted by area and lookups by file box', () => {
  // Left half of a 1000 x 500 file: a 2 x 2 m door (two triangles) at 500 px over 2 m = 2.5 px/cm.
  // Right half: a 1 x 1 m panel at 500 px over 1 m = 5 px/cm, smaller on the car.
  const pos = new Float32Array([
    0, 0, 0, 2, 0, 0, 0, 2, 0,
    2, 0, 0, 2, 2, 0, 0, 2, 0,
    5, 0, 0, 6, 0, 0, 5, 1, 0,
    6, 0, 0, 6, 1, 0, 5, 1, 0
  ])
  const uv = new Float32Array([
    0, 0, 500, 0, 0, 500,
    500, 0, 500, 500, 0, 500,
    500, 0, 1000, 0, 500, 500,
    1000, 0, 1000, 500, 500, 500
  ])
  const f = densityField({ pos, uv }, 1000, 500, 100, 200)
  assert.equal(f.cols, 200)
  assert.equal(f.rows, 100)
  close(f.median, 2.5, 1e-4)
  close(f.high, 5, 1e-4)
  close(densityIn(f, 100, 100, 50, 50), 2.5, 1e-4)
  close(densityIn(f, 700, 100, 50, 50), 5, 1e-4)
})

test('logo sharpness: flat and wrapped', () => {
  // A 200 px logo drawn at 3x on a 5 px/cm spot: 1.67 px/cm of its own.
  const flat = logoSharpness({ width: 200, scale: 3, cmPerUnit: 100, template: 5 })!
  close(flat.logo, 5 / 3)
  close(flat.upscale, 3)
  assert.equal(flat.neededWidth, 600)
  // Shown smaller than its own pixels: the template limits it.
  const small = logoSharpness({ width: 2000, scale: 0.25, cmPerUnit: 100, template: 5 })!
  close(small.shown, 5)
  assert.ok(small.upscale < 1)
  // Wrapped: 300 px across 0.6 m = 5 px/cm, on a 7 px/cm spot.
  const wrap = logoSharpness({ width: 300, wrapWidth: 0.6, cmPerUnit: 100, template: 7 })!
  close(wrap.logo, 5)
  close(wrap.shown, 5)
  assert.equal(wrap.neededWidth, 420)
})

test('colors run red to blue and the shader ramp has every stop', () => {
  assert.deepEqual(sharpnessColor(0.1), [214, 39, 40])
  assert.deepEqual(sharpnessColor(1), [92, 190, 80])
  assert.deepEqual(sharpnessColor(9), [52, 110, 220])
  const mid = sharpnessColor(0.9)
  assert.ok(mid[1] > 180 && mid[0] > 92 && mid[0] < 240)
  const glsl = sharpnessRampGlsl()
  assert.match(glsl, /vec3 sharpRamp\(float ratio\)/)
  assert.equal((glsl.match(/mix\(/g) ?? []).length, 5)
})

test('logo map bytes round trip', () => {
  assert.deepEqual(logoCapBytes({}), [255, 255])
  assert.equal(logoCapBytes({ scale: 0.5 })[0], 255)
  assert.equal(logoCapBytes({ scale: 4 })[0], 64)
  const [, g] = logoCapBytes({ logoPerCm: 3 })
  close(logoCapPerCm(g), 3, 0.1)
  assert.equal(logoCapPerCm(255), Infinity)
})
