import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  ACC_PRESETS,
  accMaterialFor,
  accMaterialJson,
  accPresetOf,
  findPaints,
  fromRow,
  iracingSpecId,
  lmuRegionFor,
  paintById,
  paintId,
  paintLabel,
  paintSwatches,
  parseAccMaterial
} from '../src/renderer/src/editor/carPaints.ts'
import { CAR_PAINT_DATA } from '../src/renderer/src/editor/carPaintData.ts'

const CAR_PAINTS = CAR_PAINT_DATA.map(fromRow)
const PAINT_MAKES = [...new Set(CAR_PAINTS.map((p) => p.make))]
const find = (q: string, make = '', type: Parameters<typeof findPaints>[3] = '') => findPaints(CAR_PAINTS, q, make, type)

test('every paint has a make, a name, a color and a source page', () => {
  assert.ok(CAR_PAINTS.length > 200)
  for (const p of CAR_PAINTS) {
    assert.ok(p.make && p.name, JSON.stringify(p))
    assert.match(p.hex, /^#[0-9a-f]{6}$/)
    assert.match(p.source, /^https:\/\//)
  }
  assert.ok(PAINT_MAKES.includes('Porsche') && PAINT_MAKES.includes('BMW') && PAINT_MAKES.includes('Ferrari'))
  const ids = CAR_PAINTS.map(paintId)
  assert.equal(new Set(ids).size, ids.length, 'paint ids are unique')
})

test('search finds a paint by name, by code and by make', () => {
  const miami = find('miami blue')
  assert.equal(miami[0].name, 'Miami Blue')
  assert.equal(find('M5C')[0].name, 'Miami Blue', 'an exact paint code ranks first')
  assert.ok(find('', 'Ferrari').every((p) => p.make === 'Ferrari'))
  assert.ok(find('rosso corsa')[0].hex === '#d40000')
  assert.ok(find('', '', 'matte').every((p) => p.type === 'matte'))
  assert.ok(find('frozen').every((p) => p.type === 'matte'), 'Frozen paints are matte')
  assert.equal(find('nothing like this').length, 0)
})

test('labels, ids and swatches', () => {
  const p = find('M5C')[0]
  assert.equal(paintLabel(p), 'Miami Blue (M5C)')
  assert.equal(paintById(CAR_PAINTS, paintId(p)), p)
  assert.deepEqual(paintSwatches([p]), [{ hex: p.hex, name: 'Miami Blue (M5C)' }])
})

test('iRacing: each paint type has its spec map preset', () => {
  assert.equal(iracingSpecId('solid'), 'gloss')
  for (const t of ['metallic', 'pearl', 'matte', 'satin', 'chrome'] as const) assert.equal(iracingSpecId(t), t)
})

test('LMU: only the black region takes metallic paint; matte and chrome use the free regions', () => {
  assert.deepEqual(lmuRegionFor('solid'), { region: 'black', finish: 'gloss' })
  assert.deepEqual(lmuRegionFor('metallic'), { region: 'black', finish: 'metallic' })
  assert.deepEqual(lmuRegionFor('pearl'), { region: 'black', finish: 'metallic' })
  assert.deepEqual(lmuRegionFor('matte'), { region: 'blue', finish: 'matte' })
  assert.deepEqual(lmuRegionFor('chrome'), { region: 'green', finish: 'chrome' })
})

test('ACC: decals.json is written the way ACC writes it, and read back', () => {
  const m = accMaterialFor('metallic')
  const text = accMaterialJson(m)
  assert.equal(text, '{\n\t"baseRoughness": 0.3,\n\t"clearCoat": 1,\n\t"clearCoatRoughness": 0,\n\t"metallic": 0.7\n}')
  assert.deepEqual(parseAccMaterial(new TextEncoder().encode(text)), m)
  assert.equal(accPresetOf(m)?.id, 'metallic')
  assert.equal(accPresetOf({ baseRoughness: 0.12, clearCoat: 1, clearCoatRoughness: 0, metallic: 0 }), undefined)
  // ACC's own files can be UTF-16.
  const u16 = new Uint8Array([0xff, 0xfe, ...Array.from(text).flatMap((c) => [c.charCodeAt(0), 0])])
  assert.deepEqual(parseAccMaterial(u16), m)
  assert.equal(parseAccMaterial(new TextEncoder().encode('{"metallic": 1}')), null)
  for (const p of ACC_PRESETS) for (const v of Object.values(p.m)) assert.ok(v >= 0 && v <= 1)
})
