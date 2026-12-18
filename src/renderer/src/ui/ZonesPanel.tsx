import { useEffect, useState } from 'react'
import { editor } from '../editor/Editor'
import type { ExportCheck } from '../editor/exportCheck'
import { DEFAULT_MIN_CONTRAST, ZONE_COLORS, ZONE_KINDS, type ZoneKind } from '../editor/zones'
import { NumField } from './Toolbars'
import { useEditor } from './useEditor'

// Zones: areas of the template kept for the number, sponsors or nothing at all. They show over
// the 2D view, the Number tool fits numbers to number zones, and Check tests the livery against
// each zone's rules (number height, contrast, artwork in a keep-clear area).

const KINDS = ZONE_KINDS.map((k) => k.id)
const KIND = Object.fromEntries(ZONE_KINDS.map((k) => [k.id, k])) as Record<ZoneKind, (typeof ZONE_KINDS)[number]>

export function ZonesPanel() {
  useEditor()
  const doc = editor.doc
  const [checks, setChecks] = useState<ExportCheck[] | null>(null)
  useEffect(() => setChecks(null), [doc])
  if (!doc) return <div className="muted" style={{ padding: 12 }}>No document open.</div>
  const zones = editor.zones
  const z = zones.find((v) => v.id === editor.activeZoneId) ?? null
  const hasSel = !!editor.selection && !editor.selection.inverted
  const run = (): void => {
    const order = { warn: 0, ok: 1, info: 2 }
    setChecks(editor.zoneChecks().sort((a, b) => order[a.level] - order[b.level]))
  }

  return (
    <div className="panel-body zones">
      <div className="row zones-new">
        {KINDS.map((k) => (
          <button key={k} onClick={() => editor.addZone(k)} title={`New ${KIND[k].label} Zone${hasSel ? ', over the selection' : ''}. ${KIND[k].tip}`}>
            <span className="zone-chip" style={{ background: ZONE_COLORS[k] }} />
            {KIND[k].label}
          </button>
        ))}
      </div>
      <div className="row zones-new">
        <button onClick={() => editor.zonesFromTemplate()} title="Zones from the template's sponsor and number blocks (iRacing's templates have them), each paired with its twin on the other side of the car">
          From Template
        </button>
        <button onClick={() => editor.fitLogoToZone()} title="Fits the selected logo into the picked zone (or the one under it), and puts a copy in its twin on the other side">
          Fit Logo to Zone
        </button>
      </div>
      <div className="zones-list">
        {!zones.length && <div className="muted small zones-empty">No zones.</div>}
        {zones.map((v) => (
          <button key={v.id} className={`zone-item${v.id === editor.activeZoneId ? ' cur' : ''}`} onClick={() => editor.pickZone(v.id === editor.activeZoneId ? null : v.id)}>
            <span className="zone-chip" style={{ background: ZONE_COLORS[v.kind] }} />
            <span className="grow">{v.name}</span>
            <span className="muted">{KIND[v.kind].label}</span>
          </button>
        ))}
      </div>
      {z && (
        <div className="zone-edit">
          <div className="row">
            <span className="lbl">Name</span>
            <input className="grow" type="text" value={z.name} maxLength={40} onChange={(e) => editor.updateZone(z.id, { name: e.target.value })} />
          </div>
          <div className="row">
            <span className="lbl">Kind</span>
            <select
              className="grow"
              value={z.kind}
              title={KIND[z.kind].tip}
              onChange={(e) => {
                const kind = e.target.value as ZoneKind
                editor.updateZone(z.id, kind === 'number' && z.minContrast === undefined ? { kind, minContrast: DEFAULT_MIN_CONTRAST } : { kind })
              }}
            >
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {KIND[k].label}
                </option>
              ))}
            </select>
          </div>
          <div className="row zone-rect">
            <NumField label="X" value={z.x} width={50} digits={0} onSet={(v) => editor.updateZone(z.id, { x: Math.max(0, Math.min(doc.width - z.w, v)) })} />
            <NumField label="Y" value={z.y} width={50} digits={0} onSet={(v) => editor.updateZone(z.id, { y: Math.max(0, Math.min(doc.height - z.h, v)) })} />
            <NumField label="W" value={z.w} width={50} digits={0} onSet={(v) => editor.updateZone(z.id, { w: Math.max(1, Math.min(doc.width - z.x, v)) })} />
            <NumField label="H" value={z.h} width={50} digits={0} onSet={(v) => editor.updateZone(z.id, { h: Math.max(1, Math.min(doc.height - z.y, v)) })} />
          </div>
          {z.kind === 'number' && (
            <div className="row zone-rules">
              <NumField
                label="Min Height"
                value={z.minHeight ?? 0}
                unit="px"
                width={46}
                digits={0}
                title="The digits' height the series asks for. 0: no rule"
                onSet={(v) => editor.updateZone(z.id, { minHeight: v > 0 ? Math.round(v) : undefined })}
              />
              <NumField
                label="Min Contrast"
                value={z.minContrast ?? 0}
                unit=":1"
                width={36}
                step={0.5}
                title="Contrast between the digits and their outline, or the paint under them when they have none. 4.5:1 is the WCAG figure for text. 0: no rule"
                onSet={(v) => editor.updateZone(z.id, { minContrast: v > 0 ? Math.min(21, Math.round(v * 10) / 10) : undefined })}
              />
            </div>
          )}
          <div className="row">
            <button onClick={() => editor.zoneToSelection(z.id)} disabled={!hasSel} title="Fit the zone to the selection's bounds">
              Set to Selection
            </button>
            <button onClick={() => editor.selectZone(z.id)} title="Load the zone as a selection">
              Select
            </button>
            <button onClick={() => editor.removeZone(z.id)}>Delete</button>
          </div>
        </div>
      )}
      <div className="row">
        <button onClick={() => editor.fillNumberZones()} disabled={!zones.some((v) => v.kind === 'number')} title="A number in each number zone that has none">
          Fill Number Zones
        </button>
        <button onClick={run} disabled={!zones.length} title="Test the livery against each zone's rules. The export window runs the same checks">
          Check
        </button>
      </div>
      {checks && (
        <div className="checks zone-checks">
          {checks.map((c, i) => (
            <div key={i} className={`check ${c.level}`}>
              <span className="mark">{c.level === 'ok' ? '✓' : c.level === 'warn' ? '!' : 'i'}</span>
              <span>{c.text}</span>
            </div>
          ))}
        </div>
      )}
      <div className="section-title">Template</div>
      <div className="row">
        <button onClick={() => void editor.saveZonePreset()} title={`Every new file from ${doc.templateName ?? doc.name} starts with these zones`}>
          Save for Template
        </button>
        <button onClick={() => editor.loadZonePreset()} disabled={!editor.hasZonePreset()} title="Replace the zones with the ones saved for this template">
          Load Template Zones
        </button>
      </div>
      <div className="row">
        <button onClick={() => void editor.importZones()} title="Zones from a .json file, scaled to this template's size">
          Import...
        </button>
        <button onClick={() => void editor.exportZones()} disabled={!zones.length} title="Zones as a .json file to share with a league or team">
          Export...
        </button>
        <label className="zones-show" title="View > Show Zones (Ctrl+;)">
          <input type="checkbox" checked={editor.showZones} onChange={(e) => editor.setShowZones(e.target.checked)} />
          Show
        </label>
      </div>
    </div>
  )
}
