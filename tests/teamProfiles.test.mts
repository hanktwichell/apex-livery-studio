import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fieldKey, fillText, parseRoster, rowValues, lmuRowName, iracingRowId } from '../src/renderer/src/editor/roster.ts'
import { MAX_LINEUP, cleanTeam, emptyTeam, teamFromRoster, teamProfiles, teamRoster, type Team } from '../src/renderer/src/editor/team.ts'

const team: Team = {
  name: 'Porsche Penske Motorsport',
  mode: 'drivers',
  flagImages: { own: 'data:image/png;base64,AAAA' },
  drivers: [
    { id: 'd1', name: 'K. Estre', number: '6', flag: 'FRA' },
    { id: 'd2', name: 'L. Vanthoor', number: '6', flag: 'BEL' },
    { id: 'd3', name: 'M. Christensen', number: '5', flag: 'img:own', iracingId: '123456' }
  ],
  lineups: [
    { id: 'l1', number: '6', name: '', drivers: ['d1', 'd2'] },
    { id: 'l2', number: '#5', name: 'Le Mans', drivers: ['d3', 'd1', 'd2'] }
  ]
}

test('each driver is a profile with their own number', () => {
  assert.deepEqual(
    teamProfiles(team).map((p) => p.label),
    ['#6 K. Estre', '#6 L. Vanthoor', '#5 M. Christensen']
  )
  const r = teamRoster(team, 'porsche')
  const v = rowValues(r, 2)
  assert.equal(v.number, '5')
  assert.equal(v.driver_1, 'M. Christensen')
  assert.equal(v.flag_1, 'img:own')
  assert.equal(v.driver_2, '')
  assert.equal(v.team, 'Porsche Penske Motorsport')
  assert.equal(iracingRowId(r, 2), '123456')
  // Each driver's files carry their name, so two drivers in car 6 get their own.
  assert.deepEqual([0, 1].map((i) => lmuRowName(r, i, 'porsche')), ['Porsche_Penske_Motorsport_6_K_Estre', 'Porsche_Penske_Motorsport_6_L_Vanthoor'])
})

test('lineups put several drivers in one car', () => {
  const t = { ...team, mode: 'lineups' as const }
  assert.deepEqual(
    teamProfiles(t).map((p) => p.label),
    ['#6 Estre / Vanthoor', 'Le Mans #5 Christensen / Estre / Vanthoor']
  )
  const r = teamRoster(t, 'porsche')
  const v = rowValues(r, 1)
  assert.equal(v.number, '5')
  assert.deepEqual([v.driver_1, v.driver_2, v.driver_3, v.driver_4], ['M. Christensen', 'K. Estre', 'L. Vanthoor', ''])
  assert.deepEqual([v.flag_1, v.flag_2, v.flag_3], ['img:own', 'FRA', 'BEL'])
  // The lineup's name goes on its file names; the team name stays the team's.
  assert.equal(v.team, 'Porsche Penske Motorsport')
  assert.deepEqual([0, 1].map((i) => lmuRowName(r, i, 'porsche')), ['Porsche_Penske_Motorsport_6', 'Porsche_Penske_Motorsport_5_Le_Mans'])
})

test('a roof rail row of names closes up for a car with fewer drivers', () => {
  const rail = '{flag 1} {driver 1}   {flag 2} {driver 2}   {flag 3} {driver 3}'
  const r = teamRoster(team, 'porsche')
  const one = fillText(rail, rowValues(r, 0))
  assert.equal(one, '\uE000FRA\uE001 K. Estre')
  const two = fillText(rail, rowValues(teamRoster({ ...team, mode: 'lineups' }, 'p'), 0))
  assert.equal(two, '\uE000FRA\uE001 K. Estre   \uE000BEL\uE001 L. Vanthoor')
})

test('a saved team is read back safely', () => {
  assert.equal(cleanTeam(null), undefined)
  const t = cleanTeam({ name: 'X', mode: 'lineups', drivers: [{ id: 'a', name: 'A', number: 7, flag: 'US' }], lineups: [{ id: 'l', number: '7', drivers: ['a', 'gone', 'a', 'a', 'a', 'a', 'a'] }], flagImages: { k: 'javascript:alert(1)', ok: 'data:image/png;base64,AA' } })!
  assert.equal(t.drivers[0].number, '7')
  assert.deepEqual(t.lineups[0].drivers.length, 6)
  assert.ok(!t.lineups[0].drivers.includes('gone'))
  assert.deepEqual(Object.keys(t.flagImages), ['ok'])
  assert.equal(emptyTeam().mode, 'drivers')
})

test('an older Team Set table becomes a team', () => {
  const r = parseRoster('number\tdriver 1\tflag 1\tdriver 2\tflag 2\tteam\n6\tK. Estre\tFR\tL. Vanthoor\tBE\tPenske\n5\tM. Christensen\tDK\tK. Estre\tFR\tPenske\n')
  const t = teamFromRoster(r, fieldKey)
  assert.equal(t.mode, 'lineups')
  assert.equal(t.name, 'Penske')
  assert.deepEqual(t.drivers.map((d) => d.name), ['K. Estre', 'L. Vanthoor', 'M. Christensen'])
  assert.equal(t.lineups[1].drivers.length, 2)
  const one = teamFromRoster(parseRoster('number,driver,flag\n7,A. Driver,US\n8,B. Driver,GB\n'), fieldKey)
  assert.equal(one.mode, 'drivers')
  assert.deepEqual(one.drivers.map((d) => [d.number, d.flag]), [['7', 'US'], ['8', 'GB']])
})

test('an LMU lineup holds six drivers, and no more', () => {
  const drivers = Array.from({ length: 7 }, (_, i) => ({ id: `d${i}`, name: `Driver ${i + 1}`, number: '7', flag: 'GBR' }))
  const t = cleanTeam({ name: 'Six', mode: 'lineups', drivers, lineups: [{ id: 'l1', number: '7', name: '', drivers: drivers.map((d) => d.id) }], flagImages: {} })!
  assert.equal(MAX_LINEUP, 6)
  assert.equal(t.lineups[0].drivers.length, 6)
  const v = rowValues(teamRoster(t, 'car'), 0)
  assert.equal(v.driver_6, 'Driver 6')
  assert.equal(v.flag_6, 'GBR')
})
