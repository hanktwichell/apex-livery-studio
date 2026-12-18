import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkPlan, groupNameFor, parsePlan } from '../src/renderer/src/editor/aiPlan.ts'

test('reads a plan wrapped in a reasoning block and a code fence', () => {
  const reply = '<think>red base first</think>\nHere you go:\n```json\n{"summary":"Red car","layers":[{"type":"base","color":"#ff0000"}]}\n```'
  const plan = parsePlan(reply)
  assert.equal(plan.summary, 'Red car')
  assert.deepEqual(plan.layers, [{ type: 'base', color: '#ff0000', parts: undefined, name: undefined, opacity: undefined }])
})

test('reads a bare JSON object with prose around it', () => {
  const plan = parsePlan('Sure. {"layers":[{"type":"rect","x":"10","y":20,"w":5,"h":5,"color":"#fff"}]} Done.')
  const op = plan.layers[0]
  assert.equal(op.type, 'rect')
  if (op.type === 'rect') {
    assert.equal(op.x, 10)
    assert.equal(op.rotation, 0)
  }
})

test('drops operations it cannot make and keeps the rest', () => {
  const plan = checkPlan({
    layers: [
      { type: 'logo', brand: 'Shell' },
      { type: 'polygon', points: [[0, 0], [1, 1]] },
      { type: 'stripe', from: [0, 50], to: [100, 50], width: 2, color: '#123456', parts: ['door'] },
      { type: 'text', text: '   ' },
      { type: 'number', text: 27, color: '#fff', zones: true }
    ]
  })
  assert.deepEqual(plan.layers.map((l) => l.type), ['stripe', 'number'])
  const n = plan.layers[1]
  if (n.type === 'number') assert.equal(n.text, '27')
})

test('clamps opacity and accepts "operations" as the list', () => {
  const plan = checkPlan({ operations: [{ type: 'ellipse', color: '#000', opacity: 3 }] })
  assert.equal(plan.layers[0].type, 'ellipse')
  if (plan.layers[0].type === 'ellipse') assert.equal(plan.layers[0].opacity, 1)
})

test('fails plainly on replies without layers', () => {
  assert.throws(() => parsePlan('I cannot help with that.'), /no layers/)
  assert.throws(() => parsePlan('{"layers": [ {"type": "base", '), /valid JSON|no layers/)
  assert.throws(() => checkPlan({ layers: [{ type: 'logo' }] }), /no layers this app can make/)
})

test('names the group after the request', () => {
  assert.equal(groupNameFor('red base'), 'Assistant: red base')
  assert.ok(groupNameFor('x'.repeat(100)).endsWith('...'))
})
