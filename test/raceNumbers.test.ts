import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { NUMBER_SPOTS, mirrorSpot, spotLabel, spotSize, type SpotAnchor } from '../src/renderer/src/editor/raceNumbers.ts'

const near = (a: number, b: number, eps = 1e-6): void => assert.ok(Math.abs(a - b) < eps, `${a} is not ${b}`)

test('a number fills the part by its height, or by its width when it is wide', () => {
  const img = { w: 200, h: 100 }
  const ink = { w: 160, h: 80 }
  // Tall room: the height decides. Digits 0.6 x 0.5 = 0.3 high, picture 0.3 / 80 * 100.
  const a = spotSize({ h: 0.5, w: 2 }, Infinity, img, ink, 0.6)
  near(a.height, (0.5 * 0.6 * 100) / 80)
  near(a.width, a.height * 2)
  // Narrow room: the width decides.
  const b = spotSize({ h: 0.5, w: 0.4 }, Infinity, img, ink, 0.6)
  near((b.width * ink.w) / img.w, 0.4 * 0.6)
  // A crease close by caps the whole picture.
  const c = spotSize({ h: 0.5, w: 2 }, 0.2, img, ink, 0.6)
  near(c.height, 0.2 * 0.95)
})

test('spot names; the sides are marked for stock cars', () => {
  const side = NUMBER_SPOTS.find((s) => s.id === 'side:left')!
  const nose = NUMBER_SPOTS.find((s) => s.id === 'nose')!
  assert.equal(spotLabel(side, 'gt'), 'Left Side (stock cars)')
  assert.equal(spotLabel(side, 'prototype'), 'Left Side (stock cars)')
  assert.equal(spotLabel(nose, 'gt'), 'Hood')
  assert.equal(spotLabel(nose, 'prototype'), 'Nose')
  assert.ok(NUMBER_SPOTS.filter((s) => s.proto).every((s) => s.id.startsWith('fin')))
})

test('a side spot mirrors to the same place on the other side', () => {
  // Two side panels of a box car, 2 wide (z from -1 to 1), one triangle each way.
  const tri = (pts: number[][], n: number[]) => ({ pts, n })
  const tris = [
    tri([[0, 0, 1], [1, 0, 1], [0, 1, 1]], [0, 0, 1]),
    tri([[0, 0, -1], [0, 1, -1], [1, 0, -1]], [0, 0, -1]),
    tri([[3, 0, -1], [3, 1, -1], [4, 0, -1]], [0, 0, -1])
  ]
  const surf = {
    count: tris.length,
    pos: new Float32Array(tris.flatMap((t) => t.pts.flat())),
    nrm: new Float32Array(tris.flatMap((t) => [...t.n, ...t.n, ...t.n])),
    uv: new Float32Array(tris.flatMap((_, i) => [i * 10, 0, i * 10 + 5, 0, i * 10, 5]))
  }
  // Car space is the model's: +x front, z across, right side at +z.
  const parts = { style: 'gt', autoStyle: 'gt', surfaces: [], frame: {}, axes: { fwd: [1, 0, 0], up: [0, 1, 0], right: [0, 0, 1] } }
  const a: SpotAnchor = {
    hit: { tri: 0, point: new THREE.Vector3(1 / 3, 1 / 3, 1), normal: new THREE.Vector3(0, 0, 1), x: 1, y: 1 },
    up: new THREE.Vector3(0, 1, 0),
    room: { h: 1, w: 1 },
    flat: 1,
    part: 'door:right',
    size: 1
  }
  // @ts-expect-error a stand-in for the Surface and CarParts with the fields mirrorSpot reads
  const m = mirrorSpot(surf, parts, new THREE.Matrix4(), a)!
  assert.equal(m.hit.tri, 1)
  assert.equal(m.part, 'door:left')
  near(m.hit.point.z, -1)
  near(m.hit.normal.z, -1)
  near(m.hit.x, 10 + 5 / 3)
})
