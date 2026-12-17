import { watch, FSWatcher } from 'chokidar'

/** Watches the file a livery is being followed from (and its region sibling) for saves. */
export class FileWatcher {
  private watcher: FSWatcher | null = null
  private timer: NodeJS.Timeout | null = null
  private pending = new Set<string>()

  watch(paths: string | string[], onChange: (paths: string[]) => void): void {
    this.stop()
    this.watcher = watch(paths, {
      ignoreInitial: true,
      awaitWriteFinish: { stabilityThreshold: 700, pollInterval: 100 },
      atomic: true
    })
    const fire = (p: string): void => {
      this.pending.add(p)
      if (this.timer) clearTimeout(this.timer)
      this.timer = setTimeout(() => {
        const list = [...this.pending]
        this.pending.clear()
        onChange(list)
      }, 250)
    }
    this.watcher.on('change', fire)
    this.watcher.on('add', fire)
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.pending.clear()
    this.watcher?.close()
    this.watcher = null
  }
}
