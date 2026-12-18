import { useEffect, useMemo, useState } from 'react'
import { editor, type TeamTextOptions } from '../editor/Editor'
import { ACCENT_KEYS, FILE_KEYS, ID_KEYS, cellColor, columnOf, fieldKey, iracingRowId, lmuRowName, parseRoster, rosterText, rowAccent, rowValues, type Roster } from '../editor/roster'
import { NUMBER_KEYS, numberToken } from '../editor/numbers'
import { flagCode, isFlagField } from '../editor/roster'
import { FLAG_CODES } from '../editor/flags'
import { IRACING_KINDS, iracingFileNames } from '../iracing/spec'
import type { IracingPaintKind } from '../../../shared/ipc'
import { joinPath } from '../io/files'
import { FontSelect } from './FontSelect'
import { Modal, closeDialog } from './DialogsExtra'
import { useEditor } from './useEditor'

// Team Set: one design made into every car of a team. A table of cars (number, drivers, team name,
// accent color, file name or iRacing ID); race numbers, driver name boards and the windshield team
// name placed on the 3D car as fields; each car shown in 2D and 3D from its row; then every car's
// files exported for LMU, iRacing or ACC, with a share package for each car if asked.

type Target = 'lmu' | 'iracing' | 'acc' | 'png'

const TARGETS: { id: Target; label: string; hint: string }[] = [
  { id: 'lmu', label: 'Le Mans Ultimate', hint: 'Two TGAs per car, named from the file column.' },
  { id: 'iracing', label: 'iRacing', hint: 'Paint and spec map per car, named from the id column.' },
  { id: 'acc', label: 'ACC', hint: 'A folder per car with its decals.png.' },
  { id: 'png', label: 'PNG files', hint: 'One PNG per car.' }
]

const NAME_DEFAULTS: TeamTextOptions = { names: true, banner: true, font: 'Saira Condensed Black', color: '#ffffff', board: '#111111', wrap: true, flags: true }
let lastNames: TeamTextOptions | null = null

/** Adds the columns not in the table yet, each row getting '' (or `fill(row)`) under them. */
function withColumns(text: string, cols: string[], fill?: (r: Roster, i: number, col: string) => string): string {
  const r = parseRoster(text)
  const have = r.columns.map(fieldKey)
  const add = cols.filter((c) => !have.includes(fieldKey(c)))
  if (!add.length) return text
  const next: Roster = { columns: [...r.columns, ...add], rows: r.rows.map((row, i) => [...row, ...add.map((c) => fill?.(r, i, c) ?? '')]) }
  return rosterText(next) + '\n'
}

/** Sets one cell of the table text. */
function setCell(text: string, row: number, col: number, value: string): string {
  const r = parseRoster(text)
  if (!r.rows[row]) return text
  r.rows[row] = r.rows[row].map((c, j) => (j === col ? value : c))
  return rosterText(r) + '\n'
}

export function TeamSetDialog() {
  useEditor()
  const a = editor.app
  const doc = editor.doc
  // Fields are read with no car shown (a shown car has its fields filled in), again after layers are added.
  const [fieldsVer, setFieldsVer] = useState(0)
  const found = useMemo(() => editor.rosterFields(), [fieldsVer])
  const fields = found?.fields ?? []
  const game: Target = doc?.game === 'iracing' ? 'iracing' : doc?.game === 'lmu' ? 'lmu' : doc?.game === 'acc' ? 'acc' : 'png'
  const starter = (): string => {
    const cols = fields.length ? [...fields] : ['number', 'driver 1', 'driver 2', 'team']
    if (game === 'iracing' && !cols.some((c) => ID_KEYS.includes(fieldKey(c)))) cols.unshift('id')
    if ((game === 'lmu' || game === 'acc') && !cols.some((c) => FILE_KEYS.includes(fieldKey(c)))) cols.push('file')
    return cols.join('\t') + '\n'
  }
  const [text, setText] = useState(() => (doc?.roster ? rosterText(doc.roster) + '\n' : starter()))
  const [accent, setAccent] = useState<string>(doc?.roster?.accent ?? '')
  const roster = useMemo<Roster>(() => ({ ...parseRoster(text), ...(accent ? { accent } : {}) }), [text, accent])
  const [row, setRow] = useState<number | null>(null)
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
  const [sheet, setSheet] = useState(has3D)
  const [share, setShare] = useState(false)
  const [shareFolder, setShareFolder] = useState('')
  const [designer, setDesigner] = useState(a?.sharePackage?.designer || a?.approvalSheet?.designer || '')
  const [names, setNames] = useState<TeamTextOptions>(() => ({ ...NAME_DEFAULTS, ...lastNames }))
  const spots = useMemo(() => (has3D ? editor.teamTextSpots() : null), [has3D])
  useEffect(() => {
    editor.beginTeamSet()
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // The shown car follows the table as it is edited.
  useEffect(() => {
    const ok = row !== null && row < roster.rows.length
    void editor.previewTeamRow(ok ? roster : null, ok ? row : null)
  }, [roster, row])
  const close = async (): Promise<void> => {
    await editor.endTeamSet()
    editor.setRoster(roster.rows.length ? roster : undefined)
    closeDialog()
  }
  const keys = roster.columns.map(fieldKey)
  const missing = fields.filter((f) => !keys.includes(f))
  const special = [...FILE_KEYS, ...ID_KEYS, ...ACCENT_KEYS]
  const unused = roster.columns.filter((c, i) => !fields.includes(keys[i]) && !special.includes(keys[i]))
  const accentCol = columnOf(roster, ACCENT_KEYS)
  const base = editor.lmuDefaultName()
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
  const needCar = target === 'iracing' && iracingFileNames(kind, '1').inCarFolder && !car.trim()

  // The design's colors, for the accent: the ones that show (over half a percent), most used first.
  const colors = editor.teamColors.filter((c) => c.share >= 0.005).slice(0, 14)

  const pickAccent = (hex: string): void => {
    setAccent(hex)
    // An accent column, each car starting with the design's own color.
    if (hex && columnOf(roster, ACCENT_KEYS) < 0) setText((t) => withColumns(t, ['accent'], () => hex))
  }

  const addNumbers = async (): Promise<void> => {
    setRow(null)
    await editor.previewTeamRow(null, null)
    let t = text
    if (columnOf(roster, NUMBER_KEYS) < 0) t = withColumns(t, ['number'])
    setText(t)
    const r = parseRoster(t)
    editor.setRoster(r.rows.length ? { ...r, ...(accent ? { accent } : {}) } : undefined)
    editor.placeRaceNumbers({
      text: numberToken(r),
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
    editor.beginTeamSet()
    setFieldsVer((v) => v + 1)
  }

  const addNames = async (): Promise<void> => {
    lastNames = names
    setRow(null)
    await editor.previewTeamRow(null, null)
    const f = editor.teamTextFields(roster.columns.length ? roster : undefined, !!names.flags)
    // The table gets the columns the names use.
    const want = [...(names.names ? [...f.names.matchAll(/\{([^{}]+)\}/g)].map((m) => m[1]) : []), ...(names.banner ? [f.team.slice(1, -1)] : [])]
    const t = withColumns(text, want)
    setText(t)
    const r = parseRoster(t)
    editor.setRoster(r.rows.length ? { ...r, ...(accent ? { accent } : {}) } : undefined)
    editor.placeTeamText(names)
    editor.beginTeamSet()
    setFieldsVer((v) => v + 1)
  }

  const go = async (): Promise<void> => {
    editor.setRoster(roster.rows.length ? roster : undefined)
    setRow(null)
    const res = await editor.exportRoster(
      roster,
      roster.rows.map((_, i) => i),
      {
        target,
        folder,
        size: target === 'iracing' ? irSize : lmuSize,
        snap,
        iracing: target === 'iracing' ? { kind, carFolder: car.trim(), size: irSize, spec } : undefined,
        sheet: sheet && has3D,
        share: share && shareFolder ? { folder: shareFolder, designer, renders: has3D } : undefined
      }
    )
    if (res) await close()
  }
  const openTable = async (): Promise<void> => {
    const f = await window.api.openFile('table')
    if (f) setText(new TextDecoder().decode(f.data))
  }
  const hasField = (re: RegExp): boolean => fields.some((f) => re.test(f))
  return (
    <Modal
      title="Team Set"
      width={760}
      side="left"
      onClose={() => void close()}
      foot={
        <>
          <button onClick={() => void close()}>Close</button>
          <button className="primary" disabled={!n || !folder || needCar} onClick={() => void go()}>
            Export {n} car{n === 1 ? '' : 's'}
          </button>
        </>
      }
    >
      <p className="muted small" style={{ marginTop: 0 }}>
        One row per car. Text with <code>{'{number}'}</code>, <code>{'{driver 1}'}</code> or any <code>{'{field}'}</code> gets the row's value. Click a row to see that car.
      </p>

      <div className="row small">
        <span className="lbl">On the car</span>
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
            <span className="muted">No fields yet.</span>
          )}
        </span>
      </div>
      <div className="row">
        <span className="lbl" />
        <button disabled={!has3D} title={has3D ? "Linked race numbers on the sides, hood or nose and roof, taking each car's number from the table" : 'Load the car model first'} onClick={() => void addNumbers()}>
          {hasField(/^(number|no|num|car_number|car_no|car)$/) ? 'Add More Race Numbers' : 'Add Race Numbers'}
        </button>
        <button disabled={!has3D || (!names.names && !names.banner)} title={has3D ? "The drivers' names on each side and the team's name on the windshield banner, from the table" : 'Load the car model first'} onClick={() => void addNames()}>
          Add Driver Names
        </button>
        {!has3D && <span className="muted small">Needs the car model.</span>}
      </div>
      {has3D && (
        <div className="row small">
          <span className="lbl" />
          <label title={spots && !spots.names ? 'No door or cockpit side was found on this car' : undefined} style={{ opacity: spots?.names === false ? 0.5 : 1 }}>
            <input type="checkbox" checked={names.names} onChange={(e) => setNames({ ...names, names: e.target.checked })} />
            Name boards on the sides
          </label>
          <label title={spots && !spots.banner ? 'This car has no windshield banner in its livery' : undefined} style={{ opacity: spots?.banner === false ? 0.5 : 1, marginLeft: 10 }}>
            <input type="checkbox" checked={names.banner} onChange={(e) => setNames({ ...names, banner: e.target.checked })} />
            Team name on the windshield banner{spots?.banner === false ? ' (none on this car)' : ''}
          </label>
        </div>
      )}
      {has3D && (
        <div className="row small">
          <span className="lbl" />
          <span className="muted">Names in</span>
          <FontSelect value={names.font} onChange={(font) => setNames({ ...names, font })} />
          <input type="color" title="Name color" value={names.color} onChange={(e) => setNames({ ...names, color: e.target.value })} />
          <label title="Each driver's flag before their name, from the flag columns (FR, FRA or France)">
            <input type="checkbox" checked={!!names.flags} onChange={(e) => setNames({ ...names, flags: e.target.checked })} />
            Flags
          </label>
          <label title="A board behind the names">
            <input type="checkbox" checked={!!names.board} onChange={(e) => setNames({ ...names, board: e.target.checked ? '#111111' : '' })} />
            Board
          </label>
          {names.board && <input type="color" title="Board color" value={names.board} onChange={(e) => setNames({ ...names, board: e.target.value })} />}
        </div>
      )}

      <div className="row small" style={{ flexWrap: 'wrap' }}>
        <span className="lbl">Accent color</span>
        <button className={accent ? '' : 'on'} onClick={() => setAccent('')} title="Every car keeps the design's colors">
          None
        </button>
        {colors.map((c) => (
          <button key={c.hex} className={`team-accent${accent === c.hex ? ' on' : ''}`} title={`${c.hex}, ${Math.round(c.share * 100)}% of the design. Each car's accent replaces it.`} onClick={() => pickAccent(c.hex)}>
            <span className="swatch" style={{ background: c.hex }} />
          </button>
        ))}
        {accent && !colors.some((c) => c.hex === accent) && (
          <span className="team-accent on" title={accent}>
            <span className="swatch" style={{ background: accent }} />
          </span>
        )}
        {accent && <span className="muted">Replaced by each car's accent.</span>}
      </div>

      <div className="row" style={{ alignItems: 'flex-start' }}>
        <span className="lbl">Cars</span>
        <div className="grow">
          <textarea className="roster-text" rows={5} spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} />
          <div className="row small" style={{ margin: '4px 0 0' }}>
            <span className="muted grow">Paste from a spreadsheet.</span>
            <button onClick={() => void openTable()}>Open CSV...</button>
            {fields.length > 0 && (
              <button
                onClick={() => {
                  // The file's fields as columns, keeping the values already typed under the same names.
                  const cols = starter().trim().split('\t')
                  if (accent && !cols.some((c) => ACCENT_KEYS.includes(fieldKey(c)))) cols.push('accent')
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
                  {r.map((c, j) =>
                    j === accentCol ? (
                      <td key={j} onClick={(e) => e.stopPropagation()}>
                        <input
                          type="color"
                          className="team-cell-color"
                          value={rowAccent(roster, i) || accent || '#ffffff'}
                          onChange={(e) => {
                            setText((t) => setCell(t, i, j, e.target.value))
                            setRow(i)
                          }}
                        />{' '}
                        <span className={c && !cellColor(c) ? 'warn-text' : 'muted'}>{c || (accent ? 'design color' : '')}</span>
                      </td>
                    ) : isFlagField(keys[j]) ? (
                      <td key={j} className={c && !flagCode(c, FLAG_CODES) ? 'warn-text' : ''} title={c && !flagCode(c, FLAG_CODES) ? 'No flag for this. Use a country code (FR, FRA) or name.' : undefined}>
                        {c}
                      </td>
                    ) : (
                      <td key={j}>{c}</td>
                    )
                  )}
                  <td className={outName(i) ? 'muted' : 'warn-text'}>{outName(i) || 'no ID'}</td>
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
        <span className="lbl">Share</span>
        <label>
          <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} />
          A share package (.zip) for each car
        </label>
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
