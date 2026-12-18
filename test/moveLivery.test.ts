import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { CLEAR, PointMapper, buildTransfer, fitCars, texelRatio, transferPixels, transformSurface, type TriSurface } from '../src/renderer/src/editor/uvTransfer.ts'

// A toy car: a box 4 long (x), 2 wide (z), 1.2 tall (y), with a lower nose at +x and a tall tail
// at -x so front and back differ. Each face has its own square in the layout, so the left and
// right sides are different places in the file.
type Face = { name: string; corner: (u: number, v: number) => [number, number, number]; cell: [number, number] }

const H = (x: number): number => 0.6 + 0.6 * ((2 - x) / 4) // 1.2 at the tail, 0.6 at the nose
const FACES: Face[] = [
  { name: 'left', corner: (u, v) => [-2 + 4 * u, v * H(-2 + 4 * u), 1], cell: [0, 0] },
  { name: 'right', corner: (u, v) => [2 - 4 * u, v * H(2 - 4 * u), -1], cell: [1, 0] },
  { name: 'top', corner: (u, v) => [-2 + 4 * u, H(-2 + 4 * u), -1 + 2 * v], cell: [2, 0] },
  { name: 'nose', corner: (u, v) => [2, v * H(2), 1 - 2 * u], cell: [0, 1] },
  { name: 'tail', corner: (u, v) => [-2, v * H(-2), -1 + 2 * u], cell: [1, 1] }
]

function toyCar(size: number, n = 10): TriSurface {
  const pos: number[] = []
  const nrm: number[] = []
  const uv: number[] = []
  const cellPx = size / 3
  for (const f of FACES) {
    const put = (u: number, v: number): void => {
      pos.push(...f.corner(u, v))
      nrm.push(0, 0, 0)
      uv.push((f.cell[0] + 0.1 + 0.8 * u) * cellPx, (f.cell[1] + 0.1 + 0.8 * (1 - v)) * cellPx)
    }
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const [u0, u1, v0, v1] = [i / n, (i + 1) / n, j / n, (j + 1) / n]
        put(u0, v0)
        put(u1, v0)
        put(u1, v1)
        put(u0, v0)
        put(u1, v1)
        put(u0, v1)
      }
  }
  // Face normals pointing out of the box.
  const s: TriSurface = { count: pos.length / 9, pos: new Float32Array(pos), nrm: new Float32Array(nrm), uv: new Float32Array(uv) }
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  for (let t = 0; t < s.count; t++) {
    const k = t * 9
    a.fromArray(s.pos, k)
    b.fromArray(s.pos, k + 3)
    c.fromArray(s.pos, k + 6)
    const nn = b.clone().sub(a).cross(c.clone().sub(a)).normalize()
    const mid = a.clone().add(b).add(c).divideScalar(3)
    if (nn.dot(mid.clone().sub(new THREE.Vector3(0, 0.45, 0))) < 0) nn.negate()
    for (let j = 0; j < 3; j++) s.nrm.set([nn.x, nn.y, nn.z], k + j * 3)
  }
  return s
}

function cellAt(x: number, y: number, size: number): [number, number] {
  return [Math.floor(x / (size / 3)), Math.floor(y / (size / 3))]
}

// The same car as a model from another game: Z up, facing the other way, in centimeters,
// a little longer, somewhere else, and with a file half the size.
const OLD = 120
const NEW = 60
const oldCar = toyCar(OLD)
const m = new THREE.Matrix4()
  .makeTranslation(500, -20, 30)
  .multiply(new THREE.Matrix4().makeScale(100, 100, 100))
  .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2))
  .multiply(new THREE.Matrix4().makeRotationY(Math.PI))
  .multiply(new THREE.Matrix4().makeScale(1.1, 1, 1))
const otherGame = transformSurface(toyCar(NEW), m)

test('a car from another game is turned and sized onto the old one, never mirrored', () => {
  const fit = fitCars(oldCar, otherGame)
  assert.ok(fit.error < 0.01, `fit error ${fit.error}`)
  const lined = transformSurface(otherGame, fit.matrix)
  // A point on the new car's left side lands on the old car's left side (z = +1), near the nose.
  const p = new THREE.Vector3(1.5, 0.3, 1).applyMatrix4(new THREE.Matrix4().makeScale(1.1, 1, 1)).applyMatrix4(new THREE.Matrix4().makeRotationY(Math.PI)).applyMatrix4(new THREE.Matrix4().makeRotationX(Math.PI / 2))
  p.multiplyScalar(100).add(new THREE.Vector3(500, -20, 30)).applyMatrix4(fit.matrix)
  assert.ok(Math.abs(p.z - 1) < 0.1, `z ${p.z}`)
  assert.ok(Math.abs(p.x - 1.5) < 0.25, `x ${p.x}`)
  assert.ok(lined.count === otherGame.count)
})

test('paint moves to a file of another size, by the spot on the car', async () => {
  const fit = fitCars(oldCar, otherGame)
  const lined = transformSurface(otherGame, fit.matrix)
  const t = await buildTransfer(oldCar, lined, NEW, NEW, { srcW: OLD, srcH: OLD, clearRest: true, reach: 0.25 })
  assert.equal(t.sw, OLD)
  assert.equal(t.stats.unmatched, 0)
  // Old file: left side red, right side blue, everything else green; a mark outside the car.
  const img = new Uint8ClampedArray(OLD * OLD * 4)
  for (let y = 0; y < OLD; y++)
    for (let x = 0; x < OLD; x++) {
      const [cx, cy] = cellAt(x, y, OLD)
      const o = (y * OLD + x) * 4
      if (cx === 0 && cy === 0) img[o] = 255
      else if (cx === 1 && cy === 0) img[o + 2] = 255
      else img[o + 1] = 255
      img[o + 3] = 255
    }
  const out = transferPixels(t, img)
  const px = (x: number, y: number): number[] => Array.from(out.slice((y * NEW + x) * 4, (y * NEW + x) * 4 + 4))
  // The new file's left side square (cell 0,0) is red, its right side blue.
  assert.deepEqual(px(10, 10), [255, 0, 0, 255])
  assert.deepEqual(px(30, 10), [0, 0, 255, 255])
  assert.deepEqual(px(50, 10), [0, 255, 0, 255])
  // Off the new car nothing of the old file is left behind.
  assert.equal(t.src[58 * NEW + 58], CLEAR)
  assert.equal(px(58, 58)[3], 0)
})

test('logos keep their size on the car in a file of another size', () => {
  const fit = fitCars(oldCar, otherGame)
  const lined = transformSurface(otherGame, fit.matrix)
  const k = texelRatio(oldCar, lined)
  // The new file is half the size, and the new car a little longer: about 0.45 of the old pixels per unit.
  assert.ok(k > 0.4 && k < 0.5, `ratio ${k}`)
  const mapper = new PointMapper(oldCar, lined, OLD, OLD, undefined, { reach: 0.25, baseScale: k })
  // A logo in the middle of the old left side.
  const cell = OLD / 3
  const p = mapper.place(cell * 0.5, cell * 0.5, 6)
  assert.ok(p)
  const [cx, cy] = cellAt(p.x, p.y, NEW)
  assert.deepEqual([cx, cy], [0, 0])
  assert.ok(Math.abs(p.rot) < 3, `rot ${p.rot}`)
  assert.ok(p.scale > 0.35 && p.scale < 0.6, `scale ${p.scale}`)
})
