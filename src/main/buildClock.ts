/**
 * Runs the test build expiry (buildExpiry.ts) in the main process: gets a trusted date online,
 * keeps the signed clock file, and shows the expired and check-in messages. The full release
 * (RELEASE_STAGE '') returns at once and never calls the network for this.
 *
 * File in userData: test-build-clock.json, signed with this computer's secret (deviceSecret.ts).
 */
import { app, dialog, net, shell } from 'electron'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { DOWNLOAD_PAGE, RELEASE_STAGE, TEST_BUILD_LAST_DAY } from '../shared/releaseStage'
import { checkInText, clockVerdict, lastDayText, parseServerDate, signClock, verifyClock, type ClockState, type ClockVerdict } from './buildExpiry'
import { loadDeviceSecret } from './deviceSecret'

/** HTTPS servers whose Date header is trusted. Any one answering is enough. */
const TIME_SOURCES = ['https://github.com/', 'https://api.polar.sh/', 'https://hanktwichell.github.io/liveryhaus-distribution/']
const TIMEOUT_MS = 6000
/** While the app runs, it checks again this often. */
const RECHECK_MS = 3 * 3600 * 1000

let timer: NodeJS.Timeout | null = null
/** Local clock and monotonic time when the state was last saved, so time moves on while running. */
let savedAt = { state: null as ClockState | null, mono: 0 }

function clockFile(): string {
  return join(app.getPath('userData'), 'test-build-clock.json')
}

function readState(): ClockState | null {
  try {
    if (!existsSync(clockFile())) return null
    return verifyClock(JSON.parse(readFileSync(clockFile(), 'utf8')), loadDeviceSecret(app.getPath('userData')))
  } catch {
    return null
  }
}

function writeState(state: ClockState): void {
  savedAt = { state, mono: performance.now() }
  try {
    writeFileSync(clockFile(), JSON.stringify(signClock(state, loadDeviceSecret(app.getPath('userData')))))
  } catch {
    // A read-only profile: the next launch asks for a check-in, which still works.
  }
}

async function dateFrom(url: string, get: typeof fetch): Promise<number> {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), TIMEOUT_MS)
  try {
    const res = await get(url, { method: 'HEAD', cache: 'no-store', signal: ctl.signal })
    const d = parseServerDate(res.headers.get('date'))
    if (d === null) throw new Error('no date')
    return d
  } finally {
    clearTimeout(t)
  }
}

/**
 * The date from a trusted server, or null offline. Node's own fetch comes first: it trusts only
 * the certificates Node ships with, so a certificate added to the computer can't fake the
 * servers. Electron's net (system proxy and certificates) is the fallback for proxy networks.
 */
export async function onlineTime(): Promise<number | null> {
  const fakeOffline = !app.isPackaged && process.env.LIVERYHAUS_OFFLINE === '1'
  if (fakeOffline) return null
  for (const get of [fetch, net.fetch.bind(net) as unknown as typeof fetch]) {
    try {
      return await Promise.any(TIME_SOURCES.map((u) => dateFrom(u, get)))
    } catch {
      // Try the next way.
    }
  }
  return null
}

/** The computer's clock, moved on by time the app has been running since the last save. */
function localNow(): number {
  const fake = !app.isPackaged && process.env.LIVERYHAUS_TODAY
  if (fake) return new Date(`${fake}T12:00:00`).getTime()
  const now = Date.now()
  const s = savedAt.state
  return s ? Math.max(now, s.latestSeen + (performance.now() - savedAt.mono)) : now
}

async function verdict(launch: boolean, online?: number | null): Promise<ClockVerdict> {
  const fake = !app.isPackaged && process.env.LIVERYHAUS_TODAY
  const trusted = fake ? localNow() : online !== undefined ? online : await onlineTime()
  return clockVerdict({ stage: RELEASE_STAGE, lastDay: TEST_BUILD_LAST_DAY, localNow: localNow(), onlineNow: trusted, saved: readState(), launch })
}

function showExpired(): void {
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
  setTimeout(() => app.exit(0), choice === 0 ? 1500 : 0)
}

/**
 * Checks at launch. Resolves true when the app may open; otherwise it has shown the message and
 * is quitting. The full release resolves true at once.
 *
 * When the saved state says all is well, the app opens straight away and the online check runs
 * behind it, so a slow network never holds up the window. If that check finds the build has run
 * out (the clock was set back), the expired message shows and the app quits a moment after
 * opening. Otherwise the app waits for the online check before it opens.
 */
export async function testBuildMayRun(): Promise<boolean> {
  if (!RELEASE_STAGE || !TEST_BUILD_LAST_DAY) return true
  const quick = await verdict(true, null)
  if (quick.status === 'ok') {
    writeState(quick.state)
    void onlineTime().then((t) => {
      if (t === null) return
      void verdict(false, t).then((v) => {
        writeState(v.state!)
        if (v.status === 'expired') showExpired()
      })
    })
    startRechecks()
    return true
  }
  for (;;) {
    const v = await verdict(false)
    if (v.state) writeState(v.state)
    if (v.status === 'ok') {
      startRechecks()
      return true
    }
    if (v.status === 'expired') {
      showExpired()
      return false
    }
    const text = checkInText(v.reason, RELEASE_STAGE)
    const choice = dialog.showMessageBoxSync({
      type: 'info',
      title: 'Liveryhaus',
      message: text.message,
      detail: text.detail,
      buttons: ['Try Again', 'Quit'],
      defaultId: 0,
      cancelId: 1
    })
    if (choice !== 0) {
      setTimeout(() => app.exit(0), 0)
      return false
    }
  }
}

/**
 * While running: keeps the saved time moving, so a clock set back between sessions is caught.
 * It never closes the app mid-session (no lost work); a build that ran out stops at next launch.
 */
function startRechecks(): void {
  if (timer) return
  timer = setInterval(() => {
    void verdict(false).then((v) => {
      if (v.state) writeState(v.state)
    })
  }, RECHECK_MS)
  timer.unref?.()
}

export function stopRechecks(): void {
  if (timer) clearInterval(timer)
  timer = null
}
