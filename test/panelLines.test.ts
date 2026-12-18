import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_PANEL_OPTIONS, KIND_CREASE, KIND_OPEN, KIND_SEAM, countKept, findPanelEdges, type PanelSurface } from '../src/renderer/src/three/panelLines.ts'

// Builds a triangle soup from quads: each quad is 4 corners [x, y, z] with 4 UVs in pixels.
function soup(quads: { p: number[][]; uv: number[][] }[]): PanelSurface {
  const pos: number[] = []
  const uv: number[] = []
  for (const q of quads) {
    for (const tri of [
      [0, 1, 2],
      [0, 2, 3]
    ]) {
      for (const i of tri) {
        pos.push(...q.p[i])
        uv.push(...q.uv[i])
      }
    }
  }
  return { count: pos.length / 9, pos: new Float32Array(pos), uv: new Float32Array(uv) }
}

test('a flat sheet has open edges on its border only', () => {
  const s = soup([{ p: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]], uv: [[0, 0], [100, 0], [100, 100], [0, 100]] }])
  const e = findPanelEdges(s)
  assert.equal(e.count, 4)
  for (let i = 0; i < e.count; i++) assert.equal(e.kind[i], KIND_OPEN)
})

test('a fold at 90 degrees is a crease, a gentle one is not', () => {
  const sheet = (bend: number) => {
    const c = Math.cos(bend)
    const s = Math.sin(bend)
    return soup([
      { p: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]], uv: [[0, 0], [100, 0], [100, 100], [0, 100]] },
      { p: [[1, 0, 0], [1 + c, 0, s], [1 + c, 1, s], [1, 1, 0]], uv: [[100, 0], [200, 0], [200, 100], [100, 100]] }
    ])
  }
  const sharp = findPanelEdges(sheet(Math.PI / 2))
  const creases = [...sharp.kind].filter((k) => k & KIND_CREASE)
  assert.equal(creases.length, 1)
  assert.ok(Math.abs(sharp.angle[[...sharp.kind].indexOf(KIND_CREASE)] - 90) < 0.01)
  assert.equal(countKept(sharp, DEFAULT_PANEL_OPTIONS), 7)
  const soft = findPanelEdges(sheet(0.1))
  assert.equal([...soft.kind].filter((k) => k & KIND_CREASE).length, 0)
})

test('a fold is measured the same when one triangle is wound the other way', () => {
  const s = soup([
    { p: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]], uv: [[0, 0], [100, 0], [100, 100], [0, 100]] },
    // Flat continuation, wound backwards.
    { p: [[1, 0, 0], [1, 1, 0], [2, 1, 0], [2, 0, 0]], uv: [[100, 0], [100, 100], [200, 100], [200, 0]] }
  ])
  const e = findPanelEdges(s)
  assert.equal([...e.kind].filter((k) => k & KIND_CREASE).length, 0)
})

test('a shared edge cut on the template is an island border drawn at both places', () => {
  const s = soup([
    { p: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]], uv: [[0, 0], [100, 0], [100, 100], [0, 100]] },
    { p: [[1, 0, 0], [2, 0, 0], [2, 1, 0], [1, 1, 0]], uv: [[300, 0], [400, 0], [400, 100], [300, 100]] }
  ])
  const e = findPanelEdges(s)
  const seams = [...e.kind].map((k, i) => [k, i]).filter(([k]) => k & KIND_SEAM)
  assert.equal(seams.length, 2)
  const xs = seams.map(([, i]) => e.seg[i * 4]).sort((a, b) => a - b)
  assert.deepEqual(xs, [100, 300])
  assert.equal(countKept(e, { ...DEFAULT_PANEL_OPTIONS, seams: false }), 6)
  assert.equal(countKept(e, { ...DEFAULT_PANEL_OPTIONS, seams: true }), 8)
})

test('an edge stretched far across the template is dropped', () => {
  const quads = []
  for (let i = 0; i < 6; i++) quads.push({ p: [[i, 0, 0], [i + 1, 0, 0], [i + 1, 1, 0], [i, 1, 0]], uv: [[i * 100, 0], [i * 100 + 100, 0], [i * 100 + 100, 100], [i * 100, 100]] })
  // A small separate piece whose UVs reach across the whole sheet.
  quads.push({ p: [[0, 5, 0], [0.1, 5, 0], [0.1, 5.1, 0], [0, 5.1, 0]], uv: [[0, 500], [3000, 500], [3000, 520], [0, 520]] })
  const e = findPanelEdges(soup(quads))
  for (let i = 0; i < e.count; i++) assert.ok(Math.hypot(e.seg[i * 4 + 2] - e.seg[i * 4], e.seg[i * 4 + 3] - e.seg[i * 4 + 1]) < 1000)
})
