// Run from the repo root with Node 24. Skip image decoding, but keep texture bindings.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { prepareLmuMaterials } from '../src/renderer/src/three/lmuMaterials.ts'

globalThis.self = globalThis
globalThis.createImageBitmap = async () => ({ width: 1, height: 1 })
const catalog = JSON.parse(fs.readFileSync('models/catalog.json'))
let paint = 0, mapped = 0, tuned = 0
for (const car of catalog) {
  const b = fs.readFileSync('models/' + car.file)
  const { scene } = await new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), '')
  const original = new Map()
  scene.traverse(p => {
    if (p.isMesh) original.set(p, [p.material.map, p.material.roughness])
  })
  prepareLmuMaterials(scene)
  const found = new Set()
  for (const [p, [map, roughness]] of original) {
    const m = p.material
    if (car.paint.includes(m.name)) {
      assert.equal(p.userData.role, 'livery', car.file)
      assert.ok(p.geometry.getAttribute('uv'))
      found.add(m.name)
      paint++
    } else {
      assert.equal(p.userData.role, 'original', car.file + ' ' + m.name)
      assert.equal(m.map, map)
      if (map) mapped++
      if (m.roughness !== roughness) tuned++
    }
  }
  assert.deepEqual(found, new Set(car.paint), car.file)
}
console.log({ cars: catalog.length, paint, mapped, tuned })
