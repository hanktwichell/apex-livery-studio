import { bundledAssets } from './bundled'
import { cancelAssetPackImport, importAssetPacks, importedFolders, pickAssetPacks, setAssetPackResources } from './assetPacks'
import { cancelStockLivery, importStockFolder, resetStockCatalog, installStockPack, listStockLiveries, setStockResources, stockFolder, stockLiveryPath, stockPackState, stockThumbnail, stopStockPack } from './stockLiveries'
import { allowLocalFonts, importFonts, listImportedFonts, showFontsFolder } from './fonts'
import { app, BrowserWindow, clipboard, ClipboardItem, dialog, ipcMain, Menu, MenuItem, shell, MenuItemConstructorOptions } from 'electron'
import type { CommandEntry } from '../shared/commandSearch'
import { DOWNLOAD_PAGE, RELEASE_STAGE, TEST_BUILD_LAST_DAY } from '../shared/releaseStage'
import { buildExpired, lastDayText } from './buildExpiry'
import { fileURLToPath } from 'url'
import { join, basename, dirname, extname } from 'path'
import { homedir } from 'os'
import { LivePaintWriter, findPaintFolder, paintFolderCandidates, tradingPaintsRunning, type LiveFile } from './iracingLive'
import { promises as fsp, existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { loadSettings, saveSettings, getSettings } from './settings'
import { detectLmuInstall } from './lmu'
import { accCustomsCandidates, findAccCustoms } from './accInstall'
import { installAccLivery, type AccFileIo, type AccInstallRequest } from '../shared/accCustoms'
import { FileWatcher } from './watcher'
import { LiveLinkServer } from './livelink'
import { migrateLegacyDocuments, migrateLegacyUserData } from './legacyName'
import { listAccLibrary, importAccTemplate, importAccModel, removeAccItem, accRoot } from './acc'
import { addLogos, importLogoPack, listLogos, logosFolder, moveLogo, pickLogoFiles, pickLogoPack, removeLogo, renameCompany, saveLogo, setLogoResources } from './logoLibrary'
import { listTemplates, templateThumbnail, saveTemplateThumbnail, addToLibrary, removeFromLibrary, libraryFolder } from './templates'
import { cancelDownload, downloadsFolder, downloadTemplate, feedNameForHash, feedThumbnail, fileSha256, knownFeedNames, templateFeed } from './templateFeed'
import { officialTemplateSet, onlyOfficialLmu } from './officialTemplates'
import { aiChat, aiKeyStatus, aiListModels, loadAiKeys, setAiKey } from './ai'
import { checkForUpdates, initUpdater, stopUpdater } from './updater'
import { activateLicense, checkLicense, deactivateLicense, getLicense, initLicense, isPro, stopLicense } from './license'
import { mcpLinkInfo, resetMcpToken, startMcp, stopMcp, type McpToolResult } from './mcp'
import type { AiChatRequest, AiProviderId, AppSettings, FileFilter, LmuExportRequest, MenuCommand, PopupItem, TemplateEntry, TemplateSource } from '../shared/ipc'

const bundled = bundledAssets(app.isPackaged ? process.resourcesPath : join(__dirname, '../../resources'), importedFolders)
setAssetPackResources(app.isPackaged ? process.resourcesPath : join(__dirname, '../../resources'))
setStockResources(app.isPackaged ? process.resourcesPath : join(__dirname, '../../resources'))
setLogoResources(app.isPackaged ? process.resourcesPath : join(__dirname, '../../resources'))

const livePaintWriter = new LivePaintWriter()
let mainWindow: BrowserWindow | null = null
/** The 3D view's own window, while it is out of the main window. */
let view3DWindow: BrowserWindow | null = null
const VIEW3D_FRAME = 'lmu-3d-view'
let documentDirty = false
let pendingOpenPath: string | null = null
const watcher = new FileWatcher()
let liveLink: LiveLinkServer | null = null

const isMac = process.platform === 'darwin'

function sendCommand(cmd: MenuCommand): void {
  mainWindow?.webContents.send('menu:command', cmd)
}

function buildMenu(): void {
  const item = (label: string, cmd: MenuCommand, accelerator?: string): MenuItemConstructorOptions => ({
    id: cmd,
    label,
    accelerator,
    click: () => sendCommand(cmd)
  })
  const template: MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: 'appMenu' as const }] : []),
    {
      label: 'File',
      submenu: [
        item('New...', 'new-blank', 'CmdOrCtrl+N'),
        item('New From Template...', 'new-from-template', 'CmdOrCtrl+Alt+N'),
        item('New Image...', 'new-image'),
        item('New iRacing Paint (2048 x 2048)', 'new-iracing'),
        { type: 'separator' },
        item('Open...', 'open', 'CmdOrCtrl+O'),
        item('Open Template File...', 'open-template', 'CmdOrCtrl+Shift+O'),
        item('Update Template...', 'update-template'),
        item('Move Livery to Another Car...', 'move-livery'),
        item('Back to Car Selection', 'close', 'CmdOrCtrl+W'),
        { type: 'separator' },
        item('Save PSD', 'save', 'CmdOrCtrl+S'),
        item('Save PSD As...', 'save-as', 'CmdOrCtrl+Shift+S'),
        item('Save as Template...', 'save-as-template'),
        item('Save Version...', 'save-version', 'CmdOrCtrl+Alt+S'),
        item('Compare Versions...', 'compare-versions'),
        item('Open Autosaved File...', 'open-autosave'),
        { type: 'separator' },
        item('Export (Game of This File)', 'export-lmu-quick', 'CmdOrCtrl+E'),
        item('Export to Le Mans Ultimate...', 'export-lmu', 'CmdOrCtrl+Shift+E'),
        item('Export to iRacing...', 'export-iracing', 'CmdOrCtrl+Alt+E'),
        item('Install in Assetto Corsa Competizione...', 'install-acc'),
        item('Live Preview in iRacing (on/off)', 'iracing-live'),
        item('Restore iRacing Paint (from before Live Preview)', 'iracing-restore'),
        item('Import Current Game Paint as Layer', 'iracing-import-paint'),
        item('Send to Trading Paints...', 'send-trading-paints'),
        item('Export Image (PNG, JPG, WebP, TGA)...', 'export-image', 'CmdOrCtrl+Alt+Shift+E'),
        item('Export Region Map...', 'export-region'),
        item('Export Approval Sheet...', 'approval-sheet'),
        item('Export Share Package (.zip)...', 'share-package'),
        item('Team Set...', 'roster'),
        { type: 'separator' },
        item('Follow Photoshop File (live 3D on save)...', 'follow-file', 'CmdOrCtrl+Shift+L'),
        item('Stop Following', 'stop-follow'),
        item('Install Photoshop Live Link Plugin...', 'install-ps-plugin'),
        { type: 'separator' },
        item('Place Logo or Image (SVG, PDF, AI, PNG, JPG, PSD)...', 'import-image', 'CmdOrCtrl+Shift+P'),
        item('Place SVG as Shapes...', 'place-svg-shapes'),
        item('Logo and Palette Library...', 'logo-library', 'CmdOrCtrl+Alt+L'),
        item('Import Asset Packs...', 'import-asset-packs'),
        item('Load 3D Car Model...', 'import-model', 'CmdOrCtrl+Shift+M'),
        { type: 'separator' },
        item('Settings...', 'settings', 'CmdOrCtrl+,'),
        ...(isMac ? [] : [{ type: 'separator' as const }, { role: 'quit' as const }])
      ]
    },
    {
      label: 'Edit',
      submenu: [
        item('Undo', 'undo', 'CmdOrCtrl+Z'),
        item('Redo', 'redo', isMac ? 'Cmd+Shift+Z' : 'Ctrl+Y'),
        { type: 'separator' },
        item('Cut', 'cut', 'CmdOrCtrl+X'),
        item('Copy', 'copy', 'CmdOrCtrl+C'),
        item('Copy Merged', 'copy-merged', 'CmdOrCtrl+Shift+C'),
        item('Paste', 'paste', 'CmdOrCtrl+V'),
        item('Clear', 'clear'),
        item('Fill With Foreground Color', 'fill-fg', 'Alt+Backspace'),
        { type: 'separator' },
        item('Free Transform', 'free-transform', 'CmdOrCtrl+T'),
        item('Corner Pin', 'corner-pin'),
        item('Remove Corner Pin', 'remove-corner-pin'),
        item('Flip Horizontal', 'flip-h'),
        item('Flip Vertical', 'flip-v'),
        item('Rotate 90° Clockwise', 'rotate-cw'),
        item('Rotate 90° Counter Clockwise', 'rotate-ccw'),
        { type: 'separator' },
        {
          label: 'Align Layer',
          submenu: [
            item('Left Edges', 'align-left'),
            item('Horizontal Centers', 'align-hcenter'),
            item('Right Edges', 'align-right'),
            { type: 'separator' },
            item('Top Edges', 'align-top'),
            item('Vertical Centers', 'align-vcenter'),
            item('Bottom Edges', 'align-bottom')
          ]
        }
      ]
    },
    {
      label: 'Image',
      submenu: [
        item('Image Size...', 'image-size', 'CmdOrCtrl+Alt+I'),
        item('Canvas Size...', 'canvas-size', 'CmdOrCtrl+Alt+C'),
        item('Crop to Selection', 'crop-selection'),
        item('Trim Transparent Edges', 'trim'),
        { type: 'separator' },
        item('Livery Colors...', 'livery-colors', 'CmdOrCtrl+Alt+K'),
        item('Factory Paint Colors...', 'car-paints'),
        { type: 'separator' },
        {
          label: 'Rotate Canvas',
          submenu: [
            item('90° Clockwise', 'canvas-rot-cw'),
            item('90° Counter Clockwise', 'canvas-rot-ccw'),
            item('180°', 'canvas-rot-180'),
            { type: 'separator' },
            item('Flip Canvas Horizontal', 'canvas-flip-h'),
            item('Flip Canvas Vertical', 'canvas-flip-v')
          ]
        },
        { type: 'separator' },
        {
          label: 'Adjust (Destructive)',
          submenu: [
            item('Hue / Saturation...', 'filter-hue-saturation', 'CmdOrCtrl+U'),
            item('Brightness / Contrast...', 'filter-brightness-contrast'),
            item('Levels...', 'filter-levels', 'CmdOrCtrl+L'),
            item('Colorize...', 'filter-colorize'),
            item('Desaturate', 'filter-desaturate', 'CmdOrCtrl+Shift+U'),
            item('Invert', 'filter-invert', 'CmdOrCtrl+I'),
            item('Posterize...', 'filter-posterize'),
            item('Threshold...', 'filter-threshold')
          ]
        },
        {
          label: 'New Adjustment Layer',
          submenu: [
            item('Hue / Saturation', 'adj-hue-saturation'),
            item('Brightness / Contrast', 'adj-brightness-contrast'),
            item('Levels', 'adj-levels'),
            item('Invert', 'adj-invert')
          ]
        }
      ]
    },
    {
      label: 'Filter',
      submenu: [
        item('Repeat Last Filter', 'filter-repeat', 'CmdOrCtrl+Alt+F'),
        { type: 'separator' },
        item('Gaussian Blur...', 'filter-gaussian-blur'),
        item('Motion Blur...', 'filter-motion-blur'),
        item('Sharpen (Unsharp Mask)...', 'filter-sharpen'),
        item('Add Noise...', 'filter-noise'),
        item('Pixelate...', 'filter-pixelate'),
        item('Color to Alpha...', 'filter-color-to-alpha')
      ]
    },
    {
      label: 'Layer',
      submenu: [
        item('New Layer', 'new-layer', 'CmdOrCtrl+Shift+N'),
        item('New Fill Layer (Foreground Color)', 'new-fill'),
        item('New Group', 'new-group'),
        item('Group Layer', 'group-layer', 'CmdOrCtrl+G'),
        item('Duplicate Layer / Layer Via Copy', 'duplicate-layer', 'CmdOrCtrl+J'),
        item('Delete Layer', 'delete-layer'),
        { type: 'separator' },
        item('Add Layer Mask', 'add-mask'),
        item('Delete Layer Mask', 'delete-mask'),
        item('Rasterize Layer / Logo', 'rasterize'),
        {
          label: 'Logo',
          submenu: [
            item('Replace Contents...', 'logo-replace'),
            item('Change SVG Colors...', 'logo-colors'),
            item('Sharpen Logo...', 'logo-sharpen'),
            { type: 'separator' },
            item('Link Copies of This Logo', 'logo-link'),
            item('Unlink This Copy', 'logo-unlink'),
            { type: 'separator' },
            item('Make Shapes Editable', 'make-shapes-editable'),
            item('Reset Transform (100%, 0°)', 'logo-reset')
          ]
        },
        {
          label: 'Layer Style',
          submenu: [
            item('Blending Options...', 'layer-style'),
            { type: 'separator' },
            item('Bevel and Emboss...', 'layer-style-bevel'),
            item('Stroke...', 'layer-style-stroke'),
            item('Inner Shadow...', 'layer-style-inner-shadow'),
            item('Inner Glow...', 'layer-style-inner-glow'),
            item('Satin...', 'layer-style-satin'),
            item('Color Overlay...', 'layer-style-color-overlay'),
            item('Gradient Overlay...', 'layer-style-gradient-overlay'),
            item('Pattern Overlay...', 'layer-style-pattern-overlay'),
            item('Outer Glow...', 'layer-style-outer-glow'),
            item('Drop Shadow...', 'layer-style-drop-shadow'),
            { type: 'separator' },
            item('Copy Layer Style', 'copy-layer-style'),
            item('Paste Layer Style', 'paste-layer-style'),
            item('Clear Layer Style', 'clear-layer-style')
          ]
        },
        item('Merge Down', 'merge-down', 'CmdOrCtrl+Alt+M'),
        { type: 'separator' },
        item('Mirror Left Side to Right', 'mirror-left-to-right'),
        item('Mirror Right Side to Left', 'mirror-right-to-left'),
        item('Copy Layer to Other Side', 'mirror-other-side', 'CmdOrCtrl+Alt+D'),
        item('Copy Layer to Other Side, Mirror Image', 'mirror-other-side-flipped'),
        item('Preset Design Elements and Shapes...', 'stripes'),
        { type: 'separator' },
        item('Bring Forward', 'bring-forward', 'CmdOrCtrl+]'),
        item('Send Backward', 'send-backward', 'CmdOrCtrl+['),
        { type: 'separator' },
        item('New Pattern Layer...', 'new-pattern-layer'),
        item('Race Numbers on Car...', 'race-numbers', 'CmdOrCtrl+Alt+R'),
        item('Fill Number Zones', 'fill-number-zones'),
        item('Zones From Template Blocks', 'zones-from-template'),
        item('Fit Logo to Zone (and Its Twin)', 'fit-logo-zone'),
        item('Livery Assistant...', 'livery-assistant', 'CmdOrCtrl+Shift+K'),
        item('Lock Transparent Pixels (Alpha Lock, /)', 'lock-alpha'),
        { type: 'separator' },
        item('Car Pattern From Template...', 'car-patterns'),
        item('Starter Graphics...', 'starter-graphics'),
        item('Fade (Dots, Bars, Scanlines, Torn Edge, Glitch)...', 'fade'),
        item('Separate Colors Into Layers', 'separate-colors'),
        item('Neon Glow (on or off)', 'neon-glow'),
        item('Vanta Black', 'vanta-black'),
        item('Row Logos in Group (side by side)', 'row-logos'),
        item('Row Logos in Group (one above another)', 'row-logos-vertical'),
        { type: 'separator' },
        item('Create Region Group (LMU)', 'create-region'),
        item('Create Spec Map Group (iRacing)', 'create-spec-map'),
        item('Generate Wire and Mask Layers From Model', 'generate-guides'),
        item('Panel Lines From Model...', 'panel-lines'),
        item('Seam Check...', 'seam-check')
      ]
    },
    {
      label: 'Select',
      submenu: [
        item('All', 'select-all', 'CmdOrCtrl+A'),
        item('Deselect', 'deselect', 'CmdOrCtrl+D'),
        item('Inverse', 'invert-selection', 'CmdOrCtrl+Shift+I'),
        { type: 'separator' },
        item('Color Range (Whole Image)...', 'select-color-range'),
        item('Layer Transparency (Alpha to Selection)', 'select-layer-alpha'),
        { type: 'separator' },
        item('Feather...', 'select-feather', 'Shift+F6'),
        item('Grow...', 'select-grow'),
        item('Shrink...', 'select-shrink'),
        item('Border...', 'select-border'),
        item('Smooth...', 'select-smooth')
      ]
    },
    {
      label: 'View',
      submenu: [
        item('2D Only', 'layout-2d', 'CmdOrCtrl+1'),
        item('2D + 3D Split', 'layout-split', 'CmdOrCtrl+2'),
        item('3D Only', 'layout-3d', 'CmdOrCtrl+3'),
        { type: 'separator' },
        item('Zoom In', 'zoom-in', 'CmdOrCtrl+='),
        item('Zoom Out', 'zoom-out', 'CmdOrCtrl+-'),
        item('Fit on Screen', 'zoom-fit', 'CmdOrCtrl+0'),
        { type: 'separator' },
        item('Mirror View', 'view-flip'),
        item('Rotate View Left', 'view-rotate-left', 'CmdOrCtrl+Alt+Left'),
        item('Rotate View Right', 'view-rotate-right', 'CmdOrCtrl+Alt+Right'),
        item('Reset View Rotation', 'view-rotate-reset', 'CmdOrCtrl+Alt+Up'),
        { type: 'separator' },
        item('Show Grid', 'toggle-grid', "CmdOrCtrl+'"),
        item('Pixel Grid (when zoomed in)', 'toggle-pixel-grid'),
        item('Snap to Grid', 'toggle-snap', "CmdOrCtrl+Shift+'"),
        item('Grid Size...', 'grid-settings'),
        item('Show Zones', 'toggle-zones', 'CmdOrCtrl+;'),
        item('Symmetry Painting (Shift+Y)', 'toggle-symmetry'),
        { type: 'separator' },
        item('Show Region Map', 'toggle-region-view', 'CmdOrCtrl+R'),
        item('Texture Sharpness on Car', 'toggle-sharpness'),
        item('Show Model UV Wireframe', 'toggle-uv-wire', 'CmdOrCtrl+Shift+W'),
        item('Reset 3D Camera', 'reset-3d-view', 'CmdOrCtrl+Shift+R'),
        item('Photo Mode...', 'photo-mode', 'CmdOrCtrl+Alt+P'),
        item('Showcase Video...', 'showcase-video'),
        item('Save 3D Screenshot...', 'screenshot-3d'),
        item('3D View in Its Own Window', 'pop-out-3d'),
        { type: 'separator' },
        { role: 'togglefullscreen' },
        { role: 'toggleDevTools' }
      ]
    },
    {
      label: 'Help',
      submenu: [
        item('Search Commands...', 'command-search', 'CmdOrCtrl+K'),
        { type: 'separator' },
        item('About Liveryhaus', 'about'),
        item('License...', 'license'),
        ...(getLicense().buyMeACoffeeUrl
          ? [{ label: 'Buy Me a Coffee (optional tip)...', click: () => void shell.openExternal(getLicense().buyMeACoffeeUrl) }]
          : []),
        { label: 'Check for Updates...', click: () => void checkForUpdates(true) },
        {
          label: 'Check for Updates Automatically',
          type: 'checkbox',
          checked: getSettings().checkForUpdates !== false,
          click: (mi) => saveSettings({ ...getSettings(), checkForUpdates: mi.checked })
        },
        {
          label: 'Project Page',
          click: () => shell.openExternal('https://hanktwichell.github.io/liveryhaus-distribution/')
        }
      ]
    }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

/** The menu items Search Commands can run, by menu path, from the last list it was given. */
const searchableItems = new Map<string, MenuItem>()

/** Every command in the app menu, with its menu path and shortcut, for Search Commands (Help menu, Ctrl+K). */
function listMenuCommands(): CommandEntry[] {
  searchableItems.clear()
  const out: CommandEntry[] = []
  const walk = (menu: Menu, path: string[]): void => {
    for (const mi of menu.items) {
      if (mi.type === 'separator' || !mi.visible) continue
      const label = mi.label.replace(/&/g, '')
      if (!label) continue
      if (mi.submenu) {
        // The Mac's Services menu belongs to the system.
        if (mi.role?.toLowerCase() !== 'services') walk(mi.submenu, [...path, label])
        continue
      }
      if (mi.role?.toLowerCase() === 'toggledevtools' || mi.id === 'command-search') continue
      const id = [...path, label].join(' > ')
      if (searchableItems.has(id)) continue
      searchableItems.set(id, mi)
      const accel = mi.accelerator ?? (mi.userAccelerator ? mi.userAccelerator.toString() : undefined)
      out.push({
        id,
        label,
        path: path.join(' > '),
        accelerator: typeof accel === 'string' && accel ? accel : undefined,
        checked: mi.type === 'checkbox' ? mi.checked : undefined
      })
    }
  }
  const menu = Menu.getApplicationMenu()
  if (menu) walk(menu, [])
  return out
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1680,
    height: 1020,
    minWidth: 1100,
    minHeight: 700,
    show: false,
    backgroundColor: '#16181c',
    title: 'Liveryhaus',
    icon: app.isPackaged ? join(process.resourcesPath, 'icon.png') : join(__dirname, '../../resources/icon.png'),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      backgroundThrottling: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow?.show()
    if (process.env.LMU_PB_MAXIMIZE) mainWindow?.maximize()
  })

  mainWindow.on('close', (e) => {
    if (!documentDirty || !mainWindow) return
    const choice = dialog.showMessageBoxSync(mainWindow, {
      type: 'question',
      buttons: ['Quit Without Saving', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      message: 'This livery has unsaved changes.',
      detail: 'Save it as a PSD first if you want to keep your work.'
    })
    if (choice === 1) e.preventDefault()
  })

  mainWindow.webContents.setWindowOpenHandler(({ url, frameName }) => {
    // The 3D view's own window: a blank page the renderer fills (it shares the renderer's state).
    if (frameName === VIEW3D_FRAME && (url === 'about:blank' || url === '')) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          title: '3D View',
          width: 1100,
          height: 760,
          minWidth: 480,
          minHeight: 320,
          backgroundColor: '#16181c',
          autoHideMenuBar: true,
          icon: app.isPackaged ? join(process.resourcesPath, 'icon.png') : join(__dirname, '../../resources/icon.png'),
          // As the main window's: a child with other settings gets a process of its own, and the opener no window.
          webPreferences: { sandbox: false, contextIsolation: true, backgroundThrottling: false }
        }
      }
    }
    shell.openExternal(url)
    return { action: 'deny' }
  })
  mainWindow.webContents.on('did-create-window', (win, { frameName }) => {
    if (frameName !== VIEW3D_FRAME) return
    view3DWindow = win
    win.on('closed', () => {
      if (view3DWindow === win) view3DWindow = null
    })
  })
  mainWindow.on('closed', () => {
    markSessionClosed()
    if (view3DWindow && !view3DWindow.isDestroyed()) view3DWindow.close()
    view3DWindow = null
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function filtersFor(kind: string): FileFilter[] {
  switch (kind) {
    case 'livery':
      return [
        { name: 'All supported', extensions: ['psd', 'psb', 'tga', 'png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif', 'svg', 'pdf', 'ai'] },
        { name: 'Photoshop', extensions: ['psd', 'psb'] },
        { name: 'Targa', extensions: ['tga'] },
        { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'] },
        { name: 'SVG', extensions: ['svg'] },
        { name: 'PDF and Illustrator', extensions: ['pdf', 'ai'] }
      ]
    case 'image':
      return [
        { name: 'Logos and images', extensions: ['svg', 'pdf', 'ai', 'png', 'jpg', 'jpeg', 'webp', 'bmp', 'tga', 'gif', 'psd', 'psb'] },
        { name: 'SVG', extensions: ['svg'] },
        { name: 'PDF and Illustrator', extensions: ['pdf', 'ai'] },
        { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'tga', 'gif'] },
        { name: 'Photoshop', extensions: ['psd', 'psb'] }
      ]
    case 'model':
      return [{ name: '3D models', extensions: ['glb', 'gltf', 'obj', 'fbx'] }]
    case 'template':
      return [{ name: 'Templates', extensions: ['psd', 'psb', 'tga', 'png'] }]
    case 'psd':
      return [{ name: 'Photoshop', extensions: ['psd'] }]
    case 'table':
      return [{ name: 'Tables', extensions: ['csv', 'tsv', 'txt'] }]
    case 'zones':
      return [{ name: 'Zones', extensions: ['json'] }]
    case 'swatches':
      return [
        { name: 'Swatches', extensions: ['ase', 'aco', 'gpl'] },
        { name: 'Adobe Swatch Exchange', extensions: ['ase'] },
        { name: 'Photoshop Swatches', extensions: ['aco'] },
        { name: 'GIMP and Krita Palette', extensions: ['gpl'] }
      ]
    default:
      return []
  }
}

/** What the app last put on the system clipboard, so a paste can tell its own image from another app's. */
let ownClipboardHash = ''

function bytesHash(b: Uint8Array): string {
  let h = 2166136261
  const step = Math.max(1, Math.floor(b.length / 65536))
  for (let i = 0; i < b.length; i += step) h = Math.imul(h ^ b[i], 16777619)
  return `${b.length}:${h >>> 0}`
}

type ClipboardContent =
  | { kind: 'none' }
  | { kind: 'own' }
  | { kind: 'svg'; data: Uint8Array }
  | { kind: 'image'; data: Uint8Array }
  | { kind: 'files'; paths: string[] }

/** A raw OS clipboard format, as Electron names it. */
const osFormat = (f: string): string => `electron application/osclipboard;format="${f}"`

async function clipboardItems(): Promise<Electron.ClipboardItem[]> {
  try {
    return await clipboard.read()
  } catch {
    return []
  }
}

async function clipboardBytes(items: Electron.ClipboardItem[], type: string): Promise<Uint8Array | null> {
  for (const it of items) {
    if (!it.types.includes(type)) continue
    try {
      const b = await it.getType(type)
      if (b instanceof Blob) return new Uint8Array(await b.arrayBuffer())
    } catch {
      // Gone or unreadable.
    }
  }
  return null
}

/** Paths of files copied in Finder, Explorer or a Linux file manager. */
async function clipboardFilePaths(items: Electron.ClipboardItem[]): Promise<string[]> {
  const out: string[] = []
  const urls = async (type: string): Promise<void> => {
    const b = await clipboardBytes(items, type)
    if (!b) return
    for (const line of Buffer.from(b).toString('utf8').split(/\r?\n/)) {
      const t = line.trim().replace(/\0+$/, '')
      if (t.startsWith('file://')) out.push(fileURLToPath(t))
    }
  }
  try {
    await urls('text/uri-list')
    if (!out.length && process.platform === 'darwin') await urls(osFormat('public.file-url'))
    if (!out.length && process.platform === 'win32') {
      const b = await clipboardBytes(items, osFormat('FileNameW'))
      const p = b ? Buffer.from(b).toString('utf16le').replace(/\0+$/, '') : ''
      if (p) out.push(p)
    }
  } catch {
    // Not a file list.
  }
  return out.filter((p) => existsSync(p))
}

async function readClipboard(): Promise<ClipboardContent> {
  const items = await clipboardItems()
  // SVG markup put there by Illustrator, Inkscape, Figma or a browser.
  const svg = (await clipboardBytes(items, 'image/svg+xml')) ?? (await clipboardBytes(items, osFormat('public.svg-image')))
  if (svg?.length) return { kind: 'svg', data: svg }
  const files = await clipboardFilePaths(items)
  if (files.length) return { kind: 'files', paths: files }
  const png = await clipboardBytes(items, 'image/png')
  if (png?.length) {
    if (ownClipboardHash && bytesHash(png) === ownClipboardHash) return { kind: 'own' }
    return { kind: 'image', data: png }
  }
  const text = await clipboard.readText().catch(() => '')
  if (/^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*<svg[\s>]/i.test(text)) return { kind: 'svg', data: new Uint8Array(Buffer.from(text, 'utf8')) }
  return { kind: 'none' }
}

async function writeClipboardImage(png: Uint8Array): Promise<void> {
  await clipboard.write([new ClipboardItem({ 'image/png': new Blob([Buffer.from(png)], { type: 'image/png' }) })])
  // The system may store it differently: remember what reading it back gives.
  const back = await clipboardBytes(await clipboardItems(), 'image/png')
  ownClipboardHash = back ? bytesHash(back) : ''
}

async function readFileResult(path: string): Promise<{ path: string; name: string; data: Uint8Array }> {
  const buf = await bundled.read(path)
  return { path, name: basename(path), data: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength) }
}

function autosaveFolder(): string {
  return join(app.getPath('userData'), 'Autosave')
}

/** The window closed normally: the next start has nothing to recover (see autosaveCore.ts). */
function markSessionClosed(): void {
  const file = join(autosaveFolder(), 'session.json')
  try {
    const s = JSON.parse(readFileSync(file, 'utf8'))
    if (s && typeof s === 'object') writeFileSync(file, JSON.stringify({ ...s, clean: true }))
  } catch {
    // No session file: autosave never started.
  }
}

function addRecent(path: string): void {
  const s = getSettings()
  s.recentFiles = [path, ...s.recentFiles.filter((p) => p !== path)].slice(0, 12)
  saveSettings(s)
}

function registerIpc(): void {
  ipcMain.handle('settings:get', () => getSettings())
  ipcMain.handle('license:get', () => getLicense())
  ipcMain.handle('license:activate', (_e, key: string) => activateLicense(String(key ?? '')))
  ipcMain.handle('license:check', () => checkLicense(true))
  ipcMain.handle('license:deactivate', () => deactivateLicense())
  ipcMain.handle('license:openLink', (_e, which: 'buy' | 'orders' | 'coffee') => {
    const v = getLicense()
    const url = which === 'buy' ? v.checkoutUrl : which === 'orders' ? v.myOrdersUrl : v.buyMeACoffeeUrl
    if (/^https:\/\//.test(url)) void shell.openExternal(url)
  })
  ipcMain.handle('ai:keyStatus', () => aiKeyStatus())
  ipcMain.handle('ai:setKey', (_e, id: AiProviderId, key: string) => setAiKey(id, key))
  ipcMain.handle('ai:chat', (_e, req: AiChatRequest) => aiChat(getSettings(), req))
  ipcMain.handle('ai:models', (_e, o: { provider: AiProviderId; baseUrl?: string; key?: string }) => aiListModels(getSettings(), o))
  ipcMain.handle('settings:set', (_e, patch: Partial<AppSettings>) => {
    const before = getSettings()
    const s = { ...before, ...patch }
    saveSettings(s)
    if (!!before.aiEnabled !== !!s.aiEnabled || !!before.aiLinkEnabled !== !!s.aiLinkEnabled || before.aiLinkPort !== s.aiLinkPort) syncLink()
    return s
  })
  ipcMain.handle('link:info', () => linkInfo())
  ipcMain.handle('link:resetToken', () => {
    resetMcpToken()
    return linkInfo()
  })
  ipcMain.on('link:result', (_e, id: number, result: McpToolResult) => {
    const p = linkCalls.get(id)
    if (!p) return
    linkCalls.delete(id)
    clearTimeout(p.timer)
    p.resolve(result)
  })

  ipcMain.handle('dialog:open', async (_e, kind: string, defaultPath?: string) => {
    if (!mainWindow) return null
    const res = await dialog.showOpenDialog(mainWindow, {
      properties: ['openFile'],
      filters: filtersFor(kind),
      defaultPath: defaultPath && existsSync(defaultPath) ? defaultPath : undefined
    })
    if (res.canceled || res.filePaths.length === 0) return null
    const path = res.filePaths[0]
    if (kind === 'livery') addRecent(path)
    return readFileResult(path)
  })

  ipcMain.handle('dialog:pickPath', async (_e, kind: string, defaultPath?: string) => {
    if (!mainWindow) return null
    const res = await dialog.showOpenDialog(mainWindow, {
      properties: ['openFile'],
      filters: filtersFor(kind),
      defaultPath: defaultPath && existsSync(defaultPath) ? defaultPath : undefined
    })
    if (res.canceled || res.filePaths.length === 0) return null
    return res.filePaths[0]
  })

  ipcMain.handle('dialog:pickFolder', async (_e, title: string, defaultPath?: string) => {
    if (!mainWindow) return null
    const res = await dialog.showOpenDialog(mainWindow, {
      title,
      properties: ['openDirectory', 'createDirectory'],
      defaultPath: defaultPath && existsSync(defaultPath) ? defaultPath : undefined
    })
    if (res.canceled || res.filePaths.length === 0) return null
    return res.filePaths[0]
  })

  ipcMain.handle('dialog:save', async (_e, defaultName: string, filters: FileFilter[], defaultDir?: string) => {
    if (!mainWindow) return null
    const dir = defaultDir && existsSync(defaultDir) ? defaultDir : app.getPath('documents')
    const res = await dialog.showSaveDialog(mainWindow, {
      defaultPath: join(dir, defaultName),
      filters
    })
    if (res.canceled || !res.filePath) return null
    return res.filePath
  })

  ipcMain.handle('dialog:message', async (_e, opts: Electron.MessageBoxOptions) => {
    if (!mainWindow) return { response: 0 }
    return dialog.showMessageBox(mainWindow, opts)
  })

  // A menu at the pointer; answers with the picked item's id, or null when it was closed.
  ipcMain.handle(
    'menu:popup',
    (e, items: PopupItem[]) =>
      new Promise<string | null>((resolve) => {
        const menu = Menu.buildFromTemplate(
          items.map((it): MenuItemConstructorOptions =>
            it.type === 'separator' ? { type: 'separator' } : { label: it.label, enabled: it.enabled !== false, click: () => resolve(it.id ?? null) }
          )
        )
        const win = BrowserWindow.fromWebContents(e.sender) ?? undefined
        // On some systems the click comes after the menu closes.
        menu.popup({ window: win, callback: () => setTimeout(() => resolve(null), 100) })
      })
  )

  // Search Commands: the menu's commands, and running one as if it was picked from the menu.
  ipcMain.handle('menu:commands', () => listMenuCommands())
  ipcMain.handle('menu:run', (e, id: string) => {
    const mi = searchableItems.get(id)
    if (!mi || !mi.enabled) return false
    const win = BrowserWindow.fromWebContents(e.sender) ?? mainWindow ?? undefined
    mi.click(undefined, win, e.sender)
    return true
  })

  ipcMain.handle('fs:read', async (_e, path: string) => readFileResult(path))
  ipcMain.handle('clipboard:writeImage', async (_e, png: Uint8Array) => writeClipboardImage(png))
  ipcMain.handle('clipboard:read', async () => readClipboard())
  ipcMain.handle('fs:exists', async (_e, path: string) => existsSync(path))
  ipcMain.handle('fs:write', async (_e, path: string, data: Uint8Array) => {
    mkdirSync(dirname(path), { recursive: true })
    await fsp.writeFile(path, data)
    return true
  })
  ipcMain.handle('view3d:on-top', (_e, on: boolean) => {
    if (!view3DWindow || view3DWindow.isDestroyed()) return false
    view3DWindow.setAlwaysOnTop(!!on, 'floating')
    return true
  })

  ipcMain.handle('fs:trash', async (_e, path: string) => {
    try {
      await shell.trashItem(path)
      return true
    } catch {
      return false
    }
  })
  // Deletes a copy in the Autosave folder (a name, not a path: nothing outside the folder).
  ipcMain.handle('autosave:remove', async (_e, name: string) => {
    if (typeof name !== 'string' || !name || basename(name) !== name || name.startsWith('.')) return false
    try {
      await fsp.rm(join(autosaveFolder(), name), { force: true })
      return true
    } catch {
      return false
    }
  })
  ipcMain.handle('fs:list', async (_e, folder: string, exts: string[]) => {
    try {
      const entries = await fsp.readdir(folder, { withFileTypes: true })
      const out: { path: string; name: string; size: number }[] = []
      for (const ent of entries) {
        if (!ent.isFile()) continue
        const ext = extname(ent.name).slice(1).toLowerCase()
        if (exts.length && !exts.includes(ext)) continue
        const p = join(folder, ent.name)
        const st = await fsp.stat(p)
        out.push({ path: p, name: ent.name, size: st.size })
      }
      return out.sort((a, b) => a.name.localeCompare(b.name))
    } catch {
      return []
    }
  })
  ipcMain.handle('fs:listDirs', async (_e, folder: string) => {
    try {
      const entries = await fsp.readdir(folder, { withFileTypes: true })
      return entries.filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => e.name).sort((a, b) => a.localeCompare(b))
    } catch {
      return []
    }
  })

  // The game's templates, then the ones downloaded from the template list.
  const lmuFolders = (): { source: TemplateSource; folder: string | null }[] => {
    const s = getSettings()
    return [
      { source: 'lmu', folder: s.templatesFolder ?? (s.lmuInstallPath ? join(s.lmuInstallPath, 'Support', 'LiveryTemplates') : null) },
      { source: 'lmu', folder: downloadsFolder() }
    ]
  }
  ipcMain.handle('fleet:list', () => bundled.cars)
  ipcMain.handle('templates:list', async () => {
    const folders: { source: TemplateSource; folder: string | null }[] = [
      { source: 'library', folder: libraryFolder() },
      ...lmuFolders(),
      { source: 'iracing', folder: getSettings().iracingTemplatesFolder }
    ]
    // One card per LMU template: the game's copy over a downloaded one.
    const lmu = new Set<string>()
    // Only Studio 397's official templates count as LMU; other files in those folders
    // (whatever else is in a folder the user pointed at) are left out.
    const official = officialTemplateSet(bundled.entries.map((e) => e.name), await knownFeedNames())
    const all = onlyOfficialLmu(await listTemplates(folders), official)
    for (const e of all) if (e.source === 'lmu' && e.folder !== downloadsFolder()) lmu.add(e.name.toLowerCase())
    const local = all.filter((e) => e.source !== 'lmu' || e.folder !== downloadsFolder() || !lmu.has(e.name.toLowerCase()))
    const have = new Set(local.filter(e => e.source === 'lmu').map(e => e.name.toLowerCase()))
    return local.concat(bundled.entries.filter(e => !have.has(e.name.toLowerCase())))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  })
  /** Templates in the template list that are not on disk. */
  ipcMain.handle('templates:feed', async (): Promise<TemplateEntry[]> => {
    if (bundled.entries.length) return []
    const feed = await templateFeed()
    if (!feed.length) return []
    const have = new Set((await listTemplates(lmuFolders())).map((e) => e.name.toLowerCase()))
    const dir = downloadsFolder()
    return feed
      .filter((t) => !have.has(t.name.toLowerCase()))
      .map((t) => ({ path: join(dir, t.file), name: t.name, source: 'lmu', folder: dir, size: t.size, mtime: 0, remote: { download: t.download } }))
  })
  ipcMain.handle('templates:download', (e, name: string) =>
    downloadTemplate(name, (p) => {
      if (!e.sender.isDestroyed()) e.sender.send('templates:progress', p)
    })
  )
  ipcMain.handle('stock:list', () => listStockLiveries())
  ipcMain.handle('stock:thumb', (_e, id: string) => stockThumbnail(id))
  ipcMain.handle('stock:get', (e, id: string) =>
    stockLiveryPath(id, (got, total) => {
      if (!e.sender.isDestroyed()) e.sender.send('templates:progress', { name: `stock:${id}`, got, total })
    })
  )
  ipcMain.handle('stock:cancel', (_e, id: string) => cancelStockLivery(id))
  ipcMain.handle('stock:installPack', (e) =>
    installStockPack((p) => {
      if (!e.sender.isDestroyed()) e.sender.send('stock:packProgress', p)
    })
  )
  ipcMain.handle('stock:packState', () => stockPackState())
  ipcMain.handle('stock:stopPack', () => stopStockPack())
  ipcMain.handle('stock:import', (_e, folder: string) => importStockFolder(folder))
  // Asset packs: picked .zip parts or folders, or paths given (dropped files).
  ipcMain.handle('packs:import', async (e, given?: string[]) => {
    const paths = given?.length ? given : await pickAssetPacks(mainWindow)
    if (!paths.length) return null
    try {
      return await importAssetPacks(paths, (p) => {
        if (!e.sender.isDestroyed()) e.sender.send('packs:progress', p)
      })
    } finally {
      bundled.reload()
      resetStockCatalog()
    }
  })
  ipcMain.handle('packs:cancel', () => cancelAssetPackImport())
  ipcMain.handle('stock:folder', () => stockFolder())
  ipcMain.handle('templates:cancelDownload', (_e, name: string) => cancelDownload(name))
  ipcMain.handle('templates:nameForHash', (_e, sha256: string) => feedNameForHash(sha256))
  ipcMain.handle('fs:sha256', (_e, path: string) => fileSha256(path))
  ipcMain.handle('templates:feedThumb', (_e, name: string) => feedThumbnail(name))
  ipcMain.handle('templates:thumb', (_e, path: string) => bundled.thumbnail(path) ?? templateThumbnail(path))
  ipcMain.handle('templates:saveThumb', (_e, path: string, png: Uint8Array) => saveTemplateThumbnail(path, png))
  ipcMain.handle('templates:add', (_e, path: string) => addToLibrary(path))
  ipcMain.handle('templates:remove', (_e, path: string) => removeFromLibrary(path))
  ipcMain.handle('templates:library', () => libraryFolder())
  ipcMain.handle('acc:list', () => listAccLibrary())
  ipcMain.handle('acc:importTemplate', (_e, modelType: number, path: string) => importAccTemplate(modelType, path))
  ipcMain.handle('acc:importModel', (_e, modelType: number, path: string) => importAccModel(modelType, path))
  ipcMain.handle('acc:remove', (_e, modelType: number, what: 'template' | 'model') => removeAccItem(modelType, what))
  ipcMain.handle('acc:folder', () => accRoot())
  ipcMain.handle('acc:findCustoms', () => findAccCustoms(accCustomsCandidates(app.getPath('documents'), homedir(), process.env)))
  const accIo: AccFileIo = {
    readdir: (d) => fsp.readdir(d),
    readFile: async (p) => new Uint8Array(await fsp.readFile(p)),
    writeFile: (p, data) => fsp.writeFile(p, data),
    mkdir: (d) => fsp.mkdir(d, { recursive: true }),
    rm: (p) => fsp.rm(p, { force: true }),
    join
  }
  ipcMain.handle('acc:install', (_e, req: AccInstallRequest) => installAccLivery(req, accIo))

  ipcMain.handle('iracing:paintFolder', () => {
    const s = getSettings()
    if (s.iracingPaintFolder && existsSync(s.iracingPaintFolder)) return s.iracingPaintFolder
    return findPaintFolder(paintFolderCandidates(app.getPath('documents'), app.getPath('home'), process.env))
  })
  ipcMain.handle('iracing:writeLive', (_e, folder: string, files: LiveFile[]) => livePaintWriter.write(folder, files))
  ipcMain.handle('iracing:tradingPaints', () => tradingPaintsRunning())
  ipcMain.handle('iracing:liveChanged', (_e, folder: string, names: string[]) => livePaintWriter.changedSince(folder, names))
  ipcMain.handle('iracing:restoreLive', (_e, folder: string, names: string[]) => livePaintWriter.restore(folder, names))
  ipcMain.handle('app:documents', () => app.getPath('documents'))
  ipcMain.handle('fonts:list', () => listImportedFonts())
  ipcMain.handle('fonts:import', () => importFonts(mainWindow))
  ipcMain.handle('fonts:showFolder', () => showFontsFolder())

  ipcMain.handle('logos:list', () => listLogos())
  ipcMain.handle('logos:import', async (_e, company: string) => addLogos(company, await pickLogoFiles(mainWindow)))
  ipcMain.handle('logos:add', (_e, company: string, paths: string[]) => addLogos(company, paths))
  ipcMain.handle('logos:save', (_e, company: string, variant: string, ext: string, data: Uint8Array) => saveLogo(company, variant, ext, data))
  ipcMain.handle('logos:move', (_e, path: string, company: string, variant: string) => moveLogo(path, company, variant))
  ipcMain.handle('logos:remove', (_e, path: string) => removeLogo(path))
  ipcMain.handle('logos:renameCompany', (_e, from: string, to: string) => renameCompany(from, to))
  ipcMain.handle('logos:importPack', async (_e, folder: boolean) => {
    const p = await pickLogoPack(mainWindow, folder)
    return p ? importLogoPack(p) : null
  })
  ipcMain.handle('logos:folder', () => logosFolder())
  ipcMain.handle('shell:showItem', (_e, path: string) => shell.showItemInFolder(path))
  ipcMain.handle('shell:openPath', (_e, path: string) => shell.openPath(path))
  ipcMain.handle('shell:tradingPaintsUpload', () => shell.openExternal('https://www.tradingpaints.com/upload'))

  ipcMain.handle('recent:add', (_e, path: string) => addRecent(path))

  ipcMain.handle('lmu:detect', async () => {
    const found = await detectLmuInstall()
    if (found) {
      const s = getSettings()
      if (!s.lmuInstallPath) {
        s.lmuInstallPath = found
        saveSettings(s)
      }
    }
    return found
  })

  ipcMain.handle('lmu:export', async (_e, req: LmuExportRequest) => {
    mkdirSync(req.folder, { recursive: true })
    const liveryPath = join(req.folder, `${req.baseName}.tga`)
    await fsp.writeFile(liveryPath, req.livery)
    let regionPath: string | null = null
    if (req.region) {
      regionPath = join(req.folder, `${req.baseName}_region.tga`)
      await fsp.writeFile(regionPath, req.region)
    }
    return { liveryPath, regionPath }
  })

  ipcMain.handle('watch:start', (_e, path: string | string[]) => {
    watcher.watch(path, (changed) => mainWindow?.webContents.send('watch:changed', changed))
    return true
  })
  ipcMain.handle('watch:stop', () => {
    watcher.stop()
    return true
  })

  ipcMain.handle('app:setDirty', (_e, dirty: boolean) => {
    documentDirty = dirty
  })
  ipcMain.handle('app:setTitle', (_e, title: string) => {
    mainWindow?.setTitle(title)
  })
  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    platform: process.platform,
    userData: app.getPath('userData'),
    resources: app.isPackaged ? process.resourcesPath : join(__dirname, '../../resources')
  }))
  ipcMain.handle('app:takePendingOpen', () => {
    const p = pendingOpenPath
    pendingOpenPath = null
    return p
  })

  ipcMain.handle('livelink:status', () => liveLink?.status())
  ipcMain.handle('livelink:send', (_e, msg: unknown) => liveLink?.broadcast(msg))

  ipcMain.handle('psplugin:install', async () => {
    // The plugin ships inside the app's resources. Copy it somewhere the user can reach,
    // then reveal it: Photoshop installs a .ccx by double-click, or loads the folder from
    // the UXP Developer Tool.
    const src = app.isPackaged
      ? join(process.resourcesPath, 'photoshop-plugin')
      : join(__dirname, '../../resources/photoshop-plugin')
    const dest = join(app.getPath('documents'), 'Liveryhaus', 'Photoshop Plugin')
    await fsp.mkdir(dest, { recursive: true })
    await copyDir(src, dest)
    shell.openPath(dest)
    return dest
  })
}

async function copyDir(src: string, dest: string): Promise<void> {
  await fsp.mkdir(dest, { recursive: true })
  for (const ent of await fsp.readdir(src, { withFileTypes: true })) {
    const s = join(src, ent.name)
    const d = join(dest, ent.name)
    if (ent.isDirectory()) await copyDir(s, d)
    else await fsp.copyFile(s, d)
  }
}

// ---------------------------------------------------------------- Claude link (MCP)

const LINK_PORT = 39798
const linkCalls = new Map<number, { resolve: (r: McpToolResult) => void; timer: NodeJS.Timeout }>()
let linkCallId = 0

/** Asks the app window to run a link tool and waits for the answer. */
function runLinkTool(name: string, args: Record<string, unknown>): Promise<McpToolResult> {
  const win = mainWindow
  if (!win || win.isDestroyed()) return Promise.resolve({ content: [{ type: 'text', text: 'The Liveryhaus window is closed.' }], isError: true })
  if (!name.startsWith('_') && !isPro())
    return Promise.resolve({ content: [{ type: 'text', text: 'The Claude link needs Liveryhaus Pro. Unlock it in Liveryhaus under Help > License.' }], isError: true })
  const id = ++linkCallId
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      linkCalls.delete(id)
      resolve({ content: [{ type: 'text', text: 'Liveryhaus took too long to answer.' }], isError: true })
    }, 180_000)
    linkCalls.set(id, { resolve, timer })
    win.webContents.send('link:call', id, name, args)
  })
}

function linkInfo(): ReturnType<typeof mcpLinkInfo> {
  const s = getSettings()
  const portable = !!process.env.PORTABLE_EXECUTABLE_FILE
  return mcpLinkInfo(app.getPath('userData'), s.aiLinkPort ?? LINK_PORT, !!(s.aiEnabled && s.aiLinkEnabled), process.execPath, portable)
}

/** Starts or stops the link to match the settings. */
function syncLink(): void {
  const s = getSettings()
  if (s.aiEnabled && s.aiLinkEnabled)
    startMcp({
      userData: app.getPath('userData'),
      port: s.aiLinkPort ?? LINK_PORT,
      appVersion: app.getVersion(),
      run: runLinkTool,
      planFormat: async () => {
        const r = await runLinkTool('_plan_format', {})
        return r.content[0]?.type === 'text' ? r.content[0].text : ''
      },
      onStatus: () => mainWindow?.webContents.send('link:status', linkInfo())
    })
  else stopMcp()
}

function startLiveLink(): void {
  const port = getSettings().liveLinkPort
  liveLink = new LiveLinkServer(port, {
    onFrame: (header, pixels) => mainWindow?.webContents.send('livelink:frame', header, pixels),
    onStatus: (status) => mainWindow?.webContents.send('livelink:status', status)
  })
  liveLink.start()
}

migrateLegacyUserData()
const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', (_e, argv) => {
    const file = argv.find((a) => /\.(psd|tga|png|jpe?g)$/i.test(a))
    if (file && mainWindow) mainWindow.webContents.send('app:openPath', file)
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  app.on('open-file', (e, path) => {
    e.preventDefault()
    if (mainWindow) mainWindow.webContents.send('app:openPath', path)
    else pendingOpenPath = path
  })

  app.whenReady().then(() => {
    // Test builds stop after their last day and point to the download page for a newer one.
    // LIVERYHAUS_TODAY (YYYY-MM-DD) fakes the date, only when running from source.
    const fake = !app.isPackaged && process.env.LIVERYHAUS_TODAY
    const now = fake ? new Date(`${fake}T12:00:00`) : new Date()
    if (buildExpired(RELEASE_STAGE, TEST_BUILD_LAST_DAY, now)) {
      const choice = dialog.showMessageBoxSync({
        type: 'info',
        title: 'Liveryhaus',
        message: `This Liveryhaus ${RELEASE_STAGE} has expired`,
        detail: `Test builds stop working after their last day, and this one ended on ${lastDayText(TEST_BUILD_LAST_DAY)}. Download the newest build from the Liveryhaus site. Your files and settings stay where they are.`,
        buttons: ['Open Download Page', 'Quit'],
        defaultId: 0,
        cancelId: 1
      })
      if (choice === 0) void shell.openExternal(DOWNLOAD_PAGE)
      setTimeout(() => app.quit(), choice === 0 ? 1500 : 0)
      return
    }
    migrateLegacyDocuments()
    loadSettings(app.getPath('userData'))
    loadAiKeys(app.getPath('userData'))
    const argFile = process.argv.slice(1).find((a) => /\.(psd|tga|png|jpe?g)$/i.test(a))
    if (argFile) pendingOpenPath = argFile
    allowLocalFonts()
    registerIpc()
    initLicense({ userData: app.getPath('userData'), onChange: (view) => mainWindow?.webContents.send('license:changed', view) })
    buildMenu()
    createWindow()
    syncLink()
    startLiveLink()
    initUpdater({ window: () => mainWindow, checkOnStart: () => getSettings().checkForUpdates !== false })
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('window-all-closed', () => {
    watcher.stop()
    liveLink?.stop()
    if (!isMac) {
      stopLicense()
      stopUpdater()
      app.quit()
    }
  })
}
