import { useMemo, useState } from 'react'
import { editor } from '../editor/Editor'
import { PRESET_CATEGORIES, PRESET_SHAPES, type PresetCategory } from '../editor/presetShapes'
import { LAYOUTS, type StripeLayout } from '../editor/stripes'
import { Modal, closeDialog } from './DialogsExtra'

// Layer > Preset Design Elements and Shapes: shapes, stars, arrows, design elements and gradients
// placed as SVG logos in the two colors picked here, plus the car layouts (stripes, two-tone,
// chevrons) worked out on the 3D car.

type Tab = PresetCategory | 'car'

const hex = (v: string, d: string): string => (/^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : d)

export function PresetsDialog() {
  const [tab, setTab] = useState<Tab>('basic')
  const [onCar, setOnCar] = useState(false)
  const [a, setA] = useState(() => {
    const fg = hex(editor.fg, '#d81f26')
    return fg === '#ffffff' ? '#d81f26' : fg
  })
  const [b, setB] = useState(() => {
    const bg = hex(editor.bg, '#ffffff')
    return bg === '#000000' ? '#ffffff' : bg
  })
  const list = useMemo(() => PRESET_SHAPES.filter((s) => s.cat === tab), [tab])
  const thumbs = useMemo(() => list.map((s) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(s.svg(a, b))}`), [list, a, b])
  const hasCar = !!editor.model && !!editor.viewer?.modelObject
  const tabs: { id: Tab; label: string }[] = [...PRESET_CATEGORIES, { id: 'car', label: 'Car layouts' }]
  return (
    <Modal title="Preset Design Elements and Shapes" width={820} onClose={closeDialog} foot={<button onClick={closeDialog}>Close</button>}>
      <div className="tabs preset-tabs">
        {tabs.map((t) => (
          <button key={t.id} className={t.id === tab ? 'on' : ''} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      {tab !== 'car' ? (
        <>
          <div className="row">
            <span className="lbl">Color 1</span>
            <input type="color" value={a} onChange={(e) => setA(e.target.value)} />
            <span className="lbl">Color 2</span>
            <input type="color" value={b} onChange={(e) => setB(e.target.value)} />
            <button onClick={() => (setA(b), setB(a))} title="Swap the two colors">
              Swap
            </button>
            <label title="Pick a shape, then click the car in the 3D view where it goes.">
              <input type="checkbox" checked={onCar} disabled={!hasCar} onChange={(e) => setOnCar(e.target.checked)} /> Place on the 3D car
            </label>
          </div>
          <div className="small muted">Placed as an SVG logo: scale it freely, and change its colors later with Logo Colors.{tab === 'gradients' ? ' Logo Colors changes gradient colors too.' : ''}</div>
          <div className="preset-grid">
            {list.map((s, i) => (
              <button
                key={s.id}
                title={s.two ? `${s.name} (uses both colors)` : s.name}
                className="preset-tile"
                onClick={() => {
                  closeDialog()
                  void (onCar && hasCar ? editor.armPresetShape(s.id, a, b) : editor.placePresetShape(s.id, a, b))
                }}
              >
                <img src={thumbs[i]} alt="" />
                <span className="small">{s.name}</span>
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <p className="small muted">
            These follow the shape of the loaded car and are drawn into the template through its layout, as one layer you can edit again.
            {!hasCar && ' Load the car in the 3D view first.'}
          </p>
          <div className="preset-grid">
            {LAYOUTS.map((l) => (
              <button
                key={l.id}
                className="preset-tile"
                title={l.hint}
                disabled={!hasCar}
                onClick={() => {
                  closeDialog()
                  void editor.openStripes(l.id as StripeLayout)
                }}
              >
                <span>{l.label}</span>
                <span className="small muted">{l.hint}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </Modal>
  )
}
