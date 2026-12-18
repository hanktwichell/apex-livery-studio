import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { editor } from '../editor/Editor'
import { NumField } from './Toolbars'
import { DEFAULT_FOV, clamp, cssTransform, fitPlacement, focalToFov, fovToFocal, moveBy, rotateAt, trace, wrapAngle, zoomAt, type TracePlacement } from './photoTrace'

// Reference photo tracing: a photo of a real car over the 3D view, to line the model up with
// and copy its livery. With "Adjust" on, the left button drags the photo, the wheel sizes it
// about the pointer and Shift + wheel turns it; the right button still orbits the car.

const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  avif: 'image/avif',
  svg: 'image/svg+xml'
}

export function useTrace(): ReturnType<typeof trace.get> {
  useSyncExternalStore(trace.subscribe, trace.version)
  return trace.get()
}

/** Loads a photo from a file's bytes, or says why it can't. */
async function loadPhoto(name: string, blob: Blob): Promise<void> {
  const url = URL.createObjectURL(blob)
  const img = new Image()
  img.src = url
  try {
    await img.decode()
  } catch {
    URL.revokeObjectURL(url)
    editor.toast(`${name} could not be shown. Use a PNG, JPG or WebP photo.`, 'error')
    return
  }
  const old = trace.get().photo
  if (old) URL.revokeObjectURL(old.url)
  const pane = editor.viewer?.renderer.domElement
  const w = pane?.clientWidth || 800
  const h = pane?.clientHeight || 600
  trace.set({
    photo: { name, url, width: img.naturalWidth, height: img.naturalHeight },
    placement: fitPlacement(img.naturalWidth, img.naturalHeight, w, h),
    adjusting: true,
    hidden: false,
    open: true
  })
}

async function choosePhoto(): Promise<void> {
  const f = await window.api.openFile('image')
  if (!f) return
  const name = f.path.split(/[\\/]/).pop() || f.path
  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  if (!MIME[ext]) {
    editor.toast('Use a PNG, JPG or WebP photo.', 'error')
    return
  }
  await loadPhoto(name, new Blob([f.data as BlobPart], { type: MIME[ext] }))
}

/** The photo itself, drawn over the car. Sits inside the 3D view's container. */
export function TraceLayer() {
  const t = useTrace()
  const ref = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 1, h: 1 })

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const win = el.ownerDocument.defaultView ?? window
    const ro = new win.ResizeObserver(() => setSize({ w: el.clientWidth || 1, h: el.clientHeight || 1 }))
    ro.observe(el)
    setSize({ w: el.clientWidth || 1, h: el.clientHeight || 1 })
    return () => ro.disconnect()
  }, [])

  // Pointer and wheel on the car canvas, caught before the 3D view's own handlers.
  useEffect(() => {
    const el = ref.current
    const host = el?.parentElement
    if (!el || !host) return
    let drag: { id: number; x: number; y: number; rotate: boolean } | null = null
    const onCanvas = (e: Event): boolean => (e.target as HTMLElement | null)?.tagName === 'CANVAS'
    const local = (e: MouseEvent): { x: number; y: number } => {
      const r = el.getBoundingClientRect()
      return { x: e.clientX - r.left, y: e.clientY - r.top }
    }
    const set = (p: TracePlacement): void => trace.set({ placement: p })

    const onDown = (e: PointerEvent): void => {
      const s = trace.get()
      if (!s.adjusting || !s.placement || s.hidden || e.button !== 0 || !onCanvas(e)) return
      e.stopImmediatePropagation()
      e.preventDefault()
      ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
      drag = { id: e.pointerId, ...local(e), rotate: e.altKey }
    }
    const onMove = (e: PointerEvent): void => {
      const s = trace.get()
      if (!drag || drag.id !== e.pointerId || !s.placement) return
      e.stopImmediatePropagation()
      const p = local(e)
      const w = el.clientWidth || 1
      const h = el.clientHeight || 1
      if (drag.rotate) {
        // Alt + drag turns the photo about its centre.
        const cx = w / 2 + s.placement.x * h
        const cy = h / 2 + s.placement.y * h
        const a0 = Math.atan2(drag.y - cy, drag.x - cx)
        const a1 = Math.atan2(p.y - cy, p.x - cx)
        set(rotateAt(s.placement, ((a1 - a0) * 180) / Math.PI, cx, cy, w, h))
      } else set(moveBy(s.placement, p.x - drag.x, p.y - drag.y, h))
      drag.x = p.x
      drag.y = p.y
    }
    const onUp = (e: PointerEvent): void => {
      if (!drag || drag.id !== e.pointerId) return
      e.stopImmediatePropagation()
      drag = null
      try {
        ;(e.target as HTMLElement).releasePointerCapture(e.pointerId)
      } catch {
        /* released */
      }
    }
    const onWheel = (e: WheelEvent): void => {
      const s = trace.get()
      if (!s.adjusting || !s.placement || s.hidden || !onCanvas(e)) return
      e.preventDefault()
      e.stopImmediatePropagation()
      const d = e.deltaY || e.deltaX
      if (!d) return
      const p = local(e)
      const w = el.clientWidth || 1
      const h = el.clientHeight || 1
      // Ctrl makes the steps finer.
      const fine = e.ctrlKey || e.metaKey ? 0.2 : 1
      if (e.shiftKey) set(rotateAt(s.placement, (d > 0 ? 1 : -1) * fine, p.x, p.y, w, h))
      else set(zoomAt(s.placement, Math.exp(-clamp(d, -100, 100) * 0.0015 * fine), p.x, p.y, w, h))
    }
    host.addEventListener('pointerdown', onDown, { capture: true })
    host.addEventListener('pointermove', onMove, { capture: true })
    host.addEventListener('pointerup', onUp, { capture: true })
    host.addEventListener('pointercancel', onUp, { capture: true })
    host.addEventListener('wheel', onWheel, { capture: true, passive: false })
    return () => {
      host.removeEventListener('pointerdown', onDown, { capture: true })
      host.removeEventListener('pointermove', onMove, { capture: true })
      host.removeEventListener('pointerup', onUp, { capture: true })
      host.removeEventListener('pointercancel', onUp, { capture: true })
      host.removeEventListener('wheel', onWheel, { capture: true })
    }
  }, [])

  const { photo, placement } = t
  return (
    <div ref={ref} className={`trace-layer${t.adjusting && photo ? ' adjusting' : ''}`}>
      {photo && placement && !t.hidden && (
        <img
          src={photo.url}
          alt=""
          draggable={false}
          width={photo.width}
          height={photo.height}
          style={{
            opacity: placement.opacity,
            mixBlendMode: t.difference ? 'difference' : 'normal',
            transform: cssTransform(placement, photo.width, photo.height, size.w, size.h)
          }}
        />
      )}
    </div>
  )
}

/** The tracing options along the bottom of the 3D view. */
export function TraceBar({ raised }: { raised: boolean }) {
  const t = useTrace()
  const v = editor.viewer
  const { photo, placement } = t

  // A field of view set for a photo carries over when the 3D view changes window.
  useEffect(() => {
    if (v && t.fov != null && Math.abs(v.camera.fov - t.fov) > 1e-6) v.setLens(t.fov)
  }, [v, t.fov])

  const update = (patch: Partial<TracePlacement>): void => {
    if (placement) trace.set({ placement: { ...placement, ...patch } })
  }
  const setFov = (fov: number): void => trace.set({ fov: clamp(fov, 4, 60) })
  const fov = t.fov ?? v?.camera.fov ?? DEFAULT_FOV

  return (
    <div
      className="place-bar trace-bar"
      style={raised ? { bottom: 40 } : undefined}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          e.stopPropagation()
        }
      }}
      onDrop={(e) => {
        const f = e.dataTransfer.files[0]
        if (!f) return
        e.preventDefault()
        e.stopPropagation()
        void loadPhoto(f.name, f)
      }}
    >
      <button onClick={() => void choosePhoto()} title="A photo of the real car to line up with the model (or drop one here)">
        {photo ? 'Change photo...' : 'Photo...'}
      </button>
      {photo && placement && (
        <>
          <button className={t.adjusting ? 'on' : ''} onClick={() => trace.set({ adjusting: !t.adjusting })} title="Left drag moves the photo, Alt + drag turns it, wheel sizes it, Shift + wheel turns it. Right drag still orbits the car.">
            Adjust
          </button>
          <button className={t.hidden ? 'on' : ''} onClick={() => trace.set({ hidden: !t.hidden })} title="Hide the photo for now">
            Hide
          </button>
          <label className="num-field" title="How see-through the photo is">
            <span>Opacity</span>
            <input type="range" min={0} max={100} value={Math.round(placement.opacity * 100)} onChange={(e) => update({ opacity: Number(e.target.value) / 100 })} style={{ width: 80 }} />
          </label>
          <NumField label="Size" value={placement.scale * 100} unit="%" digits={1} width={48} onSet={(s) => update({ scale: clamp(s / 100, 0.05, 20) })} title="Photo height as a share of the view's height" />
          <NumField label="Angle" value={placement.rot} unit="°" digits={1} width={44} onSet={(a) => update({ rot: wrapAngle(a) })} />
          <button className={placement.flip ? 'on' : ''} onClick={() => update({ flip: !placement.flip })} title="Mirror the photo, to match a photo of the other side">
            Flip
          </button>
          <button className={t.difference ? 'on' : ''} onClick={() => trace.set({ difference: !t.difference })} title="Show the photo as a difference: lined-up edges go dark">
            Difference
          </button>
          <button
            onClick={() => {
              const el = editor.viewer?.renderer.domElement
              trace.set({ placement: { ...fitPlacement(photo.width, photo.height, el?.clientWidth || 800, el?.clientHeight || 600), opacity: placement.opacity, flip: placement.flip } })
            }}
            title="Fit the photo to the view again"
          >
            Fit
          </button>
        </>
      )}
      <span className="sep" />
      <NumField label="Lens" value={fovToFocal(fov)} unit="mm" digits={0} width={40} onSet={(mm) => setFov(focalToFov(mm))} title="Camera lens, as on a full-frame camera. Track photos are often 200 mm or longer. The car keeps its size on screen." />
      {t.fov != null && Math.abs(t.fov - DEFAULT_FOV) > 1e-3 && <button onClick={() => setFov(DEFAULT_FOV)}>Default lens</button>}
      {photo && (
        <button onClick={() => trace.clear()} title="Take the photo away">
          Remove
        </button>
      )}
      <button onClick={() => trace.set({ open: false, adjusting: false })} title="Close the tracing options. The photo stays.">
        Close
      </button>
    </div>
  )
}
