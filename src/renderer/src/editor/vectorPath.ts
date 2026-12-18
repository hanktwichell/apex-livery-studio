// Editable vector shapes: the Pen tool's paths and SVG files brought in as shapes.
//
// A vector layer is a normal placed SVG layer (LayerSource kind 'svg') whose markup is an svg
// element holding only path elements written with absolute M, L, C and Z commands. The anchors
// and handles are read back from each path's d, so the markup is the whole record: it is saved
// in the PSD as the smart object's file, recolored like any SVG logo, and the logo tracer writes
// the same form. No DOM here, so it runs in tests.

export type Pt = [number, number]

/** An anchor point with its handles, absolute. A handle on its anchor is no handle. */
export interface Anchor {
  p: Pt
  /** The handle toward the previous anchor. */
  i: Pt
  /** The handle toward the next anchor. */
  o: Pt
}

export interface SubPath {
  nodes: Anchor[]
  closed: boolean
}

export interface VectorPath {
  subs: SubPath[]
  /** A #rrggbb color or null for none. */
  fill: string | null
  stroke: string | null
  /** Stroke width in the shape's units. */
  width: number
  rule: 'nonzero' | 'evenodd'
  /** Other attributes kept as they were (opacity, line caps and joins...). */
  extra: Record<string, string>
}

/** The drawing: w x h units (the SVG's viewBox from 0, 0), paths bottom first. */
export interface VectorShape {
  w: number
  h: number
  paths: VectorPath[]
}

// ---------------------------------------------------------------- points and curves

const near = (a: Pt, b: Pt, eps = 1e-6): boolean => Math.abs(a[0] - b[0]) <= eps && Math.abs(a[1] - b[1]) <= eps
const lerp = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]

export function anchor(x: number, y: number): Anchor {
  return { p: [x, y], i: [x, y], o: [x, y] }
}

export function cloneShape(s: VectorShape): VectorShape {
  return {
    w: s.w,
    h: s.h,
    paths: s.paths.map((p) => ({ ...p, extra: { ...p.extra }, subs: p.subs.map((sp) => ({ closed: sp.closed, nodes: sp.nodes.map((n) => ({ p: [...n.p] as Pt, i: [...n.i] as Pt, o: [...n.o] as Pt })) })) }))
  }
}

/** Number of segments in a subpath (a closed one has the segment back to its start). */
export function segmentCount(sp: SubPath): number {
  return sp.nodes.length < 2 ? 0 : sp.closed ? sp.nodes.length : sp.nodes.length - 1
}

/** Segment k as a cubic: start, two controls, end. */
export function segment(sp: SubPath, k: number): [Pt, Pt, Pt, Pt] {
  const a = sp.nodes[k]
  const b = sp.nodes[(k + 1) % sp.nodes.length]
  return [a.p, a.o, b.i, b.p]
}

export function isLine(seg: [Pt, Pt, Pt, Pt]): boolean {
  return near(seg[0], seg[1]) && near(seg[2], seg[3])
}

export function bezierAt(seg: [Pt, Pt, Pt, Pt], t: number): Pt {
  const [p0, p1, p2, p3] = seg
  const u = 1 - t
  const a = u * u * u
  const b = 3 * u * u * t
  const c = 3 * u * t * t
  const d = t * t * t
  return [a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]]
}

/** Splits a cubic at t (de Casteljau): the two halves. */
export function splitCubic(seg: [Pt, Pt, Pt, Pt], t: number): [[Pt, Pt, Pt, Pt], [Pt, Pt, Pt, Pt]] {
  const [p0, p1, p2, p3] = seg
  const a = lerp(p0, p1, t)
  const b = lerp(p1, p2, t)
  const c = lerp(p2, p3, t)
  const d = lerp(a, b, t)
  const e = lerp(b, c, t)
  const m = lerp(d, e, t)
  return [
    [p0, a, d, m],
    [m, e, c, p3]
  ]
}

/** Adds an anchor on segment k at t without changing the curve. Returns the new anchor's index. */
export function insertAnchor(sp: SubPath, k: number, t: number): number {
  const seg = segment(sp, k)
  const line = isLine(seg)
  const [l, r] = splitCubic(seg, t)
  const a = sp.nodes[k]
  const bi = (k + 1) % sp.nodes.length
  const b = sp.nodes[bi]
  const m: Anchor = line ? anchor(l[3][0], l[3][1]) : { p: l[3], i: l[2], o: r[1] }
  if (!line) {
    a.o = l[1]
    b.i = r[2]
  }
  sp.nodes.splice(k + 1, 0, m)
  return k + 1
}

/** Removes an anchor; a subpath left with one anchor or none is dropped by tidy(). */
export function removeAnchor(sp: SubPath, j: number): void {
  sp.nodes.splice(j, 1)
  if (sp.nodes.length < 3) sp.closed = false
}

/** Drops empty subpaths and paths. */
export function tidy(s: VectorShape): VectorShape {
  for (const p of s.paths) p.subs = p.subs.filter((sp) => sp.nodes.length > 1)
  s.paths = s.paths.filter((p) => p.subs.length)
  return s
}

/** The handles point opposite ways: dragging one turns the other with it. */
export function isSmooth(n: Anchor): boolean {
  const ax = n.i[0] - n.p[0]
  const ay = n.i[1] - n.p[1]
  const bx = n.o[0] - n.p[0]
  const by = n.o[1] - n.p[1]
  const la = Math.hypot(ax, ay)
  const lb = Math.hypot(bx, by)
  if (la < 1e-6 || lb < 1e-6) return false
  return (ax * bx + ay * by) / (la * lb) < -0.999
}

/**
 * Moves one handle. On a smooth anchor the other handle turns to stay opposite and keeps its
 * length, unless `free` (Alt) breaks the curve into a corner.
 */
export function setHandle(n: Anchor, which: 'i' | 'o', to: Pt, free: boolean): void {
  const other = which === 'i' ? 'o' : 'i'
  const smooth = isSmooth(n)
  n[which] = [to[0], to[1]]
  if (!smooth || free) return
  const len = Math.hypot(n[other][0] - n.p[0], n[other][1] - n.p[1])
  const dx = n.p[0] - to[0]
  const dy = n.p[1] - to[1]
  const d = Math.hypot(dx, dy)
  if (d < 1e-6) return
  n[other] = [n.p[0] + (dx / d) * len, n.p[1] + (dy / d) * len]
}

/** Pulls both handles out of an anchor, symmetric, toward `to` (a click-drag with the pen). */
export function pullHandles(n: Anchor, to: Pt): void {
  n.o = [to[0], to[1]]
  n.i = [2 * n.p[0] - to[0], 2 * n.p[1] - to[1]]
}

/** Moves an anchor and its handles. */
export function moveAnchor(n: Anchor, dx: number, dy: number): void {
  for (const k of ['p', 'i', 'o'] as const) n[k] = [n[k][0] + dx, n[k][1] + dy]
}

/** Alt-click on an anchor: a smooth anchor or a curve becomes a sharp corner, a corner becomes smooth. */
export function toggleCorner(sp: SubPath, j: number): void {
  const n = sp.nodes[j]
  const hasHandles = !near(n.i, n.p) || !near(n.o, n.p)
  if (hasHandles) {
    n.i = [...n.p]
    n.o = [...n.p]
    return
  }
  // Smooth: handles along the line between the neighbors, a third of the way to each.
  const len = sp.nodes.length
  const prev = sp.nodes[j > 0 ? j - 1 : sp.closed ? len - 1 : j]
  const next = sp.nodes[j < len - 1 ? j + 1 : sp.closed ? 0 : j]
  let dx = next.p[0] - prev.p[0]
  let dy = next.p[1] - prev.p[1]
  const d = Math.hypot(dx, dy)
  if (d < 1e-6) return
  dx /= d
  dy /= d
  const li = Math.hypot(n.p[0] - prev.p[0], n.p[1] - prev.p[1]) / 3
  const lo = Math.hypot(next.p[0] - n.p[0], next.p[1] - n.p[1]) / 3
  n.i = [n.p[0] - dx * li, n.p[1] - dy * li]
  n.o = [n.p[0] + dx * lo, n.p[1] + dy * lo]
}

/** The closest point of a segment to q: its t and the distance. */
export function nearestOnSegment(seg: [Pt, Pt, Pt, Pt], q: Pt): { t: number; d: number } {
  const N = 48
  let bt = 0
  let bd = Infinity
  for (let i = 0; i <= N; i++) {
    const t = i / N
    const p = bezierAt(seg, t)
    const d = Math.hypot(p[0] - q[0], p[1] - q[1])
    if (d < bd) {
      bd = d
      bt = t
    }
  }
  // Refine by halving the step around the best sample.
  let step = 1 / N
  for (let it = 0; it < 20; it++) {
    step /= 2
    for (const t of [bt - step, bt + step]) {
      if (t < 0 || t > 1) continue
      const p = bezierAt(seg, t)
      const d = Math.hypot(p[0] - q[0], p[1] - q[1])
      if (d < bd) {
        bd = d
        bt = t
      }
    }
  }
  return { t: bt, d: bd }
}

// ---------------------------------------------------------------- bounds and transforms

function cubicExtrema(a: number, b: number, c: number, d: number): number[] {
  // Roots of the derivative of the 1D cubic.
  const A = -a + 3 * b - 3 * c + d
  const B = 2 * (a - 2 * b + c)
  const C = b - a
  const out: number[] = []
  if (Math.abs(A) < 1e-12) {
    if (Math.abs(B) > 1e-12) out.push(-C / B)
  } else {
    const disc = B * B - 4 * A * C
    if (disc >= 0) {
      const s = Math.sqrt(disc)
      out.push((-B + s) / (2 * A), (-B - s) / (2 * A))
    }
  }
  return out.filter((t) => t > 0 && t < 1)
}

export interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}

/** The exact box round the curves (not the handles), grown by half of each stroke. */
export function shapeBounds(s: VectorShape): Box | null {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const p of s.paths) {
    const pad = p.stroke ? p.width / 2 : 0
    // Mitered corners can reach past half the width; a square cap at a stroke end too.
    const join = p.stroke ? (p.extra['stroke-linejoin'] === 'round' || p.extra['stroke-linejoin'] === 'bevel' ? pad : pad * 4) : 0
    const add = (pt: Pt, e: number): void => {
      x0 = Math.min(x0, pt[0] - e)
      y0 = Math.min(y0, pt[1] - e)
      x1 = Math.max(x1, pt[0] + e)
      y1 = Math.max(y1, pt[1] + e)
    }
    for (const sp of p.subs) {
      sp.nodes.forEach((n) => add(n.p, sp.nodes.length > 2 ? join : pad * 1.5))
      for (let k = 0; k < segmentCount(sp); k++) {
        const seg = segment(sp, k)
        for (const t of [...cubicExtrema(seg[0][0], seg[1][0], seg[2][0], seg[3][0]), ...cubicExtrema(seg[0][1], seg[1][1], seg[2][1], seg[3][1])]) add(bezierAt(seg, t), pad)
      }
    }
  }
  return Number.isFinite(x0) ? { x0, y0, x1, y1 } : null
}

/** An affine map, as in DOMMatrix: x' = a x + c y + e, y' = b x + d y + f. */
export interface Affine {
  a: number
  b: number
  c: number
  d: number
  e: number
  f: number
}

export function applyAffine(m: Affine, p: Pt): Pt {
  return [m.a * p[0] + m.c * p[1] + m.e, m.b * p[0] + m.d * p[1] + m.f]
}

export function mapSubs(subs: SubPath[], fn: (p: Pt) => Pt): SubPath[] {
  return subs.map((sp) => ({ closed: sp.closed, nodes: sp.nodes.map((n) => ({ p: fn(n.p), i: fn(n.i), o: fn(n.o) })) }))
}

/**
 * Moves the drawing so its box starts `pad` units in and sizes it to fit. Returns the shift
 * that was added to every point.
 */
export function fitShape(s: VectorShape, pad = 2): { shape: VectorShape; dx: number; dy: number } {
  const b = shapeBounds(s)
  if (!b) return { shape: s, dx: 0, dy: 0 }
  const dx = pad - Math.floor(b.x0)
  const dy = pad - Math.floor(b.y0)
  const out: VectorShape = {
    w: Math.max(1, Math.ceil(b.x1) - Math.floor(b.x0) + pad * 2),
    h: Math.max(1, Math.ceil(b.y1) - Math.floor(b.y0) + pad * 2),
    paths: s.paths.map((p) => ({ ...p, subs: mapSubs(p.subs, (q) => [q[0] + dx, q[1] + dy]) }))
  }
  return { shape: out, dx, dy }
}

// ---------------------------------------------------------------- path data

const fmt = (v: number): string => {
  const r = Math.round(v * 100) / 100
  return Object.is(r, -0) ? '0' : String(r)
}
const pt = (p: Pt): string => `${fmt(p[0])} ${fmt(p[1])}`

/** Path data with absolute M, L, C and Z only. */
export function pathD(subs: SubPath[]): string {
  const out: string[] = []
  for (const sp of subs) {
    if (!sp.nodes.length) continue
    out.push(`M${pt(sp.nodes[0].p)}`)
    for (let k = 0; k < segmentCount(sp); k++) {
      const seg = segment(sp, k)
      // The closing line is the Z itself.
      if (sp.closed && k === sp.nodes.length - 1 && isLine(seg)) break
      out.push(isLine(seg) ? `L${pt(seg[3])}` : `C${pt(seg[1])} ${pt(seg[2])} ${pt(seg[3])}`)
    }
    if (sp.closed) out.push('Z')
  }
  return out.join('')
}

/** An SVG elliptical arc as cubics (SVG implementation notes, F.6). */
function arcToCubics(x1: number, y1: number, rx: number, ry: number, phiDeg: number, large: boolean, sweep: boolean, x2: number, y2: number): Pt[][] {
  if (rx === 0 || ry === 0 || (x1 === x2 && y1 === y2)) return [[[x1, y1], [x2, y2], [x2, y2]]]
  rx = Math.abs(rx)
  ry = Math.abs(ry)
  const phi = (phiDeg * Math.PI) / 180
  const cos = Math.cos(phi)
  const sin = Math.sin(phi)
  const dx = (x1 - x2) / 2
  const dy = (y1 - y2) / 2
  const x1p = cos * dx + sin * dy
  const y1p = -sin * dx + cos * dy
  const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry)
  if (lam > 1) {
    rx *= Math.sqrt(lam)
    ry *= Math.sqrt(lam)
  }
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p
  let k = Math.sqrt(Math.max(0, num / den))
  if (large === sweep) k = -k
  const cxp = (k * rx * y1p) / ry
  const cyp = (-k * ry * x1p) / rx
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2
  const cy = sin * cxp + cos * cyp + (y1 + y2) / 2
  const ang = (ux: number, uy: number, vx: number, vy: number): number => {
    const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)
    return a
  }
  const t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry)
  let dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry)
  if (!sweep && dt > 0) dt -= 2 * Math.PI
  else if (sweep && dt < 0) dt += 2 * Math.PI
  const n = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2) - 1e-9))
  const step = dt / n
  const alpha = (4 / 3) * Math.tan(step / 4)
  const out: Pt[][] = []
  const at = (t: number): [Pt, Pt] => {
    const ct = Math.cos(t)
    const st = Math.sin(t)
    const p: Pt = [cx + rx * ct * cos - ry * st * sin, cy + rx * ct * sin + ry * st * cos]
    const d: Pt = [-rx * st * cos - ry * ct * sin, -rx * st * sin + ry * ct * cos]
    return [p, d]
  }
  for (let i = 0; i < n; i++) {
    const [p0, d0] = at(t1 + i * step)
    const [p3, d3] = at(t1 + (i + 1) * step)
    out.push([
      [p0[0] + alpha * d0[0], p0[1] + alpha * d0[1]],
      [p3[0] - alpha * d3[0], p3[1] - alpha * d3[1]],
      i === n - 1 ? [x2, y2] : p3
    ])
  }
  return out
}

/** Reads any SVG path data (all commands, relative or absolute) into anchors. */
export function parsePathD(d: string): SubPath[] {
  const toks = d.match(/[MmLlHhVvCcSsQqTtAaZz]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) ?? []
  const subs: SubPath[] = []
  let cur: SubPath | null = null
  let x = 0
  let y = 0
  let sx = 0
  let sy = 0
  let cmd = ''
  let lastC: Pt | null = null
  let lastQ: Pt | null = null
  let i = 0
  const num = (): number => {
    const v = parseFloat(toks[i++])
    if (!Number.isFinite(v)) throw new Error('Bad path data')
    return v
  }
  const flag = (): boolean => {
    // Arc flags may be written without separators ("a10 10 0 0110 10").
    const t = toks[i]
    if (t === '0' || t === '1') {
      i++
      return t === '1'
    }
    if (/^[01]/.test(t)) {
      toks[i] = t.slice(1)
      return t[0] === '1'
    }
    return num() !== 0
  }
  const last = (): Anchor => cur!.nodes[cur!.nodes.length - 1]
  const cubic = (c1: Pt, c2: Pt, p: Pt): void => {
    if (!cur) start(x, y)
    last().o = c1
    cur!.nodes.push({ p, i: c2, o: [...p] })
    x = p[0]
    y = p[1]
  }
  const start = (nx: number, ny: number): void => {
    cur = { nodes: [anchor(nx, ny)], closed: false }
    subs.push(cur)
    x = sx = nx
    y = sy = ny
  }
  while (i < toks.length) {
    if (/^[A-Za-z]$/.test(toks[i])) cmd = toks[i++]
    else if (!cmd) throw new Error('Bad path data')
    const rel = cmd === cmd.toLowerCase()
    const ox = rel ? x : 0
    const oy = rel ? y : 0
    const C = cmd.toUpperCase()
    let nextC: Pt | null = null
    let nextQ: Pt | null = null
    switch (C) {
      case 'M': {
        start(ox + num(), oy + num())
        cmd = rel ? 'l' : 'L'
        break
      }
      case 'L': {
        const p: Pt = [ox + num(), oy + num()]
        cubic([x, y], p, p)
        break
      }
      case 'H': {
        const p: Pt = [ox + num(), y]
        cubic([x, y], p, p)
        break
      }
      case 'V': {
        const p: Pt = [x, oy + num()]
        cubic([x, y], p, p)
        break
      }
      case 'C': {
        const c1: Pt = [ox + num(), oy + num()]
        const c2: Pt = [ox + num(), oy + num()]
        const p: Pt = [ox + num(), oy + num()]
        cubic(c1, c2, p)
        nextC = c2
        break
      }
      case 'S': {
        const c1: Pt = lastC ? [2 * x - lastC[0], 2 * y - lastC[1]] : [x, y]
        const c2: Pt = [ox + num(), oy + num()]
        const p: Pt = [ox + num(), oy + num()]
        cubic(c1, c2, p)
        nextC = c2
        break
      }
      case 'Q':
      case 'T': {
        const q: Pt = C === 'Q' ? [ox + num(), oy + num()] : lastQ ? [2 * x - lastQ[0], 2 * y - lastQ[1]] : [x, y]
        const p: Pt = [ox + num(), oy + num()]
        cubic([x + (2 / 3) * (q[0] - x), y + (2 / 3) * (q[1] - y)], [p[0] + (2 / 3) * (q[0] - p[0]), p[1] + (2 / 3) * (q[1] - p[1])], p)
        nextQ = q
        break
      }
      case 'A': {
        const rx = num()
        const ry = num()
        const rot = num()
        const large = flag()
        const sweep = flag()
        const p: Pt = [ox + num(), oy + num()]
        for (const [c1, c2, e] of arcToCubics(x, y, rx, ry, rot, large, sweep, p[0], p[1])) cubic(c1, c2, e)
        break
      }
      case 'Z': {
        if (cur) {
          const sp: SubPath = cur
          const n = sp.nodes
          // A last anchor on the first is the same anchor: the closing curve comes in through its handle.
          if (n.length > 1 && near(n[n.length - 1].p, n[0].p, 1e-3)) {
            n[0].i = n[n.length - 1].i
            n.pop()
          }
          sp.closed = true
          x = sx
          y = sy
          cur = null
        }
        break
      }
      default:
        throw new Error('Bad path data')
    }
    lastC = nextC
    lastQ = nextQ
    if (C === 'Z' && i < toks.length && !/^[A-Za-z]$/.test(toks[i])) throw new Error('Bad path data')
    // A drawing command after Z starts from the start point.
    if (C !== 'Z' && C !== 'M' && !cur) start(x, y)
  }
  return subs.filter((sp) => sp.nodes.length > 1)
}

// ---------------------------------------------------------------- the SVG form

const esc = (v: string): string => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

/** The markup of a vector shape. */
export function shapeSvg(s: VectorShape): string {
  const W = fmt(s.w)
  const H = fmt(s.h)
  const body = s.paths
    .map((p) => {
      const a: string[] = [`d="${pathD(p.subs)}"`, `fill="${p.fill ?? 'none'}"`]
      if (p.rule === 'evenodd') a.push('fill-rule="evenodd"')
      if (p.stroke) a.push(`stroke="${p.stroke}"`, `stroke-width="${fmt(p.width)}"`)
      for (const [k, v] of Object.entries(p.extra)) a.push(`${k}="${esc(v)}"`)
      return `<path ${a.join(' ')}/>`
    })
    .join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${body}</svg>`
}

function attrs(tag: string): Record<string, string> | null {
  const out: Record<string, string> = {}
  const re = /([:\w-]+)\s*=\s*("([^"]*)"|'([^']*)')/g
  let m: RegExpExecArray | null
  let rest = tag
  while ((m = re.exec(tag))) {
    out[m[1]] = (m[3] ?? m[4]).replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    rest = rest.replace(m[0], '')
  }
  // Anything left besides the name and the slash is not a plain attribute list.
  return /^<\s*[\w:-]+\s*\/?\s*>?$/.test(rest.replace(/\s+/g, ' ').trim()) ? out : null
}

/** The colors a fill or stroke attribute can hold here: a color word becomes #rrggbb. */
const NAMED: Record<string, string> = { black: '#000000', white: '#ffffff', red: '#ff0000', lime: '#00ff00', blue: '#0000ff', yellow: '#ffff00' }
function paint(v: string | undefined, dflt: string | null): string | null | undefined {
  if (v === undefined) return dflt
  const t = v.trim().toLowerCase()
  if (t === 'none' || t === 'transparent') return null
  if (/^#[0-9a-f]{6}$/.test(t)) return t
  if (/^#[0-9a-f]{3}$/.test(t)) return '#' + [...t.slice(1)].map((c) => c + c).join('')
  if (NAMED[t]) return NAMED[t]
  return undefined
}

const KEPT = new Set(['opacity', 'fill-opacity', 'stroke-opacity', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit', 'paint-order', 'id', 'data-name'])

/**
 * Reads a vector layer's markup back: an svg element holding only path elements with solid
 * fills and strokes and no transforms. Anything else is an ordinary logo (null).
 */
export function parseShapeSvg(text: string): VectorShape | null {
  const src = text.replace(/<\?xml[^>]*\?>/g, '').replace(/<!--[\s\S]*?-->/g, '').trim()
  const root = /^<svg\b[^>]*>/i.exec(src)
  if (!root || !/<\/svg>\s*$/i.test(src)) return null
  const ra = attrs(root[0].replace(/\/?>$/, '>'))
  if (!ra || ra.transform) return null
  const vb = (ra.viewBox ?? '').trim().split(/[\s,]+/).map(Number)
  if (vb.length !== 4 || !vb.every(Number.isFinite) || vb[2] <= 0 || vb[3] <= 0) return null
  if (vb[0] !== 0 || vb[1] !== 0) return null
  const inner = src.slice(root[0].length, src.length - '</svg>'.length).replace(/<(title|desc|metadata)\b[\s\S]*?<\/\1>/gi, '').trim()
  const paths: VectorPath[] = []
  const re = /<path\b[^>]*?\/>|<path\b[^>]*?>\s*<\/path>/gi
  let pos = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(inner))) {
    if (inner.slice(pos, m.index).trim()) return null
    pos = m.index + m[0].length
    const tag = m[0].replace(/>\s*<\/path>$/i, '/>')
    const a = attrs(tag.replace(/\/>$/, '>'))
    if (!a || !a.d) return null
    const fill = paint(a.fill, '#000000')
    const stroke = paint(a.stroke, null)
    if (fill === undefined || stroke === undefined) return null
    let subs: SubPath[]
    try {
      subs = parsePathD(a.d)
    } catch {
      return null
    }
    const extra: Record<string, string> = {}
    for (const [k, v] of Object.entries(a)) {
      if (k === 'd' || k === 'fill' || k === 'stroke' || k === 'stroke-width' || k === 'fill-rule') continue
      if (!KEPT.has(k)) return null
      extra[k] = v
    }
    const width = a['stroke-width'] !== undefined ? parseFloat(a['stroke-width']) : 1
    if (!Number.isFinite(width) || width < 0) return null
    paths.push({ subs, fill, stroke, width, rule: a['fill-rule'] === 'evenodd' ? 'evenodd' : 'nonzero', extra })
  }
  if (inner.slice(pos).trim() || !paths.length) return null
  return { w: vb[2], h: vb[3], paths }
}

/** Where on a shape a point is: an anchor, a handle or a segment, nearest first, within `tol`. */
export type ShapeHit =
  | { kind: 'anchor'; path: number; sub: number; node: number }
  | { kind: 'handle'; path: number; sub: number; node: number; which: 'i' | 'o' }
  | { kind: 'segment'; path: number; sub: number; seg: number; t: number }

/**
 * Finds what is under q. `map` takes shape units to the space q and tol are in (the screen),
 * so the hit size is the same at every zoom. Handles count only on the selected anchors.
 */
export function hitShape(s: VectorShape, q: Pt, tol: number, map: (p: Pt) => Pt, showHandles: (path: number, sub: number, node: number) => boolean): ShapeHit | null {
  const d = (a: Pt): number => {
    const m = map(a)
    return Math.hypot(m[0] - q[0], m[1] - q[1])
  }
  let best: ShapeHit | null = null
  let bd = tol
  s.paths.forEach((p, pi) =>
    p.subs.forEach((sp, si) =>
      sp.nodes.forEach((n, ni) => {
        if (showHandles(pi, si, ni)) {
          for (const w of ['i', 'o'] as const) {
            if (near(n[w], n.p)) continue
            const e = d(n[w])
            if (e <= bd) {
              bd = e
              best = { kind: 'handle', path: pi, sub: si, node: ni, which: w }
            }
          }
        }
        const e = d(n.p)
        if (e <= bd) {
          bd = e
          best = { kind: 'anchor', path: pi, sub: si, node: ni }
        }
      })
    )
  )
  if (best) return best
  s.paths.forEach((p, pi) =>
    p.subs.forEach((sp, si) => {
      for (let k = 0; k < segmentCount(sp); k++) {
        const seg = segment(sp, k).map(map) as [Pt, Pt, Pt, Pt]
        const r = nearestOnSegment(seg, q)
        if (r.d <= bd && r.t > 0.02 && r.t < 0.98) {
          bd = r.d
          best = { kind: 'segment', path: pi, sub: si, seg: k, t: r.t }
        }
      }
    })
  )
  return best
}

/** Whether a point is inside a filled path (nonzero or even-odd), by flattening its curves. */
export function insidePath(p: VectorPath, q: Pt): boolean {
  let wind = 0
  let cross = 0
  for (const sp of p.subs) {
    const pts: Pt[] = []
    for (let k = 0; k < sp.nodes.length; k++) {
      const seg = segment(sp, k % sp.nodes.length)
      if (k >= segmentCount(sp) && !sp.closed) {
        // An open path is filled as if closed with a line.
        break
      }
      for (let i = 0; i < 16; i++) pts.push(bezierAt(seg, i / 16))
    }
    if (!sp.closed) pts.push(sp.nodes[sp.nodes.length - 1].p)
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]
      const b = pts[(i + 1) % pts.length]
      if (a[1] <= q[1] !== b[1] <= q[1]) {
        const x = a[0] + ((q[1] - a[1]) / (b[1] - a[1])) * (b[0] - a[0])
        if (x > q[0]) {
          cross++
          wind += b[1] > a[1] ? 1 : -1
        }
      }
    }
  }
  return p.rule === 'evenodd' ? cross % 2 === 1 : wind !== 0
}
