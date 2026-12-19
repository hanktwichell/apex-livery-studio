import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildExpired, lastDayText } from '../src/main/buildExpiry.ts'

test('alpha and beta builds run through the last day and stop the next morning', () => {
  assert.equal(buildExpired('alpha', '2027-01-15', new Date(2027, 0, 15, 23, 59)), false)
  assert.equal(buildExpired('alpha', '2027-01-15', new Date(2027, 0, 16, 0, 0)), true)
  assert.equal(buildExpired('beta', '2027-01-15', new Date(2027, 1, 1)), true)
  assert.equal(buildExpired('alpha', '2027-01-15', new Date(2026, 11, 19)), false)
})

test('the full release and an empty date never expire', () => {
  assert.equal(buildExpired('', '2027-01-15', new Date(2030, 0, 1)), false)
  assert.equal(buildExpired('alpha', '', new Date(2030, 0, 1)), false)
})

test('the message names the last day', () => {
  assert.equal(lastDayText('2027-01-15'), 'January 15, 2027')
})
