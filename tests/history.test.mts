import { test } from 'node:test'
import assert from 'node:assert/strict'
import { History } from '../src/renderer/src/editor/history.ts'

test('joinSince makes several steps one undo step', () => {
  const h = new History()
  const log: string[] = []
  const step = (n: string) => ({ label: n, bytes: 1, undo: () => log.push('-' + n), redo: () => log.push('+' + n) })
  h.push(step('a'))
  const mark = h.mark
  h.push(step('b'))
  h.push(step('c'))
  h.joinSince(mark, 'bc')
  assert.equal(h.undoLabel, 'bc')
  h.undo()
  assert.deepEqual(log, ['-c', '-b'])
  assert.equal(h.undoLabel, 'a')
  h.redo()
  assert.deepEqual(log, ['-c', '-b', '+b', '+c'])
  h.joinSince(h.mark, 'nothing')
  assert.equal(h.undoLabel, 'bc')
})
