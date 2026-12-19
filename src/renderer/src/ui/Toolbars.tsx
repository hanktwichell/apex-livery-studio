import { useEffect, useState } from 'react'
import { editor, type Symmetry, type ToolId } from '../editor/Editor'
import type { SelMode } from '../editor/selection'
import type { MenuCommand } from '../../../shared/ipc'
import { NUMBER_STYLES, type NumberStyleId } from '../editor/numbers'
import { FontSelect } from './FontSelect'
import { Icons } from './icons'
import { TOOL_ICONS } from './toolIcons'
import { useEditor } from './useEditor'
import type { CursorInfo } from './CanvasView'

export const TOOLS: [ToolId, string, string][] = [
  ['move', 'Move', 'V'],
  ['crop', 'Crop', 'C'],
  ['marquee', 'Rectangular Marquee', 'M'],
  ['ellipse-marquee', 'Elliptical Marquee', 'Shift+M'],
  ['lasso', 'Lasso', 'L'],
  ['poly-lasso', 'Polygonal Lasso', 'Shift+L'],
  ['magic-wand', 'Magic Wand', 'W'],
  ['brush', 'Brush', 'B'],
  ['eraser', 'Eraser', 'E'],
  ['clone', 'Clone Stamp', 'S'],
  ['fill', 'Paint Bucket', 'G'],
  ['gradient', 'Gradient', 'Shift+G'],
  ['rect', 'Rectangle', 'U'],
  ['ellipse', 'Ellipse', 'Shift+U'],
  ['line', 'Line', 'Shift+U twice'],
  ['pen', 'Pen', 'P'],
  ['text', 'Type', 'T'],
  ['number', 'Number', 'Shift+T'],
  ['eyedropper', 'Eyedropper', 'I'],
  ['hand', 'Hand', 'H or hold Space'],
  ['zoom', 'Zoom', 'Z']
]

/** One line under the tool's name in its tooltip. */
const TOOL_HINTS: Record<ToolId, string> = {
  move: 'Drag the active layer. Ctrl-click picks the layer under the pointer.',
  crop: 'Drag a box, then press Enter to crop to it.',
  marquee: 'Select a rectangle. Shift adds, Alt subtracts.',
  'ellipse-marquee': 'Select an ellipse. Shift adds, Alt subtracts.',
  lasso: 'Draw a freehand selection.',
  'poly-lasso': 'Click corners to select a shape with straight sides.',
  'magic-wand': 'Select similar colors with one click.',
  brush: 'Paint with the foreground color, in 2D or on the 3D car.',
  eraser: 'Erase pixels on the active layer.',
  clone: 'Alt-click a source, then paint a copy of it.',
  fill: 'Fill an area of similar color.',
  gradient: 'Drag to draw a gradient from the foreground to the background color.',
  rect: 'Draw a rectangle shape.',
  ellipse: 'Draw an ellipse shape.',
  line: 'Draw a straight line.',
  pen: 'Click for corners, drag for curves. Click the first point to close.',
  text: 'Click on the canvas to add text.',
  number: 'Place a race number with outline, slant, and shadow.',
  eyedropper: 'Pick a color from the image.',
  hand: 'Drag to scroll the canvas.',
  zoom: 'Click to zoom in, Alt-click to zoom out.'
}

/** Key features one click away under the tools: [icon, name, menu command, shortcut, hint]. */
const ACTIONS: [string, string, MenuCommand, string, string][] = [
  ['act-transform', 'Free Transform', 'free-transform', 'Ctrl+T', 'Move, scale, and turn the active layer with handles and exact numbers.'],
  ['act-place', 'Place Logo or Image', 'import-image', 'Ctrl+Shift+P', 'Place an SVG, PDF, AI, PNG, or JPG as a logo layer.'],
  ['act-library', 'Logo and Palette Library', 'logo-library', 'Ctrl+Alt+L', 'Saved logos by company, built-in brand logos, and palettes.'],
  ['act-shapes', 'Preset Design Elements and Shapes', 'stripes', '', 'Stripes, two-tone, chevrons, and 95 shapes fitted to the car.'],
  ['act-numbers', 'Race Numbers on Car', 'race-numbers', 'Ctrl+Alt+R', 'Place a race number on the sides, hood, roof, and fin in one step.'],
  ['act-mirror', 'Copy Layer to Other Side', 'mirror-other-side', 'Ctrl+Alt+D', 'Copy the active layer to the same place on the other side of the car.'],
  ['act-colors', 'Livery Colors', 'livery-colors', 'Ctrl+Alt+K', 'Swap any color of the livery for another everywhere at once.'],
  ['act-photo', 'Photo Mode', 'photo-mode', 'Ctrl+Alt+P', 'Take pictures and videos of the car in a scene.']
]

/** Shortcuts are written with Ctrl; a Mac reads Cmd and Option. */
const isMac = navigator.platform.toLowerCase().includes('mac')
export function keyLabel(k: string): string {
  if (!isMac) return k
  return k.replace(/Ctrl\+/g, '\u2318').replace(/Alt\+/g, '\u2325').replace(/Shift\+/g, '\u21e7')
}

/** Where the toolbox draws a divider (before these tools). */
const DIVIDERS = new Set<ToolId>(['marquee', 'brush', 'rect', 'eyedropper'])

export const TOOL_NAMES: Record<ToolId, string> = Object.fromEntries(TOOLS.map(([id, n]) => [id, n])) as Record<ToolId, string>

/** A toolbox icon, drawn from Krita's tool icon set (see toolIcons.ts). */
function ToolIcon({ id }: { id: string }) {
  const icon = TOOL_ICONS[id]
  if (!icon) return null
  return <svg viewBox={icon.viewBox} aria-hidden="true" dangerouslySetInnerHTML={{ __html: icon.svg }} />
}

/** Groups of tools, each drawn as two columns with a divider between groups. */
function toolGroups(): [ToolId, string, string][][] {
  const groups: [ToolId, string, string][][] = []
  for (const t of TOOLS) {
    if (!groups.length || DIVIDERS.has(t[0])) groups.push([])
    groups[groups.length - 1].push(t)
  }
  return groups
}

export function Toolbox() {
  useEditor()
  const hasDoc = !!editor.doc
  return (
    <div className="toolbox">
      {toolGroups().map((group, gi) => (
        <div key={gi} style={{ display: 'contents' }}>
          {gi > 0 && <div className="div" />}
          <div className="tool-grid">
            {group.map(([id, name, key]) => (
              <button
                key={id}
                className={`tool${editor.tool === id ? ' on' : ''}`}
                aria-label={name}
                data-tip={name}
                data-tip-key={keyLabel(key)}
                data-tip-hint={TOOL_HINTS[id]}
                data-tip-side="right"
                onClick={() => editor.setTool(id)}
              >
                <ToolIcon id={id} />
              </button>
            ))}
          </div>
        </div>
      ))}
      <div className="div" />
      <div className="tool-grid">
        {ACTIONS.map(([icon, name, cmd, key, hint]) => (
          <button
            key={cmd}
            className="tool action"
            aria-label={name}
            data-tip={name}
            data-tip-key={keyLabel(key)}
            data-tip-hint={hasDoc ? hint : `${hint} Open a file first.`}
            data-tip-side="right"
            disabled={!hasDoc}
            onClick={() => void editor.command(cmd)}
          >
            <ToolIcon id={icon} />
          </button>
        ))}
      </div>
      <div className="swatches">
        <label className="sw fg" style={{ background: editor.fg }} data-tip="Foreground color" data-tip-side="right">
          <input type="color" value={editor.fg} onChange={(e) => editor.setColor('fg', e.target.value)} />
        </label>
        <label className="sw bg" style={{ background: editor.bg }} data-tip="Background color" data-tip-side="right">
          <input type="color" value={editor.bg} onChange={(e) => editor.setColor('bg', e.target.value)} />
        </label>
        <span className="swap" onClick={() => editor.swapColors()} data-tip="Swap colors" data-tip-key="X" data-tip-side="right">
          ⇄
        </span>
      </div>
    </div>
  )
}

const SEL_MODES: [SelMode, string, string][] = [
  ['replace', 'New', 'New selection'],
  ['add', 'Add', 'Add to the selection (or hold Shift)'],
  ['subtract', 'Subtract', 'Subtract from the selection (or hold Alt)'],
  ['intersect', 'Intersect', 'Keep only the overlap (or hold Shift+Alt)']
]

function SelModeButtons() {
  const s = editor.settings
  return (
    <div className="seg" title="Shift adds, Alt subtracts, Shift+Alt intersects">
      {SEL_MODES.map(([m, label, title]) => (
        <button key={m} className={s.selMode === m ? 'on' : ''} title={title} onClick={() => ((s.selMode = m), editor.emit())}>
          {label}
        </button>
      ))}
    </div>
  )
}

function SymmetryControls() {
  const s = editor.settings
  const d = editor.doc
  return (
    <>
      <span className="slider" title="Mirror strokes across an axis, or across the car to its other side (Shift+Y turns it on and off)">
        <span>Symmetry</span>
        <select value={s.symmetry} onChange={(e) => editor.setSymmetry(e.target.value as Symmetry)}>
          <option value="off">Off</option>
          <option value="x">Left / right</option>
          <option value="y">Top / bottom</option>
          <option value="xy">Four ways</option>
          {d?.game !== 'image' && <option value="car">Car sides</option>}
        </select>
      </span>
      {s.symmetry !== 'off' && s.symmetry !== 'car' && d && (
        <>
          {(s.symmetry === 'x' || s.symmetry === 'xy') && (
            <label title="The vertical axis's position, in pixels">
              X <input type="number" className="num" value={Math.round(editor.symmetryX)} onChange={(e) => editor.setSymmetryAxis(+e.target.value, null)} />
            </label>
          )}
          {(s.symmetry === 'y' || s.symmetry === 'xy') && (
            <label title="The horizontal axis's position, in pixels">
              Y <input type="number" className="num" value={Math.round(editor.symmetryY)} onChange={(e) => editor.setSymmetryAxis(null, +e.target.value)} />
            </label>
          )}
          <button onClick={() => editor.setSymmetryAxis(d.width / 2, d.height / 2)} title="Put the axes at the center of the image">
            Center
          </button>
        </>
      )}
    </>
  )
}

function Slider({ label, value, min, max, step = 1, unit = '', onChange, title }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (v: number) => void; title?: string }) {
  return (
    <span className="slider" title={title}>
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)} />
      <span className="val">
        {Math.round(value)}
        {unit}
      </span>
    </span>
  )
}

/** Works out + - * / and brackets; NaN for anything else. */
export function calc(text: string): number {
  const src = text.replace(/[%px°\s]/gi, '').replace(/,/g, '.')
  let i = 0
  const num = (): number => {
    if (src[i] === '(') {
      i++
      const v = sum()
      if (src[i++] !== ')') return NaN
      return v
    }
    if (src[i] === '-') {
      i++
      return -num()
    }
    if (src[i] === '+') {
      i++
      return num()
    }
    const m = /^\d*\.?\d+(e[+-]?\d+)?|^\d+\.?/i.exec(src.slice(i))
    if (!m) return NaN
    i += m[0].length
    return parseFloat(m[0])
  }
  const prod = (): number => {
    let v = num()
    while (src[i] === '*' || src[i] === '/') {
      const op = src[i++]
      const r = num()
      v = op === '*' ? v * r : v / r
    }
    return v
  }
  const sum = (): number => {
    let v = prod()
    while (src[i] === '+' || src[i] === '-') {
      const op = src[i++]
      const r = prod()
      v = op === '+' ? v + r : v - r
    }
    return v
  }
  const v = sum()
  return i === src.length ? v : NaN
}

/** A number field that applies on Enter or when it loses focus; arrow keys step it (Shift: x10). */
export function NumField({ label, value, onSet, unit, step = 1, digits = 1, width = 58, title }: { label: string; value: number; onSet: (v: number) => void; unit?: string; step?: number; digits?: number; width?: number; title?: string }) {
  const shown = String(Math.round(value * 10 ** digits) / 10 ** digits)
  const [text, setText] = useState(shown)
  const [focus, setFocus] = useState(false)
  useEffect(() => {
    if (!focus) setText(shown)
  }, [shown, focus])
  const apply = (): void => {
    // Sums like 512+16 or 300/2 are worked out.
    const v = calc(text)
    if (Number.isFinite(v)) onSet(v)
    else setText(shown)
  }
  return (
    <label className="num-field" title={title}>
      <span>{label}</span>
      <input
        type="text"
        style={{ width }}
        value={focus ? text : shown}
        onFocus={(e) => {
          setFocus(true)
          setText(shown)
          e.target.select()
        }}
        onBlur={() => {
          setFocus(false)
          apply()
        }}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            apply()
            ;(e.target as HTMLInputElement).select()
          } else if (e.key === 'Escape') {
            setText(shown)
            ;(e.target as HTMLInputElement).blur()
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            const v = value + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1)
            onSet(v)
            setText(String(Math.round(v * 10 ** digits) / 10 ** digits))
          }
          e.stopPropagation()
        }}
      />
      {unit && <span className="unit">{unit}</span>}
    </label>
  )
}

/** The 3x3 reference point picker: where the box turns about and scales from with Alt. */
function RefPicker() {
  const t = editor.transform!
  return (
    <span className="ref-picker" title="Reference point: what the box turns about and what typed sizes keep in place (drag the pivot on the canvas to put it anywhere)">
      {[-0.5, 0, 0.5].map((fy) =>
        [-0.5, 0, 0.5].map((fx) => (
          <button key={`${fx},${fy}`} className={t.ref[0] === fx && t.ref[1] === fy ? 'on' : ''} onClick={() => editor.setTransformRef(fx, fy)} />
        ))
      )}
    </span>
  )
}

/** Small alignment icons: a bar for the target edge or center line, two boxes lined up on it. */
function AlignIcon({ edge }: { edge: string }) {
  const v = edge === 'left' || edge === 'hcenter' || edge === 'right'
  const pos = { left: 2, hcenter: 8, right: 14, top: 2, vcenter: 8, bottom: 14 }[edge] ?? 8
  // Box offsets so the boxes touch the line the way the command puts them.
  const place = (len: number): number => (edge === 'left' || edge === 'top' ? pos : edge === 'right' || edge === 'bottom' ? pos - len : pos - len / 2)
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      {v ? (
        <>
          <rect x={pos - 0.5} y="1" width="1" height="14" fill="currentColor" />
          <rect x={place(10)} y="3" width="10" height="4" fill="currentColor" opacity="0.65" />
          <rect x={place(6)} y="9" width="6" height="4" fill="currentColor" opacity="0.65" />
        </>
      ) : (
        <>
          <rect x="1" y={pos - 0.5} width="14" height="1" fill="currentColor" />
          <rect x="3" y={place(10)} width="4" height="10" fill="currentColor" opacity="0.65" />
          <rect x="9" y={place(6)} width="4" height="6" fill="currentColor" opacity="0.65" />
        </>
      )}
    </svg>
  )
}

const ALIGN_EDGES: [string, string][] = [
  ['left', 'Align left edges'],
  ['hcenter', 'Align horizontal centers'],
  ['right', 'Align right edges'],
  ['top', 'Align top edges'],
  ['vcenter', 'Align vertical centers'],
  ['bottom', 'Align bottom edges']
]

const CROP_RATIOS: [string, number | null][] = [
  ['Free', null],
  ['Original', -1],
  ['1:1', 1],
  ['4:3', 4 / 3],
  ['3:2', 3 / 2],
  ['16:9', 16 / 9],
  ['4:5', 4 / 5],
  ['9:16', 9 / 16]
]

function CropBar() {
  const r = editor.cropRect
  const doc = editor.doc
  if (!r || !doc) return null
  const ratio = editor.cropRatio
  const pick = (v: number | null): void => {
    const k = v === -1 ? doc.width / doc.height : v
    editor.cropRatio = k
    if (k) {
      // Fit the box to the ratio about its center, inside its current size.
      let w = r.w
      let h = w / k
      if (h > r.h) {
        h = r.h
        w = h * k
      }
      editor.setCropRect({ x: r.x + (r.w - w) / 2, y: r.y + (r.h - h) / 2, w, h })
    } else editor.emit()
  }
  const sel = CROP_RATIOS.findIndex(([, v]) => (v === -1 ? ratio !== null && Math.abs(ratio - doc.width / doc.height) < 1e-9 : v === ratio))
  const set = (f: 'w' | 'h') => (v: number) => {
    const w = f === 'w' ? v : ratio ? v * ratio : r.w
    const h = f === 'h' ? v : ratio ? v / ratio : r.h
    editor.setCropRect({ x: r.x, y: r.y, w, h })
  }
  return (
    <>
      <span className="slider" title="Aspect ratio">
        <span>Ratio</span>
        <select value={sel < 0 ? 0 : sel} onChange={(e) => pick(CROP_RATIOS[+e.target.value][1])}>
          {CROP_RATIOS.map(([label], i) => (
            <option key={label} value={i}>
              {label}
            </option>
          ))}
        </select>
      </span>
      <NumField label="X" value={r.x} onSet={(v) => editor.setCropRect({ ...r, x: v })} unit="px" digits={0} />
      <NumField label="Y" value={r.y} onSet={(v) => editor.setCropRect({ ...r, y: v })} unit="px" digits={0} />
      <NumField label="W" value={r.w} onSet={set('w')} unit="px" digits={0} />
      <NumField label="H" value={r.h} onSet={set('h')} unit="px" digits={0} />
      <button onClick={() => editor.cancelCrop()} title="Back to the whole canvas (Esc)">
        Reset
      </button>
      <button className="primary" onClick={() => editor.applyCrop()} title="Crop to the box (Enter, or double-click inside it)">
        Crop
      </button>
    </>
  )
}

function MoveBar() {
  const target = editor.selection ? 'the selection' : 'the canvas'
  return (
    <>
      <span className="slider" title="Pick the layer under the pointer when you click. Ctrl-click does it once while this is off.">
        <span>Auto-select</span>
        <select value={editor.autoSelect} onChange={(e) => editor.setMoveOptions({ autoSelect: e.target.value as 'off' })}>
          <option value="off">Off</option>
          <option value="layer">Layer</option>
          <option value="group">Group</option>
        </select>
      </span>
      <label title="The active layer's box, with handles that start Free Transform">
        <input type="checkbox" checked={editor.showTransformControls} onChange={(e) => editor.setMoveOptions({ showTransformControls: e.target.checked })} />
        Transform controls
      </label>
      <label title="Snap to the canvas, the selection and other layers' edges and centers. Hold Ctrl to move freely.">
        <input type="checkbox" checked={editor.smartGuides} onChange={(e) => editor.setMoveOptions({ smartGuides: e.target.checked })} />
        Smart guides
      </label>
      <span className="align-btns" title={`Line the layer up with ${target}`}>
        {ALIGN_EDGES.map(([edge, label]) => (
          <button key={edge} className="icon-btn" title={`${label} (to ${target})`} disabled={!editor.activeLayer} onClick={() => editor.alignLayer(edge as 'left')}>
            <AlignIcon edge={edge} />
          </button>
        ))}
      </span>
    </>
  )
}

function TransformBar() {
  const t = editor.transform!
  const [px, py] = t.pivot()
  const size = t.size()
  const set = (f: Parameters<typeof editor.setTransformValue>[0]) => (v: number) => editor.setTransformValue(f, v)
  return (
    <>
      <RefPicker />
      <NumField label="X" value={px} onSet={set('x')} unit="px" title="Where the reference point sits" />
      <NumField label="Y" value={py} onSet={set('y')} unit="px" />
      <NumField label="W" value={size.w} onSet={set('w')} unit="px" />
      <button className={'icon-btn link' + (editor.transformLink ? ' on' : '')} title="Keep the proportions" onClick={() => ((editor.transformLink = !editor.transformLink), editor.emit())}>
        {editor.transformLink ? '🔗' : '↔'}
      </button>
      <NumField label="H" value={size.h} onSet={set('h')} unit="px" />
      <NumField label="" value={Math.abs(t.xf.sx) * 100} onSet={set('sx')} unit="%" width={52} title="Width as a percentage of the original" />
      <NumField label="" value={Math.abs(t.xf.sy) * 100} onSet={set('sy')} unit="%" width={52} title="Height as a percentage of the original" />
      <NumField label="∠" value={t.xf.rot} onSet={set('rot')} unit="°" step={1} digits={2} width={52} title="Angle (drag outside the box; Shift snaps to 15°)" />
      <NumField label="Skew" value={t.xf.skew} onSet={set('skew')} unit="°" digits={2} width={46} title="Horizontal skew (Ctrl+drag a side handle)" />
      <button title="Flip horizontal" onClick={() => editor.flip('h')}>
        Flip H
      </button>
      <button title="Flip vertical" onClick={() => editor.flip('v')}>
        Flip V
      </button>
      <button title="Rotate 90° counter-clockwise" onClick={() => editor.rotate90(-1)}>
        ↶
      </button>
      <button title="Rotate 90° clockwise" onClick={() => editor.rotate90(1)}>
        ↷
      </button>
      <button title="Back to the original's size, unturned" onClick={() => editor.resetTransform()}>
        Reset
      </button>
      <span className="spacer" />
      <button className="primary" onClick={() => editor.commitTransform()} title="Enter">
        Apply
      </button>
      <button onClick={() => editor.cancelTransform()} title="Esc">
        Cancel
      </button>
    </>
  )
}

export function OptionsBar() {
  useEditor()
  const s = editor.settings
  const set = (patch: Partial<typeof s>): void => {
    Object.assign(s, patch)
    editor.emit()
  }
  const t = editor.tool
  const brushy = t === 'brush' || t === 'eraser' || t === 'clone'
  const target = editor.editTarget(true)
  return (
    <div className="options">
      {editor.doc && (
        <button className="back-to-cars" onClick={() => void editor.closeDocument()} title="Close this file and pick another car or template (Ctrl+W). Asks to save changes first.">
          {Icons.back}
          Cars
        </button>
      )}
      <span className="tool-name">{TOOL_NAMES[t]}</span>
      <div
        className="opts-tool"
        onWheel={(e) => {
          // The bar scrolls sideways when a tool's options don't fit; a plain mouse wheel scrolls it too.
          const el = e.currentTarget
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && el.scrollWidth > el.clientWidth) el.scrollLeft += e.deltaY
        }}
      >
        {editor.transform ? (
          <TransformBar />
        ) : (
          <>
            {brushy && (
              <>
                <Slider label="Size" value={s.size} min={1} max={800} onChange={(v) => set({ size: v })} unit="px" title="[ and ] change the size" />
                <Slider label="Hardness" value={s.hardness * 100} min={0} max={100} onChange={(v) => set({ hardness: v / 100 })} unit="%" />
                <Slider label="Opacity" value={s.opacity * 100} min={1} max={100} onChange={(v) => set({ opacity: v / 100 })} unit="%" />
                <Slider label="Flow" value={s.flow * 100} min={1} max={100} onChange={(v) => set({ flow: v / 100 })} unit="%" />
                <label title="Pen pressure changes the brush size">
                  <input type="checkbox" checked={s.pressureSize} onChange={(e) => set({ pressureSize: e.target.checked })} />
                  Pressure
                </label>
                <Slider label="Smoothing" value={s.smoothing} min={0} max={100} onChange={(v) => set({ smoothing: v })} unit="%" title="Steadies the stroke: the brush trails the pointer (Krita's stabiliser)" />
                {t === 'clone' && (
                  <label title="Copy from the whole image; off copies from the layer you paint on">
                    <input type="checkbox" checked={s.cloneAll} onChange={(e) => set({ cloneAll: e.target.checked })} />
                    All layers
                  </label>
                )}
                {t !== 'clone' && <SymmetryControls />}
              </>
            )}
            {t === 'fill' && (
              <>
                <Slider label="Tolerance" value={s.tolerance} min={0} max={255} onChange={(v) => set({ tolerance: v })} />
                <Slider label="Opacity" value={s.opacity * 100} min={1} max={100} onChange={(v) => set({ opacity: v / 100 })} unit="%" />
                <label>
                  <input type="checkbox" checked={s.contiguous} onChange={(e) => set({ contiguous: e.target.checked })} />
                  Contiguous
                </label>
                <label>
                  <input type="checkbox" checked={s.sampleAll} onChange={(e) => set({ sampleAll: e.target.checked })} />
                  All layers
                </label>
              </>
            )}
            {t === 'gradient' && (
              <>
                <div className="seg">
                  <button className={s.gradient === 'linear' ? 'on' : ''} onClick={() => set({ gradient: 'linear' })}>
                    Linear
                  </button>
                  <button className={s.gradient === 'radial' ? 'on' : ''} onClick={() => set({ gradient: 'radial' })}>
                    Radial
                  </button>
                </div>
                <label>
                  <input type="checkbox" checked={s.gradientTransparent} onChange={(e) => set({ gradientTransparent: e.target.checked })} />
                  Foreground to transparent
                </label>
                <Slider label="Opacity" value={s.opacity * 100} min={1} max={100} onChange={(v) => set({ opacity: v / 100 })} unit="%" />
              </>
            )}
            {(t === 'rect' || t === 'ellipse' || t === 'line') && (
              <>
                {t !== 'line' && (
                  <div className="seg">
                    <button className={s.shapeFill ? 'on' : ''} onClick={() => set({ shapeFill: true })}>
                      Fill
                    </button>
                    <button className={!s.shapeFill ? 'on' : ''} onClick={() => set({ shapeFill: false })}>
                      Outline
                    </button>
                  </div>
                )}
                {(t === 'line' || !s.shapeFill) && <Slider label="Width" value={s.strokeWidth} min={1} max={200} onChange={(v) => set({ strokeWidth: v })} unit="px" />}
              </>
            )}
            {t === 'pen' && <PenOptions />}
            {t === 'number' && (
              <>
                <label title="Outlines for new numbers, in the background and foreground colors">
                  Style
                  <select value={s.numberStyle} onChange={(e) => set({ numberStyle: e.target.value as NumberStyleId })}>
                    {NUMBER_STYLES.map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Font
                  <FontSelect value={s.numberFont} onChange={(f) => set({ numberFont: f })} />
                </label>
              </>
            )}
            {(t === 'marquee' || t === 'ellipse-marquee' || t === 'lasso' || t === 'poly-lasso' || t === 'magic-wand') && <SelModeButtons />}
            {t === 'magic-wand' && (
              <>
                <span className="slider" title="What the wand looks at">
                  <span>Sample</span>
                  <select value={s.wandSample} onChange={(e) => set({ wandSample: e.target.value as typeof s.wandSample })}>
                    <option value="all">All layers</option>
                    <option value="layer">Active layer</option>
                    <option value="islands">UV islands (car panels)</option>
                  </select>
                </span>
                {s.wandSample !== 'islands' && (
                  <>
                    <Slider label="Tolerance" value={s.tolerance} min={0} max={255} onChange={(v) => set({ tolerance: v })} />
                    <label>
                      <input type="checkbox" checked={s.contiguous} onChange={(e) => set({ contiguous: e.target.checked })} />
                      Contiguous
                    </label>
                  </>
                )}
              </>
            )}
            {t === 'move' && <MoveBar />}
            {t === 'crop' && <CropBar />}
            {editor.doc && ['brush', 'eraser', 'fill', 'gradient', 'clone'].includes(t) && (
              <span className="chip" style={{ marginLeft: 4 }}>
                {target ? `On: ${target.layer.name}${target.which === 'mask' ? ' (mask)' : ''}${target.which === 'pixels' && target.layer.lockAlpha ? ' (alpha locked)' : ''}` : 'No layer'}
              </span>
            )}
          </>
        )}
      </div>
      {editor.doc?.game !== 'image' && (
        <>
          <div className="seg" title="Ctrl+1, Ctrl+2, Ctrl+3">
            <button className={editor.layout === '2d' ? 'on' : ''} onClick={() => editor.setLayout('2d')}>
              2D
            </button>
            <button className={editor.layout === 'split' ? 'on' : ''} onClick={() => editor.setLayout('split')}>
              2D + 3D
            </button>
            <button className={editor.layout === '3d' ? 'on' : ''} onClick={() => editor.setLayout('3d')}>
              3D
            </button>
          </div>
          <button className={editor.showWire ? 'on' : ''} onClick={() => editor.toggleWire()} title="Show the template's UV wireframe in 2D">
            Wire
          </button>
          <button className={editor.showExportMask ? 'on' : ''} onClick={() => editor.toggleExportMask()} title="Show the template's export mask in 2D">
            Mask
          </button>
        </>
      )}
      {editor.doc?.game === 'image' ? (
        <button className="primary" onClick={() => void editor.exportQuick()} title="Save a flat PNG, JPG, WebP or TGA (Ctrl+E). File > Save keeps the layers as a .psd.">
          Export Image
        </button>
      ) : editor.doc?.game === 'acc' ? (
        <button className="primary" onClick={() => void editor.installAccQuick()} title="Write decals.png and the car file into ACC's Customs folder, and clear ACC's old DDS copies (Ctrl+E)">
          Install in ACC
        </button>
      ) : editor.doc?.game === 'iracing' ? (
        <>
          <button
            className={editor.iracingLive ? 'on' : ''}
            onClick={() => void editor.toggleIracingLive()}
            title="Write the paint and spec map to iRacing's paint folder after each change, for iRacing's car viewer"
          >
            Live in iRacing
          </button>
          <button className="primary" onClick={() => void editor.exportIracingQuick()} title="Write car_<id>.tga and the spec map to iRacing's paint folder (Ctrl+E)">
            Export to iRacing
          </button>
        </>
      ) : (
        <button className="primary" disabled={!editor.doc} onClick={() => void editor.exportLmuQuick()} title="Write the TGA files to LMU (Ctrl+E)">
          Export to LMU
        </button>
      )}
    </div>
  )
}

export function StatusBar() {
  useEditor()
  const [cur, setCur] = useState<CursorInfo | null>(null)
  useEffect(() => {
    const on = (e: Event): void => setCur((e as CustomEvent<CursorInfo | null>).detail)
    window.addEventListener('lmu-cursor', on)
    return () => window.removeEventListener('lmu-cursor', on)
  }, [])
  const d = editor.doc
  const ls = editor.liveStatus
  return (
    <div className="status">
      {d && (
        <button className={`game-chip ${d.game}`} onClick={() => void editor.command('toggle-game')} title="What this file is for: an LMU livery, an iRacing paint, an ACC livery or a plain image. Click to switch.">
          {d.game === 'iracing' ? 'iRacing' : d.game === 'image' ? 'Image' : d.game === 'acc' ? 'ACC' : 'LMU'}
        </button>
      )}
      <span>{d ? `${d.name}  ${d.width} x ${d.height}` : 'No document'}</span>
      {cur && d && (
        <span>
          X {Math.round(cur.x)} Y {Math.round(cur.y)} {cur.source === '3d' ? '(on car)' : ''}
        </span>
      )}
      {editor.selection && <span>Selection {editor.selection.bounds().w} x {editor.selection.bounds().h}</span>}
      <span>{editor.history.undoLabel ? `Undo: ${editor.history.undoLabel}` : ''}</span>
      {editor.showGrid && <span>Grid {editor.gridSize} px{editor.snapToGrid ? ', snap' : ''}</span>}
      <span className="spacer" />
      {editor.followPath && (
        <span>
          <span className="dot on" />
          Following {editor.followPath.split(/[\\/]/).pop()}{' '}
          <a style={{ color: 'var(--text2)', cursor: 'pointer', textDecoration: 'underline' }} onClick={() => void editor.stopFollow()}>
            stop
          </a>
        </span>
      )}
      <span title={ls?.error ?? ''}>
        <span className={`dot${ls?.clients ? ' on' : ''}`} />
        Photoshop link {ls?.listening ? (ls.clients ? `connected (${ls.lastClientName ?? 'plugin'})` : `ready on port ${ls.port}`) : 'off'}
      </span>
      {editor.iracingLive && editor.iracingLiveStatus && (
        <span title={editor.iracingLiveStatus.error ?? ''}>
          <span className={`dot${editor.iracingLiveStatus.error ? '' : ' on'}`} />
          Live in iRacing: {editor.iracingLiveStatus.error ? "couldn't write" : editor.iracingLiveStatus.time ? `wrote ${editor.iracingLiveStatus.time}` : 'writing'}{editor.iracingLiveStatus.putBack ? `, put back ${editor.iracingLiveStatus.putBack}x` : ''} ({editor.iracingLiveStatus.where}){' '}
          <a style={{ color: 'var(--text2)', cursor: 'pointer', textDecoration: 'underline' }} onClick={() => editor.stopIracingLive()}>
            stop
          </a>
        </span>
      )}
      {d?.game === 'image' || d?.game === 'acc' ? null : d?.game === 'iracing' ? (
        <span>{editor.app?.iracingCustomerId ? `iRacing ID ${editor.app.iracingCustomerId}${editor.app.lastIracingExport?.carFolder ? ` → paint\\${editor.app.lastIracingExport.carFolder}` : ''}` : 'iRacing ID not set'}</span>
      ) : (
        <span>{editor.app?.exportFolder ? `Export: ${editor.app.lastExportName ?? ''} → ${editor.app.exportFolder}` : 'Export folder not set'}</span>
      )}
    </div>
  )
}

/** The Pen tool's options: how new paths are drawn, and the fill and stroke of the shape being edited. */
function PenOptions() {
  const s = editor.settings
  const set = (patch: Partial<typeof s>): void => {
    Object.assign(s, patch)
    editor.emit()
  }
  const layer = editor.vectorLayer
  const shape = layer ? editor.vectorShapeOf(layer) : null
  const p = shape?.paths[0]
  const one = !!shape && shape.paths.length === 1
  return (
    <>
      {!shape && (
        <>
          <div className="seg" title="How a closed path is drawn. An open path is always a line.">
            <button className={s.shapeFill ? 'on' : ''} onClick={() => set({ shapeFill: true })}>
              Fill
            </button>
            <button className={!s.shapeFill ? 'on' : ''} onClick={() => set({ shapeFill: false })}>
              Outline
            </button>
          </div>
          <Slider label="Width" value={s.strokeWidth} min={1} max={200} onChange={(v) => set({ strokeWidth: v })} unit="px" />
        </>
      )}
      {shape && p && (
        <>
          <span className="pen-style" title={one ? 'The shape\'s fill' : 'Sets the fill of every path in the shape'}>
            Fill
            <input type="color" value={p.fill ?? '#ffffff'} onChange={(e) => void editor.styleVector({ fill: e.target.value })} />
            <button className={!p.fill ? 'on' : ''} onClick={() => void editor.styleVector({ fill: p.fill ? null : editor.fg })}>
              {p.fill ? 'None' : 'Add'}
            </button>
          </span>
          <span className="pen-style" title={one ? 'The shape\'s outline' : 'Sets the outline of every path in the shape'}>
            Stroke
            <input type="color" value={p.stroke ?? '#000000'} onChange={(e) => void editor.styleVector({ stroke: e.target.value })} />
            <button className={!p.stroke ? 'on' : ''} onClick={() => void editor.styleVector({ stroke: p.stroke ? null : editor.fg, width: p.stroke ? undefined : Math.max(1, s.strokeWidth) })}>
              {p.stroke ? 'None' : 'Add'}
            </button>
          </span>
          {p.stroke && <Slider label="Width" value={Math.round(p.width)} min={1} max={200} onChange={(v) => void editor.styleVector({ width: v })} unit="px" />}
        </>
      )}
      <span className="pen-hint">
        {shape
          ? 'Drag points and handles. Click a line to add a point, Alt-click a point for a corner or curve, Delete removes it. Click away from the shape to start a new one.'
          : 'Click for corners, drag for curves. Click the first point to close the shape; Enter or a double-click ends an open line.'}
      </span>
    </>
  )
}
