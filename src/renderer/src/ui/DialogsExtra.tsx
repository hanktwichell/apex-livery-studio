import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { editor } from '../editor/Editor'
import { StripesDialog } from './StripesDialog'
import { CarPaintsDialog } from './CarPaintsDialog'
import { filterById, type FilterValues } from '../editor/filters'
import { PATTERNS, drawPattern, type PatternOptions } from '../editor/patterns'
import { lmuCarbonImage, whenLmuCarbonReady } from '../editor/lmuCarbon'
import { FADE_STYLES, type FadeOptions, type FadeStyle } from '../editor/fade'
import { patternLabel } from '../iracing/carPatterns'
import { STARTER_GRAPHICS } from '../editor/starterGraphics'
import { createCanvas } from '../doc/document'
import { DEFAULT_PANEL_OPTIONS, countKept, drawPanelLines, type PanelLineOptions, type PanelLineStyle } from '../three/panelLines'
import { IRACING_KINDS, iracingFileNames } from '../iracing/spec'
import type { AccLibraryCar, IracingExportSettings, IracingPaintKind, StockLivery, StockPackProgress, TemplateEntry, TemplateProgress, TemplateSource } from '../../../shared/ipc'
import type { ExportCheck } from '../editor/exportCheck'
import { SHEET_VIEWS, nextVersion, today } from '../editor/approvalSheet'
import { cleanShareName } from '../editor/sharePackage'
import type { CameraView } from '../three/Viewer'
import { FILE_KEYS, ID_KEYS, fieldKey, iracingRowId, lmuRowName, parseRoster, rosterText, rowValues } from '../editor/roster'
import { joinPath } from '../io/files'
import { useEditor } from './useEditor'
import { CompareDialog } from './CompareDialog'
import { Icons } from './icons'
import { TemplateUpdateDialog } from './TemplateUpdateDialog'
import { MoveLiveryDialog } from './MoveLiveryDialog'
import { PhotoModeDialog } from './PhotoMode'
import { LogoLibraryDialog } from './LogoLibraryDialog'
import { RaceNumbersDialog } from './RaceNumbersDialog'
import { BRAND_CATEGORIES, BRAND_SERIES, SERIES_LABEL, SOURCE_LABEL, brandSources, colorTitle, findBrands } from '../editor/brandColors'

// Dialogs for the template library, iRacing export, filters, selection changes, pattern
// layers and the grid.

/** `side` keeps the 2D and 3D views in sight: no dimming, the dialog at the right. */
export function Modal({ title, children, foot, onClose, width, side }: { title: string; children: ReactNode; foot: ReactNode; onClose: () => void; width?: number; side?: boolean }) {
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
    <div className={side ? 'modal-back side' : 'modal-back'} onMouseDown={(e) => !side && e.target === e.currentTarget && onClose()}>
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

export function Range({ label, value, min, max, step = 1, unit = '', onChange }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (v: number) => void }) {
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

const CLASS_LABELS: Record<string, string> = { HYPER: 'Hypercar', LMP2: 'LMP2', LMP3: 'LMP3', GT3: 'LMGT3', GTE: 'GTE', IC: 'Innovative Car' }

// Car names for LMU's template files, keyed by the file name's car part in lower case.
const CAR_NAMES: Record<string, string> = {
  astonmartinvantage: 'Aston Martin Vantage AMR',
  bmwm4lmgt3: 'BMW M4 LMGT3',
  corvettez06lmgt3: 'Corvette Z06 LMGT3.R',
  ferrari296lmgt3: 'Ferrari 296 LMGT3',
  'ferrari296lmgt3 evo': 'Ferrari 296 LMGT3 Evo',
  fordmustanglmgt3: 'Ford Mustang LMGT3',
  'fordmustang evo lmgt3': 'Ford Mustang LMGT3 Evo',
  lamborghinihuracan: 'Lamborghini Huracán LMGT3 Evo2',
  lexusrcf: 'Lexus RC F LMGT3',
  mclaren720evo: 'McLaren 720S LMGT3 Evo',
  mercedesamg: 'Mercedes-AMG LMGT3',
  porsche911lmgt3r: 'Porsche 911 GT3 R LMGT3',
  corvettec8r: 'Corvette C8.R',
  ferrari488: 'Ferrari 488 GTE Evo',
  porschersr: 'Porsche 911 RSR-19',
  alpinea424: 'Alpine A424',
  astonmartinvalkyrie: 'Aston Martin Valkyrie',
  bmwmhybrid: 'BMW M Hybrid V8',
  'bmwmhybrid evo': 'BMW M Hybrid V8 Evo',
  cadillacvseries: 'Cadillac V-Series.R',
  'cadillacvseries evo': 'Cadillac V-Series.R Evo',
  ferrari499p: 'Ferrari 499P',
  genesisgmr001: 'Genesis GMR-001',
  glickenhausscg007: 'Glickenhaus SCG 007 LMH',
  isottafraschinitipo6: 'Isotta Fraschini Tipo 6',
  lamborghinisc63: 'Lamborghini SC63',
  peugeot9x8: 'Peugeot 9X8',
  porsche963: 'Porsche 963',
  toyotagr010: 'Toyota GR010 Hybrid',
  toyotatr010: 'Toyota TR010 Hybrid',
  vanwall680: 'Vanwall Vandervell 680',
  camarozl1: 'Chevrolet Camaro ZL1',
  oreca07: 'Oreca 07',
  'adess ad25': 'ADESS AD25',
  'duqueine d09': 'Duqueine D09',
  'ginetta g61evo': 'Ginetta G61-LT-P3 Evo',
  'ligier jsp325': 'Ligier JS P325'
}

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
  const title =
    CAR_NAMES[rest.join(' ').toLowerCase()] ??
    rest
      .join(' ')
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/([a-z])(\d)/g, '$1 $2')
  return { cls, title: title || name, tags: tags.join(' ') }
}

const thumbCache = new Map<string, string | null>()

// Template downloads in progress, by template name.
const downloads = new Map<string, TemplateProgress>()
const downloadSubs = new Set<() => void>()
let progressHooked = false

function setDownload(name: string, p: TemplateProgress | null): void {
  if (p) downloads.set(name, p)
  else downloads.delete(name)
  for (const f of downloadSubs) f()
}

function useDownloads(): ReadonlyMap<string, TemplateProgress> {
  const [, bump] = useState(0)
  useEffect(() => {
    if (!progressHooked) {
      progressHooked = true
      window.api.onTemplateProgress((p) => {
        if (downloads.has(p.name)) setDownload(p.name, p)
      })
    }
    const f = (): void => bump((n) => n + 1)
    downloadSubs.add(f)
    return () => void downloadSubs.delete(f)
  }, [])
  return downloads
}

const megabytes = (n: number): string => `${n < 10e6 ? (n / 1e6).toFixed(1) : Math.round(n / 1e6)} MB`

/** Downloads a template from the template list; false when it failed or was canceled. */
async function fetchTemplate(entry: TemplateEntry): Promise<boolean> {
  setDownload(entry.name, { name: entry.name, got: 0, total: entry.remote?.download ?? 0 })
  try {
    await window.api.downloadTemplate(entry.name)
    return true
  } catch (err) {
    const why = String((err as Error)?.message ?? err).replace(/^Error invoking remote method '[^']*': (\w*Error: )?/, '')
    if (why !== 'canceled') editor.toast(`Could not download "${entry.path.split(/[\\/]/).pop()}" because ${why}.`, 'error', 8000)
    return false
  } finally {
    setDownload(entry.name, null)
  }
}

function Thumb({ entry, onMissing, progress }: { entry: TemplateEntry; onMissing: (missing: boolean) => void; progress?: TemplateProgress }) {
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
      void (entry.remote ? window.api.feedThumb(entry.name) : window.api.templateThumb(entry.path)).then((u) => {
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
      {entry.remote && <span className="tpl-badge">{Icons.download}</span>}
      {progress && (
        <div className="tpl-progress">
          <i style={{ width: `${progress.total ? Math.min(100, (100 * progress.got) / progress.total) : 0}%` }} />
        </div>
      )}
    </div>
  )
}

function TemplateCard({ entry, onChanged, progress }: { entry: TemplateEntry; onChanged: () => void; progress?: TemplateProgress }) {
  const [missing, setMissing] = useState(false)
  const p = prettyTemplate(entry.name)
  const open = async (): Promise<void> => {
    if (!entry.remote) return void editor.openTemplate(entry, missing)
    if (progress) return void window.api.cancelTemplateDownload(entry.name)
    if (!(await fetchTemplate(entry))) return
    onChanged()
    await editor.openTemplate({ path: entry.path, source: 'lmu' }, true)
  }
  const size = entry.remote ? (progress ? `${Math.floor(progress.total ? (100 * progress.got) / progress.total : 0)}%` : megabytes(entry.remote.download)) : null
  return (
    <div className="tpl-card" title={entry.remote ? (progress ? 'Cancel Download' : 'Download and Open') : entry.path}>
      <button className="tpl-open" onClick={() => void open()}>
        <Thumb entry={entry} onMissing={setMissing} progress={progress} />
        <div className="tpl-meta">
          <b>{p.title}</b>
          <span className="muted small">
            {[p.cls ? CLASS_LABELS[p.cls] : null, p.tags, entry.source === 'library' ? 'My library' : entry.source === 'iracing' ? 'iRacing' : null, size].filter(Boolean).join(' · ')}
          </span>
        </div>
      </button>
      {entry.source === 'library' && (
        <button
          className="tpl-remove icon"
          title="Remove from my library (moves the file to the bin)"
          onClick={async () => {
            const r = await window.api.message({ type: 'question', message: `Remove "${p.title}" from your library?`, buttons: ['Remove', 'Cancel'], defaultId: 1, cancelId: 1 })
            if (r.response === 0 && (await window.api.removeTemplate(entry.path))) onChanged()
          }}
        >
          {Icons.trash}
        </button>
      )}
    </div>
  )
}

type GalleryTab = 'all' | TemplateSource | 'stock'

/** A line under the gallery's head while asset packs are importing. */
function ImportPackStatus() {
  useEditor()
  const p = editor.packProgress
  if (!p) return null
  const gb = (n: number): string => (n / 1e9).toFixed(n < 1e10 ? 2 : 1)
  return (
    <div className="muted small" style={{ margin: '0 0 8px', display: 'flex', alignItems: 'center', gap: 8 }}>
      <progress max={p.bytes || 1} value={p.got} style={{ width: 160 }} />
      <span>
        Importing {p.current || '...'} ({p.files.toLocaleString()} of {p.totalFiles.toLocaleString()} files, {gb(p.got)} of {gb(p.bytes)} GB)
      </span>
    </div>
  )
}

/** Import Pack: asset pack .zip files (all parts of a set at once), installed where each item belongs. */
function ImportPackButton() {
  useEditor()
  const p = editor.packProgress
  const pct = p && p.bytes ? Math.floor((p.got / p.bytes) * 100) : 0
  return (
    <button
      className={p ? 'on' : ''}
      title={
        p
          ? `Importing ${p.current} (${p.files} of ${p.totalFiles} files). Click to stop.`
          : 'Import asset pack .zip files: car models, LMU templates, stock liveries, ACC templates and models, logos and palettes. Pick every part of a split set at once.'
      }
      onClick={() => void editor.importAssetPacks()}
    >
      {p ? `Importing ${pct}%` : 'Import Pack...'}
    </button>
  )
}

/** Every template the app knows about, with thumbnails: click one to start a livery from it. */
export function TemplateGallery({ limitHeight }: { limitHeight?: boolean }) {
  useEditor()
  const [local, setLocal] = useState<TemplateEntry[] | null>(null)
  const [feed, setFeed] = useState<TemplateEntry[]>([])
  const [tab, setTab] = useState<GalleryTab>('all')
  const [cls, setCls] = useState<string>('all')
  const [q, setQ] = useState('')
  const dls = useDownloads()
  const [fetchingAll, setFetchingAll] = useState(false)
  const stopAll = useRef(false)
  const reload = (): void => {
    void window.api.listTemplates().then(setLocal)
    void window.api.templateFeed().then(setFeed)
  }
  useEffect(reload, [editor.assetsVersion])
  const [stockCount, setStockCount] = useState<number | null>(null)
  useEffect(() => void window.api.stockLiveries().then((l) => setStockCount(l.length)), [editor.assetsVersion])
  const [accCount, setAccCount] = useState<number | null>(null)
  useEffect(() => void window.api.accLibrary().then((l) => setAccCount(l.filter((c) => c.template).length)), [tab, editor.assetsVersion])
  const a = editor.app
  // The templates on disk, and the ones in the template list that are not.
  const list = useMemo(() => {
    if (!local) return null
    const have = new Set(local.filter((e) => e.source === 'lmu').map((e) => e.name.toLowerCase()))
    return [...local, ...feed.filter((e) => !have.has(e.name.toLowerCase()))].sort((x, y) => x.name.localeCompare(y.name, undefined, { numeric: true }))
  }, [local, feed])
  const remote = useMemo(() => (list ?? []).filter((e) => e.remote), [list])
  const downloadAll = async (): Promise<void> => {
    if (fetchingAll) {
      stopAll.current = true
      for (const n of downloads.keys()) void window.api.cancelTemplateDownload(n)
      return
    }
    stopAll.current = false
    setFetchingAll(true)
    for (const e of remote) {
      if (stopAll.current || downloads.has(e.name)) continue
      if (!(await fetchTemplate(e))) break
      reload()
    }
    setFetchingAll(false)
  }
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
    ['library', 'My library'],
    ['stock', 'Stock liveries'],
    ['acc', 'ACC']
  ]
  const tabBar = (
    <div className="seg">
      {tabs.map(([t, label]) => (
        <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
          {label} <span className="muted small">{t === 'stock' ? (stockCount ?? '') : t === 'acc' ? (accCount ?? '') : (counts[t] ?? 0)}</span>
        </button>
      ))}
    </div>
  )
  if (tab === 'stock') return <StockGallery limitHeight={limitHeight} tabBar={tabBar} />
  if (tab === 'acc') return <AccGallery limitHeight={limitHeight} tabBar={tabBar} />
  return (
    <div className="gallery">
      <div className="gallery-head">
        {tabBar}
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
        {remote.length > 0 && (
          <button title={`LMU templates not on this computer: ${remote.length}, ${megabytes(remote.reduce((n, e) => n + (e.remote?.download ?? 0), 0))}`} onClick={() => void downloadAll()}>
            {fetchingAll ? 'Stop Downloads' : 'Download All'}
          </button>
        )}
        <ImportPackButton />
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
      <ImportPackStatus />
      <div className={`gallery-grid${limitHeight ? ' limit' : ''}`}>
        {list === null && <div className="muted small">Looking for templates...</div>}
        {list !== null && shown.map((e) => <TemplateCard key={e.path} entry={e} onChanged={reload} progress={dls.get(e.name)} />)}
        {list !== null && !shown.length && (
          <div className="gallery-empty">
            {(tab === 'all' || tab === 'lmu') && !counts.lmu && (
              <p>
                No Le Mans Ultimate templates found. They come with the game, in <code>Le Mans Ultimate\Support\LiveryTemplates</code>.{' '}
                <button onClick={() => void findLmu()}>Find them</button>{' '}
                <button onClick={() => void editor.importAssetPacks()} title="The LMU template pack .zip files, all parts at once">
                  Import Pack...
                </button>
              </p>
            )}
            {(tab === 'all' || tab === 'iracing') && !counts.iracing && (
              <p>
                No iRacing templates yet. Download them from iRacing's website into one folder.{' '}
                <button onClick={() => void pickIracing()}>Choose folder</button>
              </p>
            )}
            {tab === 'library' && !counts.library && <p>Nothing here yet. Use File &gt; Save as Template, or Add... a .psd.</p>}
            {list.length > 0 && q && <p className="muted">Nothing matches "{q}".</p>}
          </div>
        )}
      </div>
      {list !== null && counts.lmu > 0 && counts.iracing === 0 && (
        <div className="muted small" style={{ marginTop: 6 }}>
          <a className="link" onClick={() => void pickIracing()}>
            Add an iRacing templates folder
          </a>
        </div>
      )}
    </div>
  )
}

/**
 * Assetto Corsa Competizione: every ACC car, with the template and 3D model the user imported for
 * it. The app ships neither; Kunos has not published ACC's templates or models for reuse.
 */
function AccGallery({ limitHeight, tabBar }: { limitHeight?: boolean; tabBar: ReactNode }) {
  useEditor()
  const [list, setList] = useState<AccLibraryCar[] | null>(null)
  const [cls, setCls] = useState('all')
  const [only, setOnly] = useState(false)
  const [q, setQ] = useState('')
  const reload = (): void => void window.api.accLibrary().then(setList)
  useEffect(reload, [editor.assetsVersion])
  const classes = useMemo(() => [...new Set((list ?? []).map((c) => c.cls))], [list])
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    return (list ?? []).filter((c) => {
      if (cls !== 'all' && c.cls !== cls) return false
      if (only && !c.template && !c.model) return false
      const hay = `${c.name} ${c.year} ${c.cls} ${c.modelType}`.toLowerCase()
      return words.every((w) => hay.includes(w))
    }).sort((x, y) => Number(!x.template && !x.model) - Number(!y.template && !y.model))
  }, [list, cls, only, q])
  const imported = (list ?? []).filter((c) => c.template).length
  return (
    <div className="gallery">
      <div className="gallery-head">
        {tabBar}
        {classes.length > 1 && (
          <select value={cls} onChange={(e) => setCls(e.target.value)} title="Car class">
            <option value="all">All classes</option>
            {classes.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        )}
        <label className="small" title="Only cars with a template or model imported">
          <input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /> Imported
        </label>
        <input type="search" className="grow" placeholder="Search ACC cars" value={q} onChange={(e) => setQ(e.target.value)} />
        <ImportPackButton />
        <button title="Show the ACC library folder" onClick={async () => void window.api.openPath(await window.api.accFolder())}>
          {Icons.folder}
        </button>
      </div>
      <ImportPackStatus />
      {list !== null && !imported && (
        <p className="muted small" style={{ margin: '0 0 8px' }}>
          Import a .psd template and a matching .glb, .gltf, .obj or .fbx model for each car.
        </p>
      )}
      <div className={`gallery-grid${limitHeight ? ' limit' : ''}`}>
        {list === null && <div className="muted small">Loading ACC cars...</div>}
        {shown.map((c) => (
          <AccCard key={c.modelType} car={c} onChanged={reload} />
        ))}
        {list !== null && !shown.length && <div className="gallery-empty muted">{q ? `Nothing matches "${q}".` : 'No cars to show.'}</div>}
      </div>
    </div>
  )
}

function AccCard({ car, onChanged }: { car: AccLibraryCar; onChanged: () => void }) {
  const entry: TemplateEntry | null = car.template ? { path: car.template.path, name: car.template.name, source: 'acc', folder: car.folder, size: car.template.size, mtime: car.template.mtime } : null
  const [missing, setMissing] = useState(false)
  const open = async (): Promise<void> => {
    if (entry) return void editor.openTemplate(entry, missing)
    if (await editor.accImportTemplate(car)) onChanged()
  }
  const status = [car.cls, String(car.year), car.template ? 'Template' : 'No template', car.model ? 'Model' : 'No model'].join(' · ')
  return (
    <div className="tpl-card acc-card" title={entry ? entry.path : 'Import a template for this car'}>
      <button className="tpl-open" onClick={() => void open()}>
        {entry ? (
          <Thumb entry={entry} onMissing={setMissing} />
        ) : (
          <div className="tpl-thumb">
            <span className="ph">{car.cls}</span>
          </div>
        )}
        <div className="tpl-meta">
          <b>{car.name}</b>
          <span className="muted small">{status}</span>
        </div>
      </button>
      <div className="acc-actions">
        <button className="small" title={car.template ? 'Replace this car\'s template with another .psd' : 'Import this car\'s .psd template'} onClick={async () => (await editor.accImportTemplate(car)) && onChanged()}>
          Template...
        </button>
        <button className="small" title={car.model ? 'Replace this car\'s 3D model' : 'Import a 3D model of this car (.glb, .gltf, .obj or .fbx)'} onClick={async () => (await editor.accImportModel(car)) && onChanged()}>
          Model...
        </button>
      </div>
    </div>
  )
}

const gigabytes = (n: number): string => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : megabytes(n))

let packProgress: StockPackProgress | null = null
const packSubs = new Set<() => void>()
let packHooked = false

function usePackProgress(): StockPackProgress | null {
  const [, bump] = useState(0)
  useEffect(() => {
    if (!packHooked) {
      packHooked = true
      window.api.onStockPackProgress((p) => {
        packProgress = p
        packSubs.forEach((f) => f())
      })
      void window.api.stockPackState().then((p) => {
        if (p) {
          packProgress = p
          packSubs.forEach((f) => f())
        }
      })
    }
    const f = (): void => bump((n) => n + 1)
    packSubs.add(f)
    return () => void packSubs.delete(f)
  }, [])
  return packProgress
}

function StockThumb({ livery, progress }: { livery: StockLivery; progress?: TemplateProgress }) {
  const key = `stock:${livery.id}`
  const [url, setUrl] = useState<string | null | undefined>(thumbCache.has(key) ? thumbCache.get(key) : undefined)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (url !== undefined) return
    const el = ref.current
    if (!el) return
    let live = true
    const io = new IntersectionObserver((items) => {
      if (!items.some((i) => i.isIntersecting)) return
      io.disconnect()
      void window.api.stockThumb(livery.id).then((u) => {
        thumbCache.set(key, u)
        if (live) setUrl(u)
      })
    })
    io.observe(el)
    return () => {
      live = false
      io.disconnect()
    }
  }, [key, url, livery.id])
  return (
    <div className="tpl-thumb" ref={ref}>
      {url ? <img src={url} alt="" draggable={false} /> : <span className="ph">PSD</span>}
      {!livery.installed && <span className="tpl-badge">{Icons.download}</span>}
      {progress && (
        <div className="tpl-progress">
          <i style={{ width: `${progress.total ? Math.min(100, (100 * progress.got) / progress.total) : 0}%` }} />
        </div>
      )}
    </div>
  )
}

function StockCard({ livery, onChanged, progress }: { livery: StockLivery; onChanged: () => void; progress?: TemplateProgress }) {
  const key = `stock:${livery.id}`
  const open = async (): Promise<void> => {
    if (progress) return void window.api.cancelStockLivery(livery.id)
    let path = livery.path
    if (!livery.installed) {
      setDownload(key, { name: key, got: 0, total: livery.bytes })
      try {
        path = await window.api.stockLivery(livery.id)
      } catch (err) {
        const why = String((err as Error)?.message ?? err).replace(/^Error invoking remote method '[^']*': (\w*Error: )?/, '')
        if (why !== 'cancelled') editor.toast(`Could not download "${livery.id.split('/').pop()}" because ${why}.`, 'error', 8000)
        return
      } finally {
        setDownload(key, null)
      }
      onChanged()
    }
    await editor.openStockLivery(livery, path)
  }
  const title = livery.descriptions[0] ?? livery.id.split('/').pop() ?? livery.id
  const size = progress ? `${Math.floor(progress.total ? (100 * progress.got) / progress.total : 0)}%` : livery.installed ? null : megabytes(livery.bytes)
  return (
    <div className="tpl-card" title={[...livery.descriptions, livery.id].join('\n')}>
      <button className="tpl-open" onClick={() => void open()}>
        <StockThumb livery={livery} progress={progress} />
        <div className="tpl-meta">
          <b>{title}</b>
          <span className="muted small">{[livery.displayName, livery.kind === 'custom' ? 'Custom team' : null, size].filter(Boolean).join(' · ')}</span>
        </div>
      </button>
    </div>
  )
}

/** The game's own liveries for every car, from the stock livery pack. Opening one makes an untitled copy. */
function StockGallery({ limitHeight, tabBar }: { limitHeight?: boolean; tabBar: ReactNode }) {
  useEditor()
  const [list, setList] = useState<StockLivery[] | null>(null)
  const [car, setCar] = useState('all')
  const [kind, setKind] = useState('all')
  const [q, setQ] = useState('')
  const dls = useDownloads()
  const pack = usePackProgress()
  const reload = (): void => void window.api.stockLiveries().then(setList)
  useEffect(reload, [editor.assetsVersion])
  const running = !!pack?.running
  useEffect(() => {
    if (pack && !pack.running) reload()
  }, [pack?.running, pack?.done])
  const cars = useMemo(() => {
    const m = new Map<string, string>()
    for (const l of list ?? []) m.set(l.vehicleFolder, l.displayName)
    return [...m].sort((x, y) => x[1].localeCompare(y[1]) || x[0].localeCompare(y[0]))
  }, [list])
  const missing = useMemo(() => (list ?? []).filter((l) => !l.installed), [list])
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    return (list ?? []).filter((l) => {
      if (car !== 'all' && l.vehicleFolder !== car) return false
      if (kind !== 'all' && l.kind !== kind) return false
      const hay = `${l.id} ${l.displayName} ${l.vehicleFolder} ${l.descriptions.join(' ')}`.toLowerCase()
      return words.every((w) => hay.includes(w))
    }).sort((x, y) => x.displayName.localeCompare(y.displayName) || x.vehicleFolder.localeCompare(y.vehicleFolder) || (x.kind === y.kind ? 0 : x.kind === 'custom' ? -1 : 1) || x.id.localeCompare(y.id, undefined, { numeric: true }))
  }, [list, car, kind, q])
  const install = async (): Promise<void> => {
    if (running) return void window.api.stopStockPack()
    try {
      const r = await window.api.installStockPack()
      if (r.error) editor.toast(`The stock livery pack stopped at ${r.error}. Install Pack again to carry on.`, 'error', 9000)
      else if (r.done === r.total) editor.toast(`Installed all ${r.total} stock liveries.`, 'info', 6000)
    } catch (err) {
      editor.toast(`Could not install the stock livery pack: ${String((err as Error)?.message ?? err)}`, 'error', 8000)
    }
    reload()
  }
  const fromFolder = async (): Promise<void> => {
    const f = await window.api.pickFolder('Folder with the stock liveries (the stock-liveries folder or a copy of the pack)')
    if (!f) return
    const r = await window.api.importStockFolder(f)
    editor.toast(
      r.added ? `Added ${r.added} stock ${r.added === 1 ? 'livery' : 'liveries'}.${r.skipped ? ` ${r.skipped} did not match the list and were left out.` : ''}` : 'No stock liveries in that folder match the list.',
      r.added ? 'info' : 'error',
      7000
    )
    reload()
  }
  const missingBytes = missing.reduce((n, l) => n + l.bytes, 0)
  return (
    <div className="gallery">
      <div className="gallery-head">
        {tabBar}
        {cars.length > 1 && (
          <select value={car} onChange={(e) => setCar(e.target.value)} title="Car" style={{ maxWidth: 220 }}>
            <option value="all">All cars</option>
            {cars.map(([folder, name]) => (
              <option key={folder} value={folder}>
                {name} ({folder})
              </option>
            ))}
          </select>
        )}
        <select value={kind} onChange={(e) => setKind(e.target.value)} title="Kind">
          <option value="all">Teams and custom</option>
          <option value="team">Teams</option>
          <option value="custom">Custom team</option>
        </select>
        <input type="search" className="grow" placeholder="Search stock liveries" value={q} onChange={(e) => setQ(e.target.value)} />
        {(missing.length > 0 || running) && (
          <button title={running ? 'Stop installing' : `Download the other ${missing.length} stock liveries (${gigabytes(missingBytes)})`} onClick={() => void install()}>
            {running ? 'Stop' : 'Install Pack'}
          </button>
        )}
        {missing.length > 0 && !running && (
          <button title="Copy stock liveries from a folder on this computer" onClick={() => void fromFolder()}>
            From Folder...
          </button>
        )}
        <ImportPackButton />
        <button title="Show the stock livery folder" onClick={async () => void window.api.openPath(await window.api.stockFolder())}>
          {Icons.folder}
        </button>
      </div>
      <ImportPackStatus />
      {running && pack && (
        <div className="muted small" style={{ margin: '4px 0' }}>
          Installing stock liveries: {pack.done} of {pack.total}, {gigabytes(pack.got)} of {gigabytes(pack.bytes)}.
          <div className="tpl-progress" style={{ position: 'relative', left: 0, right: 0, bottom: 0, marginTop: 4 }}>
            <i style={{ width: `${pack.bytes ? Math.min(100, (100 * pack.got) / pack.bytes) : 0}%` }} />
          </div>
        </div>
      )}
      <div className={`gallery-grid${limitHeight ? ' limit' : ''}`}>
        {list === null && <div className="muted small">Reading the stock livery list...</div>}
        {list !== null && shown.map((l) => <StockCard key={l.id} livery={l} onChanged={reload} progress={dls.get(`stock:${l.id}`)} />)}
        {list !== null && !shown.length && (
          <div className="gallery-empty">
            {list.length ? <p className="muted">Nothing matches.</p> : <p>Couldn't load the stock livery list.</p>}
          </div>
        )}
      </div>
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
      <p>Saves a copy of this file to My library.</p>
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
  const hasSpec = !!d?.specRoot() || !!d?.hasFinishes()
  return (
    <Modal
      title="Export to iRacing"
      width={640}
      onClose={closeDialog}
      foot={
        <>
          <button onClick={closeDialog}>Cancel</button>
          <button className="primary" disabled={!ok} onClick={() => void go()} title="Ctrl+R in the sim reloads paints">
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
        as 24-bit TGA where iRacing looks for custom paints.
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
      {spec && names.spec && !hasSpec && <p className="small">No spec map group or layer finishes: gloss paint all over.</p>}
      <ExportChecks game="iracing" size={size} spec={spec && !!names.spec} />
    </Modal>
  )
}

/** The export check's list, run when the window opens and when its settings change. */
export function ExportChecks({ game, size, snap, spec }: { game: 'lmu' | 'iracing'; size: number; snap?: boolean; spec?: boolean }) {
  const [checks, setChecks] = useState<ExportCheck[] | null>(null)
  const [rev, setRev] = useState(0)
  useEffect(() => {
    setChecks(null)
    // After the window has drawn: the check reads the whole livery.
    const t = setTimeout(() => {
      const order = { warn: 0, ok: 1, info: 2 }
      setChecks(editor.exportChecks({ game, size, snap, spec }).sort((a, b) => order[a.level] - order[b.level]))
    }, 40)
    return () => clearTimeout(t)
  }, [game, size, snap, spec, rev])
  const warns = checks?.filter((c) => c.level === 'warn').length ?? 0
  return (
    <div className="checks">
      <div className="checks-head">
        <span>Before you export</span>
        <span className="muted small">{!checks ? 'Checking...' : warns ? `${warns} to look at` : 'Nothing to fix'}</span>
      </div>
      {checks?.map((c, i) => (
        <div key={i} className={`check ${c.level}`}>
          <span className="mark">{c.level === 'ok' ? '✓' : c.level === 'warn' ? '!' : 'i'}</span>
          <span>
            {c.text}
            {c.action === 'accept-template' && (
              <button
                className="link"
                onClick={() => {
                  editor.acceptTemplateChanges()
                  setRev((r) => r + 1)
                }}
              >
                The changes are intended
              </button>
            )}
          </span>
        </div>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------- approval sheet

function ApprovalSheetDialog() {
  const last = editor.app?.approvalSheet
  const doc = editor.doc
  const [title, setTitle] = useState(editor.lmuDefaultName())
  const [version, setVersion] = useState(editor.versions.length ? editor.versions[editor.versions.length - 1].label : last?.version ? nextVersion(last.version) : 'v1')
  const [designer, setDesigner] = useState(last?.designer ?? '')
  const [notes, setNotes] = useState('')
  const [views, setViews] = useState<CameraView[]>(() => {
    const keep = (last?.views ?? []).filter((v): v is CameraView => SHEET_VIEWS.some((s) => s.id === v))
    return keep.length ? keep : ['front34', 'left', 'right', 'rear34', 'top']
  })
  const [texture, setTexture] = useState(last?.texture ?? true)
  const [height, setHeight] = useState<1080 | 2160>(last?.height ?? 2160)
  const has3D = !!editor.viewer?.modelObject
  const game = doc?.game === 'iracing' ? 'iRacing' : doc?.game === 'lmu' ? 'Le Mans Ultimate' : doc?.game === 'acc' ? 'Assetto Corsa Competizione' : ''
  const car = editor.model ? editor.model.name.replace(/\.[^.]+$/, '') : doc?.name ?? ''
  const subtitle = [car, game].filter(Boolean).join('  |  ')
  const ordered = SHEET_VIEWS.filter((v) => views.includes(v.id)).map((v) => v.id)
  const n = ordered.length + (texture ? 1 : 0)
  const go = async (): Promise<void> => {
    const ok = await editor.exportApprovalSheet({ title, subtitle, version, designer, notes, date: today(), views: has3D ? ordered : [], texture, width: Math.round((height * 16) / 9), height })
    if (ok) closeDialog()
  }
  return (
    <Modal
      title="Approval Sheet"
      width={560}
      onClose={closeDialog}
      foot={
        <>
          <button onClick={closeDialog}>Cancel</button>
          <button className="primary" disabled={!n} onClick={() => void go()}>
            Save PNG...
          </button>
        </>
      }
    >
      <p>The car from each side you pick, the flat livery and a header with the version and date, in one image to send for sign-off.</p>
      <div className="row">
        <span className="lbl">Title</span>
        <input className="grow" type="text" value={title} onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div className="row">
        <span className="lbl">Version</span>
        <input type="text" value={version} onChange={(e) => setVersion(e.target.value)} style={{ width: 110 }} />
        <span className="lbl" style={{ width: 'auto', marginLeft: 12 }}>
          Designer
        </span>
        <input className="grow" type="text" value={designer} onChange={(e) => setDesigner(e.target.value)} />
      </div>
      <div className="row">
        <span className="lbl">Notes</span>
        <input className="grow" type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional, one line under the title" />
      </div>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <span className="lbl">Views</span>
        <div className="grow" style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px' }}>
          {SHEET_VIEWS.map((v) => (
            <label key={v.id} style={{ opacity: has3D ? 1 : 0.5 }}>
              <input
                type="checkbox"
                disabled={!has3D}
                checked={views.includes(v.id)}
                onChange={(e) => setViews(e.target.checked ? [...views, v.id] : views.filter((x) => x !== v.id))}
              />
              {v.label}
            </label>
          ))}
          <label>
            <input type="checkbox" checked={texture} onChange={(e) => setTexture(e.target.checked)} />
            Flat livery
          </label>
        </div>
      </div>
      {!has3D && <div className="row small muted" style={{ marginLeft: 84 }}>Open the 3D view to add renders of the car.</div>}
      <div className="row">
        <span className="lbl">Size</span>
        <select value={height} onChange={(e) => setHeight(+e.target.value as 1080 | 2160)}>
          <option value={2160}>3840 x 2160</option>
          <option value={1080}>1920 x 1080</option>
        </select>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------- share package

function SharePackageDialog() {
  const last = editor.app?.sharePackage
  const doc = editor.doc
  const iracing = doc?.game === 'iracing'
  const sizes = iracing ? [2048, 1024] : [4096, 2048]
  const [name, setName] = useState(editor.app?.lastExportName || editor.lmuDefaultName())
  const [designer, setDesigner] = useState(last?.designer ?? editor.app?.approvalSheet?.designer ?? '')
  const [notes, setNotes] = useState('')
  const [size, setSize] = useState<number>(iracing ? (editor.app?.lastIracingExport?.size ?? 2048) : (editor.app?.exportSize ?? 4096))
  const [psd, setPsd] = useState(last?.psd ?? false)
  const [flat, setFlat] = useState(last?.flat ?? true)
  const [renders, setRenders] = useState(last?.renders ?? true)
  const has3D = !!editor.viewer?.modelObject
  const files = iracing ? `${cleanShareName(name)}.tga and ${cleanShareName(name)}_spec.tga` : `${cleanShareName(name)}.tga and ${cleanShareName(name)}_region.tga`
  const go = async (): Promise<void> => {
    const ok = await editor.exportSharePackage({ name, designer, notes, size, psd, flat, renders: renders && has3D })
    if (ok) closeDialog()
  }
  return (
    <Modal
      title="Share Package"
      width={560}
      onClose={closeDialog}
      foot={
        <>
          <button onClick={closeDialog}>Cancel</button>
          <button className="primary" onClick={() => void go()}>
            Save Zip...
          </button>
        </>
      }
    >
      <p>
        One .zip to send to your team owner or post for download: {files}, {has3D ? 'pictures of the car' : 'a picture of the flat livery'}, and a README.txt that says where the files go{iracing ? ' and how to rename them' : ' and how to race the livery online'}.
      </p>
      <div className="row">
        <span className="lbl">Name</span>
        <input className="grow" type="text" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="row">
        <span className="lbl">Designer</span>
        <input className="grow" type="text" value={designer} onChange={(e) => setDesigner(e.target.value)} placeholder="Optional" />
      </div>
      <div className="row">
        <span className="lbl">Notes</span>
        <input className="grow" type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional, goes in the README" />
      </div>
      <div className="row">
        <span className="lbl">Size</span>
        <select value={size} onChange={(e) => setSize(+e.target.value)}>
          {sizes.map((s) => (
            <option key={s} value={s}>
              {s} x {s}
            </option>
          ))}
        </select>
      </div>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <span className="lbl">Include</span>
        <div className="grow" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <label style={{ opacity: has3D ? 1 : 0.5 }}>
            <input type="checkbox" disabled={!has3D} checked={renders && has3D} onChange={(e) => setRenders(e.target.checked)} />
            Car from 4 sides and a contact sheet (PNG, in your Photo Mode look)
          </label>
          <label>
            <input type="checkbox" checked={flat} onChange={(e) => setFlat(e.target.checked)} />
            Flat livery (PNG)
          </label>
          <label>
            <input type="checkbox" checked={psd} onChange={(e) => setPsd(e.target.checked)} />
            Layered .psd, for someone who will edit it
          </label>
        </div>
      </div>
      {!has3D && <div className="row small muted" style={{ marginLeft: 84 }}>Open the 3D view with a car model to add pictures of the car.</div>}
    </Modal>
  )
}

// ---------------------------------------------------------------- versions

function SaveVersionDialog() {
  const doc = editor.doc
  const [label, setLabel] = useState(editor.nextVersionLabel())
  const [note, setNote] = useState('')
  const taken = editor.versions.some((e) => e.label.trim().toLowerCase() === label.trim().toLowerCase())
  const go = (): void => {
    closeDialog()
    void editor.saveVersion(label, note)
  }
  const onKey = (e: React.KeyboardEvent): void => {
    if (e.key === 'Enter') go()
  }
  const folder = doc?.path ? `${doc.name} versions` : null
  return (
    <Modal
      title="Save Version"
      width={460}
      onClose={closeDialog}
      foot={
        <>
          <button onClick={closeDialog}>Cancel</button>
          <button className="primary" onClick={go}>
            Save
          </button>
        </>
      }
    >
      <p>
        Saves the file and keeps a copy under this name{folder ? <> in the <b>{folder}</b> folder</> : ''}.
      </p>
      <div className="row">
        <span className="lbl">Name</span>
        <input className="grow" type="text" autoFocus value={label} onChange={(e) => setLabel(e.target.value)} onKeyDown={onKey} onFocus={(e) => e.target.select()} />
      </div>
      <div className="row">
        <span className="lbl">Note</span>
        <input className="grow" type="text" value={note} onChange={(e) => setNote(e.target.value)} onKeyDown={onKey} placeholder="Optional: what changed, who it went to" />
      </div>
      {taken && <div className="row small warn-text" style={{ marginLeft: 84 }}>A version already has this name. Both are kept.</div>}
    </Modal>
  )
}

/** A name for a swatch or a group. */
function PromptDialog() {
  const p = editor.promptState
  const [value, setValue] = useState(p?.value ?? '')
  if (!p) return null
  const cancel = (): void => p.resolve(null)
  const ok = (): void => p.resolve(value)
  return (
    <Modal
      title={p.title}
      width={380}
      onClose={cancel}
      foot={
        <>
          <button onClick={cancel}>Cancel</button>
          <button className="primary" onClick={ok}>
            OK
          </button>
        </>
      }
    >
      <div className="row">
        <span className="lbl">{p.label}</span>
        <input
          className="grow"
          type="text"
          autoFocus
          maxLength={60}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onFocus={(e) => e.target.select()}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === 'Enter') ok()
          }}
        />
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------- brand colors

/** The built-in brand colors: pick brands to add as swatch groups; a color chip sets the foreground. */
function BrandColorsDialog() {
  useEditor()
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('')
  const [series, setSeries] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [anchor, setAnchor] = useState<string | null>(null)
  const list = useMemo(() => findBrands(query, category, series), [query, category, series])
  const hasDoc = !!editor.doc
  const add = (place: 'file' | 'library', names = picked): void => {
    if (editor.addBrandGroups(names, place)) setPicked([])
  }
  const pick = (e: React.MouseEvent, name: string): void => {
    if (e.shiftKey && anchor) {
      const a = list.findIndex((b) => b.name === anchor)
      const z = list.findIndex((b) => b.name === name)
      if (a >= 0 && z >= 0) {
        const range = list.slice(Math.min(a, z), Math.max(a, z) + 1).map((b) => b.name)
        setPicked([...new Set([...picked, ...range])])
        return
      }
    }
    if (e.ctrlKey || e.metaKey) setPicked(picked.includes(name) ? picked.filter((n) => n !== name) : [...picked, name])
    else setPicked([name])
    setAnchor(name)
  }
  return (
    <Modal
      title="Brand Colors"
      width={640}
      onClose={closeDialog}
      foot={
        <>
          <span className="muted small spacer">{picked.length ? `${picked.length} selected` : `${list.length} brands`}</span>
          <button disabled={!picked.length} className={hasDoc ? '' : 'primary'} onClick={() => add('library')} title="Shown in Every File">
            Add to Library
          </button>
          <button disabled={!picked.length || !hasDoc} className={hasDoc ? 'primary' : ''} onClick={() => add('file')}>
            Add to File
          </button>
          <button onClick={closeDialog}>Close</button>
        </>
      }
    >
      <div className="row">
        <input className="grow" type="search" placeholder="Search" autoFocus value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
        <select value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">All Categories</option>
          {BRAND_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        {BRAND_SERIES.length > 0 && (
          <select value={series} onChange={(e) => setSeries(e.target.value)} title="Sponsors of the 2026 Season">
            <option value="">All Series</option>
            {BRAND_SERIES.map((k) => (
              <option key={k} value={k}>
                {SERIES_LABEL[k]}
              </option>
            ))}
          </select>
        )}
      </div>
      <div className="brand-list">
        {list.map((b) => (
          <div
            key={b.name}
            className={`brand-row${picked.includes(b.name) ? ' on' : ''}`}
            onClick={(e) => pick(e, b.name)}
            onDoubleClick={() => add(hasDoc ? 'file' : 'library', [b.name])}
          >
            <div className="brand-name">
              <span>{b.name}</span>
              <span className="muted small">{category ? '' : b.category}</span>
            </div>
            <div className="brand-chips">
              {b.colors.map((c) => (
                <span
                  key={c.hex + c.name}
                  className="brand-chip"
                  style={{ background: c.hex }}
                  title={colorTitle(c, b)}
                  onClick={(e) => {
                    e.stopPropagation()
                    editor.setColor(e.ctrlKey || e.metaKey ? 'bg' : 'fg', c.hex)
                  }}
                  onDoubleClick={(e) => e.stopPropagation()}
                />
              ))}
            </div>
            <div className="brand-srcs">
              {brandSources(b).map((s, i, all) => {
                const n = all.slice(0, i + 1).filter((x) => x.kind === s.kind).length
                const label = SOURCE_LABEL[s.kind] + (n > 1 ? ` ${n}` : '')
                return (
                  <a key={s.url} className="brand-src muted small" href={s.url} target="_blank" rel="noreferrer" title={`${label}: ${s.url}`} onClick={(e) => e.stopPropagation()}>
                    {label}
                  </a>
                )
              })}
            </div>
          </div>
        ))}
        {!list.length && <div className="muted small brand-none">No Matches</div>}
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------- roster

const ROSTER_TARGETS = [
  { id: 'lmu', label: 'Le Mans Ultimate', hint: 'Two TGAs per car, named from the file column (or the design name and number).' },
  { id: 'iracing', label: 'iRacing', hint: "Paint and spec map per car, named from the id column (each driver's customer ID)." },
  { id: 'png', label: 'PNG files', hint: 'The flat livery of each car, for previews or other games.' }
] as const

function RosterDialog() {
  useEditor()
  const a = editor.app
  const doc = editor.doc
  // Read before any row is shown: a shown row has its fields filled in.
  const found = useMemo(() => editor.rosterFields(), [])
  const fields = found?.fields ?? []
  const game = doc?.game === 'iracing' ? 'iracing' : doc?.game === 'lmu' ? 'lmu' : 'png'
  const starter = (): string => {
    const cols = [...fields]
    if (game === 'iracing' && !cols.some((c) => ID_KEYS.includes(c))) cols.unshift('id')
    if (game === 'lmu' && !cols.some((c) => FILE_KEYS.includes(c))) cols.push('file')
    return cols.join('\t') + '\n'
  }
  const [text, setText] = useState(() => (doc?.roster ? rosterText(doc.roster) : fields.length ? starter() : 'number\tname\n'))
  const roster = useMemo(() => parseRoster(text), [text])
  const [row, setRow] = useState<number | null>(null)
  const [target, setTarget] = useState<'lmu' | 'iracing' | 'png'>(game)
  const iDefaults = editor.iracingDefaults()
  const [lmuFolder, setLmuFolder] = useState(a?.exportFolder ?? '')
  const [paintFolder, setPaintFolder] = useState(a?.iracingPaintFolder ?? '')
  const [pngFolder, setPngFolder] = useState('')
  const [kind, setKind] = useState<IracingPaintKind>(iDefaults.kind === 'team' ? 'team' : 'car')
  const [car, setCar] = useState(iDefaults.carFolder)
  const [lmuSize, setLmuSize] = useState<number>(a?.exportSize ?? 4096)
  const [irSize, setIrSize] = useState<2048 | 1024>(iDefaults.size)
  const [snap, setSnap] = useState(a?.snapRegionColors ?? true)
  const [spec, setSpec] = useState(iDefaults.spec)
  const has3D = !!editor.viewer?.modelObject
  const [sheet, setSheet] = useState(has3D)
  useEffect(() => {
    if (!lmuFolder)
      void (async () => {
        const install = a?.lmuInstallPath ?? (await window.api.detectLmu())
        if (install) setLmuFolder(joinPath(joinPath(install, 'UserData'), 'Liveries'))
      })()
    if (!paintFolder) void window.api.iracingPaintFolder().then((p) => p && setPaintFolder(p))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // The shown row follows the table as it is edited.
  useEffect(() => {
    editor.previewRosterRow(row !== null && row < roster.rows.length ? roster : null, row !== null && row < roster.rows.length ? row : null)
  }, [roster, row])
  const close = (): void => {
    editor.previewRosterRow(null, null)
    editor.setRoster(roster.rows.length ? roster : undefined)
    closeDialog()
  }
  const keys = roster.columns.map(fieldKey)
  const missing = fields.filter((f) => !keys.includes(f))
  const special = [...FILE_KEYS, ...ID_KEYS]
  const unused = roster.columns.filter((c, i) => !fields.includes(keys[i]) && !special.includes(keys[i]))
  const base = editor.lmuDefaultName()
  const outName = (i: number): string => {
    if (target === 'iracing') {
      const id = iracingRowId(roster, i)
      return id ? iracingFileNames(kind, id).paint : ''
    }
    return `${lmuRowName(roster, i, base)}${target === 'png' ? '.png' : '.tga'}`
  }
  const folder = target === 'lmu' ? lmuFolder : target === 'iracing' ? paintFolder : pngFolder
  const setFolder = target === 'lmu' ? setLmuFolder : target === 'iracing' ? setPaintFolder : setPngFolder
  const n = roster.rows.length
  const needCar = target === 'iracing' && iracingFileNames(kind, '1').inCarFolder && !car.trim()
  const go = async (): Promise<void> => {
    editor.setRoster(roster.rows.length ? roster : undefined)
    const res = await editor.exportRoster(
      roster,
      roster.rows.map((_, i) => i),
      {
        target,
        folder,
        size: target === 'iracing' ? irSize : lmuSize,
        snap,
        iracing: target === 'iracing' ? { kind, carFolder: car.trim(), size: irSize, spec } : undefined,
        sheet: sheet && has3D
      }
    )
    setRow(null)
    if (res) closeDialog()
  }
  const openTable = async (): Promise<void> => {
    const f = await window.api.openFile('table')
    if (f) setText(new TextDecoder().decode(f.data))
  }
  return (
    <Modal
      title="Export Roster Set"
      width={800}
      onClose={close}
      foot={
        <>
          <button onClick={close}>Close</button>
          <button className="primary" disabled={!n || !folder || needCar} onClick={() => void go()}>
            Export {n} car{n === 1 ? '' : 's'}
          </button>
        </>
      }
    >
      <p>
        Each row of the table is one car made from this design. A text layer with <code>{'{number}'}</code>, <code>{'{name}'}</code> or any other <code>{'{field}'}</code> in it gets the row's value. A group named <code>{'{sponsor}'}</code> shows only the layer inside it named like the row's sponsor.
      </p>
      <div className="row small">
        <span className="lbl">In this file</span>
        <span className="grow">
          {found && (found.texts.length || found.switches.length) ? (
            <>
              {fields.map((f) => (
                <code key={f} style={{ marginRight: 6 }}>{`{${f}}`}</code>
              ))}
              <span className="muted">
                {' '}
                in {found.texts.length} text layer{found.texts.length === 1 ? '' : 's'}
                {found.switches.length ? ` and ${found.switches.length} group${found.switches.length === 1 ? '' : 's'}` : ''}
              </span>
            </>
          ) : (
            <span className="muted">No fields.</span>
          )}
        </span>
      </div>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <span className="lbl">Table</span>
        <div className="grow">
          <textarea className="roster-text" rows={6} spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} />
          <div className="row small" style={{ margin: '4px 0 0' }}>
            <span className="grow" />
            <button onClick={() => void openTable()}>Open CSV...</button>
            {fields.length > 0 && (
              <button
                onClick={() => {
                  // The file's fields as columns, keeping the values already typed under the same names.
                  const cols = starter().trim().split('\t')
                  const rows = roster.rows.map((_, i) => {
                    const v = rowValues(roster, i)
                    return cols.map((c) => v[fieldKey(c)] ?? '').join('\t')
                  })
                  setText([cols.join('\t'), ...rows].join('\n') + '\n')
                }}
              >
                Columns from the file
              </button>
            )}
          </div>
        </div>
      </div>
      {(missing.length > 0 || unused.length > 0) && (
        <div className="row small" style={{ marginLeft: 104, display: 'block' }}>
          {missing.length > 0 && <div className="warn-text">No column for {missing.map((f) => `{${f}}`).join(', ')}: those stay as they are.</div>}
          {unused.length > 0 && <div className="muted">Not used by any layer: {unused.join(', ')}.</div>}
        </div>
      )}
      {n > 0 && (
        <div className="roster-table">
          <table>
            <thead>
              <tr>
                <th title="Show this car in the editor and on the 3D car">Show</th>
                {roster.columns.map((c, i) => (
                  <th key={i} className={fields.includes(keys[i]) || special.includes(keys[i]) ? '' : 'muted'}>
                    {c}
                  </th>
                ))}
                <th>Saved as</th>
              </tr>
            </thead>
            <tbody>
              {roster.rows.map((r, i) => (
                <tr key={i} className={row === i ? 'on' : ''} onClick={() => setRow(row === i ? null : i)}>
                  <td>
                    <input type="radio" readOnly checked={row === i} />
                  </td>
                  {r.map((c, j) => (
                    <td key={j}>{c}</td>
                  ))}
                  <td className={outName(i) ? 'muted' : 'warn-text'}>{outName(i) || 'no ID'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="row">
        <span className="lbl">Export to</span>
        <select value={target} onChange={(e) => setTarget(e.target.value as typeof target)}>
          {ROSTER_TARGETS.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
        <span className="muted small grow">{ROSTER_TARGETS.find((t) => t.id === target)!.hint}</span>
      </div>
      <div className="row">
        <span className="lbl">Folder</span>
        <div className="path grow">
          <input type="text" value={folder} onChange={(e) => setFolder(e.target.value)} placeholder={target === 'lmu' ? '...\\Le Mans Ultimate\\UserData\\Liveries' : target === 'iracing' ? '...\\Documents\\iRacing\\paint' : 'A folder for the PNGs'} />
          <button
            onClick={async () => {
              const p = await window.api.pickFolder(target === 'lmu' ? 'LMU livery folder' : target === 'iracing' ? "iRacing's paint folder" : 'Folder for the PNGs', folder || undefined)
              if (p) setFolder(p)
            }}
          >
            Browse
          </button>
        </div>
      </div>
      {target === 'iracing' && (
        <div className="row">
          <span className="lbl">Paint for</span>
          <select value={kind} onChange={(e) => setKind(e.target.value as IracingPaintKind)}>
            {IRACING_KINDS.filter((k) => k.id === 'car' || k.id === 'team' || k.id === 'car_num').map((k) => (
              <option key={k.id} value={k.id}>
                {k.label}
              </option>
            ))}
          </select>
          <span className="lbl" style={{ width: 'auto', marginLeft: 12 }}>
            Car folder
          </span>
          <input className="grow" type="text" value={car} onChange={(e) => setCar(e.target.value)} placeholder="e.g. porsche963gtp" />
        </div>
      )}
      <div className="row">
        <span className="lbl">Size</span>
        {target === 'iracing' ? (
          <select value={irSize} onChange={(e) => setIrSize(+e.target.value as 2048 | 1024)}>
            <option value={2048}>2048 x 2048</option>
            <option value={1024}>1024 x 1024</option>
          </select>
        ) : (
          <select value={lmuSize} onChange={(e) => setLmuSize(+e.target.value)}>
            <option value={4096}>4096 x 4096</option>
            <option value={2048}>2048 x 2048</option>
          </select>
        )}
        {target === 'lmu' && (
          <label style={{ marginLeft: 12 }}>
            <input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} />
            Snap region colors
          </label>
        )}
        {target === 'iracing' && kind !== 'car_num' && (
          <label style={{ marginLeft: 12 }}>
            <input type="checkbox" checked={spec} onChange={(e) => setSpec(e.target.checked)} />
            Spec map too
          </label>
        )}
      </div>
      <div className="row">
        <span className="lbl">Fleet sheet</span>
        <label style={{ opacity: has3D ? 1 : 0.5 }}>
          <input type="checkbox" disabled={!has3D} checked={sheet && has3D} onChange={(e) => setSheet(e.target.checked)} />
          Also save one image of every car from the 3/4 front
        </label>
        {!has3D && <span className="muted small">(open the 3D view)</span>}
      </div>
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
          {editor.selection ? ', inside the selection' : ''}.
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
      title="Select Color Range"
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
      <p className="small">Selects every pixel close to a color. Pick the color with the eyedropper first.</p>
      <div className="row">
        <span className="lbl">Color</span>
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
  // Redraws the preview once LMU's carbon texture has loaded.
  const [carbonReady, setCarbonReady] = useState(() => !!lmuCarbonImage())
  useEffect(() => whenLmuCarbonReady(() => setCarbonReady(true)), [])
  const o = useMemo<PatternOptions>(() => ({ id, scale, angle, fg, bg: transparent ? null : bg }), [id, scale, angle, fg, bg, transparent, carbonReady])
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
        <span className="lbl">Colors</span>
        <input type="color" value={fg} onChange={(e) => setFg(e.target.value)} title="Pattern color" />
        <input type="color" value={bg} disabled={transparent} onChange={(e) => setBg(e.target.value)} title="Background color" />
        <label>
          <input type="checkbox" checked={transparent} onChange={(e) => setTransparent(e.target.checked)} /> Transparent background
        </label>
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------- car patterns

function PatternThumb({ index, colors, onPick }: { index: number; colors: [string, string, string]; onPick: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const layer = editor.carPatterns()[index]
  useEffect(() => {
    const c = ref.current
    const d = editor.doc
    if (!c || !layer || !d) return
    const t = window.setTimeout(() => {
      const small = editor.carPatternCanvas(layer, colors, 160 / Math.max(d.width, d.height))
      c.width = small.width
      c.height = small.height
      const g = c.getContext('2d')!
      g.fillStyle = '#333'
      g.fillRect(0, 0, c.width, c.height)
      g.drawImage(small, 0, 0)
    }, index * 10)
    return () => window.clearTimeout(t)
  }, [layer, colors, index])
  if (!layer) return null
  return (
    <button className="card" onClick={onPick} title={`Add ${patternLabel(layer.name, index)}`} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: 4 }}>
      <canvas ref={ref} width={160} height={160} style={{ width: 120, height: 120, objectFit: 'contain' }} />
      <span className="small">{patternLabel(layer.name, index)}</span>
    </button>
  )
}

function CarPatternsDialog() {
  const [colors, setColors] = useState<[string, string, string]>(() => [...editor.patternColors])
  const list = editor.carPatterns()
  const setColor = (i: number, v: string): void => setColors((c) => c.map((x, k) => (k === i ? v : x)) as [string, string, string])
  return (
    <Modal title="Car Pattern From Template" width={760} onClose={closeDialog} foot={<button onClick={closeDialog}>Close</button>}>
      <div className="row">
        <span className="lbl">Colors</span>
        {(['Base', 'Second', 'Third'] as const).map((label, i) => (
          <label key={label} title={`${label} color (red, green and blue in the template's pattern)`}>
            <input type="color" value={colors[i]} onChange={(e) => setColor(i, e.target.value)} /> {label}
          </label>
        ))}
      </div>
      <div className="row small muted">These are iRacing's own designs for this car, already laid out across its panels. Click one to add it above the base layer.</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: 8, maxHeight: 460, overflowY: 'auto' }}>
        {list.map((l, i) => (
          <PatternThumb
            key={l.id}
            index={i}
            colors={colors}
            onPick={() => {
              closeDialog()
              editor.insertCarPattern(l, colors)
            }}
          />
        ))}
      </div>
    </Modal>
  )
}

function StarterGraphicsDialog() {
  return (
    <Modal title="Starter Graphics" width={760} onClose={closeDialog} foot={<button onClick={closeDialog}>Close</button>}>
      <div className="row small muted">Placed as SVG logos: scale them freely, and change their colors with Logo Colors.</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))', gap: 8, maxHeight: 460, overflowY: 'auto' }}>
        {STARTER_GRAPHICS.map((g) => (
          <button
            key={g.id}
            title={g.name}
            style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, padding: 6, background: '#6b6f76' }}
            onClick={() => {
              closeDialog()
              void editor.placeStarterGraphic(g.id)
            }}
          >
            <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(g.svg)}`} alt="" style={{ width: 72, height: 72, objectFit: 'contain' }} />
            <span className="small">{g.name}</span>
          </button>
        ))}
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------- fade

const FADE_DIRECTIONS: { angle: number; label: string; title: string }[] = [
  { angle: 0, label: '→', title: 'Fades out to the right' },
  { angle: 90, label: '↓', title: 'Fades out downward' },
  { angle: 180, label: '←', title: 'Fades out to the left' },
  { angle: 270, label: '↑', title: 'Fades out upward' }
]

function FadeDialog() {
  const [o, setO] = useState<FadeOptions>(() => ({ ...editor.fadeOptions }))
  const set = (patch: Partial<FadeOptions>): void => setO((v) => ({ ...v, ...patch }))
  useEffect(() => {
    const t = window.setTimeout(() => editor.previewFade(o), 60)
    return () => window.clearTimeout(t)
  }, [o])
  const random = o.style === 'rip' || o.style === 'glitch'
  return (
    <Modal
      title="Fade"
      width={480}
      onClose={() => editor.cancelFade()}
      foot={
        <>
          <button onClick={() => editor.cancelFade()}>Cancel</button>
          <button className="primary" onClick={() => editor.applyFade(o)}>
            Apply
          </button>
        </>
      }
    >
      <div className="row">
        <span className="lbl">Style</span>
        <select value={o.style} onChange={(e) => set({ style: e.target.value as FadeStyle })}>
          {FADE_STYLES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </div>
      <div className="row">
        <span className="lbl">Toward</span>
        {FADE_DIRECTIONS.map((d) => (
          <button key={d.angle} className={o.angle === d.angle ? 'on' : ''} title={d.title} onClick={() => set({ angle: d.angle })}>
            {d.label}
          </button>
        ))}
      </div>
      <Range label="Angle" value={o.angle} min={0} max={359} unit="°" onChange={(angle) => set({ angle })} />
      <Range label="Length" value={o.length} min={0} max={100} unit="%" onChange={(length) => set({ length })} />
      <Range label={o.style === 'dots' ? 'Dot size' : o.style === 'lines' ? 'Bar spacing' : o.style === 'scan' ? 'Row height' : 'Detail'} value={o.cell} min={4} max={64} unit="px" onChange={(cell) => set({ cell })} />
      {o.style === 'glitch' && <Range label="Color split" value={o.split ?? 0} min={0} max={12} unit="px" onChange={(split) => set({ split })} />}
      {random && (
        <div className="row">
          <span className="lbl" />
          <button onClick={() => set({ seed: (Math.random() * 0xffffffff) >>> 0 })}>New pattern</button>
        </div>
      )}
      <div className="row small muted">
        {o.style === 'glitch'
          ? 'A glitch moves pixels, so Apply makes a new layer from this one and hides the original under it.'
          : "The fade goes into the layer's mask: the layer is kept whole, and finishes in the region or spec map follow the fade."}
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------- panel lines

let lastPanel: { o: PanelLineOptions; style: PanelLineStyle } | null = null

function PanelLinesPreview({ o, style }: { o: PanelLineOptions; style: PanelLineStyle }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const doc = editor.doc
  useEffect(() => {
    const c = ref.current
    const edges = editor.panelEdges()
    if (!c || !doc || !edges) return
    const k = c.width / doc.width
    const g = c.getContext('2d')!
    g.clearRect(0, 0, c.width, c.height)
    g.drawImage(editor.liveryCanvas, 0, 0, c.width, c.height)
    // Lines at least a pixel wide here, so thin ones still show at this size.
    drawPanelLines(g, edges, o, { ...style, width: Math.max(style.width, 1 / k) }, k)
  }, [o, style, doc])
  if (!doc) return null
  const w = 520
  return <canvas ref={ref} width={w} height={Math.round((w * doc.height) / doc.width)} className="checker" style={{ width: '100%', display: 'block', marginBottom: 8 }} />
}

function PanelLinesDialog() {
  const doc = editor.doc
  const [open, setOpen] = useState(lastPanel?.o.open ?? DEFAULT_PANEL_OPTIONS.open)
  const [creases, setCreases] = useState(lastPanel?.o.creases ?? DEFAULT_PANEL_OPTIONS.creases)
  const [creaseAngle, setCreaseAngle] = useState(lastPanel?.o.creaseAngle ?? DEFAULT_PANEL_OPTIONS.creaseAngle)
  const [seams, setSeams] = useState(lastPanel?.o.seams ?? DEFAULT_PANEL_OPTIONS.seams)
  const [color, setColor] = useState(lastPanel?.style.color ?? '#000000')
  const [width, setWidth] = useState(lastPanel?.style.width ?? Math.max(1, Math.round((doc?.width ?? 2048) / 1024)))
  const [light, setLight] = useState(!!lastPanel?.style.highlight)
  const o = useMemo<PanelLineOptions>(() => ({ open, creases, creaseAngle, seams }), [open, creases, creaseAngle, seams])
  const style = useMemo<PanelLineStyle>(() => ({ color, width, highlight: light ? 'rgba(255,255,255,0.55)' : null }), [color, width, light])
  const edges = editor.panelEdges()
  const kept = edges ? countKept(edges, o) : 0
  return (
    <Modal
      title="Panel Lines From Model"
      width={560}
      onClose={closeDialog}
      foot={
        <>
          <span className="spacer muted small">
            {kept.toLocaleString()} line segments{editor.selection ? ', inside the selection' : ''}
          </span>
          <button onClick={closeDialog}>Cancel</button>
          <button
            className="primary"
            disabled={!kept}
            onClick={() => {
              lastPanel = { o, style }
              closeDialog()
              editor.addPanelLines(o, style)
            }}
          >
            Add Layer
          </button>
        </>
      }
    >
      <PanelLinesPreview o={o} style={style} />
      <div className="row">
        <span className="lbl">Draw</span>
        <label title="Borders of separate pieces of the model: doors, hoods, flaps, covers">
          <input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} /> Part edges
        </label>
        <label title="Where the surface folds sharply, as at the lip of a shut gap">
          <input type="checkbox" checked={creases} onChange={(e) => setCreases(e.target.checked)} /> Creases
        </label>
        <label title="Where the template's UV layout cuts the surface">
          <input type="checkbox" checked={seams} onChange={(e) => setSeams(e.target.checked)} /> UV island borders
        </label>
      </div>
      {creases && <Range label="Crease angle" value={creaseAngle} min={15} max={150} unit="°" onChange={setCreaseAngle} />}
      <Range label="Width" value={width} min={0.5} max={16} step={0.5} unit="px" onChange={setWidth} />
      <div className="row">
        <span className="lbl">Color</span>
        <input type="color" value={color} onChange={(e) => setColor(e.target.value)} title="Line color" />
        <label title="A light line beside each dark one, like the lit edge of a gap">
          <input type="checkbox" checked={light} onChange={(e) => setLight(e.target.checked)} /> Light edge
        </label>
      </div>
      <p className="muted small" style={{ margin: '6px 0 0' }}>
        The lines go on a new layer above the active one.
      </p>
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
    case 'fade':
      return <FadeDialog />
    case 'car-patterns':
      return <CarPatternsDialog />
    case 'starter-graphics':
      return <StarterGraphicsDialog />
    case 'grid':
      return <GridDialog />
    case 'panel-lines':
      return <PanelLinesDialog />
    case 'approval-sheet':
      return <ApprovalSheetDialog />
    case 'share-package':
      return <SharePackageDialog />
    case 'photo-mode':
      return <PhotoModeDialog />
    case 'save-version':
      return <SaveVersionDialog />
    case 'compare':
      return <CompareDialog />
    case 'roster':
      return <RosterDialog />
    case 'update-template':
      return <TemplateUpdateDialog />
    case 'move-livery':
      return <MoveLiveryDialog />
    case 'prompt':
      return <PromptDialog />
    case 'brand-colors':
      return <BrandColorsDialog />
    case 'logo-library':
      return <LogoLibraryDialog />
    case 'race-numbers':
      return <RaceNumbersDialog />
    case 'stripes':
      return <StripesDialog />
    case 'car-paints':
      return <CarPaintsDialog />
    default:
      return null
  }
}
