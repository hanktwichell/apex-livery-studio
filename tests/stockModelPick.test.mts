import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CATALOG_CARS } from '../src/renderer/src/three/carCatalog.ts'
import { orderStockModels, stockLiveryIsElms, stockLiveryYear } from '../src/renderer/src/three/stockModelPick.ts'

// Entries as the stock livery list has them (stock archive commit 3280f089cd58).
const CAD = ['Cadillac_V-lmdh_2023__CadV__GS_A2A2B.glb', 'Cadillac_V-lmdh_2023__CadV__GS_B2B2B.glb', 'Cadillac_V-lmdh_2023__CadV_EVO26.glb']
const first = (id: string, descriptions: string[], models: string[]): string => orderStockModels({ id, descriptions, models }, CATALOG_CARS).order[0]

test('a 2026 Cadillac livery gets the 2026 EVO car, not the first model in the folder', () => {
  assert.equal(first('Cadillac_V-lmdh_2023/101_26_wtr_lm', ['Cadillac WTR 2026 #101:LM'], CAD), 'Cadillac_V-lmdh_2023__CadV_EVO26.glb')
  assert.equal(first('Cadillac_V-lmdh_2023/12_26_jota_lm', ['Cadillac Hertz Team Jota 2026 #12:LM'], CAD), 'Cadillac_V-lmdh_2023__CadV_EVO26.glb')
  const r = orderStockModels({ id: 'Cadillac_V-lmdh_2023/101_26_wtr_lm', descriptions: ['Cadillac WTR 2026 #101:LM'], models: CAD }, CATALOG_CARS)
  assert.equal(r.exact, true)
})

test('each season gets its own model, and a livery with no year the first one', () => {
  assert.equal(first('Cadillac_V-lmdh_2023/101_25_wtr_lm', ['Cadillac WTR 2025 #101:LM'], CAD), 'Cadillac_V-lmdh_2023__CadV__GS_B2B2B.glb')
  assert.equal(first('Cadillac_V-lmdh_2023/2_24_cadillac_lm', ['Cadillac Racing 2024 #2:LM'], CAD), 'Cadillac_V-lmdh_2023__CadV__GS_A2A2B.glb')
  assert.equal(first('Cadillac_V-lmdh_2023/3_cadillac', ['Cadillac Racing #3:LM'], CAD), 'Cadillac_V-lmdh_2023__CadV__GS_A2A2B.glb')
  // 2023 is before any model: the oldest one.
  assert.equal(first('Cadillac_V-lmdh_2023/397_23_vlmdh', ['VLMDH Custom Team 2023 #397'], CAD), 'Cadillac_V-lmdh_2023__CadV__GS_A2A2B.glb')
})

test('the year comes from the file name when the game name has none', () => {
  assert.equal(stockLiveryYear({ id: 'Vantage_AMR_GT3Evo_2024/397_24_amv', descriptions: ['AMR GT3 Custom Team #397'], models: [] }), 2024)
  assert.equal(stockLiveryYear({ id: '911GT3R_2024/397_25elms_911gt3r', descriptions: [], models: [] }), 2025)
  assert.equal(stockLiveryYear({ id: 'Toyota_GR10_2023/7_toyotalm', descriptions: ['Toyota Gazoo Racing #7:LM'], models: [] }), null)
})

test('a season with no model of its own gets the newest one before it', () => {
  const tm = ['Toyota_GR10_2023__GR10.glb', 'Toyota_GR10_2023__GR10_26.glb']
  // The GR010 model is the 2025 car; a 2024 livery would otherwise land on the 2026 TR010.
  assert.equal(first('Toyota_GR10_2023/7_24_toyota_lm', ['Toyota Gazoo Racing 2024 #7:LM'], tm), 'Toyota_GR10_2023__GR10.glb')
  assert.equal(first('Toyota_GR10_2023/7_26_toyota_lm', ['Toyota Gazoo Racing 2026 #7:LM'], tm), 'Toyota_GR10_2023__GR10_26.glb')
  const bmw = ['BMW_M4_LMGT3_2023__BMW_M4_GT3__GS_BAA.glb', 'BMW_M4_LMGT3_2023__BMW_M4_GT3__GS_DBA.glb']
  assert.equal(first('BMW_M4_LMGT3_2023/46_25_wrt_lm', ['Team WRT 2025 #46:LM'], bmw), 'BMW_M4_LMGT3_2023__BMW_M4_GT3__GS_BAA.glb')
  assert.equal(first('BMW_M4_LMGT3_2023/69_26_wrt_lm', ['Team WRT 2026 #69:LM'], bmw), 'BMW_M4_LMGT3_2023__BMW_M4_GT3__GS_DBA.glb')
})

test('ELMS liveries get the ELMS car and WEC liveries the WEC car', () => {
  const f = ['Ferrari_296GT3_2023__F296GT3_ELMS__GS_ACBBB.glb', 'Ferrari_296GT3_2023__F296GT3_ELMS__GS_AEBAB.glb', 'Ferrari_296GT3_2023__F296GT3__GS_AAAAA.glb', 'Ferrari_296GT3_2023__F296GT3__GS_AEBAB.glb', 'Ferrari_296GT3_2023__F296GT3__GS_ALCBC.glb']
  assert.equal(first('Ferrari_296GT3_2023/50_26_afcorse_elms', ['AF Corse 2026 #50:ELMS'], f), 'Ferrari_296GT3_2023__F296GT3_ELMS__GS_ACBBB.glb')
  assert.equal(first('Ferrari_296GT3_2023/50_25_afcorse_elms', ['AF Corse 2025 #50:ELMS'], f), 'Ferrari_296GT3_2023__F296GT3_ELMS__GS_AEBAB.glb')
  assert.equal(first('Ferrari_296GT3_2023/21_26_afcorse_lm', ['AF Corse 2026 #21:LM'], f), 'Ferrari_296GT3_2023__F296GT3__GS_ALCBC.glb')
  assert.equal(first('Ferrari_296GT3_2023/21_25_afcorse_lm', ['AF Corse 2025 #21:LM'], f), 'Ferrari_296GT3_2023__F296GT3__GS_AEBAB.glb')
  assert.equal(first('Ferrari_296GT3_2023/155_24_spiritofrace_lm', ['Spirit of Race 2024 #155:LM'], f), 'Ferrari_296GT3_2023__F296GT3__GS_AAAAA.glb')
  assert.equal(stockLiveryIsElms({ id: 'Corvette_Z06GT3R_2023/397_25elms_z06gt3r', descriptions: ['Z06 Custom Team 2025 #397'], models: [] }), true)
  assert.equal(stockLiveryIsElms({ id: 'Corvette_Z06GT3R_2023/33_26_tfsport_lm', descriptions: ['TF Sport 2026 #33:LM'], models: [] }), false)
})

test('a car with one model, or models not in the catalog, keeps them in order', () => {
  assert.deepEqual(orderStockModels({ id: 'X/1_26_a', descriptions: [], models: ['ADESS_AD25_2026__AD25.glb'] }, CATALOG_CARS), { order: ['ADESS_AD25_2026__AD25.glb'], exact: true })
  assert.deepEqual(orderStockModels({ id: 'X/1_26_a', descriptions: [], models: ['a.glb', 'b.glb'] }, CATALOG_CARS).order, ['a.glb', 'b.glb'])
})
