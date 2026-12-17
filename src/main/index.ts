import { app, BrowserWindow, dialog, ipcMain, Menu, shell, MenuItemConstructorOptions } from 'electron'
import { join, basename, dirname, extname } from 'path'
import { promises as fsp, existsSync, mkdirSync } from 'fs'
import { loadSettings, saveSettings, getSettings } from './settings'
import { detectLmuInstall } from './lmu'
import { FileWatcher } from './watcher'
import { LiveLinkServer } from './livelink'
import type { AppSettings, FileFilter, LmuExportRequest, MenuCommand } from '../shared/ipc'

let mainWindow: BrowserWindow | null = null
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
    label,
    accelerator,
    click: () => sendCommand(cmd)
  })
  const template: MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: 'appMenu' as const }] : []),
    {
      label: 'File',
      submenu: [
        item('New From Demo Car', 'new-demo'),
        item('New Blank Livery (4096 x 4096)', 'new-blank', 'CmdOrCtrl+N'),
        { type: 'separator' },
        item('Open...', 'open', 'CmdOrCtrl+O'),
        item('Open LMU Template...', 'open-template', 'CmdOrCtrl+Shift+O'),
        { type: 'separator' },
        item('Save PSD', 'save', 'CmdOrCtrl+S'),
        item('Save PSD As...', 'save-as', 'CmdOrCtrl+Shift+S'),
        { type: 'separator' },
        item('Export to Le Mans Ultimate...', 'export-lmu', 'CmdOrCtrl+Shift+E'),
        item('Quick Export to Le Mans Ultimate', 'export-lmu-quick', 'CmdOrCtrl+E'),
        item('Export Livery Image (TGA, PNG, JPG, WebP)...', 'export-image', 'CmdOrCtrl+Alt+Shift+E'),
        item('Export Region Map...', 'export-region'),
        { type: 'separator' },
        item('Follow Photoshop File (live 3D on save)...', 'follow-file', 'CmdOrCtrl+L'),
        item('Stop Following', 'stop-follow'),
        item('Install Photoshop Live Link Plugin...', 'install-ps-plugin'),
        { type: 'separator' },
        item('Place Image as Layer...', 'import-image', 'CmdOrCtrl+Shift+P'),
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
        item('Fill With Foreground Colour', 'fill-fg', 'Alt+Backspace'),
        { type: 'separator' },
        item('Free Transform', 'free-transform', 'CmdOrCtrl+T'),
        item('Flip Horizontal', 'flip-h'),
        item('Flip Vertical', 'flip-v'),
        item('Rotate 90° Clockwise', 'rotate-cw'),
        item('Rotate 90° Counter Clockwise', 'rotate-ccw')
      ]
    },
    {
      label: 'Layer',
      submenu: [
        item('New Layer', 'new-layer', 'CmdOrCtrl+Shift+N'),
        item('New Fill Layer (Foreground Colour)', 'new-fill'),
        item('New Group', 'new-group'),
        item('Group Layer', 'group-layer', 'CmdOrCtrl+G'),
        item('Duplicate Layer / Layer Via Copy', 'duplicate-layer', 'CmdOrCtrl+J'),
        item('Delete Layer', 'delete-layer'),
        { type: 'separator' },
        item('Add Layer Mask', 'add-mask'),
        item('Delete Layer Mask', 'delete-mask'),
        item('Rasterize Layer', 'rasterize'),
        item('Merge Down', 'merge-down', 'CmdOrCtrl+Alt+E'),
        { type: 'separator' },
        item('Bring Forward', 'bring-forward', 'CmdOrCtrl+]'),
        item('Send Backward', 'send-backward', 'CmdOrCtrl+['),
        { type: 'separator' },
        item('Create Region Group', 'create-region'),
        item('Generate Wire and Mask Layers From Model', 'generate-guides')
      ]
    },
    {
      label: 'Select',
      submenu: [
        item('All', 'select-all', 'CmdOrCtrl+A'),
        item('Deselect', 'deselect', 'CmdOrCtrl+D'),
        item('Inverse', 'invert-selection', 'CmdOrCtrl+Shift+I')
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
        item('Show Region Map', 'toggle-region-view', 'CmdOrCtrl+R'),
        item('Show Model UV Wireframe', 'toggle-uv-wire', 'CmdOrCtrl+Shift+W'),
        item('Reset 3D Camera', 'reset-3d-view', 'CmdOrCtrl+Shift+R'),
        item('Save 3D Screenshot...', 'screenshot-3d'),
        { type: 'separator' },
        { role: 'togglefullscreen' },
        { role: 'toggleDevTools' }
      ]
    },
    {
      label: 'Help',
      submenu: [
        item('About LMU Paint Booth', 'about'),
        {
          label: 'Project Page',
          click: () => shell.openExternal('https://github.com/hanktwichell/le-mans-ultimate-paint-booth')
        }
      ]
    }
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1680,
    height: 1020,
    minWidth: 1100,
    minHeight: 700,
    show: false,
    backgroundColor: '#16181c',
    title: 'LMU Paint Booth',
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

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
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
        { name: 'Livery files', extensions: ['psd', 'tga', 'png', 'jpg', 'jpeg', 'webp', 'bmp'] },
        { name: 'Photoshop', extensions: ['psd'] },
        { name: 'Targa', extensions: ['tga'] },
        { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp'] }
      ]
    case 'image':
      return [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'tga', 'svg', 'gif'] }]
    case 'model':
      return [{ name: '3D models', extensions: ['glb', 'gltf', 'obj', 'fbx'] }]
    case 'psd':
      return [{ name: 'Photoshop', extensions: ['psd'] }]
    default:
      return []
  }
}

async function readFileResult(path: string): Promise<{ path: string; name: string; data: Uint8Array }> {
  const buf = await fsp.readFile(path)
  return { path, name: basename(path), data: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength) }
}

function addRecent(path: string): void {
  const s = getSettings()
  s.recentFiles = [path, ...s.recentFiles.filter((p) => p !== path)].slice(0, 12)
  saveSettings(s)
}

function registerIpc(): void {
  ipcMain.handle('settings:get', () => getSettings())
  ipcMain.handle('settings:set', (_e, patch: Partial<AppSettings>) => {
    const s = { ...getSettings(), ...patch }
    saveSettings(s)
    return s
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

  ipcMain.handle('fs:read', async (_e, path: string) => readFileResult(path))
  ipcMain.handle('fs:exists', async (_e, path: string) => existsSync(path))
  ipcMain.handle('fs:write', async (_e, path: string, data: Uint8Array) => {
    mkdirSync(dirname(path), { recursive: true })
    await fsp.writeFile(path, data)
    return true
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
  ipcMain.handle('shell:showItem', (_e, path: string) => shell.showItemInFolder(path))
  ipcMain.handle('shell:openPath', (_e, path: string) => shell.openPath(path))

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
    const dest = join(app.getPath('documents'), 'LMU Paint Booth', 'Photoshop Plugin')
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

function startLiveLink(): void {
  const port = getSettings().liveLinkPort
  liveLink = new LiveLinkServer(port, {
    onFrame: (header, pixels) => mainWindow?.webContents.send('livelink:frame', header, pixels),
    onStatus: (status) => mainWindow?.webContents.send('livelink:status', status)
  })
  liveLink.start()
}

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
    loadSettings(app.getPath('userData'))
    const argFile = process.argv.slice(1).find((a) => /\.(psd|tga|png|jpe?g)$/i.test(a))
    if (argFile) pendingOpenPath = argFile
    registerIpc()
    buildMenu()
    createWindow()
    startLiveLink()
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('window-all-closed', () => {
    watcher.stop()
    liveLink?.stop()
    if (!isMac) app.quit()
  })
}
