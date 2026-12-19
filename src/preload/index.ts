import { contextBridge, ipcRenderer, IpcRendererEvent, webUtils } from 'electron'
import type { AccInstallRequest, AccInstallResult } from '../shared/accCustoms'
import type {
  LibraryLogo,
  LogoPackResult,
  AccLibraryCar,
  AiChatRequest,
  AiChatResult,
  AiKeyStatus,
  AiProviderId,
  AppSettings,
  FileFilter,
  McpLinkInfo,
  LiveLinkFrameHeader,
  LiveLinkStatus,
  LmuExportRequest,
  LmuExportResult,
  MenuCommand,
  OpenFileResult,
  PopupItem,
  StockLivery,
  StockPackProgress,
  AssetPackProgress,
  AssetPackResult,
  TemplateEntry,
  TemplateProgress
} from '../shared/ipc'
import type { LicenseResult, LicenseView } from '../shared/license'
import type { CommandEntry } from '../shared/commandSearch'

function on<T extends unknown[]>(channel: string, cb: (...args: T) => void): () => void {
  const listener = (_e: IpcRendererEvent, ...args: unknown[]): void => cb(...(args as T))
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const api = {
  /** Liveryhaus Pro: this computer's license (never the full key), signing in and out. */
  licenseGet: (): Promise<LicenseView> => ipcRenderer.invoke('license:get'),
  licenseActivate: (key: string): Promise<LicenseResult> => ipcRenderer.invoke('license:activate', key),
  licenseCheck: (): Promise<LicenseResult> => ipcRenderer.invoke('license:check'),
  licenseDeactivate: (): Promise<LicenseResult> => ipcRenderer.invoke('license:deactivate'),
  licenseOpenLink: (which: 'buy' | 'orders' | 'coffee'): Promise<void> => ipcRenderer.invoke('license:openLink', which),
  onLicenseChanged: (cb: (view: LicenseView) => void) => on<[LicenseView]>('license:changed', cb),
  getSettings: (): Promise<AppSettings> => ipcRenderer.invoke('settings:get'),
  setSettings: (patch: Partial<AppSettings>): Promise<AppSettings> => ipcRenderer.invoke('settings:set', patch),
  /** Livery Assistant: which providers have a key (never the key), storing one, and a request. */
  aiKeyStatus: (): Promise<AiKeyStatus> => ipcRenderer.invoke('ai:keyStatus'),
  aiSetKey: (id: AiProviderId, key: string): Promise<AiKeyStatus> => ipcRenderer.invoke('ai:setKey', id, key),
  aiChat: (req: AiChatRequest): Promise<AiChatResult> => ipcRenderer.invoke('ai:chat', req),
  aiModels: (o: { provider: AiProviderId; baseUrl?: string; key?: string }): Promise<AiChatResult & { models?: string[] }> =>
    ipcRenderer.invoke('ai:models', o),
  /** Claude link: setup details, a new token, and tool calls from MCP clients. */
  linkInfo: (): Promise<McpLinkInfo> => ipcRenderer.invoke('link:info'),
  linkResetToken: (): Promise<McpLinkInfo> => ipcRenderer.invoke('link:resetToken'),
  linkResult: (id: number, result: unknown): void => ipcRenderer.send('link:result', id, result),
  onLinkCall: (cb: (id: number, name: string, args: Record<string, unknown>) => void) =>
    on<[number, string, Record<string, unknown>]>('link:call', cb),
  onLinkStatus: (cb: (info: McpLinkInfo) => void) => on<[McpLinkInfo]>('link:status', cb),
  openFile: (kind: string, defaultPath?: string): Promise<OpenFileResult | null> =>
    ipcRenderer.invoke('dialog:open', kind, defaultPath),
  pickPath: (kind: string, defaultPath?: string): Promise<string | null> =>
    ipcRenderer.invoke('dialog:pickPath', kind, defaultPath),
  pickFolder: (title: string, defaultPath?: string): Promise<string | null> =>
    ipcRenderer.invoke('dialog:pickFolder', title, defaultPath),
  saveDialog: (defaultName: string, filters: FileFilter[], defaultDir?: string): Promise<string | null> =>
    ipcRenderer.invoke('dialog:save', defaultName, filters, defaultDir),
  message: (opts: {
    type?: 'none' | 'info' | 'error' | 'question' | 'warning'
    message: string
    detail?: string
    buttons?: string[]
    defaultId?: number
    cancelId?: number
  }): Promise<{ response: number }> => ipcRenderer.invoke('dialog:message', opts),
  readFile: (path: string): Promise<OpenFileResult> => ipcRenderer.invoke('fs:read', path),
  /** Search Commands: every app menu command with its path and shortcut, and running one by its menu path. */
  menuCommands: (): Promise<CommandEntry[]> => ipcRenderer.invoke('menu:commands'),
  runMenuCommand: (id: string): Promise<boolean> => ipcRenderer.invoke('menu:run', id),
  /** A menu at the pointer: the picked item's id, or null. */
  popupMenu: (items: PopupItem[]): Promise<string | null> => ipcRenderer.invoke('menu:popup', items),
  /** Puts a PNG on the system clipboard (so other apps can paste it). */
  writeClipboardImage: (png: Uint8Array): Promise<void> => ipcRenderer.invoke('clipboard:writeImage', png),
  /** What the system clipboard holds: SVG markup, an image, copied files, or this app's own copy. */
  readClipboard: (): Promise<
    { kind: 'none' } | { kind: 'own' } | { kind: 'svg'; data: Uint8Array } | { kind: 'image'; data: Uint8Array } | { kind: 'files'; paths: string[] }
  > => ipcRenderer.invoke('clipboard:read'),
  exists: (path: string): Promise<boolean> => ipcRenderer.invoke('fs:exists', path),
  writeFile: (path: string, data: Uint8Array): Promise<boolean> => ipcRenderer.invoke('fs:write', path, data),
  /** Deletes a copy (by file name) in the app's Autosave folder. */
  removeAutosave: (name: string): Promise<boolean> => ipcRenderer.invoke('autosave:remove', name),
  /** Moves a file to the Recycle Bin or Trash. */
  trashFile: (path: string): Promise<boolean> => ipcRenderer.invoke('fs:trash', path),
  /** Keeps the 3D view's own window above other windows, or not. */
  setView3DOnTop: (on: boolean): Promise<boolean> => ipcRenderer.invoke('view3d:on-top', on),
  listFiles: (folder: string, exts: string[]): Promise<{ path: string; name: string; size: number }[]> =>
    ipcRenderer.invoke('fs:list', folder, exts),
  listDirs: (folder: string): Promise<string[]> => ipcRenderer.invoke('fs:listDirs', folder),
  fleet: (): Promise<{ path: string; label: string; template: string | null }[]> => ipcRenderer.invoke('fleet:list'),
  listTemplates: (): Promise<TemplateEntry[]> => ipcRenderer.invoke('templates:list'),
  templateThumb: (path: string): Promise<string | null> => ipcRenderer.invoke('templates:thumb', path),
  saveTemplateThumb: (path: string, png: Uint8Array): Promise<void> => ipcRenderer.invoke('templates:saveThumb', path, png),
  addTemplate: (path: string): Promise<string> => ipcRenderer.invoke('templates:add', path),
  removeTemplate: (path: string): Promise<boolean> => ipcRenderer.invoke('templates:remove', path),
  libraryFolder: (): Promise<string> => ipcRenderer.invoke('templates:library'),
  /** ACC: the cars, and the templates and models the user imported for them. */
  accLibrary: (): Promise<AccLibraryCar[]> => ipcRenderer.invoke('acc:list'),
  accImportTemplate: (modelType: number, path: string): Promise<string> => ipcRenderer.invoke('acc:importTemplate', modelType, path),
  accImportModel: (modelType: number, path: string): Promise<{ path: string; missing: string[] }> =>
    ipcRenderer.invoke('acc:importModel', modelType, path),
  accRemove: (modelType: number, what: 'template' | 'model'): Promise<void> => ipcRenderer.invoke('acc:remove', modelType, what),
  accFolder: (): Promise<string> => ipcRenderer.invoke('acc:folder'),
  accFindCustoms: (): Promise<string | null> => ipcRenderer.invoke('acc:findCustoms'),
  accInstall: (req: AccInstallRequest): Promise<AccInstallResult> => ipcRenderer.invoke('acc:install', req),
  /** The stock livery pack: the list, pictures, one livery, the whole pack, or a copy from a folder. */
  stockLiveries: (): Promise<StockLivery[]> => ipcRenderer.invoke('stock:list'),
  stockThumb: (id: string): Promise<string | null> => ipcRenderer.invoke('stock:thumb', id),
  stockLivery: (id: string): Promise<string> => ipcRenderer.invoke('stock:get', id),
  cancelStockLivery: (id: string): Promise<void> => ipcRenderer.invoke('stock:cancel', id),
  installStockPack: (): Promise<StockPackProgress> => ipcRenderer.invoke('stock:installPack'),
  stockPackState: (): Promise<StockPackProgress | null> => ipcRenderer.invoke('stock:packState'),
  stopStockPack: (): Promise<void> => ipcRenderer.invoke('stock:stopPack'),
  importStockFolder: (folder: string): Promise<{ added: number; skipped: number }> => ipcRenderer.invoke('stock:import', folder),
  stockFolder: (): Promise<string> => ipcRenderer.invoke('stock:folder'),
  /** Imports asset packs (.zip parts or folders): asks for them when no paths are given. Null when none were picked. */
  importAssetPacks: (paths?: string[]): Promise<AssetPackResult | null> => ipcRenderer.invoke('packs:import', paths),
  cancelAssetPackImport: (): Promise<void> => ipcRenderer.invoke('packs:cancel'),
  templateFeed: (): Promise<TemplateEntry[]> => ipcRenderer.invoke('templates:feed'),
  downloadTemplate: (name: string): Promise<string> => ipcRenderer.invoke('templates:download', name),
  cancelTemplateDownload: (name: string): Promise<void> => ipcRenderer.invoke('templates:cancelDownload', name),
  /** The template list's name for a .psd with this SHA-256, if it is one of them. */
  templateNameForHash: (sha256: string): Promise<string | null> => ipcRenderer.invoke('templates:nameForHash', sha256),
  fileSha256: (path: string): Promise<string | null> => ipcRenderer.invoke('fs:sha256', path),
  feedThumb: (name: string): Promise<string | null> => ipcRenderer.invoke('templates:feedThumb', name),
  iracingPaintFolder: (): Promise<string | null> => ipcRenderer.invoke('iracing:paintFolder'),
  iracingWriteLive: (folder: string, files: { name: string; data: Uint8Array }[]): Promise<{ written: string[]; backups: string[]; error?: string }> =>
    ipcRenderer.invoke('iracing:writeLive', folder, files),
  tradingPaintsRunning: (): Promise<boolean> => ipcRenderer.invoke('iracing:tradingPaints'),
  iracingLiveChanged: (folder: string, names: string[]): Promise<string[]> => ipcRenderer.invoke('iracing:liveChanged', folder, names),
  iracingRestoreLive: (folder: string, names: string[]): Promise<{ written: string[]; backups: string[]; error?: string }> =>
    ipcRenderer.invoke('iracing:restoreLive', folder, names),
  documentsFolder: (): Promise<string> => ipcRenderer.invoke('app:documents'),
  /** Fonts the user imported into the app (kept in the app's own fonts folder). */
  importedFonts: (): Promise<{ file: string; data: Uint8Array }[]> => ipcRenderer.invoke('fonts:list'),
  /** Asks for TTF or OTF files and copies them into the app's fonts folder. */
  importFonts: (): Promise<{ file: string; data: Uint8Array }[]> => ipcRenderer.invoke('fonts:import'),
  showFontsFolder: (): Promise<string> => ipcRenderer.invoke('fonts:showFolder'),
  /** The logo library: the user's saved logos (Documents/Liveryhaus/Logos) and the built-in ones. */
  listLogos: (): Promise<LibraryLogo[]> => ipcRenderer.invoke('logos:list'),
  /** Asks for logo files and copies them into a company's folder. */
  importLogos: (company: string): Promise<LibraryLogo[]> => ipcRenderer.invoke('logos:import', company),
  addLogos: (company: string, paths: string[]): Promise<LibraryLogo[]> => ipcRenderer.invoke('logos:add', company, paths),
  saveLogo: (company: string, variant: string, ext: string, data: Uint8Array): Promise<LibraryLogo> => ipcRenderer.invoke('logos:save', company, variant, ext, data),
  moveLogo: (path: string, company: string, variant: string): Promise<LibraryLogo | null> => ipcRenderer.invoke('logos:move', path, company, variant),
  removeLogo: (path: string): Promise<boolean> => ipcRenderer.invoke('logos:remove', path),
  renameLogoCompany: (from: string, to: string): Promise<number> => ipcRenderer.invoke('logos:renameCompany', from, to),
  /** Asks for a logo pack (a .zip, or a folder with `folder`) and copies its logos in. Null when cancelled. */
  importLogoPack: (folder: boolean): Promise<LogoPackResult | null> => ipcRenderer.invoke('logos:importPack', folder),
  logosFolder: (): Promise<string> => ipcRenderer.invoke('logos:folder'),
  showItem: (path: string): Promise<void> => ipcRenderer.invoke('shell:showItem', path),
  openPath: (path: string): Promise<string> => ipcRenderer.invoke('shell:openPath', path),
  openTradingPaintsUpload: (): Promise<void> => ipcRenderer.invoke('shell:tradingPaintsUpload'),
  addRecent: (path: string): Promise<void> => ipcRenderer.invoke('recent:add', path),
  detectLmu: (): Promise<string | null> => ipcRenderer.invoke('lmu:detect'),
  exportLmu: (req: LmuExportRequest): Promise<LmuExportResult> => ipcRenderer.invoke('lmu:export', req),
  watchStart: (path: string | string[]): Promise<boolean> => ipcRenderer.invoke('watch:start', path),
  watchStop: (): Promise<boolean> => ipcRenderer.invoke('watch:stop'),
  setDirty: (dirty: boolean): Promise<void> => ipcRenderer.invoke('app:setDirty', dirty),
  setTitle: (title: string): Promise<void> => ipcRenderer.invoke('app:setTitle', title),
  appInfo: (): Promise<{ version: string; platform: string; userData: string; resources: string }> =>
    ipcRenderer.invoke('app:info'),
  takePendingOpen: (): Promise<string | null> => ipcRenderer.invoke('app:takePendingOpen'),
  liveLinkStatus: (): Promise<LiveLinkStatus | undefined> => ipcRenderer.invoke('livelink:status'),
  liveLinkSend: (msg: unknown): Promise<void> => ipcRenderer.invoke('livelink:send', msg),
  installPsPlugin: (): Promise<string> => ipcRenderer.invoke('psplugin:install'),
  /** The disk path of a dropped file (File.path is gone since Electron 32). */
  pathForFile: (file: File): string => {
    try {
      return webUtils.getPathForFile(file)
    } catch {
      return ''
    }
  },
  onMenuCommand: (cb: (cmd: MenuCommand) => void) => on<[MenuCommand]>('menu:command', cb),
  onWatchChanged: (cb: (paths: string[]) => void) => on<[string[]]>('watch:changed', cb),
  onOpenPath: (cb: (path: string) => void) => on<[string]>('app:openPath', cb),
  onLiveLinkFrame: (cb: (header: LiveLinkFrameHeader, pixels: Uint8Array) => void) =>
    on<[LiveLinkFrameHeader, Uint8Array]>('livelink:frame', cb),
  onLiveLinkStatus: (cb: (status: LiveLinkStatus) => void) => on<[LiveLinkStatus]>('livelink:status', cb),
  onTemplateProgress: (cb: (p: TemplateProgress) => void) => on<[TemplateProgress]>('templates:progress', cb),
  onStockPackProgress: (cb: (p: StockPackProgress) => void) => on<[StockPackProgress]>('stock:packProgress', cb),
  onAssetPackProgress: (cb: (p: AssetPackProgress) => void) => on<[AssetPackProgress]>('packs:progress', cb)
}

export type PaintBoothApi = typeof api

contextBridge.exposeInMainWorld('api', api)
