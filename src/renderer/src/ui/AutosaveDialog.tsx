import { editor } from '../editor/Editor'
import { ageText, MAX_AUTOSAVES, type AutosaveEntry } from '../editor/autosave'
import { Modal, closeDialog } from './DialogsExtra'
import { useEditor } from './useEditor'

// File > Open Autosaved File, and the offer to restore files after the app closed without saving them.

function Row({ e, now, lost }: { e: AutosaveEntry; now: Date; lost: boolean }) {
  return (
    <div className="row" style={{ alignItems: 'center', gap: 8, padding: '6px 0', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
      <div className="grow" style={{ minWidth: 0 }}>
        <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={e.path ?? undefined}>
          <b>{e.name}</b>
          {e.unsaved && !lost && <span className="muted small"> (not saved to its file)</span>}
        </div>
        <div className="muted small">
          {ageText(e.date, now)} · {e.width} x {e.height}
          {e.path ? '' : ' · never saved'}
        </div>
      </div>
      {!lost && <button onClick={() => void editor.deleteAutosave(e)}>Delete</button>}
      <button className="primary" onClick={() => void editor.restoreAutosave(e)}>
        {lost ? 'Restore' : 'Open'}
      </button>
    </div>
  )
}

export function AutosaveDialog() {
  useEditor()
  if (editor.dialog !== 'autosave') return null
  const lost = editor.autosaveLost
  const now = new Date()
  if (lost) {
    const notNow = (): void => void editor.dismissAutosaveLost()
    return (
      <Modal
        title="Restore Unsaved Work"
        width={520}
        onClose={notNow}
        foot={<button onClick={notNow}>Not Now</button>}
      >
        <p>LMU Paint Booth closed before {lost.length === 1 ? 'this file was' : 'these files were'} saved. Restore opens the last autosaved copy.</p>
        {lost.map((e) => (
          <Row key={e.key} e={e} now={now} lost />
        ))}
        <p className="muted small">Not Now keeps the copies. File &gt; Open Autosaved File opens them later.</p>
      </Modal>
    )
  }
  const entries = editor.autosave.entries
  const minutes = editor.autosaveMinutes
  return (
    <Modal title="Open Autosaved File" width={520} onClose={closeDialog} foot={<button onClick={closeDialog}>Close</button>}>
      <p>
        {minutes > 0
          ? `A copy of the open file is saved every ${minutes === 1 ? 'minute' : `${minutes} minutes`} while it changes. The last ${MAX_AUTOSAVES} files are kept.`
          : 'Autosave is off. Turn it on in Settings.'}
      </p>
      {entries.length ? entries.map((e) => <Row key={e.key} e={e} now={now} lost={false} />) : <div className="muted">No autosaved files yet.</div>}
    </Modal>
  )
}
