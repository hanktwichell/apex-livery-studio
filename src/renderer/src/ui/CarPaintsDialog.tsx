import { useMemo, useState } from 'react'
import { editor } from '../editor/Editor'
import { PAINT_TYPE_LABEL, findPaints, paintById, paintId, type CarPaint, type PaintType } from '../editor/carPaints'
import { CAR_PAINTS, PAINT_MAKES, finishText } from '../editor/carPaintList'
import { Modal, closeDialog } from './DialogsExtra'
import { useEditor } from './useEditor'

// Image > Factory Paint Colors: real paint colors by make with their paint codes. Painting
// one sets the finish that paint needs in the file's game. The panel sits at the side
// without dimming the app, so the paint can be judged on the 3D car.

const TYPES = Object.keys(PAINT_TYPE_LABEL) as PaintType[]

const years = (p: CarPaint): string => (p.years ? (p.years[0] === p.years[1] ? `${p.years[0]}` : `${p.years[0]} to ${p.years[1]}`) : '')

export function CarPaintsDialog() {
  useEditor()
  const [query, setQuery] = useState('')
  const [make, setMake] = useState('')
  const [type, setType] = useState<PaintType | ''>('')
  const [picked, setPicked] = useState<string[]>([])
  const list = useMemo(() => findPaints(CAR_PAINTS, query, make, type), [query, make, type])
  const doc = editor.doc
  const game = doc?.game ?? 'image'
  const current = picked.length ? paintById(CAR_PAINTS, picked[picked.length - 1]) : undefined
  const a = editor.activeLayer
  const sel = !!editor.selection
  const layerOk = !!a && !!doc && !a.role && !doc.isInRegion(a) && a.kind !== 'adjustment' && a.kind !== 'group' && !a.locked
  const pick = (e: React.MouseEvent, id: string): void => {
    if (e.ctrlKey || e.metaKey) setPicked(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id])
    else setPicked([id])
  }
  const paint = (target: 'layer' | 'new', p = current): void => {
    if (p) editor.applyCarPaint(p, target)
  }
  const chosen = picked.map((id) => paintById(CAR_PAINTS, id)).filter((p): p is CarPaint => !!p)
  return (
    <Modal
      title="Factory Paint Colors"
      width={440}
      side
      onClose={closeDialog}
      foot={
        <>
          <span className="spacer" />
          <button disabled={!chosen.length} onClick={() => editor.addPaintSwatches(chosen)} title={doc ? 'Add to a swatch group in this file' : 'Add to the library'}>
            Add to Swatches
          </button>
          <button disabled={!current || !doc || sel} onClick={() => paint('new')} title="New fill layer in this paint">
            New Paint Layer
          </button>
          <button
            className="primary"
            disabled={!current || !doc}
            onClick={() => paint(layerOk ? 'layer' : 'new')}
            title={sel ? 'New fill layer masked to the selection' : layerOk ? `Paint ${a!.name}` : 'New fill layer'}
          >
            {sel ? 'Paint Selection' : layerOk ? 'Paint Layer' : 'Paint New Layer'}
          </button>
          <button onClick={closeDialog}>Close</button>
        </>
      }
    >
      <div className="row">
        <input className="grow" type="search" placeholder="Search name or paint code" autoFocus value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
        <select value={make} onChange={(e) => setMake(e.target.value)}>
          <option value="">All Makes</option>
          {PAINT_MAKES.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <select value={type} onChange={(e) => setType(e.target.value as PaintType | '')}>
          <option value="">All Finishes</option>
          {TYPES.map((t) => (
            <option key={t} value={t}>
              {PAINT_TYPE_LABEL[t]}
            </option>
          ))}
        </select>
      </div>
      <div className="muted small paint-count">{picked.length > 1 ? `${picked.length} selected` : `${list.length} of ${CAR_PAINTS.length} paints`}</div>
      <div className="brand-list paint-list">
        {list.map((p) => {
          const id = paintId(p)
          return (
            <div key={id} className={`brand-row paint-row${picked.includes(id) ? ' on' : ''}`} onClick={(e) => pick(e, id)} onDoubleClick={() => doc && paint(layerOk ? 'layer' : 'new', p)}>
              <span className="brand-chip paint-chip" style={{ background: p.hex }} title={`${p.hex} (approximate)`} />
              <div className="brand-name">
                <span>
                  {make ? '' : `${p.make} `}
                  {p.name}
                </span>
                <span className="muted small">{[p.codes.join(' / '), PAINT_TYPE_LABEL[p.type], years(p)].filter(Boolean).join('  |  ')}</span>
              </div>
              <a className="brand-src muted small" href={p.source} target="_blank" rel="noreferrer" title={p.source} onClick={(e) => e.stopPropagation()}>
                Source
              </a>
            </div>
          )
        })}
        {!list.length && <div className="muted small brand-none">No Matches</div>}
      </div>
      {current ? (
        <div className="paint-picked">
          <span className="paint-big" style={{ background: current.hex }} />
          <div className="brand-name">
            <span>
              {current.make} {current.name}
            </span>
            <span className="muted small">
              {current.codes.length ? `Paint code ${current.codes.join(' / ')}  |  ` : ''}
              {current.hex}
            </span>
            <span className="small">{game === 'image' ? 'Color only (no finish in image files).' : `Finish: ${finishText(game, current.type)}`}</span>
          </div>
        </div>
      ) : (
        <div className="muted small paint-picked">Colors are approximate.</div>
      )}
    </Modal>
  )
}
