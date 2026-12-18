// The app was called "LMU Paint Booth", then briefly "Apex Studio" (beta 74), then
// "Apex Livery Studio", before it became Liveryhaus. Electron names the
// settings folder after the product, and the app keeps its library under Documents, so
// both folders moved with the rename. This carries a user's settings, template library,
// downloaded LMU templates and Photoshop plugin over from the old folders the first time
// Liveryhaus starts. Anything already in the new folder is left alone.
import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmdirSync, writeFileSync } from 'fs'
import { join } from 'path'

// Newest first, so the most recent settings win when both old folders exist.
const LEGACY_NAMES = ['Apex Livery Studio', 'Apex Studio', 'LMU Paint Booth']

function moveContents(from: string, to: string): boolean {
  if (from === to || !existsSync(from)) return false
  try {
    if (!existsSync(to)) {
      renameSync(from, to)
      return true
    }
    for (const entry of readdirSync(from)) {
      const dest = join(to, entry)
      if (!existsSync(dest)) renameSync(join(from, entry), dest)
    }
    if (readdirSync(from).length === 0) rmdirSync(from)
    return true
  } catch (err) {
    console.warn(`Couldn't move ${from} to ${to}:`, err)
    return false
  }
}

// Saved paths (recent files, export and template folders) can point into the old
// Documents folder, so point them at the new one.
function rewriteSavedPaths(from: string, to: string): void {
  const oldJson = JSON.stringify(from).slice(1, -1)
  const newJson = JSON.stringify(to).slice(1, -1)
  for (const name of ['settings.json', 'template-feed.json']) {
    const file = join(app.getPath('userData'), name)
    try {
      if (!existsSync(file)) continue
      const text = readFileSync(file, 'utf8')
      if (text.includes(oldJson)) writeFileSync(file, text.split(oldJson).join(newJson))
    } catch (err) {
      console.warn(`Couldn't update paths in ${file}:`, err)
    }
  }
}

// Call before anything touches userData (the single-instance lock writes there).
export function migrateLegacyUserData(): void {
  const to = app.getPath('userData')
  for (const name of LEGACY_NAMES) {
    const from = join(app.getPath('appData'), name)
    if (!existsSync(from)) continue
    mkdirSync(join(to, '..'), { recursive: true })
    moveContents(from, to)
  }
}

export function migrateLegacyDocuments(): void {
  const docs = app.getPath('documents')
  const to = join(docs, app.getName())
  for (const name of LEGACY_NAMES) {
    const from = join(docs, name)
    if (moveContents(from, to)) rewriteSavedPaths(from, to)
  }
}
