// A stand-in for Polar's public license key API, for testing the License screen without a store.
// It answers /v1/customer-portal/license-keys/activate, /validate and /deactivate with the same
// shapes and status codes as Polar (checked against polarsource/polar server/polar/license_key),
// keeps everything in memory, and has /_admin calls so a test can disable a key or sign a
// computer out "from the dashboard".
//
//   node tools/license-mock/server.mjs [port]
//   LIVERYHAUS_LICENSE_API=http://127.0.0.1:8787/v1/customer-portal/license-keys \
//   LIVERYHAUS_ORG_ID=00000000-0000-4000-8000-000000000001 LIVERYHAUS_PAYWALL=1 npm run dev
//
// Keys it knows (organization MOCK_ORG_ID, Pro benefit MOCK_BENEFIT_ID unless noted):
//   LH-TEST-PRO-0001      Pro, 2 computers
//   LH-TEST-PRO-0002      Pro, 2 computers
//   LH-TEST-DISABLED-01   disabled in the dashboard
//   LH-TEST-OTHER-0001    a key for another product (another benefit)
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'

export const MOCK_ORG_ID = '00000000-0000-4000-8000-000000000001'
export const MOCK_BENEFIT_ID = '00000000-0000-4000-8000-0000000000b1'
const OTHER_BENEFIT_ID = '00000000-0000-4000-8000-0000000000b2'

function seed() {
  const k = (key, o = {}) => [
    key,
    { id: randomUUID(), key, status: 'granted', limit: 2, benefitId: MOCK_BENEFIT_ID, instances: new Map(), email: 'driver@example.com', name: 'Test Driver', ...o }
  ]
  return new Map([
    k('LH-TEST-PRO-0001'),
    k('LH-TEST-PRO-0002', { email: 'friend@example.com', name: 'Beta Friend' }),
    k('LH-TEST-DISABLED-01', { status: 'disabled' }),
    k('LH-TEST-OTHER-0001', { benefitId: OTHER_BENEFIT_ID })
  ])
}

export function startMockLicenseServer(port = 0) {
  let keys = seed()
  const log = []
  const now = () => new Date().toISOString()
  const keyView = (lic) => ({
    id: lic.id,
    created_at: '2026-12-18T00:00:00Z',
    modified_at: null,
    organization_id: MOCK_ORG_ID,
    customer_id: '00000000-0000-4000-8000-0000000000c1',
    customer: { id: '00000000-0000-4000-8000-0000000000c1', email: lic.email, email_verified: true, name: lic.name },
    benefit_id: lic.benefitId,
    key: lic.key,
    display_key: '****-' + lic.key.slice(-6),
    status: lic.status,
    limit_activations: lic.limit,
    usage: 0,
    limit_usage: null,
    validations: lic.validations ?? 0,
    last_validated_at: null,
    expires_at: null
  })
  const actView = (lic, id, a) => ({ id, license_key_id: lic.id, label: a.label, meta: a.meta, created_at: a.created, modified_at: null })

  const server = createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      const url = new URL(req.url, 'http://x')
      const send = (status, obj) => {
        res.writeHead(status, obj === undefined ? {} : { 'Content-Type': 'application/json' })
        res.end(obj === undefined ? '' : JSON.stringify(obj))
      }
      const notFound = (detail = 'Not found') => send(404, { error: 'ResourceNotFound', detail })
      const notPermitted = (detail) => send(403, { error: 'NotPermitted', detail })
      if (server.offline) {
        req.socket.destroy()
        return
      }
      // Test controls.
      if (url.pathname === '/_admin/disable') {
        const lic = keys.get(url.searchParams.get('key'))
        if (lic) lic.status = 'disabled'
        return send(200, { ok: !!lic })
      }
      if (url.pathname === '/_admin/remove-instance') {
        for (const lic of keys.values()) lic.instances.delete(url.searchParams.get('id'))
        return send(200, { ok: true })
      }
      if (url.pathname === '/_admin/state')
        return send(200, Object.fromEntries([...keys].map(([k, l]) => [k, { status: l.status, instances: [...l.instances.values()].map((i) => i.label) }])))
      if (url.pathname === '/_admin/reset') {
        keys = seed()
        return send(200, { ok: true })
      }
      let f
      try {
        f = JSON.parse(body || '{}')
      } catch {
        return send(422, { detail: [{ type: 'json_invalid', msg: 'JSON decode error' }] })
      }
      log.push({ path: url.pathname, fields: { ...f, key: f.key ? '...' + String(f.key).slice(-4) : undefined } })
      if (req.method !== 'POST') return send(405, { detail: 'Method Not Allowed' })
      const action = url.pathname.replace(/^\/v1\/customer-portal\/license-keys\//, '')
      const missing = ['key', 'organization_id', ...(action === 'activate' ? ['label'] : action === 'deactivate' ? ['activation_id'] : [])].filter((n) => !f[n])
      if (missing.length) return send(422, { detail: missing.map((n) => ({ type: 'missing', loc: ['body', n], msg: 'Field required' })) })
      const lic = f.organization_id === MOCK_ORG_ID ? keys.get(f.key) : undefined
      if (action === 'activate') {
        if (!lic) return notFound()
        if (lic.status !== 'granted') return notPermitted('License key is no longer active. This license key can not be activated.')
        if (lic.instances.size >= lic.limit) return notPermitted('License key activation limit already reached')
        const id = randomUUID()
        const a = { label: f.label, meta: f.meta ?? {}, created: now() }
        lic.instances.set(id, a)
        return send(200, { ...actView(lic, id, a), license_key: keyView(lic) })
      }
      if (action === 'validate') {
        if (!lic) return notFound()
        if (lic.status !== 'granted') return notFound('License key is no longer active.')
        if (f.benefit_id && f.benefit_id !== lic.benefitId) return notFound('License key does not match given benefit.')
        let activation = null
        if (f.activation_id) {
          const a = lic.instances.get(f.activation_id)
          if (!a) return notFound()
          activation = actView(lic, f.activation_id, a)
        }
        lic.validations = (lic.validations ?? 0) + 1
        return send(200, { ...keyView(lic), activation })
      }
      if (action === 'deactivate') {
        if (!lic || !lic.instances.delete(f.activation_id)) return notFound()
        return send(204)
      }
      return notFound()
    })
  })
  server.offline = false
  return new Promise((resolve) =>
    server.listen(port, '127.0.0.1', () => {
      const { port: p } = server.address()
      resolve({
        server,
        log,
        base: `http://127.0.0.1:${p}/v1/customer-portal/license-keys`,
        admin: `http://127.0.0.1:${p}/_admin`,
        setOffline: (v) => (server.offline = v),
        close: () => new Promise((r) => server.close(r))
      })
    })
  )
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const m = await startMockLicenseServer(Number(process.argv[2] ?? 8787))
  console.log(`Mock license server: ${m.base}`)
  console.log(`Organization ${MOCK_ORG_ID}, benefit ${MOCK_BENEFIT_ID}. Keys: LH-TEST-PRO-0001, LH-TEST-PRO-0002, LH-TEST-DISABLED-01, LH-TEST-OTHER-0001`)
}
