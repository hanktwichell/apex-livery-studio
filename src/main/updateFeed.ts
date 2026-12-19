/**
 * Where the app looks for updates, and the small pieces of update logic that need no Electron.
 *
 * Every build from main is published twice: as its own release (alpha-<run number>) and into a
 * feed release for its stage (update-feed-alpha). The feed holds latest.yml for Windows,
 * latest-mac.yml for macOS and the newest Windows installer, so the app always reads the same
 * address. The Build workflow writes the feed; see .github/workflows/build.yml.
 */

/** Builds and the update feed are published here, a public repo, so the app's own repo can be private. */
export const UPDATE_REPO = 'hanktwichell/liveryhaus-distribution'

/** Stage names, earliest first. A build of one stage also feeds every earlier stage. */
export const STAGE_ORDER = ['alpha', 'beta', 'stable'] as const
export type FeedStage = (typeof STAGE_ORDER)[number]

/** The feed a build of this release stage reads ('' is the full release). */
export function feedStage(releaseStage: string): FeedStage {
  return releaseStage === 'alpha' || releaseStage === 'beta' ? releaseStage : 'stable'
}

export function feedTag(releaseStage: string): string {
  return `update-feed-${feedStage(releaseStage)}`
}

export function feedUrl(releaseStage: string, repo = UPDATE_REPO): string {
  return `https://github.com/${repo}/releases/download/${feedTag(releaseStage)}/`
}

export function releasesPage(repo = UPDATE_REPO): string {
  return `https://github.com/${repo}/releases`
}

/**
 * How this copy of the app can update itself.
 * - install: the Windows installer build; downloads in the background and restarts to update.
 * - prompt: macOS (not code signed, so it can't replace itself), the Windows portable exe and
 *   Linux; tells the user and opens the download page.
 * - off: not a packaged build.
 */
export type UpdateMode = 'install' | 'prompt' | 'off'

export function updateMode(o: { platform: string; packaged: boolean; portableDir?: string }): UpdateMode {
  if (!o.packaged) return 'off'
  if (o.platform === 'win32' && !o.portableDir) return 'install'
  return 'prompt'
}

/** The feed file this platform reads. */
export function channelFile(platform: string): string {
  if (platform === 'darwin') return 'latest-mac.yml'
  if (platform === 'linux') return 'latest-linux.yml'
  return 'latest.yml'
}

export interface FeedInfo {
  version: string
  /** The release page of that build, when the feed names it. */
  releasePage: string | null
  /** The release's name ("alpha 130"), when the feed names it. */
  releaseName: string | null
}

/** Reads the top-level keys this app needs from an electron-builder latest*.yml. */
export function parseFeed(text: string): FeedInfo | null {
  const key = (name: string): string | null => {
    const m = new RegExp(`^${name}:[ \\t]*(.*)$`, 'm').exec(text)
    if (!m) return null
    const v = m[1].trim().replace(/^(['"])(.*)\1$/, '$2')
    return v || null
  }
  const version = key('version')
  if (!version || !/^\d+\.\d+\.\d+/.test(version)) return null
  const page = key('releasePage')
  return {
    version,
    releasePage: page && /^https:\/\/github\.com\//.test(page) ? page : null,
    releaseName: key('releaseName')
  }
}

/** Compares x.y.z versions; a pre-release (1.0.0-rc) sorts before its release. */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string): { nums: number[]; pre: string } => {
    const [core, ...rest] = v.trim().replace(/^v/, '').split('-')
    const nums = core.split('.').map((n) => parseInt(n, 10) || 0)
    while (nums.length < 3) nums.push(0)
    return { nums, pre: rest.join('-') }
  }
  const x = parse(a)
  const y = parse(b)
  for (let i = 0; i < 3; i++) if (x.nums[i] !== y.nums[i]) return x.nums[i] < y.nums[i] ? -1 : 1
  if (x.pre === y.pre) return 0
  if (!x.pre) return 1
  if (!y.pre) return -1
  return x.pre < y.pre ? -1 : 1
}

export function isNewer(latest: string, current: string): boolean {
  return compareVersions(latest, current) > 0
}
