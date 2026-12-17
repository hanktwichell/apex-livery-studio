import type { LiveryDocument } from '../doc/document'
import type { GroupLayer, Layer, LayerSource, PixelLayer, TextData } from '../doc/types'
import type { IracingExportSettings } from '../../../shared/ipc'
import { setLayerText } from './text'

// One design, many cars. Text layers hold fields such as {number} or {name}; a group named
// {sponsor} shows only its layer named after the row's sponsor. Each row of the table is a car.

export interface Roster {
  columns: string[]
  rows: string[][]
}

/** A field name as matched: lower case, anything but letters and digits as one underscore. */
export function fieldKey(s: string): string {
  return s
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
}

const TOKEN = /\{([^{}]{1,40})\}/g
const SWITCH = /^\s*\{([^{}]{1,40})\}\s*$/

/** The columns that name the files: LMU's file name, iRacing's customer or team ID. */
export const FILE_KEYS = ['file', 'file_name', 'filename', 'livery']
export const ID_KEYS = ['id', 'iracing_id', 'customer_id', 'member_id', 'team_id', 'cust_id']

export interface RosterExport {
  target: 'lmu' | 'iracing' | 'png'
  /** LMU's livery folder, iRacing's paint folder, or any folder for PNGs. */
  folder: string
  size: number
  snap: boolean
  iracing?: IracingExportSettings
  /** One image of every car from the 3/4 front. */
  sheet: boolean
}

export interface RosterResult {
  written: string[]
  skipped: number[]
  folder: string
  sheet: string | null
}

export interface RosterFields {
  /** Field keys in the order first met, top of the layer stack first. */
  fields: string[]
  texts: PixelLayer[]
  switches: GroupLayer[]
}

export function rosterFields(doc: LiveryDocument): RosterFields {
  const fields: string[] = []
  const add = (k: string): void => {
    if (k && !fields.includes(k)) fields.push(k)
  }
  const texts: PixelLayer[] = []
  const switches: GroupLayer[] = []
  for (const { layer } of doc.walk()) {
    if (layer.kind === 'pixel' && layer.textData && !layer.source?.placed) {
      const keys = [...layer.textData.text.matchAll(TOKEN)].map((m) => fieldKey(m[1]))
      if (keys.length) {
        texts.push(layer)
        keys.forEach(add)
      }
    } else if (layer.kind === 'group' && !layer.role) {
      const m = layer.name.match(SWITCH)
      if (m) {
        switches.push(layer)
        add(fieldKey(m[1]))
      }
    }
  }
  return { fields, texts, switches }
}

/** A table pasted from a spreadsheet (tabs) or read from a CSV file (commas or semicolons), first line the headings. */
export function parseRoster(text: string): Roster {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const first = lines.find((l) => l.trim()) ?? ''
  const sep = first.includes('\t') ? '\t' : first.includes(';') && !first.includes(',') ? ';' : ','
  const rows: string[][] = []
  // Quoted cells may hold the separator, doubled quotes and line breaks.
  let row: string[] = []
  let cell = ''
  let quoted = false
  const src = lines.join('\n')
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        cell += '"'
        i++
      } else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"' && !cell.trim()) {
      cell = ''
      quoted = true
    } else if (ch === sep) {
      row.push(cell.trim())
      cell = ''
    } else if (ch === '\n') {
      row.push(cell.trim())
      rows.push(row)
      row = []
      cell = ''
    } else cell += ch
  }
  row.push(cell.trim())
  rows.push(row)
  const kept = rows.filter((r) => r.some((c) => c !== ''))
  const columns = (kept.shift() ?? []).map((c, i) => c || `column ${i + 1}`)
  return { columns, rows: kept.map((r) => columns.map((_, i) => r[i] ?? '')) }
}

/** Tab-separated, as a spreadsheet pastes it. */
export function rosterText(r: Roster): string {
  const cell = (s: string): string => (/[\t\n"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)
  return [r.columns, ...r.rows].map((row) => row.map(cell).join('\t')).join('\n')
}

export function rowValues(r: Roster, i: number): Record<string, string> {
  const out: Record<string, string> = {}
  r.columns.forEach((c, j) => {
    const k = fieldKey(c)
    if (k && !(k in out)) out[k] = r.rows[i]?.[j] ?? ''
  })
  return out
}

export function fillTokens(text: string, values: Record<string, string>): string {
  return text.replace(TOKEN, (all, name: string) => {
    const k = fieldKey(name)
    return k in values ? values[k] : all
  })
}

export function pick(values: Record<string, string>, keys: string[]): string {
  for (const k of keys) if (values[k]?.trim()) return values[k].trim()
  return ''
}

/** A short name for a row: its number and name, or its first two cells. */
export function rowLabel(r: Roster, i: number): string {
  const v = rowValues(r, i)
  const num = v.number ?? v.no ?? v.car ?? v.car_number ?? ''
  const name = v.name ?? v.driver ?? v.team ?? ''
  const s = [num && `#${num.replace(/^#/, '')}`, name].filter(Boolean).join(' ')
  return s || (r.rows[i] ?? []).slice(0, 2).filter(Boolean).join(' ') || `Row ${i + 1}`
}

function safeName(s: string): string {
  return s.replace(/[^\w\- ]+/g, '').trim()
}

/**
 * The file name for a row in LMU: its file column, else the design's name with the number,
 * else with the row's position.
 */
export function lmuRowName(r: Roster, i: number, base: string): string {
  const v = rowValues(r, i)
  const file = safeName(fillTokens(pick(v, FILE_KEYS), v))
  if (file) return file
  const num = safeName(v.number ?? v.no ?? v.car_number ?? '')
  return `${base}_${num || i + 1}`
}

/** A row's iRacing customer or team ID, or '' when it has none. */
export function iracingRowId(r: Roster, i: number): string {
  const id = pick(rowValues(r, i), ID_KEYS).replace(/\s+/g, '')
  return /^\d+$/.test(id) ? id : ''
}

type Saved =
  | { kind: 'text'; layer: PixelLayer; canvas: HTMLCanvasElement; x: number; y: number; textData: TextData; source: LayerSource | undefined }
  | { kind: 'show'; layer: Layer; visible: boolean }

/**
 * Puts a row's values into the design: text fields filled, switch groups set. Returns what puts
 * the design back. Nothing goes into the history and the file isn't marked as changed.
 */
export function applyRosterRow(doc: LiveryDocument, r: Roster, i: number): () => void {
  const values = rowValues(r, i)
  const { texts, switches } = rosterFields(doc)
  const saved: Saved[] = []
  const dirty = doc.dirty
  for (const layer of texts) {
    const t = layer.textData!
    const text = fillTokens(t.text, values)
    if (text === t.text) continue
    saved.push({ kind: 'text', layer, canvas: layer.canvas, x: layer.x, y: layer.y, textData: t, source: layer.source })
    setLayerText(layer, { ...t, text }, doc)
    doc.changed('pixels', layer, false)
  }
  for (const g of switches) {
    const k = fieldKey(g.name.match(SWITCH)![1])
    if (!(k in values)) continue
    const want = fieldKey(values[k])
    for (const c of g.children) {
      const show = !!want && fieldKey(c.name) === want
      if (c.visible === show) continue
      saved.push({ kind: 'show', layer: c, visible: c.visible })
      c.visible = show
      doc.changed('props', c, false)
    }
  }
  doc.dirty = dirty
  return () => {
    const was = doc.dirty
    for (const s of saved.reverse()) {
      if (s.kind === 'text') {
        s.layer.canvas = s.canvas
        s.layer.x = s.x
        s.layer.y = s.y
        s.layer.textData = s.textData
        s.layer.source = s.source
        doc.changed('pixels', s.layer, false)
      } else {
        s.layer.visible = s.visible
        doc.changed('props', s.layer, false)
      }
    }
    doc.dirty = was
  }
}
