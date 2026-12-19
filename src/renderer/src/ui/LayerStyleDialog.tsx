import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type {
  BlendMode,
  Color,
  LayerEffectsInfo,
  LayerEffectBevel,
  LayerEffectStroke,
  LayerEffectShadow,
  LayerEffectInnerGlow,
  LayerEffectsOuterGlow,
  LayerEffectSatin,
  LayerEffectSolidFill,
  LayerEffectGradientOverlay,
  LayerEffectPatternOverlay,
  EffectSolidGradient
} from 'ag-psd'
import { editor } from '../editor/Editor'
import { Modal, Range } from './DialogsExtra'
import { BLEND_MODES, blendLabel } from '../doc/blend'
import { colorToRgb } from '../io/psdImport'
import { mergeStops, splitStops, type UiStop } from '../doc/effectsMath'
import { whenLmuCarbonReady } from '../editor/lmuCarbon'
import {
  STYLE_PATTERNS,
  builtInPattern,
  cloneEffects,
  documentPatterns,
  endLayerStyle,
  imagePattern,
  previewLayerStyle,
  styleLayer,
  styleSession,
  type StyleTab
} from '../editor/layerStyle'

// Layer Style: Photoshop's dialog of the same name. Double-click a layer (not its name), use the
// fx button in the Layers panel, or Layer > Layer Style. Every change shows on the 2D and 3D
// views at once; OK keeps it as one undo step, Cancel puts the layer back.

type EffectKey = Exclude<StyleTab, 'styles' | 'blending'>

const EFFECTS: { key: EffectKey; label: string }[] = [
  { key: 'bevel', label: 'Bevel and Emboss' },
  { key: 'stroke', label: 'Stroke' },
  { key: 'innerShadow', label: 'Inner Shadow' },
  { key: 'innerGlow', label: 'Inner Glow' },
  { key: 'satin', label: 'Satin' },
  { key: 'solidFill', label: 'Color Overlay' },
  { key: 'gradientOverlay', label: 'Gradient Overlay' },
  { key: 'patternOverlay', label: 'Pattern Overlay' },
  { key: 'outerGlow', label: 'Outer Glow' },
  { key: 'dropShadow', label: 'Drop Shadow' }
]

/** Effects Photoshop keeps as a list (several strokes, shadows or overlays); the dialog edits the top one. */
const LISTS = new Set<EffectKey>(['stroke', 'innerShadow', 'solidFill', 'gradientOverlay', 'dropShadow'])

const px = (v: number) => ({ units: 'Pixels' as const, value: v })
const pct = (v: number) => ({ units: 'Percent' as const, value: v })
const black = { r: 0, g: 0, b: 0 }
const white = { r: 255, g: 255, b: 255 }
const glowYellow = { r: 255, g: 255, b: 190 }

function hex(c: Color | undefined): string {
  const { r, g, b } = colorToRgb(c)
  return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')
}
function rgbOf(h: string): { r: number; g: number; b: number } {
  const v = parseInt(h.slice(1), 16)
  return { r: (v >> 16) & 255, g: (v >> 8) & 255, b: v & 255 }
}

function gradientOf(name: string, stops: UiStop[]): EffectSolidGradient {
  const { colorStops, opacityStops } = splitStops(stops)
  return { name, type: 'solid', smoothness: 4096, colorStops, opacityStops }
}

const GRADIENT_PRESETS: { name: string; stops: () => UiStop[] }[] = [
  {
    name: 'Foreground to Background',
    stops: () => [
      { location: 0, color: editor.fg, opacity: 1 },
      { location: 1, color: editor.bg, opacity: 1 }
    ]
  },
  {
    name: 'Foreground to Transparent',
    stops: () => [
      { location: 0, color: editor.fg, opacity: 1 },
      { location: 1, color: editor.fg, opacity: 0 }
    ]
  },
  {
    name: 'Black, White',
    stops: () => [
      { location: 0, color: '#000000', opacity: 1 },
      { location: 1, color: '#ffffff', opacity: 1 }
    ]
  },
  {
    name: 'Chrome',
    stops: () => [
      { location: 0, color: '#2b3440', opacity: 1 },
      { location: 0.42, color: '#f4f7fa', opacity: 1 },
      { location: 0.5, color: '#58626e', opacity: 1 },
      { location: 0.62, color: '#c9d1d9', opacity: 1 },
      { location: 1, color: '#ffffff', opacity: 1 }
    ]
  },
  {
    name: 'Gold',
    stops: () => [
      { location: 0, color: '#7a5408', opacity: 1 },
      { location: 0.35, color: '#f7de86', opacity: 1 },
      { location: 0.55, color: '#b9861c', opacity: 1 },
      { location: 1, color: '#fff3c2', opacity: 1 }
    ]
  },
  {
    name: 'Copper',
    stops: () => [
      { location: 0, color: '#3d1b0b', opacity: 1 },
      { location: 0.45, color: '#e39b6d', opacity: 1 },
      { location: 0.7, color: '#8c4524', opacity: 1 },
      { location: 1, color: '#ffd9bf', opacity: 1 }
    ]
  },
  {
    name: 'Spectrum',
    stops: () => ['#ff0000', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#ff00ff', '#ff0000'].map((color, i) => ({ location: i / 6, color, opacity: 1 }))
  },
  {
    name: 'Sunset fade',
    stops: () => [
      { location: 0, color: '#ff2d55', opacity: 1 },
      { location: 0.5, color: '#ff9500', opacity: 1 },
      { location: 1, color: '#ffcc00', opacity: 1 }
    ]
  }
]

/** Photoshop's defaults for each effect when it is first turned on. */
function defaults(key: EffectKey): unknown {
  const base = { present: true, showInDialog: true, enabled: true }
  switch (key) {
    case 'bevel':
      return {
        ...base,
        style: 'inner bevel',
        technique: 'smooth',
        strength: 100,
        direction: 'up',
        size: px(5),
        soften: px(0),
        angle: 120,
        altitude: 30,
        useGlobalLight: false,
        highlightBlendMode: 'screen',
        highlightColor: white,
        highlightOpacity: 0.75,
        shadowBlendMode: 'multiply',
        shadowColor: black,
        shadowOpacity: 0.75
      } satisfies LayerEffectBevel
    case 'stroke':
      return { ...base, size: px(3), position: 'outside', fillType: 'color', blendMode: 'normal', opacity: 1, color: rgbOf(editor.bg) } satisfies LayerEffectStroke
    case 'innerShadow':
      return { ...base, blendMode: 'multiply', color: black, opacity: 0.75, angle: 120, useGlobalLight: false, distance: px(5), choke: px(0), size: px(5) } satisfies LayerEffectShadow
    case 'innerGlow':
      return { ...base, blendMode: 'screen', opacity: 0.75, color: glowYellow, source: 'edge', technique: 'softer', choke: px(0), size: px(5) } satisfies LayerEffectInnerGlow
    case 'satin':
      return { ...base, blendMode: 'multiply', color: black, opacity: 0.5, angle: 19, distance: px(11), size: px(14), invert: true } satisfies LayerEffectSatin
    case 'solidFill':
      return { ...base, blendMode: 'normal', color: rgbOf(editor.fg), opacity: 1 } satisfies LayerEffectSolidFill
    case 'gradientOverlay':
      return { ...base, blendMode: 'normal', opacity: 1, gradient: gradientOf('Black, White', GRADIENT_PRESETS[2].stops()), type: 'linear', angle: 90, scale: 100, reverse: false, align: true, offset: { x: 0, y: 0 } } satisfies LayerEffectGradientOverlay
    case 'patternOverlay': {
      const p = builtInPattern(editor, 'carbon', '#2a2a2a', '#0c0c0c')
      return { ...base, blendMode: 'normal', opacity: 1, scale: 100, angle: 0, align: true, pattern: p ?? undefined } satisfies LayerEffectPatternOverlay
    }
    case 'outerGlow':
      return { ...base, blendMode: 'screen', opacity: 0.75, color: glowYellow, technique: 'softer', choke: px(0), size: px(5) } satisfies LayerEffectsOuterGlow
    case 'dropShadow':
      return { ...base, blendMode: 'multiply', color: black, opacity: 0.75, angle: 120, useGlobalLight: false, distance: px(5), choke: px(0), size: px(5), layerConceals: true } satisfies LayerEffectShadow
  }
}

function getEffect<T>(fx: LayerEffectsInfo, key: EffectKey): T | undefined {
  const v = (fx as Record<string, unknown>)[key]
  return (Array.isArray(v) ? v[0] : v) as T | undefined
}

function setEffect(fx: LayerEffectsInfo, key: EffectKey, value: unknown): LayerEffectsInfo {
  const cur = (fx as Record<string, unknown>)[key]
  if (LISTS.has(key)) {
    const list = Array.isArray(cur) ? [...cur] : []
    if (value === undefined) list.shift()
    else if (list.length) list[0] = value
    else list.push(value)
    return { ...fx, [key]: list.length ? list : undefined }
  }
  return { ...fx, [key]: value }
}

function isOn(fx: LayerEffectsInfo, key: EffectKey): boolean {
  const e = getEffect<{ enabled?: boolean }>(fx, key)
  return !!e && e.enabled !== false
}

/** Removes effects that are off and never set, so a cleared style saves as no style. */
function tidy(fx: LayerEffectsInfo): LayerEffectsInfo | undefined {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(fx)) {
    if (v === undefined) continue
    if (Array.isArray(v) && v.length === 0) continue
    out[k] = v
  }
  const keys = Object.keys(out).filter((k) => k !== 'disabled' && k !== 'scale')
  return keys.length ? (out as LayerEffectsInfo) : undefined
}

// ---------------------------------------------------------------- small controls

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="row">
      <span className="lbl">{label}</span>
      {children}
    </div>
  )
}

function BlendRow({ value, onChange, color, onColor, label = 'Blend mode' }: { value: string | undefined; onChange: (m: BlendMode) => void; color?: Color; onColor?: (c: { r: number; g: number; b: number }) => void; label?: string }) {
  return (
    <Row label={label}>
      <select className="grow" value={value ?? 'normal'} onChange={(e) => onChange(e.target.value as BlendMode)}>
        {BLEND_MODES.map((m) => (
          <option key={m} value={m}>
            {blendLabel(m)}
          </option>
        ))}
      </select>
      {onColor && <input type="color" value={hex(color)} onChange={(e) => onColor(rgbOf(e.target.value))} title="Color" />}
    </Row>
  )
}

function Opacity({ value, onChange, label = 'Opacity' }: { value: number | undefined; onChange: (v: number) => void; label?: string }) {
  return <Range label={label} value={Math.round((value ?? 1) * 100)} min={0} max={100} unit="%" onChange={(v) => onChange(v / 100)} />
}

function Angle({ value, onChange }: { value: number | undefined; onChange: (v: number) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const a = value ?? 120
  const set = (e: { clientX: number; clientY: number }): void => {
    const r = ref.current!.getBoundingClientRect()
    const deg = Math.round((Math.atan2(-(e.clientY - (r.top + r.height / 2)), e.clientX - (r.left + r.width / 2)) * 180) / Math.PI)
    onChange(deg)
  }
  return (
    <div className="row">
      <span className="lbl">Angle</span>
      <div
        ref={ref}
        className="ls-dial"
        title="Drag to set the light's angle"
        onPointerDown={(e) => {
          ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
          set(e)
        }}
        onPointerMove={(e) => e.buttons & 1 && set(e)}
      >
        <div className="ls-dial-hand" style={{ transform: `rotate(${-a}deg)` }} />
      </div>
      <input className="grow" type="range" min={-180} max={180} value={a} onChange={(e) => onChange(+e.target.value)} />
      <input className="num" type="number" min={-180} max={180} value={a} onChange={(e) => onChange(Math.max(-180, Math.min(180, +e.target.value)))} />
      <span className="muted small" style={{ minWidth: 16 }}>
        °
      </span>
    </div>
  )
}

function Pixels({ label, value, onChange, max = 250, min = 0 }: { label: string; value: { value: number } | undefined; onChange: (v: { units: 'Pixels'; value: number }) => void; max?: number; min?: number }) {
  return <Range label={label} value={value?.value ?? 0} min={min} max={max} unit="px" onChange={(v) => onChange(px(v))} />
}

function Percent({ label, value, onChange }: { label: string; value: { value: number } | undefined; onChange: (v: { units: 'Percent'; value: number }) => void }) {
  return <Range label={label} value={value?.value ?? 0} min={0} max={100} unit="%" onChange={(v) => onChange(pct(v))} />
}

function Select<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <Row label={label}>
      <select className="grow" value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </Row>
  )
}

function Check({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="row">
      <span className="lbl" />
      <label>
        <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} /> {label}
      </label>
    </div>
  )
}

// ---------------------------------------------------------------- gradient editor

function stopCss(s: UiStop): string {
  const { r, g, b } = rgbOf(s.color)
  return `rgba(${r},${g},${b},${s.opacity})`
}

function GradientEditor({ gradient, onChange }: { gradient: EffectSolidGradient | undefined; onChange: (g: EffectSolidGradient) => void }) {
  const stops = useMemo(() => {
    const s = mergeStops(gradient?.colorStops, gradient?.opacityStops, (c) => colorToRgb(c as Color))
    return s.length ? s : GRADIENT_PRESETS[2].stops()
  }, [gradient])
  const [sel, setSel] = useState(0)
  const bar = useRef<HTMLDivElement>(null)
  const i = Math.min(sel, stops.length - 1)
  const s = stops[i]
  const set = (next: UiStop[], name = gradient?.name ?? 'Custom'): void => onChange(gradientOf(name, next))
  const update = (patch: Partial<UiStop>): void => set(stops.map((x, k) => (k === i ? { ...x, ...patch } : x)), 'Custom')
  const css = `linear-gradient(to right, ${[...stops].sort((a, b) => a.location - b.location).map((x) => `${stopCss(x)} ${(x.location * 100).toFixed(1)}%`).join(', ')})`
  return (
    <>
      <Row label="Gradient">
        <select
          className="grow"
          value={GRADIENT_PRESETS.some((p) => p.name === gradient?.name) ? gradient!.name : ''}
          onChange={(e) => {
            const p = GRADIENT_PRESETS.find((x) => x.name === e.target.value)
            if (p) {
              setSel(0)
              set(p.stops(), p.name)
            }
          }}
        >
          <option value="">Custom</option>
          {GRADIENT_PRESETS.map((p) => (
            <option key={p.name} value={p.name}>
              {p.name}
            </option>
          ))}
        </select>
      </Row>
      <div className="row">
        <span className="lbl" />
        <div className="grow">
          <div
            ref={bar}
            className="ls-gradient"
            title="Click to add a stop"
            onClick={(e) => {
              const r = bar.current!.getBoundingClientRect()
              const t = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))
              const sorted = [...stops].sort((a, b) => a.location - b.location)
              const near = sorted.reduce((a, b) => (Math.abs(b.location - t) < Math.abs(a.location - t) ? b : a))
              const next = [...stops, { location: t, color: near.color, opacity: near.opacity }]
              setSel(next.length - 1)
              set(next, 'Custom')
            }}
          >
            <div style={{ position: 'absolute', inset: 0, background: css }} />
          </div>
          <div className="ls-stops">
            {stops.map((x, k) => (
              <div
                key={k}
                className={`ls-stop${k === i ? ' sel' : ''}`}
                style={{ left: `${x.location * 100}%`, background: x.color }}
                title="Drag to move; select to change"
                onPointerDown={(e) => {
                  setSel(k)
                  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
                }}
                onPointerMove={(e) => {
                  if (!(e.buttons & 1) || !bar.current) return
                  const r = bar.current.getBoundingClientRect()
                  const t = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))
                  set(stops.map((y, j) => (j === k ? { ...y, location: t } : y)), 'Custom')
                }}
              />
            ))}
          </div>
        </div>
      </div>
      <Row label="Stop">
        <input type="color" value={s.color} onChange={(e) => update({ color: e.target.value })} title="Stop color" />
        <span className="muted small">Opacity</span>
        <input className="num" type="number" min={0} max={100} value={Math.round(s.opacity * 100)} onChange={(e) => update({ opacity: Math.max(0, Math.min(100, +e.target.value)) / 100 })} />
        <span className="muted small">Location</span>
        <input className="num" type="number" min={0} max={100} value={Math.round(s.location * 100)} onChange={(e) => update({ location: Math.max(0, Math.min(100, +e.target.value)) / 100 })} />
        <button
          disabled={stops.length <= 2}
          onClick={() => {
            setSel(0)
            set(
              stops.filter((_, k) => k !== i),
              'Custom'
            )
          }}
        >
          Delete stop
        </button>
      </Row>
    </>
  )
}

// ---------------------------------------------------------------- pattern picker

function Swatch({ canvas, title, selected, onClick }: { canvas: HTMLCanvasElement; title: string; selected: boolean; onClick: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const g = c.getContext('2d')!
    g.clearRect(0, 0, c.width, c.height)
    const p = g.createPattern(canvas, 'repeat')
    if (!p) return
    const k = Math.min(1, 96 / Math.max(canvas.width, canvas.height))
    p.setTransform(new DOMMatrix().scale(Math.max(k, 0.5)))
    g.fillStyle = p
    g.fillRect(0, 0, c.width, c.height)
  }, [canvas])
  return (
    <button className={`ls-swatch${selected ? ' sel' : ''}`} title={title} onClick={onClick}>
      <canvas ref={ref} width={48} height={48} />
    </button>
  )
}

function PatternPicker({ value, onPick }: { value: { id: string; name: string } | undefined; onPick: (p: { id: string; name: string }) => void }) {
  const builtIn = value?.id.match(/^lh-([a-z-]+?)-([0-9a-f]{6})-([0-9a-f]{6}|clear)$/)
  const [fg, setFg] = useState(builtIn ? `#${builtIn[2]}` : '#2a2a2a')
  const [bg, setBg] = useState(builtIn && builtIn[3] !== 'clear' ? `#${builtIn[3]}` : '#0c0c0c')
  const [clear, setClear] = useState(builtIn?.[3] === 'clear')
  const [, redraw] = useState(0)
  useEffect(() => whenLmuCarbonReady(() => redraw((n) => n + 1)), [])
  const file = useRef<HTMLInputElement>(null)
  const defId = builtIn?.[1]
  const pick = (id: string, f = fg, b: string | null = clear ? null : bg): void => {
    const p = builtInPattern(editor, id, f, b)
    if (p) onPick(p)
  }
  const docPats = documentPatterns(editor).filter((p) => !p.id.startsWith('lh-') || p.id.startsWith('lh-img-'))
  return (
    <>
      <div className="section-title">Built-in (in your colors)</div>
      <div className="ls-swatches">
        {STYLE_PATTERNS.map((d) => {
          const p = builtInPattern(editor, d.id, fg, clear ? null : bg)
          const c = p ? editor.doc!.patterns.get(p.id) : null
          return c ? <Swatch key={d.id} canvas={c} title={d.label} selected={defId === d.id} onClick={() => pick(d.id)} /> : null
        })}
      </div>
      <Row label="Colors">
        <input
          type="color"
          value={fg}
          title="Pattern color"
          onChange={(e) => {
            setFg(e.target.value)
            if (defId) pick(defId, e.target.value)
          }}
        />
        <input
          type="color"
          value={bg}
          disabled={clear}
          title="Background color"
          onChange={(e) => {
            setBg(e.target.value)
            if (defId) pick(defId, fg, e.target.value)
          }}
        />
        <label>
          <input
            type="checkbox"
            checked={clear}
            onChange={(e) => {
              setClear(e.target.checked)
              if (defId) pick(defId, fg, e.target.checked ? null : bg)
            }}
          />{' '}
          Transparent background
        </label>
      </Row>
      <div className="section-title">In this file</div>
      <div className="ls-swatches">
        {docPats.map((p) => (
          <Swatch key={p.id} canvas={p.canvas} title={p.name} selected={value?.id === p.id} onClick={() => onPick({ id: p.id, name: p.name })} />
        ))}
        <button className="ls-swatch ls-add" title="Use a picture (PNG or JPEG) as a pattern" onClick={() => file.current?.click()}>
          +
        </button>
        <input
          ref={file}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          style={{ display: 'none' }}
          onChange={async (e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (!f) return
            try {
              const bmp = await createImageBitmap(f)
              const p = imagePattern(editor, bmp, f.name.replace(/\.[^.]+$/, ''))
              if (p) onPick(p)
            } catch {
              editor.toast('That picture could not be read.', 'error', 3500)
            }
          }}
        />
      </div>
      <div className="small muted">Patterns from a PSD you opened show here too. Use + to tile a photo of real carbon, camo or any texture.</div>
    </>
  )
}

// ---------------------------------------------------------------- style presets

interface Preset {
  name: string
  hint: string
  make: () => { effects: LayerEffectsInfo; fillOpacity?: number }
}

const on = { present: true, showInDialog: true, enabled: true }

const PRESETS: Preset[] = [
  {
    name: 'Die-cut sticker',
    hint: 'White border and a soft shadow, like a sponsor decal on the panel',
    make: () => ({
      effects: {
        stroke: [{ ...on, size: px(8), position: 'outside', fillType: 'color', blendMode: 'normal', opacity: 1, color: white }],
        dropShadow: [{ ...on, blendMode: 'multiply', color: black, opacity: 0.45, angle: 120, distance: px(4), choke: px(0), size: px(10), layerConceals: true }]
      }
    })
  },
  {
    name: 'Outline only',
    hint: 'Hollow lettering: the fill goes, a stroke stays',
    make: () => ({ fillOpacity: 0, effects: { stroke: [{ ...on, size: px(4), position: 'outside', fillType: 'color', blendMode: 'normal', opacity: 1, color: rgbOf(editor.fg) }] } })
  },
  {
    name: 'Chrome',
    hint: 'Polished metal letters and numbers',
    make: () => ({
      effects: {
        gradientOverlay: [{ ...on, blendMode: 'normal', opacity: 1, gradient: gradientOf('Chrome', GRADIENT_PRESETS[3].stops()), type: 'linear', angle: 90, scale: 100, align: true }],
        bevel: { ...on, style: 'inner bevel', technique: 'smooth', strength: 160, direction: 'up', size: px(6), soften: px(0), angle: 120, altitude: 40, highlightBlendMode: 'screen', highlightColor: white, highlightOpacity: 0.8, shadowBlendMode: 'multiply', shadowColor: black, shadowOpacity: 0.6 },
        stroke: [{ ...on, size: px(2), position: 'outside', fillType: 'color', blendMode: 'normal', opacity: 1, color: { r: 30, g: 34, b: 40 } }]
      }
    })
  },
  {
    name: 'Gold leaf',
    hint: 'Gold numbers with a chiseled edge',
    make: () => ({
      effects: {
        gradientOverlay: [{ ...on, blendMode: 'normal', opacity: 1, gradient: gradientOf('Gold', GRADIENT_PRESETS[4].stops()), type: 'linear', angle: 90, scale: 100, align: true }],
        bevel: { ...on, style: 'inner bevel', technique: 'chisel hard', strength: 120, direction: 'up', size: px(5), soften: px(1), angle: 120, altitude: 35, highlightBlendMode: 'screen', highlightColor: { r: 255, g: 248, b: 220 }, highlightOpacity: 0.75, shadowBlendMode: 'multiply', shadowColor: { r: 60, g: 35, b: 0 }, shadowOpacity: 0.6 },
        stroke: [{ ...on, size: px(2), position: 'outside', fillType: 'color', blendMode: 'normal', opacity: 1, color: { r: 70, g: 45, b: 5 } }]
      }
    })
  },
  {
    name: 'Carbon inlay',
    hint: 'Carbon weave inside the shape, set into the body',
    make: () => {
      const p = builtInPattern(editor, 'carbon', '#2a2a2a', '#0c0c0c')
      return {
        effects: {
          patternOverlay: { ...on, blendMode: 'normal', opacity: 1, scale: 100, angle: 0, align: false, pattern: p ?? undefined },
          innerShadow: [{ ...on, blendMode: 'multiply', color: black, opacity: 0.7, angle: 120, distance: px(3), choke: px(0), size: px(6) }],
          stroke: [{ ...on, size: px(2), position: 'inside', fillType: 'color', blendMode: 'normal', opacity: 0.6, color: { r: 150, g: 150, b: 150 } }]
        }
      }
    }
  },
  {
    name: 'Neon tube',
    hint: 'A glowing outline in the foreground color',
    make: () => {
      const c = rgbOf(editor.fg)
      return {
        effects: {
          solidFill: [{ ...on, blendMode: 'normal', color: { r: Math.min(255, c.r + 120), g: Math.min(255, c.g + 120), b: Math.min(255, c.b + 120) }, opacity: 1 }],
          innerGlow: { ...on, blendMode: 'screen', opacity: 0.9, color: c, source: 'edge', choke: px(0), size: px(6) },
          outerGlow: { ...on, blendMode: 'screen', opacity: 0.9, color: c, choke: px(10), size: px(24) }
        }
      }
    }
  },
  {
    name: 'Pressed badge',
    hint: 'Embossed, like a stamped metal badge',
    make: () => ({
      effects: {
        bevel: { ...on, style: 'emboss', technique: 'smooth', strength: 100, direction: 'up', size: px(6), soften: px(0), angle: 120, altitude: 30, highlightBlendMode: 'screen', highlightColor: white, highlightOpacity: 0.75, shadowBlendMode: 'multiply', shadowColor: black, shadowOpacity: 0.75 }
      }
    })
  },
  {
    name: 'Drop shadow',
    hint: 'A plain shadow to lift a logo off busy paint',
    make: () => ({ effects: { dropShadow: [{ ...on, blendMode: 'multiply', color: black, opacity: 0.6, angle: 120, distance: px(6), choke: px(0), size: px(8), layerConceals: true }] } })
  }
]

// ---------------------------------------------------------------- the dialog

export function LayerStyleDialog() {
  const session = styleSession()
  const layer = styleLayer(editor)
  const [fx, setFx] = useState<LayerEffectsInfo>(() => cloneEffects(layer?.effects) ?? {})
  const [fill, setFill] = useState(layer?.fillOpacity ?? 1)
  const [opacity, setOpacity] = useState(layer?.opacity ?? 1)
  const [blend, setBlend] = useState<BlendMode>(layer?.blendMode ?? 'normal')
  const [tab, setTab] = useState<StyleTab>(session?.tab ?? 'blending')
  const [preview, setPreview] = useState(true)

  // Opened from Layer > Layer Style > Drop Shadow (and the rest): that effect starts on.
  useEffect(() => {
    if (tab !== 'styles' && tab !== 'blending' && !getEffect(fx, tab)) setFx((f) => setEffect(f, tab, defaults(tab)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Live preview on the layer, at most once a frame.
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const s = session?.before
      if (!preview && s) previewLayerStyle(editor, s)
      else previewLayerStyle(editor, { effects: tidy(fx), fillOpacity: fill, opacity, blendMode: blend })
    })
    return () => cancelAnimationFrame(id)
  }, [fx, fill, opacity, blend, preview, session])

  if (!layer || !session) return null

  const cur = <T,>(key: EffectKey): T => (getEffect<T>(fx, key) ?? (defaults(key) as T))
  const edit = <T,>(key: EffectKey, patch: Partial<T>): void =>
    setFx((f) => setEffect(f, key, { ...((getEffect<T>(f, key) ?? defaults(key)) as object), ...patch, enabled: true, present: true }))
  const toggle = (key: EffectKey, v: boolean): void =>
    setFx((f) => {
      const e = getEffect<object>(f, key)
      if (!e) return v ? setEffect(f, key, defaults(key)) : f
      return setEffect(f, key, { ...e, enabled: v })
    })

  const panel = (): ReactNode => {
    switch (tab) {
      case 'styles':
        return (
          <>
            <p>Each style replaces the layer's current effects. Change any part of it afterwards.</p>
            <div className="ls-presets">
              {PRESETS.map((p) => (
                <button
                  key={p.name}
                  className="card ls-preset"
                  title={p.hint}
                  onClick={() => {
                    const m = p.make()
                    setFx(m.effects)
                    setFill(m.fillOpacity ?? 1)
                  }}
                >
                  <b>{p.name}</b>
                  <span className="small muted">{p.hint}</span>
                </button>
              ))}
            </div>
            <div className="row">
              <button
                onClick={() => {
                  setFx({})
                  setFill(1)
                }}
              >
                Clear all effects
              </button>
            </div>
          </>
        )
      case 'blending':
        return (
          <>
            <div className="section-title">General blending</div>
            <BlendRow value={blend} onChange={setBlend} />
            <Opacity value={opacity} onChange={setOpacity} />
            <div className="section-title">Advanced blending</div>
            <Opacity label="Fill opacity" value={fill} onChange={setFill} />
            <p className="small">Fill opacity fades the layer's own pixels but leaves its effects at full strength. Set it to 0% for hollow lettering with only a stroke, or a shadow under nothing.</p>
          </>
        )
      case 'bevel': {
        const b = cur<LayerEffectBevel>('bevel')
        const set = (p: Partial<LayerEffectBevel>) => edit<LayerEffectBevel>('bevel', p)
        return (
          <>
            <div className="section-title">Structure</div>
            <Select label="Style" value={b.style ?? 'inner bevel'} options={[['outer bevel', 'Outer Bevel'], ['inner bevel', 'Inner Bevel'], ['emboss', 'Emboss'], ['pillow emboss', 'Pillow Emboss'], ['stroke emboss', 'Stroke Emboss']]} onChange={(v) => set({ style: v })} />
            <Select label="Technique" value={b.technique ?? 'smooth'} options={[['smooth', 'Smooth'], ['chisel hard', 'Chisel Hard'], ['chisel soft', 'Chisel Soft']]} onChange={(v) => set({ technique: v })} />
            <Range label="Depth" value={b.strength ?? 100} min={1} max={1000} unit="%" onChange={(v) => set({ strength: v })} />
            <Select label="Direction" value={b.direction ?? 'up'} options={[['up', 'Up'], ['down', 'Down']]} onChange={(v) => set({ direction: v })} />
            <Pixels label="Size" value={b.size} max={250} onChange={(v) => set({ size: v })} />
            <Pixels label="Soften" value={b.soften} max={16} onChange={(v) => set({ soften: v })} />
            <div className="section-title">Shading</div>
            <Angle value={b.angle} onChange={(v) => set({ angle: v })} />
            <Range label="Altitude" value={b.altitude ?? 30} min={0} max={90} unit="°" onChange={(v) => set({ altitude: v })} />
            <BlendRow label="Highlight" value={b.highlightBlendMode} onChange={(v) => set({ highlightBlendMode: v })} color={b.highlightColor} onColor={(c) => set({ highlightColor: c })} />
            <Opacity value={b.highlightOpacity} onChange={(v) => set({ highlightOpacity: v })} />
            <BlendRow label="Shadow" value={b.shadowBlendMode} onChange={(v) => set({ shadowBlendMode: v })} color={b.shadowColor} onColor={(c) => set({ shadowColor: c })} />
            <Opacity value={b.shadowOpacity} onChange={(v) => set({ shadowOpacity: v })} />
            {b.style === 'stroke emboss' && !isOn(fx, 'stroke') && <p className="small">Stroke Emboss bevels the stroke: turn Stroke on too.</p>}
          </>
        )
      }
      case 'stroke': {
        const s = cur<LayerEffectStroke & { type?: string; angle?: number; scale?: number; reverse?: boolean }>('stroke')
        const set = (p: Partial<typeof s>) => edit<typeof s>('stroke', p)
        return (
          <>
            <Pixels label="Size" value={s.size} min={1} max={250} onChange={(v) => set({ size: v })} />
            <Select label="Position" value={s.position ?? 'outside'} options={[['outside', 'Outside'], ['inside', 'Inside'], ['center', 'Center']]} onChange={(v) => set({ position: v })} />
            <BlendRow value={s.blendMode} onChange={(v) => set({ blendMode: v })} />
            <Opacity value={s.opacity} onChange={(v) => set({ opacity: v })} />
            <Select
              label="Fill type"
              value={s.fillType ?? 'color'}
              options={[['color', 'Color'], ['gradient', 'Gradient'], ['pattern', 'Pattern']]}
              onChange={(v) => {
                if (v === 'gradient' && !s.gradient) set({ fillType: v, gradient: gradientOf('Black, White', GRADIENT_PRESETS[2].stops()) as never, type: 'linear', angle: 90, scale: 100 })
                else if (v === 'pattern' && !s.pattern) set({ fillType: v, pattern: builtInPattern(editor, 'carbon', '#2a2a2a', '#0c0c0c') ?? undefined, scale: 100 })
                else set({ fillType: v })
              }}
            />
            {(s.fillType ?? 'color') === 'color' && (
              <Row label="Color">
                <input type="color" value={hex(s.color)} onChange={(e) => set({ color: rgbOf(e.target.value) })} />
              </Row>
            )}
            {s.fillType === 'gradient' && (
              <>
                <GradientEditor gradient={s.gradient as EffectSolidGradient | undefined} onChange={(g) => set({ gradient: g as never })} />
                <Select label="Style" value={(s.type ?? 'linear') as 'linear'} options={[['linear', 'Linear'], ['radial', 'Radial'], ['angle', 'Angle'], ['reflected', 'Reflected'], ['diamond', 'Diamond']]} onChange={(v) => set({ type: v })} />
                <Angle value={s.angle ?? 90} onChange={(v) => set({ angle: v })} />
              </>
            )}
            {s.fillType === 'pattern' && (
              <>
                <PatternPicker value={s.pattern} onPick={(p) => set({ pattern: p })} />
                <Range label="Scale" value={s.scale ?? 100} min={1} max={1000} unit="%" onChange={(v) => set({ scale: v })} />
              </>
            )}
          </>
        )
      }
      case 'innerShadow':
      case 'dropShadow': {
        const key = tab
        const d = cur<LayerEffectShadow>(key)
        const set = (p: Partial<LayerEffectShadow>) => edit<LayerEffectShadow>(key, p)
        return (
          <>
            <BlendRow value={d.blendMode} onChange={(v) => set({ blendMode: v })} color={d.color} onColor={(c) => set({ color: c })} />
            <Opacity value={d.opacity} onChange={(v) => set({ opacity: v })} />
            <Angle value={d.angle} onChange={(v) => set({ angle: v })} />
            <Pixels label="Distance" value={d.distance} max={500} onChange={(v) => set({ distance: v })} />
            <Range label={key === 'dropShadow' ? 'Spread' : 'Choke'} value={d.choke?.value ?? 0} min={0} max={100} unit="%" onChange={(v) => set({ choke: px(v) })} />
            <Pixels label="Size" value={d.size} max={250} onChange={(v) => set({ size: v })} />
            {key === 'dropShadow' && <Check label="Layer knocks out drop shadow" value={d.layerConceals !== false} onChange={(v) => set({ layerConceals: v })} />}
          </>
        )
      }
      case 'innerGlow':
      case 'outerGlow': {
        const key = tab
        const g = cur<LayerEffectInnerGlow>(key)
        const set = (p: Partial<LayerEffectInnerGlow>) => edit<LayerEffectInnerGlow>(key, p)
        return (
          <>
            <BlendRow value={g.blendMode} onChange={(v) => set({ blendMode: v })} color={g.color} onColor={(c) => set({ color: c })} />
            <Opacity value={g.opacity} onChange={(v) => set({ opacity: v })} />
            {key === 'innerGlow' && <Select label="Source" value={g.source ?? 'edge'} options={[['edge', 'Edge'], ['center', 'Center']]} onChange={(v) => set({ source: v })} />}
            <Range label={key === 'outerGlow' ? 'Spread' : 'Choke'} value={g.choke?.value ?? 0} min={0} max={100} unit="%" onChange={(v) => set({ choke: px(v) })} />
            <Pixels label="Size" value={g.size} max={250} onChange={(v) => set({ size: v })} />
          </>
        )
      }
      case 'satin': {
        const s = cur<LayerEffectSatin>('satin')
        const set = (p: Partial<LayerEffectSatin>) => edit<LayerEffectSatin>('satin', p)
        return (
          <>
            <BlendRow value={s.blendMode} onChange={(v) => set({ blendMode: v })} color={s.color} onColor={(c) => set({ color: c })} />
            <Opacity value={s.opacity} onChange={(v) => set({ opacity: v })} />
            <Angle value={s.angle} onChange={(v) => set({ angle: v })} />
            <Pixels label="Distance" value={s.distance} max={250} onChange={(v) => set({ distance: v })} />
            <Pixels label="Size" value={s.size} max={250} onChange={(v) => set({ size: v })} />
            <Check label="Invert" value={!!s.invert} onChange={(v) => set({ invert: v })} />
          </>
        )
      }
      case 'solidFill': {
        const s = cur<LayerEffectSolidFill>('solidFill')
        const set = (p: Partial<LayerEffectSolidFill>) => edit<LayerEffectSolidFill>('solidFill', p)
        return (
          <>
            <BlendRow value={s.blendMode} onChange={(v) => set({ blendMode: v })} color={s.color} onColor={(c) => set({ color: c })} />
            <Opacity value={s.opacity} onChange={(v) => set({ opacity: v })} />
          </>
        )
      }
      case 'gradientOverlay': {
        const g = cur<LayerEffectGradientOverlay>('gradientOverlay')
        const set = (p: Partial<LayerEffectGradientOverlay>) => edit<LayerEffectGradientOverlay>('gradientOverlay', p)
        return (
          <>
            <BlendRow value={g.blendMode} onChange={(v) => set({ blendMode: v })} />
            <Opacity value={g.opacity} onChange={(v) => set({ opacity: v })} />
            <GradientEditor gradient={g.gradient as EffectSolidGradient | undefined} onChange={(v) => set({ gradient: v })} />
            <Check label="Reverse" value={!!g.reverse} onChange={(v) => set({ reverse: v })} />
            <Select label="Style" value={(g.type ?? 'linear') as 'linear'} options={[['linear', 'Linear'], ['radial', 'Radial'], ['angle', 'Angle'], ['reflected', 'Reflected'], ['diamond', 'Diamond']]} onChange={(v) => set({ type: v })} />
            <Angle value={g.angle ?? 90} onChange={(v) => set({ angle: v })} />
            <Range label="Scale" value={g.scale ?? 100} min={10} max={150} unit="%" onChange={(v) => set({ scale: v })} />
            <Range label="Offset X" value={g.offset?.x ?? 0} min={-50} max={50} unit="%" onChange={(v) => set({ offset: { x: v, y: g.offset?.y ?? 0 } })} />
            <Range label="Offset Y" value={g.offset?.y ?? 0} min={-50} max={50} unit="%" onChange={(v) => set({ offset: { x: g.offset?.x ?? 0, y: v } })} />
          </>
        )
      }
      case 'patternOverlay': {
        const p = cur<LayerEffectPatternOverlay>('patternOverlay')
        const set = (q: Partial<LayerEffectPatternOverlay>) => edit<LayerEffectPatternOverlay>('patternOverlay', q)
        return (
          <>
            <BlendRow value={p.blendMode} onChange={(v) => set({ blendMode: v })} />
            <Opacity value={p.opacity} onChange={(v) => set({ opacity: v })} />
            <PatternPicker value={p.pattern} onPick={(pat) => set({ pattern: pat })} />
            <Range label="Scale" value={p.scale ?? 100} min={1} max={1000} unit="%" onChange={(v) => set({ scale: v })} />
            <Range label="Angle" value={p.angle ?? 0} min={-180} max={180} unit="°" onChange={(v) => set({ angle: v })} />
            <Check label="Link with layer (the pattern moves with it)" value={p.align !== false} onChange={(v) => set({ align: v })} />
            <div className="row">
              <span className="lbl" />
              <button onClick={() => set({ phase: { x: 0, y: 0 } })}>Snap to origin</button>
            </div>
          </>
        )
      }
    }
  }

  const tabLabel = tab === 'styles' ? 'Styles' : tab === 'blending' ? 'Blending Options' : EFFECTS.find((e) => e.key === tab)!.label
  return (
    <Modal
      title={`Layer Style: ${layer.name}`}
      width={720}
      side="left"
      onClose={() => endLayerStyle(editor, false)}
      foot={
        <>
          <label style={{ marginRight: 'auto' }}>
            <input type="checkbox" checked={preview} onChange={(e) => setPreview(e.target.checked)} /> Preview
          </label>
          <button onClick={() => endLayerStyle(editor, false)}>Cancel</button>
          <button
            className="primary"
            onClick={() => {
              previewLayerStyle(editor, { effects: tidy(fx), fillOpacity: fill, opacity, blendMode: blend })
              endLayerStyle(editor, true)
            }}
          >
            OK
          </button>
        </>
      }
    >
      <div className="ls-wrap">
        <div className="ls-list">
          <button className={`ls-item${tab === 'styles' ? ' sel' : ''}`} onClick={() => setTab('styles')}>
            Styles
          </button>
          <button className={`ls-item${tab === 'blending' ? ' sel' : ''}`} onClick={() => setTab('blending')}>
            Blending Options
          </button>
          {EFFECTS.map((e) => (
            <div key={e.key} className={`ls-item${tab === e.key ? ' sel' : ''}`} onClick={() => setTab(e.key)}>
              <input
                type="checkbox"
                checked={isOn(fx, e.key)}
                onClick={(ev) => ev.stopPropagation()}
                onChange={(ev) => {
                  toggle(e.key, ev.target.checked)
                  if (ev.target.checked) setTab(e.key)
                }}
              />
              <span>{e.label}</span>
            </div>
          ))}
        </div>
        <div className="ls-panel">
          <div className="section-title" style={{ marginTop: 0 }}>
            {tabLabel}
          </div>
          {panel()}
        </div>
      </div>
    </Modal>
  )
}
