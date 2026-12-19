import { existsSync } from 'fs'
import { join } from 'path'

// Where ACC's Customs folder is. Kept free of Electron so it can be tested with node. The install
// itself is installAccLivery in src/shared/accCustoms.ts.

/** Where ACC keeps Customs: Documents, a OneDrive Documents, then the home folder's Documents. */
export function accCustomsCandidates(documents: string, home: string, env: Record<string, string | undefined> = {}): string[] {
  const docs = [documents]
  for (const od of [env.OneDrive, env.OneDriveConsumer, env.OneDriveCommercial]) if (od) docs.push(join(od, 'Documents'))
  docs.push(join(home, 'Documents'))
  const out: string[] = []
  for (const d of docs) {
    const p = join(d, 'Assetto Corsa Competizione', 'Customs')
    if (!out.includes(p)) out.push(p)
  }
  return out
}

/** The Customs folder of an ACC that has been run on this computer (its Assetto Corsa Competizione folder exists). */
export function findAccCustoms(candidates: string[], exists: (p: string) => boolean = existsSync): string | null {
  return candidates.find((p) => exists(p)) ?? candidates.find((p) => exists(join(p, '..'))) ?? null
}
