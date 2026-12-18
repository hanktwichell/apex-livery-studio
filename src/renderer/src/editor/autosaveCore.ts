// Autosave bookkeeping with no imports, so the tests can run it in Node.
//
// Every open file is copied as a PSD to the app's Autosave folder a short while after it changes.
// The folder keeps the last MAX_AUTOSAVES files (one copy per file, the newest wins) and an index.
// A session file says whether the app was closed normally: the app marks it open when it starts
// and the main process marks it closed when the window closes. When the app starts and the last
// session was never closed, its files that had unsaved changes are offered back.

export const MAX_AUTOSAVES = 12
export const INDEX_FILE = 'autosave.json'
export const SESSION_FILE = 'session.json'
/** Minutes between copies of a file that keeps changing. 0 turns autosave off. */
export const DEFAULT_AUTOSAVE_MINUTES = 1
/** Copies wait for a pause in the work this long, so a copy never lands mid-stroke. */
export const IDLE_MS = 2500

export interface AutosaveEntry {
  /** Stable per file: one copy per key. */
  key: string
  /** The file's name, as the title bar shows it. */
  name: string
  /** Where the file was saved, if it was. */
  path: string | null
  game: string
  /** ISO time of the copy. */
  date: string
  /** The copy's file name in the Autosave folder. */
  file: string
  /** The app session that made the copy. */
  session: string
  /** The copy holds changes that were not saved to the file. */
  unsaved: boolean
  width: number
  height: number
}

export interface AutosaveIndex {
  app: 'lmu-paint-booth'
  v: 1
  entries: AutosaveEntry[]
}

export interface SessionMark {
  id: string
  /** False while the app runs; true once its window closed normally. */
  clean: boolean
  started: string
}

function isEntry(e: unknown): e is AutosaveEntry {
  const x = e as AutosaveEntry
  return (
    !!x &&
    typeof x.key === 'string' &&
    typeof x.name === 'string' &&
    typeof x.file === 'string' &&
    typeof x.date === 'string' &&
    typeof x.session === 'string' &&
    !/[\\/]/.test(x.file)
  )
}

/** The index file's entries, newest first. Anything unreadable counts as empty. */
export function parseIndex(text: string): AutosaveEntry[] {
  try {
    const j = JSON.parse(text) as Partial<AutosaveIndex>
    if (j?.app !== 'lmu-paint-booth' || !Array.isArray(j.entries)) return []
    return sortNewest(j.entries.filter(isEntry).map((e) => ({ ...e, unsaved: !!e.unsaved, path: e.path ?? null })))
  } catch {
    return []
  }
}

export function indexText(entries: AutosaveEntry[]): string {
  const idx: AutosaveIndex = { app: 'lmu-paint-booth', v: 1, entries }
  return JSON.stringify(idx, null, 1)
}

export function parseSession(text: string | null): SessionMark | null {
  if (!text) return null
  try {
    const j = JSON.parse(text) as SessionMark
    return j && typeof j.id === 'string' ? { id: j.id, clean: !!j.clean, started: String(j.started ?? '') } : null
  } catch {
    return null
  }
}

function sortNewest(entries: AutosaveEntry[]): AutosaveEntry[] {
  return [...entries].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
}

/**
 * Adds or replaces the entry for its key and keeps the newest `max`.
 * `dropped` lists entries pushed out, whose copies should be deleted.
 */
export function upsertEntry(entries: AutosaveEntry[], entry: AutosaveEntry, max = MAX_AUTOSAVES): { entries: AutosaveEntry[]; dropped: AutosaveEntry[] } {
  const others = entries.filter((e) => e.key !== entry.key)
  const all = sortNewest([entry, ...others])
  const kept = all.slice(0, Math.max(1, max))
  const dropped = all.slice(kept.length)
  // A file name another kept entry still uses is not deleted.
  const used = new Set(kept.map((e) => e.file))
  return { entries: kept, dropped: dropped.filter((e) => !used.has(e.file)) }
}

/** The file was saved (or its changes thrown away on purpose): its copy is no longer a lost change. */
export function markSettled(entries: AutosaveEntry[], key: string): AutosaveEntry[] {
  return entries.map((e) => (e.key === key && e.unsaved ? { ...e, unsaved: false } : e))
}

/** What to offer back when the app starts: the last session's unsaved files, if it never closed. */
export function lostEntries(entries: AutosaveEntry[], last: SessionMark | null): AutosaveEntry[] {
  if (!last || last.clean) return []
  return sortNewest(entries.filter((e) => e.unsaved && e.session === last.id))
}

/** A copy's file name: the key with only safe characters. */
export function copyFileName(key: string): string {
  const s = key.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
  return `${s || 'file'}.psd`
}

/** A key for a file: random, short, safe in a file name. */
export function newKey(rand: () => number = Math.random): string {
  const t = Date.now().toString(36)
  let r = ''
  for (let i = 0; i < 6; i++) r += Math.floor(rand() * 36).toString(36)
  return `${t}-${r}`
}

export interface AutosaveClock {
  /** The document has changes not yet saved to its file. */
  dirty: boolean
  /** The document's change counter now, and when it was last copied. */
  version: number
  copiedVersion: number
  /** ms times: now, the last change, the last copy of this file (0 if none). */
  now: number
  lastChange: number
  lastCopy: number
  minutes: number
  /** The user is in the middle of something: a stroke, a transform, a dialog, a busy task. */
  busy: boolean
}

/** Whether to copy the file now. */
export function shouldAutosave(c: AutosaveClock): boolean {
  if (!c.dirty || c.busy || !(c.minutes > 0)) return false
  if (c.version === c.copiedVersion) return false
  if (c.now - c.lastChange < IDLE_MS) return false
  return c.now - c.lastCopy >= c.minutes * 60_000
}

/** "3 minutes ago", "yesterday at 14:05": when a copy was made, for the list. */
export function ageText(date: string, now: Date): string {
  const d = new Date(date)
  const ms = now.getTime() - d.getTime()
  if (!Number.isFinite(ms)) return ''
  const min = Math.round(ms / 60_000)
  if (min < 1) return 'just now'
  if (min < 60) return `${min} minute${min === 1 ? '' : 's'} ago`
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  const day = (x: Date): number => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const days = Math.round((day(now) - day(d)) / 86_400_000)
  if (days === 0) return `today at ${hh}:${mm}`
  if (days === 1) return `yesterday at ${hh}:${mm}`
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${hh}:${mm}`
}
