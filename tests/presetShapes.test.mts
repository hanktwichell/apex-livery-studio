import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PRESET_CATEGORIES, PRESET_SHAPES } from '../src/renderer/src/editor/presetShapes.ts'

test('every preset has a unique id and a known category, and each category has several', () => {
  const ids = new Set(PRESET_SHAPES.map((s) => s.id))
  assert.equal(ids.size, PRESET_SHAPES.length)
  for (const c of PRESET_CATEGORIES) assert.ok(PRESET_SHAPES.filter((s) => s.cat === c.id).length >= 10, c.id)
})

test('every preset is a well-formed SVG in the picked colors, with no NaN', () => {
  for (const s of PRESET_SHAPES) {
    const t = s.svg('#123456', '#abcdef')
    assert.match(t, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="\d+" height="\d+" viewBox="0 0 \d+ \d+">/, s.id)
    assert.ok(!/NaN|undefined|Infinity/.test(t), s.id)
    assert.ok(t.includes('#123456') || s.id === 'spectrum', `${s.id} uses color 1`)
    if (s.two) assert.ok(t.includes('#abcdef'), `${s.id} uses color 2`)
    // Tags balance.
    const stack: string[] = []
    for (const m of t.matchAll(/<(\/?)([a-zA-Z]+)[^>]*?(\/?)>/g)) {
      if (m[3]) continue
      if (m[1]) assert.equal(stack.pop(), m[2], `${s.id}: </${m[2]}>`)
      else stack.push(m[2])
    }
    assert.deepEqual(stack, [], s.id)
  }
})

test('two gradients placed in one file never share an id', () => {
  const g = PRESET_SHAPES.find((s) => s.id === 'glow')!
  const id = (t: string): string => /id="([^"]+)"/.exec(t)![1]
  assert.notEqual(id(g.svg('#ff0000', '#000000')), id(g.svg('#ff0000', '#000000')))
})
