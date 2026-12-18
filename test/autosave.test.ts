import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  MAX_AUTOSAVES,
  IDLE_MS,
  ageText,
  copyFileName,
  indexText,
  lostEntries,
  markSettled,
  newKey,
  parseIndex,
  parseSession,
  shouldAutosave,
  upsertEntry,
  type AutosaveEntry
} from '../src/renderer/src/editor/autosaveCore.ts'

function entry(key: string, minute: number, extra: Partial<AutosaveEntry> = {}): AutosaveEntry {
  return {
    key,
    name: `File ${key}`,
    path: null,
    game: 'lmu',
    date: new Date(Date.UTC(2026, 11, 18, 10, minute)).toISOString(),
    file: copyFileName(key),
    session: 's1',
    unsaved: true,
    width: 4096,
    height: 4096,
    ...extra
  }
}

test('keeps one copy per file, newest first', () => {
  let list: AutosaveEntry[] = []
  list = upsertEntry(list, entry('a', 1)).entries
  list = upsertEntry(list, entry('b', 2)).entries
  list = upsertEntry(list, entry('a', 3)).entries
  assert.deepEqual(
    list.map((e) => e.key),
    ['a', 'b']
  )
  assert.equal(list[0].date, entry('a', 3).date)
})

test(`keeps the last ${MAX_AUTOSAVES} files and reports the ones pushed out`, () => {
  let list: AutosaveEntry[] = []
  const dropped: AutosaveEntry[] = []
  for (let i = 0; i < MAX_AUTOSAVES + 3; i++) {
    const r = upsertEntry(list, entry(`k${i}`, i))
    list = r.entries
    dropped.push(...r.dropped)
  }
  assert.equal(list.length, MAX_AUTOSAVES)
  assert.equal(list[0].key, `k${MAX_AUTOSAVES + 2}`)
  assert.deepEqual(
    dropped.map((e) => e.key),
    ['k0', 'k1', 'k2']
  )
})

test('offers back only the unsaved files of a session that never closed', () => {
  const list = [entry('a', 5), entry('b', 6, { unsaved: false }), entry('c', 7, { session: 'old' }), entry('d', 8)]
  assert.deepEqual(
    lostEntries(list, { id: 's1', clean: false, started: '' }).map((e) => e.key),
    ['d', 'a']
  )
  assert.deepEqual(lostEntries(list, { id: 's1', clean: true, started: '' }), [])
  assert.deepEqual(lostEntries(list, null), [])
})

test('a saved file is no longer a lost change', () => {
  const list = markSettled([entry('a', 1), entry('b', 2)], 'a')
  assert.equal(list.find((e) => e.key === 'a')!.unsaved, false)
  assert.equal(list.find((e) => e.key === 'b')!.unsaved, true)
  assert.deepEqual(
    lostEntries(list, { id: 's1', clean: false, started: '' }).map((e) => e.key),
    ['b']
  )
})

test('the index survives a round trip and bad files read as empty', () => {
  const list = [entry('a', 1), entry('b', 2)]
  assert.deepEqual(
    parseIndex(indexText(list)).map((e) => e.key),
    ['b', 'a']
  )
  assert.deepEqual(parseIndex(''), [])
  assert.deepEqual(parseIndex('{"app":"other","entries":[]}'), [])
  // A copy name with a folder in it is refused.
  const bad = { ...entry('x', 1), file: '../settings.json' }
  assert.deepEqual(parseIndex(indexText([bad])), [])
})

test('session file', () => {
  assert.equal(parseSession(null), null)
  assert.equal(parseSession('nope'), null)
  assert.deepEqual(parseSession('{"id":"s9","clean":true,"started":"t"}'), { id: 's9', clean: true, started: 't' })
})

test('copy file names are safe and keys are unique', () => {
  assert.equal(copyFileName('mkx2-ab/../c'), 'mkx2-ab-c.psd')
  assert.equal(copyFileName('///'), 'file.psd')
  const keys = new Set(Array.from({ length: 200 }, () => newKey()))
  assert.equal(keys.size, 200)
  for (const k of keys) assert.equal(copyFileName(k), `${k}.psd`)
})

test('copies only after a pause, once per interval, when something changed', () => {
  const base = { dirty: true, version: 5, copiedVersion: 4, now: 200_000, lastChange: 200_000 - IDLE_MS, lastCopy: 100_000, minutes: 1, busy: false }
  assert.equal(shouldAutosave(base), true)
  assert.equal(shouldAutosave({ ...base, dirty: false }), false)
  assert.equal(shouldAutosave({ ...base, busy: true }), false)
  assert.equal(shouldAutosave({ ...base, minutes: 0 }), false)
  assert.equal(shouldAutosave({ ...base, copiedVersion: 5 }), false)
  assert.equal(shouldAutosave({ ...base, lastChange: base.now - 100 }), false)
  assert.equal(shouldAutosave({ ...base, lastCopy: base.now - 30_000 }), false)
  assert.equal(shouldAutosave({ ...base, lastCopy: 0, copiedVersion: -1 }), true)
})

test('age text', () => {
  const now = new Date(2026, 11, 18, 15, 0)
  assert.equal(ageText(new Date(2026, 11, 18, 14, 59, 40).toISOString(), now), 'just now')
  assert.equal(ageText(new Date(2026, 11, 18, 14, 57).toISOString(), now), '3 minutes ago')
  assert.equal(ageText(new Date(2026, 11, 18, 9, 5).toISOString(), now), 'today at 09:05')
  assert.equal(ageText(new Date(2026, 11, 17, 22, 30).toISOString(), now), 'yesterday at 22:30')
  assert.equal(ageText(new Date(2026, 10, 2, 8, 0).toISOString(), now), '2026-11-02 08:00')
})
