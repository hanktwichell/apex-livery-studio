// Injected into the app window by record.cjs. It only paces the 3D view's own render loop so each
// captured video frame gets exactly one frame of the app's real rendering (camera damping, auto
// exposure), as it would at 60 FPS on a GPU. Nothing in the scene or the editor is changed.
(() => {
  if (window.__cap) return
  const cap = (window.__cap = { allow: false, renders: 0, frameMs: 1000 / 60 })
  cap.gate = () => {
    const ed = window.__test.editor
    const v = ed.viewer
    if (!v || v.__gated) return !!v
    v.__gated = true
    v.loop = () => {
      if (v.disposed) return
      v.win.requestAnimationFrame(v.loop)
      if (!cap.allow) return
      cap.allow = false
      if (v.turntable) {
        v.modelRoot.rotation.y += 0.004
        v.needsRender = true
      }
      if (v.controls.update()) v.needsRender = true
      if (!v.needsRender) return
      v.needsRender = false
      // One 60 FPS step of the exposure adaptation per captured frame.
      v.lighting.lastTime = performance.now() - cap.frameMs
      if (v.lighting.expose(v.camera)) v.needsRender = true
      v.renderer.render(v.scene, v.camera)
      v.onRender?.()
      cap.renders++
    }
    return true
  }
  const raf = () => new Promise((r) => requestAnimationFrame(r))
  // Advances one video frame: lets queued composites run, then the 3D view draws once.
  cap.step = async (render3d = true) => {
    cap.gate()
    await raf()
    await raf()
    if (render3d) {
      cap.allow = true
      await raf()
      cap.allow = false
    }
    await raf()
    return cap.renders
  }
  // Lets the 3D view settle (damping and exposure) over n frames without capturing them.
  cap.settle = async (n = 30) => {
    for (let i = 0; i < n; i++) await cap.step(true)
  }
  cap.find = (name) => [...window.__test.editor.doc.walk()].find((w) => w.layer.name === name)?.layer
})()

// Geometry helpers for the recording script (read only).
;(() => {
  const cap = window.__cap
  const center = (el) => {
    const r = el.getBoundingClientRect()
    return [r.x + r.width / 2, r.y + r.height / 2]
  }
  cap.byTitle = (t) => {
    const el = [...document.querySelectorAll('button,[title]')].find((e) => (e.title || '').startsWith(t) && e.getBoundingClientRect().width > 0)
    return el ? center(el) : null
  }
  cap.byText = (t, sel = 'button') => {
    const el = [...document.querySelectorAll(sel)].find((e) => e.textContent.trim() === t && e.getBoundingClientRect().width > 0)
    return el ? center(el) : null
  }
  cap.byTextIn = (container, t, sel = 'button') => {
    const root = document.querySelector(container)
    if (!root) return null
    const el = [...root.querySelectorAll(sel)].find((e) => e.textContent.trim() === t && e.getBoundingClientRect().width > 0)
    return el ? center(el) : null
  }
  cap.sel = (s) => {
    const el = [...document.querySelectorAll(s)].find((e) => e.getBoundingClientRect().width > 0)
    return el ? center(el) : null
  }
  // The 2D view's canvas and its fitted zoom (the recording never zooms the 2D view).
  cap.canvas2d = () => {
    const list = [...document.querySelectorAll('canvas')].filter((c) => c !== window.__test.editor.viewer?.renderer.domElement)
    let best = null
    for (const c of list) {
      const r = c.getBoundingClientRect()
      if (r.width > 200 && r.x < 700 && (!best || r.width * r.height > best.r.width * best.r.height)) best = { c, r }
    }
    return best
  }
  // The 2D view's zoom and pan, followed from the fitted view through the wheel steps the
  // recording makes (the same formula as the app's CanvasView: zoom about the pointer).
  cap.fit2d = () => {
    const doc = window.__test.editor.doc
    const b = cap.canvas2d()
    const wrap = b.c.parentElement.getBoundingClientRect()
    const w = b.c.parentElement.clientWidth
    const h = b.c.parentElement.clientHeight
    const zoom = Math.min((w - 30) / doc.width, (h - 30) / doc.height)
    cap.v2 = { ox: b.r.x, oy: b.r.y, zoom, panX: wrap.x - b.r.x + w / 2 - (doc.width / 2) * zoom, panY: wrap.y - b.r.y + h / 2 - (doc.height / 2) * zoom }
    return cap.v2
  }
  cap.wheel2d = (sx, sy, deltaY) => {
    const v = cap.v2 || cap.fit2d()
    const lx = sx - v.ox
    const ly = sy - v.oy
    const dx = (lx - v.panX) / v.zoom
    const dy = (ly - v.panY) / v.zoom
    v.zoom = Math.min(32, Math.max(0.02, v.zoom * Math.exp(-deltaY * 0.0018)))
    v.panX = lx - dx * v.zoom
    v.panY = ly - dy * v.zoom
  }
  cap.docToScreen = (x, y) => {
    const v = cap.v2 || cap.fit2d()
    return [v.ox + v.panX + x * v.zoom, v.oy + v.panY + y * v.zoom]
  }
  cap.layerRow = (name) => {
    const rows = [...document.querySelectorAll('.layer-row, .layer, [class*="layer-row"]')]
    for (const r of rows) {
      const n = r.querySelector('.name, .layer-name, [class*="name"]')
      const txt = (n ? n.textContent : r.textContent).trim()
      if (txt === name || txt.startsWith(name)) {
        const rr = r.getBoundingClientRect()
        if (rr.width > 0) return [rr.x + rr.width * 0.45, rr.y + rr.height / 2]
      }
    }
    return null
  }
  cap.handle = (fx, fy) => {
    const t = window.__test.editor.transform
    if (!t) return null
    const [x, y] = t.boxPoint(fx, fy)
    return cap.docToScreen(x, y)
  }
  cap.pane3d = () => {
    const r = window.__test.editor.viewer.renderer.domElement.getBoundingClientRect()
    return [r.x, r.y, r.width, r.height]
  }
  // Where a document point shows in the 3D view now, by searching picks near a guess.
  cap.findOnCar = (docX, docY, step = 6) => {
    const v = window.__test.editor.viewer
    const [x0, y0, w, h] = cap.pane3d()
    let best = null
    for (let y = y0 + 4; y < y0 + h - 4; y += step)
      for (let x = x0 + 4; x < x0 + w - 4; x += step) {
        const p = v.pick(x, y)
        if (!p) continue
        const d = Math.hypot(p.x - docX, p.y - docY)
        if (!best || d < best.d) best = { x, y, d }
      }
    return best
  }
})()

;(() => {
  const cap = window.__cap
  cap.numField = (label, within) => {
    const root = within ? document.querySelector(within) : document
    const el = [...root.querySelectorAll('label.num-field')].find((l) => l.querySelector('span')?.textContent.trim() === label && l.getBoundingClientRect().width > 0)
    if (!el) return null
    const r = el.querySelector('input').getBoundingClientRect()
    return [r.x + r.width / 2, r.y + r.height / 2]
  }
  cap.checkbox = (text) => {
    const el = [...document.querySelectorAll('label')].find((l) => l.textContent.trim() === text && l.querySelector('input[type=checkbox]') && l.getBoundingClientRect().width > 0)
    if (!el) return null
    const r = el.querySelector('input').getBoundingClientRect()
    return [r.x + r.width / 2, r.y + r.height / 2, el.querySelector('input').checked]
  }
  cap.pivot = () => {
    const t = window.__test.editor.transform
    const p = t.pivot()
    return cap.docToScreen(p[0], p[1])
  }
  // Centre of the red number board pixels inside a box of the template.
  cap.redCentre = (x0, y0, w, h) => {
    const g = window.__test.editor.liveryCanvas.getContext('2d')
    const d = g.getImageData(x0, y0, w, h).data
    let sx = 0, sy = 0, n = 0
    for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
      const i = (y * w + x) * 4
      if (d[i] > 150 && d[i + 1] < 70 && d[i + 2] < 70) { sx += x; sy += y; n++ }
    }
    return n ? [x0 + sx / n, y0 + sy / n, n] : null
  }
  // Where a document point shows in the 3D view, searched in a window around a guess.
  cap.findNear = (docX, docY, gx, gy, radius = 60, step = 3) => {
    const v = window.__test.editor.viewer
    let best = null
    for (let y = gy - radius; y <= gy + radius; y += step)
      for (let x = gx - radius; x <= gx + radius; x += step) {
        const p = v.pick(x, y)
        if (!p) continue
        const d = Math.hypot(p.x - docX, p.y - docY)
        if (!best || d < best.d) best = { x, y, d }
      }
    return best
  }
})()
