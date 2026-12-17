import { useEffect, useState } from 'react'
import { editor, type Symmetry, type ToolId } from '../editor/Editor'
import type { SelMode } from '../editor/selection'
import { Icons } from './icons'
import { useEditor } from './useEditor'
import type { CursorInfo } from './CanvasView'

const TOOLS: [ToolId, string, string][] = [
  ['move', 'Move', 'V'],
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
  ['text', 'Type', 'T'],
  ['eyedropper', 'Eyedropper', 'I'],
  ['hand', 'Hand', 'H (or hold Space)'],
  ['zoom', 'Zoom', 'Z']
]

/** Where the toolbox draws a divider (before these tools). */
const DIVIDERS = new Set<ToolId>(['marquee', 'brush', 'rect', 'eyedropper'])

export const TOOL_NAMES: Record<ToolId, string> = Object.fromEntries(TOOLS.map(([id, n]) => [id, n])) as Record<ToolId, string>

export function Toolbox() {
  useEditor()
  return (
    <div className="toolbox">
      {TOOLS.map(([id, name, key], i) => (
        <div key={id} style={{ display: 'contents' }}>
          {i > 0 && DIVIDERS.has(id) && <div className="div" />}
          <button className={`tool${editor.tool === id ? ' on' : ''}`} title={`${name} (${key})`} onClick={() => editor.setTool(id)}>
            {Icons[id]}
          </button>
        </div>
      ))}
      <div className="swatches">
        <label className="sw fg" style={{ background: editor.fg }} title="Foreground colour">
          <input type="color" value={editor.fg} onChange={(e) => editor.setColor('fg', e.target.value)} />
        </label>
        <label className="sw bg" style={{ background: editor.bg }} title="Background colour">
          <input type="color" value={editor.bg} onChange={(e) => editor.setColor('bg', e.target.value)} />
        </label>
        <span className="swap" onClick={() => editor.swapColors()} title="Swap colours (X)">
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
      <span className="slider" title="Mirror strokes across an axis (Shift+Y turns it on and off)">
        <span>Symmetry</span>
        <select value={s.symmetry} onChange={(e) => editor.setSymmetry(e.target.value as Symmetry)}>
          <option value="off">Off</option>
          <option value="x">Left / right</option>
          <option value="y">Top / bottom</option>
          <option value="xy">Four ways</option>
        </select>
      </span>
      {s.symmetry !== 'off' && d && (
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
          <button onClick={() => editor.setSymmetryAxis(d.width / 2, d.height / 2)} title="Put the axes at the centre of the image">
            Centre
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
      <span className="tool-name">{TOOL_NAMES[t]}</span>
      <div className="opts-tool">
        {editor.transform ? (
          <>
            <span className="group">
              W {Math.round(Math.abs(editor.transform.xf.sx) * 100)}% H {Math.round(Math.abs(editor.transform.xf.sy) * 100)}% Angle {Math.round((editor.transform.xf.rot * 180) / Math.PI)}°
            </span>
            <span className="muted small">Drag corners to scale (Shift for free), outside to rotate (Shift snaps). Enter applies, Esc cancels.</span>
            <button className="primary" onClick={() => editor.commitTransform()}>
              Apply
            </button>
            <button onClick={() => editor.cancelTransform()}>Cancel</button>
          </>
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
                {t === 'clone' && <span className="muted small">{editor.cloneSource ? 'Paint to copy. Alt+click sets a new source.' : 'Alt+click where to copy from.'}</span>}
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
                <span className="muted small">Each shape goes on a new layer. Shift keeps it square.</span>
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
            {(t === 'marquee' || t === 'ellipse-marquee') && <span className="muted small">Ctrl+D deselects, Ctrl+Shift+I inverts. Painting stays inside the selection.</span>}
            {t === 'lasso' && <span className="muted small">Drag around an area.</span>}
            {t === 'poly-lasso' && <span className="muted small">Click the corners. Click the first point, double-click or press Enter to close. Backspace removes a point, Esc cancels.</span>}
            {t === 'magic-wand' && s.wandSample === 'islands' && <span className="muted small">Click a panel of the car to select it, using the template's export mask (or the loaded model's UVs).</span>}
            {t === 'text' && <span className="muted small">Click to place text. Edit it in the Layers panel.</span>}
            {t === 'move' && <span className="muted small">Drag to move the layer. Arrow keys nudge (Shift for 10 px). Ctrl+T to scale and rotate.</span>}
            {t === 'eyedropper' && <span className="muted small">Click in 2D or on the car. Alt-click with the brush does the same.</span>}
            {editor.doc && ['brush', 'eraser', 'fill', 'gradient', 'clone'].includes(t) && (
              <span className="chip" style={{ marginLeft: 4 }}>
                {target ? `On: ${target.layer.name}${target.which === 'mask' ? ' (mask)' : ''}${target.which === 'pixels' && target.layer.lockAlpha ? ' (alpha locked)' : ''}` : 'Select a layer to paint on'}
              </span>
            )}
          </>
        )}
      </div>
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
      {editor.doc?.game === 'iracing' ? (
        <button className="primary" onClick={() => void editor.exportIracingQuick()} title="Write car_<id>.tga and the spec map to iRacing's paint folder (Ctrl+E)">
          Export to iRacing
        </button>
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
        <button className={`game-chip ${d.game}`} onClick={() => void editor.command('toggle-game')} title="Which sim this file is for. Click to switch.">
          {d.game === 'iracing' ? 'iRacing' : 'LMU'}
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
      {d?.game === 'iracing' ? (
        <span>{editor.app?.iracingCustomerId ? `iRacing ID ${editor.app.iracingCustomerId}${editor.app.lastIracingExport?.carFolder ? ` → paint\\${editor.app.lastIracingExport.carFolder}` : ''}` : 'iRacing ID not set'}</span>
      ) : (
        <span>{editor.app?.exportFolder ? `Export: ${editor.app.lastExportName ?? ''} → ${editor.app.exportFolder}` : 'Export folder not set'}</span>
      )}
    </div>
  )
}
