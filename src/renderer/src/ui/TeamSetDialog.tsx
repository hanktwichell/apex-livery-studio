import { useEffect, useMemo, useRef, useState } from 'react'
import { editor, type TeamTextOptions } from '../editor/Editor'
import { fieldKey, flagCode, rowAccent, rowLabel, iracingRowId, lmuRowName, parseRoster } from '../editor/roster'
import { numberToken } from '../editor/numbers'
import { FLAG_CODES } from '../editor/flags'
import { MAX_LINEUP, emptyTeam, newTeamId, teamFromRoster, teamRoster, type Team, type TeamDriver, type TeamLineup } from '../editor/team'
import { IRACING_KINDS, iracingFileNames } from '../iracing/spec'
import type { IracingPaintKind } from '../../../shared/ipc'
import { joinPath } from '../io/files'
import { FontSelect } from './FontSelect'
import { Modal, closeDialog } from './DialogsExtra'
import { useEditor } from './useEditor'

// Team Set: one design made into every car of a team. The team's drivers (name, number and flag,
// a country or a picture of their own), and for endurance racing lineups of up to five drivers in
// one car. The design's names, numbers and flags are fields that each driver (or lineup) fills;
// the bar over the editor switches between them. Autoset puts the names and flags where racing
// cars carry them. Every car is exported for LMU, iRacing or ACC, with a .zip for each if asked.

type Target = 'lmu' | 'iracing' | 'acc' | 'png'

const TARGETS: { id: Target; label: string; hint: string }[] = [
  { id: 'lmu', label: 'Le Mans Ultimate', hint: 'Two TGAs per car.' },
  { id: 'iracing', label: 'iRacing', hint: "Paint and spec map per car, named from each car's iRacing ID." },
  { id: 'acc', label: 'ACC', hint: 'A folder per car with its decals.png.' },
  { id: 'png', label: 'PNG files', hint: 'One PNG per car.' }
]

const NAME_DEFAULTS: TeamTextOptions = { names: true, banner: true, font: 'Saira Condensed Black', color: '#ffffff', board: '#111111', wrap: true, flags: true }
let lastNames: TeamTextOptions | null = null

/** A flag file the user picked, as a small PNG (any shape), or null when it can't be read. */
async function flagFromFile(file: File): Promise<string | null> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const w = img.naturalWidth || 300
    const h = img.naturalHeight || 200
    const k = Math.min(1, 240 / h)
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(w * k))
    c.height = Math.max(1, Math.round(h * k))
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
    return c.toDataURL('image/png')
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(url)
  }
}

function FlagCell({ team, d, onChange }: { team: Team; d: TeamDriver; onChange: (flag: string, image?: [string, string]) => void }) {
  const file = useRef<HTMLInputElement>(null)
  const own = d.flag.startsWith('img:') ? team.flagImages[d.flag.slice(4)] : undefined
  const known = !d.flag || own || flagCode(d.flag, FLAG_CODES)
  return (
    <span className="team-flag">
      {own ? (
        <>
          <img src={own} alt="" />
          <span className="muted">own file</span>
        </>
      ) : (
        <input type="text" style={{ width: 70 }} className={known ? '' : 'warn-text'} value={d.flag} placeholder="FR, FRA" title={known ? 'A country code (FR, FRA) or name' : 'No flag for this. Use a country code (FR, FRA) or name, or load a file.'} onChange={(e) => onChange(e.target.value)} />
      )}
      <button title="Load a flag picture (PNG, JPEG or SVG), any shape" onClick={() => file.current?.click()}>
        File...
      </button>
      {own && (
        <button title="Use a country code again" onClick={() => onChange('')}>
          ×
        </button>
      )}
      <input
        ref={file}
        type="file"
        accept="image/png,image/jpeg,image/svg+xml,image/webp,image/gif"
        style={{ display: 'none' }}
        onChange={async (e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          const data = await flagFromFile(f)
          if (!data) return editor.toast(`Couldn't read ${f.name} as a picture.`, 'error', 5000)
          const key = newTeamId('f')
          onChange(`img:${key}`, [key, data])
        }}
      />
    </span>
  )
}

export function TeamSetDialog() {
  useEditor()
  const a = editor.app
  const doc = editor.doc
  const base = editor.lmuDefaultName()
  const game: Target = doc?.game === 'iracing' ? 'iracing' : doc?.game === 'lmu' ? 'lmu' : doc?.game === 'acc' ? 'acc' : 'png'
  const [team, setTeamState] = useState<Team>(() => doc?.team ?? (doc?.roster?.rows.length ? teamFromRoster(doc.roster, fieldKey) : emptyTeam()))
  // Changes go to the editor a moment after typing stops, so the shown car follows the table.
  const pending = useRef<Team | null>(null)
  const timer = useRef(0)
  const flush = async (): Promise<void> => {
    window.clearTimeout(timer.current)
    if (pending.current) {
      const t = pending.current
      pending.current = null
      await editor.setTeam(t)
    }
  }
  const setTeam = (t: Team): void => {
    setTeamState(t)
    pending.current = t
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => void flush(), 300)
  }
  const roster = useMemo(() => teamRoster(team, base), [team, base])
  const lineups = team.mode === 'lineups'
  const [target, setTarget] = useState<Target>(game)
  const iDefaults = editor.iracingDefaults()
  const [lmuFolder, setLmuFolder] = useState(a?.exportFolder ?? '')
  const [paintFolder, setPaintFolder] = useState(a?.iracingPaintFolder ?? '')
  const [accFolder, setAccFolder] = useState(a?.accLiveriesFolder ?? '')
  const [pngFolder, setPngFolder] = useState('')
  const [kind, setKind] = useState<IracingPaintKind>(iDefaults.kind === 'team' ? 'team' : 'car')
  const [car, setCar] = useState(iDefaults.carFolder)
  const [lmuSize, setLmuSize] = useState<number>(a?.exportSize ?? 4096)
  const [irSize, setIrSize] = useState<2048 | 1024>(iDefaults.size)
  const [snap, setSnap] = useState(a?.snapRegionColors ?? true)
  const [spec, setSpec] = useState(iDefaults.spec)
  const has3D = !!editor.viewer?.modelObject
  const [sheet, setSheet] = useState(false)
  const [share, setShare] = useState(false)
  const [shareFolder, setShareFolder] = useState('')
  const [renders, setRenders] = useState(has3D)
  const [designer, setDesigner] = useState(a?.sharePackage?.designer || a?.approvalSheet?.designer || '')
  const [names, setNames] = useState<TeamTextOptions>(() => ({ ...NAME_DEFAULTS, ...lastNames }))
  const spots = useMemo(() => (has3D ? editor.teamTextSpots() : null), [has3D])
  const colors = useMemo(() => editor.teamDesignColors().filter((c) => c.share >= 0.005).slice(0, 14), [])
  useEffect(() => {
    void (async () => {
      const docs = await window.api.documentsFolder()
      if (!lmuFolder) {
        const install = a?.lmuInstallPath ?? (await window.api.detectLmu())
        if (install) setLmuFolder(joinPath(joinPath(install, 'UserData'), 'Liveries'))
      }
      if (!accFolder) setAccFolder(joinPath(joinPath(joinPath(docs, 'Assetto Corsa Competizione'), 'Customs'), 'Liveries'))
      setShareFolder(joinPath(joinPath(docs, 'Liveryhaus'), 'Share Packages'))
    })()
    if (!paintFolder) void window.api.iracingPaintFolder().then((p) => p && setPaintFolder(p))
    // A table from an older file becomes the team.
    if (!doc?.team && (team.drivers.length || team.lineups.length)) setTeam(team)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const close = async (): Promise<void> => {
    await flush()
    closeDialog()
  }
  const shown = editor.teamProfileId
  const show = async (id: string): Promise<void> => {
    await flush()
    await editor.showTeamProfile(shown === id ? null : id)
  }

  const setDriver = (id: string, patch: Partial<TeamDriver>, image?: [string, string]): void => {
    const flagImages = { ...team.flagImages }
    if (image) flagImages[image[0]] = image[1]
    const drivers = team.drivers.map((d) => (d.id === id ? { ...d, ...patch } : d))
    // Flag files no driver uses any more are dropped.
    const used = new Set(drivers.map((d) => (d.flag.startsWith('img:') ? d.flag.slice(4) : '')))
    for (const k of Object.keys(flagImages)) if (!used.has(k)) delete flagImages[k]
    setTeam({ ...team, drivers, flagImages })
  }
  const addDriver = (): void => {
    const d: TeamDriver = { id: newTeamId('d'), name: '', number: '', flag: '' }
    setTeam({ ...team, drivers: [...team.drivers, d] })
  }
  const removeDriver = (id: string): void => {
    const drivers = team.drivers.filter((d) => d.id !== id)
    setTeam({ ...team, drivers, lineups: team.lineups.map((l) => ({ ...l, drivers: l.drivers.filter((x) => x !== id) })) })
  }
  const setLineup = (id: string, patch: Partial<TeamLineup>): void => setTeam({ ...team, lineups: team.lineups.map((l) => (l.id === id ? { ...l, ...patch } : l)) })
  const addLineup = (): void => setTeam({ ...team, lineups: [...team.lineups, { id: newTeamId('l'), number: '', name: '', drivers: [] }] })
  const removeLineup = (id: string): void => setTeam({ ...team, lineups: team.lineups.filter((l) => l.id !== id) })

  const importTable = (text: string): void => {
    const t = teamFromRoster(parseRoster(text), fieldKey)
    if (!t.drivers.length) return editor.toast('No drivers found. The first line needs headings such as number, driver 1, flag 1, team.', 'error', 7000)
    setTeam({ ...t, name: t.name || team.name, accent: team.accent })
  }
  const openTable = async (): Promise<void> => {
    const f = await window.api.openFile('table')
    if (f) importTable(new TextDecoder().decode(f.data))
  }

  const outName = (i: number): string => {
    if (target === 'iracing') {
      const id = iracingRowId(roster, i)
      return id ? iracingFileNames(kind, id).paint : ''
    }
    const n = lmuRowName(roster, i, base)
    return target === 'png' ? `${n}.png` : target === 'acc' ? `${n}\\decals.png` : `${n}.tga`
  }
  const folder = target === 'lmu' ? lmuFolder : target === 'iracing' ? paintFolder : target === 'acc' ? accFolder : pngFolder
  const setFolder = target === 'lmu' ? setLmuFolder : target === 'iracing' ? setPaintFolder : target === 'acc' ? setAccFolder : setPngFolder
  const n = roster.rows.length
  const who = lineups ? 'car' : 'driver'
  const needCar = target === 'iracing' && iracingFileNames(kind, '1').inCarFolder && !car.trim()
  const accentOn = !!team.accent

  // Placing layers works on the design's own fields: the team goes in first.
  const addNumbers = async (): Promise<void> => {
    await flush()
    await editor.setTeam(team)
    await editor.showTeamProfile(null, false)
    editor.placeRaceNumbers({
      text: numberToken(roster),
      font: 'Racer Pro',
      style: 'double',
      color: '#ffffff',
      outline: '#111111',
      shadow: false,
      skew: 0,
      panel: 'none',
      panelColor: '#ffffff',
      spots: ['side:left', 'side:right', 'nose', 'roof'],
      noseFrom: 'front',
      roofFrom: 'left',
      scale: 1,
      wrap: true
    })
    await editor.showTeamProfile(editor.teamProfiles()[0]?.id ?? null, false)
  }
  const addNames = async (): Promise<void> => {
    lastNames = names
    await flush()
    await editor.setTeam(team)
    await editor.showTeamProfile(null, false)
    editor.placeTeamText({ ...names, rail: false })
    await editor.showTeamProfile(editor.teamProfiles()[0]?.id ?? null, false)
  }
  const autoset = async (): Promise<void> => {
    lastNames = names
    await flush()
    await editor.setTeam(team)
    await editor.autosetTeamNames({ font: names.font, color: names.color, flags: !!names.flags, board: names.board })
  }

  const go = async (): Promise<void> => {
    await flush()
    await editor.setTeam(team)
    const r = editor.doc?.roster
    if (!r) return
    const res = await editor.exportRoster(
      r,
      r.rows.map((_, i) => i),
      {
        target,
        folder,
        size: target === 'iracing' ? irSize : lmuSize,
        snap,
        iracing: target === 'iracing' ? { kind, carFolder: car.trim(), size: irSize, spec } : undefined,
        sheet: sheet && has3D,
        share: share && shareFolder ? { folder: shareFolder, designer, renders: renders && has3D } : undefined
      }
    )
    if (res) await close()
  }
  const ready = team.drivers.some((d) => d.name.trim())
  return (
    <Modal
      title="Team Set"
      width={780}
      side="left"
      onClose={() => void close()}
      foot={
        <>
          <button onClick={() => void close()}>Close</button>
          <button className="primary" disabled={!n || !folder || needCar} onClick={() => void go()}>
            Export {n} {who}
            {n === 1 ? '' : 's'}
          </button>
        </>
      }
    >
      <div className="row">
        <span className="lbl">Team</span>
        <input className="grow" type="text" value={team.name} placeholder="Team name (for the windshield banner)" onChange={(e) => setTeam({ ...team, name: e.target.value })} />
      </div>
      <div className="row small">
        <span className="lbl">Cars</span>
        <span className="seg team-table">
          <button className={lineups ? '' : 'on'} onClick={() => setTeam({ ...team, mode: 'drivers' })}>
            One per driver
          </button>
          <button className={lineups ? 'on' : ''} onClick={() => setTeam({ ...team, mode: 'lineups', lineups: team.lineups.length ? team.lineups : [{ id: newTeamId('l'), number: '', name: '', drivers: team.drivers.slice(0, 3).map((d) => d.id) }] })}>
            Endurance lineups
          </button>
        </span>
        <span className="muted grow">{lineups ? `Up to ${MAX_LINEUP} drivers share a car. Click a car to show it.` : 'Each driver has a car. Click a driver to show their car.'}</span>
      </div>

      <div className="roster-table team-table" style={{ marginLeft: 0, maxHeight: 220 }}>
        <table>
          <thead>
            <tr>
              <th>Driver</th>
              {!lineups && <th>Number</th>}
              <th>Flag</th>
              {!lineups && accentOn && <th>Accent</th>}
              {!lineups && target === 'iracing' && <th>iRacing ID</th>}
              <th />
            </tr>
          </thead>
          <tbody>
            {team.drivers.map((d) => (
              <tr key={d.id} className={!lineups && shown === d.id ? 'on' : ''}>
                <td>
                  <input type="text" value={d.name} placeholder="K. Estre" onChange={(e) => setDriver(d.id, { name: e.target.value })} />
                </td>
                {!lineups && (
                  <td>
                    <input type="text" style={{ width: 56 }} value={d.number} placeholder="6" onChange={(e) => setDriver(d.id, { number: e.target.value })} />
                  </td>
                )}
                <td>
                  <FlagCell team={team} d={d} onChange={(flag, image) => setDriver(d.id, { flag }, image)} />
                </td>
                {!lineups && accentOn && (
                  <td>
                    <input type="color" className="team-cell-color" value={d.accent || team.accent || '#ffffff'} onChange={(e) => setDriver(d.id, { accent: e.target.value })} />
                  </td>
                )}
                {!lineups && target === 'iracing' && (
                  <td>
                    <input type="text" style={{ width: 80 }} value={d.iracingId ?? ''} onChange={(e) => setDriver(d.id, { iracingId: e.target.value.replace(/\D+/g, '') })} />
                  </td>
                )}
                <td style={{ whiteSpace: 'nowrap' }}>
                  {!lineups && (
                    <button className={shown === d.id ? 'on' : ''} disabled={!d.name.trim()} title="Show this driver's car" onClick={() => void show(d.id)}>
                      Show
                    </button>
                  )}
                  <button title="Remove this driver" onClick={() => removeDriver(d.id)}>
                    ×
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row small">
        <button onClick={addDriver}>Add Driver</button>
        <span className="grow" />
        <button title="A CSV or a table pasted from a spreadsheet, headings first (number, driver 1, flag 1, team)" onClick={() => void openTable()}>
          Open CSV...
        </button>
        <button
          title="A table copied from a spreadsheet, headings first"
          onClick={async () => {
            const t = await navigator.clipboard.readText().catch(() => '')
            if (t.trim()) importTable(t)
          }}
        >
          Paste Table
        </button>
      </div>

      {lineups && (
        <>
          <div className="roster-table team-table" style={{ marginLeft: 0, maxHeight: 200 }}>
            <table>
              <thead>
                <tr>
                  <th>Car</th>
                  <th>Entry</th>
                  {Array.from({ length: MAX_LINEUP }, (_, i) => (
                    <th key={i}>Driver {i + 1}</th>
                  ))}
                  {accentOn && <th>Accent</th>}
                  {target === 'iracing' && <th>iRacing ID</th>}
                  <th />
                </tr>
              </thead>
              <tbody>
                {team.lineups.map((l) => (
                  <tr key={l.id} className={shown === l.id ? 'on' : ''}>
                    <td>
                      <input type="text" style={{ width: 44 }} value={l.number} placeholder="6" onChange={(e) => setLineup(l.id, { number: e.target.value })} />
                    </td>
                    <td>
                      <input type="text" style={{ width: 110 }} value={l.name} placeholder={team.name || 'Entry name'} onChange={(e) => setLineup(l.id, { name: e.target.value })} />
                    </td>
                    {Array.from({ length: MAX_LINEUP }, (_, i) => (
                      <td key={i}>
                        <select
                          style={{ maxWidth: 96 }}
                          value={l.drivers[i] ?? ''}
                          onChange={(e) => {
                            const ids = [...l.drivers]
                            ids[i] = e.target.value
                            setLineup(l.id, { drivers: ids.filter(Boolean) })
                          }}
                        >
                          <option value="">-</option>
                          {team.drivers.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.name || '(no name)'}
                            </option>
                          ))}
                        </select>
                      </td>
                    ))}
                    {accentOn && (
                      <td>
                        <input type="color" className="team-cell-color" value={l.accent || team.accent || '#ffffff'} onChange={(e) => setLineup(l.id, { accent: e.target.value })} />
                      </td>
                    )}
                    {target === 'iracing' && (
                      <td>
                        <input type="text" style={{ width: 80 }} value={l.iracingId ?? ''} onChange={(e) => setLineup(l.id, { iracingId: e.target.value.replace(/\D+/g, '') })} />
                      </td>
                    )}
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <button className={shown === l.id ? 'on' : ''} disabled={!l.drivers.length} title="Show this car" onClick={() => void show(l.id)}>
                        Show
                      </button>
                      <button title="Remove this car" onClick={() => removeLineup(l.id)}>
                        ×
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="row small">
            <button onClick={addLineup}>Add Car</button>
          </div>
        </>
      )}

      <h3 className="sub">On the car</h3>
      <div className="row small">
        <span className="lbl">Names in</span>
        <FontSelect value={names.font} onChange={(font) => setNames({ ...names, font })} />
        <input type="color" title="Name color" value={names.color} onChange={(e) => setNames({ ...names, color: e.target.value })} />
        <label title="Each driver's flag before their name">
          <input type="checkbox" checked={!!names.flags} onChange={(e) => setNames({ ...names, flags: e.target.checked })} />
          Flags
        </label>
        <label title="A board behind the names">
          <input type="checkbox" checked={!!names.board} onChange={(e) => setNames({ ...names, board: e.target.checked ? '#111111' : '' })} />
          Board
        </label>
        {names.board && <input type="color" title="Board color" value={names.board} onChange={(e) => setNames({ ...names, board: e.target.value })} />}
      </div>
      <div className="row">
        <span className="lbl" />
        <button className="primary" disabled={!has3D || !ready} title={has3D ? 'Names and flags on the roof rail (above the door window on a prototype), both sides, as racing cars carry them. Drag them from there.' : 'Load the car model first'} onClick={() => void autoset()}>
          Autoset Names
        </button>
        <button disabled={!has3D} title={has3D ? "Linked race numbers on the sides, hood or nose and roof, each car's own number" : 'Load the car model first'} onClick={() => void addNumbers()}>
          Add Race Numbers
        </button>
        <button disabled={!has3D || (!names.names && !names.banner)} title={has3D ? 'A name board on each door and the team name on the windshield banner' : 'Load the car model first'} onClick={() => void addNames()}>
          Add Name Boards
        </button>
        {!has3D && <span className="muted small">Needs the car model.</span>}
      </div>
      {has3D && (
        <div className="row small">
          <span className="lbl" />
          <span className="muted">Name boards:</span>
          <label title={spots && !spots.names ? 'No door or cockpit side was found on this car' : undefined} style={{ opacity: spots?.names === false ? 0.5 : 1 }}>
            <input type="checkbox" checked={names.names} onChange={(e) => setNames({ ...names, names: e.target.checked })} />
            Doors
          </label>
          <label title={spots && !spots.banner ? 'This car has no windshield banner in its livery' : undefined} style={{ opacity: spots?.banner === false ? 0.5 : 1 }}>
            <input type="checkbox" checked={names.banner} onChange={(e) => setNames({ ...names, banner: e.target.checked })} />
            Team name on the banner{spots?.banner === false ? ' (none on this car)' : ''}
          </label>
        </div>
      )}
      <p className="muted small" style={{ margin: '0 0 8px 104px' }}>
        Moving a name, number or flag moves it for every {who}. To move it for one {who} only, show that {who} and tick Unlink in the bar over the editor.
      </p>

      <div className="row small" style={{ flexWrap: 'wrap' }}>
        <span className="lbl">Accent color</span>
        <button className={accentOn ? '' : 'on'} onClick={() => setTeam({ ...team, accent: undefined })} title="Every car keeps the design's colors">
          None
        </button>
        {colors.map((c) => (
          <button key={c.hex} className={`team-accent${team.accent === c.hex ? ' on' : ''}`} title={`${c.hex}, ${Math.round(c.share * 100)}% of the design. Each car's accent replaces it when exported.`} onClick={() => setTeam({ ...team, accent: c.hex })}>
            <span className="swatch" style={{ background: c.hex }} />
          </button>
        ))}
        {accentOn && <span className="muted">Each {who}'s accent replaces it in the exported files.</span>}
      </div>

      <h3 className="sub">Export</h3>
      {n > 0 && (
        <div className="roster-table" style={{ marginLeft: 104, maxHeight: 120 }}>
          <table>
            <tbody>
              {roster.rows.map((_, i) => (
                <tr key={i}>
                  <td>{rowLabel(roster, i)}</td>
                  <td className={outName(i) ? 'muted' : 'warn-text'}>{outName(i) || 'no iRacing ID'}</td>
                  {accentOn && (
                    <td>
                      <span className="swatch" style={{ display: 'inline-block', width: 12, height: 12, background: rowAccent(roster, i) || team.accent }} />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="row">
        <span className="lbl">Export to</span>
        <select value={target} onChange={(e) => setTarget(e.target.value as Target)}>
          {TARGETS.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
        <span className="muted small grow">{TARGETS.find((t) => t.id === target)!.hint}</span>
      </div>
      <div className="row">
        <span className="lbl">Folder</span>
        <div className="path grow">
          <input
            type="text"
            value={folder}
            onChange={(e) => setFolder(e.target.value)}
            placeholder={target === 'lmu' ? '...\\Le Mans Ultimate\\UserData\\Liveries' : target === 'iracing' ? '...\\Documents\\iRacing\\paint' : target === 'acc' ? '...\\Documents\\Assetto Corsa Competizione\\Customs\\Liveries' : 'A folder for the PNGs'}
          />
          <button
            onClick={async () => {
              const p = await window.api.pickFolder(target === 'lmu' ? 'LMU livery folder' : target === 'iracing' ? "iRacing's paint folder" : target === 'acc' ? "ACC's Customs\\Liveries folder" : 'Folder for the PNGs', folder || undefined)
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
        <span className="lbl">Zip</span>
        <label title="Each zip holds that car's files, an install readme, and pictures of the car">
          <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} />
          A .zip for each {who}
        </label>
        {share && (
          <label style={{ marginLeft: 12, opacity: has3D ? 1 : 0.5 }}>
            <input type="checkbox" disabled={!has3D} checked={renders && has3D} onChange={(e) => setRenders(e.target.checked)} />
            With pictures of the car
          </label>
        )}
      </div>
      {share && (
        <>
          <div className="row">
            <span className="lbl" />
            <div className="path grow">
              <input type="text" value={shareFolder} onChange={(e) => setShareFolder(e.target.value)} />
              <button
                onClick={async () => {
                  const p = await window.api.pickFolder('Folder for the share packages', shareFolder || undefined)
                  if (p) setShareFolder(p)
                }}
              >
                Browse
              </button>
            </div>
          </div>
          <div className="row">
            <span className="lbl">Designer</span>
            <input className="grow" type="text" value={designer} onChange={(e) => setDesigner(e.target.value)} placeholder="Your name" />
          </div>
        </>
      )}
      <div className="row">
        <span className="lbl">Fleet sheet</span>
        <label style={{ opacity: has3D ? 1 : 0.5 }}>
          <input type="checkbox" disabled={!has3D} checked={sheet && has3D} onChange={(e) => setSheet(e.target.checked)} />
          One image of every car
        </label>
        {!has3D && <span className="muted small">(open the 3D view)</span>}
      </div>
    </Modal>
  )
}
