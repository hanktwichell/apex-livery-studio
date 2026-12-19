// Test builds (alpha and beta) stop running after TEST_BUILD_LAST_DAY. Pure code (only Node's
// crypto), so the Node tests can load it; buildClock.ts passes in the stage, date, and clocks.
//
// The computer's clock alone is easy to fool by setting the date back, so (Hank, Dec 19):
// 1. Trusted time: at launch the app reads the date from HTTPS servers (GitHub, Polar) and
//    trusts that over the computer's clock whenever it gets it.
// 2. No going back: a signed file remembers the latest time the app has seen. Time never moves
//    backward from there, and a clock set earlier than it asks for a check-in.
// 3. Check-ins: without a trusted time for CHECK_IN_DAYS days (or CHECK_IN_LAUNCHES launches),
//    the app asks to go online once before it opens. A first launch also needs to go online.
// The full release (stage '') skips all of this and never touches the network for it.
import { createHmac, timingSafeEqual } from 'crypto'

const DAY = 24 * 3600 * 1000

/** Days a test build may run without getting the date online. */
export const CHECK_IN_DAYS = 7
/** Launches a test build may make without getting the date online. */
export const CHECK_IN_LAUNCHES = 40
/** How far back the clock may move before it counts as set back (clock fixes are seconds). */
export const CLOCK_BACK_SLACK_MS = 3600 * 1000

/** The moment a build with this last day stops working: midnight local time after that day. */
export function expiryMoment(lastDay: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(lastDay.trim())
  if (!m) return null
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1, 0, 0, 0, 0)
}

/** True when this build should refuse to run. The full release (stage '') never expires. */
export function buildExpired(stage: string, lastDay: string, now: Date): boolean {
  if (!stage) return false
  const end = expiryMoment(lastDay)
  return !!end && now.getTime() >= end.getTime()
}

/** "January 15, 2027" for the message. */
export function lastDayText(lastDay: string): string {
  const end = expiryMoment(lastDay)
  if (!end) return lastDay
  const day = new Date(end.getTime() - 12 * 3600 * 1000)
  return day.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
}

/** What the app remembers between launches (all times are ms since 1970). */
export interface ClockState {
  /** The latest time this build has seen, trusted or not. Time never goes back from here. */
  latestSeen: number
  /** The trusted (online) time of the last check-in. */
  lastCheckIn: number
  /** Launches since that check-in. */
  launchesSinceCheckIn: number
}

interface SignedClock {
  v: 1
  state: ClockState
  sig: string
}

function canonical(s: ClockState): string {
  return `liveryhaus-clock|${s.latestSeen}|${s.lastCheckIn}|${s.launchesSinceCheckIn}`
}

export function signClock(state: ClockState, secret: Buffer): SignedClock {
  return { v: 1, state, sig: createHmac('sha256', secret).update(canonical(state)).digest('base64') }
}

/** The state if the file is whole and was signed on this computer, otherwise null. */
export function verifyClock(data: unknown, secret: Buffer): ClockState | null {
  const s = data as SignedClock | null
  if (!s || s.v !== 1 || typeof s.sig !== 'string' || !s.state) return null
  const { latestSeen, lastCheckIn, launchesSinceCheckIn } = s.state
  if (![latestSeen, lastCheckIn, launchesSinceCheckIn].every((n) => Number.isFinite(n) && n >= 0)) return null
  const want = createHmac('sha256', secret).update(canonical(s.state)).digest()
  const got = Buffer.from(s.sig, 'base64')
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null
  return { latestSeen, lastCheckIn, launchesSinceCheckIn }
}

/** Reads a server's Date header ("Sat, 19 Dec 2026 05:04:38 GMT"); null when missing or silly. */
export function parseServerDate(header: string | null | undefined): number | null {
  if (!header) return null
  const t = Date.parse(header)
  // Anything before this feature was written is a broken or fake server.
  if (!Number.isFinite(t) || t < Date.UTC(2026, 11, 1)) return null
  return t
}

export type ClockVerdict =
  | { status: 'ok'; state: ClockState }
  | { status: 'expired'; state: ClockState }
  /** Needs a trusted time before it may run: first launch, clock set back, or too long offline. */
  | { status: 'check-in'; reason: 'first-launch' | 'clock-back' | 'too-long-offline'; state: ClockState | null }

export interface ClockInput {
  stage: string
  lastDay: string
  /** The computer's clock. */
  localNow: number
  /** The trusted time from a server, or null when none could be reached. */
  onlineNow: number | null
  /** What was saved last time (null when missing, unsigned, or edited). */
  saved: ClockState | null
  /** True for a launch (counts toward CHECK_IN_LAUNCHES); false for a check while running. */
  launch: boolean
}

/**
 * Decides whether a test build may run. Never says no to the full release, and never says no
 * because of the network alone while the check-in window is open.
 */
export function clockVerdict(i: ClockInput): ClockVerdict {
  const end = expiryMoment(i.lastDay)
  if (!i.stage || !end) {
    const t = i.onlineNow ?? i.localNow
    return { status: 'ok', state: { latestSeen: t, lastCheckIn: i.onlineNow ?? 0, launchesSinceCheckIn: 0 } }
  }

  if (i.onlineNow !== null) {
    // A trusted time settles everything, including a computer clock that was wrong either way.
    const state: ClockState = { latestSeen: i.onlineNow, lastCheckIn: i.onlineNow, launchesSinceCheckIn: 0 }
    return { status: i.onlineNow >= end.getTime() ? 'expired' : 'ok', state }
  }

  const saved = i.saved
  if (!saved) return { status: 'check-in', reason: 'first-launch', state: null }

  // Time never moves back: the latest time ever seen is a floor, whatever the clock says.
  const now = Math.max(i.localNow, saved.latestSeen)
  const state: ClockState = {
    latestSeen: now,
    lastCheckIn: saved.lastCheckIn,
    launchesSinceCheckIn: saved.launchesSinceCheckIn + (i.launch ? 1 : 0)
  }
  if (now >= end.getTime()) return { status: 'expired', state }
  if (i.localNow < saved.latestSeen - CLOCK_BACK_SLACK_MS) return { status: 'check-in', reason: 'clock-back', state }
  if (now - saved.lastCheckIn > CHECK_IN_DAYS * DAY || state.launchesSinceCheckIn > CHECK_IN_LAUNCHES) {
    return { status: 'check-in', reason: 'too-long-offline', state }
  }
  return { status: 'ok', state }
}

/** The words for a check-in dialog. */
export function checkInText(reason: 'first-launch' | 'clock-back' | 'too-long-offline', stage: string): { message: string; detail: string } {
  const tail = 'Connect this computer to the internet and choose Try Again. Your files and settings stay where they are.'
  if (reason === 'clock-back') {
    return {
      message: "Your computer's date looks wrong",
      detail: `The clock is set earlier than the last time Liveryhaus ran. Set the correct date, or go online so this ${stage} can check the date itself. ${tail}`
    }
  }
  if (reason === 'first-launch') {
    return {
      message: `Go online to start this Liveryhaus ${stage}`,
      detail: `Test builds check the date online the first time they open, and at least once every ${CHECK_IN_DAYS} days after that. ${tail}`
    }
  }
  return {
    message: `Go online to keep using this Liveryhaus ${stage}`,
    detail: `Test builds check the date online at least once every ${CHECK_IN_DAYS} days, and this one hasn't been able to for a while. ${tail}`
  }
}
