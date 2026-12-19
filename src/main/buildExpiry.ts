// Test builds (alpha and beta) stop running after TEST_BUILD_LAST_DAY. Pure code, no imports,
// so the Node tests can load it; index.ts passes in the stage, date and clock.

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
