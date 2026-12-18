import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, mkdirSync, existsSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { copyModel, safeRef } from '../src/main/accFiles.ts'
import { ACC_CARS, accCarForPath, accFolderName } from '../src/shared/accCars.ts'

test('every ACC car has its own number', () => {
  assert.equal(new Set(ACC_CARS.map((c) => c.modelType)).size, ACC_CARS.length)
  assert.equal(ACC_CARS.find((c) => c.modelType === 36)?.name, 'Ford Mustang GT3')
})

test('a path in the ACC library tells its car', () => {
  const car = ACC_CARS.find((c) => c.modelType === 34)!
  const p = join('Documents', 'Apex Livery Studio', 'ACC', accFolderName(car), 'model', 'car.glb')
  assert.equal(accCarForPath(p)?.modelType, 34)
  assert.equal(accCarForPath(join('Documents', 'other', 'car.glb')), undefined)
})

test('references outside the model folder are not followed', () => {
  assert.equal(safeRef('/m', 'car.bin'), 'car.bin')
  assert.equal(safeRef('/m', './tex/body%20a.png'), join('tex', 'body a.png'))
  assert.equal(safeRef('/m', '../secret.txt'), null)
  assert.equal(safeRef('/m', '/etc/passwd'), null)
  assert.equal(safeRef('/m', 'data:application/octet-stream;base64,AA=='), null)
  assert.equal(safeRef('/m', 'https://example.com/a.bin'), null)
})

test('a glTF is copied with its buffers and images', async () => {
  const src = mkdtempSync(join(tmpdir(), 'acc-src-'))
  mkdirSync(join(src, 'tex'))
  writeFileSync(join(src, 'car.bin'), 'bin')
  writeFileSync(join(src, 'tex', 'body.png'), 'png')
  writeFileSync(join(src, 'car.gltf'), JSON.stringify({ buffers: [{ uri: 'car.bin' }], images: [{ uri: 'tex/body.png' }, { uri: 'gone.png' }, { uri: '../escape.png' }] }))
  const dest = join(mkdtempSync(join(tmpdir(), 'acc-dst-')), 'model')
  const r = await copyModel(join(src, 'car.gltf'), dest)
  assert.equal(r.path, join(dest, 'car.gltf'))
  assert.deepEqual(r.missing, ['gone.png'])
  assert.ok(existsSync(join(dest, 'car.bin')))
  assert.ok(existsSync(join(dest, 'tex', 'body.png')))
})

test('an OBJ is copied with its material and textures', async () => {
  const src = mkdtempSync(join(tmpdir(), 'acc-src-'))
  writeFileSync(join(src, 'car.obj'), 'mtllib car.mtl\nv 0 0 0\n')
  writeFileSync(join(src, 'car.mtl'), 'newmtl body\nmap_Kd body.png\n')
  writeFileSync(join(src, 'body.png'), 'png')
  const dest = join(mkdtempSync(join(tmpdir(), 'acc-dst-')), 'model')
  const r = await copyModel(join(src, 'car.obj'), dest)
  assert.deepEqual(r.missing, [])
  assert.ok(existsSync(join(dest, 'car.mtl')))
  assert.ok(existsSync(join(dest, 'body.png')))
})
