// SVG files brought in as editable shapes: every rect, circle, ellipse, line, polyline, polygon
// and path becomes a path of a vector shape (see vectorPath.ts), with its transforms applied and
// its fill and stroke as the browser works them out (classes, styles and inherited values).

import { mapSubs, parsePathD, type Pt, type VectorPath, type VectorShape } from './vectorPath'
import { prepareSvg } from './layerSource'

export interface SvgShapesResult {
  shape: VectorShape | null
  /** What could not be made into shapes, in words, for the message. */
  skipped: string[]
}

const K = 0.5522847498

function ellipseD(cx: number, cy: number, rx: number, ry: number): string {
  const kx = rx * K
  const ky = ry * K
  return (
    `M${cx + rx} ${cy}` +
    `C${cx + rx} ${cy + ky} ${cx + kx} ${cy + ry} ${cx} ${cy + ry}` +
    `C${cx - kx} ${cy + ry} ${cx - rx} ${cy + ky} ${cx - rx} ${cy}` +
    `C${cx - rx} ${cy - ky} ${cx - kx} ${cy - ry} ${cx} ${cy - ry}` +
    `C${cx + kx} ${cy - ry} ${cx + rx} ${cy - ky} ${cx + rx} ${cy}Z`
  )
}

function rectD(x: number, y: number, w: number, h: number, rx: number, ry: number): string {
  if (rx <= 0 || ry <= 0) return `M${x} ${y}L${x + w} ${y}L${x + w} ${y + h}L${x} ${y + h}Z`
  rx = Math.min(rx, w / 2)
  ry = Math.min(ry, h / 2)
  const kx = rx * (1 - K)
  const ky = ry * (1 - K)
  return (
    `M${x + rx} ${y}L${x + w - rx} ${y}C${x + w - kx} ${y} ${x + w} ${y + ky} ${x + w} ${y + ry}` +
    `L${x + w} ${y + h - ry}C${x + w} ${y + h - ky} ${x + w - kx} ${y + h} ${x + w - rx} ${y + h}` +
    `L${x + rx} ${y + h}C${x + kx} ${y + h} ${x} ${y + h - ky} ${x} ${y + h - ry}` +
    `L${x} ${y + ry}C${x} ${y + ky} ${x + kx} ${y} ${x + rx} ${y}Z`
  )
}

function num(el: Element, name: string): number {
  const v = parseFloat(el.getAttribute(name) ?? '')
  return Number.isFinite(v) ? v : 0
}

/** A computed color as #rrggbb, null for none, undefined when it is a gradient or pattern. */
function solid(v: string): string | null | undefined {
  const t = v.trim()
  if (!t || t === 'none') return null
  const m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,/\s]+([\d.]+%?))?\s*\)$/.exec(t)
  if (m) {
    if (m[4] !== undefined && parseFloat(m[4]) === 0) return null
    return '#' + [m[1], m[2], m[3]].map((c) => Math.round(parseFloat(c)).toString(16).padStart(2, '0')).join('')
  }
  if (/^#[0-9a-f]{6}$/i.test(t)) return t.toLowerCase()
  return undefined
}

function pathData(el: Element): string | null {
  switch (el.tagName.toLowerCase()) {
    case 'path':
      return el.getAttribute('d')
    case 'rect': {
      const w = num(el, 'width')
      const h = num(el, 'height')
      if (w <= 0 || h <= 0) return null
      let rx = el.hasAttribute('rx') ? num(el, 'rx') : NaN
      let ry = el.hasAttribute('ry') ? num(el, 'ry') : NaN
      if (Number.isNaN(rx)) rx = Number.isNaN(ry) ? 0 : ry
      if (Number.isNaN(ry)) ry = rx
      return rectD(num(el, 'x'), num(el, 'y'), w, h, rx, ry)
    }
    case 'circle': {
      const r = num(el, 'r')
      return r > 0 ? ellipseD(num(el, 'cx'), num(el, 'cy'), r, r) : null
    }
    case 'ellipse': {
      const rx = num(el, 'rx')
      const ry = num(el, 'ry')
      return rx > 0 && ry > 0 ? ellipseD(num(el, 'cx'), num(el, 'cy'), rx, ry) : null
    }
    case 'line':
      return `M${num(el, 'x1')} ${num(el, 'y1')}L${num(el, 'x2')} ${num(el, 'y2')}`
    case 'polyline':
    case 'polygon': {
      const v = (el.getAttribute('points') ?? '').trim().split(/[\s,]+/).map(Number).filter(Number.isFinite)
      if (v.length < 4) return null
      let d = `M${v[0]} ${v[1]}`
      for (let i = 2; i + 1 < v.length; i += 2) d += `L${v[i]} ${v[i + 1]}`
      return el.tagName.toLowerCase() === 'polygon' ? d + 'Z' : d
    }
  }
  return null
}

/** A path that is one rectangle square to the axes. */
function isRectPath(d: string): boolean {
  try {
    const subs = parsePathD(d)
    if (subs.length !== 1 || subs[0].nodes.length !== 4) return false
    const n = subs[0].nodes
    return n.every((a, i) => {
      const b = n[(i + 1) % 4]
      const line = a.o[0] === a.p[0] && a.o[1] === a.p[1] && b.i[0] === b.p[0] && b.i[1] === b.p[1]
      return line && (a.p[0] === b.p[0] || a.p[1] === b.p[1])
    })
  } catch {
    return false
  }
}

/**
 * True when a clip path cuts nothing off: rectangles round the whole element, as drawing
 * programs often write for the artboard.
 */
function clipKeepsAll(root: SVGSVGElement, el: Element, value: string): boolean {
  const m = /url\(\s*["']?#([^"')]+)["']?\s*\)/.exec(value)
  const clip = m ? root.querySelector(`[id="${CSS.escape(m[1])}"]`) : null
  if (!clip || clip.tagName.toLowerCase() !== 'clippath' || clip.getAttribute('clipPathUnits') === 'objectBoundingBox') return false
  const kids = Array.from(clip.children)
  if (!kids.length || clip.getAttribute('transform')) return false
  let b: DOMRect
  try {
    b = (el as SVGGraphicsElement).getBBox()
  } catch {
    return false
  }
  const pad = Math.max(b.width, b.height) * 0.001
  return kids.some((k) => {
    if (k.getAttribute('transform')) return false
    const tag = k.tagName.toLowerCase()
    if (tag === 'path' && !isRectPath(k.getAttribute('d') ?? '')) return false
    if (tag !== 'rect' && tag !== 'path') return false
    if (tag === 'rect' && (parseFloat(k.getAttribute('rx') ?? '0') > 0 || parseFloat(k.getAttribute('ry') ?? '0') > 0)) return false
    const r = (k as SVGGraphicsElement).getBBox()
    return r.x <= b.x + pad && r.y <= b.y + pad && r.x + r.width >= b.x + b.width - pad && r.y + r.height >= b.y + b.height - pad
  })
}

const SHAPES = new Set(['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon'])
const HIDDEN = new Set(['defs', 'clippath', 'mask', 'symbol', 'marker', 'pattern', 'lineargradient', 'radialgradient', 'filter', 'style', 'title', 'desc', 'metadata', 'script'])
const DRAWN = new Set(['text', 'image', 'use', 'foreignobject'])

/**
 * Reads an SVG as shapes w x h units in size (the size it is drawn at; the file's own size when
 * left out). Shapes the app cannot edit (gradients, pictures, type, clipping) are listed.
 */
export function svgToShape(text: string, w?: number, h?: number): SvgShapesResult {
  const p = prepareSvg(text)
  const W = w ?? p.width
  const H = h ?? p.height
  const host = document.createElement('div')
  host.style.cssText = 'position:fixed;left:-100000px;top:0;width:0;height:0;overflow:hidden;visibility:hidden;color:#000;font:16px serif'
  host.innerHTML = p.text
  document.body.appendChild(host)
  const skipped = new Set<string>()
  const paths: VectorPath[] = []
  try {
    const root = host.querySelector('svg') as SVGSVGElement | null
    if (!root) return { shape: null, skipped: ['the drawing'] }
    root.setAttribute('width', String(W))
    root.setAttribute('height', String(H))
    root.style.visibility = 'visible'
    // Screen to the drawing's own pixels (0 to W, 0 to H), past its viewBox.
    const box = root.getBoundingClientRect()
    const toRoot = new DOMMatrix([1, 0, 0, 1, -box.left, -box.top])
    const walk = (el: Element, opacity: number): void => {
      const tag = el.tagName.toLowerCase()
      if (HIDDEN.has(tag)) return
      const cs = getComputedStyle(el)
      if (cs.display === 'none') return
      const op = opacity * (parseFloat(cs.opacity) || (cs.opacity === '0' ? 0 : 1))
      if (el !== root && (el.getAttribute('mask') || (cs.mask && cs.mask !== 'none'))) skipped.add('masked parts')
      if (el !== root && cs.clipPath && cs.clipPath !== 'none' && !clipKeepsAll(root, el, cs.clipPath)) skipped.add('clipped parts')
      if (el.getAttribute('filter') || (cs.filter && cs.filter !== 'none')) skipped.add('filter effects')
      if (DRAWN.has(tag)) {
        skipped.add(tag === 'text' ? 'type (convert it to outlines first)' : tag === 'image' ? 'pictures' : 'reused symbols')
        return
      }
      if (SHAPES.has(tag)) {
        if (cs.visibility === 'hidden') return
        const d = pathData(el)
        if (!d) return
        const fill = solid(cs.fill)
        const stroke = solid(cs.stroke)
        if (fill === undefined || stroke === undefined) {
          skipped.add('gradient or pattern fills')
          return
        }
        if (!fill && !stroke) return
        const ctm = (el as SVGGraphicsElement).getScreenCTM()
        if (!ctm) return
        const m = toRoot.multiply(new DOMMatrix([ctm.a, ctm.b, ctm.c, ctm.d, ctm.e, ctm.f]))
        let subs
        try {
          subs = parsePathD(d)
        } catch {
          skipped.add('a path the app could not read')
          return
        }
        const map = (q: Pt): Pt => {
          const r = m.transformPoint(new DOMPoint(q[0], q[1]))
          return [r.x, r.y]
        }
        const lineal = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) || 1
        const extra: Record<string, string> = {}
        const fo = parseFloat(cs.fillOpacity)
        const so = parseFloat(cs.strokeOpacity)
        if (op < 1) extra.opacity = String(Math.round(op * 1000) / 1000)
        if (fill && fo < 1) extra['fill-opacity'] = String(fo)
        if (stroke) {
          if (so < 1) extra['stroke-opacity'] = String(so)
          if (cs.strokeLinecap && cs.strokeLinecap !== 'butt') extra['stroke-linecap'] = cs.strokeLinecap
          if (cs.strokeLinejoin && cs.strokeLinejoin !== 'miter') extra['stroke-linejoin'] = cs.strokeLinejoin
          if (cs.strokeDasharray && cs.strokeDasharray !== 'none') skipped.add('dashed lines (drawn solid)')
          const miter = parseFloat(cs.strokeMiterlimit)
          if (miter && miter !== 4) extra['stroke-miterlimit'] = String(miter)
          // Outlines drawn under the fill.
          const order = (cs as CSSStyleDeclaration & { paintOrder?: string }).paintOrder ?? ''
          if (fill && /^\s*(markers\s+)?stroke/.test(order)) extra['paint-order'] = 'stroke'
        }
        paths.push({
          subs: mapSubs(subs, map),
          fill,
          stroke,
          width: stroke ? (parseFloat(cs.strokeWidth) || 1) * lineal : 1,
          rule: cs.fillRule === 'evenodd' ? 'evenodd' : 'nonzero',
          extra
        })
        return
      }
      for (const c of Array.from(el.children)) walk(c, op)
    }
    walk(root, 1)
  } finally {
    host.remove()
  }
  for (const p of paths) p.subs = p.subs.filter((sp) => sp.nodes.length > 1)
  const kept = paths.filter((p) => p.subs.length)
  return { shape: kept.length ? { w: W, h: H, paths: kept } : null, skipped: [...skipped] }
}
