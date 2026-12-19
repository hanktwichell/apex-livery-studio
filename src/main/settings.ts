import { join } from 'path'
import { readFileSync, writeFileSync, mkdirSync } from 'fs'
import type { AppSettings } from '../shared/ipc'

const defaults: AppSettings = {
  lmuInstallPath: null,
  exportFolder: null,
  templatesFolder: null,
  recentFiles: [],
  carProfiles: {},
  liveLinkPort: 39797,
  autoExportOnSave: false,
  lastExportName: null,
  textureResolution3D: 2048,
  // Green is a sticker: LMU's templates put the number boards and class stickers there.
  regionFinishes: ['gloss', 'carbon', 'sticker', 'vinyl', 'sticker'],
  greenStickerDefault: true,
  exportSize: 4096,
  snapRegionColors: true,
  layout: 'split',
  showWire: true,
  showExportMask: true,
  background3D: '#2a2c30',
  fg: '#ffffff',
  bg: '#000000',
  lastModelPath: null,
  defaultGame: 'lmu',
  iracingCustomerId: '',
  iracingTeamId: '',
  iracingPaintFolder: null,
  iracingTemplatesFolder: null,
  iracingCarFolders: {},
  lastIracingExport: null,
  showGrid: false,
  gridSize: 128,
  snapToGrid: false,
  autoSelect: 'off',
  showTransformControls: true,
  smartGuides: true,
  pixelGrid: true
}

let file = ''
let current: AppSettings = { ...defaults }

export function loadSettings(userData: string): AppSettings {
  mkdirSync(userData, { recursive: true })
  file = join(userData, 'settings.json')
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    current = { ...defaults, ...raw }
    // Earlier builds showed the green region as chrome by default, which made LMU's number
    // boards and class stickers look black in 3D. Settings still on that old default move to the new one.
    // Done once, so a later choice of chrome there is kept.
    if (!raw.greenStickerDefault && Array.isArray(raw.regionFinishes) && raw.regionFinishes.join() === 'gloss,carbon,chrome,vinyl,sticker')
      current = { ...current, regionFinishes: [...defaults.regionFinishes] }
    current.greenStickerDefault = true
  } catch {
    current = { ...defaults }
  }
  return current
}

export function getSettings(): AppSettings {
  return current
}

export function saveSettings(s: AppSettings): void {
  current = s
  if (!file) return
  try {
    writeFileSync(file, JSON.stringify(s, null, 2))
  } catch (err) {
    console.error('Could not save settings', err)
  }
}
