import { promises as fsp, existsSync } from 'fs'
import { join } from 'path'
import { execFile } from 'child_process'

// Live preview in iRacing: the paint (and spec map) are written into iRacing's paint folder as
// the livery changes, so iRacing's car viewer shows them. Kept free of Electron so it can be
// tested with node.

export interface LiveFile {
  name: string
  data: Uint8Array
}

export interface LiveWriteResult {
  written: string[]
  /** Files that were already there and were copied to the backup folder first. */
  backups: string[]
  error?: string
}

/** Folder (inside the car's paint folder) where the files found there before live preview are kept. */
export const BACKUP_FOLDER = 'Apex Livery Studio backup'

/** Places iRacing's paint folder usually is, best first. */
export function paintFolderCandidates(documents: string, home: string, env: Record<string, string | undefined> = {}): string[] {
  const docs = [documents]
  // OneDrive often moves Documents on Windows; the app's documents path follows that, but an
  // older iRacing install can still be in the other one.
  for (const od of [env.OneDrive, env.OneDriveConsumer, env.OneDriveCommercial]) if (od) docs.push(join(od, 'Documents'))
  docs.push(join(home, 'Documents'))
  const out: string[] = []
  for (const d of docs) {
    const p = join(d, 'iRacing', 'paint')
    if (!out.includes(p)) out.push(p)
  }
  return out
}

export function findPaintFolder(candidates: string[], exists: (p: string) => boolean = existsSync): string | null {
  return candidates.find((p) => exists(p)) ?? null
}

/** A file name with the time in it, for a backup copy: car_123.tga becomes car_123 2026-12-18 0923.tga. */
export function backupName(name: string, when: Date): string {
  const dot = name.lastIndexOf('.')
  const base = dot > 0 ? name.slice(0, dot) : name
  const ext = dot > 0 ? name.slice(dot) : ''
  const p = (n: number): string => String(n).padStart(2, '0')
  const stamp = `${when.getFullYear()}-${p(when.getMonth() + 1)}-${p(when.getDate())} ${p(when.getHours())}${p(when.getMinutes())}${p(when.getSeconds())}`
  return `${base} ${stamp}${ext}`
}

/** Only plain iRacing paint file names are written: no folders, no other extensions. */
export function isPaintFileName(name: string): boolean {
  return /^(car|car_num|car_team|car_spec|car_spec_team|helmet|suit)_\d+\.tga$/.test(name)
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/**
 * Writes the file next to its final name and renames it over the old one, so iRacing never reads
 * half a file. Windows can refuse the rename for a moment while iRacing has the file open; it is
 * tried again, then written in place.
 */
export async function writeAtomic(path: string, data: Uint8Array): Promise<void> {
  const tmp = `${path}.apex-tmp`
  await fsp.writeFile(tmp, data)
  for (let i = 0; i < 5; i++) {
    try {
      await fsp.rename(tmp, path)
      return
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      if (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES') break
      await sleep(80 * (i + 1))
    }
  }
  try {
    await fsp.writeFile(path, data)
  } finally {
    await fsp.rm(tmp, { force: true })
  }
}

/**
 * Keeps the first backup of each file per run of the app: the first live write of a file copies
 * what was there (a Trading Paints paint, an earlier export) into the backup folder.
 */
export class LivePaintWriter {
  private backedUp = new Set<string>()
  private now: () => Date

  constructor(now: () => Date = () => new Date()) {
    this.now = now
  }

  async write(folder: string, files: LiveFile[]): Promise<LiveWriteResult> {
    const result: LiveWriteResult = { written: [], backups: [] }
    try {
      for (const f of files) if (!isPaintFileName(f.name)) throw new Error(`Not an iRacing paint file name: ${f.name}`)
      await fsp.mkdir(folder, { recursive: true })
      for (const f of files) {
        const path = join(folder, f.name)
        if (!this.backedUp.has(path)) {
          if (existsSync(path)) {
            const dir = join(folder, BACKUP_FOLDER)
            await fsp.mkdir(dir, { recursive: true })
            await fsp.copyFile(path, join(dir, backupName(f.name, this.now())))
            result.backups.push(f.name)
          }
          this.backedUp.add(path)
        }
        await writeAtomic(path, f.data)
        result.written.push(f.name)
      }
    } catch (err) {
      result.error = err instanceof Error ? err.message : String(err)
    }
    return result
  }
}

/** True when a `tasklist /fo csv /nh` listing has a Trading Paints program in it. */
export function listsTradingPaints(tasklist: string): boolean {
  return tasklist.split(/\r?\n/).some((line) => /^"?trading\s*paints/i.test(line.trim()))
}

/** Whether the Trading Paints downloader is running (Windows only; elsewhere it can't be). */
export function tradingPaintsRunning(platform: NodeJS.Platform = process.platform): Promise<boolean> {
  if (platform !== 'win32') return Promise.resolve(false)
  return new Promise((resolve) => {
    execFile('tasklist', ['/fo', 'csv', '/nh'], { windowsHide: true, timeout: 5000 }, (err, stdout) => {
      resolve(!err && listsTradingPaints(String(stdout)))
    })
  })
}
