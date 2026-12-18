import { useEffect, useMemo, useState } from 'react'
import { editor, type UpdatePaintMode } from '../editor/Editor'
import { partsPreview, type RowStatus } from '../editor/templateUpdate'
import { Pane, type View } from './CompareDialog'
import { useEditor } from './useEditor'

// File > Update Template: the template layers the new template changes, the UV parts that moved,
// and the livery under the old and new wire.

const STATUS_TEXT: Record<RowStatus, string> = {
  same: 'Same',
  changed: 'Changed',
  new: 'New',
  removed: 'Removed'
}

const PREVIEW_MAX = 2048

export function TemplateUpdateDialog() {
  useEditor()
  const u = editor.templateUpdate
  const [mode, setMode] = useState<'swipe' | 'parts' | 'car'>('swipe')
  const [view, setView] = useState<View | null>(null)
  const [split, setSplit] = useState(0.5)
  const [use, setUse] = useState<Record<string, boolean>>(() => Object.fromEntries((u?.rows ?? []).map((r) => [r.key, r.use])))
  const car = u?.car
  const carReady = car?.status === 'ready'
  const [paint, setPaint] = useState<UpdatePaintMode>(() => (car?.oldPath && car.newPath && car.oldPath !== car.newPath ? 'car' : u?.layout?.moved ? 'parts' : 'none'))
  const carried = paint === 'car' && carReady
  const imgs = useMemo(() => editor.templateUpdateImages(PREVIEW_MAX, carried), [u, carried, car?.transfer])
  const parts = useMemo(() => (mode === 'parts' && u?.layout ? partsPreview(u.layout, editor.liveryCanvas, PREVIEW_MAX) : null), [mode, u])
  const carMap = useMemo(() => (mode === 'car' && carReady ? editor.templateUpdateCarMap(PREVIEW_MAX) : null), [mode, carReady, car?.transfer])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        editor.closeTemplateUpdate()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  if (!u || !imgs) return null
  const doc = editor.doc
  const from = doc?.templateName ?? 'This file'
  const L = u.layout
  const apply = (): void => {
    for (const r of u.rows) r.use = r.status !== 'same' && !!use[r.key]
    void editor.applyTemplateUpdate(paint)
  }
  const changes = u.rows.filter((r) => r.status !== 'same')
  const sames = u.rows.filter((r) => r.status === 'same')
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && editor.closeTemplateUpdate()}>
      <div className="modal cmp-modal" onKeyDown={(e) => e.stopPropagation()}>
        <h2>Update Template</h2>
        <div className="cmp-bar">
          <span className="muted">From</span>
          <b>{from}</b>
          <span className="muted">to</span>
          <b>{u.name}</b>
          <div className="seg" style={{ marginLeft: 12 }}>
            <button className={mode === 'swipe' ? 'on' : ''} onClick={() => setMode('swipe')} title="The livery under the old wire and the new wire">
              Swipe
            </button>
            <button className={mode === 'parts' ? 'on' : ''} onClick={() => setMode('parts')} disabled={!L} title={L ? 'UV parts of the new template that moved, changed shape or are new' : 'No Mask layer to compare'}>
              UV Parts
            </button>
            <button className={mode === 'car' ? 'on' : ''} onClick={() => setMode('car')} disabled={!carReady} title={carReady ? 'Green: paint taken from another place on the old layout. Red: the old car has nothing there.' : 'Pick the old and new cars first'}>
              Car Match
            </button>
          </div>
        </div>
        <div className="cmp-main">
          <div className="cmp-view">
            {mode === 'swipe' && <Pane images={[imgs.before, imgs.after]} labels={[from, u.name]} view={view} setView={setView} split={split} setSplit={setSplit} />}
            {mode === 'parts' && parts && <Pane images={[parts]} labels={[u.name]} view={view} setView={setView} />}
            {mode === 'car' && carMap && <Pane images={[carMap]} labels={[u.name]} view={view} setView={setView} />}
          </div>
          <div className="cmp-side">
            <div className="section-title">Template Layers</div>
            <div className="tu-rows">
              {changes.map((r) => (
                <label key={r.key} className={`tu-row ${r.status}`} title={r.part ? 'Template part' : undefined}>
                  <input type="checkbox" checked={!!use[r.key]} onChange={(e) => setUse({ ...use, [r.key]: e.target.checked })} />
                  <span className="tu-name">{r.name}</span>
                  <span className="tu-status">{STATUS_TEXT[r.status]}</span>
                </label>
              ))}
              {sames.map((r) => (
                <div key={r.key} className="tu-row same">
                  <span className="tu-name">{r.name}</span>
                  <span className="tu-status">{STATUS_TEXT[r.status]}</span>
                </div>
              ))}
            </div>
            <div className="section-title" style={{ marginTop: 14 }}>
              UV Layout
            </div>
            {!L && <div className="small muted">Not compared: no Mask layer.</div>}
            {L && !L.moved && !L.changed && !L.added && <div className="small">Same layout.</div>}
            {L && (L.moved > 0 || L.changed > 0 || L.added > 0) && (
              <div className="tu-layout small">
                <div>
                  <i className="tu-key moved" /> Moved: {L.moved}
                </div>
                <div>
                  <i className="tu-key changed" /> Shape changed: {L.changed}
                </div>
                <div>
                  <i className="tu-key new" /> New: {L.added}
                </div>
              </div>
            )}
            <div className="section-title" style={{ marginTop: 14 }}>
              Paint
            </div>
            <label className="small tu-opt">
              <input type="radio" checked={paint === 'none'} onChange={() => setPaint('none')} /> Leave it where it is
            </label>
            <label className="small tu-opt" title="Paint, logos and text on each part that moved go with it. Parts that changed shape keep their paint where it is.">
              <input type="radio" checked={paint === 'parts'} disabled={!L?.moved} onChange={() => setPaint('parts')} /> Move it with parts that moved
            </label>
            <label className="small tu-opt" title="Each pixel of the new template takes the paint from the same spot on the old car, so parts that moved, turned, changed size or were cut differently keep their paint. Logos and text stay editable.">
              <input type="radio" checked={paint === 'car'} onChange={() => setPaint('car')} /> Carry it through the 3D cars
            </label>
            {paint === 'car' && car && (
              <div className="tu-cars small">
                <CarPick label="Old car" path={car.oldPath} which="old" choices={u.carChoices} />
                <CarPick label="New car" path={car.newPath} which="new" choices={u.carChoices} />
                {car.status === 'working' && <div className="muted">Matching the cars... {Math.round(car.progress * 100)}%</div>}
                {car.status === 'idle' && <div className="muted">Pick the model this file was painted for and the one the new template is for.</div>}
                {carReady && car.transfer && (
                  <div>
                    Matched {Math.round(((car.transfer.stats.pixels - car.transfer.stats.unmatched) / Math.max(1, car.transfer.stats.pixels)) * 100)}% of the new car.
                  </div>
                )}
                {car.message && <div className={car.status === 'error' ? 'tu-error' : 'tu-warn'}>{car.message}</div>}
              </div>
            )}
          </div>
        </div>
        <div className="foot">
          <span className="spacer" />
          <button onClick={() => editor.closeTemplateUpdate()}>Cancel</button>
          <button className="primary" onClick={apply} disabled={paint === 'car' && !carReady}>
            Update
          </button>
        </div>
      </div>
    </div>
  )
}

const BROWSE = '\u0000browse'

function CarPick({ label, path, which, choices }: { label: string; path: string | null; which: 'old' | 'new'; choices: { path: string; label: string }[] }) {
  return (
    <label className="tu-car">
      <span className="muted">{label}</span>
      <select
        value={path ?? ''}
        onChange={(e) => {
          const v = e.target.value
          void editor.setUpdateCar(which, v === BROWSE ? null : v)
        }}
      >
        {!path && <option value="">Pick a model</option>}
        {choices.map((c) => (
          <option key={c.path} value={c.path}>
            {c.label}
          </option>
        ))}
        <option value={BROWSE}>Other model file...</option>
      </select>
    </label>
  )
}
