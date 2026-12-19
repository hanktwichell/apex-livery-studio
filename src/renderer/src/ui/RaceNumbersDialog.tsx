import { useEffect, useMemo, useRef, useState } from 'react'
import { editor, type RaceNumberOptions } from '../editor/Editor'
import { NUMBER_STYLES, numberData, type NumberStyleId } from '../editor/numbers'
import type { NumberSpotId, ReadFrom } from '../editor/raceNumbers'
import { renderText } from '../editor/text'
import type { TextData } from '../doc/types'
import { FontSelect } from './FontSelect'
import { Modal } from './DialogsExtra'
import { useEditor } from './useEditor'

// Race Numbers: one number, its look, and the spots on the car it goes to, placed in one step as
// linked number layers.

const DEFAULTS: RaceNumberOptions = {
  text: '7',
  font: 'Racer Pro',
  style: 'double',
  color: '#ffffff',
  outline: '#111111',
  shadow: false,
  skew: 0,
  panel: 'none',
  panelColor: '#ffffff',
  panelBorder: undefined,
  spots: ['nose', 'roof', 'fin:left', 'fin:right'],
  noseFrom: 'front',
  roofFrom: 'left',
  scale: 1,
  wrap: true
}

/** What was used last time, for the next number. */
let last: RaceNumberOptions | null = null

const READ: { id: ReadFrom; label: string }[] = [
  { id: 'front', label: 'the front' },
  { id: 'rear', label: 'behind' },
  { id: 'left', label: 'the left side' },
  { id: 'right', label: 'the right side' }
]

function close(): void {
  editor.dialog = null
  editor.emit()
}

/** The number as it will look, on a checkerboard-free dark tile. */
function Preview({ t }: { t: TextData }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const img = renderText(t)
    const g = c.getContext('2d')!
    g.clearRect(0, 0, c.width, c.height)
    const k = Math.min((c.width * 0.9) / img.width, (c.height * 0.9) / img.height)
    g.drawImage(img, (c.width - img.width * k) / 2, (c.height - img.height * k) / 2, img.width * k, img.height * k)
  }, [t])
  return <canvas ref={ref} width={300} height={150} className="race-number-preview" />
}

export function RaceNumbersDialog() {
  useEditor()
  const [o, setO] = useState<RaceNumberOptions>(() => ({ ...(last ?? { ...DEFAULTS, color: editor.fg === '#000000' ? DEFAULTS.color : editor.fg }) }))
  const set = (p: Partial<RaceNumberOptions>): void => setO((cur) => ({ ...cur, ...p }))
  const hasModel = !!editor.viewer?.modelObject
  useEffect(() => {
    if (hasModel) void editor.prepareCarParts()
  }, [hasModel])
  const ready = hasModel && editor.hasCarParts
  const spots = ready ? editor.raceNumberSpots() : []
  const numberZones = editor.zones.filter((z) => z.kind === 'number').length
  const game = editor.doc?.game
  const preview = useMemo<TextData>(() => {
    const t = numberData(o.style, o.font, 160, o.color, o.outline, o.text.trim() || '0')
    if (o.shadow && !t.shadow) t.shadow = { color: '#000000', x: 5, y: 5 }
    if (!o.shadow) delete t.shadow
    if (o.skew) t.skew = o.skew
    if (o.panel !== 'none') t.panel = { shape: o.panel, color: o.panelColor, ...(o.panelBorder ? { border: { color: o.panelBorder, width: 6 } } : {}) }
    return t
  }, [o])
  const toggle = (id: NumberSpotId, on: boolean): void => set({ spots: on ? [...o.spots.filter((s) => s !== id), id] : o.spots.filter((s) => s !== id) })
  const chosen = spots.filter((s) => s.found && o.spots.includes(s.id)).length
  const canPlace = !!o.text.trim() && (hasModel ? ready && chosen > 0 : numberZones > 0)
  const place = (): void => {
    last = o
    const made = editor.placeRaceNumbers(o)
    if (made.length) close()
  }
  return (
    <Modal
      title="Race Numbers on Car"
      width={620}
      onClose={close}
      foot={
        <>
          <button onClick={close}>Cancel</button>
          <button className="primary" disabled={!canPlace} onClick={place}>
            {hasModel ? `Place ${chosen || ''} Number${chosen === 1 ? '' : 's'}` : 'Place in Number Zones'}
          </button>
        </>
      }
    >
      <div className="race-numbers">
        <div className="race-numbers-look">
          <Preview t={preview} />
          <div className="row">
            <span className="lbl">Number</span>
            <input type="text" className="number-text" value={o.text} maxLength={4} autoFocus onChange={(e) => set({ text: e.target.value })} />
          </div>
          <div className="row">
            <span className="lbl">Font</span>
            <FontSelect value={o.font} onChange={(f) => set({ font: f })} />
          </div>
          <div className="row">
            <span className="lbl">Style</span>
            <select value={o.style} onChange={(e) => set({ style: e.target.value as NumberStyleId })}>
              {NUMBER_STYLES.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.label}
                </option>
              ))}
            </select>
          </div>
          <div className="row">
            <span className="lbl">Colors</span>
            <input type="color" value={o.color} title="Fill" onChange={(e) => set({ color: e.target.value })} />
            <input type="color" value={o.outline} title="Outline" disabled={o.style === 'plain'} onChange={(e) => set({ outline: e.target.value })} />
            <label title="A hard shadow behind the number">
              <input type="checkbox" checked={o.shadow} onChange={(e) => set({ shadow: e.target.checked })} /> Shadow
            </label>
          </div>
          <div className="row">
            <span className="lbl">Slant</span>
            <input type="number" className="num" min={-30} max={30} value={o.skew} onChange={(e) => set({ skew: Math.max(-30, Math.min(30, +e.target.value || 0)) })} />°
          </div>
          <div className="row">
            <span className="lbl">Panel</span>
            <div className="seg">
              {(['none', 'rect', 'roundel'] as const).map((p) => (
                <button key={p} className={o.panel === p ? 'on' : ''} onClick={() => set(p !== 'none' && o.color.toLowerCase() === o.panelColor.toLowerCase() ? { panel: p, color: '#111111', outline: o.panelColor } : { panel: p })}>
                  {p === 'none' ? 'None' : p === 'rect' ? 'Plate' : 'Roundel'}
                </button>
              ))}
            </div>
          </div>
          {o.panel !== 'none' && (
            <div className="row">
              <span className="lbl" />
              <input type="color" value={o.panelColor} title="Panel color" onChange={(e) => set({ panelColor: e.target.value })} />
              <label title="A border round the panel">
                <input type="checkbox" checked={!!o.panelBorder} onChange={(e) => set({ panelBorder: e.target.checked ? o.outline : undefined })} /> Border
              </label>
              {o.panelBorder && <input type="color" value={o.panelBorder} title="Border color" onChange={(e) => set({ panelBorder: e.target.value })} />}
            </div>
          )}
        </div>
        <div className="race-numbers-spots">
          <div className="section-title">Where</div>
          {hasModel && <p className="muted">GT cars and prototypes carry no numbers on the doors; the sides are for stock cars.</p>}
          {!hasModel && (
            <p className="muted">
              {numberZones
                ? `No car model is loaded, so the number goes into the ${numberZones} number zone${numberZones === 1 ? '' : 's'} of this template.`
                : 'Load the car model (File > Load 3D Car Model) to place the numbers on it, or add number zones in the Zones panel.'}
            </p>
          )}
          {hasModel && !ready && <p className="muted">Finding the car's parts...</p>}
          {spots.map((s) => (
            <div key={s.id} className="row">
              <label title={s.found ? '' : 'This part was not found on the car. Check the Parts panel.'} className={s.found ? '' : 'muted'}>
                <input type="checkbox" disabled={!s.found} checked={s.found && o.spots.includes(s.id)} onChange={(e) => toggle(s.id, e.target.checked)} /> {s.label}
              </label>
              {(s.id === 'nose' || s.id === 'roof') && s.found && (
                <select
                  value={s.id === 'nose' ? o.noseFrom : o.roofFrom}
                  title="Where the number is read from: the top of the digits points away from there"
                  onChange={(e) => set(s.id === 'nose' ? { noseFrom: e.target.value as ReadFrom } : { roofFrom: e.target.value as ReadFrom })}
                >
                  {READ.map((r) => (
                    <option key={r.id} value={r.id}>
                      Read from {r.label}
                    </option>
                  ))}
                </select>
              )}
            </div>
          ))}
          {hasModel && (
            <>
              <div className="row">
                <span className="lbl">Size</span>
                <input type="range" min={40} max={200} step={5} value={Math.round(o.scale * 100)} onChange={(e) => set({ scale: +e.target.value / 100 })} />
                <span>{Math.round(o.scale * 100)}%</span>
              </div>
              <div className="row">
                <label title="Wrapped numbers follow the car's curves; flat ones are laid on the texture">
                  <input type="checkbox" checked={o.wrap} onChange={(e) => set({ wrap: e.target.checked })} /> Wrap to the car's shape
                </label>
              </div>
            </>
          )}
          <p className="muted">The numbers are linked: edit one and the others follow.</p>
          {game === 'iracing' && <p className="muted">iRacing draws its own numbers on top unless you export as Car (own numbers), car_num_&lt;ID&gt;.tga.</p>}
          {game === 'acc' && <p className="muted">ACC also shows the race number from the car's file. Set the same number there.</p>}
        </div>
      </div>
    </Modal>
  )
}
