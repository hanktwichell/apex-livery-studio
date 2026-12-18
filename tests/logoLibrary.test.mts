import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanName, freeName, packItem, readZip, stemOf } from '../src/main/logoLibraryCore.ts'
import { companyKey, extForType, findCompanies, libraryCompanies, looseGroups } from '../src/renderer/src/editor/logoLibrary.ts'
import { writeZip } from '../src/renderer/src/io/zip.ts'

const enc = new TextEncoder()

test('company and variant names are safe file names', () => {
  assert.equal(cleanName('  Mobil 1  '), 'Mobil 1')
  assert.equal(cleanName('AT&T / Cingular'), 'AT&T Cingular')
  assert.equal(cleanName('a:b*c?'), 'a b c')
  assert.equal(cleanName('..hidden'), 'hidden')
  assert.equal(cleanName('trailing. '), 'trailing')
  assert.equal(cleanName('CON'), 'Logo')
  assert.equal(cleanName('', ''), '')
  assert.equal(cleanName('x'.repeat(200)).length, 80)
  assert.equal(stemOf('a/b/Primary.white.svg'), 'Primary.white')
})

test('a free name skips names already taken, ignoring case', () => {
  const have = new Set(['primary.svg', 'primary 2.svg'])
  assert.equal(freeName('Primary', 'svg', (n) => have.has(n.toLowerCase())), 'Primary 3.svg')
  assert.equal(freeName('White', 'svg', (n) => have.has(n.toLowerCase())), 'White.svg')
})

test('a pack file goes to the company its folder names', () => {
  assert.deepEqual(packItem('Mobil 1/Primary.svg'), { company: 'Mobil 1', file: 'Primary.svg', kind: 'logo' })
  assert.deepEqual(packItem('brand-logos-main/Shell/Wordmark.PNG'), { company: 'Shell', file: 'Wordmark.png', kind: 'logo' })
  assert.deepEqual(packItem('Shell\\Colors.ase'), { company: 'Shell', file: 'Colors.ase', kind: 'palette' })
  assert.equal(packItem('Primary.svg'), null, 'no folder, no company')
  assert.equal(packItem('Shell/README.md'), null)
  assert.equal(packItem('__MACOSX/Shell/._Wordmark.png'), null)
  assert.equal(packItem('Shell/.DS_Store'), null)
  assert.equal(packItem('../evil/x.svg'), null)
})

test('readZip reads what the app writes, deflated and stored', async () => {
  const svg = enc.encode('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="#e00"/></svg>'.repeat(20))
  const tiny = new Uint8Array([1, 2, 3])
  const zip = await writeZip([
    { name: 'pack/Mobil 1/Primary.svg', data: svg },
    { name: 'pack/Shell/Ünïcode.png', data: tiny }
  ])
  const files = readZip(zip)
  assert.deepEqual(
    files.map((f) => f.name),
    ['pack/Mobil 1/Primary.svg', 'pack/Shell/Ünïcode.png']
  )
  assert.deepEqual(files[0].data, svg)
  assert.deepEqual(files[1].data, tiny)
  assert.equal(readZip(zip, 100).length, 1, 'entries over the size limit are skipped')
  assert.throws(() => readZip(enc.encode('not a zip at all, just text')))
})

const logo = (company: string, variant: string, builtIn = false) => ({ company, variant, path: `/${company}/${variant}.svg`, ext: 'svg', builtIn, size: 1, mtime: 0 })
const brand = (name: string, category = 'Fuel and Oil') => ({ name, category, colors: [{ name: 'Red', hex: '#ff0000' }], source: 'https://example.com', kind: 'reference' as const })

test('companies gather logos, palettes and built-in brands, matched without case or accents', () => {
  const logos = [logo('mobil 1', 'White'), logo('Mobil 1', 'Primary', true), logo('Citroen', 'Icon'), logo('Acme', 'Wordmark')]
  const palettes = [
    { id: 'a', name: 'Mobil 1', colors: [] },
    { id: 'b', name: 'Team Kit', colors: [], company: 'Acme' },
    { id: 'c', name: 'Group 1', colors: [] }
  ]
  const brands = [brand('Mobil 1'), brand('Citroën', 'Manufacturers'), brand('Shell')]
  const saved = libraryCompanies(logos, palettes, brands, false)
  assert.deepEqual(
    saved.map((c) => c.name),
    ['Acme', 'Citroën', 'Mobil 1']
  )
  const mobil = saved.find((c) => c.name === 'Mobil 1')!
  assert.deepEqual(
    mobil.logos.map((l) => [l.variant, l.builtIn]),
    [
      ['White', false],
      ['Primary', true]
    ],
    "the user's own logos first"
  )
  assert.equal(mobil.palettes[0].id, 'a', 'a palette named after a brand is that brand’s')
  assert.equal(mobil.brand?.name, 'Mobil 1')
  const all = libraryCompanies(logos, palettes, brands, true)
  assert.ok(all.some((c) => c.name === 'Shell'))
  assert.deepEqual(
    looseGroups(palettes, all).map((g) => g.id),
    ['c']
  )
  assert.deepEqual(
    findCompanies(all, 'wordmark').map((c) => c.name),
    ['Acme']
  )
  assert.deepEqual(
    findCompanies(all, 'manufacturers').map((c) => c.name),
    ['Citroën']
  )
  assert.equal(companyKey('Citroën'), 'citroen')
})

test('a saved layer keeps its file type', () => {
  assert.equal(extForType('SVG '), 'svg')
  assert.equal(extForType('PDF ', 'logo.ai'), 'ai')
  assert.equal(extForType('PDF ', 'logo.pdf'), 'pdf')
  assert.equal(extForType('JPEG'), 'jpg')
  assert.equal(extForType('8BPS'), 'psd')
  assert.equal(extForType('png '), 'png')
})
