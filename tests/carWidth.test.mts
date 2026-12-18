import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { carWidth } from '../src/renderer/src/three/carWidth.ts'

// A box the size of a race car: 4.8 long, 2.0 wide, 1.1 high.
function box(lx: number, ly: number, lz: number, cx = 0, cz = 0): Float32Array {
  const out: number[] = []
  for (const x of [-lx / 2, lx / 2]) for (const y of [0, ly]) for (const z of [-lz / 2, lz / 2]) out.push(x + cx, y, z + cz)
  return new Float32Array(out)
}

test('an LMU car with its width along z keeps z', () => {
  const w = carWidth(box(4.8, 1.1, 2.0, 0, 0.3), new THREE.Matrix4())
  assert.equal(w.axis, 2)
  assert.ok(Math.abs(w.center - 0.3) < 1e-6)
})

test('a car turned to face along z has its width along x', () => {
  const w = carWidth(box(2.0, 1.1, 4.8, -0.2, 0), new THREE.Matrix4())
  assert.equal(w.axis, 0)
  assert.ok(Math.abs(w.center + 0.2) < 1e-6)
})

test('the model turn counts: the same box turned a quarter swaps the axis', () => {
  const m = new THREE.Matrix4().makeRotationY(Math.PI / 2)
  assert.equal(carWidth(box(4.8, 1.1, 2.0), m).axis, 0)
  assert.equal(carWidth(box(2.0, 1.1, 4.8), m).axis, 2)
})
