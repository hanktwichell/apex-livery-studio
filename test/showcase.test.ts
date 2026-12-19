import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SHOWCASE_DEFAULTS, avcCodecs, captionAlpha, cleanShowcaseSettings, showcaseSeconds, showcaseSize, timelapseFrames, turntableAngles, videoBitrate } from '../src/renderer/src/editor/showcase.ts'

test('sizes are even and follow the shape', () => {
  const d = SHOWCASE_DEFAULTS
  assert.deepEqual(showcaseSize({ ...d, shape: 'wide', mp4Size: 1080 }), { w: 1920, h: 1080 })
  assert.deepEqual(showcaseSize({ ...d, shape: 'wide', mp4Size: 2160 }), { w: 3840, h: 2160 })
  assert.deepEqual(showcaseSize({ ...d, shape: 'vertical', mp4Size: 1080 }), { w: 1080, h: 1920 })
  assert.deepEqual(showcaseSize({ ...d, shape: 'portrait', mp4Size: 1080 }), { w: 1080, h: 1350 })
  assert.deepEqual(showcaseSize({ ...d, shape: 'square', format: 'gif', gifSize: 640 }), { w: 640, h: 640 })
  for (const shape of ['wide', 'square', 'portrait', 'vertical'])
    for (const format of ['mp4', 'gif'] as const)
      for (const n of [480, 640, 720, 800, 1080, 2160]) {
        const { w, h } = showcaseSize(cleanShowcaseSettings({ shape, format, mp4Size: n, gifSize: n }))
        assert.equal(w % 2, 0)
        assert.equal(h % 2, 0)
      }
})

test('a turntable is one full turn that loops without a repeated frame', () => {
  const a = turntableAngles({ ...SHOWCASE_DEFAULTS, turnSeconds: 8, format: 'mp4' })
  assert.equal(a.length, 240)
  assert.equal(a[0], 0)
  const step = a[1] - a[0]
  assert.ok(Math.abs(a[a.length - 1] + step - 360) < 1e-9)
  const r = turntableAngles({ ...SHOWCASE_DEFAULTS, direction: -1, format: 'gif', turnSeconds: 6 })
  assert.equal(r.length, 120)
  assert.ok(r[1] < 0)
})

test('a timelapse holds each version, fades between them and holds the last twice as long', () => {
  const s = { ...SHOWCASE_DEFAULTS, kind: 'timelapse' as const, format: 'mp4' as const, hold: 1, fade: 0.5, spin: false }
  const f = timelapseFrames(3, s)
  // 30 + 15 + 30 + 15 + 60
  assert.equal(f.length, 150)
  assert.deepEqual([f[0].a, f[0].b, f[0].t], [0, 0, 0])
  const fades = f.filter((x) => x.a !== x.b)
  assert.equal(fades.length, 30)
  for (let i = 1; i < 15; i++) assert.ok(fades[i].t > fades[i - 1].t)
  assert.ok(fades.every((x) => x.t > 0 && x.t < 1))
  assert.equal(f[f.length - 1].a, 2)
  assert.ok(f.every((x) => x.spin === 0))
  assert.equal(showcaseSeconds(s, 3), 5)
})

test('a spinning timelapse turns at the turntable speed', () => {
  const s = { ...SHOWCASE_DEFAULTS, format: 'mp4' as const, turnSeconds: 10, spin: true }
  const f = timelapseFrames(2, s)
  assert.ok(Math.abs(f[300 % f.length].spin - (300 % f.length) * 1.2) < 1e-9)
})

test('captions fade out and back in across a change', () => {
  assert.equal(captionAlpha({ a: 1, b: 1, t: 0, spin: 0 }), 1)
  assert.equal(captionAlpha({ a: 1, b: 2, t: 0.5, spin: 0 }), 0)
  assert.equal(captionAlpha({ a: 1, b: 2, t: 0.05, spin: 0 }), 1)
})

test('H.264 level follows the frame size', () => {
  assert.equal(avcCodecs(1280, 720)[0], 'avc1.64001f')
  assert.equal(avcCodecs(1920, 1080)[0], 'avc1.640028')
  assert.equal(avcCodecs(1080, 1920)[0], 'avc1.640028')
  assert.equal(avcCodecs(3840, 2160)[0], 'avc1.640033')
  assert.ok(videoBitrate(3840, 2160, 30) <= 50e6)
  assert.ok(videoBitrate(1920, 1080, 30) >= 10e6)
})

test('bad saved settings go back to the defaults', () => {
  const s = cleanShowcaseSettings({ kind: 'x' as never, shape: 'nope', mp4Size: 999, turnSeconds: -4, hold: NaN, direction: 5 as never })
  assert.equal(s.kind, 'turntable')
  assert.equal(s.shape, 'wide')
  assert.equal(s.mp4Size, 1080)
  assert.equal(s.turnSeconds, 2)
  assert.equal(s.hold, SHOWCASE_DEFAULTS.hold)
  assert.equal(s.direction, 1)
})
