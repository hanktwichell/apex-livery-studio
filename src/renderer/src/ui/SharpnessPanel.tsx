import { useSyncExternalStore } from 'react'
import { editor } from '../editor/Editor'
import { SHARPNESS_STOPS, sharpnessColor } from '../three/texelDensity'

// The key for View > Texture Sharpness on Car: what the colors mean in pixels per centimeter
// for this car and file, the reading under the pointer, and picture logos drawn bigger than
// their own pixels, each with the width that would match the template there.

let hover: { perCm: number; x: number; y: number } | null = null
const listeners = new Set<() => void>()

/** The 3D view's pointer reading (Viewer.densityAt), or null off the car. */
export function setSharpnessHover(h: typeof hover): void {
  if (h === hover || (h && hover && Math.abs(h.perCm - hover.perCm) < 0.005)) return
  hover = h
  for (const fn of listeners) fn()
}

function useHover(): typeof hover {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => hover
  )
}

/** The picture logo on top at a file point, if it is in the list. */
function logoAt(h: NonNullable<typeof hover>) {
  const l = editor.logoAt(h.x, h.y)
  return l ? (editor.sharpnessLogos.find((r) => r.id === l.id) ?? null) : null
}

/** What shows at the point: the template's pixels, or fewer where a picture logo has fewer. */
function shown(h: NonNullable<typeof hover>): number {
  const r = logoAt(h)
  if (!r) return h.perCm
  return Math.min(h.perCm, r.wrapped ? r.sharp.logo : h.perCm / Math.max(1, r.sharp.template / r.sharp.logo))
}

const css = (rgb: [number, number, number]): string => `rgb(${rgb.join(',')})`
const fmt = (v: number): string => (v >= 10 ? v.toFixed(0) : v.toFixed(1))

export function SharpnessPanel({ raised }: { raised: boolean }) {
  const h = useHover()
  const { median, low, high } = editor.sharpnessStats
  if (!median) return null
  const first = SHARPNESS_STOPS[0].ratio
  const last = SHARPNESS_STOPS[SHARPNESS_STOPS.length - 1].ratio
  const span = Math.log(last / first)
  const gradient = SHARPNESS_STOPS.map((s) => `${css(s.rgb)} ${((Math.log(s.ratio / first) / span) * 100).toFixed(1)}%`).join(', ')
  const soft = editor.sharpnessLogos.filter((l) => l.sharp.upscale > 1.25)
  const ok = editor.sharpnessLogos.length - soft.length
  const ticks = [0.5, 1, 2]
  return (
    <div className={`sharp-panel${raised ? ' raised' : ''}`}>
      <div className="sharp-head">
        <b>Texture sharpness</b>
        <button className="ghost" onClick={() => editor.setSharpnessView(false)} title="Back to the livery">
          Close
        </button>
      </div>
      <div className="sharp-bar" style={{ background: `linear-gradient(to right, ${gradient})` }} />
      <div className="sharp-ticks">
        {ticks.map((t) => (
          <span key={t} style={{ left: `${((Math.log(t / first) / span) * 100).toFixed(1)}%` }}>
            {fmt(median * t)}
          </span>
        ))}
      </div>
      <div className="sharp-legend muted">
        <span>Softer</span>
        <span>pixels per cm</span>
        <span>Sharper</span>
      </div>
      <div className="muted">
        This car: {fmt(median)} px/cm on most of the body, {fmt(low)} on its softest tenth and {fmt(high)} on its sharpest. Logos look sharpest
        where the car is green or blue.
      </div>
      <div className="sharp-hover">
        {h ? (
          <>
            <i style={{ background: css(sharpnessColor(shown(h) / median)) }} />
            <span>
              Here: {fmt(shown(h))} px/cm ({Math.round((shown(h) / median) * 100)}% of the car's usual)
              {logoAt(h) && shown(h) < h.perCm * 0.95 && (
                <>
                  , limited by {logoAt(h)!.name}. The template has {fmt(h.perCm)} here.
                </>
              )}
            </span>
          </>
        ) : (
          <span className="muted">Point at the car to read a spot.</span>
        )}
      </div>
      {soft.length > 0 && (
        <div className="sharp-logos">
          <b>Logo pictures too small for their spot</b>
          {soft.map((l) => (
            <div key={l.id} className="sharp-logo">
              <button className="link" onClick={() => editor.selectLayer(l.id)} title="Select the layer">
                {l.name}
              </button>
              <span className="muted">
                {' '}
                {l.width} px wide, shown {l.sharp.upscale.toFixed(1)}x its size. About {l.sharp.neededWidth} px wide would be as sharp as the template here.
              </span>
              <button
                className="ghost"
                onClick={() => {
                  editor.selectLayer(l.id)
                  void editor.command('logo-sharpen')
                }}
                title="Trace the picture into shapes (Sharpen Logo)"
              >
                Sharpen
              </button>
            </div>
          ))}
        </div>
      )}
      {soft.length === 0 && ok > 0 && <div className="muted">Every logo picture has enough pixels for where it sits.</div>}
    </div>
  )
}
