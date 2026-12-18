// Records the Apex Livery Studio product demo from the real app, one video frame at a time.
//
// The app runs under Electron at 1920 x 1080 CSS pixels and a device scale of 2 (3840 x 2160
// captures). Every edit in the video is made through the app's own interface with real mouse
// and keyboard input from Playwright. Because this machine renders WebGL in software, the 3D
// view's render loop is paced so that each video frame gets one frame of the app's own rendering
// (see pagelib.js). The pointer and the optional captions are drawn later by compose.py, from the
// positions logged here, because screenshots never include the system pointer.
//
// usage: node record.cjs <outDir> [--dry] [--only=<segment>]
//   Needs: the app built (npm run build), resources/fleet and resources/blank-templates staged
//   (see README.md), xvfb-run, and Playwright.

const { _electron } = require('playwright')
const fs = require('fs')
const path = require('path')

const REPO = process.env.APP_REPO || path.resolve(__dirname, '../..')
const ASSETS = path.join(__dirname, 'assets')
const OUT = path.resolve(process.argv[2] || 'out')
const DRY = process.argv.includes('--dry')
const FPS = 60

const C = {
  navy: '#0D2B45',
  orange: '#FF6B1A',
  white: '#FFFFFF'
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)
const easeOut = (t) => 1 - Math.pow(1 - t, 3)

class Recorder {
  constructor(app, win) {
    this.app = app
    this.win = win
    this.frames = []
    this.last = null
    this.x = 960
    this.y = 600
    this.cap = null
    this.step = 0
    this.n = 0
    this.hidden = false
    this.dryCount = 0
    fs.mkdirSync(path.join(OUT, 'frames'), { recursive: true })
  }
  get t() {
    return this.frames.length / FPS
  }
  ev(fn, arg) {
    return this.win.evaluate(fn, arg)
  }
  // One frame of the app, captured.
  async shot(render3d = true) {
    if (DRY && this.last && ++this.dryCount % 25 !== 0) return this.last
    await this.ev((r) => window.__cap.step(r), render3d)
    const file = path.join(OUT, 'frames', `${String(++this.n).padStart(5, '0')}.jpg`)
    await this.win.screenshot({ path: file, type: 'jpeg', quality: 94, timeout: 600000 })
    this.last = file
    return file
  }
  push(img = this.last) {
    this.frames.push({ img, x: this.hidden ? null : this.x, y: this.hidden ? null : this.y, cap: this.cap, step: this.step })
  }
  caption(text) {
    if (text) this.step++
    this.cap = text || null
  }
  async hold(sec) {
    const n = Math.round(sec * FPS)
    for (let i = 0; i < n; i++) this.push()
  }
  // Holds until a time in the video (seconds); warns when the segment ran long.
  async until(sec, label) {
    const n = Math.round(sec * FPS) - this.frames.length
    if (n < 0) console.log(`  ! ${label} ran ${(-n / FPS).toFixed(2)} s long`)
    for (let i = 0; i < n; i++) this.push()
    console.log(`  ${label} ends at ${this.t.toFixed(2)} s`)
  }
  // Moves the pointer. The app view is captured again at the end (hover states).
  async glide(to, sec = 0.6, opts = {}) {
    const [x1, y1] = to
    const x0 = this.x
    const y0 = this.y
    const n = Math.max(1, Math.round(sec * FPS))
    // A slight arc, like a hand moving a mouse.
    const bend = Math.min(40, Math.hypot(x1 - x0, y1 - y0) * 0.08)
    const nx = -(y1 - y0) / (Math.hypot(x1 - x0, y1 - y0) || 1)
    const ny = (x1 - x0) / (Math.hypot(x1 - x0, y1 - y0) || 1)
    for (let i = 1; i <= n; i++) {
      const k = ease(i / n)
      const arc = Math.sin(Math.PI * k) * bend
      this.x = x0 + (x1 - x0) * k + nx * arc
      this.y = y0 + (y1 - y0) * k + ny * arc
      if (opts.live && i % (opts.every || 2) === 0) {
        await this.win.mouse.move(this.x, this.y)
        await this.shot(opts.render3d ?? false)
      }
      this.push()
    }
    this.x = x1
    this.y = y1
    await this.win.mouse.move(x1, y1)
    if (!opts.noShot) {
      await this.shot(opts.render3d ?? false)
      this.frames[this.frames.length - 1].img = this.last
    }
  }
  async click(opts = {}) {
    await this.win.mouse.click(this.x, this.y, { button: opts.button || 'left', clickCount: opts.count || 1 })
    if (opts.wait) await opts.wait()
    await this.shot(opts.render3d ?? true)
    this.push()
    for (let i = 0; i < (opts.settle ?? 0); i++) {
      await this.shot(true)
      this.push()
    }
  }
  async clickAt(to, sec = 0.6, opts = {}) {
    if (process.env.VERBOSE) console.log(`    click ${JSON.stringify(to)} at ${this.t.toFixed(2)}`)
    await this.glide(to, sec)
    await this.hold(opts.pause ?? 0.12)
    await this.click(opts)
  }
  // A drag along a path: pathFn(k) gives the point for k in 0..1. Captures every `every` frames.
  async drag(pathFn, sec, opts = {}) {
    if (process.env.VERBOSE) console.log(`    drag at ${this.t.toFixed(2)}`)
    const n = Math.max(2, Math.round(sec * FPS))
    const [sx, sy] = pathFn(0)
    if (Math.hypot(sx - this.x, sy - this.y) > 1) await this.glide([sx, sy], opts.approach ?? 0.4)
    if (opts.modifiers) for (const m of opts.modifiers) await this.win.keyboard.down(m)
    await this.win.mouse.down({ button: opts.button || 'left' })
    await this.hold(0.05)
    for (let i = 1; i <= n; i++) {
      const k = (opts.easing || ease)(i / n)
      const [x, y] = pathFn(k)
      this.x = x
      this.y = y
      // The app gets a pointer event on each captured frame (the pointer between them is drawn).
      if (i % (opts.every || 2) === 0 || i === n) {
        await this.win.mouse.move(x, y, { steps: 1 })
        await this.shot(opts.render3d ?? true)
      }
      this.push()
    }
    await this.win.mouse.up({ button: opts.button || 'left' })
    if (opts.modifiers) for (const m of opts.modifiers) await this.win.keyboard.up(m)
    await this.shot(true)
    this.push()
    for (let i = 0; i < (opts.settle ?? 0); i++) {
      await this.shot(true)
      this.push()
    }
  }
  async type(text, perChar = 0.06) {
    for (const ch of text) {
      await this.win.keyboard.type(ch)
      await this.shot(false)
      await this.hold(perChar)
    }
  }
  async key(k, render3d = true) {
    await this.win.keyboard.press(k)
    await this.shot(render3d)
    this.push()
  }
  // A menu command by its accelerator, as pressing the shortcut does in the app.
  async shortcut(accel, settle = 1) {
    if (process.env.VERBOSE) console.log(`    shortcut ${accel} at ${this.t.toFixed(2)}`)
    await this.app.evaluate(({ Menu }, accel) => {
      const walk = (menu) => {
        for (const it of menu.items) {
          if (it.accelerator === accel) return it
          if (it.submenu) {
            const f = walk(it.submenu)
            if (f) return f
          }
        }
        return null
      }
      const it = walk(Menu.getApplicationMenu())
      if (!it) throw Error('No menu item for ' + accel)
      it.click()
    }, accel)
    await sleep(150)
    for (let i = 0; i < settle; i++) {
      await this.shot(true)
      this.push()
    }
  }
  async wheel(dy, times, sec, opts = {}) {
    const n = Math.max(times, Math.round(sec * FPS))
    const every = Math.max(1, Math.floor(n / times))
    let done = 0
    for (let i = 1; i <= n; i++) {
      if (done < times && i % every === 0) {
        await this.win.mouse.wheel(0, dy)
        done++
        await this.shot(opts.render3d ?? true)
      } else if (opts.everyFrame) await this.shot(opts.render3d ?? true)
      this.push()
    }
  }
  // Renders frames with the app idle (camera damping, exposure, composites catching up).
  async live(sec, render3d = true) {
    const n = Math.round(sec * FPS)
    for (let i = 0; i < n; i++) {
      await this.shot(render3d)
      this.push()
    }
  }
  pos(p) {
    return this.ev((s) => eval(s), p)
  }
  async fileDialog(file) {
    await this.app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] })
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: file })
    }, file)
  }
  save() {
    fs.writeFileSync(path.join(OUT, 'timeline.json'), JSON.stringify({ fps: FPS, frames: this.frames }))
  }
}

async function launch() {
  const home = path.join(OUT, 'home')
  fs.rmSync(home, { recursive: true, force: true })
  fs.mkdirSync(home, { recursive: true })
  const app = await _electron.launch({
    executablePath: require(path.join(REPO, 'node_modules/electron')),
    args: [REPO, '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox', '--force-device-scale-factor=2', '--hide-scrollbars'],
    env: { ...process.env, HOME: home, LMU_TEMPLATE_FEED: 'file:///nonexistent' }
  })
  const win = await app.firstWindow()
  await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0]
    w.unmaximize()
    w.setPosition(0, 0)
    w.setContentSize(1920, 1080)
  })
  await win.waitForFunction(() => window.__test?.editor, null, { timeout: 60000 })
  await sleep(2500)
  await win.evaluate(fs.readFileSync(path.join(__dirname, 'pagelib.js'), 'utf8'))
  return { app, win }
}

// ------------------------------------------------------------------ the storyboard

async function run() {
  const { app, win } = await launch()
  const r = new Recorder(app, win)
  const P = (s) => r.ev((s) => eval(s), s)
  const log = (...a) => console.log(`[${r.t.toFixed(2)}s]`, ...a)

  // 00:00 to 00:06: the start screen with the template gallery.
  r.caption('Start from a stock livery or an official template')
  r.x = 1180
  r.y = 640
  await r.shot(false)
  await r.hold(0.3)
  // A look through the stock liveries (their list and pictures ship with the app).
  await r.clickAt(await P(`__cap.byText('Stock liveries 653')`), 0.5, { render3d: false })
  await r.hold(0.3)
  await r.glide([520, 520], 0.35)
  await r.wheel(120, 6, 0.9, { render3d: false, everyFrame: false })
  // The official Le Mans Ultimate templates.
  await r.clickAt(await P(`__cap.byText('Le Mans Ultimate 62') || __cap.sel('.tabs button:nth-child(2)')`), 0.5, { render3d: false })
  // Search for the car.
  await r.clickAt(await P(`__cap.sel('input[placeholder="Search templates"]')`), 0.5, { render3d: false })
  await r.type('963', 0.09)
  await r.hold(0.25)
  const card = await P(`(() => { const el = [...document.querySelectorAll('*')].find(e => e.children.length === 0 && e.textContent.trim() === 'Porsche 963'); const c = el.closest('[class*=card]') || el.parentElement.parentElement; const b = c.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height * 0.4] })()`)
  await r.glide(card, 0.55)
  await r.hold(0.25)
  await win.mouse.click(r.x, r.y)
  await r.shot(false)
  r.push()
  await r.until(5.75, 'gallery')
  // Opening a 217 MB template takes a while here; the wait is cut from the video.
  log('opening the template')
  await win.waitForFunction(() => window.__test.editor.model && window.__test.editor.doc && !window.__test.editor.busy, null, { timeout: 600000, polling: 1000 })
  await sleep(3000)
  await r.ev(() => window.__cap.gate())
  // Preview finish for the number boards' material region (green): the template marks them as
  // stickers, so they show as printed red boards rather than the default chrome.
  await r.ev(() => window.__test.editor.setRegionFinish(2, 'sticker'))
  await r.ev(() => window.__cap.settle(40))

  // 00:06 to 00:12: the workspace, with the car loaded from the template.
  r.caption('The Porsche 963 loads with its template')
  r.x = 1200
  r.y = 760
  await r.shot(true)
  await r.hold(0.8)
  // Closer, then orbit the blank car (right drag orbits while Paint on car is on).
  await r.glide([1210, 560], 0.5)
  await r.wheel(-100, 1, 0.4, { everyFrame: true })
  await r.drag((k) => [1210 - 170 * k, 560 + 24 * Math.sin(Math.PI * k)], 2.2, { button: 'right', every: 2, settle: 0 })
  await r.live(0.5)
  await r.until(12, 'workspace')

  // 00:12 to 00:20: base paint with the Paint Bucket on a new layer.
  r.caption('Paint the base color')
  // Scroll the layer list down to the Background layer.
  await r.glide([1740, 900], 0.45)
  await r.wheel(120, 3, 0.35, { render3d: false })
  await r.clickAt(await P(`__cap.layerRow('Background')`), 0.4, { render3d: false })
  await r.clickAt(await P(`__cap.byTitle('New layer')`), 0.45, { render3d: false })
  await r.clickAt(await P(`__cap.byTitle('Paint Bucket')`), 0.55, { render3d: false })
  // Fill the empty layer itself, not the template's pixels under it.
  const all = await P(`__cap.checkbox('All layers')`)
  if (all && all[2]) await r.clickAt([all[0], all[1]], 0.5, { render3d: false })
  const hex = await P(`__cap.sel('input[type=text][style*="82"]')`)
  await r.clickAt(hex, 0.55, { count: 3, render3d: false })
  await r.type(C.navy, 0.035)
  await r.key('Enter', false)
  await r.clickAt(await P(`__cap.docToScreen(700, 1700)`), 0.6, { render3d: true })
  await r.live(1.0)
  // Turn the car a little to show the new paint under the lights.
  await r.drag((k) => [1150 + 130 * k, 520], 1.2, { button: 'right', every: 2, approach: 0.45 })
  await r.live(0.3)
  await r.until(20, 'base paint')

  // 00:20 to 00:33.6: shapes in the 2D editor.
  r.caption('Draw stripes in 2D, then move, scale and rotate them')
  // Back to the side of the car the template's lower half paints, and zoom the 2D view in.
  await r.clickAt(await P(`__cap.byTextIn('.toolbar3d', '3/4 Front')`), 0.45, { settle: 2 })
  const zc = await P(`__cap.docToScreen(1500, 1675)`)
  await r.glide(zc, 0.4)
  for (let i = 0; i < 2; i++) {
    await win.mouse.wheel(0, -100)
    await P(`__cap.wheel2d(${zc[0]}, ${zc[1]}, -100)`)
    await r.shot(false)
    await r.hold(0.08)
  }
  // A white rectangle, then a narrower orange one on it: a stripe with white edges.
  await r.clickAt(hex, 0.45, { count: 3, render3d: false })
  await r.type(C.white, 0.025)
  await r.key('Enter', false)
  await r.clickAt(await P(`__cap.byTitle('Rectangle (U)')`), 0.4, { render3d: false })
  const w0 = await P(`__cap.docToScreen(1300, 2361)`)
  const w1 = await P(`__cap.docToScreen(1600, 3021)`)
  await r.drag((k) => [w0[0] + (w1[0] - w0[0]) * k, w0[1] + (w1[1] - w0[1]) * k], 0.5, { every: 3, render3d: false, approach: 0.45 })
  await r.clickAt(hex, 0.45, { count: 3, render3d: false })
  await r.type(C.orange, 0.025)
  await r.key('Enter', false)
  const o0 = await P(`__cap.docToScreen(1340, 2361)`)
  const o1 = await P(`__cap.docToScreen(1560, 3021)`)
  await r.drag((k) => [o0[0] + (o1[0] - o0[0]) * k, o0[1] + (o1[1] - o0[1]) * k], 0.5, { every: 3, render3d: false, approach: 0.45 })
  // One layer for the stripe.
  await r.shortcut('CmdOrCtrl+Alt+M')
  // Free Transform: scale it, turn it, then move it into place.
  await r.shortcut('CmdOrCtrl+T')
  await r.clickAt(await P(`__cap.numField('H')`), 0.45, { render3d: false })
  await r.type('860', 0.05)
  await r.key('Enter')
  await r.live(0.15)
  const c = await P(`__cap.pivot()`)
  const tr = await P(`__cap.handle(1, 0)`)
  const rad = Math.hypot(tr[0] - c[0], tr[1] - c[1]) + 18
  const a = Math.atan2(tr[1] - c[1], tr[0] - c[0])
  const turn = (-28 * Math.PI) / 180
  await r.drag((k) => [c[0] + rad * Math.cos(a + turn * k), c[1] + rad * Math.sin(a + turn * k)], 0.8, { every: 3, approach: 0.4 })
  log('angle after drag', await P(`window.__test.editor.transform && window.__test.editor.transform.xf.rot`))
  await r.clickAt(await P(`__cap.numField('∠')`), 0.45, { render3d: false })
  await r.type('-28', 0.05)
  await r.key('Enter')
  const m0 = await P(`__cap.pivot()`)
  const m1 = await P(`__cap.docToScreen(1450, 2691)`)
  await r.drag((k) => [m0[0] + (m1[0] - m0[0]) * k, m0[1] + (m1[1] - m0[1]) * k], 0.6, { every: 3, approach: 0.35 })
  await r.clickAt(await P(`__cap.byText('Apply')`), 0.4)
  log('stripe', await P(`JSON.stringify(window.__test.editor.activeLayer.source?.xf ?? null)`))
  // Copy it onto the other side of the template.
  r.caption('Copy the stripe to the other side')
  await r.clickAt(await P(`__cap.byTitle('Duplicate layer')`), 0.5, { render3d: false })
  await r.shortcut('CmdOrCtrl+T')
  await r.clickAt(await P(`__cap.byTitle('Flip vertical')`), 0.5)
  const py = await P(`window.__test.editor.transform.pivot()[1]`)
  await r.clickAt(await P(`__cap.numField('Y')`), 0.45, { render3d: false })
  await r.type(String(Math.round(2 * 1675.75 - py)), 0.04)
  await r.key('Enter')
  await r.live(0.15)
  await r.clickAt(await P(`__cap.byText('Apply')`), 0.4)
  await r.live(0.6)
  const stripeLayer = await P(`window.__test.editor.activeLayer.name`)
  log('stripes layer', stripeLayer)
  r.save()
  await r.until(33.6, '2D shapes')

  // 00:33.6 to 00:48.8: place numbers and logos straight onto the 3D car.
  r.caption('Place numbers and logos on the 3D car')
  await r.clickAt(await P(`__cap.byTextIn('.toolbar3d', '3/4 Front')`), 0.55, { settle: 2 })
  await r.clickAt(await P(`__cap.byTextIn('.toolbar3d', 'Place on car')`), 0.5, { render3d: false })
  // Numbers go above the template's number boards in the layer list.
  await r.glide([1740, 800], 0.4)
  await r.wheel(-120, 4, 0.3, { render3d: false })
  await r.clickAt(await P(`__cap.layerRow("Number Plates")`), 0.4, { render3d: false })
  await r.fileDialog(path.join(ASSETS, 'number-17.svg'))
  await r.clickAt(await P(`__cap.byTextIn('.place-bar', 'Logo file...')`), 0.5, { render3d: false })
  await r.ev(() => new Promise((res) => { const t = setInterval(() => { if (window.__test.editor.placePending) { clearInterval(t); res() } }, 50) }))
  const board = await P(`__cap.redCentre(2100, 2560, 450, 720)`)
  const bs = await P(`__cap.findNear(${board[0]}, ${board[1]}, 1154, 626, 50, 3)`)
  log('board', JSON.stringify(board), JSON.stringify(bs))
  await r.clickAt([bs.x, bs.y], 0.6, { settle: 1 })
  await r.live(0.5)
  await r.clickAt(await P(`__cap.numField('W', '.place-bar')`), 0.5, { render3d: false })
  await r.type('24', 0.05)
  await r.key('Enter')
  await r.live(0.4)
  await r.clickAt(await P(`__cap.byTextIn('.place-bar', 'Mirror to other side')`), 0.5, { settle: 1 })
  await r.live(0.6)
  // Sponsors from the side view.
  await r.clickAt(await P(`__cap.byTextIn('.toolbar3d', 'Right')`), 0.5, { settle: 2 })
  await r.live(0.3)
  await r.fileDialog(path.join(ASSETS, 'sponsor-voltra.svg'))
  await r.clickAt(await P(`__cap.byTextIn('.place-bar', 'Logo file...')`), 0.5, { render3d: false })
  await r.ev(() => new Promise((res) => { const t = setInterval(() => { if (window.__test.editor.placePending) { clearInterval(t); res() } }, 50) }))
  // The rear flank: the screen point where the template's spot shows, searched near a guess.
  const flank = await P(`__cap.findNear(1398, 2132, 1122, 545, 40, 3)`)
  log('flank', JSON.stringify(flank))
  await r.clickAt([flank.x, flank.y], 0.6, { settle: 1 })
  log('flank placed as', await P(`window.__test.editor.placePending ? 'STILL PENDING' : window.__test.editor.activeLayer.name`))
  await r.clickAt(await P(`__cap.numField('W', '.place-bar')`), 0.5, { render3d: false })
  await r.type('90', 0.05)
  await r.key('Enter')
  await r.live(0.4)
  await r.clickAt(await P(`__cap.byTextIn('.place-bar', 'Mirror to other side')`), 0.5, { settle: 1 })
  // Let the place bar settle back to its idle layout before aiming at its buttons again.
  await r.live(0.5)
  await r.fileDialog(path.join(ASSETS, 'sponsor-apex.svg'))
  await r.clickAt(await P(`__cap.byTextIn('.place-bar', 'Logo file...')`), 0.5, { render3d: false })
  await r.ev(() => new Promise((res) => { const t = setInterval(() => { if (window.__test.editor.placePending) { clearInterval(t); res() } }, 50) }))
  // The front fender.
  const fender = await P(`__cap.findNear(2969, 2902, 1422, 540, 40, 3)`)
  log('fender', JSON.stringify(fender))
  await r.clickAt([fender.x, fender.y], 0.6, { settle: 1 })
  log('fender placed as', await P(`window.__test.editor.placePending ? 'STILL PENDING' : window.__test.editor.activeLayer.name`))
  await r.clickAt(await P(`__cap.numField('W', '.place-bar')`), 0.5, { render3d: false })
  await r.type('40', 0.05)
  await r.key('Enter')
  await r.live(0.4)
  await r.clickAt(await P(`__cap.byTextIn('.place-bar', 'Mirror to other side')`), 0.5, { settle: 1 })
  await r.live(0.5)
  // Leave Place on car mode.
  await r.clickAt(await P(`__cap.byTextIn('.toolbar3d', 'Place on car')`), 0.4, { render3d: false })
  r.save()
  await r.until(48.8, '3D placement')

  // 00:48.8 to 00:52.7: a material change.
  r.caption('Change the paint finish')
  await r.clickAt(await P(`__cap.byText('Materials')`), 0.5, { render3d: false })
  const selPos = await P(`(() => { const s = document.querySelector('.region-row select'); const b = s.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2] })()`)
  await r.clickAt(selPos, 0.5, { render3d: false })
  await win.keyboard.press('Escape')
  await win.selectOption('.region-row select >> nth=0', 'metallic')
  await r.shot(true)
  r.push()
  await r.live(0.4)
  await r.drag((k) => [1250 + 160 * k, 470], 1.2, { button: 'right', every: 2, approach: 0.5 })
  await r.live(0.4)
  await r.until(52.7, 'material')
  // A still of the finished car in the workspace.
  r.hidden = true
  await r.shot(true)
  await win.screenshot({ path: path.join(OUT, 'workspace-finished.png') })
  r.hidden = false

  // 00:52.7 to 01:00: the finished car alone in the 3D view, turned once around.
  r.caption('The finished livery')
  await r.clickAt(await P(`__cap.byText('3D')`), 0.5, { settle: 3 })
  await r.glide([1915, 1075], 0.35, { noShot: true })
  r.hidden = true
  await r.ev(() => window.__test.editor.setView('front34'))
  await r.ev(() => window.__cap.settle(40))
  await r.live(0.15)
  const orbitStart = r.frames.length
  const total = Math.round(59.55 * FPS) - orbitStart
  await r.ev(() => {
    const v = window.__test.editor.viewer
    const t = v.controls.target.clone()
    const o = v.camera.position.clone().sub(t)
    window.__orbit = { t, r: o.length(), theta: Math.atan2(o.x, o.z), phi: Math.acos(o.y / o.length()) }
  })
  for (let i = 1; i <= total; i++) {
    const k = i / total
    await r.ev(({ k }) => {
      const v = window.__test.editor.viewer
      const o = window.__orbit
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2
      const theta = o.theta + 2 * Math.PI * e
      // Rise over the roof in the middle of the turn, and come in a little closer by the end.
      const phi = o.phi - 0.32 * Math.sin(Math.PI * e)
      const rad = o.r * (1 - 0.16 * e)
      v.camera.position.set(o.t.x + rad * Math.sin(phi) * Math.sin(theta), o.t.y + rad * Math.cos(phi), o.t.z + rad * Math.sin(phi) * Math.cos(theta))
      v.camera.lookAt(o.t)
      v.requestRender()
    }, { k })
    await r.shot(true)
    r.push()
    if (i % 60 === 0) log('orbit', i, '/', total)
  }
  await r.until(60, 'final orbit')
  r.save()
  await win.screenshot({ path: path.join(OUT, 'final-3d.png') })

  // The layered PSD made in the demo.
  await r.fileDialog(path.join(OUT, 'Porsche963-Apex-demo-livery.psd'))
  await r.ev(() => window.__test.editor.save(true))
  log('saved PSD')
  log('done', r.frames.length, 'frames')
  await app.close()
}

run().catch((e) => {
  console.error(e)
  process.exit(1)
})
