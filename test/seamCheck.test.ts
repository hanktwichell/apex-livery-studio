import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildHeal, checkSeams, findSeams, healLayer, seamRibbons, type Pixels, type SeamSurface } from '../src/renderer/src/editor/seamCheck.ts'

// Two panels of a car side, 1 x 1 each, joined along x = 1 (a door and the fender behind it).
// On the template the door sits at (0..100, 0..100) and the fender, smaller, at (140..220, 20..100): the
// shared edge is in two places, so it is a seam. Optionally the fender is folded by `bend`.
function panels(bend = 0): SeamSurface {
  const pos: number[] = []
  const nrm: number[] = []
  const uv: number[] = []
  const n = 4
  const c = Math.cos(bend)
  const s = Math.sin(bend)
  const quad = (p: (x: number, y: number) => number[], q: (x: number, y: number) => number[], nm: number[]): void => {
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const x0 = i / n
        const x1 = (i + 1) / n
        const y0 = j / n
        const y1 = (j + 1) / n
        for (const [x, y] of [
          [x0, y0],
          [x1, y0],
          [x1, y1],
          [x0, y0],
          [x1, y1],
          [x0, y1]
        ]) {
          pos.push(...p(x, y))
          nrm.push(...nm)
          uv.push(...q(x, y))
        }
      }
  }
  quad((x, y) => [x, y, 0], (x, y) => [x * 100, y * 100], [0, 0, 1])
  quad((x, y) => [1 + x * c, y, -x * s], (x, y) => [140 + x * 80, 20 + y * 80], [s, 0, c])
  return { count: pos.length / 9, pos: new Float32Array(pos), nrm: new Float32Array(nrm), uv: new Float32Array(uv) }
}

const W = 256
const H = 160
/** White paint everywhere, with a red stripe across the door at car height y0..y1 (painted past the door's edge). */
function livery(y0: number, y1: number, fenderStripe: [number, number] | null): Pixels {
  const data = new Uint8ClampedArray(W * H * 4).fill(255)
  const paint = (x0: number, x1: number, ya: number, yb: number): void => {
    for (let y = Math.round(ya); y < Math.round(yb); y++)
      for (let x = x0; x < x1; x++) {
        const o = (y * W + x) * 4
        data[o] = 220
        data[o + 1] = 20
        data[o + 2] = 30
      }
  }
  // On the door, the stripe runs to x = 120: past the door's edge (100), into the gap.
  paint(0, 120, y0 * 100, y1 * 100)
  if (fenderStripe) paint(140, 220, 20 + fenderStripe[0] * 80, 20 + fenderStripe[1] * 80)
  return { data, w: W, h: H }
}

const at = (img: Pixels, x: number, y: number): number[] => {
  const o = (y * img.w + x) * 4
  return [img.data[o], img.data[o + 1], img.data[o + 2], img.data[o + 3]]
}

test('the edge between the panels is a seam; edges inside a panel are not', () => {
  const s = findSeams(panels())
  assert.equal(s.seamCount, 1)
  assert.equal(s.edges.length, 4)
  assert.equal(s.islandCount, 2)
})

test('a stripe that carries on at the same height passes; one that stops or shifts is a break', () => {
  const surf = panels()
  const seams = findSeams(surf)
  const same = checkSeams(surf, seams, livery(0.3, 0.7, [0.3, 0.7]))
  assert.equal(same.broken.length, 0)
  const stops = checkSeams(surf, seams, livery(0.3, 0.7, null))
  assert.equal(stops.broken.length, 1)
  const shifted = checkSeams(surf, seams, livery(0.3, 0.7, [0.45, 0.85]))
  assert.equal(shifted.broken.length, 1)
})

test('the fix carries the stripe onto the fender at the seam and fades back to the fender paint', () => {
  const surf = panels()
  const seams = findSeams(surf)
  const img = livery(0.3, 0.7, null)
  const report = checkSeams(surf, seams, img)
  const map = buildHeal(surf, seams, report, img, { band: 30 })
  assert.ok(map.pixels > 0)
  const layer = healLayer(map, img)!
  assert.ok(layer)
  // Apply the fix over the livery.
  const out = new Uint8ClampedArray(img.data)
  for (let y = 0; y < layer.h; y++)
    for (let x = 0; x < layer.w; x++) {
      const o = (y * layer.w + x) * 4
      const a = layer.data[o + 3] / 255
      const d = ((layer.y + y) * W + layer.x + x) * 4
      for (let k = 0; k < 3; k++) out[d + k] = out[d + k] * (1 - a) + layer.data[o + k] * a
    }
  const fixed = { data: out, w: W, h: H }
  // The door is the larger part, so it is kept and the fender takes the stripe.
  const nearSeam = at(fixed, 142, 20 + 40)
  assert.ok(nearSeam[0] > 200 && nearSeam[1] < 60, `stripe red at the seam on the fender, got ${nearSeam}`)
  // Outside the stripe's height the fender stays white.
  assert.deepEqual(at(fixed, 142, 20 + 8).slice(0, 3), [255, 255, 255])
  // Past the band the fender's own paint is untouched.
  assert.deepEqual(at(fixed, 210, 60).slice(0, 3), [255, 255, 255])
  // Checked again, the seam now matches.
  assert.equal(checkSeams(surf, seams, fixed).broken.length, 0)
})

test('the fix lines up a stripe on a fender folded away from the door', () => {
  const surf = panels(Math.PI / 3)
  const seams = findSeams(surf)
  const img = livery(0.3, 0.7, [0.55, 0.95])
  const report = checkSeams(surf, seams, img)
  assert.equal(report.broken.length, 1)
  const map = buildHeal(surf, seams, report, img, { band: 20 })
  const layer = healLayer(map, img)!
  const o = ((20 + 36 - layer.y) * layer.w + (141 - layer.x)) * 4
  // At car height 0.45 (inside the door's stripe, outside the fender's), the fender's edge turns red.
  assert.ok(layer.data[o] > 200 && layer.data[o + 1] < 60 && layer.data[o + 3] > 200)
})

test('ribbons are drawn for the broken edges only, unless all seams are asked for', () => {
  const surf = panels()
  const seams = findSeams(surf)
  const report = checkSeams(surf, seams, livery(0.3, 0.7, null))
  const r = seamRibbons(surf, seams, report)
  const bad = [...report.bad].filter(Boolean).length
  assert.equal(r.position.length, bad * 18)
  assert.equal(seamRibbons(surf, seams, report, { all: true }).position.length, seams.edges.length * 18)
})

test('a part painted another color all along the seam is a panel edge, not a break', () => {
  const surf = panels()
  const seams = findSeams(surf)
  const img = livery(0, 0, null)
  // The fender all black (trim), the door white.
  for (let y = 20; y < 100; y++)
    for (let x = 140; x < 220; x++) {
      const o = (y * W + x) * 4
      img.data[o] = img.data[o + 1] = img.data[o + 2] = 15
    }
  const r = checkSeams(surf, seams, img)
  assert.equal(r.broken.length, 0)
  assert.equal(r.seams[0].panelEdge, true)
})

test('models from other games (centimeters, Z up, turned) give the same check and fix', () => {
  // The same panels in centimeters with Z up, as iRacing and ACC models often come.
  const m = panels()
  const pos = new Float32Array(m.pos.length)
  const nrm = new Float32Array(m.nrm.length)
  for (let i = 0; i < m.pos.length; i += 3) {
    pos[i] = -m.pos[i] * 100
    pos[i + 1] = m.pos[i + 2] * 100
    pos[i + 2] = m.pos[i + 1] * 100
    nrm[i] = -m.nrm[i]
    nrm[i + 1] = m.nrm[i + 2]
    nrm[i + 2] = m.nrm[i + 1]
  }
  const other: SeamSurface = { count: m.count, pos, nrm, uv: m.uv }
  const img = livery(0.3, 0.7, null)
  const a = buildHeal(m, findSeams(m), checkSeams(m, findSeams(m), img), img, { band: 30 })
  const sb = findSeams(other)
  const rb = checkSeams(other, sb, img)
  assert.equal(rb.broken.length, 1)
  const b = buildHeal(other, sb, rb, img, { band: 30 })
  assert.equal(b.pixels, a.pixels)
  assert.deepEqual(b.bounds, a.bounds)
})

test('the fix leaves the other side alone where the seam already matches', () => {
  const surf = panels()
  const seams = findSeams(surf)
  const img = livery(0.3, 0.7, null)
  // A blue sticker on the fender near the seam (not on it), low down where the door is white too.
  for (let y = 20 + 4; y < 20 + 12; y++)
    for (let x = 146; x < 156; x++) {
      const o = (y * W + x) * 4
      img.data[o] = 20
      img.data[o + 1] = 40
      img.data[o + 2] = 200
    }
  const map = buildHeal(surf, seams, checkSeams(surf, seams, img), img, { band: 30 })
  for (let y = 20 + 4; y < 20 + 12; y++) for (let x = 146; x < 156; x++) assert.equal(map.weight[y * W + x], 0)
  assert.ok(map.weight[(20 + 40) * W + 142] > 200)
})
