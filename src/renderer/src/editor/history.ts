// Undo/redo. Each entry restores itself; pixel entries keep only the changed rectangle.

export interface HistoryEntry {
  label: string
  undo(): void
  redo(): void
  /** Approximate memory held, for trimming. */
  bytes: number
}

const BUDGET = 1.6 * 1024 * 1024 * 1024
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

  get undoLabel(): string | null {
    return this.past[this.past.length - 1]?.label ?? null
  }

  get redoLabel(): string | null {
    return this.future[this.future.length - 1]?.label ?? null
  }

  get entries(): string[] {
    return this.past.map((e) => e.label)
  }
}
