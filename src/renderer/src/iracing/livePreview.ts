// Live preview in iRacing: where the files go, and when they are written. The writing itself is
// done by the editor (it has the composite) and the main process (it has the disk).

import type { IracingExportSettings } from '../../../shared/ipc'
import type { iracingFileNames } from './spec'

/** Wait this long after the last change before writing, so a brush stroke is written once. */
export const LIVE_DEBOUNCE_MS = 1200

export type LiveTarget =
  | { ok: true; folder: string; id: string; paint: string; spec: string | null; where: string }
  | { ok: false; reason: string }

function joinFolder(a: string, b: string): string {
  const sep = a.includes('\\') ? '\\' : '/'
  return a.replace(/[\\/]+$/, '') + sep + b
}

/** The folder and file names live preview writes to, or why it can't yet. */
export function liveTarget(
  s: IracingExportSettings,
  ids: { customer: string; team: string },
  paintFolder: string | null,
  fileNames: typeof iracingFileNames
): LiveTarget {
  const id = (s.kind === 'team' ? ids.team : ids.customer).trim()
  if (!/^\d+$/.test(id)) return { ok: false, reason: s.kind === 'team' ? 'Set your iRacing team ID first.' : 'Set your iRacing customer ID first.' }
  if (!paintFolder) return { ok: false, reason: "Choose iRacing's paint folder first." }
  const names = fileNames(s.kind, id)
  const car = s.carFolder.trim()
  if (names.inCarFolder && !car) return { ok: false, reason: "Choose the car's paint folder first." }
  if (names.inCarFolder && /[\\/]|^\.\.?$/.test(car)) return { ok: false, reason: 'The car folder is one folder name, such as porsche992cup.' }
  return {
    ok: true,
    folder: names.inCarFolder ? joinFolder(paintFolder, car) : paintFolder,
    id,
    paint: names.paint,
    spec: s.spec ? names.spec : null,
    where: names.inCarFolder ? `paint\\${car}` : 'paint'
  }
}

export interface LiveTimers {
  set: (fn: () => void, ms: number) => unknown
  clear: (handle: unknown) => void
}

const realTimers: LiveTimers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>)
}

/**
 * Calls `write` once changes have settled for `delay` ms. A change made while a write is running
 * is written after it, never at the same time, and a state already written is not written again.
 */
export class LiveScheduler {
  private timer: unknown = null
  private writing = false
  private again = false
  private lastKey: string | null = null
  private write: () => Promise<void>
  private currentKey: () => string
  private delay: number
  private timers: LiveTimers

  constructor(write: () => Promise<void>, currentKey: () => string, delay = LIVE_DEBOUNCE_MS, timers: LiveTimers = realTimers) {
    this.write = write
    this.currentKey = currentKey
    this.delay = delay
    this.timers = timers
  }

  /** Something changed. */
  poke(): void {
    if (this.timer !== null) this.timers.clear(this.timer)
    this.timer = this.timers.set(() => {
      this.timer = null
      void this.flush()
    }, this.delay)
  }

  /** Writes now if the state hasn't been written yet. */
  async flush(force = false): Promise<void> {
    if (this.writing) {
      this.again = true
      return
    }
    const key = this.currentKey()
    if (!force && key === this.lastKey) return
    this.writing = true
    try {
      await this.write()
      this.lastKey = key
    } finally {
      this.writing = false
    }
    if (this.again) {
      this.again = false
      await this.flush()
    }
  }

  stop(): void {
    if (this.timer !== null) this.timers.clear(this.timer)
    this.timer = null
    this.again = false
    this.lastKey = null
  }

  get busy(): boolean {
    return this.writing
  }
}
