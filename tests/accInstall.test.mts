import { test } from 'node:test'
import assert from 'node:assert/strict'
import { promises as fsp, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  ACC_CAR_KEYS,
  accCarText,
  accRaceNumber,
  accSkinName,
  customsFromPick,
  decodeAccText,
  encodeUtf16le,
  installAccLivery,
  mergeAccCar,
  parseAccCar,
  staleDds,
  type AccFileIo
} from '../src/shared/accCustoms.ts'
import { accCustomsCandidates, findAccCustoms } from '../src/main/accInstall.ts'

const io: AccFileIo = {
  readdir: (d) => fsp.readdir(d),
  readFile: async (p) => new Uint8Array(await fsp.readFile(p)),
  writeFile: (p, d) => fsp.writeFile(p, d),
  mkdir: (d) => fsp.mkdir(d, { recursive: true }),
  rm: (p) => fsp.rm(p, { force: true }),
  join
}

// A car file as ACC writes one: UTF-16LE, no byte order mark, four spaces, LF, no final newline.
const realCar = {
  carGuid: -1, teamGuid: -1, raceNumber: 46, raceNumberPadding: 0, auxLightKey: 6, auxLightColor: 341, skinTemplateKey: 102,
  skinColor1Id: 305, skinColor2Id: 311, skinColor3Id: 341, sponsorId: 0, skinMaterialType1: 0, skinMaterialType2: 0, skinMaterialType3: 0,
  rimColor1Id: 305, rimColor2Id: 341, rimMaterialType1: 1, rimMaterialType2: 1, teamName: 'Team WRT', nationality: 3, displayName: '',
  competitorName: '', competitorNationality: 3, teamTemplateKey: 0, carModelType: 30, cupCategory: 0, licenseType: 0, useEnduranceKit: 1,
  customSkinName: 'WRT 46', bannerTemplateKey: 2
}
const realText = `{\n${ACC_CAR_KEYS.map((k, i) => `    "${k}": ${JSON.stringify((realCar as Record<string, unknown>)[k])}${i + 1 < ACC_CAR_KEYS.length ? ',' : ''}`).join('\n')}\n}`

test('the car file is written in ACC own layout and encoding', () => {
  assert.equal(accCarText(realCar), realText)
  const b = encodeUtf16le(realText)
  assert.equal(b[0], '{'.charCodeAt(0))
  assert.equal(b[1], 0)
  assert.equal(b.length, realText.length * 2)
  assert.equal(decodeAccText(b), realText)
})

test('car files read back from UTF-16 with or without a mark, and UTF-8', () => {
  const plain = encodeUtf16le(realText)
  const bom = new Uint8Array([0xff, 0xfe, ...plain])
  const utf8 = new TextEncoder().encode('\uFEFF' + realText)
  for (const b of [plain, bom, utf8]) assert.deepEqual(parseAccCar(b), realCar)
  assert.equal(parseAccCar(new TextEncoder().encode('{"baseRoughness": 0.3}')), null)
  assert.equal(parseAccCar(new TextEncoder().encode('not json')), null)
})

test('a new car file starts from ACC defaults', () => {
  const t = accCarText(mergeAccCar(null, { modelType: 36, skinName: 'Mustang', raceNumber: 88 }))
  const f = JSON.parse(t)
  assert.deepEqual(Object.keys(f), [...ACC_CAR_KEYS])
  assert.equal(f.carModelType, 36)
  assert.equal(f.customSkinName, 'Mustang')
  assert.equal(f.raceNumber, 88)
  assert.equal(f.skinTemplateKey, 100)
  assert.equal(f.carGuid, -1)
  assert.equal(f.teamName, '')
})

test('merging keeps the colors and rims of an existing car', () => {
  const f = mergeAccCar(realCar, { modelType: 30, skinName: 'WRT 46', teamName: '  ' })
  assert.equal(f.skinColor1Id, 305)
  assert.equal(f.raceNumber, 46)
  assert.equal(f.teamName, 'Team WRT')
  assert.equal(mergeAccCar(realCar, { skinName: 'x' }).carModelType, 30)
})

test('livery names become safe folder names', () => {
  assert.equal(accSkinName('  WRT #46: "Le Mans" / 2025.  '), 'WRT #46 Le Mans 2025')
  assert.equal(accSkinName('con'), 'con_livery')
  assert.equal(accSkinName('???'), '')
  assert.equal(accSkinName('x'.repeat(80)).length, 64)
  assert.equal(accRaceNumber('#046'), 46)
  assert.equal(accRaceNumber('1234'), 999)
  assert.equal(accRaceNumber(''), undefined)
})

test('picked folders lead to Customs', () => {
  assert.equal(customsFromPick('C:\\Users\\me\\Documents\\Assetto Corsa Competizione\\Customs\\Liveries'), 'C:\\Users\\me\\Documents\\Assetto Corsa Competizione\\Customs')
  assert.equal(customsFromPick('/home/me/Customs/Cars/'), '/home/me/Customs')
  assert.equal(customsFromPick('/home/me/Customs'), '/home/me/Customs')
})

test('only the DDS made from the file written are stale', () => {
  const files = ['decals.png', 'decals_0.dds', 'decals_1.dds', 'Decals_1.DDS', 'sponsors_0.dds', 'sponsors_1.dds', 'decals.json', 'other_1.dds']
  assert.deepEqual(staleDds(files, 'decals'), ['decals_0.dds', 'decals_1.dds', 'Decals_1.DDS'])
  assert.deepEqual(staleDds(files, 'sponsors'), ['sponsors_0.dds', 'sponsors_1.dds'])
})

test('ACC Customs is found in Documents or OneDrive', () => {
  const c = accCustomsCandidates('/docs', '/home/me', { OneDrive: '/od' })
  assert.deepEqual(c, [join('/docs', 'Assetto Corsa Competizione', 'Customs'), join('/od', 'Documents', 'Assetto Corsa Competizione', 'Customs'), join('/home/me', 'Documents', 'Assetto Corsa Competizione', 'Customs')])
  assert.equal(findAccCustoms(c, (p) => p === c[1]), c[1])
  assert.equal(findAccCustoms(c, (p) => p === join(c[2], '..')), c[2])
  assert.equal(findAccCustoms(c, () => false), null)
})

function tmpCustoms(): string {
  const root = mkdtempSync(join(tmpdir(), 'acc-'))
  const customs = join(root, 'Customs')
  mkdirSync(join(customs, 'Cars'), { recursive: true })
  mkdirSync(join(customs, 'Liveries'), { recursive: true })
  return customs
}

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])

test('install writes the livery, its finish and a new car file', async () => {
  const customs = tmpCustoms()
  try {
    const r = await installAccLivery({ customs: join(customs, 'Liveries'), skinName: 'Shell M4', modelType: 30, raceNumber: 7, teamName: 'Shell', file: 'decals', png: PNG, material: '{\n\t"metallic": 0\n}' }, io)
    assert.equal(r.liveryFolder, join(customs, 'Liveries', 'Shell M4'))
    assert.equal(r.carFileNew, true)
    assert.equal(r.carFile, join(customs, 'Cars', 'Shell M4.json'))
    assert.deepEqual(readFileSync(join(r.liveryFolder, 'decals.png')), Buffer.from(PNG))
    assert.equal(readFileSync(join(r.liveryFolder, 'decals.json'), 'utf8'), '{\n\t"metallic": 0\n}')
    const raw = readFileSync(r.carFile!)
    assert.equal(raw[1], 0, 'UTF-16LE')
    const car = parseAccCar(new Uint8Array(raw))!
    assert.equal(car.carModelType, 30)
    assert.equal(car.customSkinName, 'Shell M4')
    assert.equal(car.raceNumber, 7)
    assert.equal(car.teamName, 'Shell')
    assert.deepEqual(r.removed, [])
  } finally {
    rmSync(join(customs, '..'), { recursive: true, force: true })
  }
})

test('reinstall updates the same car file, keeps its colors and clears the old DDS', async () => {
  const customs = tmpCustoms()
  try {
    writeFileSync(join(customs, 'Cars', 'Custom_123.json'), encodeUtf16le(realText))
    const dir = join(customs, 'Liveries', 'WRT 46')
    mkdirSync(dir)
    for (const f of ['decals.png', 'decals_0.dds', 'decals_1.dds', 'sponsors.png', 'sponsors_1.dds']) writeFileSync(join(dir, f), 'old')
    const r = await installAccLivery({ customs, skinName: 'WRT 46', modelType: 30, raceNumber: 31, file: 'decals', png: PNG }, io)
    assert.equal(r.carFileNew, false)
    assert.equal(r.carFile, join(customs, 'Cars', 'Custom_123.json'))
    assert.deepEqual(r.removed.sort(), ['Liveries/WRT 46/decals_0.dds', 'Liveries/WRT 46/decals_1.dds'])
    assert.deepEqual(readdirSync(dir).sort(), ['decals.png', 'sponsors.png', 'sponsors_1.dds'])
    const car = parseAccCar(new Uint8Array(readFileSync(r.carFile!)))!
    assert.equal(car.raceNumber, 31)
    assert.equal(car.skinColor1Id, 305)
    assert.equal(car.bannerTemplateKey, 2)
    assert.deepEqual(readdirSync(join(customs, 'Cars')), ['Custom_123.json'])
  } finally {
    rmSync(join(customs, '..'), { recursive: true, force: true })
  }
})

test('a car file of another livery is never overwritten', async () => {
  const customs = tmpCustoms()
  try {
    const other = accCarText({ ...realCar, customSkinName: 'Someone else' })
    writeFileSync(join(customs, 'Cars', 'Gulf.json'), encodeUtf16le(other))
    const r = await installAccLivery({ customs, skinName: 'Gulf', modelType: 24, file: 'decals', png: PNG }, io)
    assert.equal(r.carFile, join(customs, 'Cars', 'Gulf_2.json'))
    assert.equal(decodeAccText(new Uint8Array(readFileSync(join(customs, 'Cars', 'Gulf.json')))), other)
  } finally {
    rmSync(join(customs, '..'), { recursive: true, force: true })
  }
})

test('with no car picked and no car file, only the livery is written', async () => {
  const customs = tmpCustoms()
  try {
    const r = await installAccLivery({ customs, skinName: 'Sponsors only', file: 'sponsors', png: PNG }, io)
    assert.equal(r.carFile, null)
    assert.ok(existsSync(join(customs, 'Liveries', 'Sponsors only', 'sponsors.png')))
    assert.deepEqual(readdirSync(join(customs, 'Cars')), [])
    await assert.rejects(installAccLivery({ customs, skinName: '///', file: 'decals', png: PNG }, io), /name/)
  } finally {
    rmSync(join(customs, '..'), { recursive: true, force: true })
  }
})

import { readmeText } from '../src/renderer/src/editor/sharePackage.ts'

test('an ACC share package with its car file unzips into the game folder', () => {
  const files = ['Customs/Liveries/wrt_46/decals.png', 'Customs/Cars/wrt_46.json']
  const t = readmeText({ name: 'wrt_46', designer: 'Hank', notes: '', size: 4096, psd: false, flat: true, renders: false }, { game: 'acc', name: 'wrt_46', car: 'BMW M4 GT3', files, hasRegion: false, hasSpec: false, accCarFile: true }, '2026-12-19')
  assert.match(t, /Unzip this package into Documents\\Assetto Corsa Competizione/)
  assert.match(t, /"wrt_46"/)
  assert.match(t, /delete the \.dds files/)
  assert.doesNotMatch(t, /customSkinName/)
})
