import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MAX_ARC, arcLine, arcRadius, clampArc, letterMiddles } from '../src/renderer/src/editor/textArc.ts'

const close = (a: number, b: number, eps = 1e-9): void => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`)

test('clampArc keeps the arc in range and treats missing as straight', () => {
  assert.equal(clampArc(undefined), 0)
  assert.equal(clampArc(Number.NaN), 0)
  assert.equal(clampArc(90), 90)
  assert.equal(clampArc(999), MAX_ARC)
  assert.equal(clampArc(-999), -MAX_ARC)
})

test('the widest line spans the arc: radius times angle is its width', () => {
  for (const arc of [10, 90, 180, 360, -45]) {
    const r = arcRadius(arc, 600)
    close(r * ((Math.abs(arc) * Math.PI) / 180), 600)
  }
  assert.equal(arcRadius(0, 600), Infinity)
})

test('the bend does not change with size: scaled type scales its glyph positions', () => {
  const mids = letterMiddles([0, 100, 220, 300], 0)
  const a = arcLine(mids, 120, 300, 0, 120, 10)
  const b = arcLine(
    mids.map((m) => m * 2),
    120,
    600,
    0,
    240,
    20
  )
  a.forEach((g, i) => {
    close(b[i].x, g.x * 2, 1e-6)
    close(b[i].y, g.y * 2, 1e-6)
    close(b[i].angle, g.angle, 1e-12)
  })
})

test('letter middles come from the widths up to each letter', () => {
  assert.deepEqual(letterMiddles([0, 10, 30, 60], 5), [10, 25, 50])
  assert.deepEqual(letterMiddles([0], 0), [])
})

test('an upward arc is a bridge: the middle letter is highest and upright, the ends turn outward', () => {
  const g = arcLine([0, 150, 300], 90, 300, 0, 100, 10)
  const R = arcRadius(90, 300)
  close(g[1].x, 0)
  close(g[1].y, -R)
  close(g[1].angle, 0)
  assert.ok(g[0].y > g[1].y && g[2].y > g[1].y, 'ends sit lower than the middle')
  assert.ok(g[0].angle < 0 && g[2].angle > 0, 'left end turns left, right end turns right')
  close(g[0].x, -g[2].x)
  close(g[0].y, g[2].y)
  // 90 degrees overall: the ends are 45 degrees each side of the top.
  close(g[2].angle, Math.PI / 4)
})

test('a downward arc is a smile: the middle is lowest and the ends turn up', () => {
  const g = arcLine([0, 150, 300], -90, 300, 0, 100, 10)
  const R = arcRadius(-90, 300)
  close(g[1].y, R)
  assert.ok(g[0].y < g[1].y && g[2].y < g[1].y, 'ends sit higher than the middle')
  assert.ok(g[0].angle > 0 && g[2].angle < 0, 'left end turns right, right end turns left')
  close(g[2].angle, -Math.PI / 4)
})

test('letters keep their spacing along the arc', () => {
  const mids = [50, 150, 250]
  const g = arcLine(mids, 60, 300, 0, 100, 10)
  const R = arcRadius(60, 300)
  // The chord between neighbours matches the arc length between them.
  const chord = Math.hypot(g[1].x - g[0].x, g[1].y - g[0].y)
  close(chord, 2 * R * Math.sin(100 / (2 * R)), 1e-6)
})

test('later lines sit on circles further down, sharing the centre', () => {
  const up0 = arcLine([150], 90, 300, 0, 50, 10)[0]
  const up1 = arcLine([150], 90, 300, 1, 50, 10)[0]
  close(Math.hypot(up0.x, up0.y) - Math.hypot(up1.x, up1.y), 50)
  assert.ok(up1.y > up0.y)
  const dn0 = arcLine([150], -90, 300, 0, 50, 10)[0]
  const dn1 = arcLine([150], -90, 300, 1, 50, 10)[0]
  close(Math.hypot(dn1.x, dn1.y) - Math.hypot(dn0.x, dn0.y), 50)
  assert.ok(dn1.y > dn0.y)
})

test('a tight arc with many lines never goes through the centre', () => {
  const g = arcLine([10], 360, 20, 10, 100, 30)[0]
  close(Math.hypot(g.x, g.y), 30)
})
