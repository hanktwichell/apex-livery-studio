import { useEffect, useState, type ReactNode } from 'react'
import { editor } from '../editor/Editor'
import { LAYOUTS, defaultStripes, type StripeData, type StripeLayout } from '../editor/stripes'
import { Range } from './DialogsExtra'

// Layer > Stripes and Two-Tone. The panel sits at the side without dimming the app, so the
// layout can be watched on the 3D car and the template while it is set.

function Color({ label, value, onChange, swatches, optional }: { label: string; value: string | null; onChange: (v: string | null) => void; swatches: string[]; optional?: string }) {
  return (
    <div className="row">
      <span className="lbl">{label}</span>
      {optional && (
        <input type="checkbox" checked={value !== null} onChange={(e) => onChange(e.target.checked ? '#ffffff' : null)} title={optional} />
      )}
      {value !== null && <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />}
      {value !== null && (
        <span className="stripe-swatches">
          {swatches.slice(0, 10).map((h) => (
            <button key={h} className="stripe-swatch" style={{ background: h }} title={h} onClick={() => onChange(h)} />
          ))}
        </span>
      )}
      {value === null && <span className="muted small">{optional}</span>}
    </div>
  )
}

export function StripesDialog() {
  const s = editor.stripesSession
  const [data, setData] = useState<StripeData | null>(s?.data ?? null)
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        void editor.endStripes(false)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])
  if (!s || !data) return null
  const set = (patch: Partial<StripeData>): void => {
    const next = { ...data, ...patch }
    setData(next)
    editor.previewStripes(next)
  }
  const pickLayout = (layout: StripeLayout): void => {
    const next = { ...defaultStripes(layout, data.color, data.fill), outline: data.outline, outlineWidth: data.outlineWidth }
    if ((layout === 'two-tone' || layout === 'diagonal') && !next.fill) next.fill = null
    setData(next)
    editor.previewStripes(next)
  }
  const doc = editor.doc
  const swatches = [...new Set([...(doc?.swatches ?? []).flatMap((g) => g.colors.map((c) => c.hex)), '#ffffff', '#111111', '#d81f26', '#0b4ea2', '#f5c400'])]
  const L = data.layout
  const split = L === 'two-tone' || L === 'diagonal'
  const rows: ReactNode[] = []
  if (!split) rows.push(<Range key="w" label="Width" value={data.width} min={1} max={L === 'center' ? 80 : 60} step={0.5} unit="cm" onChange={(v) => set({ width: v })} />)
  if (L === 'center' || L === 'side' || L === 'chevron') {
    rows.push(<Range key="n" label="Stripes" value={data.count} min={1} max={4} onChange={(v) => set({ count: v })} />)
    if (data.count > 1) rows.push(<Range key="g" label="Gap" value={data.gap} min={0} max={60} step={0.5} unit="cm" onChange={(v) => set({ gap: v })} />)
  }
  if (L === 'side' || L === 'two-tone' || L === 'hockey' || L === 'diagonal')
    rows.push(<Range key="h" label="Height" value={Math.round(data.height * 100)} min={0} max={110} unit="%" onChange={(v) => set({ height: v / 100 })} />)
  if (L === 'diagonal' || L === 'hockey' || L === 'chevron')
    rows.push(<Range key="p" label={L === 'hockey' ? 'Bend at' : L === 'chevron' ? 'Tip at' : 'Cut at'} value={Math.round(data.position * 100)} min={0} max={100} unit="%" onChange={(v) => set({ position: v / 100 })} />)
  if (L !== 'center')
    rows.push(
      <Range
        key="a"
        label={L === 'chevron' ? 'Sweep' : L === 'side' || L === 'two-tone' ? 'Slope' : 'Lean'}
        value={data.angle}
        min={L === 'chevron' ? 10 : L === 'side' || L === 'two-tone' ? -10 : -60}
        max={L === 'chevron' ? 80 : L === 'side' || L === 'two-tone' ? 10 : 60}
        step={0.5}
        unit="°"
        onChange={(v) => set({ angle: v })}
      />
    )
  if (L === 'center' || L === 'side') {
    rows.push(<Range key="f" label="Starts" value={Math.round(data.from * 100)} min={0} max={100} unit="%" onChange={(v) => set({ from: v / 100 })} />)
    rows.push(<Range key="t" label="Ends" value={Math.round(data.to * 100)} min={0} max={100} unit="%" onChange={(v) => set({ to: v / 100 })} />)
  }
  const flipLabel = L === 'two-tone' ? 'Color on top' : L === 'diagonal' ? 'Color at the rear' : L === 'hockey' ? 'Run to the rear' : null
  return (
    <div className="modal stripes-panel" onKeyDown={(e) => e.stopPropagation()}>
      <h2>{s.isNew ? 'Stripes and Two-Tone' : 'Edit Stripes and Two-Tone'}</h2>
      <div className="body">
        <div className="stripe-layouts">
          {LAYOUTS.map((l) => (
            <button key={l.id} className={l.id === L ? 'active' : ''} title={l.hint} onClick={() => pickLayout(l.id)}>
              {l.label}
            </button>
          ))}
        </div>
        <p className="small">{LAYOUTS.find((l) => l.id === L)?.hint} Positions run from the rear (0%) to the front (100%); heights are a share of the roof height.</p>
        <Color label={split ? 'Lower' : 'Color'} value={data.color} swatches={swatches} onChange={(v) => v && set({ color: v })} />
        {split && <Color label="Other" value={data.fill} swatches={swatches} optional="Leave the paint under it" onChange={(v) => set({ fill: v })} />}
        <Color label="Pinstripe" value={data.outline} swatches={swatches} optional="No pinstripe" onChange={(v) => set({ outline: v })} />
        {data.outline && <Range label="Pin width" value={data.outlineWidth} min={0.3} max={10} step={0.1} unit="cm" onChange={(v) => set({ outlineWidth: v })} />}
        {rows}
        {flipLabel && (
          <label className="row">
            <input type="checkbox" checked={data.flip} onChange={(e) => set({ flip: e.target.checked })} /> {flipLabel}
          </label>
        )}
        <p className="muted small">The layout is one layer you can edit again from this dialog while that layer is selected. Painting on it makes it plain pixels.</p>
      </div>
      <div className="foot">
        <button onClick={() => void editor.endStripes(false)}>Cancel</button>
        <button className="primary" onClick={() => void editor.endStripes(true, data)}>
          OK
        </button>
      </div>
    </div>
  )
}
