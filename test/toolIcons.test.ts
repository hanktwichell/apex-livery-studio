import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { TOOL_ICONS } from '../src/renderer/src/ui/toolIcons.ts'

test('every toolbox tool has an icon that follows the theme color', () => {
  const src = readFileSync(new URL('../src/renderer/src/ui/Toolbars.tsx', import.meta.url), 'utf8')
  const block = src.slice(src.indexOf('const TOOLS'), src.indexOf('const DIVIDERS'))
  const ids = [...block.matchAll(/^\s+\['([a-z-]+)', '[^']+', '[^']+'\],?$/gm)].map((m) => m[1])
  assert.ok(ids.length >= 20, `found ${ids.length} tools`)
  for (const id of ids) {
    const icon = TOOL_ICONS[id]
    assert.ok(icon, `no icon for ${id}`)
    assert.match(icon.svg, /currentColor/, id)
    assert.doesNotMatch(icon.svg, /#[0-9a-f]{3,6}\b(?!-)/i, `${id} has a fixed color`)
    assert.doesNotMatch(icon.svg, /<script|on\w+=/i, id)
  }
})
