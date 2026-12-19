import { useEffect, useRef, useState } from 'react'
import { editor } from '../editor/Editor'
import { Modal, Range } from './DialogsExtra'
import type { TraceResult } from '../editor/trace/traceLogo'
import { useEditor } from './useEditor'
import { BRANDS, brandSwatches } from '../editor/brandColors'

// Dialogs for logos and for the image itself (size, canvas).

/** Swaps an SVG logo's colors, previewed on the canvas and in 3D as they change. */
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
      title="Logo Colors"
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
            Each color changes everywhere it is used in the SVG.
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
                <button className="ghost" title="Use the foreground color" onClick={() => set(c, editor.fg)}>
                  FG
                </button>
              </div>
            ))}
          </div>
        </>
      ) : (
        <p className="muted">This SVG has no solid colors.</p>
      )}
    </Modal>
  )
}


/** Backdrops for the before and after views: the logo seen on light, dark and a checkerboard. */
const SHARPEN_BACKS: { key: string; label: string; css: string }[] = [
  { key: 'check', label: 'Checks', css: 'repeating-conic-gradient(#c9ccd1 0% 25%, #f2f3f5 0% 50%) 0 0 / 16px 16px' },
  { key: 'dark', label: 'Dark', css: '#22262b' },
  { key: 'light', label: 'Light', css: '#f2f3f5' }
]

/**
 * Sharpen Logo: a small or blurry logo picture traced into clean shapes, background left out.
 * Shown before and after here, and on the canvas and the car while the settings change.
 */
function SharpenLogoDialog() {
  const [before] = useState(() => editor.sharpenPicture)
  const [colors, setColors] = useState(0)
  const [removeBg, setRemoveBg] = useState(true)
  const [inside, setInside] = useState<'auto' | 'keep' | 'clear'>('auto')
  const [smooth, setSmooth] = useState(50)
  const [specks, setSpecks] = useState(0)
  const [back, setBack] = useState('check')
  const [result, setResult] = useState<TraceResult | null>(null)
  const [afterUrl, setAfterUrl] = useState('')
  const beforeUrl = useRef('')
  if (!beforeUrl.current && before) beforeUrl.current = before.toDataURL()
  useEffect(() => {
    let live = true
    const t = setTimeout(() => {
      void editor
        .previewSharpen({
          colors,
          removeBackground: removeBg,
          keepInside: inside === 'auto' ? 'auto' : inside === 'keep',
          smooth: smooth / 100,
          minArea: specks || undefined
        })
        .then((r) => {
          if (!live || !r) return
          setResult(r)
          setAfterUrl(URL.createObjectURL(new Blob([r.svg], { type: 'image/svg+xml' })))
        })
    }, 60)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [colors, removeBg, inside, smooth, specks])
  useEffect(() => () => void (afterUrl && URL.revokeObjectURL(afterUrl)), [afterUrl])
  const close = (apply: boolean): void => {
    editor.endSharpen(apply)
    editor.dialog = null
    editor.emit()
  }
  const w = before?.width ?? 1
  const h = before?.height ?? 1
  // Both views at the same size, as large as fits.
  const k = Math.min(380 / w, 150 / h)
  const box = { width: Math.round(w * k), height: Math.round(h * k) }
  const bg = SHARPEN_BACKS.find((b) => b.key === back)!.css
  const found = result?.background && result.background !== 'transparent' ? result.background : null
  return (
    <Modal
      title="Sharpen Logo"
      width={440}
      side
      onClose={() => close(false)}
      foot={
        <>
          <span className="muted small">{result ? `${result.colors.length} ${result.colors.length === 1 ? 'color' : 'colors'}, ${result.outlines} shapes` : 'Tracing...'}</span>
          <span style={{ flex: 1 }} />
          <button onClick={() => close(false)}>Cancel</button>
          <button className="primary" disabled={!result?.outlines} onClick={() => close(true)}>
            Apply
          </button>
        </>
      }
    >
      <p className="muted small" style={{ marginTop: 0 }}>
        Traces the picture into shapes in its own colors and removes the background. The layer keeps its place, size and angle.
      </p>
      <div className="sharpen-views">
        <div>
          <span className="muted small">Before ({w} x {h} px)</span>
          <div className="sharpen-view" style={{ ...box, background: bg }}>
            {beforeUrl.current && <img src={beforeUrl.current} style={{ ...box, imageRendering: 'auto' }} alt="Before" />}
          </div>
        </div>
        <div>
          <span className="muted small">After</span>
          <div className="sharpen-view" style={{ ...box, background: bg }}>
            {afterUrl && <img src={afterUrl} style={box} alt="After" />}
          </div>
        </div>
      </div>
      <div className="row">
        <span className="lbl">Backdrop</span>
        {SHARPEN_BACKS.map((b) => (
          <label key={b.key} className="small">
            <input type="radio" checked={back === b.key} onChange={() => setBack(b.key)} /> {b.label}
          </label>
        ))}
      </div>
      <div className="row">
        <span className="lbl">Colors</span>
        <select value={colors} onChange={(e) => setColors(+e.target.value)}>
          <option value={0}>Find them</option>
          {[1, 2, 3, 4, 5, 6, 7, 8, 10, 12].map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
        <span className="sharpen-swatches">
          {result?.colors.map((c) => (
            <span key={c.hex} className="swatch" style={{ background: c.hex }} title={`${c.hex}, ${Math.round(c.share * 100)}%`} />
          ))}
        </span>
      </div>
      <div className="row">
        <span className="lbl">Background</span>
        {result?.background === 'transparent' ? (
          <span className="muted small">Already transparent</span>
        ) : found ? (
          <label className="small">
            <input type="checkbox" checked={removeBg} onChange={(e) => setRemoveBg(e.target.checked)} /> Remove <span className="swatch" style={{ background: found, display: 'inline-block', width: 12, height: 12, verticalAlign: 'middle' }} /> {found}
          </label>
        ) : (
          <span className="muted small">{result ? 'None found at the edges' : ''}</span>
        )}
      </div>
      {found && removeBg && (
        <div className="row">
          <span className="lbl">Same color inside</span>
          <select value={inside} onChange={(e) => setInside(e.target.value as 'auto')} title="The background color where the logo surrounds it, like the middle of an O or letters cut into a box">
            <option value="auto">Keep in plates, clear holes</option>
            <option value="keep">Keep</option>
            <option value="clear">Clear</option>
          </select>
        </div>
      )}
      <Range label="Smoothing" value={smooth} min={0} max={100} unit="%" onChange={setSmooth} />
      <Range label="Drop specks under" value={specks} min={0} max={60} unit="px" onChange={setSpecks} />
    </Modal>
  )
}

/** A palette to recolor the livery with: from the file, the library or the built-in brand colors. */
interface PaletteChoice {
  key: string
  label: string
  colors: string[]
}

function paletteChoices(): { group: string; items: PaletteChoice[] }[] {
  const g = (list: { id: string; name: string; company?: string; colors: { hex: string }[] }[], place: string): PaletteChoice[] =>
    list.filter((v) => v.colors.length).map((v) => ({ key: `${place}:${v.id}`, label: v.company && !v.name.includes(v.company) ? `${v.company}: ${v.name}` : v.name, colors: v.colors.map((c) => c.hex) }))
  return [
    { group: 'In this file', items: g(editor.swatchGroups('file'), 'file') },
    { group: 'Library', items: g(editor.swatchGroups('library'), 'library') },
    {
      group: 'Brand colors',
      items: BRANDS.map((b) => ({ key: `brand:${b.name}`, label: b.name, colors: brandSwatches(b).map((c) => c.hex) })).filter((v) => v.colors.length)
    }
  ].filter((v) => v.items.length)
}

const HEX = /^#?[0-9a-f]{6}$/i

/**
 * Livery Colors: every color the livery is painted in, across its layers, each swapped for another
 * everywhere at once or all of them taken from a palette. Previewed in 2D and on the car.
 */
function LiveryColorsDialog() {
  const [colors] = useState(() => editor.liveryColorList)
  const [counts] = useState(() => editor.liveryColorLayers)
  const [area] = useState(() => editor.liveryColorArea)
  const same = (): Record<string, string> => Object.fromEntries(colors.map((c) => [c.hex, c.hex]))
  const [map, setMap] = useState<Record<string, string>>(same)
  const [range, setRange] = useState(48)
  const [choices] = useState(paletteChoices)
  const [palKey, setPalKey] = useState('')
  const [keepNeutrals, setKeepNeutrals] = useState(true)
  // Brand logos and lettering keep their own colors unless the user asks for everything.
  const [keepLogos, setKeepLogos] = useState(true)
  const palette = choices.flatMap((g) => g.items).find((p) => p.key === palKey)
  useEffect(() => {
    const t = setTimeout(() => void editor.previewLiveryColors(map, range, keepLogos), 120)
    return () => clearTimeout(t)
  }, [map, range, keepLogos])
  const close = (apply: boolean): void => {
    editor.endLiveryColors(apply)
    editor.dialog = null
    editor.emit()
  }
  const set = (from: string, to: string): void => setMap((m) => ({ ...m, [from]: to.toLowerCase() }))
  const quick = [...new Set([...colors.map((c) => c.hex), ...(palette?.colors ?? [])])]
  const changed = colors.filter((c) => map[c.hex] !== c.hex).length
  return (
    <Modal
      title="Livery Colors"
      width={540}
      side
      onClose={() => close(false)}
      foot={
        <>
          <button onClick={() => setMap(same())} disabled={!changed}>
            Reset
          </button>
          <span className="muted small">{changed ? `${changed} of ${colors.length} colors changed` : ''}</span>
          <span style={{ flex: 1 }} />
          <button onClick={() => close(false)}>Cancel</button>
          <button className="primary" onClick={() => close(true)} disabled={!changed}>
            Apply
          </button>
        </>
      }
    >
      <p className="muted small" style={{ marginTop: 0 }}>
        Changes each color in every layer that uses it. {counts.used} layer
        {counts.used === 1 ? '' : 's'}
        {counts.skipped ? `; ${counts.skipped} locked or template layer${counts.skipped === 1 ? '' : 's'} skipped` : ''}.
      </p>
      {area.on && (
        <p className="small livery-area" style={{ marginTop: 0 }}>
          <b>Only inside the selection.</b> The colors listed are the ones in the selected area, and nothing outside it changes.
          {area.left
            ? ` ${area.left} layer${area.left === 1 ? ' is' : 's are'} left as ${area.left === 1 ? 'it is' : 'they are'}: fill layers, and logos or text only partly selected.`
            : ''}{' '}
          Use Select {'>'} Deselect to change the whole livery.
        </p>
      )}
      <div className="livery-keep" role="radiogroup" aria-label="What changes">
        <label className="row small">
          <input type="radio" name="livery-keep" checked={keepLogos} onChange={() => setKeepLogos(true)} />
          <span>
            <b>Paint only.</b> Logos and text keep their own colors, including sponsors painted into a stock livery.
          </span>
        </label>
        <label className="row small">
          <input type="radio" name="livery-keep" checked={!keepLogos} onChange={() => setKeepLogos(false)} />
          <span>
            <b>Everything.</b> Logos and text change too.
          </span>
        </label>
        {editor.liveryColorsFinding && <p className="muted small" style={{ margin: 0 }}>Finding logos and text...</p>}
      </div>
      <div className="livery-colors">
        {colors.map((c) => (
          <div className="row" key={c.hex}>
            <span className="swatch" style={{ background: c.hex }} title={c.hex} />
            <code>{c.hex}</code>
            <span className="muted small share" title={`In ${c.layers.length} layer${c.layers.length === 1 ? '' : 's'}`}>
              {c.share >= 0.01 ? `${Math.round(c.share * 100)}%` : '<1%'}
            </span>
            <span className="muted">to</span>
            <input type="color" value={map[c.hex]} onChange={(e) => set(c.hex, e.target.value)} />
            <input
              type="text"
              style={{ width: 76 }}
              defaultValue={map[c.hex]}
              key={map[c.hex]}
              onKeyDown={(e) => {
                e.stopPropagation()
                if (e.key !== 'Enter') return
                const v = (e.target as HTMLInputElement).value.trim()
                if (HEX.test(v)) set(c.hex, v.startsWith('#') ? v : `#${v}`)
              }}
            />
            <select
              className="quick"
              value=""
              title="Use a color from the livery or the palette"
              onChange={(e) => e.target.value && set(c.hex, e.target.value)}
            >
              <option value="">Pick...</option>
              {quick
                .filter((q) => q !== map[c.hex])
                .map((q) => (
                  <option key={q} value={q}>
                    {q}
                    {colors.some((v) => v.hex === q) ? ' (livery)' : ''}
                  </option>
                ))}
              <option value={editor.fg}>Foreground {editor.fg}</option>
            </select>
            {map[c.hex] !== c.hex && (
              <button className="ghost" title="Keep this color" onClick={() => set(c.hex, c.hex)}>
                Undo
              </button>
            )}
          </div>
        ))}
      </div>
      <div className="row livery-range">
        <span className="lbl" title="How far a shade or edge may be from a color and still change with it">
          Range
        </span>
        <input className="grow" type="range" min={8} max={128} value={range} onChange={(e) => setRange(+e.target.value)} />
        <span className="muted small" style={{ width: 28 }}>
          {range}
        </span>
      </div>
      {choices.length > 0 && (
        <fieldset className="livery-palette">
          <legend>Recolor from a palette</legend>
          <div className="row">
            <select value={palKey} onChange={(e) => setPalKey(e.target.value)} style={{ flex: 1, minWidth: 0 }}>
              <option value="">Choose a palette...</option>
              {choices.map((g) => (
                <optgroup key={g.group} label={g.group}>
                  {g.items.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <button disabled={!palette} onClick={() => palette && setMap(editor.liveryPaletteTargets(palette.colors, keepNeutrals))}>
              Apply Palette
            </button>
          </div>
          {palette && (
            <div className="chips">
              {palette.colors.map((h, i) => (
                <span key={h + i} className="swatch" style={{ background: h }} title={h} />
              ))}
            </div>
          )}
          <label className="row small">
            <input type="checkbox" checked={keepNeutrals} onChange={(e) => setKeepNeutrals(e.target.checked)} />
            Keep black, white and grays
          </label>
          <p className="muted small" style={{ margin: 0 }}>
            The most used colors take the palette&apos;s colors in order.
          </p>
        </fieldset>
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
        Now {doc.width} x {doc.height} px.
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
          {doc.game === 'iracing' ? 'iRacing reads 2048 x 2048 paints.' : doc.game === 'acc' ? 'ACC reads decals.png at 2048 or 4096 and sponsors.png at 4096.' : 'LMU reads square liveries (4096 or 2048).'}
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
    const color = fill === 'transparent' || !hasBackground ? null : fill === 'white' ? '#ffffff' : fill === 'black' ? '#000000' : editor.bg
    editor.canvasSize(w, h, anchor[0], anchor[1], color)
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
        Now {doc.width} x {doc.height} px. Pixels outside the new canvas are deleted from pixel layers.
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
            <option value="background">Background color</option>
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
    case 'sharpen-logo':
      return editor.doc ? <SharpenLogoDialog /> : null
    case 'livery-colors':
      return editor.doc ? <LiveryColorsDialog /> : null
    case 'image-size':
      return editor.doc ? <ImageSizeDialog /> : null
    case 'canvas-size':
      return editor.doc ? <CanvasSizeDialog /> : null
    default:
      return null
  }
}
