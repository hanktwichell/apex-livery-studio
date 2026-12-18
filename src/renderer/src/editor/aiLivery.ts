// The Livery Assistant: a description in plain words becomes normal, editable layers. A model
// (the user's choice in Settings, or Claude through the app's MCP link) writes a plan in JSON;
// this file describes the canvas to it and turns the plan into layers. Shapes become vector
// layers (SVG sources, so moving, scaling and turning them stays lossless), text and numbers
// become type layers, and anything aimed at car parts gets a layer mask cut to those parts.

import { createCanvas, ctx2d, makeFill, makeGroup, makePixelLayer } from '../doc/document'
import type { Layer, PixelLayer, TextData } from '../doc/types'
import type { Editor } from './Editor'
import { svgSource } from './layerSource'
import { alphaBounds, renderInto } from './transform'
import { FONTS, renderText } from './text'
import { numberData } from './numbers'
import { parseColor } from './pixels'
import { BRANDS } from './brandColorData'
import { drawSurfaces, partLabel, type CarParts } from '../three/carParts'

// ---------------------------------------------------------------- the plan

/** Positions and sizes are percentages of the canvas: x of its width, y of its height. */
export type PlanOp =
  | { type: 'base'; color: string; parts?: string[]; name?: string; opacity?: number }
  | { type: 'rect'; x: number; y: number; w: number; h: number; color: string; rotation?: number; radius?: number; parts?: string[]; name?: string; opacity?: number }
  | { type: 'ellipse'; x: number; y: number; w: number; h: number; color: string; rotation?: number; parts?: string[]; name?: string; opacity?: number }
  | { type: 'polygon'; points: [number, number][]; color: string; parts?: string[]; name?: string; opacity?: number }
  | { type: 'stripe'; from: [number, number]; to: [number, number]; width: number; color: string; parts?: string[]; name?: string; opacity?: number }
  | { type: 'text'; text: string; x: number; y: number; height: number; color: string; font?: string; bold?: boolean; italic?: boolean; outline?: { color: string; width?: number }; parts?: string[]; name?: string; opacity?: number }
  | { type: 'number'; text: string; color: string; outline?: string; x?: number; y?: number; height?: number; zones?: boolean; name?: string }

export interface LiveryPlan {
  summary?: string
  layers: PlanOp[]
}

const OP_TYPES = ['base', 'rect', 'ellipse', 'polygon', 'stripe', 'text', 'number']

export const PLAN_FORMAT = `Reply with one JSON object and nothing else:
{
  "summary": "one plain sentence saying what you made",
  "layers": [ ...operations, bottom layer first, top layer last ]
}
Positions and sizes are percentages of the canvas: x and w of its width, y and h of its height, 0 to 100, from the top left corner. x and y of rect, ellipse and text are the centre.
Operations:
{"type":"base","color":"#RRGGBB","parts":[optional part keys]}  a solid colour over the whole livery, or only over the listed parts
{"type":"rect","x":50,"y":50,"w":20,"h":5,"color":"#RRGGBB","rotation":0,"radius":0,"parts":[optional]}  rotation in degrees, clockwise
{"type":"ellipse","x":50,"y":50,"w":10,"h":10,"color":"#RRGGBB","rotation":0,"parts":[optional]}
{"type":"polygon","points":[[x,y],[x,y],[x,y]],"color":"#RRGGBB","parts":[optional]}
{"type":"stripe","from":[x,y],"to":[x,y],"width":3,"color":"#RRGGBB","parts":[optional]}  a straight band; width is a percentage of the canvas height
{"type":"text","text":"SPONSOR","x":50,"y":50,"height":4,"color":"#RRGGBB","font":"Arial Black","bold":false,"italic":false,"outline":{"color":"#RRGGBB","width":4}}  height is the letter height as a percentage of the canvas height; outline width in pixels
{"type":"number","text":"27","color":"#RRGGBB","outline":"#RRGGBB","zones":true}  a race number; with "zones":true one goes into every number zone, otherwise give x, y and height
Every operation can also have "name" (the layer's name) and "opacity" (0 to 1).
"parts" cuts the layer to those car parts, so a colour can't spill onto the parts next to them. Use the part keys listed in the canvas description, and only when it lists them.
Colours are hex. Sponsor and brand names go in as text in the brand's colours; you can't draw logos.`

const SYSTEM = `You design racing car liveries in Apex Livery Studio, a livery editor. The user describes a livery or a change in plain words. You turn it into layers on the livery's flat template (the car's paint laid out flat, the way the game reads it), using the canvas description you are given.

Work from the part boxes when the canvas description has them: a part's box is where its paint sits on the flat template, so a "side stripe" goes across the door, quarter panel and side boxes of each side, and a number "on the doors" goes in the door boxes (or the number zones). The two sides of the car are usually laid out separately, often mirrored; put side designs on both unless the user says one side. Without part boxes, lay the design out over the template's main areas and keep it simple.

Keep layers few and purposeful: a base colour, the main shapes, then text and numbers on top. Use the brand colours you are given when the user names those brands. Keep text inside the canvas.

${PLAN_FORMAT}`

export function assistantSystemPrompt(): string {
  return SYSTEM
}

// ---------------------------------------------------------------- the canvas, described

interface PartBox {
  key: string
  label: string
  box: [number, number, number, number]
}

const pct = (v: number, of: number): number => Math.round((v / of) * 1000) / 10

/** Each car part's bounding box on the template, in percent of the canvas. */
function partBoxes(editor: Editor, parts: CarParts): PartBox[] {
  const doc = editor.doc
  const surf = editor.decalSurface()
  if (!doc || !surf) return []
  const boxes = new Map<string, [number, number, number, number]>()
  const uv = surf.uv
  for (const sf of parts.surfaces) {
    if (sf.part === 'other') continue
    let b = boxes.get(sf.part)
    for (const t of sf.tris) {
      const o = t * 6
      for (let k = 0; k < 6; k += 2) {
        const x = uv[o + k]
        const y = uv[o + k + 1]
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue
        if (!b) b = [x, y, x, y]
        else {
          if (x < b[0]) b[0] = x
          if (y < b[1]) b[1] = y
          if (x > b[2]) b[2] = x
          if (y > b[3]) b[3] = y
        }
      }
    }
    if (b) boxes.set(sf.part, b)
  }
  return [...boxes.entries()]
    .map(([key, b]) => {
      const x0 = Math.max(0, b[0])
      const y0 = Math.max(0, b[1])
      const x1 = Math.min(doc.width, b[2])
      const y1 = Math.min(doc.height, b[3])
      return { key, label: partLabel(key, parts.style), box: [pct(x0, doc.width), pct(y0, doc.height), pct(x1 - x0, doc.width), pct(y1 - y0, doc.height)] as [number, number, number, number] }
    })
    .filter((p) => p.box[2] > 0.2 && p.box[3] > 0.2)
}

/** Brands whose names appear in the text, with their colours. */
export function brandsIn(text: string): { name: string; colors: { name: string; hex: string }[] }[] {
  const t = ` ${text.toLowerCase()} `
  const out: { name: string; colors: { name: string; hex: string }[] }[] = []
  for (const b of BRANDS) {
    const n = b.name.toLowerCase()
    if (n.length < 2) continue
    const re = new RegExp(`[^a-z0-9]${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^a-z0-9]`)
    if (re.test(t)) out.push({ name: b.name, colors: b.colors.map((c) => ({ name: c.name, hex: c.hex })) })
  }
  return out.slice(0, 12)
}

/** What the model needs to know about the open file, as plain JSON. */
export async function describeCanvas(editor: Editor, request = ''): Promise<Record<string, unknown> | null> {
  const doc = editor.doc
  if (!doc) return null
  if (editor.model && !editor.hasCarParts) await editor.prepareCarParts()
  const parts = editor.model ? editor.carParts() : null
  const boxes = parts ? partBoxes(editor, parts) : []
  const layers: string[] = []
  for (const l of doc.root.children) layers.push(`${l.name} (${l.kind}${l.visible ? '' : ', hidden'})`)
  return {
    file: doc.name,
    template: doc.templateName ?? null,
    game: doc.game,
    width: doc.width,
    height: doc.height,
    bodyStyle: parts?.style ?? null,
    parts: boxes.length
      ? boxes.map((p) => ({ key: p.key, name: p.label, box: { x: p.box[0], y: p.box[1], w: p.box[2], h: p.box[3] } }))
      : 'No 3D model is loaded, so the car parts are unknown.',
    zones: editor.zones.map((z) => ({ name: z.name, kind: z.kind, box: { x: pct(z.x, doc.width), y: pct(z.y, doc.height), w: pct(z.w, doc.width), h: pct(z.h, doc.height) } })),
    topLevelLayers: layers.reverse(),
    fonts: FONTS.slice(0, 24),
    brandColors: request ? brandsIn(request) : []
  }
}

// ---------------------------------------------------------------- reading a reply

/** The JSON object in a model's reply, which may come with prose, code fences or a reasoning block. */
export function parsePlan(text: string): LiveryPlan {
  let s = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim()
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fence) s = fence[1].trim()
  const start = s.indexOf('{')
  const end = s.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error("The model's answer had no layers in it.")
  let obj: unknown
  try {
    obj = JSON.parse(s.slice(start, end + 1))
  } catch {
    throw new Error("The model's answer wasn't valid JSON. Try again, or try another model.")
  }
  return checkPlan(obj)
}

function num(v: unknown, d: number): number {
  const n = typeof v === 'string' ? parseFloat(v) : (v as number)
  return typeof n === 'number' && Number.isFinite(n) ? n : d
}

function point(v: unknown): [number, number] | null {
  return Array.isArray(v) && v.length >= 2 ? [num(v[0], NaN), num(v[1], NaN)].every(Number.isFinite) ? [num(v[0], 0), num(v[1], 0)] : null : null
}

/** Keeps the operations this app can make, with numbers where numbers belong. */
export function checkPlan(obj: unknown): LiveryPlan {
  const o = (obj ?? {}) as { summary?: unknown; layers?: unknown; operations?: unknown }
  const raw = Array.isArray(o.layers) ? o.layers : Array.isArray(o.operations) ? o.operations : Array.isArray(obj) ? (obj as unknown[]) : null
  if (!raw) throw new Error("The model's answer had no layers in it.")
  const layers: PlanOp[] = []
  for (const r of raw.slice(0, 80)) {
    const op = r as Record<string, unknown>
    if (!op || typeof op !== 'object' || !OP_TYPES.includes(String(op.type))) continue
    const color = typeof op.color === 'string' ? op.color : '#ffffff'
    const parts = Array.isArray(op.parts) ? op.parts.map(String) : undefined
    const name = typeof op.name === 'string' ? op.name.slice(0, 60) : undefined
    const opacity = op.opacity === undefined ? undefined : Math.min(1, Math.max(0, num(op.opacity, 1)))
    const common = { color, parts, name, opacity }
    switch (op.type) {
      case 'base':
        layers.push({ type: 'base', ...common })
        break
      case 'rect':
      case 'ellipse':
        layers.push({ type: op.type, ...common, x: num(op.x, 50), y: num(op.y, 50), w: num(op.w, 10), h: num(op.h, 10), rotation: num(op.rotation, 0), radius: num(op.radius, 0) } as PlanOp)
        break
      case 'polygon': {
        const pts = Array.isArray(op.points) ? op.points.map(point).filter((p): p is [number, number] => !!p) : []
        if (pts.length >= 3) layers.push({ type: 'polygon', ...common, points: pts })
        break
      }
      case 'stripe': {
        const a = point(op.from)
        const b = point(op.to)
        if (a && b) layers.push({ type: 'stripe', ...common, from: a, to: b, width: num(op.width, 3) })
        break
      }
      case 'text':
        if (typeof op.text === 'string' && op.text.trim()) {
          const ol = op.outline as { color?: unknown; width?: unknown } | undefined
          layers.push({
            type: 'text',
            ...common,
            text: op.text.slice(0, 200),
            x: num(op.x, 50),
            y: num(op.y, 50),
            height: num(op.height, 4),
            font: typeof op.font === 'string' ? op.font : undefined,
            bold: !!op.bold,
            italic: !!op.italic,
            outline: ol && typeof ol.color === 'string' ? { color: ol.color, width: num(ol.width, 4) } : undefined
          })
        }
        break
      case 'number':
        layers.push({
          type: 'number',
          name,
          text: String(op.text ?? op.number ?? '00').slice(0, 6),
          color,
          outline: typeof op.outline === 'string' ? op.outline : undefined,
          x: op.x === undefined ? undefined : num(op.x, 50),
          y: op.y === undefined ? undefined : num(op.y, 50),
          height: op.height === undefined ? undefined : num(op.height, 10),
          zones: !!op.zones
        })
        break
    }
  }
  if (!layers.length) throw new Error("The model's answer had no layers this app can make.")
  return { summary: typeof o.summary === 'string' ? o.summary.slice(0, 400) : undefined, layers }
}

// ---------------------------------------------------------------- building layers

function hex(c: string, fallback = '#ffffff'): string {
  try {
    const [r, g, b] = parseColor(c)
    if ([r, g, b].some((v) => !Number.isFinite(v))) return fallback
    return '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')
  } catch {
    return fallback
  }
}

/** A vector layer from SVG markup w x h px, centred on (cx, cy) and turned by rot degrees. */
async function vectorLayer(name: string, body: string, w: number, h: number, cx: number, cy: number, rot: number, editor: Editor): Promise<PixelLayer> {
  const W = Math.max(1, Math.round(w))
  const H = Math.max(1, Math.round(h))
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${body}</svg>`
  const src = await svgSource(svg, `${name}.svg`, { tx: cx, ty: cy, sx: 1, sy: 1, rot, skew: 0 })
  const layer = makePixelLayer(name, createCanvas(1, 1))
  renderInto(layer, src, editor.doc!)
  return layer
}

/** A layer mask that shows the layer only on the given parts. */
function partsMask(editor: Editor, keys: string[] | undefined): Layer['mask'] | undefined {
  const doc = editor.doc
  if (!doc || !keys?.length) return undefined
  const parts = editor.carParts()
  const surf = editor.decalSurface()
  if (!parts || !surf) return undefined
  const want = new Set<string>()
  for (const k of keys) {
    want.add(k)
    // "door" means both doors.
    if (!k.includes(':')) {
      want.add(`${k}:left`)
      want.add(`${k}:right`)
    }
  }
  const list = parts.surfaces.filter((s) => want.has(s.part))
  if (!list.length) return undefined
  const pad = Math.max(1, Math.round(doc.width / 2048))
  return { canvas: drawSurfaces(surf, list, doc.width, doc.height, pad), x: 0, y: 0, defaultColor: 0, disabled: false }
}

function typeLayer(name: string, t: TextData, cx: number, cy: number): PixelLayer {
  const c = renderText(t)
  const ink = alphaBounds(c)
  const mx = ink ? ink.x + ink.w / 2 : c.width / 2
  const my = ink ? ink.y + ink.h / 2 : c.height / 2
  const layer = makePixelLayer(name, c, Math.round(cx - mx), Math.round(cy - my))
  layer.textData = t
  return layer
}

/** Font size for letters `h` px tall: capitals are about 0.72 of the size in most fonts. */
const sizeFor = (h: number): number => Math.max(6, Math.round(h / 0.72))

function numberLayers(editor: Editor, op: Extract<PlanOp, { type: 'number' }>): PixelLayer[] {
  const doc = editor.doc!
  const s = editor.settings
  const fg = hex(op.color)
  const bg = hex(op.outline ?? '', fg === '#ffffff' ? '#000000' : '#ffffff')
  const make = (size: number): TextData => numberData(s.numberStyle, s.numberFont, size, fg, bg, op.text)
  const zones = editor.zones.filter((z) => z.kind === 'number')
  const out: PixelLayer[] = []
  if (op.zones && zones.length) {
    for (const z of zones) {
      const probe = alphaBounds(renderText(make(200)))
      let size = 200
      if (probe) size = Math.max(4, Math.round(200 * Math.min((z.w * 0.9) / probe.w, (z.h * 0.9) / probe.h)))
      out.push(typeLayer(op.name ?? `#${op.text}`, make(size), z.x + z.w / 2, z.y + z.h / 2))
    }
    return out
  }
  const h = ((op.height ?? 12) / 100) * doc.height
  out.push(typeLayer(op.name ?? `#${op.text}`, make(sizeFor(h)), ((op.x ?? 50) / 100) * doc.width, ((op.y ?? 50) / 100) * doc.height))
  return out
}

/** The plan's layers, bottom first. */
export async function buildLayers(editor: Editor, plan: LiveryPlan): Promise<Layer[]> {
  const doc = editor.doc
  if (!doc) return []
  const W = doc.width
  const H = doc.height
  const X = (v: number): number => (v / 100) * W
  const Y = (v: number): number => (v / 100) * H
  const out: Layer[] = []
  let n = 0
  for (const op of plan.layers) {
    n++
    if (op.type === 'number') {
      out.push(...numberLayers(editor, op))
      continue
    }
    let layer: Layer | null = null
    const color = hex(op.color)
    switch (op.type) {
      case 'base': {
        const [r, g, b] = parseColor(color)
        layer = makeFill(op.name ?? 'Base Colour', r, g, b)
        break
      }
      case 'rect': {
        const w = X(op.w)
        const h = Y(op.h)
        const rr = Math.max(0, Math.min(Y(op.radius ?? 0), w / 2, h / 2))
        layer = await vectorLayer(op.name ?? `Rectangle ${n}`, `<rect x="0" y="0" width="${Math.round(w)}" height="${Math.round(h)}" rx="${rr}" fill="${color}"/>`, w, h, X(op.x), Y(op.y), op.rotation ?? 0, editor)
        break
      }
      case 'ellipse': {
        const w = Math.round(X(op.w))
        const h = Math.round(Y(op.h))
        layer = await vectorLayer(op.name ?? `Ellipse ${n}`, `<ellipse cx="${w / 2}" cy="${h / 2}" rx="${w / 2}" ry="${h / 2}" fill="${color}"/>`, w, h, X(op.x), Y(op.y), op.rotation ?? 0, editor)
        break
      }
      case 'polygon': {
        const pts = op.points.map(([x, y]) => [X(x), Y(y)])
        const x0 = Math.floor(Math.min(...pts.map((p) => p[0])))
        const y0 = Math.floor(Math.min(...pts.map((p) => p[1])))
        const x1 = Math.ceil(Math.max(...pts.map((p) => p[0])))
        const y1 = Math.ceil(Math.max(...pts.map((p) => p[1])))
        const d = pts.map((p) => `${(p[0] - x0).toFixed(1)},${(p[1] - y0).toFixed(1)}`).join(' ')
        layer = await vectorLayer(op.name ?? `Shape ${n}`, `<polygon points="${d}" fill="${color}"/>`, x1 - x0, y1 - y0, (x0 + x1) / 2, (y0 + y1) / 2, 0, editor)
        break
      }
      case 'stripe': {
        const ax = X(op.from[0])
        const ay = Y(op.from[1])
        const bx = X(op.to[0])
        const by = Y(op.to[1])
        const len = Math.hypot(bx - ax, by - ay)
        const w = Math.max(1, Y(op.width))
        if (len < 1) break
        const rot = (Math.atan2(by - ay, bx - ax) * 180) / Math.PI
        layer = await vectorLayer(op.name ?? `Stripe ${n}`, `<rect x="0" y="0" width="${Math.round(len)}" height="${Math.round(w)}" fill="${color}"/>`, len, w, (ax + bx) / 2, (ay + by) / 2, rot, editor)
        break
      }
      case 'text': {
        const font = op.font && FONTS.includes(op.font) ? op.font : 'Arial Black'
        const t: TextData = {
          text: op.text,
          font,
          size: sizeFor(Y(op.height)),
          bold: !!op.bold,
          italic: !!op.italic,
          color,
          align: 'center',
          letterSpacing: 0
        }
        if (op.outline) t.outlines = [{ color: hex(op.outline.color, '#000000'), width: Math.max(1, Math.round(op.outline.width ?? 4)) }]
        layer = typeLayer(op.name ?? op.text.slice(0, 40), t, X(op.x), Y(op.y))
        break
      }
    }
    if (!layer) continue
    if (op.opacity !== undefined) layer.opacity = op.opacity
    const mask = partsMask(editor, op.parts)
    if (mask) layer.mask = mask
    out.push(layer)
  }
  return out
}

/** Builds the plan and adds it to the file as one group (one undo step). Returns the layer count. */
export async function applyPlan(editor: Editor, plan: LiveryPlan, groupName: string): Promise<number> {
  const layers = await buildLayers(editor, plan)
  if (!layers.length) return 0
  editor.addLayerGroup(groupName, layers)
  return layers.length
}

export function groupNameFor(request: string): string {
  const s = request.replace(/\s+/g, ' ').trim()
  return `Assistant: ${s.length > 40 ? s.slice(0, 40) + '...' : s}`
}

/** The livery as a PNG no larger than `max` px, for an MCP client to look at. */
export function liveryPng(editor: Editor, max = 1024): string | null {
  const doc = editor.doc
  if (!doc) return null
  const k = Math.min(1, max / Math.max(doc.width, doc.height))
  const c = createCanvas(Math.max(1, Math.round(doc.width * k)), Math.max(1, Math.round(doc.height * k)))
  const g = ctx2d(c)
  g.imageSmoothingQuality = 'high'
  g.drawImage(editor.liveryCanvas, 0, 0, c.width, c.height)
  return c.toDataURL('image/png').split(',')[1] ?? null
}

/** The car in 3D from a few angles, as PNGs; empty with no model. */
export function carPngs(editor: Editor, views: ('front34' | 'rear34' | 'left' | 'right' | 'top')[], size = 768): string[] {
  const shots = editor.renderCarWith({ livery: editor.liveryCanvas, region: editor.regionCanvas }, views, size, Math.round(size * 0.6))
  return shots.map((c) => c.toDataURL('image/png').split(',')[1] ?? '').filter(Boolean)
}

// ---------------------------------------------------------------- the Claude link (MCP tools)

type ToolResult = { content: ({ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string })[]; isError?: boolean }

const text = (t: string, isError = false): ToolResult => ({ content: [{ type: 'text', text: t }], isError })

/** Runs a tool an MCP client called (see src/main/mcp.ts). */
export async function runLinkTool(editor: Editor, name: string, args: Record<string, unknown>): Promise<ToolResult> {
  if (name === '_plan_format') return text(PLAN_FORMAT)
  if (name === 'brand_colors') {
    const q = String(args.query ?? '').toLowerCase()
    const hits = BRANDS.filter((b) => b.name.toLowerCase().includes(q)).slice(0, 15)
    return text(JSON.stringify(hits.map((b) => ({ name: b.name, category: b.category, colors: b.colors.map((c) => ({ name: c.name, hex: c.hex })), source: b.source })), null, 1))
  }
  if (!editor.doc) return text('No file is open in Apex Livery Studio. Ask the user to open a template first.', true)
  switch (name) {
    case 'get_canvas':
      return text(JSON.stringify(await describeCanvas(editor), null, 1))
    case 'add_layers': {
      let plan: LiveryPlan
      try {
        plan = checkPlan({ layers: args.layers, summary: args.summary })
      } catch (e) {
        return text(String((e as Error).message), true)
      }
      const group = typeof args.group === 'string' && args.group.trim() ? `Assistant: ${args.group.trim().slice(0, 50)}` : groupNameFor(plan.summary ?? 'layers')
      const count = await applyPlan(editor, plan, group)
      if (plan.summary) editor.toast(plan.summary, 'ok', 5000)
      return text(`Added ${count} layer${count === 1 ? '' : 's'} in the group "${group}". The user can edit them, or call undo to take them out.`)
    }
    case 'view_livery': {
      // Let the composite catch up with the last change before taking pictures.
      await new Promise((r) => setTimeout(r, 150))
      const out: ToolResult = { content: [] }
      const flat = liveryPng(editor)
      if (flat) out.content.push({ type: 'text', text: 'The flat template:' }, { type: 'image', data: flat, mimeType: 'image/png' })
      if (args.car !== false) {
        const shots = carPngs(editor, ['front34', 'rear34', 'left'])
        if (shots.length) {
          out.content.push({ type: 'text', text: 'The car: front three-quarter, rear three-quarter, left side.' })
          for (const s of shots) out.content.push({ type: 'image', data: s, mimeType: 'image/png' })
        } else out.content.push({ type: 'text', text: 'No 3D model is loaded, so there are no car views.' })
      }
      return out
    }
    case 'undo':
      editor.undo()
      return text('Undone.')
  }
  return text(`Unknown tool: ${name}`, true)
}
