import { test } from 'node:test'
import assert from 'node:assert/strict'
import { formatShortcut, pushRecent, searchCommands, type CommandEntry } from '../src/shared/commandSearch.ts'

const e = (path: string, label: string, accelerator?: string): CommandEntry => ({ id: `${path} > ${label}`, label, path, accelerator })
const LIST: CommandEntry[] = [
  e('File', 'Save PSD', 'CmdOrCtrl+S'),
  e('File', 'Save PSD As...', 'CmdOrCtrl+Shift+S'),
  e('File', 'Export to Le Mans Ultimate...', 'CmdOrCtrl+Shift+E'),
  e('File', 'Settings...', 'CmdOrCtrl+,'),
  e('Edit', 'Undo', 'CmdOrCtrl+Z'),
  e('Edit', 'Free Transform', 'CmdOrCtrl+T'),
  e('Image', 'Livery Colors...', 'CmdOrCtrl+Alt+K'),
  e('Filter', 'Gaussian Blur...'),
  e('Filter', 'Motion Blur...'),
  e('Layer > Layer Style', 'Drop Shadow...'),
  e('View', 'Rotate View Left', 'CmdOrCtrl+Alt+Left'),
  { id: 'tool:brush', label: 'Brush Tool', path: 'Tools', accelerator: 'B' }
]
const labels = (q: string, recent: string[] = []): string[] => searchCommands(LIST, q, recent).map((c) => c.label)

test('shortcuts read the Windows way and the Mac way', () => {
  assert.equal(formatShortcut('CmdOrCtrl+Shift+S', false), 'Ctrl+Shift+S')
  assert.equal(formatShortcut('CmdOrCtrl+Shift+S', true), '⇧⌘S')
  assert.equal(formatShortcut('CmdOrCtrl+Alt+Shift+E', true), '⌥⇧⌘E')
  assert.equal(formatShortcut('CmdOrCtrl+Alt+Left', false), 'Ctrl+Alt+Left')
  assert.equal(formatShortcut('CmdOrCtrl+Alt+Left', true), '⌥⌘←')
  assert.equal(formatShortcut('Alt+Backspace', true), '⌥⌫')
  assert.equal(formatShortcut('Cmd+Shift+Z', true), '⇧⌘Z')
  assert.equal(formatShortcut('Ctrl+Y', false), 'Ctrl+Y')
  assert.equal(formatShortcut('CmdOrCtrl+=', false), 'Ctrl+=')
  assert.equal(formatShortcut('CmdOrCtrl++', true), '⌘+')
  assert.equal(formatShortcut('Shift+F6', false), 'Shift+F6')
  assert.equal(formatShortcut('Shift+U twice', false), 'Shift+U twice')
  assert.equal(formatShortcut('Shift+M', true), '⇧M')
  assert.equal(formatShortcut('H (or hold Space)', false), 'H (or hold Space)')
  assert.equal(formatShortcut(undefined, false), '')
})

test('names, words in any order, menus, and other names all find commands', () => {
  assert.equal(labels('save')[0], 'Save PSD')
  assert.deepEqual(labels('save as'), ['Save PSD As...'])
  assert.deepEqual(labels('blur'), ['Gaussian Blur...', 'Motion Blur...'])
  assert.equal(labels('blur motion')[0], 'Motion Blur...')
  assert.ok(labels('filter').includes('Gaussian Blur...'))
  assert.equal(labels('preferences')[0], 'Settings...')
  assert.equal(labels('recolor')[0], 'Livery Colors...')
  assert.equal(labels('scale')[0], 'Free Transform')
  assert.equal(labels('lmu')[0], 'Export to Le Mans Ultimate...')
  assert.equal(labels('le mans')[0], 'Export to Le Mans Ultimate...')
  assert.equal(labels('gb')[0], 'Gaussian Blur...')
  assert.equal(labels('brush')[0], 'Brush Tool')
  assert.equal(labels('Drop shadow')[0], 'Drop Shadow...')
  assert.deepEqual(labels('xyzzy'), [])
})

test('recent commands come first', () => {
  const recent = ['Filter > Motion Blur...', 'Edit > Undo']
  const all = labels('', recent)
  assert.deepEqual(all.slice(0, 3), ['Motion Blur...', 'Undo', 'Save PSD'])
  assert.equal(all.length, LIST.length)
  assert.equal(labels('blur', recent)[0], 'Motion Blur...')
  assert.deepEqual(pushRecent(['a', 'b', 'c'], 'b'), ['b', 'a', 'c'])
  assert.equal(pushRecent(['a', 'b', 'c', 'd', 'e', 'f'], 'g').length, 6)
})
