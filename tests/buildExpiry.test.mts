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

// Clock spoofing (Hank, Dec 19): trusted online time, no going back, and check-ins.
import { randomBytes } from 'node:crypto'
import {
  CHECK_IN_DAYS,
  CHECK_IN_LAUNCHES,
  checkInText,
  clockVerdict,
  parseServerDate,
  signClock,
  verifyClock,
  type ClockState
} from '../src/main/buildExpiry.ts'

const DAY = 24 * 3600 * 1000
const LAST = '2027-01-15'
const end = new Date(2027, 0, 16).getTime()
const dec20 = new Date(2026, 11, 20, 12).getTime()
const base = { stage: 'alpha', lastDay: LAST, launch: true }

test('online time wins over the computer clock, both ways', () => {
  // Clock set back to December, but the server says January 20: expired.
  const back = clockVerdict({ ...base, localNow: dec20, onlineNow: end + 4 * DAY, saved: null })
  assert.equal(back.status, 'expired')
  // Clock wrongly ahead, server says December: runs, and the saved time is the server's.
  const ahead = clockVerdict({ ...base, localNow: end + 30 * DAY, onlineNow: dec20, saved: null })
  assert.equal(ahead.status, 'ok')
  assert.deepEqual(ahead.state, { latestSeen: dec20, lastCheckIn: dec20, launchesSinceCheckIn: 0 })
})

test('a first launch with no network asks to go online', () => {
  const v = clockVerdict({ ...base, localNow: dec20, onlineNow: null, saved: null })
  assert.equal(v.status, 'check-in')
  assert.equal(v.status === 'check-in' && v.reason, 'first-launch')
})

test('offline within the check-in window runs and counts launches', () => {
  const saved: ClockState = { latestSeen: dec20, lastCheckIn: dec20, launchesSinceCheckIn: 3 }
  const v = clockVerdict({ ...base, localNow: dec20 + 2 * DAY, onlineNow: null, saved })
  assert.equal(v.status, 'ok')
  assert.deepEqual(v.state, { latestSeen: dec20 + 2 * DAY, lastCheckIn: dec20, launchesSinceCheckIn: 4 })
})

test('setting the clock back offline is caught, and time never goes back', () => {
  const saved: ClockState = { latestSeen: end + DAY, lastCheckIn: end - DAY, launchesSinceCheckIn: 1 }
  // Latest time seen is past the last day: expired, whatever the clock says now.
  const v = clockVerdict({ ...base, localNow: dec20, onlineNow: null, saved })
  assert.equal(v.status, 'expired')
  assert.equal(v.state!.latestSeen, end + DAY)
  // Before the last day, a clock set back asks for a check-in.
  const early: ClockState = { latestSeen: dec20 + 5 * DAY, lastCheckIn: dec20 + 4 * DAY, launchesSinceCheckIn: 1 }
  const w = clockVerdict({ ...base, localNow: dec20, onlineNow: null, saved: early })
  assert.equal(w.status === 'check-in' && w.reason, 'clock-back')
  assert.equal(w.state!.latestSeen, dec20 + 5 * DAY)
  // A few minutes back (a clock fix) is fine.
  const x = clockVerdict({ ...base, localNow: dec20 + 5 * DAY - 60_000, onlineNow: null, saved: early })
  assert.equal(x.status, 'ok')
})

test('too long offline, by days or launches, asks to go online', () => {
  const saved: ClockState = { latestSeen: dec20, lastCheckIn: dec20, launchesSinceCheckIn: 0 }
  const days = clockVerdict({ ...base, localNow: dec20 + (CHECK_IN_DAYS + 1) * DAY, onlineNow: null, saved })
  assert.equal(days.status === 'check-in' && days.reason, 'too-long-offline')
  const many = { ...saved, launchesSinceCheckIn: CHECK_IN_LAUNCHES }
  const launches = clockVerdict({ ...base, localNow: dec20 + DAY, onlineNow: null, saved: many })
  assert.equal(launches.status === 'check-in' && launches.reason, 'too-long-offline')
  // A check while running doesn't count as a launch.
  const running = clockVerdict({ ...base, launch: false, localNow: dec20 + DAY, onlineNow: null, saved: many })
  assert.equal(running.status, 'ok')
})

test('the full release never expires or asks to go online', () => {
  for (const onlineNow of [null, end + 100 * DAY]) {
    const v = clockVerdict({ stage: '', lastDay: LAST, launch: true, localNow: end + 100 * DAY, onlineNow, saved: null })
    assert.equal(v.status, 'ok')
  }
})

test('the saved clock only verifies unedited, with this computer’s secret', () => {
  const secret = randomBytes(32)
  const state: ClockState = { latestSeen: dec20, lastCheckIn: dec20, launchesSinceCheckIn: 2 }
  const file = JSON.parse(JSON.stringify(signClock(state, secret)))
  assert.deepEqual(verifyClock(file, secret), state)
  assert.equal(verifyClock(file, randomBytes(32)), null)
  assert.equal(verifyClock({ ...file, state: { ...state, latestSeen: dec20 - 10 * DAY } }, secret), null)
  assert.equal(verifyClock({ ...file, state: { ...state, launchesSinceCheckIn: -1 } }, secret), null)
  assert.equal(verifyClock(null, secret), null)
  assert.equal(verifyClock({ v: 1, state, sig: 'nope' }, secret), null)
})

test('server dates are read, and silly ones refused', () => {
  assert.equal(parseServerDate('Sat, 19 Dec 2026 05:04:38 GMT'), Date.UTC(2026, 11, 19, 5, 4, 38))
  assert.equal(parseServerDate('Thu, 01 Jan 1970 00:00:00 GMT'), null)
  assert.equal(parseServerDate('garbage'), null)
  assert.equal(parseServerDate(null), null)
})

test('check-in messages say what to do', () => {
  for (const r of ['first-launch', 'clock-back', 'too-long-offline'] as const) {
    const t = checkInText(r, 'beta')
    assert.match(t.detail, /internet/)
    assert.doesNotMatch(t.message + t.detail, /\u2014/)
  }
})
