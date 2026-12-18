import { app, BrowserWindow, dialog, net, shell } from 'electron'
import { NsisUpdater } from 'electron-updater'
import { RELEASE_STAGE } from '../shared/releaseStage'
import { channelFile, feedUrl, isNewer, parseFeed, releasesPage, updateMode, type UpdateMode } from './updateFeed'

/**
 * In-app updates.
 * Windows installer: checks the feed, downloads the new installer in the background, then offers
 * "Restart to Update" (or installs when the app next quits).
 * macOS, the Windows portable exe and Linux: the app isn't code signed (macOS) or has no
 * installer to run (portable), so it says a new version is out and opens its download page.
 */

const CHECK_EVERY_MS = 6 * 60 * 60 * 1000
const FIRST_CHECK_MS = Number(process.env.APEX_UPDATE_FIRST_CHECK_MS) || 15 * 1000
/** For testing against another feed (a folder served over http with a latest*.yml). */
const FEED = process.env.APEX_UPDATE_FEED_URL || feedUrl(RELEASE_STAGE)

let mode: UpdateMode = 'off'
let getWindow: () => BrowserWindow | null = () => null
let nsis: NsisUpdater | null = null
let timer: NodeJS.Timeout | null = null
let checking = false
/** The manual check waiting on the installer updater's answer. */
let manualCheck = false
/** A downloaded version waiting for a restart. */
let readyVersion: string | null = null
/** Versions the user said "Later" to in this session: not asked again until the next start. */
const postponed = new Set<string>()

function showBox(opts: Electron.MessageBoxOptions): Promise<Electron.MessageBoxReturnValue> {
  const win = getWindow()
  return win && !win.isDestroyed() ? dialog.showMessageBox(win, opts) : dialog.showMessageBox(opts)
}

export function initUpdater(o: { window: () => BrowserWindow | null; checkOnStart: () => boolean }): void {
  getWindow = o.window
  mode = updateMode({ platform: process.platform, packaged: app.isPackaged, portableDir: process.env.PORTABLE_EXECUTABLE_DIR })
  if (mode === 'off') return
  if (mode === 'install') setUpInstaller()
  timer = setInterval(() => {
    if (o.checkOnStart()) void checkForUpdates(false)
  }, CHECK_EVERY_MS)
  setTimeout(() => {
    if (o.checkOnStart()) void checkForUpdates(false)
  }, FIRST_CHECK_MS)
}

export function stopUpdater(): void {
  if (timer) clearInterval(timer)
  timer = null
}

function setUpInstaller(): void {
  const u = new NsisUpdater({ provider: 'generic', url: FEED })
  u.autoDownload = true
  u.autoInstallOnAppQuit = true
  u.logger = null
  u.on('update-available', (info) => {
    if (manualCheck) {
      manualCheck = false
      void showBox({
        type: 'info',
        message: `Apex Livery Studio ${info.version} is downloading.`,
        detail: 'You will be asked to restart when it is ready. You can keep working.'
      })
    }
  })
  u.on('update-not-available', () => {
    if (manualCheck) {
      manualCheck = false
      void upToDate()
    }
  })
  u.on('error', (err) => {
    console.error('Update failed', err)
    if (manualCheck) {
      manualCheck = false
      void checkFailed(err)
    }
  })
  u.on('update-downloaded', (info) => {
    readyVersion = info.version
    void askToRestart(info.version)
  })
  nsis = u
}

async function askToRestart(version: string): Promise<void> {
  if (postponed.has(version)) return
  const { response } = await showBox({
    type: 'info',
    buttons: ['Restart to Update', 'Later'],
    defaultId: 0,
    cancelId: 1,
    message: `Apex Livery Studio ${version} is ready to install.`,
    detail: 'Restart now to update, or it will install the next time you quit.'
  })
  if (response === 0) {
    // Closing the window still asks about unsaved changes; if the user cancels, the update
    // installs when the app next quits.
    setImmediate(() => nsis?.quitAndInstall(true, true))
  } else {
    postponed.add(version)
  }
}

function upToDate(): Promise<Electron.MessageBoxReturnValue> {
  return showBox({ type: 'info', message: 'Apex Livery Studio is up to date.', detail: `You have version ${app.getVersion()}.` })
}

function checkFailed(err: unknown): Promise<Electron.MessageBoxReturnValue> {
  return showBox({
    type: 'warning',
    message: 'Could not check for updates.',
    detail: `Check your internet connection and try again.\n\n${err instanceof Error ? err.message : String(err)}`
  })
}

/** Checks the feed. `manual` is the Help menu item: it always answers, even when there is nothing new. */
export async function checkForUpdates(manual: boolean): Promise<void> {
  if (mode === 'off') {
    if (manual) {
      await showBox({ type: 'info', message: 'Updates are checked in the installed app only.', detail: 'This copy is running from source.' })
    }
    return
  }
  if (mode === 'install') {
    if (!nsis) return
    if (readyVersion) {
      if (manual) postponed.delete(readyVersion)
      return askToRestart(readyVersion)
    }
    if (manual) manualCheck = true
    try {
      await nsis.checkForUpdates()
    } catch {
      // Reported by the 'error' event.
    }
    return
  }
  if (checking) return
  checking = true
  try {
    const res = await net.fetch(FEED.replace(/\/?$/, '/') + channelFile(process.platform), { cache: 'no-store' })
    if (!res.ok) throw new Error(`The update feed answered ${res.status}.`)
    const info = parseFeed(await res.text())
    if (!info) throw new Error('The update feed could not be read.')
    if (!isNewer(info.version, app.getVersion())) {
      if (manual) await upToDate()
      return
    }
    if (!manual && postponed.has(info.version)) return
    const { response } = await showBox({
      type: 'info',
      buttons: ['Open Download Page', 'Later'],
      defaultId: 0,
      cancelId: 1,
      message: `Apex Livery Studio ${info.version} is available.`,
      detail:
        `You have version ${app.getVersion()}. ` +
        (process.platform === 'darwin'
          ? 'Download the dmg for your Mac (arm64 for Apple silicon, x64 for Intel) and drag the app into Applications to replace this one.'
          : process.platform === 'win32'
            ? 'Download the new portable exe, or the installer to get updates without downloading them yourself.'
            : 'Download the new version from the release page.')
    })
    if (response === 0) void shell.openExternal(info.releasePage ?? releasesPage())
    else postponed.add(info.version)
  } catch (err) {
    console.error('Update check failed', err)
    if (manual) await checkFailed(err)
  } finally {
    checking = false
  }
}
