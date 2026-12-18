// Usage (Linux, from the repo root, after npm run build):
//   xvfb-run -a node tools/license-mock/e2e.mjs "$PWD" <livery.psd> <car.glb> <screenshot folder>
// Needs Playwright installed where Node can find it.
// End-to-end test of the License screen and Pro gates against the mock license server.
// node /tmp/lic-e2e-scripts/e2e.mjs <repo> <psd> <glb> <outdir>
import { _electron as electron } from 'playwright'
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'

const [repo, psd, glb, out] = process.argv.slice(2)
mkdirSync(out, { recursive: true })
const require = createRequire(join(repo, 'package.json'))
const electronPath = require('electron')
const { startMockLicenseServer } = await import(join(repo, 'tools/license-mock/server.mjs'))
const mock = await startMockLicenseServer()
const results = []
const check = (name, ok, extra = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' :: ' + extra : ''}`)
}

const home1 = mkdtempSync(join(tmpdir(), 'lh-pc1-'))
const home2 = mkdtempSync(join(tmpdir(), 'lh-pc2-'))
const home3 = mkdtempSync(join(tmpdir(), 'lh-pc3-'))

async function launch(home, { paywall = true, open = psd } = {}) {
  const app = await electron.launch({
    executablePath: electronPath,
    args: [join(repo, 'out/main/index.js'), '--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', ...(open ? [open] : [])],
    env: {
      ...process.env,
      XDG_CONFIG_HOME: home,
      HOME: home,
      LIVERYHAUS_LICENSE_API: mock.base,
      LIVERYHAUS_PAYWALL: paywall ? '1' : '0',
      LIVERYHAUS_ORG_ID: '00000000-0000-4000-8000-000000000001',
      LIVERYHAUS_BENEFIT_ID: '00000000-0000-4000-8000-0000000000b1',
      LIVERYHAUS_CHECKOUT_URL: 'https://buy.polar.sh/polar_cl_test',
      LIVERYHAUS_BMC_URL: 'https://buymeacoffee.com/liveryhaus'
    }
  })
  const page = await app.firstWindow()
  await page.setViewportSize({ width: 1600, height: 960 }).catch(() => {})
  await page.waitForLoadState('domcontentloaded')
  return { app, page }
}
const cmd = (app, c) => app.evaluate(({ BrowserWindow }, c) => BrowserWindow.getAllWindows()[0].webContents.send('menu:command', c), c)
const title = (page) => page.locator('.modal h2').first().textContent({ timeout: 4000 }).catch(() => null)
// app.close() can hang when a window has a pending dialog; give it 10 s, then kill the process
async function closeApp(app) {
  const proc = app.process()
  await Promise.race([app.close().catch(() => {}), new Promise((r) => setTimeout(r, 10000))])
  if (proc.exitCode === null) proc.kill('SIGKILL')
}
const closeModal = async (page) => {
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
}
const userDataOf = (home) => join(home, 'Electron')

// ---- Computer 1, paywall on, no key ----
let { app, page } = await launch(home1)
await page.waitForTimeout(9000)
await app.evaluate(({ BrowserWindow }, p) => BrowserWindow.getAllWindows()[0].webContents.send('app:openPath', p), glb)
await page.waitForTimeout(9000)
await cmd(app, 'layout-split')
await page.waitForTimeout(2500)
await page.screenshot({ path: join(out, '01-free-3d-bar-pro-tags.png') })
check('Pro tags show on 3D buttons', (await page.locator('.pro-tag').count()) >= 3)

const gates = [
  ['photo-mode', 'Photo Mode'],
  ['livery-assistant', 'Livery Assistant']
]
// Free tools (Hank, Dec 18): these must open without a key even with the paywall on
const freeTools = ['stripes', 'race-numbers', 'livery-colors', 'mirror-other-side']
for (const [c, label] of gates) {
  await cmd(app, c)
  await page.waitForTimeout(500)
  const t = await title(page)
  const body = await page.locator('.modal .body').first().textContent().catch(() => '')
  check(`${c} opens Unlock Pro`, t === 'Unlock Liveryhaus Pro' && body.includes(label), `${t} / ${body.slice(0, 60)}`)
  if (c === 'photo-mode') await page.screenshot({ path: join(out, '02-unlock-pro-photo-mode.png') })
  await closeModal(page)
}
for (const c of freeTools) {
  await cmd(app, c)
  await page.waitForTimeout(1500)
  const t = await title(page)
  check(`${c} stays free with the paywall on`, t !== 'Unlock Liveryhaus Pro', t)
  await closeModal(page)
}
// Painting on the car
await page.getByRole('button', { name: /Paint on car/ }).click()
await page.waitForTimeout(400)
check('Paint on car opens Unlock Pro', (await title(page)) === 'Unlock Liveryhaus Pro')
await closeModal(page)
// Export is never locked
await cmd(app, 'export-image')
await page.waitForTimeout(600)
const exportTitle = await title(page)
check('Export stays free', !!exportTitle && exportTitle !== 'Unlock Liveryhaus Pro', String(exportTitle))
await closeModal(page)

// Wrong keys
await cmd(app, 'license')
await page.waitForTimeout(400)
await page.screenshot({ path: join(out, '03-license-screen-free.png') })
const key = page.locator('.license-key')
for (const [k, re] of [
  ['NOT-A-REAL-KEY', /wasn't found/],
  ['LH-TEST-DISABLED-01', /turned off|disabled/i],
  ['LH-TEST-OTHER-0001', /different product/]
]) {
  await key.fill(k)
  await page.getByRole('button', { name: 'Activate' }).click()
  await page.waitForTimeout(800)
  const err = await page.locator('.license-error').last().textContent().catch(() => '')
  check(`refuses ${k}`, re.test(err), err)
}
const otherState = await (await fetch(`${mock.admin}/state`)).json()
check('other-product key slot freed again', otherState['LH-TEST-OTHER-0001'].instances.length === 0)
// Good key
await key.fill('LH-TEST-PRO-0001')
await page.getByRole('button', { name: 'Activate' }).click()
await page.waitForTimeout(1000)
await page.screenshot({ path: join(out, '04-license-screen-active.png') })
const status = await page.locator('.license-table').textContent().catch(() => '')
check('active after activation', /Pro is active/.test(status) && /Up to 2 at a time/.test(status) && /driver@example.com/.test(status), status.slice(0, 160))
check('full key never shown', !(await page.content()).includes('LH-TEST-PRO-0001'))
await closeModal(page)
await cmd(app, 'photo-mode')
await page.waitForTimeout(1500)
const pmTitle = await title(page)
check('Photo Mode opens with Pro', pmTitle !== 'Unlock Liveryhaus Pro', String(pmTitle))
await page.screenshot({ path: join(out, '05-photo-mode-unlocked.png') })
await closeModal(page)
check('no Pro tags once unlocked', (await page.locator('.pro-tag').count()) === 0)
const lic = JSON.parse(readFileSync(join(userDataOf(home1), 'license.json'), 'utf8'))
check('license file is signed', typeof lic.sig === 'string' && lic.sig.length > 20)
await closeApp(app)

// ---- Offline restart: Pro stays ----
mock.setOffline(true)
;({ app, page } = await launch(home1, { open: null }))
await page.waitForTimeout(4000)
await cmd(app, 'license')
await page.waitForTimeout(800)
check('offline restart keeps Pro', /Pro is active/.test(await page.locator('.license-table').textContent().catch(() => '')))
await page.getByRole('button', { name: 'Check Now' }).click()
await page.waitForTimeout(1500)
const offErr = await page.locator('.license-error').last().textContent().catch(() => '')
check('offline check explains and keeps Pro', /Couldn't reach|took too long/.test(offErr) && /Pro is active/.test(await page.locator('.license-table').textContent()), offErr)
await page.screenshot({ path: join(out, '06-offline-check.png') })
await closeApp(app)
mock.setOffline(false)

// ---- Tampered file: Pro dropped ----
const f = join(userDataOf(home1), 'license.json')
const saved = readFileSync(f, 'utf8')
const t = JSON.parse(saved)
t.record.lastCheckedAt = '2099-01-01T00:00:00.000Z'
writeFileSync(f, JSON.stringify(t))
;({ app, page } = await launch(home1, { open: null }))
await page.waitForTimeout(4000)
await cmd(app, 'license')
await page.waitForTimeout(800)
const tamper = await page.locator('.modal .body').textContent()
check('edited license file is refused', /could not be read/.test(tamper) && !(await page.locator('.license-table').count()), tamper.slice(0, 120))
await closeApp(app)
writeFileSync(f, saved)

// ---- Two computers max ----
for (const [home, n] of [[home2, 2], [home3, 3]]) {
  ;({ app, page } = await launch(home, { open: null }))
  await page.waitForTimeout(4000)
  await cmd(app, 'license')
  await page.waitForTimeout(500)
  await page.locator('.license-key').fill('LH-TEST-PRO-0001')
  await page.getByRole('button', { name: 'Activate' }).click()
  await page.waitForTimeout(1200)
  if (n === 2) check('second computer activates', /Pro is active/.test(await page.locator('.license-table').textContent().catch(() => '')))
  else {
    const err = await page.locator('.license-error').last().textContent().catch(() => '')
    check('third computer is refused', /already signed in on 2 computers/.test(err), err)
    await page.screenshot({ path: join(out, '07-third-computer-refused.png') })
  }
  await closeApp(app)
}
// Sign out on computer 2, computer 3 can then activate
;({ app, page } = await launch(home2, { open: null }))
await page.waitForTimeout(4000)
await cmd(app, 'license')
await page.waitForTimeout(500)
await page.getByRole('button', { name: 'Sign Out of This Computer' }).click()
await page.waitForTimeout(1200)
check('sign out works', (await page.locator('.license-key').count()) === 1 && !existsSync(join(userDataOf(home2), 'license.json')))
await closeApp(app)
;({ app, page } = await launch(home3, { open: null }))
await page.waitForTimeout(4000)
await cmd(app, 'license')
await page.waitForTimeout(500)
await page.locator('.license-key').fill('LH-TEST-PRO-0001')
await page.getByRole('button', { name: 'Activate' }).click()
await page.waitForTimeout(1200)
check('freed slot can be used by another computer', /Pro is active/.test(await page.locator('.license-table').textContent().catch(() => '')))
// Disabled in the dashboard: Check Now removes Pro
await fetch(`${mock.admin}/disable?key=LH-TEST-PRO-0001`)
await page.getByRole('button', { name: 'Check Now' }).click()
await page.waitForTimeout(1200)
const dis = await page.locator('.modal .body').textContent()
check('disabled key removes Pro', /removed from this computer/.test(dis) && (await page.locator('.license-key').count()) === 1, dis.slice(0, 140))
await page.screenshot({ path: join(out, '08-disabled-key-removed.png') })
await closeApp(app)

// ---- Paywall off (how released builds ship today) ----
;({ app, page } = await launch(home2, { paywall: false }))
await page.waitForTimeout(9000)
await app.evaluate(({ BrowserWindow }, p) => BrowserWindow.getAllWindows()[0].webContents.send('app:openPath', p), glb)
await page.waitForTimeout(9000)
await cmd(app, 'layout-split')
await page.waitForTimeout(1500)
check('paywall off: no Pro tags', (await page.locator('.pro-tag').count()) === 0)
let allOpen = true
for (const [c] of gates) {
  await cmd(app, c)
  await page.waitForTimeout(1500)
  const tt = await title(page)
  if (tt === 'Unlock Liveryhaus Pro') allOpen = false
  await closeModal(page)
}
check('paywall off: every Pro tool opens without a key', allOpen)
await cmd(app, 'about')
await page.waitForTimeout(500)
const about = await page.locator('.modal .body').textContent()
check('About shows Buy Me a Coffee and license line', /Buy Me a Coffee/.test(about) && /unlocked in this build/.test(about), about.slice(-200))
await page.screenshot({ path: join(out, '09-about-paywall-off.png') })
await closeApp(app)

await mock.close()
const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`)
process.exit(failed.length ? 1 : 0)
