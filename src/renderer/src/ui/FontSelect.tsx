import { useSyncExternalStore } from 'react'
import { editor } from '../editor/Editor'
import { getFontList, hasFont, importFonts, resolveFont, subscribeFonts } from '../editor/fonts'
import { setLayerText } from '../editor/text'

const IMPORT = '\u0000import'
const FOLDER = '\u0000folder'

/** Sets the text layers again whose font has just been imported, so they draw with it. */
function redrawWith(families: string[]): void {
  const doc = editor.doc
  if (!doc) return
  const set = new Set(families)
  for (const { layer } of doc.walk()) {
    if (layer.kind !== 'pixel' || !layer.textData || !set.has(resolveFont(layer.textData.font))) continue
    setLayerText(layer, layer.textData, doc)
    doc.changed('pixels', layer)
  }
}

/** A font menu: the app's fonts, imported fonts and installed fonts, and a way to add more. */
export function FontSelect({ value, onChange, title }: { value: string; onChange: (font: string) => void; title?: string }) {
  const fonts = useSyncExternalStore(subscribeFonts, getFontList)
  const known = new Set([...fonts.bundled, ...fonts.imported, ...fonts.installed])
  const missing = !known.has(value) && !hasFont(value)
  const pick = async (v: string): Promise<void> => {
    if (v === FOLDER) {
      void window.api.showFontsFolder()
      return
    }
    if (v !== IMPORT) {
      onChange(v)
      return
    }
    const added = await importFonts()
    if (!added.length) return
    redrawWith(added)
    onChange(added[0])
  }
  const group = (label: string, names: string[]) =>
    names.length > 0 && (
      <optgroup label={label}>
        {names.map((f) => (
          <option key={f} value={f}>
            {f}
          </option>
        ))}
      </optgroup>
    )
  // An installed font that is also in the app or imported is listed once, in the first group.
  const imported = fonts.imported.filter((f) => !fonts.bundled.includes(f))
  const installed = fonts.installed.filter((f) => !fonts.bundled.includes(f) && !imported.includes(f))
  return (
    <select value={value} title={title ?? (missing ? `${value} is not installed or imported. Arial is used in its place.` : undefined)} onChange={(e) => void pick(e.target.value)}>
      {missing && <option value={value}>{value} (missing)</option>}
      {!missing && !known.has(value) && <option value={value}>{value}</option>}
      {group('In the app', fonts.bundled)}
      {group('Imported', imported)}
      {group(fonts.installedComplete ? 'Installed' : 'Installed (common fonts found)', installed)}
      <optgroup label="Add">
        <option value={IMPORT}>Import font (TTF, OTF)...</option>
        <option value={FOLDER}>Show imported fonts folder</option>
      </optgroup>
    </select>
  )
}
