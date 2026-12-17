// Types shared by the main process, the preload bridge and the renderer.

export interface FileFilter {
  name: string
  extensions: string[]
}

export interface OpenFileResult {
  path: string
  name: string
  data: Uint8Array
}

export interface AppSettings {
  lmuInstallPath: string | null
  exportFolder: string | null
  templatesFolder: string | null
  recentFiles: string[]
  carProfiles: Record<string, CarProfile>
  liveLinkPort: number
  autoExportOnSave: boolean
  lastExportName: string | null
  textureResolution3D: 1024 | 2048 | 4096
}

/** How a 3D model maps onto a livery template. Stored per model in settings. */
export interface CarProfile {
  id: string
  name: string
  modelPath: string | null
  /** Template file names (without extension) this model is used for, e.g. Template_GT3_Porsche911LMGT3R_2025 */
  templates: string[]
  flipV: boolean
  uvChannel: number
  /** mesh or material name -> role */
  parts: Record<string, PartRole>
  rotation: [number, number, number]
  scale: number
}

export type PartRole = 'livery' | 'original' | 'glass' | 'tyre' | 'rim' | 'black' | 'hidden'

export interface LiveLinkFrameHeader {
  kind: 'livery' | 'region'
  width: number
  height: number
  docName: string
  docPath?: string
  frameId: number
}

export interface LiveLinkStatus {
  listening: boolean
  port: number
  clients: number
  lastClientName: string | null
  error?: string
}

export interface LmuExportRequest {
  folder: string
  baseName: string
  livery: Uint8Array
  region: Uint8Array | null
}

export interface LmuExportResult {
  liveryPath: string
  regionPath: string | null
}

export type MenuCommand =
  | 'new-demo'
  | 'new-blank'
  | 'open'
  | 'open-template'
  | 'save'
  | 'save-as'
  | 'export-lmu'
  | 'export-lmu-quick'
  | 'export-image'
  | 'export-region'
  | 'follow-file'
  | 'stop-follow'
  | 'import-image'
  | 'import-model'
  | 'undo'
  | 'redo'
  | 'layout-2d'
  | 'layout-split'
  | 'layout-3d'
  | 'zoom-in'
  | 'zoom-out'
  | 'zoom-fit'
  | 'toggle-region-view'
  | 'toggle-uv-wire'
  | 'reset-3d-view'
  | 'settings'
  | 'about'
  | 'install-ps-plugin'
  | 'free-transform'
  | 'duplicate-layer'
  | 'delete-layer'
  | 'new-layer'
  | 'new-group'
  | 'merge-down'
  | 'screenshot-3d'
