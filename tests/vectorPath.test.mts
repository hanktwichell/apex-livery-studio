import { test } from 'node:test'
import assert from 'node:assert/strict'
import { anchor, fitShape, hitShape, insertAnchor, insidePath, isSmooth, parsePathD, parseShapeSvg, pathD, pullHandles, segment, setHandle, shapeBounds, shapeSvg, toggleCorner, bezierAt, type VectorShape } from '../src/renderer/src/editor/vectorPath.ts'

test('M/L/C/Z path data reads back to the same anchors', () => {
  const d = 'M10 10C30 0 50 0 70 10L70 40C50 50 30 50 10 40Z'
  const subs = parsePathD(d)
  assert.equal(subs.length, 1)
  assert.equal(subs[0].closed, true)
  assert.equal(subs[0].nodes.length, 4)
  assert.equal(pathD(subs), d)
})

test('a closing curve back onto the first anchor becomes that anchor\'s in handle', () => {
  const subs = parsePathD('M0 0L100 0C100 50 50 100 0 0Z')
  assert.equal(subs[0].nodes.length, 2)
  assert.deepEqual(subs[0].nodes[0].i, [50, 100])
  assert.equal(pathD(subs), 'M0 0L100 0C100 50 50 100 0 0Z')
})

test('relative, H/V, S, Q, T and arc commands become cubics in the right places', () => {
  const subs = parsePathD('m10 10h20v20h-20zM50 50q10 -10 20 0t20 0s10 10 20 0a10 10 0 0 1 20 0')
  assert.equal(subs.length, 2)
  assert.deepEqual(subs[0].nodes.map((n) => n.p), [[10, 10], [30, 10], [30, 30], [10, 30]])
  const last = subs[1].nodes[subs[1].nodes.length - 1].p
  assert.ok(Math.abs(last[0] - 130) < 1e-9 && Math.abs(last[1] - 50) < 1e-9)
  // The arc's middle is 10 above the chord (radius 10 half circle).
  const sp = subs[1]
  const k = sp.nodes.length - 2
  let minY = Infinity
  for (let j = k - 1; j < sp.nodes.length - 1; j++) for (let t = 0; t <= 1; t += 0.05) minY = Math.min(minY, bezierAt(segment(sp, j), t)[1])
  assert.ok(Math.abs(minY - 40) < 0.05, String(minY))
})

test('arc flags written without separators', () => {
  const subs = parsePathD('M0 0a5 5 0 1110 0')
  const n = subs[0].nodes
  assert.deepEqual(n[n.length - 1].p, [10, 0])
})

test('shape markup round trips, keeps line caps and rejects what it cannot edit', () => {
  const s: VectorShape = { w: 100, h: 50, paths: [{ subs: parsePathD('M0 0L100 0L50 50Z'), fill: '#ff6600', stroke: '#000000', width: 4, rule: 'evenodd', extra: { 'stroke-linejoin': 'round' } }] }
  const svg = shapeSvg(s)
  const back = parseShapeSvg(svg)!
  assert.ok(back)
  assert.equal(back.paths[0].fill, '#ff6600')
  assert.equal(back.paths[0].width, 4)
  assert.equal(back.paths[0].rule, 'evenodd')
  assert.equal(back.paths[0].extra['stroke-linejoin'], 'round')
  assert.equal(shapeSvg(back), svg)
  // As the app's SVG cleaner writes it.
  assert.ok(parseShapeSvg('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 10 10" preserveAspectRatio="none"><path d="M0 0L10 10" fill="none" stroke="#fff" stroke-width="2"></path></svg>'))
  assert.equal(parseShapeSvg('<svg viewBox="0 0 10 10"><g><path d="M0 0L1 1"/></g></svg>'), null)
  assert.equal(parseShapeSvg('<svg viewBox="0 0 10 10"><path d="M0 0L1 1" transform="scale(2)"/></svg>'), null)
  assert.equal(parseShapeSvg('<svg viewBox="0 0 10 10"><path d="M0 0L1 1" fill="url(#g)"/></svg>'), null)
  assert.equal(parseShapeSvg('<svg viewBox="0 0 10 10"><rect width="5" height="5"/></svg>'), null)
})

test('the traced-logo form (one evenodd path per color) is editable', () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 80"><path d="M0 0L200 0L200 80L0 80Z" fill="#e30613" fill-rule="evenodd"/><path d="M20 20C40 10 60 10 80 20L80 60L20 60Z" fill="#ffffff" fill-rule="evenodd"/></svg>'
  const s = parseShapeSvg(svg)!
  assert.equal(s.paths.length, 2)
  assert.equal(s.w, 200)
})

test('inserting an anchor keeps the curve', () => {
  const sp = parsePathD('M0 0C0 100 100 100 100 0')[0]
  const before = bezierAt(segment(sp, 0), 0.75)
  insertAnchor(sp, 0, 0.5)
  assert.equal(sp.nodes.length, 3)
  const after = bezierAt(segment(sp, 1), 0.5)
  assert.ok(Math.hypot(before[0] - after[0], before[1] - after[1]) < 1e-9)
})

test('smooth anchors keep their handles opposite; Alt breaks them', () => {
  const n = anchor(50, 50)
  pullHandles(n, [70, 50])
  assert.ok(isSmooth(n))
  setHandle(n, 'o', [50, 80], false)
  assert.ok(Math.abs(n.i[0] - 50) < 1e-9 && Math.abs(n.i[1] - 30) < 1e-9)
  setHandle(n, 'o', [80, 50], true)
  assert.ok(!isSmooth(n))
})

test('alt-click toggles corner and smooth', () => {
  const sp = parsePathD('M0 0L50 50L100 0')[0]
  toggleCorner(sp, 1)
  assert.ok(isSmooth(sp.nodes[1]))
  toggleCorner(sp, 1)
  assert.deepEqual(sp.nodes[1].i, [50, 50])
})

test('bounds follow the curve, not its handles, and fit moves the box to the corner', () => {
  const s: VectorShape = { w: 1, h: 1, paths: [{ subs: parsePathD('M100 100C100 300 300 300 300 100'), fill: '#000000', stroke: null, width: 1, rule: 'nonzero', extra: {} }] }
  const b = shapeBounds(s)!
  assert.ok(Math.abs(b.y1 - 250) < 1e-9)
  const f = fitShape(s, 2)
  assert.equal(f.dx, -98)
  assert.equal(f.shape.w, 204)
  assert.equal(f.shape.h, 154)
})

test('hits: anchor before segment, handles only when shown, inside test', () => {
  const s: VectorShape = { w: 100, h: 100, paths: [{ subs: parsePathD('M0 0L100 0L100 100L0 100Z'), fill: '#000000', stroke: null, width: 1, rule: 'nonzero', extra: {} }] }
  const id = (p: [number, number]): [number, number] => p
  assert.equal(hitShape(s, [2, 1], 5, id, () => false)?.kind, 'anchor')
  const h = hitShape(s, [50, 1], 5, id, () => false)
  assert.equal(h?.kind, 'segment')
  assert.equal(hitShape(s, [50, 50], 5, id, () => false), null)
  assert.ok(insidePath(s.paths[0], [50, 50]))
  assert.ok(!insidePath(s.paths[0], [150, 50]))
})

test('outlines drawn under the fill stay that way', () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 10 10"><path d="M0 0L10 0L10 10Z" fill="#ffffff" stroke="#bb1122" stroke-width="3" paint-order="stroke"/></svg>'
  const s = parseShapeSvg(svg)!
  assert.equal(s.paths[0].extra['paint-order'], 'stroke')
  assert.match(shapeSvg(s), /paint-order="stroke"/)
})
