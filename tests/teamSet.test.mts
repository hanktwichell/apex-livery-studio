import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cellColor, fillText, parseRoster, rowAccent, rowLabel, lmuRowName } from '../src/renderer/src/editor/roster.ts'
import { NAME_SPOTS } from '../src/renderer/src/editor/raceNumbers.ts'
import { readmeText } from '../src/renderer/src/editor/sharePackage.ts'

const table = parseRoster('number\tdriver 1\tdriver 2\tdriver 3\tteam\taccent\tfile\n7\tK. Estre\tL. Vanthoor\t\tPorsche Penske\t#d5001c\tpenske_7\n6\tM. Campbell\t\t\tPorsche Penske\t1e5bc6\t\n')

test('a name board drops the lines of drivers a car does not have', () => {
  const board = '{driver 1}\n{driver 2}\n{driver 3}'
  const v1 = Object.fromEntries(table.columns.map((c, i) => [c.replace(/ /g, '_'), table.rows[0][i]]))
  assert.equal(fillText(board, v1), 'K. Estre\nL. Vanthoor')
  const v2 = Object.fromEntries(table.columns.map((c, i) => [c.replace(/ /g, '_'), table.rows[1][i]]))
  assert.equal(fillText(board, v2), 'M. Campbell')
  // A field with no column stays as it is; text around fields stays.
  assert.equal(fillText('#{number}\n{sponsor}', { number: '7' }), '#7\n{sponsor}')
  // One line text is filled as before.
  assert.equal(fillText('{team}', { team: '' }), '')
})

test('accent colors are read from the accent column', () => {
  assert.equal(cellColor('#D5001C'), '#d5001c')
  assert.equal(cellColor('1e5bc6'), '#1e5bc6')
  assert.equal(cellColor('#fff'), '#ffffff')
  assert.equal(cellColor('red'), '')
  assert.equal(rowAccent(table, 0), '#d5001c')
  assert.equal(rowAccent(table, 1), '#1e5bc6')
})

test('rows are named by number and first driver, files by the file column', () => {
  assert.equal(rowLabel(table, 0), '#7 K. Estre')
  assert.equal(lmuRowName(table, 0, 'design'), 'penske_7')
  assert.equal(lmuRowName(table, 1, 'design'), 'design_6')
})

test('name spots sit high on the sides and on the windshield banner', () => {
  const left = NAME_SPOTS.find((s) => s.id === 'name:left')!
  assert.equal(left.face, 'left')
  assert.ok((left.at ?? 0.5) > 0.5)
  assert.deepEqual(NAME_SPOTS.find((s) => s.id === 'banner')!.parts('gt'), ['banner'])
})

test('an ACC share package says where decals.png goes', () => {
  const t = readmeText({ name: 'penske_7', designer: 'Hank', notes: '', size: 2048, psd: false, flat: true, renders: false }, { game: 'acc', name: 'penske_7', car: 'Porsche 992 GT3 R', files: ['penske_7/decals.png'], hasRegion: false, hasSpec: false }, '2026-12-18')
  assert.match(t, /Customs/)
  assert.match(t, /decals\.png/)
  assert.match(t, /customSkinName/)
  assert.doesNotMatch(t, /UserData\\Liveries/)
})

import { flagCode, flagSegments, stripFlags } from '../src/renderer/src/editor/roster.ts'

const CODES = ['fr', 'gb', 'gb-eng', 'de', 'nl', 'dk', 'us', 'jp', 'ch', 'mc']

test('a flag is found from a code, a three letter code or a country name', () => {
  assert.equal(flagCode('FR', CODES), 'fr')
  assert.equal(flagCode('fra', CODES), 'fr')
  assert.equal(flagCode('GER', CODES), 'de')
  assert.equal(flagCode('NED', CODES), 'nl')
  assert.equal(flagCode('Denmark', CODES), 'dk')
  assert.equal(flagCode('England', CODES), 'gb-eng')
  assert.equal(flagCode('UK', CODES), 'gb')
  assert.equal(flagCode('Atlantis', CODES), '')
  assert.equal(flagCode('', CODES), '')
})

test('flag fields fill as markers the type draws, and lines with nothing are left out', () => {
  const board = '{flag 1} {driver 1}\n{flag 2} {driver 2}\n{flag 3} {driver 3}'
  const text = fillText(board, { flag_1: 'AUS', driver_1: 'M. CAMPBELL', flag_2: 'DEN', driver_2: 'M. CHRISTENSEN', flag_3: '', driver_3: '' })
  assert.equal(stripFlags(text), 'M. CAMPBELL\nM. CHRISTENSEN')
  const segs = flagSegments(text.split('\n')[0])
  assert.deepEqual(segs.map((s) => s.flag ?? s.text), ['AUS', ' M. CAMPBELL'])
})
