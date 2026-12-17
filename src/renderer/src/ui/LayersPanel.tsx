import { useEffect, useRef, useState } from 'react'
import { editor } from '../editor/Editor'
import { layerRev } from '../doc/document'
import type { Layer, PixelLayer } from '../doc/types'
import { BLEND_MODES, blendLabel } from '../doc/blend'
import { describeAdjustment } from '../doc/adjustments'
import { toHex, parseColor } from '../editor/pixels'
import { FONTS } from '../editor/text'
import { Icons } from './icons'
import { useEditor } from './useEditor'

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
    if (layer.kind === 'pixel') {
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
      onDoubleClick={() => setEditing(true)}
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
          layer.name
        )}
      </div>
      {fx && <span className="fx">fx</span>}
      {layer.locked && <span style={{ width: 14, color: 'var(--text3)' }}>{Icons.lock}</span>}
      {layer.role === 'region' && <span className="badge region">Region</span>}
      {layer.role === 'guide' && <span className="badge guide">Wire</span>}
      {layer.role === 'exportMask' && <span className="badge guide">Not exported</span>}
      {!layer.role && role === undefined && layer.kind === 'pixel' && (layer as PixelLayer).textData && <span className="badge">T</span>}
    </div>
  )
}

function LayerProperties() {
  const a = editor.activeLayer
  if (!a) return null
  if (a.kind === 'fill') {
    const hex = toHex(a.color.r, a.color.g, a.color.b)
    return (
      <div className="layer-props">
        <span className="muted">Fill colour</span>
        <input
          type="color"
          value={hex}
          onChange={(e) => {
            const [r, g, b] = parseColor(e.target.value)
            editor.setProps(a, { color: { r, g, b } } as Partial<Layer>, 'Fill Colour')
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
            editor.setProps(a, { color: { r, g, b } } as Partial<Layer>, 'Fill Colour')
          }}
        />
        <button className="ghost" onClick={() => editor.setColor('fg', hex)} title="Use as foreground colour">
          Pick
        </button>
      </div>
    )
  }
  if (a.kind === 'pixel' && a.textData) {
    const t = a.textData
    return (
      <div className="layer-props text-edit" style={{ display: 'block' }}>
        <textarea defaultValue={t.text} key={a.id} onChange={(e) => editor.setText(a, { text: e.target.value })} onKeyDown={(e) => e.stopPropagation()} />
        <div className="row">
          <select value={t.font} onChange={(e) => editor.setText(a, { font: e.target.value })}>
            {[...new Set([t.font, ...FONTS])].map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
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
      </div>
    )
  }
  return null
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
        <button className={`ghost${a?.clipping ? ' on' : ''}`} disabled={!a} onClick={() => a && editor.setProps(a, { clipping: !a.clipping }, 'Clipping Mask')} title="Clip to the layer below">
          ↳
        </button>
      </div>
      <LayerProperties />
      <div className="layer-list" onDragEnd={() => setDrop(null)}>
        {rows.map(({ layer, depth }) => (
          <LayerRow key={layer.id} layer={layer} depth={depth} drop={drop} setDrop={setDrop} />
        ))}
      </div>
      <div className="layer-buttons">
        <button className="ghost" disabled={!a} onClick={() => editor.addMask()} title="Add layer mask (from the selection if there is one)">
          {Icons.mask}
        </button>
        <button className="ghost" disabled={!doc} onClick={() => editor.newFillLayer()} title="New colour fill layer with the foreground colour">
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
