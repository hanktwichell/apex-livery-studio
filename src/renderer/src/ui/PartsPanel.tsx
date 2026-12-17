import { useEffect } from 'react'
import { editor } from '../editor/Editor'
import { partKeys, partLabel, type BodyStyle, type CarSurface } from '../three/carParts'
import { useEditor } from './useEditor'

// The car's parts (hood, doors, bumpers...). Picking a part selects its surfaces, so paint,
// fills and filters stay on it, in 2D and on the car. Shift adds a part, Alt takes one away.

export function PartsPanel() {
  useEditor()
  const ready = !!editor.doc && !!editor.model && !!editor.viewer
  useEffect(() => {
    if (ready) void editor.prepareCarParts()
  }, [ready, editor.model, editor.viewer?.modelVersion])
  if (!editor.doc) return <div className="muted" style={{ padding: 12 }}>No document open.</div>
  if (!editor.model) return <div className="muted" style={{ padding: 12 }}>No car model loaded.</div>
  // Worked out by the effect above, with the busy indicator up.
  if (!editor.hasCarParts) return <div className="panel-body parts" />
  const parts = editor.carParts()
  if (!parts) return <div className="muted" style={{ padding: 12 }}>No livery parts on this model.</div>

  const style = parts.style
  const order = partKeys(style)
  const byPart = new Map<string, CarSurface[]>()
  for (const sf of parts.surfaces) {
    const list = byPart.get(sf.part) ?? []
    list.push(sf)
    byPart.set(sf.part, list)
  }
  const shown = order.filter((k) => byPart.has(k))
  const active = editor.partsActive
  const picked = active ? editor.partsPicked : []
  const pickedSurfaces = picked.flatMap((k) => (byPart.get(k) ?? []).map((sf, i) => ({ sf, i, part: k })))

  return (
    <div className="panel-body parts">
      <div className="row">
        <span className="lbl">Body Style</span>
        <select className="grow" value={style} onChange={(e) => void editor.setBodyStyle(e.target.value as BodyStyle)}>
          <option value="gt">GT</option>
          <option value="ic">Innovative Car</option>
          <option value="prototype">Prototype</option>
        </select>
        <button onClick={() => void editor.resetCarParts()} title="Put every surface back in the part it was found in">
          Reset
        </button>
      </div>
      <div className="parts-list">
        {shown.map((k) => {
          const n = byPart.get(k)!.length
          return (
            <button
              key={k}
              className={`part${picked.includes(k) ? ' cur' : ''}`}
              title="Shift-click adds the part, Alt-click takes it away"
              onClick={(e) => editor.pickParts([k], e.shiftKey ? 'add' : e.altKey ? 'subtract' : 'replace')}
            >
              <span className="grow">{partLabel(k, style)}</span>
              <span className="muted">{n}</span>
            </button>
          )
        })}
      </div>
      {active && (
        <>
          <div className="section-title">Surfaces</div>
          <div className="parts-surfaces">
            {pickedSurfaces.map(({ sf, i, part }) => (
              <div key={sf.key} className="row part-surface" onPointerEnter={() => editor.previewCarSurface(sf.key)} onPointerLeave={() => editor.previewCarSurface(null)}>
                <label className="grow" title={sf.mesh}>
                  <input type="checkbox" checked={!editor.partsExcluded.has(sf.key)} onChange={(e) => editor.setPartSurfaceIncluded(sf.key, e.target.checked)} />
                  {picked.length > 1 ? `${partLabel(part, style)} ${i + 1}` : `Surface ${i + 1}`}
                </label>
                <select value={sf.part} onChange={(e) => void editor.moveCarSurface(sf.key, e.target.value)} title="Move to another part">
                  {order.map((k) => (
                    <option key={k} value={k}>
                      {partLabel(k, style)}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
          <div className="row">
            <button onClick={() => editor.pickParts([], 'replace')}>Deselect</button>
          </div>
        </>
      )}
    </div>
  )
}
