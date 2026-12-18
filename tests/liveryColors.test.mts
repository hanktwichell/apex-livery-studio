import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ColorTally, hexToRgb, isNeutral, makeColorMap, mapColor, mapHex, mapPixels, paletteTargets, rgbToHex } from '../src/renderer/src/editor/liveryColors.ts'

const px = (...cs: [number, number, number, number][]): Uint8ClampedArray => new Uint8ClampedArray(cs.flat())

test('hex and rgb round trip', () => {
  assert.deepEqual(hexToRgb('#d5001c'), [213, 0, 28])
  assert.deepEqual(hexToRgb('#fff'), [255, 255, 255])
  assert.equal(rgbToHex([213, 0, 28]), '#d5001c')
})

test('the tally joins near shades and lists colors most used first', () => {
  const t = new ColorTally()
  const red: [number, number, number, number] = [213, 0, 28, 255]
  const red2: [number, number, number, number] = [215, 2, 30, 255]
  const white: [number, number, number, number] = [255, 255, 255, 255]
  const clear: [number, number, number, number] = [0, 0, 0, 0]
  t.addPixels(px(red, red, red2, red, white, white, clear, clear), 1)
  t.addColor([0, 0, 0], 2, 1)
  const cs = t.colors(24, 0.01)
  assert.equal(cs.length, 3)
  assert.equal(cs[0].share, 4 / 7)
  assert.deepEqual(cs[0].layers, [1])
  assert.equal(cs[1].hex, '#ffffff')
  assert.equal(cs[2].hex, '#000000')
  assert.deepEqual(cs[2].layers, [2])
})

test('a swapped color moves exactly, others stay', () => {
  const m = makeColorMap(['#d5001c', '#ffffff', '#000000'], { '#d5001c': '#0050a0' })
  assert.equal(mapHex(m, '#d5001c'), '#0050a0')
  assert.equal(mapHex(m, '#ffffff'), '#ffffff')
  assert.equal(mapHex(m, '#000000'), '#000000')
})

test('shading on a swapped color is kept', () => {
  const m = makeColorMap(['#d5001c', '#ffffff'], { '#d5001c': '#0050a0' })
  // 20 darker than the red.
  assert.deepEqual(mapColor(m, 193, 0, 8), [0, 80, 140])
})

test('an edge pixel between two colors is remade between their new colors', () => {
  const m = makeColorMap(['#ff0000', '#ffffff'], { '#ff0000': '#0000ff' })
  // Half red, half white.
  const [r, g, b] = mapColor(m, 255, 128, 128)
  assert.ok(Math.abs(r - 128) <= 1 && Math.abs(g - 128) <= 1 && b === 255, `${r},${g},${b}`)
})

test('pixels that no color explains are left alone', () => {
  const m = makeColorMap(['#ff0000', '#ffffff'], { '#ff0000': '#0000ff' })
  assert.deepEqual(mapColor(m, 0, 200, 0), [0, 200, 0])
})

test('mapPixels keeps alpha and counts changes', () => {
  const m = makeColorMap(['#ff0000', '#ffffff'], { '#ff0000': '#00ff00' })
  const src = px([255, 0, 0, 255], [255, 255, 255, 255], [255, 0, 0, 0], [255, 0, 0, 80])
  const dst = new Uint8ClampedArray(src.length)
  assert.equal(mapPixels(m, src, dst), 2)
  assert.deepEqual([...dst], [0, 255, 0, 255, 255, 255, 255, 255, 255, 0, 0, 0, 0, 255, 0, 80])
})

test('a palette goes to the most used colors, skipping neutrals when asked', () => {
  assert.ok(isNeutral('#ffffff') && isNeutral('#1a1a1a') && !isNeutral('#d5001c'))
  const cs = ['#ffffff', '#d5001c', '#000000', '#ffcc00']
  assert.deepEqual(paletteTargets(cs, ['#003399', '#ff6600'], true), { '#ffffff': '#ffffff', '#d5001c': '#003399', '#000000': '#000000', '#ffcc00': '#ff6600' })
  assert.deepEqual(paletteTargets(cs, ['#003399'], false), { '#ffffff': '#003399', '#d5001c': '#d5001c', '#000000': '#000000', '#ffcc00': '#ffcc00' })
})

test('an edge blend between two colors is not listed as a color', () => {
  const t = new ColorTally()
  const data: number[] = []
  for (let i = 0; i < 600; i++) data.push(255, 0, 0, 255)
  for (let i = 0; i < 400; i++) data.push(255, 255, 255, 255)
  for (let i = 0; i < 8; i++) data.push(255, 128, 128, 255)
  t.addPixels(new Uint8ClampedArray(data), 1)
  const cs = t.colors()
  assert.deepEqual(cs.map((c) => c.hex), ['#ff0000', '#ffffff'])
  assert.equal(cs[0].share + cs[1].share, 1)
})
