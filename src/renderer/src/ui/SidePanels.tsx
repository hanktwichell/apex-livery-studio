import { useState } from 'react'
import { editor } from '../editor/Editor'
import { REGION_COLORS } from '../doc/types'
import { FINISHES } from '../three/liveryMaterial'
import { toHex, parseColor } from '../editor/pixels'
import type { PartRole } from '../../../shared/ipc'
import { useEditor } from './useEditor'

const PRESETS = [
  '#ffffff', '#d9d9d9', '#a6a6a6', '#737373', '#404040', '#1a1a1a', '#000000', '#c8102e', '#e4002b', '#ff6a13',
  '#ffb81c', '#ffd100', '#97d700', '#00a651', '#006747', '#00a3e0', '#0057b8', '#002855', '#6d2077', '#e10098',
  '#f4c6d6', '#b6e3f4', '#c0c0c0', '#b08d57', '#8a8d8f', '#3a3f44', '#5b2c2c', '#14213d', '#fca311', '#2a9d8f'
]

export function ColorPanel() {
  useEditor()
  const [recent, setRecent] = useState<string[]>([])
  const use = (c: string): void => {
    editor.setColor('fg', c)
    setRecent((r) => [c, ...r.filter((x) => x !== c)].slice(0, 10))
  }
  const [r, g, b] = parseColor(editor.fg)
  return (
    <div className="panel-body">
      <div className="color-panel">
        <label style={{ position: 'relative' }}>
          <div className="big" style={{ background: editor.fg }} />
          <input type="color" value={toHex(r, g, b)} onChange={(e) => use(e.target.value)} style={{ position: 'absolute', opacity: 0, inset: 0, width: '100%', height: '100%', cursor: 'pointer' }} />
        </label>
        <div style={{ flex: 1 }}>
          <div className="row" style={{ marginTop: 0 }}>
            <input
              type="text"
              key={editor.fg}
              defaultValue={editor.fg.toUpperCase()}
              style={{ width: 82 }}
              onKeyDown={(e) => {
                e.stopPropagation()
                if (e.key === 'Enter') {
                  const [rr, gg, bb] = parseColor((e.target as HTMLInputElement).value)
                  use(toHex(rr, gg, bb))
                }
              }}
            />
            <span className="muted small">
              R {r} G {g} B {b}
            </span>
          </div>
          <div className="row small muted">Region colours</div>
          <div style={{ display: 'flex', gap: 4 }}>
            {REGION_COLORS.map((c) => (
              <div
                key={c.key}
                title={`${c.label}: ${c.hint}`}
                onClick={() => use(toHex(...c.rgb))}
                style={{ width: 22, height: 22, background: toHex(...c.rgb), border: '1px solid #888', borderRadius: 3, cursor: 'pointer' }}
              />
            ))}
          </div>
        </div>
      </div>
      <div className="section-title">Swatches</div>
      <div className="swatch-grid">
        {[...recent, ...PRESETS.filter((p) => !recent.includes(p))].slice(0, 40).map((c) => (
          <div key={c} className="s" style={{ background: c }} title={c} onClick={() => use(c)} />
        ))}
      </div>
    </div>
  )
}

export function MaterialsPanel() {
  useEditor()
  const doc = editor.doc
  const region = doc?.regionRoot()
  const selectRegionLayer = (index: number): void => {
    if (!doc || !region || region.kind !== 'group') return
    const want = new RegExp(`region\\s*${index}\\b|${REGION_COLORS[index].key}`, 'i')
    const hit = region.children.find((l) => want.test(l.name))
    if (hit) editor.selectLayer(hit.id, !!hit.mask && hit.kind !== 'pixel')
  }
  return (
    <div className="panel-body">
      <p className="muted small" style={{ marginTop: 0 }}>
        The region map ({`<name>_region.tga`}) tells LMU which finish each part of the livery gets. Set the finish each colour previews with here; pick the real ones in LMU's showroom.
      </p>
      {REGION_COLORS.map((c, i) => (
        <div key={c.key} className="region-row">
          <div
            className="chip-c"
            style={{ background: toHex(...c.rgb) }}
            title="Use this colour and select its region layer"
            onClick={() => {
              editor.setColor('fg', toHex(...c.rgb))
              selectRegionLayer(i)
            }}
          />
          <div className="desc">
            <b style={{ color: 'var(--text)' }}>{c.label}</b> {c.hint}
          </div>
          <select value={editor.regionFinishes[i]} onChange={(e) => editor.setRegionFinish(i, e.target.value)}>
            {FINISHES.map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
          </select>
        </div>
      ))}
      <div className="row" style={{ marginTop: 10, flexWrap: 'wrap' }}>
        <button className={editor.regionView ? 'on' : ''} disabled={!doc} onClick={() => editor.setRegionView(!editor.regionView)}>
          Show region map
        </button>
        {doc && !region && <button onClick={() => editor.createRegionGroup()}>Create Region group</button>}
        {region && (
          <button
            onClick={() => {
              editor.selectLayer(region.id)
              if (region.kind === 'group') {
                region.open = true
                editor.emit()
              }
            }}
          >
            Select Region group
          </button>
        )}
      </div>
      {doc && !region && <p className="muted small">This document has no Region group, so the whole car previews as base paint and no _region.tga is exported.</p>}
      {region && !region.visible && <p className="muted small">The Region group is hidden in the layer stack, as in LMU's templates. It is still exported and used by the 3D view.</p>}
    </div>
  )
}

const ROLES: [PartRole, string][] = [
  ['livery', 'Livery'],
  ['original', 'Own material'],
  ['glass', 'Glass'],
  ['tyre', 'Tyre'],
  ['rim', 'Rim'],
  ['black', 'Black trim'],
  ['hidden', 'Hidden']
]

export function CarPanel() {
  useEditor()
  const m = editor.model
  const v = editor.viewer
  const [filter, setFilter] = useState('')
  const parts = (m?.parts ?? []).filter((p) => !filter || `${p.name} ${p.material}`.toLowerCase().includes(filter.toLowerCase()))
  return (
    <div className="panel-body">
      <div className="row">
        <span className="lbl">Model</span>
        <div className="grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={m?.path ?? ''}>
          {m ? `${m.name}${m.format ? ` (${m.format})` : ''}` : 'None'}
        </div>
      </div>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <button onClick={() => void editor.loadModelDialog()}>Load model...</button>
        <button onClick={() => editor.useDemoModel(false)}>Demo car</button>
        <button disabled={!m?.path || !editor.doc} onClick={() => void editor.linkModelToTemplate()} title="Open this model automatically with this template">
          Link to template
        </button>
      </div>
      <p className="muted small">
        Load a GLB, glTF, OBJ or FBX export of the car whose body parts use the template's UV layout. Studio 397 can provide these; LMU's own game files are encrypted.
      </p>
      {m && (
        <>
          <div className="row">
            <span className="lbl">Texture V</span>
            <label>
              <input type="checkbox" checked={m.flipY} onChange={(e) => editor.setModelOptions({ flipY: e.target.checked })} />
              Flip (try this if the livery shows upside down)
            </label>
          </div>
          <div className="row">
            <span className="lbl">UV set</span>
            <select value={m.uvChannel} onChange={(e) => editor.setModelOptions({ uvChannel: +e.target.value as 0 | 1 })}>
              <option value={0}>UV 1</option>
              <option value={1}>UV 2</option>
            </select>
          </div>
          <div className="row">
            <span className="lbl">Rotate</span>
            <button onClick={() => v?.rotateModel(90, 'y')} title="Turn the car 90 degrees">
              Turn
            </button>
            <button onClick={() => v?.rotateModel(90, 'x')} title="Roll 90 degrees around the length (for models lying on their side or upside down)">
              Roll
            </button>
            <button onClick={() => v?.rotateModel(90, 'z')} title="Tip 90 degrees nose to tail (for Z-up models)">
              Tip
            </button>
          </div>
          <div className="row">
            <button disabled={!editor.doc} onClick={() => editor.generateGuides()} title="Adds a UV wireframe layer and a mask of the unused area, drawn from the model">
              Add Wire and Mask layers from model
            </button>
          </div>
          <div className="section-title">Parts ({m.parts.length})</div>
          {m.parts.length > 8 && <input type="text" placeholder="Filter parts" value={filter} onChange={(e) => setFilter(e.target.value)} style={{ width: '100%', marginBottom: 4 }} onKeyDown={(e) => e.stopPropagation()} />}
          <div className="parts">
            {parts.map((p) => (
              <div key={p.key} className="part" onMouseEnter={() => v?.highlightPart(p.key)} onMouseLeave={() => v?.highlightPart(null)}>
                <div className="pn" title={`${p.name} / ${p.material} / ${p.triangles} triangles${p.hasUv ? '' : ' / no UVs'}`}>
                  {p.name} <small>{p.material}</small>
                </div>
                <select value={p.role} onChange={(e) => editor.setPartRole(p.key, e.target.value as PartRole)}>
                  {ROLES.map(([id, label]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </>
      )}
      <div className="section-title">Scene</div>
      <div className="row">
        <span className="lbl">Background</span>
        <input
          type="color"
          defaultValue={editor.app?.background3D ?? '#2a2c30'}
          onChange={(e) => {
            v?.setBackground(e.target.value)
            void window.api.setSettings({ background3D: e.target.value })
          }}
        />
        <span className="lbl" style={{ width: 'auto' }}>
          Exposure
        </span>
        <input type="range" min={40} max={200} defaultValue={100} onChange={(e) => v?.setExposure(+e.target.value / 100)} style={{ width: 90 }} />
      </div>
    </div>
  )
}
