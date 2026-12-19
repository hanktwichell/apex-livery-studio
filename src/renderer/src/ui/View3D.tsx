import { useEffect, useRef, useState } from 'react'
import { editor } from '../editor/Editor'
import { Viewer, type CameraView } from '../three/Viewer'
import { publishCursor, type CursorInfo } from './CanvasView'
import { NumField } from './Toolbars'
import { useEditor } from './useEditor'
import { TraceBar, TraceLayer, useTrace } from './TraceOverlay'
import { trace } from './photoTrace'
import type { PixelLayer } from '../doc/types'
import { SharpnessPanel, setSharpnessHover } from './SharpnessPanel'

// The live 3D preview. With the brush, eraser, bucket, eyedropper or magic wand selected, the
// left button works on the car itself (the wand selects the panel clicked); the right button
// (or the left button off the car) orbits. In "Place on car" mode the left button places
// logos and shapes and slides them over the car. The view can move to a window of its own.

const VIEWS: [CameraView, string][] = [
  ['front34', '3/4 Front'],
  ['rear34', '3/4 Rear'],
  ['left', 'Left'],
  ['right', 'Right'],
  ['front', 'Front'],
  ['rear', 'Rear'],
  ['top', 'Top']
]

const CAR_TOOLS = ['brush', 'eraser', 'fill', 'eyedropper', 'magic-wand']

export default function View3D({ popped = false }: { popped?: boolean }) {
  const hostRef = useRef<HTMLDivElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [turntable, setTurntable] = useState(false)
  useEditor()
  const tr = useTrace()

  useEffect(() => {
    const host = hostRef.current!
    const win = host.ownerDocument.defaultView ?? window
    let viewer: Viewer
    try {
      viewer = new Viewer(host, editor.texLivery, editor.texRegion)
    } catch (err) {
      setError((err as Error).message)
      return
    }
    editor.attachViewer(viewer)
    setTurntable(viewer.turntable)
    const canvas = viewer.renderer.domElement

    let painting = false
    let dragging = false
    let dragAt: { x: number; y: number } | null = null
    let dragFrame = 0
    let last: { x: number; y: number; cx: number; cy: number } | null = null
    const paintTools = (): boolean => editor.paintOn3D && CAR_TOOLS.includes(editor.tool)

    const addAt = (cx: number, cy: number, pressure: number): void => {
      const hit = viewer.pick(cx, cy)
      if (!hit) {
        editor.breakStroke()
        last = null
        return
      }
      if (last) {
        const jump = Math.hypot(hit.x - last.x, hit.y - last.y)
        // A big jump in texture space for a small move on screen means a UV seam.
        if (jump > editor.settings.size * 3 + 48) editor.breakStroke()
      }
      editor.strokeTo(hit.x, hit.y, pressure)
      last = { x: hit.x, y: hit.y, cx, cy }
    }

    const placeDown = (e: PointerEvent): boolean => {
      if (editor.placePending) return editor.placePendingAt(e.clientX, e.clientY, e.shiftKey)
      const hit = editor.carHit(e.clientX, e.clientY)
      const logo = hit && editor.logoAt(hit.x, hit.y)
      if (!logo) return false
      viewer.controls.enabled = false
      canvas.setPointerCapture(e.pointerId)
      editor.beginCarDrag(logo)
      dragging = true
      return true
    }

    const dragTo = (cx: number, cy: number): void => {
      dragAt = { x: cx, y: cy }
      if (dragFrame) return
      // One projection per frame, however fast the pointer moves.
      dragFrame = win.requestAnimationFrame(() => {
        dragFrame = 0
        if (!dragging || !dragAt) return
        const hit = editor.carHit(dragAt.x, dragAt.y)
        if (hit) editor.dragOnCar(hit)
      })
    }

    const onDown = (e: PointerEvent): void => {
      if (e.button === 0 && editor.place3D && editor.doc) {
        if (!editor.license.pro) {
          editor.requirePro('paint-3d')
          return
        }
        if (placeDown(e)) {
          e.stopImmediatePropagation()
          e.preventDefault()
        }
        return
      }
      if (e.button !== 0 || !paintTools() || !editor.doc) return
      const hit = viewer.pick(e.clientX, e.clientY)
      if (!hit) return
      e.stopImmediatePropagation()
      e.preventDefault()
      if (!editor.requirePro('paint-3d')) return
      const tool = editor.tool
      if (tool === 'magic-wand') {
        editor.selectIsland(hit.x, hit.y, editor.selModeFor(e.shiftKey, e.altKey))
        return
      }
      if (tool === 'eyedropper' || e.altKey) {
        editor.eyedrop(hit.x, hit.y)
        return
      }
      if (tool === 'fill') {
        editor.fillAt(hit.x, hit.y)
        return
      }
      viewer.controls.enabled = false
      canvas.setPointerCapture(e.pointerId)
      if (editor.beginStroke(hit.x, hit.y, e.pointerType === 'pen' ? e.pressure : 1, tool === 'eraser')) {
        painting = true
        last = { x: hit.x, y: hit.y, cx: e.clientX, cy: e.clientY }
      } else viewer.controls.enabled = true
    }

    const onMove = (e: PointerEvent): void => {
      if (dragging) {
        dragTo(e.clientX, e.clientY)
        return
      }
      if (editor.sharpnessView && !e.buttons) setSharpnessHover(viewer.densityAt(e.clientX, e.clientY))
      if (editor.place3D && !e.buttons && editor.doc) {
        const hit = editor.carHit(e.clientX, e.clientY)
        canvas.style.cursor = !hit ? '' : editor.placePending ? 'crosshair' : editor.logoAt(hit.x, hit.y) ? 'move' : ''
      } else if (canvas.style.cursor) canvas.style.cursor = ''
      if (painting) {
        const evs = e.getCoalescedEvents?.() ?? [e]
        for (const ev of evs.length ? evs : [e]) {
          const p = ev.pointerType === 'pen' ? ev.pressure : 1
          if (last) {
            // Walk the screen path in small steps so strokes follow the surface.
            const dist = Math.hypot(ev.clientX - last.cx, ev.clientY - last.cy)
            const steps = Math.min(40, Math.floor(dist / 3))
            const sx = last.cx
            const sy = last.cy
            for (let i = 1; i <= steps; i++) addAt(sx + ((ev.clientX - sx) * i) / (steps + 1), sy + ((ev.clientY - sy) * i) / (steps + 1), p)
          }
          addAt(ev.clientX, ev.clientY, p)
        }
        return
      }
      if (!editor.doc) return
      const brushy = editor.tool === 'brush' || editor.tool === 'eraser'
      if (!brushy || e.buttons) {
        viewer.setCursor(null, 0)
        return
      }
      const hit = viewer.pick(e.clientX, e.clientY)
      viewer.setCursor(hit, editor.settings.size / 2)
      publishCursor(hit ? { x: hit.x, y: hit.y, source: '3d' } : null)
    }

    const onUp = (e: PointerEvent): void => {
      if (dragging) {
        dragging = false
        if (dragFrame) win.cancelAnimationFrame(dragFrame)
        dragFrame = 0
        const hit = dragAt && editor.carHit(dragAt.x, dragAt.y)
        if (hit) editor.dragOnCar(hit)
        dragAt = null
        viewer.controls.enabled = true
        try {
          canvas.releasePointerCapture(e.pointerId)
        } catch {
          /* released */
        }
        editor.endCarDrag()
        return
      }
      if (!painting) return
      painting = false
      last = null
      viewer.controls.enabled = true
      try {
        canvas.releasePointerCapture(e.pointerId)
      } catch {
        /* released */
      }
      editor.endStroke()
    }

    const onLeave = (): void => {
      setSharpnessHover(null)
      if (!painting) {
        viewer.setCursor(null, 0)
        publishCursor(null)
      }
    }

    const onCursor = (e: Event): void => {
      const info = (e as CustomEvent<CursorInfo | null>).detail
      if (info?.source === '3d') return
      const brushy = editor.tool === 'brush' || editor.tool === 'eraser'
      viewer.setCursor(info && brushy ? info : null, editor.settings.size / 2)
    }

    // Over the car in "Place on car" mode, Ctrl + wheel resizes the selected logo and Shift +
    // wheel turns it; the plain wheel still zooms.
    const onWheel = (e: WheelEvent): void => {
      if (!editor.place3D || !(e.ctrlKey || e.metaKey || e.shiftKey)) return
      const l = editor.activeLayer
      if (l?.kind !== 'pixel' || !l.source) return
      e.preventDefault()
      e.stopImmediatePropagation()
      const d = e.deltaY || e.deltaX
      if (!d) return
      if (e.shiftKey) editor.adjustLogo(l, { rotate: d > 0 ? 2 : -2 }, 'Turn Logo')
      else editor.adjustLogo(l, { scale: Math.exp(-Math.max(-100, Math.min(100, d)) * 0.002) }, 'Logo Size')
    }

    host.addEventListener('wheel', onWheel, { capture: true, passive: false })
    canvas.addEventListener('pointerdown', onDown, { capture: true })
    canvas.addEventListener('pointermove', onMove)
    canvas.addEventListener('pointerup', onUp)
    canvas.addEventListener('pointercancel', onUp)
    canvas.addEventListener('pointerleave', onLeave)
    window.addEventListener('lmu-cursor', onCursor)
    return () => {
      host.removeEventListener('wheel', onWheel, { capture: true })
      if (dragFrame) win.cancelAnimationFrame(dragFrame)
      window.removeEventListener('lmu-cursor', onCursor)
      editor.attachViewer(null)
      viewer.dispose()
    }
  }, [])

  const v = editor.viewer
  const m = editor.model
  const choices = m ? [] : editor.modelChoices()
  return (
    <div style={{ position: 'absolute', inset: 0 }}>
      <div ref={hostRef} style={{ position: 'absolute', inset: 0 }} onContextMenu={(e) => e.preventDefault()} />
      {error ? (
        <div className="gl-error">
          <div>
            <b>The 3D view could not start.</b>
            <p className="muted">{error}</p>
            <p className="muted">Update your graphics driver, or turn off "Use hardware acceleration" in other apps that hold the GPU.</p>
          </div>
        </div>
      ) : !m ? (
        <div className="no-model">
          <div className="box">
            <b>{editor.doc ? 'No Car Model' : '3D Preview'}</b>
            {choices.length > 0 && (
              <select aria-label="Car model" value="" onChange={(e) => void editor.pickCarModel(e.target.value)} style={{ display: 'block', margin: '10px auto', maxWidth: '100%' }}
                title="Loads the car, and with a file open, opens it with this file's template from now on">
                <option value="" disabled>Choose a car...</option>
                {choices.map((c) => (
                  <option key={c.path} value={c.path}>{c.label}</option>
                ))}
              </select>
            )}
            <button onClick={() => void editor.loadModelDialog()} title="A car whose UVs match the template. Link to Template in the Car panel opens it with the template from then on">
              Load Car Model...
            </button>
          </div>
        </div>
      ) : (
        <>
          <TraceLayer />
          <div className="pane-tag" style={{ bottom: 8 + (editor.place3D ? 32 : 0) + (tr.open ? 32 : 0) }}>
            {editor.regionView3D && <span className="chip warn">Region map</span>}
            {editor.sharpnessView && <span className="chip warn">Texture sharpness</span>}
            {editor.followPath && <span className="chip live">Following file</span>}
            {editor.liveDocName && <span className="chip live">Photoshop live</span>}
            {editor.settings.symmetry === 'car' && <span className="chip">Mirror</span>}
            {editor.place3D && editor.placePending && <span className="chip live">Placing {editor.placePending.name}</span>}
            {tr.photo && !tr.hidden && <span className="chip">Photo: {tr.photo.name}</span>}
            <span className="chip car-name" title={m.name}>
              {m.name}
            </span>
          </div>
          <div className="toolbar3d">
            {VIEWS.map(([id, label]) => (
              <button key={id} onClick={() => editor.setView(id)}>
                {label}
              </button>
            ))}
            <button className={editor.regionView3D ? 'on' : ''} onClick={() => editor.setRegionView(!editor.regionView)} title="Show the region (material) map on the car (Ctrl+R)">
              Regions
            </button>
            <button
              className={editor.sharpnessView ? 'on' : ''}
              onClick={() => editor.setSharpnessView(!editor.sharpnessView)}
              title="Color the car by how many of the file's pixels cover each centimeter, to see where logos will look soft"
            >
              Sharpness
            </button>
            <button
              className={editor.paintOn3D ? 'on' : ''}
              onClick={() => {
                if (!editor.paintOn3D && !editor.requirePro('paint-3d')) return
                editor.paintOn3D = !editor.paintOn3D
                if (editor.paintOn3D) editor.place3D = false
                editor.emit()
              }}
              title="Brush, Eraser, Paint Bucket, Eyedropper and Magic Wand work on the car. Right drag orbits, middle drag pans."
            >
              Paint on car
              {!editor.license.pro && <span className="pro-tag">Pro</span>}
            </button>
            <button
              className={editor.settings.symmetry === 'car' ? 'on' : ''}
              onClick={() => editor.setSymmetry(editor.settings.symmetry === 'car' ? 'off' : 'car')}
              title="Car sides symmetry: strokes and fills repeat on the other side of the car"
            >
              Mirror
            </button>
            <button
              className={editor.place3D ? 'on' : ''}
              onClick={() => {
                if (!editor.place3D && !editor.requirePro('paint-3d')) return
                editor.place3D = !editor.place3D
                if (editor.place3D) editor.paintOn3D = false
                else editor.placePending = null
                editor.emit()
              }}
              title="Place logos and shapes on the car (Ctrl + wheel resizes, Shift + wheel rotates)"
            >
              Place on car
              {!editor.license.pro && <span className="pro-tag">Pro</span>}
            </button>
            <button
              className={editor.dialog === 'seam-check' ? 'on' : ''}
              onClick={() => (editor.dialog === 'seam-check' ? editor.closeSeamCheck() : editor.seamCheckDialog())}
              title="Mark where the design breaks across the template's seams, and fix them"
            >
              Seams
            </button>
            {editor.canMirrorToOtherSide(editor.activeLayer) && (
              <button
                onClick={(e) => editor.mirrorToOtherSide(editor.activeLayer, e.shiftKey)}
                title="Copy the selected layer to the other side of the car. Shift-click for a mirror image."
              >
                Other side
              </button>
            )}
            <button
              className={turntable ? 'on' : ''}
              onClick={() => {
                if (!v) return
                v.turntable = !v.turntable
                setTurntable(v.turntable)
              }}
            >
              Turntable
            </button>
            <button onClick={() => editor.openShowcase()} title="Record the car turning, or a timelapse of the saved versions, as MP4 or GIF (Photo Mode's Video tab)">
              Record
              {!editor.license.pro && <span className="pro-tag">Pro</span>}
            </button>
            <button
              className={tr.open ? 'on' : ''}
              onClick={() => trace.set({ open: !tr.open, adjusting: tr.open ? false : tr.adjusting })}
              title="Line a photo of the real car up with the model, to copy its livery"
            >
              Photo
            </button>
            <button onClick={() => editor.openPhotoMode()} title="Pictures of the car to share: scenes, angles, depth of field, 4K PNG and contact sheet (Ctrl+Alt+P)">
              Photo Mode
              {!editor.license.pro && <span className="pro-tag">Pro</span>}
            </button>
            <button onClick={() => void editor.screenshot3D()}>Screenshot</button>
            <span className="sep" />
            {popped ? (
              <>
                <button
                  className={editor.view3DOnTop ? 'on' : ''}
                  onClick={() => void editor.setView3DOnTop(!editor.view3DOnTop)}
                  title="Keep this window above others"
                >
                  Keep on Top
                </button>
                <button onClick={() => editor.setView3DWindow(false)} title="Put the 3D view back in the main window">
                  Dock
                </button>
              </>
            ) : (
              <button onClick={() => editor.setView3DWindow(true)} title="Move the 3D view to its own window">
                Pop Out
              </button>
            )}
          </div>
          {editor.sharpnessView && <SharpnessPanel raised={editor.place3D} />}
          {editor.place3D && <PlaceBar />}
          {tr.open && <TraceBar raised={editor.place3D} />}
        </>
      )}
    </div>
  )
}

/** Options for "Place on car": what to place, wrapped or flat, and the selected logo's size and angle. */
function PlaceBar() {
  const a = editor.activeLayer
  const logo: PixelLayer | null = a?.kind === 'pixel' && a.source ? a : null
  const wrapped = logo ? !!logo.source!.decal : editor.placeWrap
  const width = logo ? editor.logoWidth(logo) : null
  const setWrap = (on: boolean): void => {
    editor.placeWrap = on
    if (logo) editor.setLogoWrap(logo, on)
    editor.emit()
  }
  return (
    <div className="place-bar">
      <button onClick={() => void editor.armLogoFile()} title="Choose an SVG or image, then click the car (Shift + click places another)">
        Logo file...
      </button>
      <button onClick={() => void editor.armShape('rect')} title="A rectangle in the foreground color">
        Rectangle
      </button>
      <button onClick={() => void editor.armShape('ellipse')}>Ellipse</button>
      <button onClick={() => void editor.armShape('circle')}>Circle</button>
      <button onClick={() => void editor.armShape('stripe')}>Stripe</button>
      {editor.placePending && (
        <button
          onClick={() => {
            editor.placePending = null
            editor.emit()
          }}
        >
          Cancel
        </button>
      )}
      <span className="sep" />
      <div className="seg" title={logo ? `${logo.name}: wrapped to the car's shape, or flat on the texture` : 'How new logos are placed'}>
        <button className={wrapped ? 'on' : ''} onClick={() => setWrap(true)}>
          Wrap
        </button>
        <button className={!wrapped ? 'on' : ''} onClick={() => setWrap(false)}>
          Flat
        </button>
      </div>
      {logo && width && (
        <>
          <NumField label="W" value={width.value} unit={width.unit} digits={1} width={52} onSet={(v) => editor.setLogoWidth(logo, v)} title="Width of the selected logo" />
          <NumField label="Angle" value={logo.source!.xf.rot} unit="°" digits={1} width={44} onSet={(v) => editor.adjustLogo(logo, { angle: v }, 'Turn Logo')} />
          <button onClick={(e) => editor.mirrorToOtherSide(logo, e.shiftKey)} title="A copy on the other side of the car, reading the right way round. Shift-click for a mirror image.">
            Mirror to other side
          </button>
        </>
      )}
    </div>
  )
}
