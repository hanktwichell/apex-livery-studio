import type { LiveryDocument } from '../doc/document'
import { joinPath } from '../io/files'
import {
  SESSION_FILE,
  INDEX_FILE,
  copyFileName,
  indexText,
  lostEntries,
  markSettled,
  newKey,
  parseIndex,
  parseSession,
  shouldAutosave,
  upsertEntry,
  type AutosaveEntry,
  type SessionMark
} from './autosaveCore'

export { ageText, DEFAULT_AUTOSAVE_MINUTES, MAX_AUTOSAVES, type AutosaveEntry } from './autosaveCore'

// Copies open files to the app's Autosave folder and offers them back after a crash.
// The bookkeeping is in autosaveCore.ts; this file reads and writes the folder.

const enc = new TextEncoder()
const dec = new TextDecoder()

export class Autosaver {
  folder: string | null = null
  entries: AutosaveEntry[] = []
  private session: SessionMark = { id: newKey(), clean: false, started: new Date().toISOString() }
  private keys = new WeakMap<LiveryDocument, string>()
  private copied = new WeakMap<LiveryDocument, { version: number; at: number }>()
  private lastChange = 0
  private writing = false

  /** Sets up the folder and marks this session open. Returns the files the last session lost. */
  async start(): Promise<AutosaveEntry[]> {
    const info = await window.api.appInfo()
    this.folder = joinPath(info.userData, 'Autosave')
    const last = parseSession(await this.readText(SESSION_FILE))
    this.entries = parseIndex((await this.readText(INDEX_FILE)) ?? '')
    const lost = lostEntries(this.entries, last)
    await this.writeText(SESSION_FILE, JSON.stringify(this.session))
    // Only copies that are still there.
    const out: AutosaveEntry[] = []
    for (const e of lost) if (await window.api.exists(joinPath(this.folder, e.file))) out.push(e)
    return out
  }

  keyOf(doc: LiveryDocument): string {
    let k = this.keys.get(doc)
    if (!k) {
      k = newKey()
      this.keys.set(doc, k)
    }
    return k
  }

  /** A file restored from a copy keeps writing to that copy. */
  adopt(doc: LiveryDocument, key: string): void {
    this.keys.set(doc, key)
    this.copied.set(doc, { version: doc.version, at: Date.now() })
  }

  noteChange(): void {
    this.lastChange = Date.now()
  }

  /** Copies the file if it changed and the user has paused. Call every few seconds. */
  async tick(doc: LiveryDocument | null, minutes: number, busy: boolean, psd: () => Uint8Array): Promise<void> {
    if (!doc || !this.folder || this.writing) return
    const c = this.copied.get(doc)
    const go = shouldAutosave({
      dirty: doc.dirty,
      busy,
      minutes,
      version: doc.version,
      copiedVersion: c?.version ?? -1,
      now: Date.now(),
      lastChange: this.lastChange,
      lastCopy: c?.at ?? 0
    })
    if (go) await this.copy(doc, psd)
  }

  async copy(doc: LiveryDocument, psd: () => Uint8Array): Promise<void> {
    const folder = this.folder
    if (!folder || this.writing) return
    this.writing = true
    try {
      const version = doc.version
      const key = this.keyOf(doc)
      const bytes = psd()
      const entry: AutosaveEntry = {
        key,
        name: doc.name,
        path: doc.path,
        game: doc.game,
        date: new Date().toISOString(),
        file: copyFileName(key),
        session: this.session.id,
        unsaved: doc.dirty,
        width: doc.width,
        height: doc.height
      }
      await window.api.writeFile(joinPath(folder, entry.file), bytes)
      // Saved while the copy was written: the copy is no longer a lost change.
      entry.unsaved = doc.dirty
      const r = upsertEntry(this.entries, entry)
      this.entries = r.entries
      await this.writeIndex()
      for (const d of r.dropped) await window.api.removeAutosave(d.file)
      this.copied.set(doc, { version, at: Date.now() })
    } catch (err) {
      console.error('Autosave failed', err)
    } finally {
      this.writing = false
    }
  }

  /** The file was saved, or its changes thrown away on purpose: no longer offered after a crash. */
  async settle(doc: LiveryDocument): Promise<void> {
    const key = this.keys.get(doc)
    if (!key || !this.entries.some((e) => e.key === key && e.unsaved)) return
    this.entries = markSettled(this.entries, key)
    this.copied.set(doc, { version: doc.version, at: Date.now() })
    await this.writeIndex()
  }

  async read(entry: AutosaveEntry): Promise<Uint8Array> {
    if (!this.folder) throw new Error('Autosave is not ready.')
    return (await window.api.readFile(joinPath(this.folder, entry.file))).data
  }

  async remove(entry: AutosaveEntry): Promise<void> {
    if (!this.folder) return
    this.entries = this.entries.filter((e) => e.key !== entry.key)
    await this.writeIndex()
    await window.api.removeAutosave(entry.file)
  }

  /** After the user said no to restoring: keep the copies in the list, but stop offering them. */
  async dismiss(entries: AutosaveEntry[]): Promise<void> {
    for (const e of entries) this.entries = markSettled(this.entries, e.key)
    await this.writeIndex()
  }

  private async writeIndex(): Promise<void> {
    await this.writeText(INDEX_FILE, indexText(this.entries))
  }

  private async readText(name: string): Promise<string | null> {
    if (!this.folder) return null
    const p = joinPath(this.folder, name)
    try {
      if (!(await window.api.exists(p))) return null
      return dec.decode((await window.api.readFile(p)).data)
    } catch {
      return null
    }
  }

  private async writeText(name: string, text: string): Promise<void> {
    if (!this.folder) return
    await window.api.writeFile(joinPath(this.folder, name), enc.encode(text))
  }
}
