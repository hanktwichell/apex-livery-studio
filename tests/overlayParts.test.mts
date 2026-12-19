import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isOverlayPart, sinkBelowOverlays } from '../src/renderer/src/editor/overlayParts.ts'

const px = (name: string): any => ({ kind: 'pixel', name })
const grp = (name: string, children: any[]): any => ({ kind: 'group', name, children })
const names = (g: any): string[] => g.children.map((c: any) => c.name)

test('knows LMU number boards and series stickers by their template names', () => {
  for (const n of ["Number Plates (Don't Move)", 'Nimber Plates', 'Class Stickers', 'Car Stickers', 'Dsiplay Panel', 'Display Panel Position'])
    assert.ok(isOverlayPart(n), n)
  for (const n of ['Base', 'carbon', 'Levels 1', 'Center stripes', 'Body']) assert.ok(!isOverlayPart(n), n)
})

test('a design above the stickers goes just below the lowest of them', () => {
  // Bottom first, as in the BMW M4 LMGT3 2025 template.
  const design = px('Center stripes')
  const root = grp('root', [px('Base'), grp('carbon', []), grp('steel', []), grp("Number Plates (Don't Move)", []), grp('Car Stickers', []), grp('Class Stickers', []), grp('Display Panel Position', []), px('Levels 1'), design])
  assert.equal(sinkBelowOverlays(root, design), true)
  assert.deepEqual(names(root).slice(0, 5), ['Base', 'carbon', 'steel', 'Center stripes', "Number Plates (Don't Move)"])
})

test('a design already under them stays where it is', () => {
  const design = px('Center stripes')
  const root = grp('root', [px('Base'), design, grp('Car Stickers', [])])
  assert.equal(sinkBelowOverlays(root, design), false)
  assert.deepEqual(names(root), ['Base', 'Center stripes', 'Car Stickers'])
})

test('inside a user group above the stickers, it comes out to below them', () => {
  const design = px('Chevron')
  const root = grp('root', [px('Base'), grp('Class Stickers', []), grp('My logos', [px('Logo'), design])])
  sinkBelowOverlays(root, design)
  assert.deepEqual(names(root), ['Base', 'Chevron', 'Class Stickers', 'My logos'])
  assert.deepEqual(names(root.children[3]), ['Logo'])
})

test('a template kept in one folder is looked into', () => {
  const design = px('Two-tone')
  const t = grp('Template', [px('Base'), grp('Car Stickers', []), design])
  const root = grp('root', [t])
  sinkBelowOverlays(root, design)
  assert.deepEqual(names(t), ['Base', 'Two-tone', 'Car Stickers'])
})

test('a file with no stickers is left alone', () => {
  const design = px('Hockey stick')
  const root = grp('root', [px('Body'), design])
  assert.equal(sinkBelowOverlays(root, design), false)
})

test('finds the number board and sticker layers of a template, and knows a flat livery has none', async () => {
  const { hasOverlayLayers, overlayLayers, LIFTED_OVERLAYS, isOverlayPart: is } = await import('../src/renderer/src/editor/overlayParts.ts')
  const tpl = grp('root', [px('Base'), grp('carbon', []), grp("Number Plates (Don't Move)", []), grp('Car Stickers', []), grp('Class Stickers', []), { ...grp('Region', []), role: 'region' }])
  assert.deepEqual(overlayLayers(tpl).map((l: any) => l.name), ["Number Plates (Don't Move)", 'Car Stickers', 'Class Stickers'])
  assert.equal(hasOverlayLayers(grp('root', [px('Body'), { ...grp('Region', []), role: 'region' }])), false)
  // The layer made for a flat livery counts as one, so later designs go under it.
  assert.ok(is(LIFTED_OVERLAYS))
})
