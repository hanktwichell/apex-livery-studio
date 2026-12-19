import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ColorTally, detailMask, hexToRgb, isNeutral, makeColorMap, mapColor, mapHex, mapPixels, mapPixelsHeld, paletteTargets, rgbToHex } from '../src/renderer/src/editor/liveryColors.ts'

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

// A 400 x 400 livery: red body on the left half, white on the right, with a red "logo" (a ring of
// thin strokes, another shade of red) on the white, and a red bar cut off from the body by a thin
// white line (body paint, not a logo).
function sample(): { data: Uint8ClampedArray; w: number; h: number } {
  const w = 400
  const h = 400
  const data = new Uint8ClampedArray(w * h * 4)
  const put = (x: number, y: number, c: number[]): void => {
    const i = (y * w + x) * 4
    data[i] = c[0]
    data[i + 1] = c[1]
    data[i + 2] = c[2]
    data[i + 3] = 255
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) put(x, y, x < 200 ? [191, 17, 30] : [210, 210, 210])
  // Logo: a ring 40 px across, 4 px thick, in the brand's red.
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const d = Math.hypot(x - 300, y - 100)
      if (d >= 16 && d <= 20) put(x, y, [200, 30, 46])
    }
  // Body paint showing past a 3 px white line: a 10 x 60 bar of the body's own red.
  for (let y = 250; y < 310; y++) for (let x = 200; x < 203; x++) put(x, y, [210, 210, 210])
  for (let y = 250; y < 310; y++) for (let x = 203; x < 213; x++) put(x, y, [191, 17, 30])
  return { data, w, h }
}

test('Keep logos and text leaves a logo painted into the livery alone and still changes the paint', () => {
  const { data, w, h } = sample()
  const t = new ColorTally()
  t.addPixels(data, 1)
  const colors = t.colors().map((c) => c.hex)
  const red = colors.find((c) => hexToRgb(c)[0] > 150 && hexToRgb(c)[1] < 60)!
  const m = makeColorMap(colors, { [red]: '#1f5fd6' })
  const held = detailMask(m.from, data, w, h, 60)
  assert.ok(held, 'the logo is found')
  const out = new Uint8ClampedArray(data.length)
  mapPixelsHeld(m, data, out, held)
  const at = (x: number, y: number): number[] => [...out.slice((y * w + x) * 4, (y * w + x) * 4 + 3)]
  assert.deepEqual(at(300, 82), [200, 30, 46], 'the logo keeps its red')
  assert.ok(at(50, 50)[2] > 150, 'the body turns blue')
  assert.ok(at(207, 280)[2] > 150, 'the body paint past the white line turns blue too')
  // Without the mask everything red changes, the logo included.
  const all = new Uint8ClampedArray(data.length)
  mapPixels(m, data, all)
  assert.ok(all[(82 * w + 300) * 4 + 2] > 150)
})

test('a layer with nothing like a logo gives no mask', () => {
  const w = 100
  const h = 100
  const data = new Uint8ClampedArray(w * h * 4)
  for (let i = 0; i < data.length; i += 4) {
    const left = (i / 4) % w < 50
    data.set(left ? [191, 17, 30, 255] : [210, 210, 210, 255], i)
  }
  assert.equal(detailMask([hexToRgb('#bf111e'), hexToRgb('#d2d2d2')], data, w, h), null)
})

// The stock WTR Cadillac's blue fades to black by way of a grayer blue (r = g all along), so the
// middle of the fade is nearer the livery's other navy than the blue or black.
const wtrFade = (t: number): [number, number, number] => {
  const k = 1 - t
  const gray = t < 0.5 ? 60 * t : 30 - 40 * (t - 0.5)
  return [20 * k + gray * (1 - k), 20 * k + gray * (1 - k), 110 * k + gray * (1 - k)].map(Math.round) as [number, number, number]
}

test('a fade of a swapped color toward black or gray swaps all the way along', () => {
  const colors = ['#0a0a0a', '#14146e', '#cccccc', '#243b72']
  const m = makeColorMap(colors, { '#14146e': '#d81f9c' })
  for (let t = 0.05; t < 0.86; t += 0.05) {
    const [r, g, b] = wtrFade(t)
    const [nr, ng, nb] = mapColor(m, r, g, b)
    assert.ok(nr > ng + 4 && nr > b - 40, `shade ${[r, g, b]} (t ${t.toFixed(2)}) turns pinkish, got ${[nr, ng, nb]}`)
    // The blue's part of it (1 - t) moves all the way to pink: no band of blue is left.
    assert.ok(nr - r > 196 * (1 - t) * 0.7, `shade ${[r, g, b]} moves fully, got ${[nr, ng, nb]}`)
  }
  // The fade to white too.
  for (const k of [0.3, 0.6]) {
    const p = [20, 20, 110].map((v) => Math.round(v * k + 230 * (1 - k))) as [number, number, number]
    const n = mapColor(m, ...p)
    assert.ok(n[0] > n[2] && n[0] > n[1] + 20, `tint ${p} turns pink, got ${n}`)
  }
})

test('grays with a trace of the swapped color and other blues stay as they are', () => {
  const colors = ['#0a0a0a', '#14146e', '#cccccc', '#243b72']
  const m = makeColorMap(colors, { '#14146e': '#d81f9c' })
  // A cool gray stripe and a sponsor's (Michelin) blue that is not a fade of the paint.
  for (const p of [[115, 123, 125], [54, 58, 62], [52, 83, 139], [36, 59, 114]] as [number, number, number][]) {
    const n = mapColor(m, ...p)
    assert.ok(Math.abs(n[0] - p[0]) + Math.abs(n[1] - p[1]) + Math.abs(n[2] - p[2]) <= 6, `${p} stays, got ${n}`)
  }
})

test('a gradient that passes near another livery color is paint, not a logo', () => {
  // Blue body, fading to black across the right half; the fade's middle is nearest the navy.
  const w = 400
  const h = 200
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = x < 150 ? [20, 20, 110] : x > 350 ? [10, 10, 10] : wtrFade((x - 150) / 200)
      data.set([...c, 255], (y * w + x) * 4)
    }
  }
  const from = ['#0a0a0a', '#14146e', '#243b72'].map(hexToRgb)
  const m = makeColorMap(['#0a0a0a', '#14146e', '#243b72'], { '#14146e': '#d81f9c' })
  const held = detailMask(from, data, w, h, 40)
  const out = new Uint8ClampedArray(data.length)
  mapPixelsHeld(m, data, out, held)
  for (let x = 160; x < 330; x += 10) {
    const i = (100 * w + x) * 4
    assert.ok(out[i] > out[i + 2] - 30 && out[i] > out[i + 1] + 4, `x ${x}: ${[...data.slice(i, i + 3)]} became ${[...out.slice(i, i + 3)]}`)
  }
})

test('a selected area: only it changes, soft edges part way, colors counted inside it', async () => {
  const { onlyInArea, allInArea, anyInArea, keepOutsideArea } = await import('../src/renderer/src/editor/liveryColors.ts')
  // A 4x1 layer at x 1 of a 6x1 document; the selection is document pixels 2 (full) and 3 (half).
  const area = { a: new Uint8Array([0, 0, 255, 128, 0, 0]), w: 6, h: 1 }
  const src = px([20, 20, 110, 255], [20, 20, 110, 255], [20, 20, 110, 255], [20, 20, 110, 255])
  const m = makeColorMap(['#14146e'], { '#14146e': '#d81f9c' })
  const out = new Uint8ClampedArray(src.length)
  mapPixels(m, src, out)
  keepOutsideArea(src, out, 4, 1, 1, 0, area)
  assert.deepEqual([...out.slice(0, 3)], [20, 20, 110], 'outside stays')
  assert.deepEqual([...out.slice(4, 7)], [216, 31, 156], 'inside changes')
  assert.ok(out[8] > 100 && out[8] < 140, 'a half selected pixel changes half way')
  assert.deepEqual([...out.slice(12, 15)], [20, 20, 110])
  assert.deepEqual([...onlyInArea(src, 4, 1, 1, 0, area)].filter((_, i) => i % 4 === 3), [0, 255, 255, 0])
  assert.equal(anyInArea(src, 4, 1, 1, 0, area), true)
  assert.equal(allInArea(src, 4, 1, 1, 0, area), false)
  assert.equal(allInArea(px([0, 0, 0, 0], [9, 9, 9, 255], [9, 9, 9, 255], [0, 0, 0, 0]), 4, 1, 1, 0, area), true)
})

test('Paint only: halftone dots and a shaded panel of the paint change with it', () => {
  // Blue body on the left; on black to the right, far from the body, a field of blue dots and a
  // solid panel of the blue in shadow. A red badge of its own shade must stay.
  const w = 600
  const h = 300
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let c = [10, 10, 10]
      if (x < 200) c = [20, 20, 110]
      else if (x >= 300 && x < 400 && y >= 40 && y < 140 && x % 8 < 5 && y % 8 < 5) c = [20, 20, 110]
      else if (x >= 450 && x < 560 && y >= 40 && y < 100) c = [19, 19, 95]
      else if (x >= 450 && x < 470 && y >= 200 && y < 220) c = [200, 30, 46]
      data.set([...c, 255], (y * w + x) * 4)
    }
  }
  const hexes = ['#0a0a0a', '#14146e', '#c81e2e']
  const m = makeColorMap(hexes, { '#14146e': '#d81f9c' })
  const held = detailMask(m.from, data, w, h, 60)
  const out = new Uint8ClampedArray(data.length)
  mapPixelsHeld(m, data, out, held)
  const at = (x: number, y: number): number[] => [...out.slice((y * w + x) * 4, (y * w + x) * 4 + 3)]
  assert.ok(at(306, 42)[0] > 150, `a halftone dot turns pink, got ${at(306, 42)}`)
  assert.ok(at(500, 70)[0] > 120, `the shaded panel turns pink, got ${at(500, 70)}`)
  assert.deepEqual(at(460, 210), [200, 30, 46], 'the badge keeps its red')
})
