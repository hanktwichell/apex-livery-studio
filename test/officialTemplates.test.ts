import { test } from 'node:test'
import assert from 'node:assert/strict'
import { OFFICIAL_TEMPLATE_NAMES, officialTemplateSet, onlyOfficialLmu } from '../src/main/officialTemplates.ts'

test('the built-in list has the 62 official templates', () => {
  assert.equal(OFFICIAL_TEMPLATE_NAMES.length, 62)
  assert.equal(new Set(OFFICIAL_TEMPLATE_NAMES).size, 62)
})

test('only official templates stay in the LMU tab', () => {
  const entries = [
    { source: 'lmu', name: 'Template_GT3_AstonMartinVantage' },
    { source: 'lmu', name: 'template_gt3_astonmartinvantage_2025' },
    { source: 'lmu', name: '18jgr-numbers' },
    { source: 'lmu', name: 'F1 Lineup Predictions' },
    { source: 'library', name: '18jgr-numbers' },
    { source: 'iracing', name: 'porsche992cup' }
  ]
  const kept = onlyOfficialLmu(entries, officialTemplateSet()).map((e) => `${e.source}:${e.name}`)
  assert.deepEqual(kept, ['lmu:Template_GT3_AstonMartinVantage', 'lmu:template_gt3_astonmartinvantage_2025', 'library:18jgr-numbers', 'iracing:porsche992cup'])
})

test('names from the template list are official too', () => {
  const set = officialTemplateSet(['Template_Hypercar_NewCar_2027'])
  assert.equal(onlyOfficialLmu([{ source: 'lmu', name: 'Template_Hypercar_NewCar_2027' }], set).length, 1)
})
