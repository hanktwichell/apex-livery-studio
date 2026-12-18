/**
 * The Pro license logic that needs no Electron, so tests can run it with plain Node.
 *
 * - PolarLicenseClient talks to Polar's public license key API (the customer portal's activate,
 *   validate and deactivate). Those calls need only the buyer's key and the store's public
 *   organization ID, never an access token.
 * - The record of an activated key is kept in a signed file (HMAC-SHA256 with a secret that only
 *   this computer can read), so editing the file or copying it to another computer drops Pro.
 * - licenseView works out what the License screen shows and whether Pro features work, offline.
 *
 * A failed connection never removes a license. Only the license server saying the key or this
 * computer's activation is no longer valid does (a disabled, expired or refunded key, or a
 * computer signed out from the store's dashboard).
 */
import { createHmac, timingSafeEqual } from 'crypto'
import type { LicenseView } from '../shared/license'

const DAY = 24 * 60 * 60 * 1000

export interface StoreConfig {
  paywallEnabled: boolean
  organizationId: string
  benefitId: string
  checkoutUrl: string
  storeUrl: string
  myOrdersUrl: string
  buyMeACoffeeUrl: string
  licenseApi: string
  graceDays: number
  recheckDays: number
  activationLimit: number
}

/** What is kept on this computer for an activated key. */
export interface LicenseRecord {
  key: string
  instanceId: string
  instanceName: string
  status: string
  email: string
  customerName: string
  productName: string
  benefitId: string
  activationLimit: number
  activatedAt: string
  lastCheckedAt: string
}

export interface SignedLicense {
  v: 1
  record: LicenseRecord
  sig: string
}

function canonical(record: LicenseRecord): string {
  return JSON.stringify(Object.keys(record).sort().map((k) => [k, record[k as keyof LicenseRecord]]))
}

export function signRecord(record: LicenseRecord, secret: Buffer): SignedLicense {
  const sig = createHmac('sha256', secret).update(canonical(record)).digest('base64')
  return { v: 1, record, sig }
}

/** The record if the file is whole and was signed on this computer, otherwise null. */
export function verifySigned(data: unknown, secret: Buffer): LicenseRecord | null {
  const s = data as SignedLicense | null
  if (!s || s.v !== 1 || typeof s.sig !== 'string' || !s.record || typeof s.record.key !== 'string') return null
  const want = createHmac('sha256', secret).update(canonical(s.record)).digest()
  const got = Buffer.from(s.sig, 'base64')
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null
  return s.record
}

/** "XXXX-...-1A2B": enough to tell keys apart, never the whole key. */
export function keyHint(key: string): string {
  const k = key.trim()
  return k.length <= 4 ? '****' : `****-${k.slice(-4)}`
}

/** What the License screen shows and whether Pro features work right now. */
export function licenseView(record: LicenseRecord | null, cfg: StoreConfig, now = Date.now(), message?: string): LicenseView {
  const base = {
    paywall: cfg.paywallEnabled,
    checkoutUrl: cfg.checkoutUrl || cfg.storeUrl,
    myOrdersUrl: cfg.myOrdersUrl,
    buyMeACoffeeUrl: cfg.buyMeACoffeeUrl,
    message
  }
  if (!record) return { ...base, pro: !cfg.paywallEnabled, state: 'none' }
  const checked = Date.parse(record.lastCheckedAt) || 0
  const graceUntil = checked + cfg.graceDays * DAY
  const fresh = now <= graceUntil
  return {
    ...base,
    pro: fresh || !cfg.paywallEnabled,
    state: fresh ? 'active' : 'offline-expired',
    keyHint: keyHint(record.key),
    email: record.email,
    customerName: record.customerName,
    productName: record.productName,
    instanceName: record.instanceName,
    activationLimit: record.activationLimit,
    activatedAt: record.activatedAt,
    lastCheckedAt: record.lastCheckedAt,
    graceUntil: new Date(graceUntil).toISOString()
  }
}

/** True when the key should be checked again (quietly, in the background). */
export function recheckDue(record: LicenseRecord, cfg: StoreConfig, now = Date.now()): boolean {
  const checked = Date.parse(record.lastCheckedAt) || 0
  return now - checked >= cfg.recheckDays * DAY || now < checked
}

// ---- Polar license key API ----

interface PolarKey {
  id?: string
  benefit_id?: string
  key?: string
  display_key?: string
  status?: string
  limit_activations?: number | null
  expires_at?: string | null
  customer?: { email?: string | null; name?: string | null } | null
}
/** activate answers with the activation and its key; validate with the key and its activation. */
export interface PolarResponse extends PolarKey {
  label?: string
  license_key?: PolarKey
  activation?: { id?: string; label?: string } | null
  error?: string
  detail?: string | unknown
}

/** The key's details from either answer. */
export function keyOf(data: PolarResponse): PolarKey {
  return data.license_key ?? data
}

/**
 * How a call went. network: the server could not be reached (or answered with a server error),
 * so nothing is known about the key. rejected: the server answered and said no.
 */
export type CallResult = { kind: 'ok'; data: PolarResponse } | { kind: 'rejected'; status: number; error: string; data: PolarResponse } | { kind: 'network'; error: string }

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ status: number; text(): Promise<string> }>

/**
 * Whether the paywall is on for a build of this release stage. Alpha and beta builds never
 * paywall anything (Hank, Dec 18); the full release ('') follows STORE.paywallEnabled.
 */
export function paywallForStage(stage: string, paywallEnabled: boolean): boolean {
  return stage === '' && paywallEnabled
}

export class PolarLicenseClient {
  private base: string
  private org: string
  private fetchImpl: FetchLike
  private timeoutMs: number

  constructor(base: string, organizationId: string, fetchImpl: FetchLike = fetch as unknown as FetchLike, timeoutMs = 15000) {
    this.base = base
    this.org = organizationId
    this.fetchImpl = fetchImpl
    this.timeoutMs = timeoutMs
  }

  private async post(path: 'activate' | 'validate' | 'deactivate', fields: Record<string, unknown>): Promise<CallResult> {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), this.timeoutMs)
    try {
      const res = await this.fetchImpl(`${this.base.replace(/\/+$/, '')}/${path}`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...fields, organization_id: this.org }),
        signal: ctrl.signal
      })
      if (res.status >= 500 || res.status === 429) return { kind: 'network', error: `The license server is busy (HTTP ${res.status}). Try again in a minute.` }
      let data: PolarResponse = {}
      const text = await res.text()
      if (text) {
        try {
          data = JSON.parse(text) as PolarResponse
        } catch {
          return { kind: 'network', error: `The license server sent an answer Liveryhaus can't read (HTTP ${res.status}).` }
        }
      }
      if (res.status >= 200 && res.status < 300) return { kind: 'ok', data }
      const detail = typeof data.detail === 'string' ? data.detail : ''
      return { kind: 'rejected', status: res.status, error: detail || data.error || `The license server said no (HTTP ${res.status}).`, data }
    } catch (err) {
      const e = err as Error
      return { kind: 'network', error: e.name === 'AbortError' ? 'The license server took too long to answer.' : "Couldn't reach the license server. Check the internet connection." }
    } finally {
      clearTimeout(timer)
    }
  }

  activate(key: string, label: string): Promise<CallResult> {
    return this.post('activate', { key, label, meta: { app: 'Liveryhaus' } })
  }
  /** benefitId makes the server refuse keys for other products. */
  validate(key: string, activationId: string, benefitId?: string): Promise<CallResult> {
    return this.post('validate', { key, activation_id: activationId, ...(benefitId ? { benefit_id: benefitId } : {}) })
  }
  deactivate(key: string, activationId: string): Promise<CallResult> {
    return this.post('deactivate', { key, activation_id: activationId })
  }
}

/** Why a key for another product is refused, or null when it is a Liveryhaus Pro key. */
export function wrongProduct(data: PolarResponse, cfg: StoreConfig): string | null {
  const k = keyOf(data)
  if (cfg.benefitId && k.benefit_id !== cfg.benefitId) return 'This key is for a different product, not Liveryhaus Pro.'
  return null
}

/** Plain words for the license API's errors. */
export function friendlyError(error: string, limit?: number | null, status?: number): string {
  const e = error.toLowerCase()
  if (e.includes('activation limit')) return `This key is already signed in on ${limit || 2} computers. Sign out on one of them (Help > License...) and try again.`
  if (e.includes('does not support activations')) return "This key can't be used here. Contact Liveryhaus support."
  if (e.includes('no longer active') || e.includes('revoked') || e.includes('disabled')) return 'This key has been turned off by the store.'
  if (e.includes('expired')) return 'This key has expired.'
  if (e.includes('benefit')) return 'This key is for a different product, not Liveryhaus Pro.'
  if (status === 404 || e.includes('not found')) return "That key wasn't found. Check it against the email from the store."
  if (status === 422) return "That doesn't look like a license key. Check it against the email from the store."
  return error
}

/** The record to keep after a successful activation. */
export function recordFromActivation(key: string, data: PolarResponse, now = new Date()): LicenseRecord {
  const k = keyOf(data)
  return {
    key,
    instanceId: data.id && data.license_key ? data.id : '',
    instanceName: data.label ?? '',
    status: k.status ?? 'granted',
    email: k.customer?.email ?? '',
    customerName: k.customer?.name ?? '',
    productName: 'Liveryhaus Pro',
    benefitId: k.benefit_id ?? '',
    activationLimit: k.limit_activations ?? 0,
    activatedAt: now.toISOString(),
    lastCheckedAt: now.toISOString()
  }
}

/**
 * What a background check means for the stored record: keep it with a new check time, keep it
 * unchanged (no answer), or drop it (the server says it is no longer valid here).
 */
export function afterValidate(record: LicenseRecord, res: CallResult, cfg: StoreConfig, now = new Date()): { record: LicenseRecord | null; message?: string } {
  if (res.kind === 'network') return { record }
  if (res.kind === 'ok') {
    const bad = wrongProduct(res.data, cfg)
    if (bad) return { record: null, message: bad }
    const k = keyOf(res.data)
    const status = k.status ?? record.status
    if (status !== 'granted') return { record: null, message: `Liveryhaus Pro was removed from this computer: ${friendlyError(status).replace(/\.$/, '')}.` }
    return {
      record: {
        ...record,
        status,
        activationLimit: k.limit_activations ?? record.activationLimit,
        email: k.customer?.email ?? record.email,
        customerName: k.customer?.name ?? record.customerName,
        lastCheckedAt: now.toISOString()
      }
    }
  }
  // The server answered no: the key was revoked, disabled or expired, or this computer was signed out.
  if (res.status === 404 || res.status === 403 || res.status === 400)
    return { record: null, message: `Liveryhaus Pro was removed from this computer: ${friendlyError(res.error === 'Not found' || res.error === 'ResourceNotFound' ? 'This computer was signed out of the key' : res.error, null, res.status).replace(/\.$/, '')}.` }
  return { record }
}
