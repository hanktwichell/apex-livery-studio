/**
 * Liveryhaus Pro in the main process: keeps this computer's license, talks to the license
 * server (Polar), and tells the window when anything changes. The logic is in licenseCore.ts.
 *
 * Files in userData:
 * - license.json: the signed record of the activated key (no record = not signed in).
 * - license-secret: the signing secret, encrypted with the system keychain (safeStorage).
 */
import { app, safeStorage } from 'electron'
import { randomBytes, createHash } from 'crypto'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { hostname, userInfo } from 'os'
import { join } from 'path'
import { STORE, type LicenseResult, type LicenseView } from '../shared/license'
import { RELEASE_STAGE } from '../shared/releaseStage'
import {
  PolarLicenseClient,
  afterValidate,
  friendlyError,
  licenseView,
  paywallForStage,
  recheckDue,
  recordFromActivation,
  signRecord,
  verifySigned,
  wrongProduct,
  type LicenseRecord,
  type StoreConfig
} from './licenseCore'

let userData = ''
let secret: Buffer | null = null
let record: LicenseRecord | null = null
let lastMessage: string | undefined
let notify: (view: LicenseView) => void = () => {}
let timer: NodeJS.Timeout | null = null
let checking: Promise<LicenseResult> | null = null

/**
 * The store settings. Alpha and beta builds never have the paywall on, whatever STORE says
 * (Hank, Dec 18: the paywall only comes on with the full release). A test server and the paywall
 * switch can be set from the environment only when running from source (npm run dev, tests),
 * never in a packaged build.
 */
export function storeConfig(): StoreConfig {
  const cfg: StoreConfig = { ...STORE, paywallEnabled: paywallForStage(RELEASE_STAGE, STORE.paywallEnabled) }
  if (!app.isPackaged) {
    const env = process.env
    if (env.LIVERYHAUS_LICENSE_API) cfg.licenseApi = env.LIVERYHAUS_LICENSE_API
    if (env.LIVERYHAUS_PAYWALL) cfg.paywallEnabled = env.LIVERYHAUS_PAYWALL === '1'
    if (env.LIVERYHAUS_ORG_ID) cfg.organizationId = env.LIVERYHAUS_ORG_ID
    if (env.LIVERYHAUS_BENEFIT_ID) cfg.benefitId = env.LIVERYHAUS_BENEFIT_ID
    if (env.LIVERYHAUS_CHECKOUT_URL) cfg.checkoutUrl = env.LIVERYHAUS_CHECKOUT_URL
    if (env.LIVERYHAUS_BMC_URL) cfg.buyMeACoffeeUrl = env.LIVERYHAUS_BMC_URL
  }
  return cfg
}

function client(): PolarLicenseClient {
  const cfg = storeConfig()
  return new PolarLicenseClient(cfg.licenseApi, cfg.organizationId)
}

/** The signing secret: random, kept encrypted by the system keychain so it only works here. */
function loadSecret(): Buffer {
  const file = join(userData, 'license-secret')
  const fallback = (): Buffer =>
    // No keychain (some Linux setups): a secret tied to this computer and user account.
    createHash('sha256').update(`liveryhaus|${hostname()}|${userInfo().username}|${userData}`).digest()
  if (!safeStorage.isEncryptionAvailable()) return fallback()
  try {
    if (existsSync(file)) return Buffer.from(safeStorage.decryptString(readFileSync(file)), 'base64')
  } catch {
    // Made on another computer or user account: start over (the license file won't verify).
  }
  const s = randomBytes(32)
  writeFileSync(file, safeStorage.encryptString(s.toString('base64')))
  return s
}

function licenseFile(): string {
  return join(userData, 'license.json')
}

function save(next: LicenseRecord | null): void {
  record = next
  if (!next) rmSync(licenseFile(), { force: true })
  else writeFileSync(licenseFile(), JSON.stringify(signRecord(next, secret!), null, 1))
}

/** This computer's name in the store's dashboard, so a buyer can tell their computers apart. */
function instanceName(): string {
  const os = process.platform === 'darwin' ? 'Mac' : process.platform === 'win32' ? 'Windows' : 'Linux'
  return `${hostname().replace(/\.local$/, '')} (${os})`.slice(0, 120)
}

export function getLicense(): LicenseView {
  return licenseView(record, storeConfig(), Date.now(), lastMessage)
}

/** Pro features work (always true while the paywall is off). */
export function isPro(): boolean {
  return getLicense().pro
}

function changed(): LicenseView {
  const v = getLicense()
  notify(v)
  return v
}

export async function activateLicense(rawKey: string): Promise<LicenseResult> {
  const key = rawKey.trim()
  if (!key) return { ok: false, error: 'Paste your license key first.', view: getLicense() }
  if (!storeConfig().organizationId) return { ok: false, error: "The Liveryhaus store isn't open yet, so keys can't be checked in this build.", view: getLicense() }
  if (record && record.key === key) return checkLicense(true)
  const res = await client().activate(key, instanceName())
  if (res.kind === 'network') return { ok: false, error: res.error, view: getLicense() }
  if (res.kind === 'rejected') return { ok: false, error: friendlyError(res.error, storeConfig().activationLimit, res.status), view: getLicense() }
  const cfg = storeConfig()
  const bad = wrongProduct(res.data, cfg)
  if (bad) {
    // Free the slot this just took on the other product's key.
    if (res.data.id) void client().deactivate(key, res.data.id)
    return { ok: false, error: bad, view: getLicense() }
  }
  // Signed in with a new key: sign the old one out first so it doesn't keep a slot.
  if (record) await client().deactivate(record.key, record.instanceId)
  lastMessage = undefined
  save(recordFromActivation(key, res.data))
  return { ok: true, view: changed() }
}

/** Checks the key with the server. A failed connection changes nothing. */
export function checkLicense(force = false): Promise<LicenseResult> {
  if (checking) return checking
  checking = (async (): Promise<LicenseResult> => {
    const r = record
    if (!r) return { ok: true, view: getLicense() }
    if (!force && !recheckDue(r, storeConfig())) return { ok: true, view: getLicense() }
    const res = await client().validate(r.key, r.instanceId, storeConfig().benefitId)
    const next = afterValidate(r, res, storeConfig())
    if (res.kind === 'network') return { ok: false, error: res.error, view: getLicense() }
    lastMessage = next.message
    save(next.record)
    return { ok: !!next.record, error: next.message, view: changed() }
  })().finally(() => {
    checking = null
  })
  return checking
}

/** Signs this computer out and frees its slot on the key. Needs the internet. */
export async function deactivateLicense(): Promise<LicenseResult> {
  const r = record
  if (!r) return { ok: true, view: getLicense() }
  const res = await client().deactivate(r.key, r.instanceId)
  if (res.kind === 'network') return { ok: false, error: `${res.error} This computer is still signed in.`, view: getLicense() }
  // Rejected usually means the slot was already freed from the dashboard; sign out here as well.
  lastMessage = undefined
  save(null)
  return { ok: true, view: changed() }
}

/** Loads the stored license and checks it now and then in the background. */
export function initLicense(o: { userData: string; onChange: (view: LicenseView) => void }): void {
  userData = o.userData
  notify = o.onChange
  secret = loadSecret()
  try {
    record = existsSync(licenseFile()) ? verifySigned(JSON.parse(readFileSync(licenseFile(), 'utf8')), secret) : null
  } catch {
    record = null
  }
  if (!record && existsSync(licenseFile())) {
    lastMessage = 'The saved license on this computer could not be read. Enter your key again.'
    rmSync(licenseFile(), { force: true })
  }
  const quietCheck = (): void => void checkLicense(false)
  setTimeout(quietCheck, 15_000)
  timer = setInterval(quietCheck, 6 * 60 * 60 * 1000)
  timer.unref?.()
}

export function stopLicense(): void {
  if (timer) clearInterval(timer)
  timer = null
}
