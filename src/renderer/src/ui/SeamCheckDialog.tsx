import { editor } from '../editor/Editor'
import { cmPerUnit } from '../three/decals'
import type { SeamInfo } from '../editor/seamCheck'
import { Modal, Range } from './DialogsExtra'
import { useEditor } from './useEditor'

// Seam Check: the template's seams that break the design, marked in red on the 3D car, each one
// shown and fixed from the list. The window sits over the 2D view so the car can be turned.

function length(info: SeamInfo): string {
  const surf = editor.decalSurface()
  const k = surf ? cmPerUnit(surf) : null
  if (!k) return ''
  const cm = info.brokenLength * k
  return cm >= 100 ? `${(cm / 100).toFixed(1)} m` : `${Math.max(1, Math.round(cm))} cm`
}

export function SeamCheckDialog() {
  useEditor()
  const st = editor.seamCheck
  const close = (): void => editor.closeSeamCheck()
  if (!st) return null
  const report = st.report
  const broken = report?.broken ?? []
  const busy = !!editor.busy
  return (
    <Modal
      title="Seam Check"
      width={380}
      side="left"
      onClose={close}
      foot={
        <>
          <button onClick={close}>Close</button>
          <button disabled={busy} onClick={() => void editor.runSeamCheck()}>
            Check Again
          </button>
          <button className="primary" disabled={busy || !broken.length} onClick={() => void editor.fixSeams()}>
            Fix All
          </button>
        </>
      }
    >
      <p style={{ margin: '0 0 8px' }}>
        {!report
          ? 'Checking the seams...'
          : broken.length
            ? `${broken.length} seam${broken.length === 1 ? '' : 's'} break${broken.length === 1 ? 's' : ''} the design. They are marked in red on the car.`
            : 'No seams break the design.'}
      </p>
      {st.fixed && <p className="muted small" style={{ margin: '0 0 8px' }}>{st.fixed}</p>}
      {broken.length > 0 && (
        <div className="seam-list">
          {broken.map((b, i) => (
            <div key={b.id} className={`row seam-row${st.focus === b.id ? ' on' : ''}`}>
              <span className="grow">
                Seam {i + 1}
                <span className="muted small"> {length(b)}</span>
              </span>
              <button onClick={() => editor.showSeam(b)} title="Turn the 3D view to this seam">
                Show
              </button>
              <button disabled={busy} onClick={() => void editor.fixSeams(b.id)} title="Fix this seam only">
                Fix
              </button>
            </div>
          ))}
        </div>
      )}
      <Range label="Tolerance" value={st.tolerance} min={10} max={200} step={5} onChange={(v) => editor.setSeamCheck({ tolerance: v })} />
      <Range label="Fix width" value={st.band} min={4} max={256} unit="px" onChange={(v) => editor.setSeamCheck({ band: v })} />
      <div className="row">
        <label title="Every place the template cuts the car, in blue">
          <input type="checkbox" checked={st.showAll} onChange={(e) => editor.setSeamCheck({ showAll: e.target.checked })} /> Show all seams
        </label>
      </div>
      <div className="row">
        <label title="By default the larger part's paint carries over onto the smaller part">
          <input type="checkbox" checked={st.keepSmaller} onChange={(e) => editor.setSeamCheck({ keepSmaller: e.target.checked })} /> Keep the smaller part's paint
        </label>
      </div>
      <p className="muted small" style={{ margin: '6px 0 0' }}>
        Fix wraps logos, shapes and type that cross the seam to the car, so they carry on across it. Paint is carried across through the 3D car on a new layer above the design, fading into the other side over the fix width; your paint layers stay as they are.
      </p>
    </Modal>
  )
}
