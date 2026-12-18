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
export const BACKUP_FOLDER = 'Liveryhaus backup'
// Where backups went before the app was renamed. Restore still looks there.
const LEGACY_BACKUP_FOLDERS = ['Apex Livery Studio backup']

function findBackup(folder: string, name: string): string | undefined {
  return [BACKUP_FOLDER, ...LEGACY_BACKUP_FOLDERS].map((d) => join(folder, d, name)).find((p) => existsSync(p))
}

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
  const tmp = `${path}.liveryhaus-tmp`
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
 * Writes live preview files. The first time a file is replaced, what was there (a Trading Paints
 * paint, an earlier export) is copied to the backup folder; a backup already there is the
 * original and is never overwritten, until it is restored. It also remembers what it wrote, so a
 * file replaced by something else (the Trading Paints downloader) can be noticed and put back.
 */
export class LivePaintWriter {
  private wrote = new Map<string, { size: number; mtimeMs: number }>()

  async write(folder: string, files: LiveFile[]): Promise<LiveWriteResult> {
    const result: LiveWriteResult = { written: [], backups: [] }
    try {
      for (const f of files) if (!isPaintFileName(f.name)) throw new Error(`Not an iRacing paint file name: ${f.name}`)
      await fsp.mkdir(folder, { recursive: true })
      for (const f of files) {
        const path = join(folder, f.name)
        const backup = join(folder, BACKUP_FOLDER, f.name)
        if (!this.wrote.has(path) && existsSync(path) && !findBackup(folder, f.name)) {
          await fsp.mkdir(join(folder, BACKUP_FOLDER), { recursive: true })
          await fsp.copyFile(path, backup)
          result.backups.push(f.name)
        }
        await writeAtomic(path, f.data)
        const st = await fsp.stat(path)
        this.wrote.set(path, { size: st.size, mtimeMs: st.mtimeMs })
        result.written.push(f.name)
      }
    } catch (err) {
      result.error = err instanceof Error ? err.message : String(err)
    }
    return result
  }

  /** The files written here that something else has since changed or removed. */
  async changedSince(folder: string, names: string[]): Promise<string[]> {
    const out: string[] = []
    for (const name of names) {
      const path = join(folder, name)
      const had = this.wrote.get(path)
      if (!had) continue
      try {
        const st = await fsp.stat(path)
        if (st.size !== had.size || st.mtimeMs !== had.mtimeMs) out.push(name)
      } catch {
        out.push(name)
      }
    }
    return out
  }

  /** Puts the backed-up originals back and removes the backups, so the next write backs up again. */
  async restore(folder: string, names: string[]): Promise<LiveWriteResult> {
    const result: LiveWriteResult = { written: [], backups: [] }
    try {
      for (const name of names) {
        if (!isPaintFileName(name)) throw new Error(`Not an iRacing paint file name: ${name}`)
        const path = join(folder, name)
        const backup = findBackup(folder, name)
        if (!backup) continue
        await writeAtomic(path, await fsp.readFile(backup))
        await fsp.rm(backup, { force: true })
        this.wrote.delete(path)
        result.written.push(name)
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
