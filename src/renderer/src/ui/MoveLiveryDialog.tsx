import { useEffect, useMemo, useState } from 'react'
import { editor } from '../editor/Editor'
import { GAME_LABEL, type MoveTarget } from '../editor/moveLivery'
import { Pane, type View } from './CompareDialog'
import { prettyTemplate } from './DialogsExtra'
import { useEditor } from './useEditor'

// File > Move Livery to Another Car: pick another car's template (any game), check the two 3D
// cars, see the livery on the new template, and open it as a new file.

const PREVIEW_MAX = 1536
const BROWSE = '\u0000browse'
const GAMES: MoveTarget['game'][] = ['lmu', 'iracing', 'acc']

export function MoveLiveryDialog() {
  useEditor()
  const m = editor.liveryMove
  const car = m?.car
  const [viewA, setViewA] = useState<View | null>(null)
  const [viewB, setViewB] = useState<View | null>(null)
  const [q, setQ] = useState('')
  const imgs = useMemo(() => editor.moveLiveryImages(PREVIEW_MAX), [m, m?.tpl, car?.transfer, car?.status])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        editor.closeMoveLivery()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  const groups = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    const list = (m?.targets ?? []).filter((t) => {
      const hay = `${t.name} ${prettyTemplate(t.name).title} ${GAME_LABEL[t.game]}`.toLowerCase()
      return words.every((w) => hay.includes(w)) || t.path === m?.target?.path
    })
    return GAMES.map((g) => ({ game: g, items: list.filter((t) => t.game === g) })).filter((g) => g.items.length)
  }, [m?.targets, m?.target, q])

  if (!m || !car || !imgs) return null
  const doc = editor.doc
  const from = doc?.name ?? 'This file'
  const ready = car.status === 'ready'
  const stats = car.transfer?.stats
  const title = (t: MoveTarget): string => {
    const p = prettyTemplate(t.name)
    return `${p.title || t.name}${t.remote ? ' (downloads when picked)' : ''}`
  }
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && editor.closeMoveLivery()}>
      <div className="modal cmp-modal" onKeyDown={(e) => e.stopPropagation()}>
        <h2>Move Livery to Another Car</h2>
        <div className="cmp-bar">
          <span className="muted">From</span>
          <b>{from}</b>
          <span className="muted">to</span>
          <b>{m.target ? `${title(m.target)} (${GAME_LABEL[m.target.game]})` : 'pick a car'}</b>
        </div>
        <div className="cmp-main">
          <div className="cmp-view mv-panes">
            <div className="mv-pane">
              <Pane images={[imgs.before]} labels={['Now']} view={viewA} setView={setViewA} />
            </div>
            <div className="mv-pane">
              {imgs.after ? (
                <Pane images={[imgs.after]} labels={[m.target ? title(m.target) : '']} view={viewB} setView={setViewB} />
              ) : (
                <div className="mv-empty muted small">
                  {m.loading || car.status === 'working' ? `Matching the cars... ${Math.round(car.progress * 100)}%` : 'Pick the car to move the livery to.'}
                </div>
              )}
            </div>
          </div>
          <div className="cmp-side">
            <div className="section-title">Move To</div>
            <input className="mv-search" placeholder="Search cars" value={q} onChange={(e) => setQ(e.target.value)} />
            <select
              className="mv-target"
              size={12}
              value={m.target?.path ?? ''}
              onChange={(e) => {
                setViewB(null)
                void editor.setMoveTarget(e.target.value)
              }}
            >
              {groups.map((g) => (
                <optgroup key={g.game} label={GAME_LABEL[g.game]}>
                  {g.items.map((t) => (
                    <option key={t.path} value={t.path} title={t.name}>
                      {title(t)}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            {!groups.length && <div className="small muted">No templates found. Add templates for LMU, iRacing or ACC in the template gallery first.</div>}
            <div className="section-title" style={{ marginTop: 14 }}>
              3D Cars
            </div>
            <div className="tu-cars mv-cars small">
              <CarPick label="Painted on" path={car.oldPath} which="old" choices={m.carChoices} />
              <CarPick label="Move to" path={car.newPath} which="new" choices={m.carChoices} disabled={!m.tpl} />
              {m.loading && <div className="muted">Opening the template...</div>}
              {car.status === 'working' && <div className="muted">Matching the cars... {Math.round(car.progress * 100)}%</div>}
              {ready && stats && <div>Matched {Math.round(((stats.pixels - stats.unmatched) / Math.max(1, stats.pixels)) * 100)}% of the new car.</div>}
              {car.message && <div className={car.status === 'error' ? 'tu-error' : 'tu-warn'}>{car.message}</div>}
            </div>
            <div className="small muted" style={{ marginTop: 10 }}>
              Paint, logos and text are carried through the two 3D cars to the same spots on the new car. Logos and text stay editable. Your file is not changed: the moved livery opens as a new file.
            </div>
          </div>
        </div>
        <div className="foot">
          <span className="spacer" />
          <button onClick={() => editor.closeMoveLivery()}>Cancel</button>
          <button className="primary" onClick={() => void editor.applyMoveLivery()} disabled={!ready}>
            Move Livery
          </button>
        </div>
      </div>
    </div>
  )
}

function CarPick({ label, path, which, choices, disabled }: { label: string; path: string | null; which: 'old' | 'new'; choices: { path: string; label: string }[]; disabled?: boolean }) {
  return (
    <label className="tu-car">
      <span className="muted">{label}</span>
      <select
        value={path ?? ''}
        disabled={disabled}
        onChange={(e) => {
          const v = e.target.value
          void editor.setMoveCar(which, v === BROWSE ? null : v)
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
