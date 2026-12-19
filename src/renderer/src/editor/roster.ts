import type { LiveryDocument } from '../doc/document'
import type { GroupLayer, Layer, LayerSource, PixelLayer, TextData } from '../doc/types'
import type { IracingExportSettings } from '../../../shared/ipc'

// Team Set: one design, many cars. Text layers hold fields such as {number} or {driver 1}; a group
// named {sponsor} shows only its layer named after the row's sponsor; an accent column swaps one of
// the design's colors for the car's own. Each row of the table is a car.

export interface Roster {
  columns: string[]
  rows: string[][]
  /** The design color (#rrggbb) that each car's accent column replaces. */
  accent?: string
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
export const SWITCH = /^\s*\{([^{}]{1,40})\}\s*$/

/** The columns that name the files: LMU's file name, iRacing's customer or team ID. */
export const FILE_KEYS = ['file', 'file_name', 'filename', 'livery']
export const ID_KEYS = ['id', 'iracing_id', 'customer_id', 'member_id', 'team_id', 'cust_id']
/** The column with each car's accent color. */
export const ACCENT_KEYS = ['accent', 'accent_color', 'team_color']

/** A color typed in a cell as #rrggbb, rrggbb or #rgb, lower case; '' when it is none of those. */
export function cellColor(s: string): string {
  const m = s.trim().match(/^#?([0-9a-f]{6}|[0-9a-f]{3})$/i)
  if (!m) return ''
  const h = m[1].toLowerCase()
  return '#' + (h.length === 3 ? [...h].map((c) => c + c).join('') : h)
}

/** A row's accent color, or '' when it has none. */
export function rowAccent(r: Roster, i: number): string {
  return cellColor(pick(rowValues(r, i), ACCENT_KEYS))
}

/** The column index for a field, or -1. */
export function columnOf(r: Roster, keys: string[]): number {
  return r.columns.findIndex((c) => keys.includes(fieldKey(c)))
}

export interface RosterExport {
  target: 'lmu' | 'iracing' | 'acc' | 'png'
  /** LMU's livery folder, iRacing's paint folder, ACC's Customs\\Liveries folder, or any folder for PNGs. */
  folder: string
  size: number
  snap: boolean
  iracing?: IracingExportSettings
  /** One image of every car from the 3/4 front. */
  sheet: boolean
  /** Also a share package (.zip) for each car, in this folder. */
  share?: { folder: string; designer: string; renders: boolean }
}

export interface RosterResult {
  written: string[]
  skipped: number[]
  folder: string
  sheet: string | null
  /** The share packages written. */
  packages: string[]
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

/**
 * The text of a layer for one car. A line of fields that all come out empty is left out, so a name
 * board of {driver 1}, {driver 2} and {driver 3} has two lines for a car with two drivers.
 */
export function fillText(text: string, raw: Record<string, string>): string {
  // A flag field leaves a marker that the type draws as the flag.
  const values = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, isFlagField(k) ? flagMarker(v) : v]))
  // Spaces left by empty fields go ("{flag 1} {driver 1}   {flag 2} {driver 2}" with one driver).
  const fillLine = (line: string): string => {
    let empty = false
    const f = line.replace(TOKEN, (all, name: string) => {
      const k = fieldKey(name)
      if (!(k in values)) return all
      if (!values[k].trim()) empty = true
      return values[k]
    })
    return empty ? f.replace(/ {4,}/g, '   ').replace(/^ +| +$/g, '') : f
  }
  const lines = text.split('\n')
  if (lines.length < 2) return fillLine(text)
  const out: string[] = []
  for (const line of lines) {
    const filled = fillLine(line)
    const hadField = filled !== line || TOKEN.test(line)
    TOKEN.lastIndex = 0
    if (hadField && !filled.replace(/[\s/|,;:.-]+/g, '')) continue
    out.push(filled)
  }
  return out.join('\n') || ' '
}

export function pick(values: Record<string, string>, keys: string[]): string {
  for (const k of keys) if (values[k]?.trim()) return values[k].trim()
  return ''
}

/** A short name for a row: its number and name, or its first two cells. */
export function rowLabel(r: Roster, i: number): string {
  const v = rowValues(r, i)
  const num = v.number || v.no || v.car || v.car_number || ''
  const name = v.name || v.driver || v.driver_1 || v.drivers || v.team || ''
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

// ---------------------------------------------------------------- flags
// A driver's flag from what a cell says (FR, FRA, France, England), and the marker a flag field
// leaves in a text layer's text.

/** Around a flag's cell value in filled text: drawn as the flag, never as letters. */
export const FLAG_OPEN = '\uE000'
export const FLAG_CLOSE = '\uE001'
export const FLAG_MARK = /\uE000([^\uE000\uE001]*)\uE001/g

/** Field names read as a flag: flag, flag 1, nationality, country 2. */
export function isFlagField(key: string): boolean {
  return /^(flag|nationality|nation|country)(_\d+)?$/.test(key)
}

export function flagMarker(value: string): string {
  return value.trim() ? `${FLAG_OPEN}${value.trim()}${FLAG_CLOSE}` : ''
}

/** The text with its flag markers taken out (for type that can't show flags). */
export function stripFlags(text: string): string {
  return text.replace(FLAG_MARK, '').replace(/^ +| +$/gm, '')
}

/** A line split into its type and its flags, in order. */
export function flagSegments(line: string): { flag?: string; text?: string }[] {
  const out: { flag?: string; text?: string }[] = []
  let at = 0
  for (const m of line.matchAll(FLAG_MARK)) {
    if (m.index! > at) out.push({ text: line.slice(at, m.index) })
    out.push({ flag: m[1] })
    at = m.index! + m[0].length
  }
  if (at < line.length) out.push({ text: line.slice(at) })
  return out
}

// Three letter codes as race entry lists and FIA licences write them, where they differ from
// what the two letter code gives.
const ALPHA3: Record<string, string> = {
  GBR: 'gb', ENG: 'gb-eng', SCO: 'gb-sct', WAL: 'gb-wls', NIR: 'gb-nir', FRA: 'fr', DEU: 'de', GER: 'de', NED: 'nl', NLD: 'nl',
  BEL: 'be', ITA: 'it', ESP: 'es', POR: 'pt', PRT: 'pt', USA: 'us', JPN: 'jp', DEN: 'dk', DNK: 'dk', AUT: 'at', SUI: 'ch',
  CHE: 'ch', AUS: 'au', NZL: 'nz', BRA: 'br', ARG: 'ar', MEX: 'mx', CAN: 'ca', POL: 'pl', SWE: 'se', NOR: 'no', FIN: 'fi',
  MON: 'mc', MCO: 'mc', CHN: 'cn', IND: 'in', RSA: 'za', ZAF: 'za', IRL: 'ie', CZE: 'cz', HUN: 'hu', THA: 'th', MAS: 'my',
  MYS: 'my', INA: 'id', IDN: 'id', SGP: 'sg', HKG: 'hk', UAE: 'ae', ARE: 'ae', KSA: 'sa', SAU: 'sa', ISR: 'il', TUR: 'tr',
  RUS: 'ru', UKR: 'ua', EST: 'ee', LAT: 'lv', LVA: 'lv', LTU: 'lt', SVK: 'sk', SLO: 'si', SVN: 'si', CRO: 'hr', HRV: 'hr',
  SRB: 'rs', ROU: 'ro', BUL: 'bg', BGR: 'bg', GRE: 'gr', GRC: 'gr', CYP: 'cy', LUX: 'lu', AND: 'ad', LIE: 'li', ISL: 'is',
  CHI: 'cl', CHL: 'cl', COL: 'co', VEN: 've', URU: 'uy', URY: 'uy', PER: 'pe', KOR: 'kr', TPE: 'tw', TWN: 'tw', PHI: 'ph',
  PHL: 'ph', VIE: 'vn', VNM: 'vn', MAR: 'ma', EGY: 'eg', NGA: 'ng', KEN: 'ke', QAT: 'qa', BHR: 'bh', KUW: 'kw', KWT: 'kw'
}

const ALIASES: Record<string, string> = {
  uk: 'gb', 'great britain': 'gb', britain: 'gb', 'united kingdom': 'gb', england: 'gb-eng', scotland: 'gb-sct', wales: 'gb-wls',
  'northern ireland': 'gb-nir', usa: 'us', america: 'us', 'united states': 'us', holland: 'nl', 'the netherlands': 'nl',
  'south korea': 'kr', korea: 'kr', russia: 'ru', 'czech republic': 'cz', czechia: 'cz', uae: 'ae', eu: 'eu', europe: 'eu'
}

let names: Map<string, string> | null = null

/** Country names (in English) to codes, for the codes there are flags for. */
function nameMap(codes: readonly string[]): Map<string, string> {
  if (names) return names
  names = new Map()
  let dn: Intl.DisplayNames | null = null
  try {
    dn = new Intl.DisplayNames(['en'], { type: 'region' })
  } catch {
    dn = null
  }
  for (const c of codes) {
    if (c.length !== 2) continue
    const n = dn?.of(c.toUpperCase())
    if (n && n.toUpperCase() !== c.toUpperCase()) names.set(n.toLowerCase(), c)
  }
  return names
}

/** The flag's code (fr, gb-eng) for a cell, or '' when it names no flag in `codes`. */
export function flagCode(value: string, codes: readonly string[]): string {
  const v = value.trim()
  if (!v) return ''
  const low = v.toLowerCase()
  const has = (c: string): string => (codes.includes(c) ? c : '')
  if (codes.includes(low)) return low
  if (/^[a-z]{3}$/i.test(v) && ALPHA3[v.toUpperCase()]) return has(ALPHA3[v.toUpperCase()])
  if (ALIASES[low]) return has(ALIASES[low])
  return nameMap(codes).get(low) ?? ''
}
