// The Claude link: a small MCP server on this computer (127.0.0.1 only) so Claude Desktop,
// Claude Code or another MCP client can make liveries in the open file on the user's own
// subscription. Off unless the user turns it on in Settings. Clients either connect over
// HTTP (Claude Code) or start the bridge script below, which passes stdio to the HTTP server
// (Claude Desktop's config file runs commands). Every request needs the token made for this
// computer, and requests from web pages are refused.

import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'http'
import { randomBytes, timingSafeEqual } from 'crypto'
import { join } from 'path'
import { mkdirSync, readFileSync, writeFileSync } from 'fs'
import type { McpLinkInfo } from '../shared/ipc'

/** Forwards a tool call to the app window and waits for its answer. */
export type ToolRunner = (name: string, args: Record<string, unknown>) => Promise<McpToolResult>

export interface McpToolResult {
  content: ({ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string })[]
  isError?: boolean
}

const SERVER_NAME = 'apex-livery-studio'
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']

let server: Server | null = null
let listeningPort = 0
let lastError: string | null = null
let token = ''
let folder = ''

/** The tools, with JSON Schemas. The plan format is described by the app (aiLivery.ts) at runtime. */
function tools(planFormat: string): unknown[] {
  return [
    {
      name: 'get_canvas',
      description:
        'Describes the file open in Apex Livery Studio: size, template, game, the car parts with their boxes on the flat template (when a 3D model is loaded), number and sponsor zones, the top-level layers and the fonts. Call this before add_layers.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false }
    },
    {
      name: 'add_layers',
      description: `Adds layers to the open file as one new group (one undo step). The layers are normal editable layers: shapes are vector layers, text and race numbers are type layers.\n\nThe argument "layers" is a list of operations, bottom layer first:\n${planFormat}`,
      inputSchema: {
        type: 'object',
        properties: {
          layers: { type: 'array', items: { type: 'object' }, description: 'Operations, bottom first.' },
          group: { type: 'string', description: 'Name of the new group.' },
          summary: { type: 'string', description: 'One sentence on what was made.' }
        },
        required: ['layers']
      }
    },
    {
      name: 'view_livery',
      description:
        'Returns pictures of the current livery: the flat template, and the car in 3D from the front three-quarter, rear three-quarter and left side when a model is loaded. Use it to check your work.',
      inputSchema: {
        type: 'object',
        properties: { car: { type: 'boolean', description: 'Include the 3D views (default true).' } },
        additionalProperties: false
      }
    },
    {
      name: 'brand_colors',
      description: "Looks up brands in the app's list of brand colours (manufacturers, sponsors, series), each colour with its source.",
      inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'], additionalProperties: false }
    },
    {
      name: 'undo',
      description: 'Undoes the last step in the open file, for example the last add_layers.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false }
    }
  ]
}

function loadToken(userData: string): void {
  folder = join(userData, 'claude-link')
  mkdirSync(folder, { recursive: true })
  const f = join(folder, 'token')
  try {
    token = readFileSync(f, 'utf8').trim()
  } catch {
    token = ''
  }
  if (token.length < 32) {
    token = randomBytes(24).toString('hex')
    writeFileSync(f, token, { mode: 0o600 })
  }
}

/** A new token: clients set up with the old one stop working until they get the new one. */
export function resetMcpToken(): void {
  if (!folder) return
  token = randomBytes(24).toString('hex')
  writeFileSync(join(folder, 'token'), token, { mode: 0o600 })
}

const BRIDGE = `// Apex Livery Studio: Claude link bridge. Started by an MCP client (such as Claude Desktop);
// passes its messages to the app's link on 127.0.0.1. Written by the app; safe to delete.
const http = require('http')
const readline = require('readline')
const port = Number(process.env.APEX_LINK_PORT || 39798)
const token = process.env.APEX_LINK_TOKEN || ''
const out = (msg) => process.stdout.write(JSON.stringify(msg) + '\\n')
let queue = Promise.resolve()
function send(line) {
  return new Promise((resolve) => {
    let id = null
    try { id = JSON.parse(line).id ?? null } catch (e) { return resolve() }
    const fail = (text) => { if (id !== null) out({ jsonrpc: '2.0', id, error: { code: -32000, message: text } }); resolve() }
    const req = http.request({ host: '127.0.0.1', port, path: '/mcp', method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: 'Bearer ' + token } }, (res) => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (c) => (body += c))
      res.on('end', () => {
        if (res.statusCode === 401) return fail('Apex Livery Studio refused the link token. Copy the setup again from the app (Settings, Livery Assistant).')
        if (body.trim()) { try { out(JSON.parse(body)) } catch (e) { fail('Unreadable answer from Apex Livery Studio.') } }
        resolve()
      })
    })
    req.on('error', () => fail('Apex Livery Studio is not running, or its Claude link is off. Open the app and turn the link on in Settings > Livery Assistant.'))
    req.setTimeout(300000, () => { req.destroy(); fail('Apex Livery Studio took too long to answer.') })
    req.end(line)
  })
}
readline.createInterface({ input: process.stdin }).on('line', (line) => { if (line.trim()) queue = queue.then(() => send(line)) })
`

function bridgePath(): string {
  const p = join(folder, 'apex-livery-bridge.cjs')
  try {
    if (readFileSync(p, 'utf8') === BRIDGE) return p
  } catch {
    // not written yet
  }
  writeFileSync(p, BRIDGE)
  return p
}

function authorised(req: IncomingMessage): boolean {
  const h = req.headers.authorization ?? ''
  const got = Buffer.from(h.replace(/^Bearer\s+/i, '').trim())
  const want = Buffer.from(token)
  return got.length === want.length && timingSafeEqual(got, want)
}

/** Requests from web pages carry an Origin; only local ones are allowed (DNS rebinding). */
function originOk(req: IncomingMessage): boolean {
  const o = req.headers.origin
  if (!o || o === 'null') return true
  try {
    const u = new URL(o)
    return u.hostname === '127.0.0.1' || u.hostname === 'localhost'
  } catch {
    return false
  }
}

function json(res: ServerResponse, status: number, body: unknown): void {
  const s = JSON.stringify(body)
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(s) })
  res.end(s)
}

async function readBody(req: IncomingMessage): Promise<string> {
  let s = ''
  for await (const c of req) {
    s += c
    if (s.length > 8_000_000) throw new Error('too large')
  }
  return s
}

interface RpcMessage {
  jsonrpc?: string
  id?: string | number | null
  method?: string
  params?: Record<string, unknown>
}

async function handleRpc(msg: RpcMessage, run: ToolRunner, planFormat: () => Promise<string>, appVersion: string): Promise<unknown | null> {
  const id = msg.id ?? null
  const ok = (result: unknown): unknown => ({ jsonrpc: '2.0', id, result })
  const err = (code: number, message: string): unknown => ({ jsonrpc: '2.0', id, error: { code, message } })
  if (!msg.method) return id === null ? null : err(-32600, 'Invalid request')
  // Notifications get no answer.
  if (msg.id === undefined || msg.id === null) return null
  switch (msg.method) {
    case 'initialize': {
      const asked = String(msg.params?.protocolVersion ?? '')
      return ok({
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: SERVER_NAME, title: 'Apex Livery Studio', version: appVersion },
        instructions:
          'Apex Livery Studio is a livery editor for Le Mans Ultimate and iRacing. Call get_canvas first, then add_layers with a plan, then view_livery to check the result. Everything you add is a normal layer the user can edit or undo.'
      })
    }
    case 'ping':
      return ok({})
    case 'tools/list':
      return ok({ tools: tools(await planFormat()) })
    case 'tools/call': {
      const name = String(msg.params?.name ?? '')
      const args = (msg.params?.arguments ?? {}) as Record<string, unknown>
      if (!tools('').some((t) => (t as { name: string }).name === name)) return err(-32602, `Unknown tool: ${name}`)
      try {
        return ok(await run(name, args))
      } catch (e) {
        return ok({ content: [{ type: 'text', text: String((e as Error)?.message ?? e) }], isError: true })
      }
    }
    default:
      return err(-32601, `Method not found: ${msg.method}`)
  }
}

export function startMcp(o: { userData: string; port: number; appVersion: string; run: ToolRunner; planFormat: () => Promise<string>; onStatus?: () => void }): void {
  stopMcp()
  if (!token) loadToken(o.userData)
  lastError = null
  const srv = createServer(async (req, res) => {
    try {
      const path = (req.url ?? '').split('?')[0]
      if (path !== '/mcp') return json(res, 404, { error: 'not found' })
      if (!originOk(req)) return json(res, 403, { error: 'forbidden' })
      if (!authorised(req)) return json(res, 401, { jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Wrong or missing link token.' } })
      if (req.method === 'DELETE') return void res.writeHead(200).end()
      if (req.method !== 'POST') return void res.writeHead(405, { allow: 'POST, DELETE' }).end()
      let body: unknown
      try {
        body = JSON.parse(await readBody(req))
      } catch {
        return json(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })
      }
      const list = Array.isArray(body) ? (body as RpcMessage[]) : [body as RpcMessage]
      const answers = (await Promise.all(list.map((m) => handleRpc(m, o.run, o.planFormat, o.appVersion)))).filter((a) => a !== null)
      if (!answers.length) return void res.writeHead(202).end()
      json(res, 200, Array.isArray(body) ? answers : answers[0])
    } catch (e) {
      if (!res.headersSent) json(res, 500, { error: String((e as Error)?.message ?? e) })
    }
  })
  srv.on('error', (e: NodeJS.ErrnoException) => {
    lastError = e.code === 'EADDRINUSE' ? `Port ${o.port} is in use. Pick another in Settings.` : String(e.message)
    listeningPort = 0
    o.onStatus?.()
  })
  srv.listen(o.port, '127.0.0.1', () => {
    listeningPort = o.port
    o.onStatus?.()
  })
  server = srv
}

export function stopMcp(): void {
  server?.close()
  server = null
  listeningPort = 0
}

/** What the setup pop-up shows: where the link listens and what to paste into each client. */
export function mcpLinkInfo(userData: string, port: number, enabled: boolean, execPath: string, portable: boolean): McpLinkInfo {
  if (!token) loadToken(userData)
  const url = `http://127.0.0.1:${port}/mcp`
  const bridge = bridgePath()
  const desktop = {
    mcpServers: {
      [SERVER_NAME]: {
        command: execPath,
        args: [bridge],
        env: { ELECTRON_RUN_AS_NODE: '1', APEX_LINK_PORT: String(port), APEX_LINK_TOKEN: token }
      }
    }
  }
  const q = (s: string): string => (/[\s"']/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s)
  return {
    enabled,
    listening: listeningPort === port && !!server,
    error: lastError,
    port,
    url,
    token,
    portable,
    claudeDesktopConfig: JSON.stringify(desktop, null, 2),
    claudeCodeCommand: `claude mcp add --scope user --transport http ${SERVER_NAME} ${url} --header ${q(`Authorization: Bearer ${token}`)}`,
    genericHttpConfig: JSON.stringify({ mcpServers: { [SERVER_NAME]: { type: 'http', url, headers: { Authorization: `Bearer ${token}` } } } }, null, 2),
    stdioCommand: `${q(execPath)} ${q(bridge)}`,
    stdioEnv: `ELECTRON_RUN_AS_NODE=1 APEX_LINK_PORT=${port} APEX_LINK_TOKEN=${token}`
  }
}
