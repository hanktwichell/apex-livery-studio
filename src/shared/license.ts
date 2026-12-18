/**
 * Liveryhaus Pro: the store settings, the features Pro unlocks, and what the app is told about
 * the license on this computer.
 *
 * Keys are sold and made by the Polar store (polar.sh, merchant of record). The app only uses
 * Polar's public license key API (activate, validate, deactivate under /customer-portal), which
 * needs no token. A Polar access token must never be added here or anywhere else in the app or
 * in a public repo.
 *
 * Everything in STORE is public information (the organization ID is part of every checkout).
 */
export const STORE = {
  /**
   * Turns the paywall on for the full release. Keep this false until Hank says to switch it on.
   * Alpha and beta builds ignore it and never paywall anything (src/shared/releaseStage.ts).
   */
  paywallEnabled: false,
  /** The Polar organization's ID (Settings > General, "Organization ID"). Needed to check keys. */
  organizationId: '',
  /** The License Keys benefit's ID on the Pro product. Set = keys for other products are refused. */
  benefitId: '',
  /** Where "Buy Pro" goes: the product's checkout link (Products > Checkout Links). Empty = the store page. */
  checkoutUrl: '',
  /** The store's own page, such as https://polar.sh/liveryhaus. */
  storeUrl: '',
  /** Where buyers find their keys again (the customer portal, signed in by email code). */
  myOrdersUrl: '',
  /** Optional donations. Never unlocks or gates anything. Empty hides the link. */
  buyMeACoffeeUrl: '',
  /** Polar's public license key API. The sandbox (test mode) is https://sandbox-api.polar.sh/v1/customer-portal/license-keys. */
  licenseApi: 'https://api.polar.sh/v1/customer-portal/license-keys',
  /** How long Pro keeps working with no successful check (the computer offline). */
  graceDays: 180,
  /** How often the app re-checks the key quietly when it can reach the internet. */
  recheckDays: 14,
  /** Computers one key can be signed in on at once (set on the License Keys benefit in Polar). */
  activationLimit: 2
}

/**
 * Features that need Pro once the paywall is on (Hank, Dec 18: only these four).
 * Preset Design Elements and Shapes, Livery Colors, Copy Layer to Other Side, Race Numbers on Car and
 * Update Template stay free. Exporting is never on this list.
 */
export const PRO_FEATURES = {
  'paint-3d': 'Painting and placing on the 3D car',
  'photo-mode': 'Photo Mode (pictures up to 4K)',
  'team-set': 'Team Set (driver names, numbers and one file per driver)',
  'livery-assistant': 'Livery Assistant and the Claude link'
} as const

export type ProFeature = keyof typeof PRO_FEATURES

/** What the License screen shows. Never holds the full key. */
export interface LicenseView {
  /** Pro features work: the paywall is off, or this computer has an active license. */
  pro: boolean
  /** The paywall is on in this build. */
  paywall: boolean
  /**
   * none: no key on this computer. active: signed in. offline-expired: no check for longer than
   * the grace period, so Pro is paused until the app can reach the license server once.
   */
  state: 'none' | 'active' | 'offline-expired'
  /** The key with all but the last 4 characters hidden. */
  keyHint?: string
  email?: string
  customerName?: string
  productName?: string
  /** This computer's name as the store sees it. */
  instanceName?: string
  activationLimit?: number
  activatedAt?: string
  lastCheckedAt?: string
  /** When Pro stops working if the app can't check the key before then. */
  graceUntil?: string
  /** A note from the last check, such as why a key was removed. */
  message?: string
  checkoutUrl: string
  myOrdersUrl: string
  buyMeACoffeeUrl: string
}

/** The answer to activate, check and sign out. */
export interface LicenseResult {
  ok: boolean
  error?: string
  view: LicenseView
}
