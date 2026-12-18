// The Livery Assistant's connection to an AI model. Off unless the user turns it on in Settings;
// while it is off nothing here touches the network. Keys are the user's own, typed into
// Settings and kept on this computer, encrypted with the system keychain where there is one
// (Electron's safeStorage). No key ships with the app.

import { join } from 'path'
import { readFileSync, writeFileSync } from 'fs'
import { safeStorage } from 'electron'
import { AI_PROVIDERS, aiProvider, type AiChatRequest, type AiChatResult, type AiKeyStatus, type AiProviderId, type AppSettings } from '../shared/ipc'

let keyFile = ''
let keys: Record<string, string> = {}

/** Reads the stored keys (encrypted strings) from userData. */
export function loadAiKeys(userData: string): void {
  keyFile = join(userData, 'ai-keys.json')
  try {
    keys = JSON.parse(readFileSync(keyFile, 'utf8'))
  } catch {
    keys = {}
  }
}

function writeKeys(): void {
  if (!keyFile) return
  try {
    writeFileSync(keyFile, JSON.stringify(keys, null, 2), { mode: 0o600 })
  } catch (err) {
    console.error('Could not save AI keys', err)
  }
}

function keyFor(id: AiProviderId): string {
  const v = keys[id]
  if (!v) return ''
  try {
    if (v.startsWith('enc:')) return safeStorage.decryptString(Buffer.from(v.slice(4), 'base64'))
    if (v.startsWith('raw:')) return Buffer.from(v.slice(4), 'base64').toString('utf8')
  } catch {
    // A key encrypted on another computer or user account can't be read here.
  }
  return ''
}

export function setAiKey(id: AiProviderId, key: string): AiKeyStatus {
  const k = key.trim()
  if (!k) delete keys[id]
  else if (safeStorage.isEncryptionAvailable()) keys[id] = 'enc:' + safeStorage.encryptString(k).toString('base64')
  else keys[id] = 'raw:' + Buffer.from(k, 'utf8').toString('base64')
  writeKeys()
  return aiKeyStatus()
}

/** Which providers have a key, and whether keys are encrypted. Never the keys themselves. */
export function aiKeyStatus(): AiKeyStatus {
  const has: Partial<Record<AiProviderId, boolean>> = {}
  for (const p of AI_PROVIDERS) has[p.id] = !!keyFor(p.id)
  return { has, encrypted: safeStorage.isEncryptionAvailable() }
}

interface Target {
  id: AiProviderId
  base: string
  model: string
  key: string
}

function target(s: AppSettings, override?: { provider?: AiProviderId; model?: string; baseUrl?: string }): Target {
  const id = override?.provider ?? s.aiProvider ?? 'ollama'
  const p = aiProvider(id)
  const base = (override?.baseUrl ?? s.aiBaseUrls?.[id] ?? p.baseUrl).trim().replace(/\/+$/, '')
  const model = (override?.model ?? s.aiModels?.[id] ?? p.model).trim()
  return { id, base, model, key: keyFor(id) }
}

function check(t: Target): string | null {
  const p = aiProvider(t.id)
  if (!t.base) return 'Enter the server address in Settings > Livery Assistant.'
  if (!/^https?:\/\//i.test(t.base)) return 'The server address has to start with http:// or https://.'
  if (p.needsKey && !t.key) return `Enter your ${p.label} API key in Settings > Livery Assistant.`
  return null
}

async function request(url: string, init: RequestInit, ms: number): Promise<Response> {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), ms)
  try {
    return await fetch(url, { ...init, signal: ctl.signal })
  } finally {
    clearTimeout(timer)
  }
}

function headers(t: Target): Record<string, string> {
  if (t.id === 'anthropic') return { 'content-type': 'application/json', 'x-api-key': t.key, 'anthropic-version': '2023-06-01' }
  const h: Record<string, string> = { 'content-type': 'application/json' }
  if (t.key) h.authorization = `Bearer ${t.key}`
  if (t.id === 'openrouter') {
    h['x-title'] = 'Apex Livery Studio'
  }
  return h
}

/** A short, readable reason from an error response. */
async function failure(res: Response, t: Target): Promise<string> {
  let detail = ''
  try {
    const text = await res.text()
    try {
      const j = JSON.parse(text)
      detail = j?.error?.message ?? j?.error ?? j?.message ?? text
    } catch {
      detail = text
    }
  } catch {
    // no body
  }
  detail = String(detail).replace(/\s+/g, ' ').slice(0, 300)
  const p = aiProvider(t.id)
  if (res.status === 401 || res.status === 403) return `${p.label} refused the API key (${res.status}). ${detail}`.trim()
  if (res.status === 404) return `${p.label} doesn't know the model "${t.model}" or the address (404). ${detail}`.trim()
  if (res.status === 429) return `${p.label} says the free limit or rate limit is used up for now (429). Try again later. ${detail}`.trim()
  return `${p.label} answered ${res.status}. ${detail}`.trim()
}

function networkError(err: unknown, t: Target): string {
  const p = aiProvider(t.id)
  if ((err as Error)?.name === 'AbortError') return `${p.label} took too long to answer.`
  if (t.id === 'ollama' || t.id === 'lmstudio')
    return `Couldn't reach ${p.label} at ${t.base}. Check that it is running${t.id === 'ollama' ? ` and the model is pulled (ollama pull ${t.model || 'qwen3:8b'})` : ' with its local server started'}.`
  return `Couldn't reach ${p.label}: ${(err as Error)?.message ?? err}`
}

/** One request to the model: a system prompt and the user's text in, the reply's text out. */
export async function aiChat(s: AppSettings, req: AiChatRequest): Promise<AiChatResult> {
  if (!s.aiEnabled) return { ok: false, error: 'The Livery Assistant is off. Turn it on in Settings.' }
  const t = target(s)
  const bad = check(t)
  if (bad) return { ok: false, error: bad }
  if (!t.model) return { ok: false, error: 'Pick a model in Settings > Livery Assistant.' }
  const local = t.id === 'ollama' || t.id === 'lmstudio'
  const ms = local ? 300_000 : 120_000
  try {
    if (t.id === 'anthropic') {
      const res = await request(
        `${t.base}/messages`,
        {
          method: 'POST',
          headers: headers(t),
          body: JSON.stringify({
            model: t.model,
            max_tokens: 16000,
            system: req.system,
            messages: [{ role: 'user', content: req.user }]
          })
        },
        ms
      )
      if (!res.ok) return { ok: false, error: await failure(res, t) }
      const j = (await res.json()) as { content?: { type: string; text?: string }[]; stop_reason?: string }
      if (j.stop_reason === 'refusal') return { ok: false, error: 'The model declined this request.' }
      const text = (j.content ?? []).filter((b) => b.type === 'text').map((b) => b.text ?? '').join('')
      return { ok: true, text, model: t.model }
    }
    const body: Record<string, unknown> = {
      model: t.model,
      messages: [
        { role: 'system', content: req.system },
        { role: 'user', content: req.user }
      ],
      temperature: 0.4
    }
    if (aiProvider(t.id).jsonMode) body.response_format = { type: 'json_object' }
    let res = await request(`${t.base}/chat/completions`, { method: 'POST', headers: headers(t), body: JSON.stringify(body) }, ms)
    if (res.status === 400 && body.response_format) {
      // Some models on these services don't take JSON mode; the prompt asks for JSON anyway.
      delete body.response_format
      res = await request(`${t.base}/chat/completions`, { method: 'POST', headers: headers(t), body: JSON.stringify(body) }, ms)
    }
    if (!res.ok) return { ok: false, error: await failure(res, t) }
    const j = (await res.json()) as { choices?: { message?: { content?: string | { type: string; text?: string }[] } }[] }
    const c = j.choices?.[0]?.message?.content
    const text = typeof c === 'string' ? c : Array.isArray(c) ? c.map((p) => p.text ?? '').join('') : ''
    return { ok: true, text, model: t.model }
  } catch (err) {
    return { ok: false, error: networkError(err, t) }
  }
}

/**
 * The models the service offers, to pick from in Settings. Works with the settings being
 * edited (not yet saved), so the user can check a key or a server before saving.
 */
export async function aiListModels(s: AppSettings, o: { provider: AiProviderId; baseUrl?: string; key?: string }): Promise<AiChatResult & { models?: string[] }> {
  const t = target(s, { provider: o.provider, baseUrl: o.baseUrl })
  if (o.key?.trim()) t.key = o.key.trim()
  const bad = check(t)
  if (bad) return { ok: false, error: bad }
  try {
    const res = await request(`${t.base}/models`, { headers: headers(t) }, 20_000)
    if (!res.ok) return { ok: false, error: await failure(res, t) }
    const j = (await res.json()) as { data?: { id?: string; name?: string }[]; models?: { name?: string }[] }
    const list = (j.data ?? j.models ?? []).map((m) => String((m as { id?: string }).id ?? m.name ?? '').replace(/^models\//, '')).filter(Boolean)
    return { ok: true, text: '', models: [...new Set(list)].sort() }
  } catch (err) {
    return { ok: false, error: networkError(err, t) }
  }
}
