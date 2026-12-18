import { test } from 'node:test'
import assert from 'node:assert/strict'
import { watermarkPicture, watermarkText, watermarkTexture } from '../src/renderer/src/editor/watermarkCore.ts'

test('alpha and beta builds name the stage; the full release has no watermark', () => {
  assert.equal(watermarkText('alpha'), 'LIVERYHAUS ALPHA')
  assert.equal(watermarkText('beta'), 'LIVERYHAUS BETA')
  assert.equal(watermarkText(''), '')
})

test('the full release exports the canvas untouched', () => {
  const c = {} as HTMLCanvasElement
  assert.equal(watermarkTexture(c, ''), c)
  assert.equal(watermarkPicture(c, ''), c)
})
