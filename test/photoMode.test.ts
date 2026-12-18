import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PHOTO_ANGLES, PHOTO_DEFAULTS, PHOTO_SCENES, angleDirection, cleanPhotoSettings, contactLayout, lensFov, photoSize, sceneLook } from '../src/renderer/src/three/photo.ts'

const near = (a: number, b: number, eps = 1e-3): void => assert.ok(Math.abs(a - b) < eps, `${a} is not ${b}`)

test('the angle presets match the 3D view presets (nose at +x, right side at +z)', () => {
  const dir = (id: string) => {
    const a = PHOTO_ANGLES.find((x) => x.id === id)!
    return angleDirection(a.yaw, a.pitch)
  }
  const f = dir('front34')
  const v = [0.78, 0.32, 0.62]
  const len = Math.hypot(...v)
  near(f.x, v[0] / len, 0.01)
  near(f.y, v[1] / len, 0.01)
  near(f.z, v[2] / len, 0.01)
  assert.ok(dir('right').z > 0.99)
  assert.ok(dir('left').z < -0.99)
  assert.ok(dir('rear').x < -0.98)
  assert.ok(dir('top').y > 0.99)
})

test('focal lengths give a full frame field of view', () => {
  near(lensFov(50), 26.99, 0.01)
  near(lensFov(24), 53.13, 0.01)
  assert.ok(lensFov(135) < lensFov(85))
})

test('4K is the largest picture and the default', () => {
  assert.deepEqual(photoSize(PHOTO_DEFAULTS.size), { id: '3840x2160', label: '4K, 3840 x 2160', w: 3840, h: 2160 })
  assert.equal(photoSize('nonsense').w, 3840)
})

test('saved settings are repaired', () => {
  const s = cleanPhotoSettings({ scene: 'moon', size: '99x99', dof: 7, lens: -3, sheetAngles: ['front34', 'bogus'] })
  assert.equal(s.scene, 'studio')
  assert.equal(s.size, '3840x2160')
  assert.equal(s.dof, 1)
  assert.equal(s.lens, 14)
  assert.deepEqual(s.sheetAngles, PHOTO_DEFAULTS.sheetAngles)
  assert.deepEqual(cleanPhotoSettings(undefined), PHOTO_DEFAULTS)
})

test('the contact sheet holds four 16:9 pictures, 4K wide', () => {
  const L = contactLayout(3840, true)
  assert.equal(L.tiles.length, 4)
  near(L.tileW / L.tileH, 16 / 9, 0.01)
  assert.equal(L.tiles[1].x + L.tileW + L.gutter, 3840)
  assert.equal(L.tiles[3].y + L.tileH + L.gutter + L.footer, L.height)
  assert.equal(contactLayout(3840, false).footer, 0)
})

test('studio scenes have a look, outdoor scenes the circuit light; Gradient uses the picked colors', () => {
  for (const s of PHOTO_SCENES) assert.ok(!!s.look !== !!s.lighting, s.id)
  const look = sceneLook({ ...PHOTO_DEFAULTS, scene: 'gradient', top: '#ff0000', bottom: '#0000ff' })!
  assert.equal(look.top, '#ff0000')
  assert.equal(sceneLook({ ...PHOTO_DEFAULTS, scene: 'sunset' }), null)
})
