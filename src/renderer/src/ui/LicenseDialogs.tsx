// Liveryhaus Pro: the License screen (Help > License...) and the Unlock Pro prompt that opens
// when a Pro feature is used without a license. Exporting is never behind either.
import { useState } from 'react'
import { editor } from '../editor/Editor'
import { useEditor } from './useEditor'
import { Modal, closeDialog } from './DialogsExtra'
import { PRO_FEATURES, type LicenseResult } from '../../../shared/license'

function when(iso?: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })
}

/** The key box and the Activate button, shared by both dialogs. */
function KeyEntry({ onDone }: { onDone?: () => void }) {
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const activate = async (): Promise<void> => {
    setBusy(true)
    setError('')
    const r: LicenseResult = await window.api.licenseActivate(key)
    setBusy(false)
    editor.setLicense(r.view)
    if (!r.ok) return setError(r.error ?? "Couldn't activate the key.")
    setKey('')
    editor.toast('Liveryhaus Pro is unlocked on this computer.', 'info', 4000)
    onDone?.()
  }
  return (
    <>
      <div className="row">
        <input
          className="license-key"
          placeholder="License key from your receipt email"
          value={key}
          spellCheck={false}
          autoFocus
          onChange={(e) => setKey(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && key.trim() && !busy && void activate()}
        />
        <button className="primary" disabled={!key.trim() || busy} onClick={() => void activate()}>
          {busy ? 'Activating...' : 'Activate'}
        </button>
      </div>
      {error && <p className="license-error">{error}</p>}
    </>
  )
}

function ProList() {
  return (
    <ul className="license-features">
      {Object.values(PRO_FEATURES).map((f) => (
        <li key={f}>{f}</li>
      ))}
    </ul>
  )
}

export function LicenseDialog() {
  useEditor()
  const v = editor.license
  const [busy, setBusy] = useState<'' | 'check' | 'out'>('')
  const [error, setError] = useState('')
  const run = async (what: 'check' | 'out'): Promise<void> => {
    setBusy(what)
    setError('')
    const r = what === 'check' ? await window.api.licenseCheck() : await window.api.licenseDeactivate()
    setBusy('')
    editor.setLicense(r.view)
    if (!r.ok && r.error) setError(r.error)
    else if (what === 'out') editor.toast('Signed out. This computer no longer uses a slot on the key.', 'info', 4000)
  }
  const signedIn = v.state !== 'none'
  return (
    <Modal title="Liveryhaus Pro" width={560} onClose={closeDialog} foot={<button onClick={closeDialog}>Close</button>}>
      {!v.paywall && <p className="small">All features are unlocked in this build, with or without a key.</p>}
      {v.message && <p className="license-error">{v.message}</p>}
      {signedIn ? (
        <>
          <table className="license-table">
            <tbody>
              <tr>
                <td>Status</td>
                <td>{v.state === 'active' ? <b className="license-ok">Pro is active on this computer</b> : <b className="license-error">Paused: connect to the internet once to confirm the key</b>}</td>
              </tr>
              <tr>
                <td>Key</td>
                <td>
                  <code>{v.keyHint}</code>
                </td>
              </tr>
              {v.email && (
                <tr>
                  <td>Account</td>
                  <td>
                    {v.customerName ? `${v.customerName}, ` : ''}
                    {v.email}
                  </td>
                </tr>
              )}
              <tr>
                <td>This computer</td>
                <td>{v.instanceName}</td>
              </tr>
              {!!v.activationLimit && (
                <tr>
                  <td>Computers</td>
                  <td>Up to {v.activationLimit} at a time</td>
                </tr>
              )}
              <tr>
                <td>Last checked</td>
                <td>
                  {when(v.lastCheckedAt)}. Works offline until {when(v.graceUntil)}; any check online moves that date on.
                </td>
              </tr>
            </tbody>
          </table>
          <div className="row">
            <button disabled={!!busy} onClick={() => void run('check')}>
              {busy === 'check' ? 'Checking...' : 'Check Now'}
            </button>
            <button disabled={!!busy} onClick={() => void run('out')} title="Frees this computer's slot so the key can be used on another computer">
              {busy === 'out' ? 'Signing out...' : 'Sign Out of This Computer'}
            </button>
          </div>
          {error && <p className="license-error">{error}</p>}
          <p className="small">
            One key works on {v.activationLimit || 2} computers at a time. To move to a new computer, sign out here first, then enter the key there. Exporting
            liveries never needs Pro.
          </p>
        </>
      ) : (
        <>
          <p>Enter the key from your receipt email to unlock Pro on this computer. After that Liveryhaus works offline.</p>
          <KeyEntry />
          <p className="small">Pro is a one-time purchase and works on 2 computers at a time. It adds:</p>
          <ProList />
          <div className="row">
            {v.checkoutUrl && (
              <button onClick={() => void window.api.licenseOpenLink('buy')}>Buy Liveryhaus Pro...</button>
            )}
            {v.myOrdersUrl && (
              <button onClick={() => void window.api.licenseOpenLink('orders')} title="The store's customer page: sign in with your email to see your key">
                Find My Key...
              </button>
            )}
          </div>
        </>
      )}
      {v.buyMeACoffeeUrl && (
        <p className="small">
          Liveryhaus also takes optional tips on <a onClick={() => void window.api.licenseOpenLink('coffee')}>Buy Me a Coffee</a>. A tip doesn't unlock anything.
        </p>
      )}
    </Modal>
  )
}

export function UnlockProDialog() {
  useEditor()
  const f = editor.unlockFeature
  const v = editor.license
  return (
    <Modal
      title="Unlock Liveryhaus Pro"
      width={520}
      onClose={closeDialog}
      foot={
        <>
          {v.checkoutUrl && (
            <button className="primary" onClick={() => void window.api.licenseOpenLink('buy')}>
              Buy Pro...
            </button>
          )}
          <button onClick={closeDialog}>Not Now</button>
        </>
      }
    >
      {v.state === 'offline-expired' ? (
        <p>
          <b>{f ? PRO_FEATURES[f] : 'This'}</b> needs Liveryhaus Pro. Your key is saved, but it hasn't been checked for a long time. Connect to the internet, then
          choose Help &gt; License... &gt; Check Now.
        </p>
      ) : (
        <p>
          <b>{f ? PRO_FEATURES[f] : 'This feature'}</b> is part of Liveryhaus Pro, a one-time purchase. Everything else, including the 3D preview and exporting
          your liveries, stays free.
        </p>
      )}
      {v.state === 'none' && (
        <>
          <p className="small">Have a key? Enter it here:</p>
          <KeyEntry onDone={closeDialog} />
        </>
      )}
      <p className="small">Pro also adds:</p>
      <ProList />
    </Modal>
  )
}
