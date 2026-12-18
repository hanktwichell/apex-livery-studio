import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { packItem } from '../src/main/logoLibraryCore.ts'
import { mergeBy, parseCompanyPalettes, parseModelCatalog, parseTemplateList, routeFile, routePack } from '../src/main/assetPacksCore.ts'
import { extractEntry, listZip, readEntry } from '../src/main/zipStream.ts'
import { writeZip } from '../src/renderer/src/io/zip.ts'

const ACC = ['0 Porsche 991 GT3 R (2018)', '20 Aston Martin V8 Vantage GT3 (2019)']
const route = (n: string) => routeFile(n, ACC, packItem)

test('the app packs go where the app looks', () => {
  assert.deepEqual(route('LMU-car-3D-models/BMW_M4_LMGT3_2023__BMW_M4_GT3__GS_BAA.glb'), { kind: 'model', rel: 'BMW_M4_LMGT3_2023__BMW_M4_GT3__GS_BAA.glb' })
  assert.deepEqual(route('LMU-car-3D-models/catalog.json'), { kind: 'model-catalog', rel: 'catalog.json' })
  assert.deepEqual(route('LMU-blank-templates/Template_GT3_BMWM4LMGT3.psd'), { kind: 'template', rel: 'Template_GT3_BMWM4LMGT3.psd' })
  assert.deepEqual(route('LMU-blank-templates/Template_GT3_BMWM4LMGT3.jpg'), { kind: 'template-thumb', rel: 'Template_GT3_BMWM4LMGT3.jpg' })
  assert.deepEqual(route('LMU-blank-templates/templates.json'), { kind: 'template-list', rel: 'templates.json' })
  assert.deepEqual(route('LMU-stock-liveries/911GT3R_2024/397_24_911gt3r.psd'), { kind: 'stock', rel: '911GT3R_2024/397_24_911gt3r.psd' })
  assert.deepEqual(route('LMU-stock-liveries/catalog.json'), { kind: 'stock-catalog', rel: 'catalog.json' })
  const h = 'fb98e562a2930018102948ca207524d508cb7368f78d85dd0f6d27a38d14182e'
  assert.deepEqual(route(`LMU-stock-liveries/previews/${h}.jpg`), { kind: 'stock-preview', rel: `previews/${h}.jpg` })
  assert.deepEqual(route('Liveryhaus-logo-and-palette-library/Logos/Mobil 1/Primary.svg'), { kind: 'logo', rel: 'Mobil 1/Primary.svg', company: 'Mobil 1' })
  assert.deepEqual(route('Liveryhaus-logo-and-palette-library/company-palettes.json'), { kind: 'company-palettes', rel: 'company-palettes.json' })
  assert.equal(route('Liveryhaus-logo-and-palette-library/company-palettes.csv'), null)
  assert.equal(route('Liveryhaus-logo-and-palette-library/Logos/index.json'), null)
  assert.equal(route('LMU-car-3D-models/README.txt'), null)
})

test('users own files: ACC library, loose models and templates', () => {
  assert.deepEqual(route('ACC/0 Porsche 991 GT3 R (2018)/my template.psd'), { kind: 'acc', rel: '0 Porsche 991 GT3 R (2018)/my template.psd' })
  assert.deepEqual(route('backup/0 porsche 991 gt3 r (2018)/model/car.fbx'), { kind: 'acc', rel: '0 Porsche 991 GT3 R (2018)/model/car.fbx' })
  assert.equal(route('ACC/0 Porsche 991 GT3 R (2018)/notes.txt'), null)
  assert.deepEqual(route('my cars/Dallara.fbx'), { kind: 'model', rel: 'Dallara/Dallara.fbx' })
  assert.deepEqual(route('iracing/porsche992cup_template.psd'), { kind: 'library', rel: 'porsche992cup_template.psd' })
  assert.deepEqual(route('Template_Hypercar_Custom.psd'), { kind: 'template', rel: 'Template_Hypercar_Custom.psd' })
})

test('unsafe and hidden paths are left out', () => {
  assert.equal(route('../evil.glb'), null)
  assert.equal(route('__MACOSX/LMU-car-3D-models/._a.glb'), null)
  assert.equal(route('x/.hidden.psd'), null)
})

test('a model that is not a .glb brings its textures', () => {
  const r = routePack(['pack/car/car.obj', 'pack/car/car.mtl', 'pack/car/tex/body.png', 'pack/readme.txt'], ACC, packItem)
  assert.deepEqual(r.map((x) => x?.rel ?? null), ['car/car.obj', 'car/car.mtl', 'car/tex/body.png', null])
})

test('a zip of only company folders is an old style logo pack', () => {
  const r = routePack(['Shell/Primary.svg', 'Shell/Palette.ase', 'readme.txt'], ACC, packItem)
  assert.deepEqual(r, [{ kind: 'logo', rel: 'Shell/Primary.svg', company: 'Shell' }, { kind: 'palette', rel: 'Shell/Palette.ase', company: 'Shell' }, null])
})

test('lists are read and merged', () => {
  assert.equal(parseModelCatalog('{}'), null)
  const m = parseModelCatalog(JSON.stringify([{ name: 'A', file: 'a.glb' }, { name: 'B', file: '../b.glb' }]))
  assert.deepEqual(m?.map((c) => c.file), ['a.glb'])
  const t = parseTemplateList(JSON.stringify({ templates: [{ name: 'T', file: 'T.psd', size: 3 }, { name: 'x', file: 'x.txt', size: 1 }] }))
  assert.deepEqual(t?.map((x) => x.name), ['T'])
  assert.deepEqual(mergeBy([{ k: 'A', v: 1 }], [{ k: 'a', v: 2 }, { k: 'b', v: 3 }], (x) => x.k), [{ k: 'a', v: 2 }, { k: 'b', v: 3 }])
  const p = parseCompanyPalettes(JSON.stringify([{ name: 'Shell', colors: [{ name: 'Red', hex: '#dd1d21' }, { hex: 'nope' }] }, { name: 'Empty', colors: [] }]))
  assert.deepEqual(p, [{ company: 'Shell', colors: [{ hex: '#DD1D21', name: 'Red' }] }])
})

test('zip files stream out stored and deflated, checked by size', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'packs-'))
  const big = new Uint8Array(300000).map((_, i) => (i * 7) % 251)
  const zip = await writeZip([
    { name: 'a/b.glb', data: big },
    { name: 'a/c.json', data: new TextEncoder().encode('{"x":1}') }
  ])
  const path = join(dir, 'p.zip')
  writeFileSync(path, zip)
  const entries = await listZip(path)
  assert.deepEqual(entries.map((e) => e.name), ['a/b.glb', 'a/c.json'])
  const sha = await extractEntry(path, entries[0], join(dir, 'b.glb'))
  assert.equal(sha, createHash('sha256').update(big).digest('hex'))
  assert.deepEqual(new Uint8Array(readFileSync(join(dir, 'b.glb'))), big)
  assert.equal((await readEntry(path, entries[1])).toString(), '{"x":1}')
  writeFileSync(join(dir, 'bad.zip'), 'not a zip at all')
  await assert.rejects(listZip(join(dir, 'bad.zip')))
})

const real = '/mnt/project-files/bundled-assets/LMU-car-3D-models-part2of2.zip'
test('the real car model part lists its catalog', { skip: !existsSync(real) }, async () => {
  const entries = await listZip(real)
  const cat = entries.find((e) => e.name.endsWith('catalog.json'))
  assert.ok(cat)
  const list = parseModelCatalog((await readEntry(real, cat)).toString())
  assert.equal(list?.length, 58)
})
