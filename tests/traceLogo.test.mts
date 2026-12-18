import { test } from 'node:test'
import assert from 'node:assert/strict'
import { traceLogo } from '../src/renderer/src/editor/trace/traceLogo.ts'

type RGBA = [number, number, number, number]

/** A w x h picture painted by a function of the pixel center, with 4x4 supersampling for soft edges. */
function paint(w: number, h: number, at: (x: number, y: number) => RGBA, noise = 0): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4)
  let seed = 7
  const rnd = (): number => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff - 0.5) * 2
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const acc = [0, 0, 0, 0]
      for (let sy = 0; sy < 4; sy++)
        for (let sx = 0; sx < 4; sx++) {
          const c = at(x + (sx + 0.5) / 4, y + (sy + 0.5) / 4)
          for (let k = 0; k < 4; k++) acc[k] += c[k] / 16
        }
      for (let k = 0; k < 3; k++) out[(y * w + x) * 4 + k] = acc[k] + rnd() * noise
      out[(y * w + x) * 4 + 3] = acc[3]
    }
  return out
}

const WHITE: RGBA = [255, 255, 255, 255]
const RED: RGBA = [215, 25, 32, 255]
const BLUE: RGBA = [20, 50, 140, 255]
const CLEAR: RGBA = [0, 0, 0, 0]

/** Every number in the path data, as [x, y] pairs. */
function points(svg: string): [number, number][] {
  const out: [number, number][] = []
  for (const m of svg.matchAll(/ d="([^"]*)"/g)) {
    const n = m[1].match(/-?\d+(\.\d+)?/g)!.map(Number)
    for (let i = 0; i + 1 < n.length; i += 2) out.push([n[i], n[i + 1]])
  }
  return out
}

/** The points the outlines pass through (not the curve handles). */
function anchors(svg: string): [number, number][] {
  const out: [number, number][] = []
  for (const m of svg.matchAll(/([MLC])([^MLCZ]*)/g)) {
    const n = m[2].match(/-?\d+(\.\d+)?/g)!.map(Number)
    out.push([n[n.length - 2], n[n.length - 1]])
  }
  return out
}

const hexDist = (a: string, b: RGBA): number => {
  const v = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16))
  return Math.hypot(v[0] - b[0], v[1] - b[1], v[2] - b[2])
}

test('a red square on white: one red shape with square corners, background left out', () => {
  const rgba = paint(40, 40, (x, y) => (x > 10 && x < 30 && y > 10 && y < 30 ? RED : WHITE), 6)
  const r = traceLogo(rgba, 40, 40)
  assert.equal(r.background, '#ffffff')
  assert.equal(r.backgroundRemoved, true)
  assert.equal(r.colors.length, 1)
  assert.ok(hexDist(r.colors[0].hex, RED) < 12, r.colors[0].hex)
  const pts = points(r.svg)
  const xs = pts.map((p) => p[0])
  const ys = pts.map((p) => p[1])
  // The edges sit where the antialiasing puts them, to a fraction of a pixel.
  assert.ok(Math.abs(Math.min(...xs) - 10) < 0.35, `left ${Math.min(...xs)}`)
  assert.ok(Math.abs(Math.max(...xs) - 30) < 0.35, `right ${Math.max(...xs)}`)
  assert.ok(Math.abs(Math.min(...ys) - 10) < 0.35)
  assert.ok(Math.abs(Math.max(...ys) - 30) < 0.35)
  // Square corners: a point close to each corner of the square.
  for (const [cx, cy] of [[10, 10], [30, 10], [30, 30], [10, 30]])
    assert.ok(pts.some(([x, y]) => Math.hypot(x - cx, y - cy) < 0.6), `corner ${cx},${cy}`)
})

test('the output is plain paths under the root, absolute M L C Z only', () => {
  const rgba = paint(48, 30, (x, y) => (Math.hypot(x - 15, y - 15) < 10 ? BLUE : x > 30 && x < 44 && y > 6 && y < 24 ? RED : WHITE))
  const r = traceLogo(rgba, 48, 30)
  assert.match(r.svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="48" height="30" viewBox="0 0 48 30">(<path d="[^"]*" fill="#[0-9a-f]{6}" fill-rule="evenodd"\/>)+<\/svg>$/)
  for (const m of r.svg.matchAll(/ d="([^"]*)"/g)) assert.match(m[1], /^([MLCZ][-\d. ]*)+$/)
  assert.equal(r.colors.length, 2)
})

test('blended edge shades do not become colors of their own', () => {
  // A big soft-edged disc: every pixel on its rim is a pink between red and white.
  const rgba = paint(64, 64, (x, y) => (Math.hypot(x - 32, y - 32) < 24 ? RED : WHITE))
  // Blur it once more, so the rim is two pixels of pinks.
  const out = new Uint8ClampedArray(rgba)
  for (let y = 1; y < 63; y++)
    for (let x = 1; x < 63; x++)
      for (let k = 0; k < 3; k++) {
        let s = 0
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += rgba[((y + dy) * 64 + x + dx) * 4 + k]
        out[(y * 64 + x) * 4 + k] = s / 9
      }
  const r = traceLogo(out, 64, 64)
  assert.equal(r.colors.length, 1)
  // Still round: every outline point about 24 from the center.
  for (const [x, y] of anchors(r.svg)) assert.ok(Math.abs(Math.hypot(x - 32, y - 32) - 24) < 1.2, `${x},${y}`)
})

test('the middle of an O is a hole; letters cut into a box keep the white', () => {
  const ring = paint(40, 40, (x, y) => {
    const d = Math.hypot(x - 20, y - 20)
    return d < 15 && d > 8 ? BLUE : WHITE
  })
  const o = traceLogo(ring, 40, 40)
  assert.equal(o.colors.length, 1)
  assert.equal(o.outlines, 2)
  // Asked to keep it, the middle is drawn white.
  const kept = traceLogo(ring, 40, 40, { keepInside: true })
  assert.equal(kept.colors.length, 2)

  // A red plate with three white bars in it, on white.
  const plate = paint(80, 30, (x, y) => {
    if (x < 4 || x > 76 || y < 4 || y > 26) return WHITE
    for (const bx of [12, 32, 52]) if (x > bx && x < bx + 12 && y > 9 && y < 21) return WHITE
    return RED
  })
  const p = traceLogo(plate, 80, 30)
  assert.equal(p.colors.length, 2, JSON.stringify(p.colors))
  assert.ok(p.colors.some((c) => c.hex === '#ffffff'))
  // Cleared on request.
  assert.equal(traceLogo(plate, 80, 30, { keepInside: false }).colors.length, 1)
})

test('a transparent picture keeps its transparency as the background', () => {
  const rgba = paint(30, 30, (x, y) => (Math.hypot(x - 15, y - 15) < 10 ? RED : CLEAR))
  const r = traceLogo(rgba, 30, 30)
  assert.equal(r.background, 'transparent')
  assert.equal(r.colors.length, 1)
  assert.equal(r.outlines, 1)
})

test('a set number of colors, and the background kept when asked', () => {
  const rgba = paint(60, 20, (x) => (x < 20 ? RED : x < 40 ? BLUE : [250, 200, 0, 255]))
  assert.equal(traceLogo(rgba, 60, 20).colors.length, 3)
  assert.equal(traceLogo(rgba, 60, 20, { colors: 2 }).colors.length, 2)
  const onWhite = paint(40, 40, (x, y) => (x > 10 && x < 30 && y > 10 && y < 30 ? RED : WHITE))
  const r = traceLogo(onWhite, 40, 40, { removeBackground: false })
  assert.equal(r.colors.length, 2)
  assert.equal(r.colors[0].hex, '#ffffff')
})
