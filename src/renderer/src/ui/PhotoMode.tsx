import { useEffect, useRef, useState } from 'react'
import { editor } from '../editor/Editor'
import { Modal } from './DialogsExtra'
import { PHOTO_ANGLES, PHOTO_LENSES, PHOTO_SCENES, PHOTO_SIZES, photoAngle, photoScene, photoSize } from '../three/photo'
import type { PhotoSettings } from '../../../shared/ipc'

// Photo Mode: pictures of the car to share. Pick a scene, an angle (or drag the preview to move
// around the car, wheel to zoom), a lens, depth of field and a size, then save a PNG up to 4K or
// a contact sheet with four angles. The 3D view shows the scene while the window is open.

const PREVIEW_W = 720

export function PhotoModeDialog() {
  const [s, setS] = useState<PhotoSettings>(() => editor.photo)
  const [sheet, setSheet] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const latest = useRef(s)
  latest.current = s
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const drag = useRef<{ x: number; y: number; yaw: number; pitch: number } | null>(null)
  const set = (patch: Partial<PhotoSettings>): void => setS((o) => ({ ...o, ...patch }))

  // The scene goes on the 3D view when it changes; the view's own light comes back on close.
  useEffect(() => {
    editor.applyPhotoScene(latest.current)
  }, [s.scene, s.top, s.bottom])
  useEffect(() => {
    editor.viewer?.setPhotoExposure(s.exposure)
  }, [s.exposure])
  useEffect(() => () => void editor.closePhotoMode(latest.current), [])

  // Redraw the preview shortly after the last change.
  useEffect(() => {
    const t = window.setTimeout(() => {
      const out = canvasRef.current
      if (!out) return
      try {
        const ratio = Math.min(2, window.devicePixelRatio || 1)
        let img: HTMLCanvasElement | null
        if (sheet) {
          img = editor.renderContactSheet({ ...s, sheetWidth: Math.round(PREVIEW_W * ratio) })
        } else {
          const { w, h } = photoSize(s.size)
          const pw = Math.round(PREVIEW_W * ratio * Math.min(1, ((w / h) * 405) / PREVIEW_W))
          img = editor.renderPhotoPreview(s, pw, Math.round((pw * h) / w))
        }
        if (!img) return
        out.width = img.width
        out.height = img.height
        out.style.width = `${img.width / ratio}px`
        out.style.height = `${img.height / ratio}px`
        out.getContext('2d')!.drawImage(img, 0, 0)
        setError(null)
      } catch (err) {
        setError((err as Error).message)
      }
    }, 40)
    return () => window.clearTimeout(t)
  }, [s, sheet])

  const close = (): void => {
    editor.dialog = null
    editor.emit()
  }
  const save = async (what: 'photo' | 'sheet'): Promise<void> => {
    setBusy(true)
    try {
      if (what === 'photo') await editor.exportPhoto(s)
      else await editor.exportContactSheet(s)
    } finally {
      setBusy(false)
    }
  }
  const scene = photoScene(s.scene)
  const size = photoSize(s.size)
  const custom = s.angle === 'custom'

  return (
    <Modal
      title="Photo Mode"
      width={1140}
      onClose={close}
      foot={
        <>
          <span className="small muted" style={{ marginRight: 'auto' }}>
            Drag the picture to move around the car. Scroll to zoom.
          </span>
          <button onClick={close}>Close</button>
          <button disabled={busy} onClick={() => void save('sheet')} title="Four angles in one image">
            Save Contact Sheet...
          </button>
          <button className="primary" disabled={busy} onClick={() => void save('photo')}>
            Save PNG ({size.w} x {size.h})...
          </button>
        </>
      }
    >
      <div className="photo-mode">
        <div className="photo-preview">
          <canvas
            ref={canvasRef}
            onPointerDown={(e) => {
              if (sheet) return
              e.currentTarget.setPointerCapture(e.pointerId)
              drag.current = { x: e.clientX, y: e.clientY, yaw: s.yaw, pitch: s.pitch }
            }}
            onPointerMove={(e) => {
              const d = drag.current
              if (!d) return
              const yaw = d.yaw - (e.clientX - d.x) * 0.4
              const pitch = Math.min(89.5, Math.max(-2, d.pitch + (e.clientY - d.y) * 0.3))
              set({ yaw: ((yaw + 540) % 360) - 180, pitch, angle: 'custom' })
            }}
            onPointerUp={() => (drag.current = null)}
            onWheel={(e) => {
              if (sheet) return
              set({ fill: Math.min(1.6, Math.max(0.4, s.fill * Math.exp(-e.deltaY * 0.0012))) })
            }}
          />
          {error && <div className="photo-error">{error}</div>}
          <div className="seg photo-tabs">
            <button className={!sheet ? 'on' : ''} onClick={() => setSheet(false)}>
              Picture
            </button>
            <button className={sheet ? 'on' : ''} onClick={() => setSheet(true)}>
              Contact sheet
            </button>
          </div>
        </div>
        <div className="photo-controls">
          <h3>Scene</h3>
          <div className="photo-grid">
            {PHOTO_SCENES.map((x) => (
              <button key={x.id} className={s.scene === x.id ? 'on' : ''} title={x.hint} onClick={() => set({ scene: x.id })}>
                {x.label}
              </button>
            ))}
          </div>
          {scene.id === 'gradient' && (
            <div className="row">
              <span className="lbl">Colors</span>
              <input type="color" value={s.top} onChange={(e) => set({ top: e.target.value })} title="Top of the backdrop" />
              <input type="color" value={s.bottom} onChange={(e) => set({ bottom: e.target.value })} title="Toward the floor" />
            </div>
          )}
          <div className="row">
            <span className="lbl">Exposure</span>
            <input className="grow" type="range" min={-2} max={2} step={0.1} value={s.exposure} onChange={(e) => set({ exposure: +e.target.value })} />
            <span className="photo-val">{s.exposure > 0 ? '+' : ''}{s.exposure.toFixed(1)}</span>
          </div>

          <h3>Camera</h3>
          <div className="photo-grid">
            {PHOTO_ANGLES.map((a) => (
              <button key={a.id} className={s.angle === a.id ? 'on' : ''} onClick={() => set({ angle: a.id, yaw: a.yaw, pitch: a.pitch })}>
                {a.label}
              </button>
            ))}
          </div>
          <div className="row">
            <span className="lbl">Around</span>
            <input className="grow" type="range" min={-180} max={180} step={1} value={Math.round(s.yaw)} onChange={(e) => set({ yaw: +e.target.value, angle: 'custom' })} />
            <span className="photo-val">{Math.round(s.yaw)}°</span>
          </div>
          <div className="row">
            <span className="lbl">Height</span>
            <input className="grow" type="range" min={-2} max={89.5} step={0.5} value={s.pitch} onChange={(e) => set({ pitch: +e.target.value, angle: 'custom' })} />
            <span className="photo-val">{Math.round(s.pitch)}°</span>
          </div>
          <div className="row">
            <span className="lbl">Lens</span>
            <div className="seg">
              {PHOTO_LENSES.map((mm) => (
                <button key={mm} className={s.lens === mm ? 'on' : ''} onClick={() => set({ lens: mm })} title={mm <= 35 ? 'Wide: strong perspective' : mm >= 85 ? 'Long: flat, compressed look' : 'Natural'}>
                  {mm}mm
                </button>
              ))}
            </div>
          </div>
          <div className="row">
            <span className="lbl">Zoom</span>
            <input className="grow" type="range" min={0.4} max={1.6} step={0.01} value={s.fill} onChange={(e) => set({ fill: +e.target.value })} />
            <span className="photo-val">{Math.round(s.fill * 100)}%</span>
          </div>
          {custom && <div className="small muted" style={{ marginLeft: 84 }}>Your own angle. Pick a preset to go back.</div>}

          <h3>Depth of field</h3>
          <div className="row">
            <span className="lbl">Blur</span>
            <input className="grow" type="range" min={0} max={1} step={0.01} value={s.dof} onChange={(e) => set({ dof: +e.target.value })} />
            <span className="photo-val">{s.dof < 0.005 ? 'Off' : `${Math.round(s.dof * 100)}%`}</span>
          </div>
          <label className="row" style={{ marginLeft: 84 }} title="Off: only the middle of the car is in focus, like a real lens wide open">
            <input type="checkbox" checked={s.sharpCar} onChange={(e) => set({ sharpCar: e.target.checked })} />
            Keep the whole car sharp
          </label>

          <h3>Picture</h3>
          <div className="row">
            <span className="lbl">Size</span>
            <select className="grow" value={s.size} onChange={(e) => set({ size: e.target.value })}>
              {PHOTO_SIZES.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.label}
                </option>
              ))}
            </select>
          </div>

          <h3>Contact sheet</h3>
          <div className="photo-sheet-angles">
            {s.sheetAngles.map((a, i) => (
              <select
                key={i}
                value={a}
                aria-label={`Angle ${i + 1}`}
                onChange={(e) => {
                  const next = [...s.sheetAngles]
                  next[i] = e.target.value
                  set({ sheetAngles: next })
                }}
              >
                {PHOTO_ANGLES.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.label}
                  </option>
                ))}
              </select>
            ))}
          </div>
          <div className="row">
            <span className="lbl">Width</span>
            <select value={s.sheetWidth} onChange={(e) => set({ sheetWidth: +e.target.value })}>
              <option value={3840}>3840 (4K)</option>
              <option value={1920}>1920</option>
            </select>
            <label style={{ marginLeft: 12 }} title="Livery name, car, game, designer and date under the pictures">
              <input type="checkbox" checked={s.caption} onChange={(e) => set({ caption: e.target.checked })} />
              Caption
            </label>
          </div>
          <div className="small muted">
            {s.sheetAngles.map((a) => photoAngle(a).label).join(', ')}. The Share Package uses these settings for its pictures too.
          </div>
        </div>
      </div>
    </Modal>
  )
}
