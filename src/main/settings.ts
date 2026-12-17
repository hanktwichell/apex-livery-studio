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
  regionFinishes: ['gloss', 'carbon', 'chrome', 'vinyl', 'sticker'],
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
