import { useEffect, useRef, useState } from 'react'
import { editor } from '../editor/Editor'
import { Viewer, type CameraView } from '../three/Viewer'
import { publishCursor, type CursorInfo } from './CanvasView'
import { useEditor } from './useEditor'

// The live 3D preview. With the brush, eraser, bucket or eyedropper selected, the left button
// works on the car itself; the right button (or the left button off the car) orbits.

const VIEWS: [CameraView, string][] = [
  ['front34', '3/4 Front'],
  ['rear34', '3/4 Rear'],
  ['left', 'Left'],
  ['right', 'Right'],
  ['front', 'Front'],
  ['rear', 'Rear'],
  ['top', 'Top']
]

export default function View3D() {
  const hostRef = useRef<HTMLDivElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [turntable, setTurntable] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  useEditor()

  useEffect(() => {
    const host = hostRef.current!
    let viewer: Viewer
    try {
      viewer = new Viewer(host, editor.texLivery, editor.texRegion)
    } catch (err) {
      setError((err as Error).message)
      return
    }
    editor.attachViewer(viewer)
    const canvas = viewer.renderer.domElement

    let painting = false
    let last: { x: number; y: number; cx: number; cy: number } | null = null
    const paintTools = (): boolean => editor.paintOn3D && ['brush', 'eraser', 'fill', 'eyedropper'].includes(editor.tool)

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

    const onDown = (e: PointerEvent): void => {
      if (e.button !== 0 || !paintTools() || !editor.doc) return
      const hit = viewer.pick(e.clientX, e.clientY)
      if (!hit) return
      e.stopImmediatePropagation()
      e.preventDefault()
      const tool = editor.tool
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

    canvas.addEventListener('pointerdown', onDown, { capture: true })
    canvas.addEventListener('pointermove', onMove)
    canvas.addEventListener('pointerup', onUp)
    canvas.addEventListener('pointercancel', onUp)
    canvas.addEventListener('pointerleave', onLeave)
    window.addEventListener('lmu-cursor', onCursor)
    return () => {
      window.removeEventListener('lmu-cursor', onCursor)
      editor.attachViewer(null)
      viewer.dispose()
    }
  }, [])

  const v = editor.viewer
  const m = editor.model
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
      ) : (
        <>
          <div className="pane-tag">
            <span className="chip">{m ? m.name : 'No model'}</span>
            {editor.regionView3D && <span className="chip warn">Region map</span>}
            {editor.followPath && <span className="chip live">Following file</span>}
            {editor.liveDocName && <span className="chip live">Photoshop live</span>}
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
              className={editor.paintOn3D ? 'on' : ''}
              onClick={() => {
                editor.paintOn3D = !editor.paintOn3D
                editor.emit()
              }}
              title="Paint, fill and pick colours directly on the car"
            >
              Paint on car
            </button>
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
            <button onClick={() => void editor.screenshot3D()}>Screenshot</button>
          </div>
          {editor.doc && !editor.demoDoc && m?.format === 'built-in' && !dismissed && (
            <div className="no-model">
              <div className="box">
                <b>No 3D model for this template yet</b>
                <p>
                  The car shown is the built-in demo car. Its layout only matches the demo template, so this livery lands in the wrong places on it.
                </p>
                <p>
                  Load the real car's model (.glb, .gltf, .fbx or .obj, exported with the template's UVs) and link it to the template: next time it opens with the template.
                </p>
                <div className="row" style={{ justifyContent: 'center' }}>
                  <button className="primary" onClick={() => void editor.loadModelDialog()}>
                    Load car model...
                  </button>
                  <button onClick={() => setDismissed(true)}>Show the demo car anyway</button>
                </div>
              </div>
            </div>
          )}
          <div className="hint3d">
            {editor.paintOn3D && ['brush', 'eraser', 'fill', 'eyedropper'].includes(editor.tool)
              ? 'Left drag on the car paints. Right drag, or left drag off the car, orbits. Middle drag or Shift + drag pans. Wheel zooms.'
              : 'Drag to orbit. Middle drag or Shift + drag pans. Wheel zooms.'}
          </div>
        </>
      )}
    </div>
  )
}
