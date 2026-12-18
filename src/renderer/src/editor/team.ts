import type { Roster } from './roster'

// Team Set's team: drivers (name, number, flag) and, for endurance racing, lineups of up to six
// drivers in one car. Each driver (or each lineup) is a profile: the editor shows one at a time and
// exports one set of files for each. The profiles become rows of a roster table, so the design's
// fields ({number}, {driver 1}, {flag 1}, {team}) take their values. No DOM, unit tested.

export const MAX_LINEUP = 6

export interface TeamDriver {
  id: string
  name: string
  /** The car number this driver races when each driver has a car. */
  number: string
  /** A country code or name (FR, FRA, France), or img:<key> for a flag the user loaded. */
  flag: string
  /** iRacing customer ID, for the file names iRacing reads. */
  iracingId?: string
  /** Replaces the design's accent color for this driver's car. */
  accent?: string
}

export interface TeamLineup {
  id: string
  /** The car's number. */
  number: string
  /** The lineup's name ("Le Mans", "Sprint"): shown in the list and added to its file names. */
  name: string
  /** Driver ids, at most MAX_LINEUP. */
  drivers: string[]
  iracingId?: string
  accent?: string
}

export type TeamMode = 'drivers' | 'lineups'

export interface Team {
  name: string
  /** One car per driver, or endurance lineups. */
  mode: TeamMode
  drivers: TeamDriver[]
  lineups: TeamLineup[]
  /** Flags the user loaded from files, as data URLs, by key. */
  flagImages: Record<string, string>
  /** The design color each profile's accent replaces. */
  accent?: string
}

export interface Profile {
  id: string
  label: string
}

export function newTeamId(prefix: string): string {
  return `${prefix}${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`
}

export function emptyTeam(name = ''): Team {
  return { name, mode: 'drivers', drivers: [], lineups: [], flagImages: {} }
}

/** A team read from saved data, with anything missing or broken filled in. */
export function cleanTeam(t: unknown): Team | undefined {
  if (!t || typeof t !== 'object') return undefined
  const o = t as Partial<Team>
  const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')
  const drivers = (Array.isArray(o.drivers) ? o.drivers : [])
    .filter((d) => d && typeof d === 'object')
    .map((d) => ({ id: str(d.id) || newTeamId('d'), name: str(d.name), number: str(d.number), flag: str(d.flag), ...(d.iracingId ? { iracingId: str(d.iracingId) } : {}), ...(d.accent ? { accent: str(d.accent) } : {}) }))
  const ids = new Set(drivers.map((d) => d.id))
  const lineups = (Array.isArray(o.lineups) ? o.lineups : [])
    .filter((l) => l && typeof l === 'object')
    .map((l) => ({
      id: str(l.id) || newTeamId('l'),
      number: str(l.number),
      name: str(l.name),
      drivers: (Array.isArray(l.drivers) ? l.drivers.map(str) : []).filter((id) => ids.has(id)).slice(0, MAX_LINEUP),
      ...(l.iracingId ? { iracingId: str(l.iracingId) } : {}),
      ...(l.accent ? { accent: str(l.accent) } : {})
    }))
  const flagImages: Record<string, string> = {}
  if (o.flagImages && typeof o.flagImages === 'object') for (const [k, v] of Object.entries(o.flagImages)) if (typeof v === 'string' && v.startsWith('data:image/')) flagImages[k] = v
  return { name: str(o.name), mode: o.mode === 'lineups' ? 'lineups' : 'drivers', drivers, lineups, flagImages, ...(o.accent ? { accent: str(o.accent) } : {}) }
}

/** The profiles of the team's mode, in order: each driver, or each lineup. */
export function teamProfiles(t: Team): Profile[] {
  if (t.mode === 'lineups') {
    const byId = new Map(t.drivers.map((d) => [d.id, d]))
    return t.lineups.map((l, i) => {
      const names = l.drivers.map((id) => byId.get(id)?.name ?? '').filter(Boolean)
      const num = l.number.trim()
      const tag = l.name.trim()
      return { id: l.id, label: [tag, num ? `#${num.replace(/^#/, '')}` : `Car ${i + 1}`, names.map(surname).join(' / ')].filter(Boolean).join(' ') }
    })
  }
  return t.drivers.map((d, i) => {
    const num = d.number.trim()
    return { id: d.id, label: [num && `#${num.replace(/^#/, '')}`, d.name.trim() || `Driver ${i + 1}`].filter(Boolean).join(' ') }
  })
}

/** The last word of a name, for short labels ("K. Estre" to "Estre"). */
function surname(n: string): string {
  const w = n.trim().split(/\s+/)
  return w[w.length - 1] ?? ''
}

function cleanFile(s: string): string {
  return s.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_')
}

/**
 * The team as a roster table: one row per profile, columns number, driver 1 to 6, flag 1 to 6,
 * team, accent, file and id, so the design's fields and the export work as for any table.
 */
export function teamRoster(t: Team, base: string): Roster {
  const columns = ['number', ...Array.from({ length: MAX_LINEUP }, (_, i) => i + 1).flatMap((n) => [`driver ${n}`, `flag ${n}`]), 'team', 'accent', 'file', 'id']
  const byId = new Map(t.drivers.map((d) => [d.id, d]))
  const stem = cleanFile(t.name) || base
  // A file name: the team, the number, then the lineup's (or driver's) name, so each version of
  // the livery is told apart.
  const row = (number: string, drivers: (TeamDriver | undefined)[], team: string, accent: string, id: string, fallback: string, tag: string): string[] => {
    const slots = Array.from({ length: MAX_LINEUP }, (_, i) => i).flatMap((i) => [drivers[i]?.name ?? '', drivers[i]?.flag ?? ''])
    const num = number.trim().replace(/^#/, '')
    const file = [stem, cleanFile(num) || fallback, cleanFile(tag)].filter(Boolean).join('_')
    return [num, ...slots, team, accent, file, id]
  }
  const rows =
    t.mode === 'lineups'
      ? t.lineups.map((l, i) => row(l.number, l.drivers.map((id) => byId.get(id)), t.name, l.accent ?? '', l.iracingId ?? '', String(i + 1), l.name))
      : t.drivers.map((d, i) => row(d.number, [d], t.name, d.accent ?? '', d.iracingId ?? '', String(i + 1), d.name))
  // Two profiles with the same number get their own file names.
  const seen = new Map<string, number>()
  for (const r of rows) {
    const f = r[columns.indexOf('file')]
    const n = (seen.get(f) ?? 0) + 1
    seen.set(f, n)
    if (n > 1) r[columns.indexOf('file')] = `${f}_${n}`
  }
  return { columns, rows, ...(t.accent ? { accent: t.accent } : {}) }
}

/** A team from an older Team Set table: lineups when a row names more than one driver. */
export function teamFromRoster(r: Roster, key: (c: string) => string): Team {
  const t = emptyTeam()
  const col = (re: RegExp): number => r.columns.findIndex((c) => re.test(key(c)))
  const num = col(/^(number|no|num|car_number|car_no|car)$/)
  const team = col(/^team(_name)?$/)
  const accent = col(/^(accent|accent_color|team_color)$/)
  const id = col(/^(id|iracing_id|customer_id|member_id|team_id|cust_id)$/)
  const slots = Array.from({ length: MAX_LINEUP }, (_, i) => i + 1).map((n) => ({ name: col(new RegExp(`^(driver|name)_${n}$`)), flag: col(new RegExp(`^(flag|nationality|country)_${n}$`)) }))
  if (slots[0].name < 0) slots[0] = { name: col(/^(driver|name|driver_1)$/), flag: col(/^(flag|nationality|country)(_1)?$/) }
  const cell = (row: string[], i: number): string => (i >= 0 ? (row[i] ?? '').trim() : '')
  const multi = r.rows.some((row) => slots.filter((s) => cell(row, s.name)).length > 1)
  for (const row of r.rows) {
    if (!t.name && cell(row, team)) t.name = cell(row, team)
    const ids: string[] = []
    for (const s of slots) {
      const name = cell(row, s.name)
      if (!name) continue
      let d = multi ? t.drivers.find((x) => x.name === name) : undefined
      if (!d) {
        d = { id: newTeamId('d'), name, number: cell(row, num), flag: cell(row, s.flag), ...(cell(row, accent) && !multi ? { accent: cell(row, accent) } : {}), ...(cell(row, id) && !multi ? { iracingId: cell(row, id) } : {}) }
        t.drivers.push(d)
      }
      ids.push(d.id)
    }
    if (multi) t.lineups.push({ id: newTeamId('l'), number: cell(row, num), name: cell(row, team) === t.name ? '' : cell(row, team), drivers: ids.slice(0, MAX_LINEUP), ...(cell(row, accent) ? { accent: cell(row, accent) } : {}), ...(cell(row, id) ? { iracingId: cell(row, id) } : {}) })
  }
  if (multi) t.mode = 'lineups'
  if (r.accent) t.accent = r.accent
  return t
}
