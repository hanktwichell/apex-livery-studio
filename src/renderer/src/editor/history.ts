// Undo/redo. Each entry restores itself; pixel entries keep only the changed rectangle.

export interface HistoryEntry {
  label: string
  undo(): void
  redo(): void
  /** Approximate memory held, for trimming. */
  bytes: number
}

/** Undo steps are kept within this much memory (mostly GPU memory: they hold canvases). */
const BUDGET = 640 * 1024 * 1024
const MAX_ENTRIES = 80

export class History {
  private past: HistoryEntry[] = []
  private future: HistoryEntry[] = []
  onChange?: () => void

  push(entry: HistoryEntry): void {
    this.past.push(entry)
    this.future = []
    let total = this.past.reduce((n, e) => n + e.bytes, 0)
    while ((this.past.length > MAX_ENTRIES || total > BUDGET) && this.past.length > 1) {
      total -= this.past.shift()!.bytes
    }
    this.onChange?.()
  }

  /** Where the undo list ends now, for joinSince. */
  get mark(): number {
    return this.past.length
  }

  /** Makes the steps pushed since `mark` one step, so one Undo takes them all back. */
  joinSince(mark: number, label: string): void {
    if (mark < 0 || this.past.length - mark < 2) return
    const parts = this.past.splice(mark)
    this.past.push({
      label,
      bytes: parts.reduce((n, e) => n + e.bytes, 0),
      undo: () => {
        for (let i = parts.length - 1; i >= 0; i--) parts[i].undo()
      },
      redo: () => {
        for (const e of parts) e.redo()
      }
    })
    this.onChange?.()
  }

  undo(): HistoryEntry | null {
    const e = this.past.pop()
    if (!e) return null
    e.undo()
    this.future.push(e)
    this.onChange?.()
    return e
  }

  redo(): HistoryEntry | null {
    const e = this.future.pop()
    if (!e) return null
    e.redo()
    this.past.push(e)
    this.onChange?.()
    return e
  }

  clear(): void {
    this.past = []
    this.future = []
    this.onChange?.()
  }

  get canUndo(): boolean {
    return this.past.length > 0
  }

  get canRedo(): boolean {
    return this.future.length > 0
  }

  /** The step Undo would take back. */
  get top(): HistoryEntry | null {
    return this.past[this.past.length - 1] ?? null
  }

  get undoLabel(): string | null {
    return this.past[this.past.length - 1]?.label ?? null
  }

  get redoLabel(): string | null {
    return this.future[this.future.length - 1]?.label ?? null
  }

  get entries(): string[] {
    return this.past.map((e) => e.label)
  }

  /** Steps that can be redone, next first. */
  get futureEntries(): string[] {
    return [...this.future].reverse().map((e) => e.label)
  }

  /** Undoes or redoes until `count` steps are done (the History panel's click). */
  goto(count: number): void {
    const cb = this.onChange
    this.onChange = undefined
    try {
      while (this.past.length > count && this.past.length) this.undo()
      while (this.past.length < count && this.future.length) this.redo()
    } finally {
      this.onChange = cb
    }
    this.onChange?.()
  }
}
