import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { editor } from '../editor/Editor'
import { filterById, type FilterValues } from '../editor/filters'
import { PATTERNS, drawPattern, type PatternOptions } from '../editor/patterns'
import { createCanvas } from '../doc/document'
import { IRACING_KINDS, iracingFileNames } from '../iracing/spec'
import type { IracingExportSettings, IracingPaintKind, TemplateEntry, TemplateSource } from '../../../shared/ipc'
import { useEditor } from './useEditor'
import { Icons } from './icons'

// Dialogs for the template library, iRacing export, filters, selection changes, pattern
// layers and the grid.

export function Modal({ title, children, foot, onClose, width }: { title: string; children: ReactNode; foot: ReactNode; onClose: () => void; width?: number }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={width ? { width } : undefined} onKeyDown={(e) => e.stopPropagation()}>
        <h2>{title}</h2>
        <div className="body">{children}</div>
        <div className="foot">{foot}</div>
      </div>
    </div>
  )
}

export const closeDialog = (): void => {
  editor.dialog = null
  editor.emit()
}

function Range({ label, value, min, max, step = 1, unit = '', onChange }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (v: number) => void }) {
  return (
    <div className="row">
      <span className="lbl">{label}</span>
      <input className="grow" type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)} />
      <input
        className="num"
        type="number"
        min={min}
        max={max}
        step={step}
        value={Number.isInteger(step) ? Math.round(value) : Math.round(value * 100) / 100}
        onChange={(e) => onChange(Math.min(max, Math.max(min, +e.target.value)))}
      />
      <span className="muted small" style={{ minWidth: 16 }}>
        {unit}
      </span>
    </div>
  )
}

// ---------------------------------------------------------------- template library

const CLASS_LABELS: Record<string, string> = { HYPER: 'Hypercar', LMP2: 'LMP2', LMP3: 'LMP3', GT3: 'LMGT3', GTE: 'GTE' }

/** "Template_GT3_AstonMartinVantage_2025_ELMS" -> class GT3, "Aston Martin Vantage", "2025 ELMS". */
export function prettyTemplate(name: string): { cls: string | null; title: string; tags: string } {
  const parts = name
    .replace(/\.(psd|psb)$/i, '')
    .replace(/^template[\s_-]*/i, '')
    .split(/[_\s]+/)
    .filter(Boolean)
  let cls: string | null = null
  if (parts.length > 1 && CLASS_LABELS[parts[0].toUpperCase()]) cls = parts.shift()!.toUpperCase()
  const tags = parts.filter((p) => /^(\d{4}|ELMS|WEC|IMSA)$/i.test(p))
  const rest = parts.filter((p) => !tags.includes(p))
  const title = rest
    .join(' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([a-z])(\d)/g, '$1 $2')
  return { cls, title: title || name, tags: tags.join(' ') }
}

const thumbCache = new Map<string, string | null>()

function Thumb({ entry, onMissing }: { entry: TemplateEntry; onMissing: (missing: boolean) => void }) {
  const key = `${entry.path}|${entry.mtime}`
  const [url, setUrl] = useState<string | null | undefined>(thumbCache.has(key) ? thumbCache.get(key) : undefined)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (url !== undefined) {
      onMissing(!url)
      return
    }
    const el = ref.current
    if (!el) return
    let live = true
    const io = new IntersectionObserver((items) => {
      if (!items.some((i) => i.isIntersecting)) return
      io.disconnect()
      void window.api.templateThumb(entry.path).then((u) => {
        thumbCache.set(key, u)
        if (live) {
          setUrl(u)
          onMissing(!u)
        }
      })
    })
    io.observe(el)
    return () => {
      live = false
      io.disconnect()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, url])
  const p = prettyTemplate(entry.name)
  return (
    <div className="tpl-thumb" ref={ref}>
      {url ? <img src={url} alt="" draggable={false} /> : <span className="ph">{p.cls ?? (entry.source === 'iracing' ? 'iR' : 'PSD')}</span>}
    </div>
  )
}

function TemplateCard({ entry, onRemoved }: { entry: TemplateEntry; onRemoved: () => void }) {
  const [missing, setMissing] = useState(false)
  const p = prettyTemplate(entry.name)
  return (
    <div className="tpl-card" title={entry.path}>
      <button className="tpl-open" onClick={() => void editor.openTemplate(entry, missing)}>
        <Thumb entry={entry} onMissing={setMissing} />
        <div className="tpl-meta">
          <b>{p.title}</b>
          <span className="muted small">
            {[p.cls ? CLASS_LABELS[p.cls] : null, p.tags, entry.source === 'library' ? 'My library' : entry.source === 'iracing' ? 'iRacing' : null].filter(Boolean).join(' · ')}
          </span>
        </div>
      </button>
      {entry.source === 'library' && (
        <button
          className="tpl-remove icon"
          title="Remove from my library (moves the file to the bin)"
          onClick={async () => {
            const r = await window.api.message({ type: 'question', message: `Remove "${p.title}" from your library?`, buttons: ['Remove', 'Cancel'], defaultId: 1, cancelId: 1 })
            if (r.response === 0 && (await window.api.removeTemplate(entry.path))) onRemoved()
          }}
        >
          {Icons.trash}
        </button>
      )}
    </div>
  )
}

type GalleryTab = 'all' | TemplateSource

/** Every template the app knows about, with thumbnails: click one to start a livery from it. */
export function TemplateGallery({ limitHeight }: { limitHeight?: boolean }) {
  useEditor()
  const [list, setList] = useState<TemplateEntry[] | null>(null)
  const [tab, setTab] = useState<GalleryTab>('all')
  const [cls, setCls] = useState<string>('all')
  const [q, setQ] = useState('')
  const reload = (): void => {
    void window.api.listTemplates().then(setList)
  }
  useEffect(reload, [])
  const a = editor.app
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: list?.length ?? 0, lmu: 0, iracing: 0, library: 0 }
    for (const e of list ?? []) c[e.source]++
    return c
  }, [list])
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    return (list ?? []).filter((e) => {
      if (tab !== 'all' && e.source !== tab) return false
      const p = prettyTemplate(e.name)
      if (cls !== 'all' && p.cls !== cls) return false
      const hay = `${e.name} ${p.title} ${p.tags} ${p.cls ? CLASS_LABELS[p.cls] : ''} ${e.folder}`.toLowerCase()
      return words.every((w) => hay.includes(w))
    })
  }, [list, tab, cls, q])
  const classes = useMemo(() => [...new Set((list ?? []).map((e) => prettyTemplate(e.name).cls).filter((c): c is string => !!c))], [list])

  const findLmu = async (): Promise<void> => {
    const p = await window.api.detectLmu()
    if (p) {
      await editor.saveAppSettings({ lmuInstallPath: p })
      reload()
    } else {
      const f = await window.api.pickFolder('LMU templates folder (Le Mans Ultimate\\Support\\LiveryTemplates)')
      if (f) {
        await editor.saveAppSettings({ templatesFolder: f })
        reload()
      }
    }
  }
  const pickIracing = async (): Promise<void> => {
    const f = await window.api.pickFolder('Folder with iRacing paint templates', a?.iracingTemplatesFolder ?? undefined)
    if (f) {
      await editor.saveAppSettings({ iracingTemplatesFolder: f })
      reload()
    }
  }

  const tabs: [GalleryTab, string][] = [
    ['all', 'All'],
    ['lmu', 'Le Mans Ultimate'],
    ['iracing', 'iRacing'],
    ['library', 'My library']
  ]
  return (
    <div className="gallery">
      <div className="gallery-head">
        <div className="seg">
          {tabs.map(([t, label]) => (
            <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
              {label} <span className="muted small">{counts[t] ?? 0}</span>
            </button>
          ))}
        </div>
        {classes.length > 1 && (
          <select value={cls} onChange={(e) => setCls(e.target.value)} title="Car class">
            <option value="all">All classes</option>
            {classes.map((c) => (
              <option key={c} value={c}>
                {CLASS_LABELS[c] ?? c}
              </option>
            ))}
          </select>
        )}
        <input type="search" className="grow" placeholder="Search templates" value={q} onChange={(e) => setQ(e.target.value)} />
        <button
          title="Copy a .psd into your template library"
          onClick={async () => {
            if ((await editor.addTemplatesDialog()).length) reload()
          }}
        >
          Add...
        </button>
        <button title="Show the library folder" onClick={async () => void window.api.openPath(await window.api.libraryFolder())}>
          {Icons.folder}
        </button>
      </div>
      <div className={`gallery-grid${limitHeight ? ' limit' : ''}`}>
        {list === null && <div className="muted small">Looking for templates...</div>}
        {list !== null && shown.map((e) => <TemplateCard key={e.path} entry={e} onRemoved={reload} />)}
        {list !== null && !shown.length && (
          <div className="gallery-empty">
            {(tab === 'all' || tab === 'lmu') && !counts.lmu && (
              <p>
                No Le Mans Ultimate templates found. They come with the game, in <code>Le Mans Ultimate\Support\LiveryTemplates</code>.{' '}
                <button onClick={() => void findLmu()}>Find them</button>
              </p>
            )}
            {(tab === 'all' || tab === 'iracing') && !counts.iracing && (
              <p>
                iRacing's paint templates are downloaded per car from iRacing's website as .psd files. Put them in one folder and pick it here.{' '}
                <button onClick={() => void pickIracing()}>Choose folder</button>
              </p>
            )}
            {tab === 'library' && !counts.library && <p>Your own starting points: File &gt; Save as Template keeps a copy of the open file here, and Add... copies any .psd in.</p>}
            {list.length > 0 && q && <p className="muted">Nothing matches "{q}".</p>}
          </div>
        )}
      </div>
      {list !== null && (counts.lmu > 0 || counts.iracing > 0) && (
        <div className="muted small" style={{ marginTop: 6 }}>
          A template opens as a new, untitled file: saving never changes the template itself.
          {counts.iracing === 0 && (
            <>
              {' '}
              <a className="link" onClick={() => void pickIracing()}>
                Add an iRacing templates folder
              </a>
            </>
          )}
        </div>
      )}
    </div>
  )
}

function TemplatesDialog() {
  return (
    <Modal title="New From Template" width={920} onClose={closeDialog} foot={<button onClick={closeDialog}>Close</button>}>
      <TemplateGallery limitHeight />
    </Modal>
  )
}

function SaveTemplateDialog() {
  const [name, setName] = useState(editor.lmuDefaultName())
  const go = async (): Promise<void> => {
    await editor.saveAsTemplate(name)
  }
  return (
    <Modal
      title="Save as Template"
      onClose={closeDialog}
      foot={
        <>
          <button onClick={closeDialog}>Cancel</button>
          <button className="primary" disabled={!name.trim()} onClick={() => void go()}>
            Save
          </button>
        </>
      }
    >
      <p>Keeps a copy of this file, with all its layers, in your template library. It shows under My library when you start a new livery.</p>
      <div className="row">
        <span className="lbl">Name</span>
        <input className="grow" type="text" value={name} autoFocus onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void go()} />
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------- iRacing export

function ExportIracingDialog() {
  const a = editor.app
  const d = editor.doc
  const defaults = editor.iracingDefaults()
  const [folder, setFolder] = useState(a?.iracingPaintFolder ?? '')
  const [cars, setCars] = useState<string[]>([])
  const [kind, setKind] = useState<IracingPaintKind>(defaults.kind)
  const [car, setCar] = useState(defaults.carFolder)
  const [size, setSize] = useState<2048 | 1024>(defaults.size)
  const [spec, setSpec] = useState(defaults.spec)
  const [custId, setCustId] = useState(a?.iracingCustomerId ?? '')
  const [teamId, setTeamId] = useState(a?.iracingTeamId ?? '')
  const [note, setNote] = useState('')
  useEffect(() => {
    if (folder) return
    void window.api.iracingPaintFolder().then(async (p) => {
      if (p) {
        setFolder(p)
        setNote('Found iRacing\'s paint folder in Documents.')
      } else {
        const docs = await window.api.documentsFolder()
        setNote(`No iRacing paint folder yet. iRacing makes it when installed: ${docs}${docs.includes('\\') ? '\\' : '/'}iRacing${docs.includes('\\') ? '\\' : '/'}paint`)
      }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    if (!folder) return setCars([])
    void window.api.listDirs(folder).then(setCars)
  }, [folder])
  const id = kind === 'team' ? teamId : custId
  const names = iracingFileNames(kind, id.trim() || (kind === 'team' ? 'TEAMID' : 'CUSTID'))
  const kindInfo = IRACING_KINDS.find((k) => k.id === kind)!
  const ok = !!folder && /^\d+$/.test(id.trim()) && (!names.inCarFolder || !!car.trim())
  const go = async (): Promise<void> => {
    if (!ok) return
    closeDialog()
    if (kind !== 'team' && custId !== a?.iracingCustomerId) await editor.saveAppSettings({ iracingCustomerId: custId.trim() })
    if (kind === 'team' && teamId !== a?.iracingTeamId) await editor.saveAppSettings({ iracingTeamId: teamId.trim() })
    const s: IracingExportSettings = { kind, carFolder: car.trim(), size, spec }
    await editor.exportIracing(folder, s, id)
  }
  const hasSpec = !!d?.specRoot()
  return (
    <Modal
      title="Export to iRacing"
      width={640}
      onClose={closeDialog}
      foot={
        <>
          <button onClick={closeDialog}>Cancel</button>
          <button className="primary" disabled={!ok} onClick={() => void go()}>
            Export
          </button>
        </>
      }
    >
      <p>
        Writes <code>{names.paint}</code>
        {spec && names.spec && (
          <>
            {' '}
            and <code>{names.spec}</code>
          </>
        )}{' '}
        as 24-bit TGA where iRacing looks for custom paints. You see them in the sim; other drivers see them through a paint sharing service such as Trading Paints.
      </p>
      <div className="row">
        <span className="lbl">Paint folder</span>
        <div className="path grow">
          <input type="text" value={folder} onChange={(e) => setFolder(e.target.value)} placeholder="...\Documents\iRacing\paint" />
          <button
            onClick={async () => {
              const p = await window.api.pickFolder("iRacing's paint folder (Documents\\iRacing\\paint)", folder || undefined)
              if (p) setFolder(p)
            }}
          >
            Browse
          </button>
        </div>
      </div>
      {note && <div className="row small muted" style={{ marginLeft: 104 }}>{note}</div>}
      <div className="row">
        <span className="lbl">Paint for</span>
        <select value={kind} onChange={(e) => setKind(e.target.value as IracingPaintKind)}>
          {IRACING_KINDS.map((k) => (
            <option key={k.id} value={k.id}>
              {k.label}
            </option>
          ))}
        </select>
        <span className="muted small grow">{kindInfo.hint}</span>
      </div>
      {names.inCarFolder && (
        <div className="row">
          <span className="lbl">Car folder</span>
          <input className="grow" type="text" list="iracing-cars" value={car} onChange={(e) => setCar(e.target.value)} placeholder="e.g. porsche963gtp" />
          <datalist id="iracing-cars">
            {cars.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </div>
      )}
      {names.inCarFolder && (
        <div className="row small muted" style={{ marginLeft: 104 }}>
          {cars.length ? `${cars.length} car folders in the paint folder. ` : ''}Each car's folder is named by iRacing (it is in the template's file name and on the car's page). iRacing makes it the first time you drive the car.
        </div>
      )}
      <div className="row">
        <span className="lbl">{kind === 'team' ? 'Team ID' : 'Customer ID'}</span>
        {kind === 'team' ? (
          <input type="text" inputMode="numeric" value={teamId} onChange={(e) => setTeamId(e.target.value.replace(/\D/g, ''))} placeholder="Team ID" style={{ width: 140 }} />
        ) : (
          <input type="text" inputMode="numeric" value={custId} onChange={(e) => setCustId(e.target.value.replace(/\D/g, ''))} placeholder="Customer ID" style={{ width: 140 }} />
        )}
        <span className="muted small">{kind === 'team' ? "On the team's page in iRacing." : 'In iRacing under Account (the number by your name).'}</span>
      </div>
      <div className="row">
        <span className="lbl">Size</span>
        <select value={size} onChange={(e) => setSize(+e.target.value as 2048 | 1024)}>
          <option value={2048}>2048 x 2048 (iRacing's size)</option>
          <option value={1024}>1024 x 1024</option>
        </select>
      </div>
      {names.spec && (
        <div className="row">
          <span className="lbl">Spec map</span>
          <label>
            <input type="checkbox" checked={spec} onChange={(e) => setSpec(e.target.checked)} />
            Also write the spec map (metallic, roughness, clear coat)
          </label>
        </div>
      )}
      {spec && names.spec && !hasSpec && <p className="small">This file has no spec map group, so the spec map is plain gloss paint all over. Layer &gt; Create Spec Map Group (iRacing) adds one to paint.</p>}
      <p className="small">In the sim, press Ctrl+R to reload paints after each export.</p>
    </Modal>
  )
}

// ---------------------------------------------------------------- filters

function FilterDialog() {
  useEditor()
  const s = editor.filterSession
  const [values, setValues] = useState<FilterValues>(() => ({ ...(s?.values ?? {}) }))
  if (!s) return null
  const def = filterById(s.def.id)!
  const set = (k: string, v: number | boolean | string): void => {
    const next = { ...values, [k]: v }
    setValues(next)
    editor.previewFilter(next)
  }
  const cancel = (): void => editor.cancelFilter()
  return (
    <div className="float-dialog">
      <Modal
        title={def.label}
        width={460}
        onClose={cancel}
        foot={
          <>
            <button
              onClick={() => {
                const v: FilterValues = {}
                for (const p of def.params) v[p.key] = p.default
                setValues(v)
                editor.previewFilter(v)
              }}
            >
              Reset
            </button>
            <span className="spacer" />
            <button onClick={cancel}>Cancel</button>
            <button className="primary" onClick={() => editor.applyFilter()}>
              Apply
            </button>
          </>
        }
      >
        <p className="small muted">
          On {s.edit.layer.name}
          {s.edit.which === 'mask' ? ' (mask)' : ''}
          {editor.selection ? ', inside the selection' : ''}. The image shows the result as you change it.
        </p>
        {def.params.map((p) => {
          const v = values[p.key] ?? p.default
          if (p.type === 'bool')
            return (
              <div className="row" key={p.key}>
                <span className="lbl" />
                <label>
                  <input type="checkbox" checked={!!v} onChange={(e) => set(p.key, e.target.checked)} /> {p.label}
                </label>
              </div>
            )
          if (p.type === 'color')
            return (
              <div className="row" key={p.key}>
                <span className="lbl">{p.label}</span>
                <input type="color" value={String(v)} onChange={(e) => set(p.key, e.target.value)} />
                <button onClick={() => set(p.key, editor.fg)}>Foreground</button>
                <button onClick={() => set(p.key, editor.bg)}>Background</button>
              </div>
            )
          return <Range key={p.key} label={p.label} value={Number(v)} min={p.min ?? 0} max={p.max ?? 100} step={p.step ?? 1} unit={p.unit} onChange={(x) => set(p.key, x)} />
        })}
      </Modal>
    </div>
  )
}

// ---------------------------------------------------------------- selection

const MODIFY: Record<string, { title: string; label: string; def: number; max: number; hint: string }> = {
  feather: { title: 'Feather Selection', label: 'Radius', def: 8, max: 250, hint: 'Softens the edge so painting and filters fade out across it.' },
  grow: { title: 'Grow Selection', label: 'Grow by', def: 4, max: 500, hint: 'Moves the edge outwards.' },
  shrink: { title: 'Shrink Selection', label: 'Shrink by', def: 4, max: 500, hint: 'Moves the edge inwards.' },
  border: { title: 'Border Selection', label: 'Width', def: 10, max: 500, hint: 'Selects a band along the edge, for outlines and pinstripes.' },
  smooth: { title: 'Smooth Selection', label: 'Radius', def: 6, max: 100, hint: 'Rounds off corners and jagged edges.' }
}

function SelectModifyDialog() {
  const op = editor.modifyOp
  const m = MODIFY[op]
  const [px, setPx] = useState(m.def)
  const go = (): void => {
    closeDialog()
    editor.modifySelection(op, px)
  }
  return (
    <Modal
      title={m.title}
      width={420}
      onClose={closeDialog}
      foot={
        <>
          <button onClick={closeDialog}>Cancel</button>
          <button className="primary" onClick={go}>
            OK
          </button>
        </>
      }
    >
      <p className="small">{m.hint}</p>
      <Range label={m.label} value={px} min={1} max={m.max} unit="px" onChange={setPx} />
    </Modal>
  )
}

function ColorRangeDialog() {
  const [color, setColor] = useState(editor.fg)
  const [tol, setTol] = useState(32)
  const [mode, setMode] = useState<'replace' | 'add' | 'subtract'>('replace')
  return (
    <Modal
      title="Select Colour Range"
      width={460}
      onClose={closeDialog}
      foot={
        <>
          <button onClick={closeDialog}>Cancel</button>
          <button
            className="primary"
            onClick={() => {
              closeDialog()
              editor.selectColorRange(color, tol, mode)
            }}
          >
            Select
          </button>
        </>
      }
    >
      <p className="small">Selects every pixel of the image close to a colour, anywhere on the template (GIMP's Select by Colour). Use the eyedropper first to pick a colour from the image.</p>
      <div className="row">
        <span className="lbl">Colour</span>
        <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
        <button onClick={() => setColor(editor.fg)}>Foreground</button>
        <button onClick={() => setColor(editor.bg)}>Background</button>
      </div>
      <Range label="Fuzziness" value={tol} min={0} max={255} onChange={setTol} />
      <div className="row">
        <span className="lbl">Selection</span>
        <div className="seg">
          {(['replace', 'add', 'subtract'] as const).map((m) => (
            <button key={m} className={mode === m ? 'on' : ''} onClick={() => setMode(m)}>
              {m === 'replace' ? 'New' : m === 'add' ? 'Add' : 'Subtract'}
            </button>
          ))}
        </div>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------- pattern layer

function PatternPreview({ o }: { o: PatternOptions }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const g = c.getContext('2d')!
    g.clearRect(0, 0, c.width, c.height)
    // The preview shows the pattern at a third of its size in the document.
    const tmp = createCanvas(c.width * 3, c.height * 3)
    drawPattern(tmp, { x: 0, y: 0, w: tmp.width, h: tmp.height }, o)
    g.drawImage(tmp, 0, 0, c.width, c.height)
  }, [o])
  return <canvas ref={ref} width={400} height={180} className="pattern-preview checker" />
}

function PatternDialog() {
  const [id, setId] = useState(PATTERNS[0].id)
  const [scale, setScale] = useState(32)
  const [angle, setAngle] = useState(0)
  const [fg, setFg] = useState(editor.fg)
  const [bg, setBg] = useState(editor.bg)
  const [transparent, setTransparent] = useState(false)
  const o = useMemo<PatternOptions>(() => ({ id, scale, angle, fg, bg: transparent ? null : bg }), [id, scale, angle, fg, bg, transparent])
  const def = PATTERNS.find((p) => p.id === id)!
  return (
    <Modal
      title="New Pattern Layer"
      width={480}
      onClose={closeDialog}
      foot={
        <>
          <button onClick={closeDialog}>Cancel</button>
          <button
            className="primary"
            onClick={() => {
              closeDialog()
              editor.newPatternLayer(o, def.label.replace(/\s*\(.*\)$/, ''))
            }}
          >
            Create
          </button>
        </>
      }
    >
      <PatternPreview o={o} />
      <div className="row">
        <span className="lbl">Pattern</span>
        <select value={id} onChange={(e) => setId(e.target.value)}>
          {PATTERNS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      </div>
      <Range label="Scale" value={scale} min={2} max={512} unit="px" onChange={setScale} />
      <Range label="Angle" value={angle} min={-180} max={180} unit="°" onChange={setAngle} />
      <div className="row">
        <span className="lbl">Colours</span>
        <input type="color" value={fg} onChange={(e) => setFg(e.target.value)} title="Pattern colour" />
        <input type="color" value={bg} disabled={transparent} onChange={(e) => setBg(e.target.value)} title="Background colour" />
        <label>
          <input type="checkbox" checked={transparent} onChange={(e) => setTransparent(e.target.checked)} /> Transparent background
        </label>
      </div>
      <p className="small muted">{editor.selection ? 'Fills the selection.' : 'Fills the whole image. Make a selection first to fill only part of it.'} The pattern goes on a new layer.</p>
    </Modal>
  )
}

// ---------------------------------------------------------------- grid

function GridDialog() {
  const [size, setSize] = useState(editor.gridSize)
  const [show, setShow] = useState(editor.showGrid)
  const [snap, setSnap] = useState(editor.snapToGrid)
  const d = editor.doc
  return (
    <Modal
      title="Grid"
      width={540}
      onClose={closeDialog}
      foot={
        <>
          <button onClick={closeDialog}>Cancel</button>
          <button
            className="primary"
            onClick={() => {
              editor.setGrid({ gridSize: size, showGrid: show, snapToGrid: snap })
              closeDialog()
            }}
          >
            OK
          </button>
        </>
      }
    >
      <div className="row">
        <span className="lbl">Spacing</span>
        <input type="number" className="num" min={2} max={2048} value={size} onChange={(e) => setSize(Math.max(2, +e.target.value))} /> px
        {d && [32, 64, 128, 256, 512].map((v) => (
          <button key={v} className={size === v ? 'on' : ''} onClick={() => setSize(v)}>
            {v}
          </button>
        ))}
      </div>
      <div className="row">
        <span className="lbl" />
        <label>
          <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Show the grid
        </label>
      </div>
      <div className="row">
        <span className="lbl" />
        <label>
          <input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} /> Snap selections, shapes, gradients and moves to it
        </label>
      </div>
    </Modal>
  )
}

export function ExtraDialogs() {
  useEditor()
  switch (editor.dialog) {
    case 'templates':
      return <TemplatesDialog />
    case 'save-template':
      return <SaveTemplateDialog />
    case 'export-iracing':
      return <ExportIracingDialog />
    case 'filter':
      return <FilterDialog />
    case 'select-modify':
      return <SelectModifyDialog />
    case 'color-range':
      return <ColorRangeDialog />
    case 'pattern':
      return <PatternDialog />
    case 'grid':
      return <GridDialog />
    default:
      return null
  }
}
