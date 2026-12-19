import { ACC_PRESETS, accPresetOf } from '../editor/carPaints'
import { useEffect, useRef, useState } from 'react'
import { editor } from '../editor/Editor'
import { BRANDS } from '../editor/brandColors'
import { layerRev } from '../doc/document'
import type { AdjustmentLayer, Layer, LayerSource, PixelLayer, TextData, TextOutline } from '../doc/types'
import { BLEND_MODES, blendLabel } from '../doc/blend'
import { describeAdjustment } from '../doc/adjustments'
import { toHex, parseColor } from '../editor/pixels'
import { MAX_ARC, clampArc } from '../editor/textArc'
import { FontSelect } from './FontSelect'
import { finishName, finishOptions, sameRgb } from '../editor/finish'
import { FINISH_TEXTURES, defaultTexture, type FinishTextureKind } from '../iracing/specTexture'
import { numberToken } from '../editor/numbers'
import { NumField } from './Toolbars'
import { Icons } from './icons'
import { useEditor } from './useEditor'
import { openLayerStyle, toggleEffects } from '../editor/layerStyle'

const T = 64

function Thumb({ layer, mask, target, onClick }: { layer: Layer; mask?: boolean; target: boolean; onClick: (e: React.MouseEvent) => void }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const rev = layerRev(layer)
  const m = layer.mask
  useEffect(() => {
    const c = ref.current
    const doc = editor.doc
    if (!c || !doc) return
    const g = c.getContext('2d')!
    g.clearRect(0, 0, T, T)
    const k = T / Math.max(doc.width, doc.height)
    const ox = (T - doc.width * k) / 2
    const oy = (T - doc.height * k) / 2
    g.imageSmoothingQuality = 'medium'
    if (mask && m) {
      g.fillStyle = m.defaultColor >= 128 ? '#fff' : '#000'
      g.fillRect(ox, oy, doc.width * k, doc.height * k)
      if (m.defaultColor >= 128) {
        g.fillStyle = '#000'
        g.fillRect(ox + m.x * k, oy + m.y * k, m.canvas.width * k, m.canvas.height * k)
      }
      // The mask lives in the canvas's alpha: show it as white on black, like Photoshop.
      const tmp = document.createElement('canvas')
      tmp.width = T
      tmp.height = T
      const tg = tmp.getContext('2d')!
      tg.drawImage(m.canvas, ox + m.x * k, oy + m.y * k, m.canvas.width * k, m.canvas.height * k)
      tg.globalCompositeOperation = 'source-in'
      tg.fillStyle = '#fff'
      tg.fillRect(0, 0, T, T)
      g.drawImage(tmp, 0, 0)
      return
    }
    if (layer.kind === 'pixel' && layer.source?.placed) {
      // A logo fills its thumbnail, so small logos on a big canvas can be told apart.
      const lc = layer.canvas
      const k2 = Math.min(T / Math.max(lc.width, lc.height), 8)
      g.drawImage(lc, (T - lc.width * k2) / 2, (T - lc.height * k2) / 2, lc.width * k2, lc.height * k2)
    } else if (layer.kind === 'pixel') {
      if (layer.canvas.width > 1 || layer.canvas.height > 1) g.drawImage(layer.canvas, ox + layer.x * k, oy + layer.y * k, layer.canvas.width * k, layer.canvas.height * k)
    } else if (layer.kind === 'fill') {
      g.fillStyle = `rgb(${layer.color.r},${layer.color.g},${layer.color.b})`
      g.fillRect(ox, oy, doc.width * k, doc.height * k)
    }
  }, [rev, layer, mask, m, m?.canvas])
  const icon = !mask && (layer.kind === 'group' ? Icons.folder : layer.kind === 'adjustment' ? Icons.adjust : null)
  return (
    <div className={`thumb${target ? ' target' : ''}`} onMouseDown={(e) => e.stopPropagation()} onClick={onClick} title={mask ? 'Layer mask: click to paint on it' : 'Layer pixels'}>
      {icon || <canvas ref={ref} width={T} height={T} />}
    </div>
  )
}

function LayerRow({ layer, depth, drop, setDrop }: { layer: Layer; depth: number; drop: { id: number; where: string } | null; setDrop: (d: { id: number; where: string } | null) => void }) {
  const [editing, setEditing] = useState(false)
  const active = editor.activeId === layer.id
  const role = editor.doc?.roleOf(layer)
  const cls = ['layer', active ? 'active' : '', !layer.visible ? 'hidden-l' : '', drop?.id === layer.id ? `drop-${drop.where}` : ''].join(' ')
  const fx = layer.effects && Object.keys(layer.effects).some((k) => k !== 'disabled' && k !== 'scale')
  return (
    <div
      className={cls}
      draggable={!editing}
      onDragStart={(e) => {
        e.dataTransfer.setData('text/x-lmu-layer', String(layer.id))
        e.dataTransfer.effectAllowed = 'move'
      }}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('text/x-lmu-layer')) return
        e.preventDefault()
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
        const f = (e.clientY - r.top) / r.height
        const where = layer.kind === 'group' && f > 0.3 && f < 0.7 ? 'into' : f < 0.5 ? 'above' : 'below'
        if (drop?.id !== layer.id || drop.where !== where) setDrop({ id: layer.id, where })
      }}
      onDragLeave={() => setDrop(null)}
      onDrop={(e) => {
        e.preventDefault()
        const id = Number(e.dataTransfer.getData('text/x-lmu-layer'))
        const where = (drop?.id === layer.id ? drop.where : 'above') as 'above' | 'below' | 'into'
        setDrop(null)
        if (id) editor.moveLayer(id, layer.id, where)
      }}
      onMouseDown={() => editor.selectLayer(layer.id, active && editor.editMask)}
      onDoubleClick={() => {
        // As in Photoshop: double-click the name to rename, anywhere else on the row for Layer Style.
        if (layer.kind === 'pixel' || layer.kind === 'fill') openLayerStyle(editor, 'blending', layer.id)
        else setEditing(true)
      }}
    >
      <div
        className="eye"
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation()
          editor.toggleVisible(layer)
        }}
        title="Show or hide"
      >
        {layer.visible ? Icons.eye : <span style={{ width: 15 }} />}
      </div>
      <div style={{ width: depth * 14, flex: '0 0 auto' }} />
      {layer.kind === 'group' ? (
        <div
          className="twisty"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={() => {
            layer.open = !layer.open
            editor.emit()
          }}
        >
          {layer.open ? '▾' : '▸'}
        </div>
      ) : (
        <div className="twisty" />
      )}
      {layer.clipping && <div className="clip-arrow">↳</div>}
      <Thumb layer={layer} target={active && !editor.editMask} onClick={() => editor.selectLayer(layer.id, false)} />
      {layer.mask && <Thumb layer={layer} mask target={active && editor.editMask} onClick={() => editor.selectLayer(layer.id, true)} />}
      <div className="name" title={layer.kind === 'adjustment' ? describeAdjustment(layer.adjustment) : layer.name}>
        {editing ? (
          <input
            type="text"
            autoFocus
            defaultValue={layer.name}
            onMouseDown={(e) => e.stopPropagation()}
            onBlur={(e) => {
              setEditing(false)
              if (e.target.value && e.target.value !== layer.name) editor.setProps(layer, { name: e.target.value }, 'Rename Layer')
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
              if (e.key === 'Escape') setEditing(false)
              e.stopPropagation()
            }}
          />
        ) : (
          <span
            onDoubleClick={(e) => {
              e.stopPropagation()
              setEditing(true)
            }}
          >
            {layer.name}
          </span>
        )}
      </div>
      {fx && (
        <span
          className={`fx${layer.effects?.disabled ? ' off' : ''}`}
          title={layer.effects?.disabled ? 'Effects hidden: click to edit, Alt-click to show them' : 'Layer style: click to edit, Alt-click to hide the effects'}
          onMouseDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            if (e.altKey) toggleEffects(editor, layer)
            else openLayerStyle(editor, 'blending', layer.id)
          }}
        >
          fx
        </span>
      )}
      {layer.finish && editor.doc && editor.doc.game !== 'image' && editor.doc.game !== 'acc' && (
        <span className="finish-chip" style={{ background: toHex(...layer.finish) }} title={`Finish: ${finishName(editor.doc.game, layer.finish, editor.regionFinishes)}`} />
      )}
      {layer.locked && <span style={{ width: 14, color: 'var(--text3)' }}>{Icons.lock}</span>}
      {layer.kind === 'pixel' && layer.lockAlpha && <span style={{ width: 14, color: 'var(--text3)' }} title="Alpha locked">{Icons.alphaLock}</span>}
      {layer.role === 'region' && <span className="badge region">Region</span>}
      {layer.role === 'spec' && <span className="badge spec">Spec map</span>}
      {layer.role === 'guide' && <span className="badge guide">Wire</span>}
      {layer.role === 'exportMask' && <span className="badge guide">Not exported</span>}
      {editor.isTemplatePart(layer) && (
        <span className="badge guide" title="Part of LMU's template. Don't change it.">
          Template
        </span>
      )}
      {!layer.role && role === undefined && layer.kind === 'pixel' && (layer as PixelLayer).textData && <span className="badge">{(layer as PixelLayer).textData!.number ? '#' : 'T'}</span>}
      {layer.kind === 'pixel' && (layer as PixelLayer).source?.decal && (
        <span className="badge logo" title="Wrapped to the car's shape">
          3D
        </span>
      )}
      {layer.kind === 'pixel' && (layer as PixelLayer).source?.placed && (
        <span className="badge logo" title={(layer as PixelLayer).source!.fileName || undefined}>
          {logoKind((layer as PixelLayer).source!) ?? 'Logo'}
        </span>
      )}
    </div>
  )
}

function AdjRange({ label, value, min, max, step = 1, onChange }: { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void }) {
  return (
    <div className="adj-row">
      <span className="muted">{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)} />
      <span className="val">{step < 1 ? value.toFixed(2) : Math.round(value)}</span>
    </div>
  )
}

function AdjustmentProps({ layer }: { layer: AdjustmentLayer }) {
  const adj = layer.adjustment
  const set = (patch: Record<string, unknown>): void => editor.setAdjustment(layer, patch)
  if (adj.type === 'hue/saturation') {
    const m = adj.master ?? { hue: 0, saturation: 0, lightness: 0 }
    const put = (k: 'hue' | 'saturation' | 'lightness', v: number): void => set({ master: { ...m, [k]: v } })
    return (
      <div className="layer-props adj" style={{ display: 'block' }}>
        <AdjRange label="Hue" value={m.hue} min={-180} max={180} onChange={(v) => put('hue', v)} />
        <AdjRange label="Saturation" value={m.saturation} min={-100} max={100} onChange={(v) => put('saturation', v)} />
        <AdjRange label="Lightness" value={m.lightness} min={-100} max={100} onChange={(v) => put('lightness', v)} />
      </div>
    )
  }
  if (adj.type === 'brightness/contrast') {
    return (
      <div className="layer-props adj" style={{ display: 'block' }}>
        <AdjRange label="Brightness" value={adj.brightness ?? 0} min={-150} max={150} onChange={(v) => set({ brightness: v })} />
        <AdjRange label="Contrast" value={adj.contrast ?? 0} min={-50} max={100} onChange={(v) => set({ contrast: v })} />
      </div>
    )
  }
  if (adj.type === 'levels') {
    const chs = adj.channels ?? []
    const c = chs[0] ?? { shadowInput: 0, highlightInput: 255, shadowOutput: 0, highlightOutput: 255, midtoneInput: 1 }
    const put = (patch: Partial<typeof c>): void => set({ channels: [{ ...c, ...patch }, ...chs.slice(1)] })
    return (
      <div className="layer-props adj" style={{ display: 'block' }}>
        <AdjRange label="Input black" value={c.shadowInput} min={0} max={253} onChange={(v) => put({ shadowInput: Math.min(v, c.highlightInput - 2) })} />
        <AdjRange label="Midtones" value={c.midtoneInput} min={0.1} max={4} step={0.01} onChange={(v) => put({ midtoneInput: v })} />
        <AdjRange label="Input white" value={c.highlightInput} min={2} max={255} onChange={(v) => put({ highlightInput: Math.max(v, c.shadowInput + 2) })} />
        <AdjRange label="Output black" value={c.shadowOutput} min={0} max={255} onChange={(v) => put({ shadowOutput: v })} />
        <AdjRange label="Output white" value={c.highlightOutput} min={0} max={255} onChange={(v) => put({ highlightOutput: v })} />
      </div>
    )
  }
  return (
    <div className="layer-props">
      <span className="muted small">{describeAdjustment(adj)}</span>
    </div>
  )
}

function LayerProperties() {
  const a = editor.activeLayer
  if (!a) return null
  if (a.kind === 'adjustment') return <AdjustmentProps layer={a} />
  if (a.kind === 'fill') {
    const hex = toHex(a.color.r, a.color.g, a.color.b)
    return (
      <div className="layer-props">
        <span className="muted">Fill color</span>
        <input
          type="color"
          value={hex}
          onChange={(e) => {
            const [r, g, b] = parseColor(e.target.value)
            editor.setProps(a, { color: { r, g, b } } as Partial<Layer>, 'Fill Color')
          }}
        />
        <input
          type="text"
          style={{ width: 74 }}
          defaultValue={hex}
          key={hex}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            const [r, g, b] = parseColor((e.target as HTMLInputElement).value)
            editor.setProps(a, { color: { r, g, b } } as Partial<Layer>, 'Fill Color')
          }}
        />
        <button className="ghost" onClick={() => editor.setColor('fg', hex)} title="Use as foreground color">
          Pick
        </button>
      </div>
    )
  }
  if (a.kind === 'pixel' && a.source) {
    const src = a.source
    const logo = (
      <div className="layer-props logo-props">
        <span className="muted" title={src.fileName}>
          {src.placed ? (logoKind(src) ? `${logoKind(src)} logo` : 'Logo') : 'Transformed'}
          {src.decal ? ', wrapped on the car' : ''} {editor.describeSource(a)}
        </span>
        <button className="ghost" onClick={() => editor.beginTransform()} title="Free Transform (Ctrl+T)">
          Transform
        </button>
        {src.placed && (
          <button className="ghost" onClick={() => void editor.replaceLogoContents()} title="Swap the file, keeping the logo's size, place and angle">
            Replace
          </button>
        )}
        {src.placed && (
          <button className="ghost" onClick={() => void saveToLibrary()} title="Save this logo to the Logo and Palette Library, under its company">
            Save
          </button>
        )}
        {src.kind === 'raster' && (
          <button className="ghost" onClick={() => void editor.command('logo-sharpen')} title="Trace the picture into shapes and remove its background (Sharpen Logo)">
            Sharpen
          </button>
        )}
        {src.kind === 'svg' && (
          <button className="ghost" onClick={() => void editor.command('logo-colors')} title="Change the SVG's colors">
            Colors
          </button>
        )}
        <button className="ghost" onClick={() => editor.resetLogoTransform()} title="Back to 100%, unturned">
          Reset
        </button>
        {editor.viewer?.modelObject && (
          <>
            <button className="ghost" onClick={() => editor.setLogoWrap(a, !src.decal)} title={src.decal ? 'Place it flat on the texture, as it is now in 2D' : "Wrap it to the car's shape around its center"}>
              {src.decal ? 'Flatten' : 'Wrap to car'}
            </button>
            <button className="ghost" onClick={(e) => editor.mirrorToOtherSide(a, e.shiftKey)} title="A copy on the other side of the car, reading the right way round. Shift-click for a mirror image.">
              Other side
            </button>
          </>
        )}
        <button className="ghost" onClick={() => editor.rasterize()} title="Convert to plain pixels to paint on it">
          Rasterize
        </button>
        {src.placed && <LogoLinkRow layer={a} />}
      </div>
    )
    // Moved, turned or wrapped type keeps its type settings below the placement.
    if (!a.textData || src.placed) return logo
    return (
      <>
        {logo}
        <TypeProps layer={a} />
      </>
    )
  }
  if (a.kind === 'pixel' && a.textData) return <TypeProps layer={a} />
  return null
}

/** Linked copies of a logo: how many there are, and unlink or link them. */
function LogoLinkRow({ layer }: { layer: PixelLayer }) {
  const n = editor.linkedLogos(layer).length - 1
  return (
    <div className="row logo-link-row">
      {n > 0 ? (
        <>
          <span className="muted" title="Replace, Colors, Sharpen and size changes go to every copy. Each copy keeps its own place, angle and wrap.">
            Linked with {n} other cop{n === 1 ? 'y' : 'ies'}
          </span>
          <button className="ghost" title="Changes to this copy stay with it" onClick={() => editor.unlinkLogo(layer)}>
            Unlink
          </button>
        </>
      ) : (
        <button className="ghost" title="Link every layer in the file that uses this logo's file, so a swap, color change or resize goes to all of them" onClick={() => editor.linkMatchingLogos(layer)}>
          Link copies
        </button>
      )}
    </div>
  )
}

/** A type layer's settings: a race number's, or plain text's. */
function TypeProps({ layer: a }: { layer: PixelLayer }) {
  if (a.kind === 'pixel' && a.textData?.number) return <NumberProps layer={a} t={a.textData} />
  if (a.kind === 'pixel' && a.textData) {
    const t = a.textData
    return (
      <div className="layer-props text-edit" style={{ display: 'block' }}>
        <textarea defaultValue={t.text} key={`${a.id}:${editor.textRevision}`} onChange={(e) => editor.setText(a, { text: e.target.value })} onKeyDown={(e) => e.stopPropagation()} />
        <div className="row">
          <FontSelect value={t.font} onChange={(f) => editor.setText(a, { font: f })} />
          <input type="number" value={t.size} min={4} max={2000} onChange={(e) => editor.setText(a, { size: Math.max(4, +e.target.value) })} />
          <input type="color" value={t.color} onChange={(e) => editor.setText(a, { color: e.target.value })} />
        </div>
        <div className="row">
          <button className={t.bold ? 'on' : ''} onClick={() => editor.setText(a, { bold: !t.bold })}>
            <b>B</b>
          </button>
          <button className={t.italic ? 'on' : ''} onClick={() => editor.setText(a, { italic: !t.italic })}>
            <i>I</i>
          </button>
          <div className="seg">
            {(['left', 'center', 'right'] as const).map((al) => (
              <button key={al} className={t.align === al ? 'on' : ''} onClick={() => editor.setText(a, { align: al })}>
                {al[0].toUpperCase()}
              </button>
            ))}
          </div>
          <span className="muted">Track</span>
          <input type="number" value={t.letterSpacing} onChange={(e) => editor.setText(a, { letterSpacing: +e.target.value })} style={{ width: 50 }} />
        </div>
        <div className="row">
          <span className="muted">Outline</span>
          <input type="number" min={0} value={t.strokeWidth ?? 0} onChange={(e) => editor.setText(a, { strokeWidth: Math.max(0, +e.target.value), strokeColor: t.strokeColor ?? '#000000' })} style={{ width: 50 }} />
          <input type="color" value={t.strokeColor ?? '#000000'} onChange={(e) => editor.setText(a, { strokeColor: e.target.value })} />
        </div>
        <div className="row">
          <span className="muted" title="Sets the type on a curve. Above 0 bends it up, below 0 bends it down. The number is how much of a circle the longest line covers.">
            Arc
          </span>
          <input
            type="range"
            className="arc-range"
            min={-MAX_ARC}
            max={MAX_ARC}
            step={1}
            value={t.arc ?? 0}
            onChange={(e) => editor.setText(a, { arc: clampArc(+e.target.value) })}
            onDoubleClick={() => editor.setText(a, { arc: 0 })}
            title="Double-click for straight type"
          />
          <NumField label="" value={t.arc ?? 0} unit="°" width={44} onSet={(v) => editor.setText(a, { arc: clampArc(v) })} />
        </div>
      </div>
    )
  }
  return null
}

/** A racing number's settings: the number or the roster's field, font, slant, width, outlines and shadow. */
function NumberProps({ layer, t }: { layer: PixelLayer; t: TextData }) {
  const set = (patch: Partial<TextData>): void => editor.setText(layer, patch)
  const token = /^\s*\{[^{}]+\}\s*$/.test(t.text)
  const outlines = t.outlines ?? []
  const setOutline = (i: number, patch: Partial<TextOutline>): void => set({ outlines: outlines.map((o, j) => (j === i ? { ...o, ...patch } : o)) })
  const step = Math.max(1, Math.round(t.size * 0.01))
  const linked = editor.linkedNumbers(layer).length
  return (
    <div className="layer-props text-edit number-edit" style={{ display: 'block' }}>
      <div className="row">
        <input type="text" className="number-text" value={t.text} title="Number" onChange={(e) => set({ text: e.target.value })} onKeyDown={(e) => e.stopPropagation()} />
        <button className={token ? 'on' : ''} title="Take each car's number from the roster's number column" onClick={() => set({ text: token ? '00' : numberToken(editor.doc?.roster) })}>
          Roster
        </button>
      </div>
      <div className="row">
        <FontSelect value={t.font} onChange={(f) => set({ font: f })} />
        <input type="number" value={t.size} min={4} max={4000} title="Size (px)" onChange={(e) => set({ size: Math.max(4, +e.target.value) })} />
        <input type="color" value={t.color} title="Fill" onChange={(e) => set({ color: e.target.value })} />
      </div>
      <div className="row">
        <NumField label="Slant" value={t.skew ?? 0} unit="°" width={40} title="Leans the number; outlines keep an even width" onSet={(v) => set({ skew: Math.max(-45, Math.min(45, v)) })} />
        <NumField label="Width" value={(t.stretch ?? 1) * 100} unit="%" width={44} step={5} onSet={(v) => set({ stretch: Math.max(20, Math.min(500, v)) / 100 })} />
        <NumField label="Track" value={t.letterSpacing} unit="px" width={40} title="Space between the digits" onSet={(v) => set({ letterSpacing: v })} />
      </div>
      {outlines.map((o, i) => (
        <div className="row" key={i}>
          <span className="muted">Outline {i + 1}</span>
          <input type="color" value={o.color} onChange={(e) => setOutline(i, { color: e.target.value })} />
          <NumField label="" value={o.width} unit="px" width={40} step={step} onSet={(v) => setOutline(i, { width: Math.max(0, v) })} />
          <button className="ghost" title="Remove Outline" onClick={() => set({ outlines: outlines.filter((_, j) => j !== i) })}>
            ×
          </button>
        </div>
      ))}
      {outlines.length < 4 && (
        <div className="row">
          <button
            className="ghost"
            title="Outlines are numbered from the inside out"
            onClick={() => set({ outlines: [...outlines, { color: outlines.length % 2 ? editor.fg : editor.bg, width: Math.max(1, Math.round(t.size * 0.035)) }] })}
          >
            Add Outline
          </button>
        </div>
      )}
      <div className="row">
        <label className="number-shadow" title="A hard shadow of the number and its outlines">
          <input
            type="checkbox"
            checked={!!t.shadow}
            onChange={(e) => set({ shadow: e.target.checked ? { color: '#000000', x: Math.round(t.size * 0.03), y: Math.round(t.size * 0.03) } : undefined })}
          />
          Shadow
        </label>
        {t.shadow && (
          <>
            <input type="color" value={t.shadow.color} title="Shadow color" onChange={(e) => set({ shadow: { ...t.shadow!, color: e.target.value } })} />
            <NumField label="X" value={t.shadow.x} unit="px" width={36} onSet={(v) => set({ shadow: { ...t.shadow!, x: v } })} />
            <NumField label="Y" value={t.shadow.y} unit="px" width={36} onSet={(v) => set({ shadow: { ...t.shadow!, y: v } })} />
          </>
        )}
      </div>
      <div className="row">
        <span className="muted">Panel</span>
        <select
          value={t.panel?.shape ?? 'none'}
          title="A plate or roundel behind the number"
          onChange={(e) => {
            const v = e.target.value
            set({ panel: v === 'none' ? undefined : { color: '#ffffff', ...t.panel, shape: v as 'rect' | 'roundel' } })
          }}
        >
          <option value="none">None</option>
          <option value="rect">Plate</option>
          <option value="roundel">Roundel</option>
        </select>
        {t.panel && (
          <>
            <input type="color" value={t.panel.color} title="Panel color" onChange={(e) => set({ panel: { ...t.panel!, color: e.target.value } })} />
            <input
              type="checkbox"
              title="Border round the panel"
              checked={!!t.panel.border}
              onChange={(e) => set({ panel: { ...t.panel!, border: e.target.checked ? { color: '#000000', width: Math.max(1, Math.round(t.size * 0.04)) } : undefined } })}
            />
            {t.panel.border && <input type="color" value={t.panel.border.color} title="Border color" onChange={(e) => set({ panel: { ...t.panel!, border: { ...t.panel!.border!, color: e.target.value } } })} />}
          </>
        )}
      </div>
      {linked > 1 && (
        <div className="row">
          <span className="muted" title="Changes to the number, font, colors, outlines and panel go to all of them">
            Linked with {linked - 1} other number{linked === 2 ? '' : 's'}
          </span>
          <button className="ghost" title="Changes to this number stay with it" onClick={() => editor.unlinkNumber(layer)}>
            Unlink
          </button>
        </div>
      )}
    </div>
  )
}

/** The finish the active layer gives the car in the region or spec map. */
function FinishRow() {
  const doc = editor.doc
  const a = editor.activeLayer
  // ACC sets one finish per file (decals.json), not per layer.
  if (doc?.game === 'acc') return <AccFinishRow />
  if (!doc || doc.game === 'image') return null
  const can = !!a && !a.role && a.kind !== 'adjustment' && !doc.isInRegion(a)
  const options = finishOptions(doc.game, editor.regionFinishes)
  const cur = can ? a!.finish : undefined
  const key = !cur ? 'none' : (options.find((o) => sameRgb(o.rgb, cur))?.key ?? 'custom')
  const map = doc.game === 'iracing' ? 'spec map' : 'region map'
  const pick = (k: string): void => {
    if (!a) return
    if (k === 'none') editor.setFinish(a, undefined)
    else if (k === 'fg') editor.setFinish(a, parseColor(editor.fg))
    else {
      const o = options.find((x) => x.key === k)
      if (o) editor.setFinish(a, o.rgb)
    }
  }
  const row = (
    <div className="layer-props">
      <span className="muted" title={`Writes a finish into the ${map} where this layer shows. Layers above it without a finish cover it.`}>
        Finish
      </span>
      <select disabled={!can} value={key} onChange={(e) => pick(e.target.value)} style={{ flex: '1 1 auto', width: 'auto', minWidth: 0 }}>
        <option value="none">None</option>
        {options.map((o) => (
          <option key={o.key} value={o.key}>
            {o.label}
          </option>
        ))}
        {doc.game === 'iracing' && <option value="fg">Foreground Color</option>}
        {key === 'custom' && cur && <option value="custom">{finishName(doc.game, cur, editor.regionFinishes)}</option>}
      </select>
      {cur && <span className="finish-chip" style={{ background: toHex(...cur) }} />}
    </div>
  )
  return cur && (doc.game === 'iracing' || doc.game === 'lmu') && a ? (
    <>
      {row}
      <FinishTextureRow layer={a} />
    </>
  ) : (
    row
  )
}

/** ACC: one material for the whole PNG, written to decals.json or sponsors.json beside it. */
function AccFinishRow() {
  const m = editor.doc?.accMaterial
  const preset = accPresetOf(m)
  const key = !m ? 'none' : (preset?.id ?? 'custom')
  return (
    <div className="layer-props">
      <span className="muted" title="ACC has one finish per PNG. Export PNG writes it to decals.json or sponsors.json.">
        File finish
      </span>
      <select
        value={key}
        onChange={(e) => {
          const v = e.target.value
          if (v === 'none') editor.setAccMaterial(undefined)
          else if (v !== 'custom') editor.setAccMaterial(ACC_PRESETS.find((p) => p.id === v)?.m)
        }}
        style={{ flex: '1 1 auto', width: 'auto', minWidth: 0 }}
      >
        <option value="none">Not written</option>
        {ACC_PRESETS.map((p) => (
          <option key={p.id} value={p.id}>
            {p.label}
          </option>
        ))}
        {key === 'custom' && m && (
          <option value="custom">
            Custom ({m.baseRoughness} rough, {m.clearCoat} coat, {m.metallic} metallic)
          </option>
        )}
      </select>
    </div>
  )
}

/** iRacing: a texture in the finish, and ghost layers. */
function FinishTextureRow({ layer }: { layer: Layer }) {
  const t = layer.finishTexture
  // LMU's region map has five set finishes, so a texture can't vary it; a ghost layer works.
  const textures = editor.doc?.game === 'iracing'
  return (
    <div className="layer-props" style={{ flexWrap: 'wrap' }}>
      {textures && (
        <>
          <span className="muted" title="Varies the metallic and roughness pixel by pixel. Seen in the spec map view, the 3D view and in iRacing.">
            Texture
          </span>
          <select
            value={t?.kind ?? 'none'}
            onChange={(e) => editor.setFinishTexture(layer, e.target.value === 'none' ? undefined : defaultTexture(e.target.value as FinishTextureKind))}
            style={{ flex: '1 1 auto', width: 'auto', minWidth: 0 }}
          >
            <option value="none">None</option>
            {FINISH_TEXTURES.map((x) => (
              <option key={x.kind} value={x.kind}>
                {x.label}
              </option>
            ))}
          </select>
          {t && (
            <>
              <label title="How strong the texture is">
                Strength{' '}
                <input type="range" min={0} max={100} value={t.contrast} onChange={(e) => editor.setFinishTexture(layer, { ...t, contrast: +e.target.value })} />
              </label>
              {t.kind === 'weathered' && (
                <label title="Weather the bright parts of the paint instead of the dark ones">
                  <input type="checkbox" checked={!!t.invert} onChange={(e) => editor.setFinishTexture(layer, { ...t, invert: e.target.checked || undefined })} /> Bright parts
                </label>
              )}
              {t.kind !== 'flake' && t.kind !== 'weathered' && (
                <label title={t.kind === 'glitter' ? 'Chip size in pixels' : t.kind === 'brushed' ? 'Grain band height in pixels' : 'Weave cell size in pixels'}>
                  Size{' '}
                  <input type="range" min={t.kind === 'brushed' ? 1 : 2} max={t.kind === 'carbon' ? 64 : 16} value={t.scale} onChange={(e) => editor.setFinishTexture(layer, { ...t, scale: +e.target.value })} />
                </label>
              )}
              {(t.kind === 'flake' || t.kind === 'glitter') && (
                <label title="How much of the surface sparkles">
                  Amount{' '}
                  <input type="range" min={1} max={80} value={t.density} onChange={(e) => editor.setFinishTexture(layer, { ...t, density: +e.target.value })} />
                </label>
              )}
            </>
          )}
        </>
      )}
      <label title="Leaves the layer out of the paint: it is seen only through its finish, in reflections. It still shows in the spec or region map view.">
        <input type="checkbox" checked={!!layer.ghost} onChange={(e) => editor.setGhost(layer, e.target.checked)} /> Ghost
      </label>
    </div>
  )
}

export default function LayersPanel() {
  useEditor()
  const [drop, setDrop] = useState<{ id: number; where: string } | null>(null)
  const doc = editor.doc
  const a = editor.activeLayer
  const rows: { layer: Layer; depth: number }[] = []
  if (doc) {
    const walk = (children: Layer[], depth: number): void => {
      for (let i = children.length - 1; i >= 0; i--) {
        const l = children[i]
        rows.push({ layer: l, depth })
        if (l.kind === 'group' && l.open) walk(l.children, depth + 1)
      }
    }
    walk(doc.root.children, 0)
  }
  if (!doc) return <div className="muted" style={{ padding: 12 }}>No document open.</div>
  return (
    <>
      <div className="layer-props">
        <select
          disabled={!a}
          value={a?.blendMode ?? 'normal'}
          onChange={(e) => a && editor.setProps(a, { blendMode: e.target.value as Layer['blendMode'] }, 'Blend Mode')}
          title="Blend mode"
        >
          {a?.kind === 'group' && <option value="pass through">Pass Through</option>}
          {BLEND_MODES.map((m) => (
            <option key={m} value={m}>
              {blendLabel(m)}
            </option>
          ))}
        </select>
        <span className="muted">Opacity</span>
        <input
          type="range"
          min={0}
          max={100}
          disabled={!a}
          value={Math.round((a?.opacity ?? 1) * 100)}
          onChange={(e) => a && editor.setProps(a, { opacity: +e.target.value / 100 }, 'Opacity')}
          style={{ flex: '1 1 40px', minWidth: 40 }}
        />
        <span style={{ width: 32, textAlign: 'right' }}>{Math.round((a?.opacity ?? 1) * 100)}%</span>
        <button className={`ghost${a?.locked ? ' on' : ''}`} disabled={!a} onClick={() => a && editor.setProps(a, { locked: !a.locked }, 'Lock')} title="Lock layer">
          <span style={{ display: 'block', width: 14, height: 14 }}>{Icons.lock}</span>
        </button>
        <button className={`ghost${a?.kind === 'pixel' && a.lockAlpha ? ' on' : ''}`} disabled={a?.kind !== 'pixel'} onClick={() => editor.toggleLockAlpha()} title="Lock transparent pixels: paint only where the layer already has pixels (/)">
          <span style={{ display: 'block', width: 14, height: 14 }}>{Icons.alphaLock}</span>
        </button>
        <button className={`ghost${a?.clipping ? ' on' : ''}`} disabled={!a} onClick={() => a && editor.setProps(a, { clipping: !a.clipping }, 'Clipping Mask')} title="Clip to the layer below">
          ↳
        </button>
      </div>
      <FinishRow />
      <LayerProperties />
      <div className="layer-list" onDragEnd={() => setDrop(null)}>
        {rows.map(({ layer, depth }) => (
          <LayerRow key={layer.id} layer={layer} depth={depth} drop={drop} setDrop={setDrop} />
        ))}
      </div>
      <div className="layer-buttons">
        <button className="ghost fx-button" disabled={!a || a.kind === 'group' || a.kind === 'adjustment'} onClick={() => openLayerStyle(editor, 'styles')} title="Layer style (drop shadow, stroke, bevel, overlays, patterns...). Or double-click a layer.">
          fx
        </button>
        <button className="ghost" disabled={!a} onClick={() => editor.addMask()} title="Add layer mask (from the selection if there is one)">
          {Icons.mask}
        </button>
        <button className="ghost" disabled={!doc} onClick={() => editor.newFillLayer()} title="New color fill layer with the foreground color">
          {Icons.adjust}
        </button>
        <button className="ghost" disabled={!doc} onClick={() => editor.newGroup()} title="New group">
          {Icons.newFolder}
        </button>
        <button className="ghost" disabled={!doc} onClick={() => editor.newLayer()} title="New layer">
          {Icons.plus}
        </button>
        <button className="ghost" disabled={!a} onClick={() => editor.duplicateLayer()} title="Duplicate layer">
          {Icons.dup}
        </button>
        <button className="ghost" disabled={!a} onClick={() => editor.deleteLayer()} title="Delete layer">
          {Icons.trash}
        </button>
      </div>
    </>
  )
}

/** SVG, PDF or AI for a vector logo; null for a raster one. */
function logoKind(s: LayerSource): string | null {
  if (s.kind === 'svg') return 'SVG'
  if (s.kind === 'pdf') return /\.ai$/i.test(s.fileName ?? '') ? 'AI' : 'PDF'
  return null
}

/** Saves the active logo layer to the library under a company the user names. */
async function saveToLibrary(): Promise<void> {
  const l = editor.activeLayer
  if (!l) return
  const guess = editor.libraryCompany ?? companyGuess(l.name)
  const company = await editor.prompt('Save Logo to Library', 'Company', guess)
  if (company?.trim()) await editor.saveLayerLogo(company.trim())
}

/** A brand whose name starts the layer's name ("Mobil 1 White.svg" is Mobil 1), else the layer's name. */
function companyGuess(name: string): string {
  const n = name.replace(/\.(svg|png|pdf|ai|jpe?g|webp|gif|bmp|psd)$/i, '').trim()
  const low = n.toLowerCase()
  let best = ''
  for (const b of BRANDS) {
    const k = b.name.toLowerCase()
    if ((low === k || low.startsWith(k + ' ') || low.startsWith(k + '_') || low.startsWith(k + '-')) && k.length > best.length) best = b.name
  }
  return best || n
}
