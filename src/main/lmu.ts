import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import { execFile } from 'child_process'

const GAME_DIR = 'Le Mans Ultimate'

function regQuery(key: string, value: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile('reg', ['query', key, '/v', value], { windowsHide: true }, (err, stdout) => {
      if (err) return resolve(null)
      const m = stdout.match(new RegExp(`${value}\\s+REG_\\w+\\s+(.+)`))
      resolve(m ? m[1].trim() : null)
    })
  })
}

/** Steam library folders listed in libraryfolders.vdf. */
function libraryFolders(steamRoot: string): string[] {
  const vdf = join(steamRoot, 'steamapps', 'libraryfolders.vdf')
  const out = [steamRoot]
  if (!existsSync(vdf)) return out
  const text = readFileSync(vdf, 'utf8')
  for (const m of text.matchAll(/"path"\s+"([^"]+)"/g)) out.push(m[1].replace(/\\\\/g, '\\'))
  return out
}

/** Finds the Le Mans Ultimate install folder through Steam, or returns null. */
export async function detectLmuInstall(): Promise<string | null> {
  const roots = new Set<string>()
  if (process.platform === 'win32') {
    const fromReg =
      (await regQuery('HKCU\\Software\\Valve\\Steam', 'SteamPath')) ||
      (await regQuery('HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam', 'InstallPath'))
    if (fromReg) roots.add(fromReg.replace(/\//g, '\\'))
    roots.add('C:\\Program Files (x86)\\Steam')
    roots.add('C:\\Program Files\\Steam')
    for (const d of 'DEFGH') {
      roots.add(`${d}:\\Steam`)
      roots.add(`${d}:\\SteamLibrary`)
    }
  } else if (process.platform === 'darwin') {
    const home = process.env.HOME || ''
    roots.add(join(home, 'Library/Application Support/Steam'))
  } else {
    const home = process.env.HOME || ''
    roots.add(join(home, '.steam/steam'))
    roots.add(join(home, '.local/share/Steam'))
  }
  for (const root of roots) {
    if (!existsSync(root)) continue
    for (const lib of libraryFolders(root)) {
      const p = join(lib, 'steamapps', 'common', GAME_DIR)
      if (existsSync(p)) return p
    }
  }
  return null
}
