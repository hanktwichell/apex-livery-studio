import { useEffect, useState, type ReactNode } from 'react'
import { CommandSearch } from './CommandSearch'
import { editor } from '../editor/Editor'
import { joinPath, type ImageFormat } from '../io/files'
import { useEditor } from './useEditor'
import { ExportChecks, ExtraDialogs, TemplateGallery } from './DialogsExtra'
import { ImageDialogs } from './DialogsImage'
import { AssistantLinkDialog, AssistantSettings, LiveryAssistantDialog } from './AssistantDialogs'
import type { AppSettings } from '../../../shared/ipc'
import type { Game } from '../../../shared/ipc'
import { RELEASE_STAGE } from '../../../shared/releaseStage'
import { LicenseDialog, UnlockProDialog } from './LicenseDialogs'
import { ACC_CARS, accCar } from '../../../shared/accCars'
import { accRaceNumber, accSkinName, customsFromPick } from '../../../shared/accCustoms'

function Modal({ title, children, foot, onClose, width }: { title: string; children: ReactNode; foot: ReactNode; onClose: () => void; width?: number }) {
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

const close = (): void => {
  editor.dialog = null
  editor.emit()
}

function liveriesFolder(install: string): string {
  return joinPath(joinPath(install, 'UserData'), 'Liveries')
}

function ExportLmuDialog() {
  const a = editor.app
  const [folder, setFolder] = useState(a?.exportFolder ?? '')
  const [name, setName] = useState(a?.lastExportName ?? editor.lmuDefaultName())
  const [size, setSize] = useState<number>(a?.exportSize ?? 4096)
  const [snap, setSnap] = useState(a?.snapRegionColors ?? true)
  const [note, setNote] = useState('')
  useEffect(() => {
    if (folder) return
    void (async () => {
      const install = a?.lmuInstallPath ?? (await window.api.detectLmu())
      if (install) {
        setFolder(liveriesFolder(install))
        setNote('Found Le Mans Ultimate through Steam.')
      } else setNote("Couldn't find Le Mans Ultimate. Pick its UserData\\Liveries folder.")
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const clean = name.replace(/\.tga$/i, '').replace(/_region$/i, '').trim()
  const go = async (): Promise<void> => {
    if (!folder || !clean) return
    close()
    await editor.exportLmu(folder, clean, size, snap)
  }
  return (
    <Modal
      title="Export to Le Mans Ultimate"
      onClose={close}
      foot={
        <>
          <button onClick={close}>Cancel</button>
          <button className="primary" disabled={!folder || !clean} onClick={() => void go()}>
            Export
          </button>
        </>
      }
    >
      <p>
        Writes <code>{clean || 'name'}.tga</code> and <code>{clean || 'name'}_region.tga</code> as 32-bit uncompressed TGA, with the template's mask and wireframe left out. After that, Ctrl+E repeats the export without this window.
      </p>
      <div className="row">
        <span className="lbl">Folder</span>
        <div className="path grow">
          <input type="text" value={folder} onChange={(e) => setFolder(e.target.value)} placeholder="...\Le Mans Ultimate\UserData\Liveries" />
          <button
            onClick={async () => {
              const p = await window.api.pickFolder('LMU livery folder', folder || undefined)
              if (p) setFolder(p)
            }}
          >
            Browse
          </button>
        </div>
      </div>
      {note && <div className="row small muted" style={{ marginLeft: 84 }}>{note}</div>}
      <div className="row">
        <span className="lbl">File name</span>
        <input className="grow" type="text" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="row">
        <span className="lbl">Size</span>
        <select value={size} onChange={(e) => setSize(+e.target.value)}>
          <option value={4096}>4096 x 4096 (LMU's size)</option>
          <option value={2048}>2048 x 2048 (smaller file)</option>
        </select>
      </div>
      <div className="row">
        <span className="lbl">Region map</span>
        <label>
          <input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} />
          Snap to pure black, red, green, blue and white
        </label>
      </div>
      <p className="small">
        In LMU's showroom, apply the livery to the car once, then press RELOAD after each export to see the change. Keep the same file name to overwrite it each time.
      </p>
      <ExportChecks game="lmu" size={size} snap={snap} />
    </Modal>
  )
}

const ACC_CLASSES = ['GT3', 'GT4', 'GT2', 'Cup', 'ST', 'TCX'] as const

/** Install in ACC: the livery, its material and the car file straight into ACC's Customs folder. */
function InstallAccDialog() {
  const a = editor.app
  const last = editor.accInstallFor()
  const [customs, setCustoms] = useState(a?.accCustomsFolder ?? (a?.accLiveriesFolder ? customsFromPick(a.accLiveriesFolder) : ''))
  const [note, setNote] = useState('')
  const [skin, setSkin] = useState(last?.skinName ?? editor.lmuDefaultName())
  const [model, setModel] = useState<number | null>(last?.modelType ?? null)
  const [found, setFound] = useState<number | null>(null)
  const [num, setNum] = useState(last?.raceNumber != null ? String(last.raceNumber) : '')
  const [team, setTeam] = useState(last?.teamName ?? '')
  const [file, setFile] = useState<'decals' | 'sponsors'>(last?.file ?? 'decals')
  const [size, setSize] = useState<2048 | 4096>(last?.size ?? 4096)
  useEffect(() => {
    void (async () => {
      if (!last) {
        const m = await editor.accCarOfDoc()
        setFound(m)
        if (m != null) setModel(m)
      }
      if (customs) return
      const p = await window.api.accFindCustoms()
      if (p) {
        setCustoms(p)
        setNote('Found ACC\'s Customs folder in Documents.')
      } else setNote("Couldn't find ACC's Customs folder. Start ACC once, or pick Documents\\Assetto Corsa Competizione\\Customs.")
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const name = accSkinName(skin)
  const car = model != null ? accCar(model) : undefined
  const go = async (): Promise<void> => {
    if (!customs || !name) return
    close()
    await editor.installAcc(customs, { skinName: name, modelType: model, raceNumber: accRaceNumber(num) ?? null, teamName: team.trim(), file, size: file === 'sponsors' ? 4096 : size })
  }
  return (
    <Modal
      title="Install in Assetto Corsa Competizione"
      width={560}
      onClose={close}
      foot={
        <>
          <button onClick={close}>Cancel</button>
          <button className="primary" disabled={!customs || !name} onClick={() => void go()}>
            Install
          </button>
        </>
      }
    >
      <p style={{ marginTop: 0 }}>
        Writes <code>Liveries\{name || 'name'}\{file}.png</code>
        {editor.doc?.accMaterial ? <> with its finish in <code>{file}.json</code></> : null}, and the car file in <code>Cars</code> that points ACC at it (the one already using this livery name, or a new one). ACC's old
        DDS copies of the picture are removed so the game shows the new paint. After that, Ctrl+E repeats the install without this window.
      </p>
      <div className="row">
        <span className="lbl">Customs</span>
        <div className="path grow">
          <input type="text" value={customs} onChange={(e) => setCustoms(e.target.value)} placeholder="...\Documents\Assetto Corsa Competizione\Customs" />
          <button
            onClick={async () => {
              const p = await window.api.pickFolder("ACC's Customs folder", customs || undefined)
              if (p) setCustoms(customsFromPick(p))
            }}
          >
            Browse
          </button>
        </div>
      </div>
      {note && <div className="row small muted" style={{ marginLeft: 84 }}>{note}</div>}
      <div className="row">
        <span className="lbl">Car</span>
        <select className="grow" value={model ?? ''} onChange={(e) => setModel(e.target.value === '' ? null : +e.target.value)}>
          <option value="">Keep the car in the car file (or pick one)</option>
          {ACC_CLASSES.map((cls) => (
            <optgroup key={cls} label={cls}>
              {ACC_CARS.filter((c) => c.cls === cls).map((c) => (
                <option key={c.modelType} value={c.modelType}>
                  {c.name} ({c.year})
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>
      {found != null && found === model && <div className="row small muted" style={{ marginLeft: 84 }}>From the template this file was started from.</div>}
      <div className="row">
        <span className="lbl">Livery name</span>
        <input className="grow" type="text" value={skin} onChange={(e) => setSkin(e.target.value)} />
      </div>
      {skin.trim() && name !== skin.trim() && <div className="row small muted" style={{ marginLeft: 84 }}>Saved as "{name}" (Windows can't use some of those characters in a folder name).</div>}
      <div className="row">
        <span className="lbl">Race number</span>
        <input type="text" style={{ width: 70 }} value={num} onChange={(e) => setNum(e.target.value.replace(/[^\d]/g, '').slice(0, 3))} placeholder="Keep" />
        <span className="lbl" style={{ marginLeft: 12 }}>Team name</span>
        <input className="grow" type="text" value={team} onChange={(e) => setTeam(e.target.value)} placeholder="Keep" />
      </div>
      <div className="row">
        <span className="lbl">File</span>
        <select value={file} onChange={(e) => setFile(e.target.value as 'decals' | 'sponsors')}>
          <option value="decals">decals.png (the paint)</option>
          <option value="sponsors">sponsors.png (the sponsor layer)</option>
        </select>
        <span className="lbl" style={{ marginLeft: 12 }}>Size</span>
        <select value={file === 'sponsors' ? 4096 : size} disabled={file === 'sponsors'} onChange={(e) => setSize(+e.target.value as 2048 | 4096)}>
          <option value={4096}>4096 x 4096</option>
          <option value={2048}>2048 x 2048</option>
        </select>
      </div>
      {!car && !last && <p className="small" style={{ color: 'var(--warn, #e8a33d)' }}>Pick the car, or ACC won't list a new livery. With no car picked, only a car file already using this livery name is updated.</p>}
      <p className="small muted">
        A car file that already uses this livery name keeps its colors, rims, and nationality. In ACC, pick the car in the livery list (Single Player, Car Selection, the custom cars). If ACC is open, go back to the menu and into the showroom again to load the new picture.
      </p>
    </Modal>
  )
}

function ExportImageDialog() {
  const d = editor.doc
  const [which, setWhich] = useState<'livery' | 'region' | 'view'>('livery')
  const [format, setFormat] = useState<ImageFormat>('png')
  const [size, setSize] = useState(d?.width ?? 4096)
  const [quality, setQuality] = useState(92)
  const go = async (): Promise<void> => {
    close()
    await editor.exportImage(which, format, size, quality / 100)
  }
  return (
    <Modal
      title="Export Image"
      onClose={close}
      foot={
        <>
          <button onClick={close}>Cancel</button>
          <button className="primary" onClick={() => void go()}>
            Export...
          </button>
        </>
      }
    >
      <div className="row">
        <span className="lbl">Image</span>
        <select value={which} onChange={(e) => setWhich(e.target.value as typeof which)}>
          <option value="livery">Livery (what LMU uses)</option>
          <option value="region">Region map</option>
          <option value="view">Livery with wire and mask, as shown</option>
        </select>
      </div>
      <div className="row">
        <span className="lbl">Format</span>
        <select value={format} onChange={(e) => setFormat(e.target.value as ImageFormat)}>
          <option value="png">PNG</option>
          <option value="jpg">JPEG</option>
          <option value="webp">WebP</option>
          <option value="tga">TGA (32-bit)</option>
        </select>
        {(format === 'jpg' || format === 'webp') && (
          <span className="slider">
            <span>Quality</span>
            <input type="range" min={50} max={100} value={quality} onChange={(e) => setQuality(+e.target.value)} />
            <span className="val">{quality}</span>
          </span>
        )}
      </div>
      <div className="row">
        <span className="lbl">Width</span>
        <select value={size} onChange={(e) => setSize(+e.target.value)}>
          {[d?.width ?? 4096, 4096, 2048, 1024, 512].filter((v, i, arr) => arr.indexOf(v) === i).map((v) => (
            <option key={v} value={v}>
              {v} px
            </option>
          ))}
        </select>
      </div>
      <p className="small">For a layered file, use File &gt; Save As (.psd). For the 3D view, use the camera button in the 3D pane.</p>
    </Modal>
  )
}

/** Sizes offered for a new plain image. */
const IMAGE_PRESETS: [string, number, number][] = [
  ['Full HD 1920 x 1080', 1920, 1080],
  ['4K UHD 3840 x 2160', 3840, 2160],
  ['Square 1080 x 1080', 1080, 1080],
  ['Portrait post 1080 x 1350', 1080, 1350],
  ['Story 1080 x 1920', 1080, 1920],
  ['Banner 1500 x 500', 1500, 500],
  ['Square 2048 x 2048', 2048, 2048],
  ['Square 4096 x 4096', 4096, 4096],
  ['A4 at 300 dpi 2480 x 3508', 2480, 3508],
  ['US Letter at 300 dpi 2550 x 3300', 2550, 3300]
]

function NewDialog() {
  const [game, setGame] = useState<Game>(editor.newDialogGame ?? editor.doc?.game ?? editor.app?.defaultGame ?? 'lmu')
  const [size, setSize] = useState(game === 'iracing' ? 2048 : 4096)
  const [color, setColor] = useState('#1b3a6b')
  const [iw, setIw] = useState(1920)
  const [ih, setIh] = useState(1080)
  const [bg, setBg] = useState<'white' | 'black' | 'transparent' | 'color'>('white')
  const [bgColor, setBgColor] = useState('#ffffff')
  const image = game === 'image'
  const preset = IMAGE_PRESETS.findIndex(([, w, h]) => w === iw && h === ih)
  const create = async (): Promise<void> => {
    close()
    if (!(await editor.confirmDiscard())) return
    if (image) {
      const c = bg === 'white' ? '#ffffff' : bg === 'black' ? '#000000' : bg === 'transparent' ? 'transparent' : bgColor
      editor.newBlank(Math.max(1, Math.min(16384, Math.round(iw))), Math.max(1, Math.min(16384, Math.round(ih))), c, 'image')
    } else editor.newBlank(size, size, color, game)
  }
  return (
    <Modal
      title="New"
      onClose={close}
      foot={
        <>
          <button onClick={close}>Cancel</button>
          <button className="primary" onClick={() => void create()}>
            Create
          </button>
        </>
      }
    >
      <div className="row">
        <span className="lbl">For</span>
        <div className="seg">
          <button
            className={game === 'lmu' ? 'on' : ''}
            onClick={() => {
              setGame('lmu')
              setSize(4096)
            }}
          >
            Le Mans Ultimate
          </button>
          <button
            className={game === 'iracing' ? 'on' : ''}
            onClick={() => {
              setGame('iracing')
              setSize(2048)
            }}
          >
            iRacing
          </button>
          <button
            className={game === 'acc' ? 'on' : ''}
            onClick={() => {
              setGame('acc')
              setSize(4096)
            }}
          >
            ACC
          </button>
          <button className={image ? 'on' : ''} onClick={() => setGame('image')}>
            Image
          </button>
        </div>
      </div>
      <p className="small muted">
        {image
          ? 'Exports PNG, JPG, WebP or TGA. File > Save keeps the layers as a .psd.'
          : game === 'iracing'
            ? 'Adds a spec map group (metallic, roughness, clear coat) and exports car_<ID>.tga to iRacing. For a real car, start from its template (File > New From Template).'
            : game === 'acc'
              ? 'Installs the livery in ACC\'s Customs folder (decals.png, its finish and the car file). For a real car, import its template in the template gallery\'s ACC tab.'
              : 'Adds a Region group (the material map) and exports <name>.tga and <name>_region.tga to LMU. For a real car, start from its template (File > New From Template).'}
      </p>
      {image ? (
        <>
          <div className="row">
            <span className="lbl">Preset</span>
            <select
              value={preset}
              onChange={(e) => {
                const p = IMAGE_PRESETS[+e.target.value]
                if (p) {
                  setIw(p[1])
                  setIh(p[2])
                }
              }}
            >
              {preset < 0 && <option value={-1}>Custom</option>}
              {IMAGE_PRESETS.map(([label], i) => (
                <option key={label} value={i}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="row">
            <span className="lbl">Size</span>
            <input type="number" min={1} max={16384} value={iw} onChange={(e) => setIw(+e.target.value)} style={{ width: 90 }} />
            <span>x</span>
            <input type="number" min={1} max={16384} value={ih} onChange={(e) => setIh(+e.target.value)} style={{ width: 90 }} />
            <span className="muted">px</span>
            <button
              title="Swap width and height"
              onClick={() => {
                setIw(ih)
                setIh(iw)
              }}
            >
              ⇄
            </button>
          </div>
          <div className="row">
            <span className="lbl">Background</span>
            <div className="seg">
              {(['white', 'black', 'transparent', 'color'] as const).map((k) => (
                <button key={k} className={bg === k ? 'on' : ''} onClick={() => setBg(k)}>
                  {k[0].toUpperCase() + k.slice(1)}
                </button>
              ))}
            </div>
            {bg === 'color' && <input type="color" value={bgColor} onChange={(e) => setBgColor(e.target.value)} />}
          </div>
        </>
      ) : (
        <>
          <div className="row">
            <span className="lbl">Size</span>
            <select value={size} onChange={(e) => setSize(+e.target.value)}>
              <option value={4096}>4096 x 4096</option>
              <option value={2048}>2048 x 2048</option>
            </select>
          </div>
          <div className="row">
            <span className="lbl">Base color</span>
            <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
          </div>
        </>
      )}
    </Modal>
  )
}

function SettingsDialog() {
  const a = editor.app
  const [install, setInstall] = useState(a?.lmuInstallPath ?? '')
  const [exportFolder, setExportFolder] = useState(a?.exportFolder ?? '')
  const [templates, setTemplates] = useState(a?.templatesFolder ?? '')
  const [tex, setTex] = useState<number>(a?.textureResolution3D ?? 2048)
  const [autoExport, setAutoExport] = useState(a?.autoExportOnSave ?? false)
  const [autosaveMin, setAutosaveMin] = useState(editor.autosaveMinutes)
  const [port, setPort] = useState(a?.liveLinkPort ?? 39797)
  const [custId, setCustId] = useState(a?.iracingCustomerId ?? '')
  const [teamId, setTeamId] = useState(a?.iracingTeamId ?? '')
  const [irPaint, setIrPaint] = useState(a?.iracingPaintFolder ?? '')
  const [irTemplates, setIrTemplates] = useState(a?.iracingTemplatesFolder ?? '')
  const [defaultGame, setDefaultGame] = useState<Game>(a?.defaultGame ?? 'lmu')
  const [assistant, setAssistant] = useState<Partial<AppSettings>>({})
  const save = async (): Promise<void> => {
    await editor.saveAppSettings({
      ...assistant,
      iracingCustomerId: custId.trim(),
      iracingTeamId: teamId.trim(),
      iracingPaintFolder: irPaint || null,
      iracingTemplatesFolder: irTemplates || null,
      defaultGame,
      lmuInstallPath: install || null,
      exportFolder: exportFolder || null,
      templatesFolder: templates || null,
      textureResolution3D: tex as 1024 | 2048 | 4096,
      autoExportOnSave: autoExport,
      autosaveMinutes: autosaveMin,
      liveLinkPort: port
    })
    editor.setTexSize(tex)
    close()
  }
  const browse = (set: (v: string) => void, title: string, cur: string) => async (): Promise<void> => {
    const p = await window.api.pickFolder(title, cur || undefined)
    if (p) set(p)
  }
  return (
    <Modal
      title="Settings"
      width={600}
      onClose={close}
      foot={
        <>
          <button onClick={close}>Cancel</button>
          <button className="primary" onClick={() => void save()}>
            Save
          </button>
        </>
      }
    >
      <div className="section-title">Le Mans Ultimate</div>
      <div className="row">
        <span className="lbl">Game folder</span>
        <div className="path grow">
          <input type="text" value={install} onChange={(e) => setInstall(e.target.value)} placeholder="...\steamapps\common\Le Mans Ultimate" />
          <button
            onClick={async () => {
              const p = await window.api.detectLmu()
              if (p) setInstall(p)
              else editor.toast("Couldn't find Le Mans Ultimate in Steam's libraries.", 'error')
            }}
          >
            Detect
          </button>
          <button onClick={browse(setInstall, 'Le Mans Ultimate folder', install)}>Browse</button>
        </div>
      </div>
      <div className="row">
        <span className="lbl">Export to</span>
        <div className="path grow">
          <input type="text" value={exportFolder} onChange={(e) => setExportFolder(e.target.value)} placeholder="...\Le Mans Ultimate\UserData\Liveries" />
          {install && <button onClick={() => setExportFolder(liveriesFolder(install))}>Use game's</button>}
          <button onClick={browse(setExportFolder, 'Export folder', exportFolder)}>Browse</button>
        </div>
      </div>
      <div className="row">
        <span className="lbl">Templates</span>
        <div className="path grow">
          <input type="text" value={templates} onChange={(e) => setTemplates(e.target.value)} placeholder="...\Le Mans Ultimate\Support\LiveryTemplates" />
          {install && <button onClick={() => setTemplates(joinPath(joinPath(install, 'Support'), 'LiveryTemplates'))}>Use game's</button>}
          <button onClick={browse(setTemplates, 'Templates folder', templates)}>Browse</button>
        </div>
      </div>
      <div className="row">
        <span className="lbl" />
        <label>
          <input type="checkbox" checked={autoExport} onChange={(e) => setAutoExport(e.target.checked)} />
          Export the TGAs on every save (Ctrl+S), to LMU or iRacing as the file is for
        </label>
      </div>
      <div className="row">
        <span className="lbl">Autosave</span>
        <select value={autosaveMin} onChange={(e) => setAutosaveMin(Number(e.target.value))}>
          <option value={0}>Off</option>
          <option value={1}>Every minute</option>
          <option value={2}>Every 2 minutes</option>
          <option value={5}>Every 5 minutes</option>
          <option value={10}>Every 10 minutes</option>
        </select>
        <span className="muted small">A copy of a changed file, kept in the app's folder. File &gt; Open Autosaved File.</span>
      </div>
      <div className="section-title">iRacing</div>
      <div className="row">
        <span className="lbl">Customer ID</span>
        <input type="text" inputMode="numeric" value={custId} onChange={(e) => setCustId(e.target.value.replace(/\D/g, ''))} style={{ width: 120 }} />
        <span className="lbl" style={{ width: 'auto' }}>
          Team ID
        </span>
        <input type="text" inputMode="numeric" value={teamId} onChange={(e) => setTeamId(e.target.value.replace(/\D/g, ''))} style={{ width: 120 }} />
      </div>
      <div className="row">
        <span className="lbl">Paint folder</span>
        <div className="path grow">
          <input type="text" value={irPaint} onChange={(e) => setIrPaint(e.target.value)} placeholder="...\Documents\iRacing\paint" />
          <button
            onClick={async () => {
              const p = await window.api.iracingPaintFolder()
              if (p) setIrPaint(p)
              else editor.toast("Couldn't find Documents\\iRacing\\paint.", 'error')
            }}
          >
            Detect
          </button>
          <button onClick={browse(setIrPaint, "iRacing's paint folder", irPaint)}>Browse</button>
        </div>
      </div>
      <div className="row">
        <span className="lbl">Templates</span>
        <div className="path grow">
          <input type="text" value={irTemplates} onChange={(e) => setIrTemplates(e.target.value)} placeholder="Folder with iRacing's .psd paint templates" />
          <button onClick={browse(setIrTemplates, 'iRacing templates folder', irTemplates)}>Browse</button>
        </div>
      </div>
      <div className="row">
        <span className="lbl">New files</span>
        <div className="seg">
          <button className={defaultGame === 'lmu' ? 'on' : ''} onClick={() => setDefaultGame('lmu')}>
            Le Mans Ultimate
          </button>
          <button className={defaultGame === 'iracing' ? 'on' : ''} onClick={() => setDefaultGame('iracing')}>
            iRacing
          </button>
          <button className={defaultGame === 'acc' ? 'on' : ''} onClick={() => setDefaultGame('acc')}>
            ACC
          </button>
          <button className={defaultGame === 'image' ? 'on' : ''} onClick={() => setDefaultGame('image')}>
            Image
          </button>
        </div>
      </div>
      <div className="section-title">3D view</div>
      <div className="row">
        <span className="lbl">Texture</span>
        <select value={tex} onChange={(e) => setTex(+e.target.value)}>
          <option value={1024}>1024 (fastest)</option>
          <option value={2048}>2048 (default)</option>
          <option value={4096}>4096 (full detail, needs a good GPU)</option>
        </select>
      </div>
      <div className="section-title">Photoshop link</div>
      <div className="row">
        <span className="lbl">Port</span>
        <input type="number" min={1024} max={65535} value={port} onChange={(e) => setPort(+e.target.value)} style={{ width: 90 }} />
        <span className="muted small">Takes effect after a restart.</span>
      </div>
      <AssistantSettings onChange={(patch) => setAssistant(patch)} />
    </Modal>
  )
}

function AboutDialog() {
  const [info, setInfo] = useState<{ version: string; platform: string } | null>(null)
  useEffect(() => {
    void window.api.appInfo().then(setInfo)
  }, [])
  return (
    <Modal title="Liveryhaus" onClose={close} foot={<button onClick={close}>Close</button>}>
      <p>
        Version {info?.version ?? ''}{RELEASE_STAGE ? ` ${RELEASE_STAGE}` : ''} ({info?.platform ?? ''}). A livery editor for Le Mans Ultimate that shows the car in 3D while you edit the 2D template.
      </p>
      <p>
        Opens and saves layered .psd files, and exports the livery and region map as .tga for LMU, plus .png, .jpg and .webp. Built with Electron, three.js and ag-psd.
      </p>
      <p>
        {editor.license.state === 'active' ? 'Liveryhaus Pro is active on this computer.' : editor.license.paywall ? 'Free version.' : 'All features are unlocked in this build.'}{' '}
        <a
          onClick={() => {
            editor.dialog = 'license'
            editor.emit()
          }}
        >
          License...
        </a>
      </p>
      {editor.license.buyMeACoffeeUrl && (
        <p>
          Like Liveryhaus? You can leave an optional tip on <a onClick={() => void window.api.licenseOpenLink('coffee')}>Buy Me a Coffee</a>. Tips don't
          unlock anything; every feature is the same with or without one.
        </p>
      )}
      <p className="small">Le Mans Ultimate is a trademark of its owners. Car models and templates belong to their makers.</p>
    </Modal>
  )
}

function LiveLinkDialog() {
  const ls = editor.liveStatus
  const [dest, setDest] = useState<string | null>(null)
  return (
    <Modal
      title="Work in Photoshop, preview here"
      width={600}
      onClose={close}
      foot={<button onClick={close}>Close</button>}
    >
      <div className="section-title">Option 1: follow a file (works with any editor)</div>
      <ol>
        <li>In Photoshop, export your livery as TGA (or PNG) next to the PSD, with the region map as <code>name_region.tga</code>.</li>
        <li>
          Here, choose <b>File &gt; Follow File</b> and pick that TGA.
        </li>
        <li>Each time Photoshop writes the file, the 3D view reloads it. A Photoshop action on a key makes this one keystroke.</li>
      </ol>
      <div className="row">
        <button
          className="primary"
          onClick={() => {
            close()
            void editor.followDialog()
          }}
        >
          Follow a file...
        </button>
      </div>
      <div className="section-title">Option 2: Photoshop plugin (experimental)</div>
      <ol>
        <li>Install the plugin: click below, then load the folder in Adobe's UXP Developer Tool (Add Plugin, pick manifest.json, Load).</li>
        <li>Open the "Liveryhaus" panel in Photoshop (Plugins menu) and press Connect.</li>
        <li>With Auto on, the panel sends the livery and the Region group each time the document changes.</li>
      </ol>
      <div className="row">
        <button onClick={async () => setDest(await window.api.installPsPlugin())}>Copy the plugin to Documents</button>
        <span className="muted small">
          Link: {ls?.listening ? `listening on 127.0.0.1:${ls.port}` : 'off'}
          {ls?.clients ? `, ${ls.clients} connected` : ''}
        </span>
      </div>
      {dest && (
        <p className="small">
          Copied to <code>{dest}</code>
        </p>
      )}
    </Modal>
  )
}

export function Dialogs() {
  useEditor()
  switch (editor.dialog) {
    case 'export-lmu':
      return <ExportLmuDialog />
    case 'export-image':
      return <ExportImageDialog />
    case 'install-acc':
      return <InstallAccDialog />
    case 'new':
      return <NewDialog />
    case 'settings':
      return <SettingsDialog />
    case 'about':
      return <AboutDialog />
    case 'license':
      return <LicenseDialog />
    case 'unlock-pro':
      return <UnlockProDialog />
    case 'livery-assistant':
      return <LiveryAssistantDialog />
    case 'assistant-link':
      return <AssistantLinkDialog />
    case 'livelink':
      return <LiveLinkDialog />
    default:
      return null
  }
}

export function Welcome() {
  useEditor()
  const recent = editor.app?.recentFiles ?? []
  return (
    <div className="welcome">
      <div className="inner">
        <h1>Liveryhaus</h1>
        <div className="sub">Pick a template to start, or open your own file.</div>
        <div className="section-title">Start from a template</div>
        <TemplateGallery limitHeight />
        <div className="cards">
          <button className="card" onClick={() => void editor.command('open-template')}>
            <b>Open template file</b>
            <span>Any .psd template, from Le Mans Ultimate\Support\LiveryTemplates or iRacing.</span>
          </button>
          <button className="card" onClick={() => void editor.newIracing()}>
            <b>New iRacing paint</b>
            <span>A blank 2048 x 2048 paint with a spec map. Exports car_&lt;ID&gt;.tga and car_spec_&lt;ID&gt;.tga.</span>
          </button>
          <button className="card" onClick={() => void editor.command('new-image')}>
            <b>New image</b>
            <span>Blank canvas, any size. Exports .png, .jpg, .webp, .tga or .psd.</span>
          </button>
          <button className="card" onClick={() => void editor.command('open')}>
            <b>Open file</b>
            <span>A .psd, .tga, .png, .jpg, .webp or .svg. A livery's _region file comes with it.</span>
          </button>
          <button className="card" onClick={() => void editor.command('import-model')}>
            <b>Load car model</b>
            <span>.glb, .gltf, .obj or .fbx with the template's UVs. Linked to the template, it opens with it next time.</span>
          </button>
        </div>
        {recent.length > 0 && (
          <div className="recent">
            <div className="section-title">Recent</div>
            {recent.slice(0, 8).map((p) => (
              <button key={p} title={p} onClick={() => void editor.openPath(p)}>
                {p.split(/[\\/]/).pop()} <span className="muted small">{p}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

export function Overlays() {
  useEditor()
  return (
    <>
      <Dialogs />
      <ExtraDialogs />
      <ImageDialogs />
      {editor.dialog === 'command-search' && <CommandSearch />}
      {editor.busy && (
        <div className="busy">
          <div className="box">
            <div className="spinner" />
            {editor.busy}
          </div>
        </div>
      )}
      <div className="toasts">
        {editor.toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>
            {t.text}
          </div>
        ))}
      </div>
    </>
  )
}
