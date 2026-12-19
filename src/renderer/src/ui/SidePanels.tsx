import { TIRE_BRANDS, TIRE_COMPOUNDS, type TireBrand, type TireBrandSetting, type TireCompound, type TireCompoundSetting } from '../three/tireBrand'
import { useEffect, useRef, useState } from 'react'
import { editor } from '../editor/Editor'
import { SPEC_PRESETS, describeSpec, specHex } from '../iracing/spec'
import { REGION_COLORS } from '../doc/types'
import { FINISHES } from '../three/liveryMaterial'
import { LIGHTING_DEFAULTS, TIME_PRESETS, WEATHER, formatClock } from '../three/lighting'
import { toHex, parseColor } from '../editor/pixels'
import { finishName } from '../editor/finish'
import type { Lighting3D, PartRole } from '../../../shared/ipc'
import type { VersionEntry } from '../editor/versions'
import type { SwatchGroup, SwatchPlace } from '../editor/swatches'
import { useEditor } from './useEditor'

const PRESETS = [
  '#ffffff', '#d9d9d9', '#a6a6a6', '#737373', '#404040', '#1a1a1a', '#000000', '#c8102e', '#e4002b', '#ff6a13',
  '#ffb81c', '#ffd100', '#97d700', '#00a651', '#006747', '#00a3e0', '#0057b8', '#002855', '#6d2077', '#e10098',
  '#f4c6d6', '#b6e3f4', '#c0c0c0', '#b08d57', '#8a8d8f', '#3a3f44', '#5b2c2c', '#14213d', '#fca311', '#2a9d8f'
]

function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const mx = Math.max(r, g, b)
  const mn = Math.min(r, g, b)
  const d = mx - mn
  let h = 0
  if (d) {
    if (mx === r) h = ((g - b) / d) % 6
    else if (mx === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
    h *= 60
    if (h < 0) h += 360
  }
  return [h, mx ? d / mx : 0, mx / 255]
}

function hsvToHex(h: number, s: number, v: number): string {
  const c = v * s
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1))
  const m = v - c
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x]
  return toHex(Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255))
}

/** Saturation/value square and hue strip (GIMP's and Krita's color selectors). */
function HsvPicker({ color, onChange }: { color: string; onChange: (c: string, done: boolean) => void }) {
  const [r, g, b] = parseColor(color)
  const [h0, s, v] = rgbToHsv(r, g, b)
  const [hue, setHue] = useState(h0)
  const sv = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    if (s > 0.02 && v > 0.02) setHue(h0)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [color])
  useEffect(() => {
    const c = sv.current
    if (!c) return
    const ctx = c.getContext('2d')!
    ctx.fillStyle = hsvToHex(hue, 1, 1)
    ctx.fillRect(0, 0, c.width, c.height)
    const wg = ctx.createLinearGradient(0, 0, c.width, 0)
    wg.addColorStop(0, '#fff')
    wg.addColorStop(1, 'rgba(255,255,255,0)')
    ctx.fillStyle = wg
    ctx.fillRect(0, 0, c.width, c.height)
    const bg = ctx.createLinearGradient(0, 0, 0, c.height)
    bg.addColorStop(0, 'rgba(0,0,0,0)')
    bg.addColorStop(1, '#000')
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, c.width, c.height)
  }, [hue])
  const drag = (el: HTMLElement, e: React.PointerEvent, fn: (fx: number, fy: number, done: boolean) => void): void => {
    el.setPointerCapture(e.pointerId)
    const at = (ev: PointerEvent | React.PointerEvent, done: boolean): void => {
      const rc = el.getBoundingClientRect()
      fn(Math.min(1, Math.max(0, (ev.clientX - rc.left) / rc.width)), Math.min(1, Math.max(0, (ev.clientY - rc.top) / rc.height)), done)
    }
    at(e, false)
    const move = (ev: PointerEvent): void => at(ev, false)
    const up = (ev: PointerEvent): void => {
      at(ev, true)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
  }
  return (
    <div className="hsv">
      <div className="hsv-sv" onPointerDown={(e) => drag(e.currentTarget, e, (fx, fy, done) => onChange(hsvToHex(hue, fx, 1 - fy), done))}>
        <canvas ref={sv} width={200} height={110} />
        <div className="hsv-dot" style={{ left: `${s * 100}%`, top: `${(1 - v) * 100}%` }} />
      </div>
      <div
        className="hsv-hue"
        onPointerDown={(e) =>
          drag(e.currentTarget, e, (fx, _fy, done) => {
            const h = fx * 359.9
            setHue(h)
            onChange(hsvToHex(h, s || 1, v || 1), done)
          })
        }
      >
        <div className="hsv-dot" style={{ left: `${(hue / 360) * 100}%`, top: '50%' }} />
      </div>
    </div>
  )
}

export function ColorPanel() {
  useEditor()
  const [recent, setRecent] = useState<string[]>([])
  const use = (c: string): void => {
    editor.setColor('fg', c)
    setRecent((r) => [c, ...r.filter((x) => x !== c)].slice(0, 10))
  }
  const [r, g, b] = parseColor(editor.fg)
  const iracing = editor.doc?.game === 'iracing'
  return (
    <div className="panel-body">
      <HsvPicker
        color={editor.fg}
        onChange={(c, done) => {
          if (done) use(c)
          else {
            editor.fg = c
            editor.emit()
          }
        }}
      />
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
          {editor.doc?.game !== 'image' && editor.doc?.game !== 'acc' && <div className="row small muted">{iracing ? 'Spec map finishes' : 'Region colors'}</div>}
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
            {editor.doc?.game === 'image' || editor.doc?.game === 'acc'
              ? null
              : iracing
              ? SPEC_PRESETS.slice(0, 8).map((p) => (
                  <div
                    key={p.id}
                    title={`${p.label}: ${describeSpec(...p.rgb)}`}
                    onClick={() => use(specHex(p.rgb))}
                    style={{ width: 22, height: 22, background: specHex(p.rgb), border: '1px solid #888', borderRadius: 3, cursor: 'pointer' }}
                  />
                ))
              : REGION_COLORS.map((c) => (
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
      {(['file', 'library'] as const).map((place) => editor.swatchGroups(place).map((g) => <SwatchGroupView key={g.id} place={place} g={g} use={use} />))}
      <div className="row swatch-actions">
        <button onClick={() => editor.newSwatchGroup()} title={editor.doc ? 'New Swatch Group in This File' : 'New Swatch Group in the Library'}>
          New Group
        </button>
        <button onClick={() => editor.addLayerColors(editor.doc ? 'file' : 'library')} disabled={editor.activeLayer?.kind !== 'pixel'} title="New Swatch Group from Layer Colors">
          From Layer
        </button>
        <button
          onClick={() => {
            editor.dialog = 'brand-colors'
            editor.emit()
          }}
          title="Brand Colors"
        >
          Brands...
        </button>
        <button onClick={() => void editor.command('car-paints')} title="Factory Paint Colors">
          Car Paints...
        </button>
        <button onClick={() => void editor.openLogoLibrary()} title="Logo and Palette Library: saved logos and palettes by company">
          Library...
        </button>
        <button onClick={() => void editor.importSwatches()} title="Import Swatches (.ase, .aco, .gpl)">
          Import...
        </button>
        <button onClick={() => void editor.command('livery-colors')} disabled={!editor.doc} title="Livery Colors: swap a color everywhere in the livery, or recolor it from a palette (Ctrl+Alt+K)">
          Recolor...
        </button>
      </div>
    </div>
  )
}

/** One swatch group: click a color for the foreground, Ctrl+click for the background, Alt+click to delete it. */
function SwatchGroupView({ place, g, use }: { place: SwatchPlace; g: SwatchGroup; use: (c: string) => void }) {
  const [open, setOpen] = useState(true)
  const rename = async (): Promise<void> => {
    const n = await editor.prompt('Group Name', 'Name', g.name)
    if (n !== null) editor.renameSwatchGroup(place, g.id, n)
  }
  const groupMenu = async (e: React.MouseEvent): Promise<void> => {
    e.preventDefault()
    const pick = await window.api.popupMenu([
      { id: 'add', label: 'New Swatch from Foreground Color' },
      { id: 'layer', label: 'Add Colors from Layer', enabled: editor.activeLayer?.kind === 'pixel' },
      { type: 'separator' },
      { id: 'rename', label: 'Rename Group...' },
      { id: 'copy', label: place === 'file' ? 'Add to Library' : 'Add to File', enabled: place === 'file' || !!editor.doc },
      { id: 'export', label: 'Export Swatches...', enabled: g.colors.length > 0 },
      { type: 'separator' },
      { id: 'delete', label: 'Delete Group' }
    ])
    if (pick === 'add') editor.addSwatch(place, g.id, toHex(...parseColor(editor.fg)))
    else if (pick === 'layer') editor.addLayerColors(place, g.id)
    else if (pick === 'rename') await rename()
    else if (pick === 'copy') editor.copySwatchGroup(place, g.id)
    else if (pick === 'export') await editor.exportSwatchGroup(place, g.id)
    else if (pick === 'delete') editor.deleteSwatchGroup(place, g.id)
  }
  const swatchMenu = async (e: React.MouseEvent, i: number): Promise<void> => {
    e.preventDefault()
    const pick = await window.api.popupMenu([
      { id: 'rename', label: 'Rename Swatch...' },
      { id: 'bg', label: 'Set Background Color' },
      { type: 'separator' },
      { id: 'delete', label: 'Delete Swatch' }
    ])
    if (pick === 'rename') await renameSwatch(i)
    else if (pick === 'bg') editor.setColor('bg', g.colors[i].hex)
    else if (pick === 'delete') editor.removeSwatch(place, g.id, i)
  }
  const renameSwatch = async (i: number): Promise<void> => {
    const c = g.colors[i]
    const n = await editor.prompt('Swatch Name', 'Name', c.name ?? '')
    if (n !== null) editor.renameSwatch(place, g.id, i, n)
  }
  return (
    <div className="swatch-group">
      <div className="swatch-group-head" onContextMenu={(e) => void groupMenu(e)} onDoubleClick={() => void rename()}>
        <button className="ghost twisty" onClick={() => setOpen(!open)} onDoubleClick={(e) => e.stopPropagation()}>
          {open ? '\u25BE' : '\u25B8'}
        </button>
        <span className="grow">{g.name}</span>
        {place === 'library' && (
          <span className="lib-tag" title="Library Group, Shown in Every File">
            Library
          </span>
        )}
        <button className="ghost" title="New Swatch from Foreground Color" onClick={() => editor.addSwatch(place, g.id, toHex(...parseColor(editor.fg)))} onDoubleClick={(e) => e.stopPropagation()}>
          +
        </button>
        <button className="ghost" title="Group Options" onClick={(e) => void groupMenu(e)} onDoubleClick={(e) => e.stopPropagation()}>
          {'\u22EF'}
        </button>
      </div>
      {open && (
        <div className="swatch-grid">
          {g.colors.map((c, i) => (
            <div
              key={`${i}${c.hex}`}
              className="s"
              style={{ background: c.hex }}
              title={c.name ? `${c.name} (${c.hex.toUpperCase()})` : c.hex.toUpperCase()}
              onClick={(e) => {
                if (e.altKey) editor.removeSwatch(place, g.id, i)
                else if (e.ctrlKey || e.metaKey) editor.setColor('bg', c.hex)
                else use(c.hex)
              }}
              onDoubleClick={(e) => !e.altKey && void renameSwatch(i)}
              onContextMenu={(e) => void swatchMenu(e, i)}
            />
          ))}
        </div>
      )}
    </div>
  )
}

/** Layers that write a finish into the material map; a click selects one. */
function LayerFinishList() {
  const doc = editor.doc
  if (!doc) return null
  const rows = [...doc.walk()].filter(({ layer }) => layer.finish && !doc.isInRegion(layer))
  if (!rows.length) return null
  return (
    <>
      <div className="section-title" style={{ marginTop: 12 }}>
        Layer Finishes
      </div>
      {rows.map(({ layer }) => (
        <div key={layer.id} className={`finish-row${editor.activeId === layer.id ? ' on' : ''}${layer.visible ? '' : ' off'}`} onClick={() => editor.selectLayer(layer.id)}>
          <span className="finish-chip" style={{ background: toHex(...layer.finish!) }} />
          <span className="finish-name">{layer.name}</span>
          <span className="muted small">{finishName(doc.game, layer.finish!, editor.regionFinishes)}</span>
        </div>
      ))}
    </>
  )
}

/** iRacing's spec map: each pixel's red is metallic, green roughness, blue clear coat. */
function IracingMaterials() {
  const doc = editor.doc!
  const spec = doc.specRoot()
  const [r, g, b] = parseColor(editor.fg)
  const paintLayer = (): void => {
    if (!spec || spec.kind !== 'group') return
    const hit = [...spec.children].reverse().find((l) => l.kind === 'pixel')
    if (hit) editor.selectLayer(hit.id)
    spec.open = true
  }
  const setChannel = (i: 0 | 1 | 2, v: number): void => {
    const c: [number, number, number] = [r, g, b]
    c[i] = v
    editor.setColor('fg', toHex(...c))
  }
  return (
    <div className="panel-body">
      <div className="section-title" style={{ marginTop: 0 }} title="car_spec_<ID>.tga sets the finish of every pixel: red is how metallic, green how rough, blue the clear coat (0 none, 16 shiny, 255 dull)">
        Spec Map
      </div>
      <div className="spec-presets">
        {SPEC_PRESETS.map((p) => (
          <button
            key={p.id}
            className={specHex(p.rgb) === editor.fg.toLowerCase() ? 'on' : ''}
            title={describeSpec(...p.rgb)}
            onClick={() => {
              editor.setColor('fg', specHex(p.rgb))
              paintLayer()
            }}
          >
            <span className="chip-c" style={{ background: specHex(p.rgb) }} />
            {p.label}
          </button>
        ))}
      </div>
      <div className="section-title">Mix a finish (foreground color)</div>
      {(
        [
          ['Metallic (R)', 0, r],
          ['Roughness (G)', 1, g],
          ['Clear coat (B)', 2, b]
        ] as const
      ).map(([label, i, val]) => (
        <div key={label} className="adj-row">
          <span className="muted">{label}</span>
          <input type="range" min={0} max={255} value={val} onChange={(e) => setChannel(i, +e.target.value)} />
          <span className="val">{val}</span>
        </div>
      ))}
      <div className="muted small">{describeSpec(r, g, b)}</div>
      <LayerFinishList />
      <div className="row" style={{ marginTop: 10, flexWrap: 'wrap' }}>
        <button className={editor.regionView ? 'on' : ''} onClick={() => editor.setRegionView(!editor.regionView)}>
          Show spec map
        </button>
        {!spec && <button onClick={() => editor.createSpecMapGroup()}>Create spec map group</button>}
        {spec && <button onClick={paintLayer}>Paint the spec map</button>}
      </div>
    </div>
  )
}

export function MaterialsPanel() {
  useEditor()
  const doc = editor.doc
  if (doc?.game === 'iracing') return <IracingMaterials />
  const region = doc?.regionRoot()
  const selectRegionLayer = (index: number): void => {
    if (!doc || !region || region.kind !== 'group') return
    const want = new RegExp(`region\\s*${index}\\b|${REGION_COLORS[index].key}`, 'i')
    const hit = region.children.find((l) => want.test(l.name))
    if (hit) editor.selectLayer(hit.id, !!hit.mask && hit.kind !== 'pixel')
  }
  return (
    <div className="panel-body">
      <div className="section-title" style={{ marginTop: 0 }} title="Preview finishes for each region. LMU's showroom sets the real ones.">
        Region Colors
      </div>
      {REGION_COLORS.map((c, i) => (
        <div key={c.key} className="region-row">
          <div
            className="chip-c"
            style={{ background: toHex(...c.rgb) }}
            title="Use this color and select its region layer"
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
      <LayerFinishList />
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
    </div>
  )
}

const ROLES: [PartRole, string][] = [
  ['livery', 'Livery'],
  ['original', 'Own material'],
  ['glass', 'Glass'],
  ['tyre', 'Tire'],
  ['rim', 'Rim'],
  ['black', 'Black trim'],
  ['hidden', 'Hidden']
]

let lightingSave = 0

/** Lettering on the 3D car's tires. The games draw their own tires, so this is only for the preview. */
export function TireBrandRow() {
  useEditor()
  const game = editor.gameTireBrand
  return (
    <div className="row">
      <span className="lbl">Tires</span>
      <select
        className="grow"
        aria-label="Tire lettering"
        value={editor.tireBrandSetting}
        onChange={(e) => void editor.setTireBrandSetting(e.target.value as TireBrandSetting)}
        title="Lettering on the tires in the 3D view, photos, and videos. The game puts its own tires on the car; the livery file can't change them."
      >
        <option value="auto">Game's tires{game ? ` (${TIRE_BRANDS[game].label})` : ''}</option>
        {(Object.keys(TIRE_BRANDS) as TireBrand[]).map((b) => (
          <option key={b} value={b}>
            {TIRE_BRANDS[b].label}
          </option>
        ))}
        <option value="off">Plain</option>
      </select>
    </div>
  )
}

/** The lettering's color: Michelin marks its WEC Hypercar slicks by compound. */
export function TireCompoundRow() {
  useEditor()
  if (editor.tireBrandSetting === 'off') return null
  const auto = editor.gameTireLook?.compound
  return (
    <div className="row">
      <span className="lbl">Compound</span>
      <select
        className="grow"
        aria-label="Tire compound"
        value={editor.tireCompoundSetting}
        onChange={(e) => void editor.setTireCompoundSetting(e.target.value as TireCompoundSetting)}
        title="Michelin's Hypercar tires are lettered in the compound's color, with a line near the rim: soft white, medium yellow, hard red, wet blue"
      >
        <option value="auto">Game's look{auto ? ` (${TIRE_COMPOUNDS[auto].label})` : ' (brand colors)'}</option>
        <option value="plain">Brand colors</option>
        {(Object.keys(TIRE_COMPOUNDS) as TireCompound[]).map((c) => (
          <option key={c} value={c}>
            {TIRE_COMPOUNDS[c].label}
          </option>
        ))}
      </select>
    </div>
  )
}

export function CarPanel() {
  useEditor()
  const m = editor.model
  const v = editor.viewer
  const [filter, setFilter] = useState('')
  const [light, setLight] = useState<Lighting3D>(() => ({ ...LIGHTING_DEFAULTS, ...editor.app?.lighting3D }))
  const changeLight = (patch: Partial<Lighting3D>): void => {
    const next = { ...light, ...patch }
    setLight(next)
    v?.setLighting(patch)
    // Sliders fire on every step; save once they stop.
    window.clearTimeout(lightingSave)
    lightingSave = window.setTimeout(() => void editor.saveAppSettings({ lighting3D: next }), 400)
  }
  const preset = TIME_PRESETS.find((p) => p.time === light.time)
  const choices = editor.modelChoices()
  const parts = (m?.parts ?? []).filter((p) => !filter || `${p.name} ${p.material}`.toLowerCase().includes(filter.toLowerCase()))
  return (
    <div className="panel-body">
      <div className="row">
        <span className="lbl">Model</span>
        {choices.length > 0 && (
          <select className="grow" aria-label="Car model" style={{ minWidth: 0, width: '100%' }}
            value={choices.find((c) => c.path === m?.path)?.path ?? ''} onChange={e => void editor.pickCarModel(e.target.value)}
            title="Loads the car, and with a file open, opens it with this file's template from now on">
            <option value="" disabled>Choose a car</option>
            {choices.map(car => <option key={car.path} value={car.path}>{car.label}</option>)}
          </select>
        )}
      </div>
      <div className="row">
        <div className="grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={m?.path ?? ''}>
          {m ? `${m.name}${m.format ? ` (${m.format})` : ''}` : 'None'}
        </div>
      </div>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <button onClick={() => void editor.loadModelDialog()}>Load model...</button>
        <button disabled={!m?.path || !editor.doc} onClick={() => void editor.linkModelToTemplate()} title="Open this model automatically with this template">
          Link to template
        </button>
      </div>
      {m && (
        <>
          <div className="row">
            <span className="lbl">Texture V</span>
            <label>
              <input type="checkbox" checked={m.flipY} onChange={(e) => editor.setModelOptions({ flipY: e.target.checked })} />
              Flip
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
            <button disabled={!editor.doc} onClick={() => editor.panelLinesDialog()} title="Draws the car's panel and shut lines on a new layer, read from the model's part edges and creases">
              Panel lines...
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
        <span className="lbl">Lighting</span>
        <select className="grow" value={light.mode} onChange={(e) => changeLight({ mode: e.target.value as Lighting3D['mode'] })}>
          <option value="studio">Studio</option>
          <option value="track">Circuit de la Sarthe</option>
        </select>
      </div>
      {light.mode === 'studio' ? (
        <div className="row">
          <span className="lbl">Background</span>
          <input
            type="color"
            defaultValue={editor.app?.background3D ?? '#2a2c30'}
            onChange={(e) => {
              v?.setBackground(e.target.value)
              void editor.saveAppSettings({ background3D: e.target.value })
            }}
          />
        </div>
      ) : (
        <>
          <div className="row">
            <span className="lbl">Preset</span>
            <select
              className="grow"
              value={preset?.label ?? ''}
              onChange={(e) => {
                const p = TIME_PRESETS.find((q) => q.label === e.target.value)
                if (p) changeLight({ time: p.time })
              }}
            >
              {!preset && <option value="">Custom</option>}
              {TIME_PRESETS.map((p) => (
                <option key={p.label} value={p.label}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
          <div className="row">
            <span className="lbl">Time</span>
            <input type="range" className="grow" min={0} max={23.75} step={0.25} value={light.time} onChange={(e) => changeLight({ time: +e.target.value })} />
            <span style={{ width: 40, textAlign: 'right' }}>{formatClock(light.time)}</span>
          </div>
          <div className="row">
            <span className="lbl">Heading</span>
            <input type="range" className="grow" min={0} max={359} step={1} value={light.heading} onChange={(e) => changeLight({ heading: +e.target.value })} />
            <span style={{ width: 40, textAlign: 'right' }}>{light.heading}°</span>
          </div>
          <div className="row">
            <span className="lbl">Weather</span>
            <select className="grow" value={light.weather} onChange={(e) => changeLight({ weather: e.target.value })}>
              {WEATHER.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.label}
                </option>
              ))}
            </select>
          </div>
        </>
      )}
      <div className="row">
        <span className="lbl">Exposure</span>
        <input type="range" className="grow" min={40} max={200} defaultValue={100} onChange={(e) => v?.setExposure(+e.target.value / 100)} />
      </div>
      <TireBrandRow />
      <TireCompoundRow />
    </div>
  )
}

/** Undo history as a list: click a step to go back to it (Photoshop's History, Krita's Undo History). */
export function HistoryPanel() {
  useEditor()
  const done = editor.history.entries
  const todo = editor.history.futureEntries
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current?.querySelector('.cur')
    el?.scrollIntoView({ block: 'nearest' })
  }, [done.length])
  if (!editor.doc) return <div className="muted" style={{ padding: 12 }}>No document open.</div>
  return (
    <div className="panel-body history" ref={ref}>
      <button className={`hist${done.length === 0 ? ' cur' : ''}`} onClick={() => editor.historyGoto(0)}>
        Opened
      </button>
      {done.map((label, i) => (
        <button key={`d${i}`} className={`hist${i === done.length - 1 ? ' cur' : ''}`} onClick={() => editor.historyGoto(i + 1)}>
          {label}
        </button>
      ))}
      {todo.map((label, i) => (
        <button key={`f${i}`} className="hist undone" onClick={() => editor.historyGoto(done.length + i + 1)}>
          {label}
        </button>
      ))}
    </div>
  )
}

function versionDate(iso: string): string {
  const d = new Date(iso)
  return isNaN(+d) ? '' : d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function VersionThumb({ e }: { e: VersionEntry }) {
  const [url, setUrl] = useState<string | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    void editor.versionThumbUrl(e).then((u) => live && setUrl(u))
    return () => {
      live = false
    }
  }, [e])
  return <div className="vthumb">{url ? <img src={url} alt="" /> : url === null ? <span className="muted small">Missing</span> : null}</div>
}

/** Named versions of the open file: save one, compare two, go back to one. */
export function VersionsPanel() {
  useEditor()
  const [sel, setSel] = useState<number | null>(null)
  const doc = editor.doc
  if (!doc) return <div className="muted" style={{ padding: 12 }}>No document open.</div>
  const list = [...editor.versions].reverse()
  return (
    <div className="panel-body versions">
      <div className="versions-bar">
        <button onClick={() => void editor.command('save-version')}>Save Version...</button>
        <button disabled={!list.length} onClick={() => editor.openCompare()}>
          Compare...
        </button>
      </div>
      {!list.length && (
        <div className="muted small versions-empty">
          {doc.path
            ? 'No versions yet.'
            : 'Save the file to keep versions.'}
        </div>
      )}
      {list.map((e) => (
        <div key={e.n} className={`vrow${sel === e.n ? ' on' : ''}`} onClick={() => setSel(sel === e.n ? null : e.n)} title={e.note || undefined}>
          <VersionThumb e={e} />
          <div className="vinfo">
            <div className="vlabel">{e.label}</div>
            <div className="muted small">{versionDate(e.date)}</div>
            {e.note && <div className="vnote small">{e.note}</div>}
            {sel === e.n && (
              <div className="vacts" onClick={(ev) => ev.stopPropagation()}>
                <button onClick={() => editor.openCompare(e.n, 'now')}>Compare</button>
                <button onClick={() => void editor.restoreVersion(e.n)}>Go Back</button>
                <button onClick={() => editor.showVersionFile(e.n)}>Show File</button>
                <button onClick={() => void editor.removeVersion(e.n)}>Remove</button>
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}
