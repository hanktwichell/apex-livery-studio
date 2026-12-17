import { useEffect, useRef, useState } from 'react'
import { editor } from '../editor/Editor'
import { Modal } from './DialogsExtra'
import { useEditor } from './useEditor'

// Dialogs for logos and for the image itself (size, canvas).

/** Swaps an SVG logo's colours, previewed on the canvas and in 3D as they change. */
function SvgColorsDialog() {
  const [colors] = useState<string[]>(() => editor.recolorColors)
  const [map, setMap] = useState<Record<string, string>>(() => Object.fromEntries(colors.map((c) => [c, c])))
  const done = useRef(false)
  useEffect(() => {
    void editor.previewRecolor(map)
  }, [map])
  const close = (apply: boolean): void => {
    done.current = true
    editor.endRecolor(apply)
    editor.dialog = null
    editor.emit()
  }
  const set = (from: string, to: string): void => setMap((m) => ({ ...m, [from]: to }))
  return (
    <Modal
      title="Logo Colours"
      width={460}
      onClose={() => close(false)}
      foot={
        <>
          <button onClick={() => setMap(Object.fromEntries(colors.map((c) => [c, c])))}>Reset</button>
          <span style={{ flex: 1 }} />
          <button onClick={() => close(false)}>Cancel</button>
          <button className="primary" onClick={() => close(true)}>
            Apply
          </button>
        </>
      }
    >
      {colors.length ? (
        <>
          <p className="muted small" style={{ marginTop: 0 }}>
            Every use of a colour in the SVG changes together. The logo stays a vector, sharp at any size.
          </p>
          <div className="svg-colors">
            {colors.map((c) => (
              <div className="row" key={c}>
                <span className="swatch" style={{ background: c }} title={c} />
                <code>{c}</code>
                <span className="muted">to</span>
                <input type="color" value={map[c]} onChange={(e) => set(c, e.target.value)} />
                <input
                  type="text"
                  style={{ width: 80 }}
                  defaultValue={map[c]}
                  key={map[c]}
                  onKeyDown={(e) => {
                    e.stopPropagation()
                    if (e.key !== 'Enter') return
                    const v = (e.target as HTMLInputElement).value.trim()
                    if (/^#?[0-9a-f]{6}$/i.test(v)) set(c, v.startsWith('#') ? v.toLowerCase() : `#${v.toLowerCase()}`)
                  }}
                />
                <button className="ghost" title="Use the foreground colour" onClick={() => set(c, editor.fg)}>
                  FG
                </button>
              </div>
            ))}
          </div>
        </>
      ) : (
        <p className="muted">This SVG has no plain colours to change (it may use gradients or images only).</p>
      )}
    </Modal>
  )
}

function closeDialog(): void {
  editor.dialog = null
  editor.emit()
}

/** Number input that keeps typing to itself (no tool shortcuts) and applies on Enter. */
function Px({ value, onChange, onEnter, width = 90 }: { value: number; onChange: (v: number) => void; onEnter: () => void; width?: number }) {
  return (
    <input
      type="number"
      min={1}
      max={16384}
      step="any"
      value={Number.isFinite(value) ? Math.round(value * 100) / 100 : ''}
      style={{ width }}
      onChange={(e) => onChange(+e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Enter') onEnter()
      }}
    />
  )
}

/** Image Size: scales every layer. Logos and transformed layers are rendered again from their originals. */
function ImageSizeDialog() {
  const doc = editor.doc!
  const [w, setW] = useState(doc.width)
  const [h, setH] = useState(doc.height)
  const [link, setLink] = useState(true)
  const ratio = doc.height / doc.width
  const setWidth = (v: number): void => {
    setW(v)
    if (link) setH(Math.max(1, Math.round(v * ratio)))
  }
  const setHeight = (v: number): void => {
    setH(v)
    if (link) setW(Math.max(1, Math.round(v / ratio)))
  }
  const apply = (): void => {
    closeDialog()
    editor.imageSize(w, h)
  }
  return (
    <Modal
      title="Image Size"
      width={440}
      onClose={closeDialog}
      foot={
        <>
          <button onClick={closeDialog}>Cancel</button>
          <button className="primary" onClick={apply} disabled={!(w >= 1 && h >= 1)}>
            Apply
          </button>
        </>
      }
    >
      <p className="muted small" style={{ marginTop: 0 }}>
        Now {doc.width} x {doc.height} px. Logos, text and transformed layers are rendered again from their originals, and plain layers keep theirs, so sizing down and back up loses nothing until you paint on a layer.
      </p>
      <div className="row">
        <span className="lbl">Width</span>
        <Px value={w} onChange={setWidth} onEnter={apply} />
        <span className="muted">px</span>
        <Px value={(w / doc.width) * 100} onChange={(v) => setWidth(Math.max(1, Math.round((doc.width * v) / 100)))} onEnter={apply} width={70} />
        <span className="muted">%</span>
      </div>
      <div className="row">
        <span className="lbl">Height</span>
        <Px value={h} onChange={setHeight} onEnter={apply} />
        <span className="muted">px</span>
        <Px value={(h / doc.height) * 100} onChange={(v) => setHeight(Math.max(1, Math.round((doc.height * v) / 100)))} onEnter={apply} width={70} />
        <span className="muted">%</span>
      </div>
      <div className="row">
        <span className="lbl" />
        <label>
          <input type="checkbox" checked={link} onChange={(e) => setLink(e.target.checked)} />
          Keep proportions
        </label>
      </div>
      {doc.game !== 'image' && (
        <p className="small" style={{ color: 'var(--warn, #e8a33d)' }}>
          {doc.game === 'iracing' ? 'iRacing reads 2048 x 2048 paints.' : 'LMU reads square liveries (4096 or 2048).'} The 3D view maps the texture by its UVs, so any size shows on the car.
        </p>
      )}
    </Modal>
  )
}

const ANCHORS: [number, number][] = [0, 0.5, 1].flatMap((y) => [0, 0.5, 1].map((x) => [x, y] as [number, number]))

/** Canvas Size: grows or cuts the canvas around the image, from an anchor. */
function CanvasSizeDialog() {
  const doc = editor.doc!
  const [w, setW] = useState(doc.width)
  const [h, setH] = useState(doc.height)
  const [anchor, setAnchor] = useState<[number, number]>([0.5, 0.5])
  const [fill, setFill] = useState<'transparent' | 'white' | 'black' | 'background'>('transparent')
  const bottom = doc.root.children[0]
  const hasBackground = bottom?.kind === 'pixel' && !bottom.source
  const apply = (): void => {
    closeDialog()
    const colour = fill === 'transparent' || !hasBackground ? null : fill === 'white' ? '#ffffff' : fill === 'black' ? '#000000' : editor.bg
    editor.canvasSize(w, h, anchor[0], anchor[1], colour)
  }
  return (
    <Modal
      title="Canvas Size"
      width={440}
      onClose={closeDialog}
      foot={
        <>
          <button onClick={closeDialog}>Cancel</button>
          <button className="primary" onClick={apply} disabled={!(w >= 1 && h >= 1)}>
            Apply
          </button>
        </>
      }
    >
      <p className="muted small" style={{ marginTop: 0 }}>
        Now {doc.width} x {doc.height} px. Nothing is scaled. Pixels outside the new canvas are cut from plain layers; logos keep their originals.
      </p>
      <div className="row">
        <span className="lbl">Width</span>
        <Px value={w} onChange={setW} onEnter={apply} />
        <span className="muted">px</span>
        <span className="muted small">{w - doc.width >= 0 ? '+' : ''}{Math.round(w - doc.width)}</span>
      </div>
      <div className="row">
        <span className="lbl">Height</span>
        <Px value={h} onChange={setH} onEnter={apply} />
        <span className="muted">px</span>
        <span className="muted small">{h - doc.height >= 0 ? '+' : ''}{Math.round(h - doc.height)}</span>
      </div>
      <div className="row">
        <span className="lbl">Anchor</span>
        <div className="ref-picker anchor-picker" title="Where the image stays">
          {ANCHORS.map(([x, y]) => (
            <button key={`${x},${y}`} className={anchor[0] === x && anchor[1] === y ? 'on' : ''} onClick={() => setAnchor([x, y])} />
          ))}
        </div>
      </div>
      {hasBackground && (
        <div className="row">
          <span className="lbl">New area</span>
          <select value={fill} onChange={(e) => setFill(e.target.value as typeof fill)}>
            <option value="transparent">Transparent</option>
            <option value="white">White</option>
            <option value="black">Black</option>
            <option value="background">Background colour</option>
          </select>
          <span className="muted small">on "{bottom.name}"</span>
        </div>
      )}
    </Modal>
  )
}

export function ImageDialogs() {
  useEditor()
  switch (editor.dialog) {
    case 'svg-colors':
      return <SvgColorsDialog />
    case 'image-size':
      return editor.doc ? <ImageSizeDialog /> : null
    case 'canvas-size':
      return editor.doc ? <CanvasSizeDialog /> : null
    default:
      return null
  }
}
