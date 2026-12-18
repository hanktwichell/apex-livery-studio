import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import {
  PolarLicenseClient,
  afterValidate,
  friendlyError,
  keyHint,
  licenseView,
  paywallForStage,
  recheckDue,
  recordFromActivation,
  signRecord,
  verifySigned,
  wrongProduct,
  type StoreConfig
} from '../src/main/licenseCore.ts'
import { STORE, PRO_FEATURES } from '../src/shared/license.ts'
// @ts-expect-error plain JS test server
import { startMockLicenseServer, MOCK_BENEFIT_ID, MOCK_ORG_ID } from '../tools/license-mock/server.mjs'

const DAY = 86400000
const cfg = (o: Partial<StoreConfig> = {}): StoreConfig => ({ ...STORE, paywallEnabled: true, organizationId: MOCK_ORG_ID, benefitId: MOCK_BENEFIT_ID, ...o })

test('the shipped config keeps the paywall off and has no secret in it', () => {
  assert.equal(STORE.paywallEnabled, false)
  assert.equal(STORE.licenseApi, 'https://api.polar.sh/v1/customer-portal/license-keys')
  assert.equal(STORE.activationLimit, 2)
  assert.ok(!JSON.stringify(STORE).match(/polar_oat|polar_pat|eyJ|sk_|api_key|secret|token/i))
  assert.ok(!Object.values(PRO_FEATURES).some((f) => /export/i.test(f)), 'exporting is never a Pro feature')
})

test('alpha and beta builds never paywall; only the full release follows the switch', () => {
  assert.equal(paywallForStage('alpha', true), false)
  assert.equal(paywallForStage('beta', true), false)
  assert.equal(paywallForStage('', true), true)
  assert.equal(paywallForStage('', false), false)
})

test('with the paywall off everything works, signed in or not', () => {
  assert.equal(licenseView(null, cfg({ paywallEnabled: false })).pro, true)
  assert.equal(licenseView(null, cfg()).pro, false)
})

test('the signed file fails if edited or read with another computer secret', () => {
  const rec = recordFromActivation('LH-TEST-PRO-0001', { id: 'i1', label: 'PC', license_key: { status: 'granted', limit_activations: 2, benefit_id: MOCK_BENEFIT_ID } })
  const secret = randomBytes(32)
  const signed = signRecord(rec, secret)
  assert.deepEqual(verifySigned(JSON.parse(JSON.stringify(signed)), secret), rec)
  assert.equal(verifySigned(signed, randomBytes(32)), null)
  const edited = JSON.parse(JSON.stringify(signed))
  edited.record.lastCheckedAt = '2099-01-01T00:00:00.000Z'
  assert.equal(verifySigned(edited, secret), null)
  assert.equal(verifySigned({ v: 1, record: rec, sig: 'x' }, secret), null)
  assert.equal(verifySigned(null, secret), null)
})

test('Pro keeps working offline for the grace period, then pauses', () => {
  const now = Date.parse('2026-12-18T12:00:00Z')
  const rec = { ...recordFromActivation('K-1234', {}, new Date(now)) }
  assert.equal(licenseView(rec, cfg(), now + 179 * DAY).pro, true)
  assert.equal(licenseView(rec, cfg(), now + 179 * DAY).state, 'active')
  const late = licenseView(rec, cfg(), now + 181 * DAY)
  assert.equal(late.pro, false)
  assert.equal(late.state, 'offline-expired')
  assert.equal(licenseView(rec, cfg({ paywallEnabled: false }), now + 400 * DAY).pro, true)
  assert.equal(recheckDue(rec, cfg(), now + 13 * DAY), false)
  assert.equal(recheckDue(rec, cfg(), now + 14 * DAY), true)
  assert.equal(recheckDue(rec, cfg(), now - DAY), true, 'a clock set back forces a check')
  assert.equal(late.keyHint, '****-1234')
  assert.equal(keyHint('abc'), '****')
})

test('activate, validate and deactivate against the mock license server', async () => {
  const m = await startMockLicenseServer()
  try {
    const c = new PolarLicenseClient(m.base, MOCK_ORG_ID)
    const a = await c.activate('LH-TEST-PRO-0001', 'Hank Mac (Mac)')
    assert.equal(a.kind, 'ok')
    if (a.kind !== 'ok') return
    assert.equal(wrongProduct(a.data, cfg()), null)
    const rec = recordFromActivation('LH-TEST-PRO-0001', a.data)
    assert.equal(rec.email, 'driver@example.com')
    assert.equal(rec.activationLimit, 2)

    // Second computer works, third is refused with a clear message.
    const b = await c.activate('LH-TEST-PRO-0001', 'Hank PC (Windows)')
    assert.equal(b.kind, 'ok')
    const third = await c.activate('LH-TEST-PRO-0001', 'Laptop (Windows)')
    assert.equal(third.kind, 'rejected')
    if (third.kind === 'rejected') assert.match(friendlyError(third.error, 2, third.status), /already signed in on 2 computers/)

    // Signing out frees a slot.
    if (b.kind === 'ok') assert.equal((await c.deactivate('LH-TEST-PRO-0001', b.data.id!)).kind, 'ok')
    assert.equal((await c.activate('LH-TEST-PRO-0001', 'Laptop (Windows)')).kind, 'ok')

    // A routine check keeps the record and moves the check date.
    const old = { ...rec, lastCheckedAt: '2026-01-01T00:00:00.000Z' }
    const v = afterValidate(old, await c.validate(rec.key, rec.instanceId, MOCK_BENEFIT_ID), cfg())
    assert.ok(v.record)
    assert.notEqual(v.record!.lastCheckedAt, old.lastCheckedAt)

    // Disabled in the dashboard: the next check removes Pro.
    await fetch(`${m.admin}/disable?key=LH-TEST-PRO-0001`)
    const d = afterValidate(rec, await c.validate(rec.key, rec.instanceId), cfg())
    assert.equal(d.record, null)
    assert.match(d.message ?? '', /turned off|disabled/)

    // Validating with the benefit ID refuses another product's key on the server too.
    const o2 = await c.activate('LH-TEST-OTHER-0001', 'y')
    if (o2.kind === 'ok') {
      const ov = await c.validate('LH-TEST-OTHER-0001', o2.data.id!, MOCK_BENEFIT_ID)
      assert.equal(ov.kind, 'rejected')
      if (ov.kind === 'rejected') assert.match(friendlyError(ov.error, 2, ov.status), /different product/)
    }
    // A wrong organization finds nothing.
    assert.equal((await new PolarLicenseClient(m.base, '00000000-0000-4000-8000-000000000999').activate('LH-TEST-PRO-0002', 'z')).kind, 'rejected')

    // Unknown, disabled and other-product keys.
    const nf = await c.activate('NOPE', 'x')
    assert.equal(nf.kind, 'rejected')
    if (nf.kind === 'rejected') assert.match(friendlyError(nf.error, 2, nf.status), /wasn't found/)
    const dk = await c.activate('LH-TEST-DISABLED-01', 'x')
    assert.equal(dk.kind, 'rejected')
    if (dk.kind === 'rejected') assert.match(friendlyError(dk.error, 2, dk.status), /turned off/)
    const other = await c.activate('LH-TEST-OTHER-0001', 'x')
    assert.equal(other.kind, 'ok')
    if (other.kind === 'ok') assert.match(wrongProduct(other.data, cfg()) ?? '', /different product/)
    assert.equal(wrongProduct(other.kind === 'ok' ? other.data : {}, cfg({ benefitId: '' })), null)

    // A computer signed out from the dashboard loses Pro at its next check.
    const p2 = await c.activate('LH-TEST-PRO-0002', 'Friend PC')
    if (p2.kind !== 'ok') throw new Error('activate failed')
    const r2 = recordFromActivation('LH-TEST-PRO-0002', p2.data)
    await fetch(`${m.admin}/remove-instance?id=${r2.instanceId}`)
    assert.equal(afterValidate(r2, await c.validate(r2.key, r2.instanceId), cfg()).record, null)

    // No connection never removes a license.
    m.setOffline(true)
    const off = await c.validate(r2.key, r2.instanceId)
    assert.equal(off.kind, 'network')
    assert.deepEqual(afterValidate(r2, off, cfg()).record, r2)
    // The key never goes to the log in full.
    assert.ok(m.log.every((l: { fields: { key?: string } }) => !l.fields.key || l.fields.key.startsWith('...')))
  } finally {
    await m.close()
  }
})

test('a server that cannot be reached is a network error, not a rejection', async () => {
  const c = new PolarLicenseClient('http://127.0.0.1:9/v1/customer-portal/license-keys', MOCK_ORG_ID, undefined, 2000)
  const r = await c.validate('K', 'I')
  assert.equal(r.kind, 'network')
  const busy = new PolarLicenseClient('http://x/v1/customer-portal/license-keys', MOCK_ORG_ID, async () => ({ status: 503, text: async () => '' }))
  assert.equal((await busy.activate('K', 'I')).kind, 'network')
})
