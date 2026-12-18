import type { LiveryDocument } from '../doc/document'
import type { Layer, LayerSource, PixelLayer, TextData } from '../doc/types'
import { setLayerText } from './text'
import { SWITCH, fieldKey, fillText, rosterFields, rowValues, type Roster } from './roster'

// Puts one Team Set row into the design for a preview or an export (kept apart from roster.ts,
// which has no DOM and is unit tested).

type Saved =
  | { kind: 'text'; layer: PixelLayer; canvas: HTMLCanvasElement; x: number; y: number; textData: TextData; source: LayerSource | undefined }
  | { kind: 'show'; layer: Layer; visible: boolean }

/**
 * Puts a row's values into the design: text fields filled, switch groups set. Returns what puts
 * the design back. Nothing goes into the history and the file isn't marked as changed.
 */
export function applyRosterRow(doc: LiveryDocument, r: Roster, i: number): () => void {
  const values = rowValues(r, i)
  const { texts, switches } = rosterFields(doc)
  const saved: Saved[] = []
  const dirty = doc.dirty
  for (const layer of texts) {
    const t = layer.textData!
    const text = fillText(t.text, values)
    if (text === t.text) continue
    saved.push({ kind: 'text', layer, canvas: layer.canvas, x: layer.x, y: layer.y, textData: t, source: layer.source })
    setLayerText(layer, { ...t, text }, doc)
    doc.changed('pixels', layer, false)
  }
  for (const g of switches) {
    const k = fieldKey(g.name.match(SWITCH)![1])
    if (!(k in values)) continue
    const want = fieldKey(values[k])
    for (const c of g.children) {
      const show = !!want && fieldKey(c.name) === want
      if (c.visible === show) continue
      saved.push({ kind: 'show', layer: c, visible: c.visible })
      c.visible = show
      doc.changed('props', c, false)
    }
  }
  doc.dirty = dirty
  return () => {
    const was = doc.dirty
    for (const s of saved.reverse()) {
      if (s.kind === 'text') {
        s.layer.canvas = s.canvas
        s.layer.x = s.x
        s.layer.y = s.y
        s.layer.textData = s.textData
        s.layer.source = s.source
        doc.changed('pixels', s.layer, false)
      } else {
        s.layer.visible = s.visible
        doc.changed('props', s.layer, false)
      }
    }
    doc.dirty = was
  }
}
