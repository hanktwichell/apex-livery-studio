import { useEffect, useRef, useState } from 'react'
import { editor, type VersionRef } from '../editor/Editor'
import { SHEET_VIEWS } from '../editor/approvalSheet'
import { changeText, pixelDiff, scaleTo, type LayerChange, type PixelDiff } from '../editor/versions'
import { createCanvas, ctx2d } from '../doc/document'
import type { CameraView } from '../three/Viewer'

// Two versions of a file (or a version and the open file) side by side, with a divider to drag
// across, or with the pixels that differ marked; the flat livery or the car from one side.

type Mode = 'side' | 'swipe' | 'diff'
type Show = 'flat' | CameraView

/** Image pixels per screen pixel and the image point at the pane's centre; null fits the image. */
interface View {
  k: number
  cx: number
  cy: number
}

/** Longest side of a car render: enough for a full-screen pane on a high-density display. */
const CAR_MAX = 2400

const closeDialog = (): void => {
  editor.dialog = null
  editor.emit()
}

function copyOf(c: HTMLCanvasElement): HTMLCanvasElement {
  const o = createCanvas(c.width, c.height)
  ctx2d(o).drawImage(c, 0, 0)
  return o
}

function fitView(pw: number, ph: number, iw: number, ih: number): View {
  return { k: Math.min(pw / iw, ph / ih) * 0.95, cx: iw / 2, cy: ih / 2 }
}

interface PaneProps {
  /** One image, or two (swipe: the first left of the divider). */
  images: HTMLCanvasElement[]
  labels: string[]
  view: View | null
  setView: (v: View | null) => void
  split?: number
  setSplit?: (s: number) => void
}

function Pane({ images, labels, view, setView, split, setSplit }: PaneProps) {
  const wrap = useRef<HTMLDivElement>(null)
  const cv = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState({ w: 1, h: 1 })
  const drag = useRef<{ kind: 'pan' | 'split'; x: number; y: number; v: View } | null>(null)
  const iw = images[0].width
  const ih = images[0].height
  const cur = view ?? fitView(size.w, size.h, iw, ih)

  useEffect(() => {
    const el = wrap.current!
    const ro = new ResizeObserver(() => setSize({ w: Math.max(1, el.clientWidth), h: Math.max(1, el.clientHeight) }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    const c = cv.current!
    const dpr = window.devicePixelRatio || 1
    c.width = Math.round(size.w * dpr)
    c.height = Math.round(size.h * dpr)
    const g = ctx2d(c)
    g.setTransform(1, 0, 0, 1, 0, 0)
    g.fillStyle = '#1b1d21'
    g.fillRect(0, 0, c.width, c.height)
    const ox = size.w / 2 - cur.cx * cur.k
    const oy = size.h / 2 - cur.cy * cur.k
    // Zoomed in, pixels show as squares so single-pixel changes can be checked.
    g.imageSmoothingEnabled = cur.k < 2
    g.imageSmoothingQuality = 'high'
    const sx = split !== undefined ? size.w * split : size.w
    images.forEach((img, i) => {
      g.save()
      if (images.length > 1) {
        g.beginPath()
        if (i === 0) g.rect(0, 0, sx * dpr, c.height)
        else g.rect(sx * dpr, 0, c.width - sx * dpr, c.height)
        g.clip()
      }
      g.setTransform(dpr * cur.k, 0, 0, dpr * cur.k, dpr * ox, dpr * oy)
      g.drawImage(img, 0, 0)
      g.restore()
    })
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.strokeStyle = 'rgba(255,255,255,0.12)'
    g.lineWidth = 1
    g.strokeRect(Math.round(ox) - 0.5, Math.round(oy) - 0.5, Math.round(iw * cur.k) + 1, Math.round(ih * cur.k) + 1)
    if (images.length > 1) {
      g.fillStyle = '#ff7a1a'
      g.fillRect(Math.round(sx) - 1, 0, 2, size.h)
      g.beginPath()
      g.arc(sx, size.h / 2, 11, 0, Math.PI * 2)
      g.fill()
      g.fillStyle = '#1a1206'
      g.beginPath()
      g.moveTo(sx - 7, size.h / 2)
      g.lineTo(sx - 2, size.h / 2 - 5)
      g.lineTo(sx - 2, size.h / 2 + 5)
      g.moveTo(sx + 7, size.h / 2)
      g.lineTo(sx + 2, size.h / 2 - 5)
      g.lineTo(sx + 2, size.h / 2 + 5)
      g.fill()
    }
  })

  const onWheel = (e: React.WheelEvent): void => {
    const r = wrap.current!.getBoundingClientRect()
    const mx = e.clientX - r.left
    const my = e.clientY - r.top
    const k = Math.min(32, Math.max(0.02, cur.k * Math.exp(-e.deltaY * 0.0015)))
    // The image point under the pointer stays under it.
    const px = cur.cx + (mx - size.w / 2) / cur.k
    const py = cur.cy + (my - size.h / 2) / cur.k
    setView({ k, cx: px - (mx - size.w / 2) / k, cy: py - (my - size.h / 2) / k })
  }
  const onDown = (e: React.PointerEvent): void => {
    if (e.button !== 0 && e.button !== 1) return
    const r = wrap.current!.getBoundingClientRect()
    const mx = e.clientX - r.left
    const near = split !== undefined && Math.abs(mx - size.w * split) < 14
    drag.current = { kind: near ? 'split' : 'pan', x: e.clientX, y: e.clientY, v: cur }
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
  }
  const onMove = (e: React.PointerEvent): void => {
    const d = drag.current
    if (!d) return
    if (d.kind === 'split') {
      const r = wrap.current!.getBoundingClientRect()
      setSplit?.(Math.min(1, Math.max(0, (e.clientX - r.left) / size.w)))
    } else setView({ k: d.v.k, cx: d.v.cx - (e.clientX - d.x) / d.v.k, cy: d.v.cy - (e.clientY - d.y) / d.v.k })
  }
  const onUp = (): void => {
    drag.current = null
  }
  return (
    <div className="cmp-pane" ref={wrap} onWheel={onWheel} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onDoubleClick={() => setView(null)}>
      <canvas ref={cv} />
      {labels[0] && <span className="cmp-tag left">{labels[0]}</span>}
      {labels[1] && <span className="cmp-tag right">{labels[1]}</span>}
    </div>
  )
}

function refKey(r: VersionRef): string {
  return String(r)
}

function parseRef(s: string): VersionRef {
  return s === 'now' ? 'now' : +s
}

export function CompareDialog() {
  const init = editor.compareWith ?? { a: editor.versions[editor.versions.length - 1]?.n ?? 'now', b: 'now' as VersionRef }
  const [a, setA] = useState<VersionRef>(init.a)
  const [b, setB] = useState<VersionRef>(init.b)
  const [mode, setMode] = useState<Mode>('side')
  const [show, setShow] = useState<Show>('flat')
  const [imgs, setImgs] = useState<{ a: HTMLCanvasElement; b: HTMLCanvasElement } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [view, setView] = useState<View | null>(null)
  const [split, setSplit] = useState(0.5)
  const [changes, setChanges] = useState<LayerChange[] | null | undefined>(undefined)
  const [diff, setDiff] = useState<PixelDiff | null>(null)
  const sizeKey = useRef('')
  const viewEl = useRef<HTMLDivElement>(null)
  const [area, setArea] = useState({ w: 1200, h: 700 })
  const has3D = !!editor.viewer?.modelObject && editor.doc?.game !== 'image'
  const versions = editor.versions

  // The view area's size, once it settles (the car is rendered to fit the panes).
  useEffect(() => {
    const el = viewEl.current!
    let t = 0
    const read = (): void => setArea({ w: Math.max(100, el.clientWidth), h: Math.max(100, el.clientHeight) })
    read()
    const ro = new ResizeObserver(() => {
      clearTimeout(t)
      t = window.setTimeout(read, 250)
    })
    ro.observe(el)
    return () => {
      clearTimeout(t)
      ro.disconnect()
    }
  }, [])
  const car = show !== 'flat' && has3D
  const paneW = mode === 'side' ? (area.w - 6) / 2 : area.w
  const dpr = window.devicePixelRatio || 1
  const rs = Math.min(dpr, CAR_MAX / Math.max(paneW, area.h))
  const renderW = Math.round(paneW * rs)
  const renderH = Math.round(area.h * rs)
  const renderKey = car ? `${renderW}x${renderH}` : 'flat'

  // The pictures for the pair: flat liveries, or the car rendered with each.
  useEffect(() => {
    let live = true
    setError(null)
    void (async () => {
      const ia = await editor.loadVersionImages(a)
      const ib = await editor.loadVersionImages(b)
      if (!live) return
      if (!ia || !ib) {
        setImgs(null)
        setError("This version's pictures are missing from its folder.")
        return
      }
      let pa: HTMLCanvasElement
      let pb: HTMLCanvasElement
      if (show === 'flat' || !has3D) {
        // The open file's canvases change as it is edited: compare copies of them.
        pb = b === 'now' ? copyOf(ib.livery) : ib.livery
        pa = a === 'now' ? scaleTo(copyOf(ia.livery), pb.width, pb.height) : scaleTo(ia.livery, pb.width, pb.height)
      } else {
        ;[pa] = editor.renderCarWith(ia, [show], renderW, renderH)
        ;[pb] = editor.renderCarWith(ib, [show], renderW, renderH)
      }
      // A new picture size (flat to car) starts fitted.
      const key = `${pa.width}x${pa.height}`
      if (key !== sizeKey.current) {
        sizeKey.current = key
        setView(null)
      }
      setImgs({ a: pa, b: pb })
    })()
    return () => {
      live = false
    }
  }, [a, b, show, has3D, renderKey])

  // Layer changes come from each version's layer list (the open file's is read now).
  useEffect(() => {
    setChanges(undefined)
    const t = window.setTimeout(() => setChanges(editor.versionChanges(a, b)), 30)
    return () => clearTimeout(t)
  }, [a, b])

  // Counted after the pictures show.
  useEffect(() => {
    setDiff(null)
    if (!imgs) return
    const t = window.setTimeout(() => setDiff(pixelDiff(imgs.a, imgs.b)), 20)
    return () => clearTimeout(t)
  }, [imgs])
  const la = editor.versionLabel(a)
  const lb = editor.versionLabel(b)
  const pct = diff ? (diff.changed / diff.total) * 100 : 0
  const pctText = !diff ? '' : diff.changed === 0 ? 'No pixels differ.' : `${pct < 0.01 ? '<0.01' : pct < 10 ? pct.toFixed(2) : pct.toFixed(1)}% of the pixels differ.`

  const options = (
    <>
      {[...versions].reverse().map((e) => (
        <option key={e.n} value={refKey(e.n)}>
          {e.label}
        </option>
      ))}
      <option value="now">Current (open file)</option>
    </>
  )
  const entry = (r: VersionRef) => (r === 'now' ? null : versions.find((e) => e.n === r))
  const info = (r: VersionRef) => {
    const e = entry(r)
    if (!e) return <div className="muted small">{editor.doc?.dirty ? 'The open file, with its unsaved changes.' : 'The open file.'}</div>
    return (
      <div className="small">
        <div className="muted">{new Date(e.date).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</div>
        {e.note && <div className="cmp-note">{e.note}</div>}
      </div>
    )
  }

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && closeDialog()}>
      <div className="modal cmp-modal" onKeyDown={(e) => e.stopPropagation()}>
        <h2>Compare Versions</h2>
        <div className="cmp-bar">
          <select value={refKey(a)} onChange={(e) => setA(parseRef(e.target.value))} aria-label="First version">
            {options}
          </select>
          <button
            className="ghost"
            title="Swap"
            onClick={() => {
              setA(b)
              setB(a)
            }}
          >
            &#8644;
          </button>
          <select value={refKey(b)} onChange={(e) => setB(parseRef(e.target.value))} aria-label="Second version">
            {options}
          </select>
          <div className="seg" style={{ marginLeft: 12 }}>
            <button className={mode === 'side' ? 'on' : ''} onClick={() => setMode('side')}>
              Side by Side
            </button>
            <button className={mode === 'swipe' ? 'on' : ''} onClick={() => setMode('swipe')}>
              Swipe
            </button>
            <button className={mode === 'diff' ? 'on' : ''} onClick={() => setMode('diff')}>
              Difference
            </button>
          </div>
          <select value={has3D ? show : 'flat'} onChange={(e) => setShow(e.target.value as Show)} style={{ marginLeft: 12 }}>
            <option value="flat">Flat livery</option>
            {SHEET_VIEWS.map((v) => (
              <option key={v.id} value={v.id} disabled={!has3D}>
                Car: {v.label}
              </option>
            ))}
          </select>
          <span className="muted small cmp-hint">Scroll to zoom, drag to pan, double-click to fit.</span>
        </div>
        <div className="cmp-main">
          <div className="cmp-view" ref={viewEl}>
            {error && <div className="cmp-msg">{error}</div>}
            {!error && !imgs && <div className="cmp-msg muted">Loading...</div>}
            {!error && imgs && mode === 'side' && (
              <>
                <Pane images={[imgs.a]} labels={[la]} view={view} setView={setView} />
                <Pane images={[imgs.b]} labels={[lb]} view={view} setView={setView} />
              </>
            )}
            {!error && imgs && mode === 'swipe' && <Pane images={[imgs.a, imgs.b]} labels={[la, lb]} view={view} setView={setView} split={split} setSplit={setSplit} />}
            {!error && imgs && mode === 'diff' && diff && <Pane images={[diff.image]} labels={[`${la} to ${lb}`]} view={view} setView={setView} />}
          </div>
          <div className="cmp-side">
            <div className="section-title">{la}</div>
            {info(a)}
            <div className="section-title" style={{ marginTop: 10 }}>
              {lb}
            </div>
            {info(b)}
            <div className="section-title" style={{ marginTop: 14 }}>
              Pixels
            </div>
            <div className="small">{pctText || '...'}</div>
            {!has3D && <div className="muted small" style={{ marginTop: 4 }}>Open the 3D view to compare on the car.</div>}
            <div className="section-title" style={{ marginTop: 14 }}>
              Layers
            </div>
            <div className="cmp-changes">
              {changes === undefined && <div className="muted small">Reading layers...</div>}
              {changes === null && <div className="muted small">No layer list for this version.</div>}
              {changes && !changes.length && <div className="muted small">No layer changes.</div>}
              {changes?.map((c, i) => (
                <div key={i} className={`cmp-change ${c.what}`}>
                  <div className="cmp-path">{c.path}</div>
                  <div className="small muted">{changeText(c)}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="foot">
          <button
            disabled={!imgs}
            onClick={() => void editor.exportCompare(a, b, has3D ? show : 'flat', mode === 'diff')}
            title={mode === 'diff' ? 'Both versions and their differences' : 'Both versions'}
          >
            Save PNG...
          </button>
          <span className="spacer" />
          <button className="primary" onClick={closeDialog}>
            Close
          </button>
        </div>
      </div>
    </div>
  )
}
