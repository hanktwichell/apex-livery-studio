// The Livery Assistant's plan: the JSON a model writes, how it is described to the model, and
// how a reply is read and checked. No DOM here, so it runs in the unit tests.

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

/** How the model answers in the Livery Assistant (MCP clients call add_layers instead). */
export const REPLY_FORMAT = `Reply with one JSON object and nothing else:
{
  "summary": "one plain sentence saying what you made",
  "layers": [ ...operations, bottom layer first, top layer last ]
}`

/** The operations a plan can hold. */
export const PLAN_FORMAT = `Positions and sizes are percentages of the canvas: x and w of its width, y and h of its height, 0 to 100, from the top left corner. x and y of rect, ellipse and text are the centre.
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

export function groupNameFor(request: string): string {
  const s = request.replace(/\s+/g, ' ').trim()
  return `Assistant: ${s.length > 40 ? s.slice(0, 40) + '...' : s}`
}
