import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { gameTireBrand, isTirePart, resolveTireBrand, wheelFrames } from '../src/renderer/src/three/tireFit.ts'

// A tire 0.71 m across on a 0.46 m rim, 0.3 m wide, its axle along z.
function tire(cx = 0, cy = 0.355, cz = 0): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.355, 0.355, 0.3, 48, 1, true)
  const inner = new THREE.CylinderGeometry(0.23, 0.23, 0.3, 48, 1, true)
  const m = new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(cx, cy, cz)
  const merged = new THREE.BufferGeometry()
  const pos = [...g.applyMatrix4(m).getAttribute('position').array, ...inner.applyMatrix4(m).getAttribute('position').array]
  merged.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  return merged
}

function merge(gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = []
  for (const g of gs) pos.push(...g.getAttribute('position').array)
  const out = new THREE.BufferGeometry()
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  return out
}

test('one tire gives one wheel with its axle and radii', () => {
  const [w, ...rest] = wheelFrames(tire(1.4, 0.355, 0.8))
  assert.equal(rest.length, 0)
  assert.ok(Math.abs(w.axis.z) === 1)
  assert.ok(w.center.distanceTo(new THREE.Vector3(1.4, 0.355, 0.8)) < 1e-3)
  assert.ok(Math.abs(w.rIn - 0.23) < 0.01)
  assert.ok(Math.abs(w.rOut - 0.355) < 0.01)
})

test('four tires in one part are split into four wheels', () => {
  const g = merge([tire(1.4, 0.355, 0.8), tire(1.4, 0.355, -0.8), tire(-1.3, 0.355, 0.8), tire(-1.3, 0.355, -0.8)])
  const ws = wheelFrames(g)
  assert.equal(ws.length, 4)
  for (const w of ws) {
    assert.ok(Math.abs(w.axis.z) === 1)
    assert.ok(Math.abs(w.rOut - 0.355) < 0.01)
  }
})

test('the game picks the tire', () => {
  assert.equal(gameTireBrand('lmu', 'Template_HYPER_Porsche963 Porsche_963_2023__P963__GS_G2HA'), 'michelin')
  assert.equal(gameTireBrand('lmu', 'Template_GT3_BMWM4LMGT3 BMW_M4_LMGT3_2023'), 'goodyear')
  assert.equal(gameTireBrand('lmu', 'Template_LMP2_Oreca07'), 'goodyear')
  assert.equal(gameTireBrand('lmu', 'Template_LMP3_Ligier_JSP325'), 'michelin')
  assert.equal(gameTireBrand('lmu', 'Template_GTE_Ferrari488'), 'michelin')
  assert.equal(gameTireBrand('acc', 'bmw_m4_gt3'), 'pirelli')
  assert.equal(gameTireBrand('iracing', 'stockcars2 camaro2022'), 'goodyear')
  assert.equal(gameTireBrand('iracing', 'porsche963gtp'), 'michelin')
  assert.equal(resolveTireBrand('off', 'lmu', ''), null)
  assert.equal(resolveTireBrand('pirelli', 'lmu', 'Template_HYPER_Porsche963'), 'pirelli')
})

test('tire parts are found by role or LMU name', () => {
  assert.ok(isTirePart('963_tire_LF_lod0_2.gmt LM101_TIRE', 'original'))
  assert.ok(isTirePart('M4_LMGT3_TIRE_FL_LOD0.gmt LM100_TIRE_GTE', 'original'))
  assert.ok(!isTirePart('M4_LMGT3_INT_RUBBER_LOD0.gmt M4GT3_INT_PLASTICFABRIC', 'original'))
  assert.ok(!isTirePart('963_tire_LF', 'livery'))
  assert.ok(isTirePart('wheel_fl', 'tyre'))
})

test('LMU Hypercars get a compound color, other cars the brand colors', async () => {
  const { resolveTireLook } = await import('../src/renderer/src/three/tireFit.ts')
  assert.deepEqual(resolveTireLook('auto', 'auto', 'lmu', 'Template_HYPER_Porsche963'), { brand: 'michelin', compound: 'medium' })
  assert.deepEqual(resolveTireLook('auto', 'auto', 'lmu', 'Template_GT3_BMWM4LMGT3'), { brand: 'goodyear', compound: null })
  assert.deepEqual(resolveTireLook('auto', 'auto', 'lmu', 'Template_LMP3_Ligier_JSP325'), { brand: 'michelin', compound: null })
  assert.deepEqual(resolveTireLook('auto', 'hard', 'lmu', 'Template_HYPER_Porsche963'), { brand: 'michelin', compound: 'hard' })
  assert.deepEqual(resolveTireLook('auto', 'plain', 'lmu', 'Template_HYPER_Porsche963'), { brand: 'michelin', compound: null })
  assert.deepEqual(resolveTireLook('auto', 'auto', 'acc', 'bmw_m4_gt3'), { brand: 'pirelli', compound: null })
  assert.equal(resolveTireLook('off', 'auto', 'lmu', 'Template_HYPER_Porsche963'), null)
})
