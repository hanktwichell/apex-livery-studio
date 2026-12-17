import type { AdjustmentLayer as PsdAdjustment, LevelsAdjustmentChannel } from 'ag-psd'

// Adjustment layers are applied with SVG filters through ctx.filter, which the GPU runs.
// Each adjustment becomes per-channel lookup tables (feComponentTransfer) or a colour matrix.

const SVG_NS = 'http://www.w3.org/2000/svg'
let svgRoot: SVGSVGElement | null = null
const filterIds = new Map<string, string>()
let filterCounter = 0

function root(): SVGSVGElement {
  if (!svgRoot) {
    svgRoot = document.createElementNS(SVG_NS, 'svg')
    svgRoot.setAttribute('width', '0')
    svgRoot.setAttribute('height', '0')
    svgRoot.style.position = 'absolute'
    svgRoot.style.pointerEvents = 'none'
    document.body.appendChild(svgRoot)
  }
  return svgRoot
}

function identityLut(): number[] {
  return Array.from({ length: 256 }, (_, i) => i / 255)
}

function levelsLut(ch: LevelsAdjustmentChannel | undefined): number[] | null {
  if (!ch) return null
  const { shadowInput: i0, highlightInput: i1, shadowOutput: o0, highlightOutput: o1 } = ch
  const gamma = ch.midtoneInput || 1
  if (i0 === 0 && i1 === 255 && o0 === 0 && o1 === 255 && Math.abs(gamma - 1) < 1e-3) return null
  const lut: number[] = []
  for (let v = 0; v < 256; v++) {
    let t = (v - i0) / Math.max(1, i1 - i0)
    t = Math.min(1, Math.max(0, t))
    t = Math.pow(t, 1 / gamma)
    lut.push((o0 + t * (o1 - o0)) / 255)
  }
  return lut
}

function compose(a: number[] | null, b: number[] | null): number[] | null {
  if (!a) return b
  if (!b) return a
  return a.map((v) => {
    const x = Math.min(255, Math.max(0, v * 255))
    const lo = Math.floor(x)
    const hi = Math.min(255, lo + 1)
    const f = x - lo
    return b[lo] * (1 - f) + b[hi] * f
  })
}

/** Monotone piecewise-linear curve through Photoshop curve points. */
function curveLut(points: { input: number; output: number }[] | undefined): number[] | null {
  if (!points || points.length < 2) return null
  const pts = [...points].sort((a, b) => a.input - b.input)
  const lut: number[] = []
  for (let v = 0; v < 256; v++) {
    let j = 0
    while (j < pts.length - 2 && v > pts[j + 1].input) j++
    const p0 = pts[j]
    const p1 = pts[j + 1]
    const t = p1.input === p0.input ? 0 : Math.min(1, Math.max(0, (v - p0.input) / (p1.input - p0.input)))
    lut.push(Math.min(1, Math.max(0, (p0.output + t * (p1.output - p0.output)) / 255)))
  }
  return lut
}

interface FilterSpec {
  key: string
  build: (filter: SVGFilterElement) => void
}

function transferFilter(r: number[] | null, g: number[] | null, b: number[] | null): FilterSpec | null {
  if (!r && !g && !b) return null
  const vals = [r ?? identityLut(), g ?? identityLut(), b ?? identityLut()]
  const key = 'ct:' + vals.map((v) => v.map((x) => x.toFixed(4)).join(',')).join('|')
  return {
    key,
    build: (filter) => {
      const ct = document.createElementNS(SVG_NS, 'feComponentTransfer')
      ;(['R', 'G', 'B'] as const).forEach((c, i) => {
        const fn = document.createElementNS(SVG_NS, `feFunc${c}`)
        fn.setAttribute('type', 'table')
        fn.setAttribute('tableValues', vals[i].map((x) => x.toFixed(5)).join(' '))
        ct.appendChild(fn)
      })
      filter.appendChild(ct)
    }
  }
}

function specFor(adj: PsdAdjustment): FilterSpec | null {
  switch (adj.type) {
    case 'levels': {
      const ch = adj.channels ?? []
      const master = levelsLut(ch[0])
      return transferFilter(compose(master, levelsLut(ch[1])), compose(master, levelsLut(ch[2])), compose(master, levelsLut(ch[3])))
    }
    case 'curves': {
      const ch = adj.channels ?? []
      const master = curveLut(ch[0])
      return transferFilter(compose(master, curveLut(ch[1])), compose(master, curveLut(ch[2])), compose(master, curveLut(ch[3])))
    }
    case 'brightness/contrast': {
      const br = (adj.brightness ?? 0) / 255
      const ct = (adj.contrast ?? 0) / 100
      const slope = ct >= 0 ? 1 / Math.max(0.01, 1 - ct) : 1 + ct
      const lut = identityLut().map((v) => Math.min(1, Math.max(0, (v + br - 0.5) * slope + 0.5)))
      return transferFilter(lut, lut, lut)
    }
    case 'hue/saturation': {
      const m = adj.master ?? { hue: 0, saturation: 0, lightness: 0 }
      if (!m.hue && !m.saturation && !m.lightness) return null
      const key = `hs:${m.hue}:${m.saturation}:${m.lightness}`
      return {
        key,
        build: (filter) => {
          const hue = document.createElementNS(SVG_NS, 'feColorMatrix')
          hue.setAttribute('type', 'hueRotate')
          hue.setAttribute('values', String(m.hue))
          filter.appendChild(hue)
          const sat = document.createElementNS(SVG_NS, 'feColorMatrix')
          sat.setAttribute('type', 'saturate')
          sat.setAttribute('values', String(Math.max(0, 1 + m.saturation / 100)))
          filter.appendChild(sat)
          if (m.lightness) {
            const ctf = document.createElementNS(SVG_NS, 'feComponentTransfer')
            const l = m.lightness / 100
            for (const c of ['R', 'G', 'B']) {
              const fn = document.createElementNS(SVG_NS, `feFunc${c}`)
              fn.setAttribute('type', 'linear')
              fn.setAttribute('slope', String(l > 0 ? 1 - l : 1 + l))
              fn.setAttribute('intercept', String(l > 0 ? l : 0))
              ctf.appendChild(fn)
            }
            filter.appendChild(ctf)
          }
        }
      }
    }
    case 'invert': {
      const lut = identityLut().map((v) => 1 - v)
      return transferFilter(lut, lut, lut)
    }
    case 'exposure': {
      const e = Math.pow(2, adj.exposure ?? 0)
      const off = adj.offset ?? 0
      const g = adj.gamma ?? 1
      const lut = identityLut().map((v) => Math.min(1, Math.max(0, Math.pow(Math.max(0, v * e + off), 1 / g))))
      return transferFilter(lut, lut, lut)
    }
    default:
      return null
  }
}

/** CSS filter string for an adjustment, or null when it does nothing we can render. */
export function adjustmentFilter(adj: PsdAdjustment): string | null {
  const spec = specFor(adj)
  if (!spec) return null
  let id = filterIds.get(spec.key)
  if (!id) {
    id = `lmupb-adj-${++filterCounter}`
    const filter = document.createElementNS(SVG_NS, 'filter')
    filter.setAttribute('id', id)
    filter.setAttribute('color-interpolation-filters', 'sRGB')
    filter.setAttribute('x', '0')
    filter.setAttribute('y', '0')
    filter.setAttribute('width', '1')
    filter.setAttribute('height', '1')
    spec.build(filter)
    root().appendChild(filter)
    filterIds.set(spec.key, id)
  }
  return `url(#${id})`
}

export function describeAdjustment(adj: PsdAdjustment): string {
  switch (adj.type) {
    case 'levels': {
      const c = adj.channels?.[0]
      return c ? `Levels ${c.shadowInput}-${c.highlightInput} -> ${c.shadowOutput}-${c.highlightOutput}` : 'Levels'
    }
    default:
      return adj.type
  }
}
