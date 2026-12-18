import { useEffect, useState } from 'react'
import { editor } from '../editor/Editor'
import { applyPlan, assistantSystemPrompt, describeCanvas, groupNameFor, parsePlan } from '../editor/aiLivery'
import { AI_PROVIDERS, aiProvider, type AiKeyStatus, type AiProviderId, type McpLinkInfo } from '../../../shared/ipc'
import { Modal } from './DialogsExtra'
import { useEditor } from './useEditor'

// The Livery Assistant: the prompt panel, its part of Settings, and the pop-up that shows how
// to connect Claude Desktop or Claude Code to the app.

const close = (): void => {
  editor.dialog = null
  editor.emit()
}

const openUrl = (url: string): void => void window.open(url, '_blank')

const EXAMPLES = [
  'Red base, white stripe along both sides, number 27 on the doors in white with a black outline',
  'Gulf style: light blue base, orange band down the middle of the hood and roof',
  'Black and gold, sponsor text MOTUL on the rear wing and the side skirts'
]

export function LiveryAssistantDialog() {
  useEditor()
  const a = editor.app
  const on = !!a?.aiEnabled
  const p = aiProvider(a?.aiProvider)
  const model = a?.aiModels?.[p.id] ?? p.model
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const go = async (): Promise<void> => {
    const req = text.trim()
    if (!req || busy) return
    if (!editor.doc) {
      setError('Open a template or a file first.')
      return
    }
    setBusy(true)
    setError('')
    setDone('')
    try {
      const canvas = await describeCanvas(editor, req)
      const res = await window.api.aiChat({
        system: assistantSystemPrompt(),
        user: `Canvas description:\n${JSON.stringify(canvas)}\n\nThe user asks for:\n${req}`
      })
      if (!res.ok) throw new Error(res.error)
      const plan = parsePlan(res.text)
      const n = await applyPlan(editor, plan, groupNameFor(req))
      setDone(`${plan.summary ? plan.summary + ' ' : ''}Added ${n} layer${n === 1 ? '' : 's'} in a new group. Undo (Ctrl+Z) takes them all out.`)
    } catch (e) {
      setError(String((e as Error)?.message ?? e))
    } finally {
      setBusy(false)
    }
  }
  if (!on)
    return (
      <Modal
        title="Livery Assistant"
        width={560}
        onClose={close}
        foot={
          <>
            <button onClick={close}>Close</button>
            <button
              className="primary"
              onClick={() => {
                editor.dialog = 'settings'
                editor.emit()
              }}
            >
              Open Settings
            </button>
          </>
        }
      >
        <p>Describe a livery in your own words and an AI model adds it to the file as normal layers you can edit.</p>
        <p>
          It is off. Turn it on in Settings under Livery Assistant and pick where the AI runs: on this computer (free, works offline), a service with a free tier, or your own key for any
          service. You can also connect Claude Desktop or Claude Code to the app and use your Claude subscription.
        </p>
      </Modal>
    )
  return (
    <Modal
      title="Livery Assistant"
      width={620}
      onClose={close}
      foot={
        <>
          <button
            onClick={() => {
              editor.dialog = 'assistant-link'
              editor.emit()
            }}
            style={{ marginRight: 'auto' }}
          >
            Use Claude Desktop or Claude Code...
          </button>
          <button onClick={close}>Close</button>
          <button className="primary" disabled={busy || !text.trim() || !editor.doc} onClick={() => void go()}>
            {busy ? 'Working...' : 'Add to livery'}
          </button>
        </>
      }
    >
      <p className="small muted">
        {p.label}
        {model ? `, ${model}` : ''}. {editor.model ? 'The car model is loaded, so the assistant knows where the parts are.' : 'Load the car model first so the assistant knows where the doors, hood and other parts are.'}
      </p>
      <textarea
        autoFocus
        rows={5}
        style={{ width: '100%', boxSizing: 'border-box', resize: 'vertical' }}
        placeholder={EXAMPLES[0]}
        value={text}
        disabled={busy}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void go()
        }}
      />
      <div className="small muted" style={{ margin: '6px 0' }}>
        Examples:{' '}
        {EXAMPLES.map((x, i) => (
          <button key={i} className="link" style={{ margin: '2px 4px 2px 0' }} disabled={busy} onClick={() => setText(x)}>
            {x.split(',')[0]}
          </button>
        ))}
      </div>
      {busy && <p className="small">Waiting for the model. A model on this computer can take a minute.</p>}
      {error && <p className="small" style={{ color: 'var(--err, #e66)' }}>{error}</p>}
      {done && <p className="small">{done}</p>}
    </Modal>
  )
}

/** The Livery Assistant part of the Settings dialog. Saves itself (keys are never sent back to the app window). */
export function AssistantSettings({ onChange }: { onChange: (patch: Partial<NonNullable<typeof editor.app>>) => void }) {
  const a = editor.app
  const [enabled, setEnabled] = useState(!!a?.aiEnabled)
  const [provider, setProvider] = useState<AiProviderId>(a?.aiProvider ?? 'ollama')
  const [models, setModels] = useState<Partial<Record<AiProviderId, string>>>(a?.aiModels ?? {})
  const [urls, setUrls] = useState<Partial<Record<AiProviderId, string>>>(a?.aiBaseUrls ?? {})
  const [link, setLink] = useState(!!a?.aiLinkEnabled)
  const [key, setKey] = useState('')
  const [keys, setKeys] = useState<AiKeyStatus | null>(null)
  const [list, setList] = useState<string[]>([])
  const [note, setNote] = useState('')
  const p = aiProvider(provider)
  useEffect(() => {
    void window.api.aiKeyStatus().then(setKeys)
  }, [])
  useEffect(() => {
    onChange({ aiEnabled: enabled, aiProvider: provider, aiModels: models, aiBaseUrls: urls, aiLinkEnabled: link })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, provider, models, urls, link])
  useEffect(() => {
    setList([])
    setNote('')
    setKey('')
  }, [provider])
  const model = models[provider] ?? p.model
  const url = urls[provider] ?? p.baseUrl
  const hasKey = !!keys?.has[provider]
  const saveKey = async (k: string): Promise<void> => {
    setKeys(await window.api.aiSetKey(provider, k))
    setKey('')
    setNote(k ? 'Key saved.' : 'Key removed.')
  }
  const loadModels = async (): Promise<void> => {
    setNote('Asking for the list of models...')
    if (key.trim()) await saveKey(key)
    const r = await window.api.aiModels({ provider, baseUrl: url })
    if (!r.ok) return setNote(r.error)
    setList(r.models ?? [])
    setNote(r.models?.length ? `${r.models.length} models. Pick one above.` : 'The service listed no models.')
  }
  return (
    <>
      <div className="section-title">Livery Assistant</div>
      <div className="row">
        <span className="lbl" />
        <label>
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          Turn on the Livery Assistant (describe a livery in words, an AI model adds the layers)
        </label>
      </div>
      {enabled && (
        <>
          <div className="row">
            <span className="lbl">AI runs on</span>
            <select value={provider} onChange={(e) => setProvider(e.target.value as AiProviderId)}>
              {AI_PROVIDERS.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.label}
                </option>
              ))}
            </select>
            {p.link && (
              <button className="link" onClick={() => openUrl(p.link)}>
                {p.needsKey ? 'Get a key' : 'Download'}
              </button>
            )}
          </div>
          <div className="row">
            <span className="lbl" />
            <span className="small muted">{p.note}</span>
          </div>
          {(provider === 'ollama' || provider === 'lmstudio' || provider === 'custom') && (
            <div className="row">
              <span className="lbl">Address</span>
              <input type="text" className="grow" value={url} placeholder="https://.../v1" onChange={(e) => setUrls({ ...urls, [provider]: e.target.value })} />
            </div>
          )}
          {(p.needsKey || provider === 'custom') && (
            <div className="row">
              <span className="lbl">API key</span>
              <input type="password" className="grow" value={key} placeholder={hasKey ? 'Saved on this computer. Type a new one to replace it.' : 'Paste your key'} onChange={(e) => setKey(e.target.value)} />
              <button disabled={!key.trim()} onClick={() => void saveKey(key)}>
                Save key
              </button>
              {hasKey && <button onClick={() => void saveKey('')}>Remove</button>}
            </div>
          )}
          <div className="row">
            <span className="lbl">Model</span>
            <input type="text" className="grow" list="ai-models" value={model} placeholder="Model name" onChange={(e) => setModels({ ...models, [provider]: e.target.value })} />
            <datalist id="ai-models">
              {list.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
            <button onClick={() => void loadModels()}>List models</button>
          </div>
          {provider === 'ollama' && (
            <div className="row">
              <span className="lbl" />
              <span className="small muted">
                After installing Ollama, get the model once in a terminal: <code>ollama pull {model || 'qwen3:8b'}</code>
              </span>
            </div>
          )}
          {note && (
            <div className="row">
              <span className="lbl" />
              <span className="small">{note}</span>
            </div>
          )}
          {keys && !keys.encrypted && (p.needsKey || provider === 'custom') && (
            <div className="row">
              <span className="lbl" />
              <span className="small muted">This computer has no keychain the app can use, so keys are kept in the app's settings folder without encryption.</span>
            </div>
          )}
          <div className="row">
            <span className="lbl">Claude link</span>
            <label>
              <input type="checkbox" checked={link} onChange={(e) => setLink(e.target.checked)} />
              Let Claude Desktop, Claude Code and other MCP apps on this computer make liveries in the open file
            </label>
          </div>
          <div className="row">
            <span className="lbl" />
            <span className="small muted">Uses your Claude subscription instead of an API key. Only apps on this computer with the link's token can connect.</span>
            <button
              className="link"
              onClick={async () => {
                // Keeps what was changed here; the rest of Settings is left as it was saved.
                await editor.saveAppSettings({ aiEnabled: enabled, aiProvider: provider, aiModels: models, aiBaseUrls: urls, aiLinkEnabled: link })
                editor.dialog = 'assistant-link'
                editor.emit()
              }}
            >
              How to connect...
            </button>
          </div>
        </>
      )}
    </>
  )
}

type LinkTab = 'desktop' | 'code' | 'other'

function CopyBox({ value, rows = 1 }: { value: string; rows?: number }) {
  const [copied, setCopied] = useState(false)
  return (
    <div style={{ display: 'flex', gap: 6, alignItems: 'flex-start', margin: '4px 0 10px' }}>
      <textarea readOnly rows={rows} value={value} style={{ flex: 1, fontFamily: 'monospace', fontSize: 11, resize: 'vertical' }} onFocus={(e) => e.target.select()} />
      <button
        onClick={() => {
          void navigator.clipboard.writeText(value).then(() => {
            setCopied(true)
            setTimeout(() => setCopied(false), 1500)
          })
        }}
      >
        {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  )
}

/** Step by step: connecting Claude Desktop, Claude Code or another MCP app to the Claude link. */
export function AssistantLinkDialog() {
  useEditor()
  const [info, setInfo] = useState<McpLinkInfo | null>(null)
  const [tab, setTab] = useState<LinkTab>('desktop')
  const mac = navigator.platform.toLowerCase().includes('mac')
  useEffect(() => {
    void window.api.linkInfo().then(setInfo)
    return window.api.onLinkStatus(setInfo)
  }, [])
  const a = editor.app
  const on = !!(a?.aiEnabled && a?.aiLinkEnabled)
  const turnOn = async (): Promise<void> => {
    await editor.saveAppSettings({ aiEnabled: true, aiLinkEnabled: true })
    setTimeout(() => void window.api.linkInfo().then(setInfo), 400)
  }
  const configPath = mac ? '~/Library/Application Support/Claude/claude_desktop_config.json' : '%APPDATA%\\Claude\\claude_desktop_config.json'
  return (
    <Modal title="Use your Claude subscription" width={680} onClose={close} foot={<button onClick={close}>Close</button>}>
      <p>
        Claude Desktop and Claude Code can drive this app through its Claude link (an MCP connector). You ask Claude for the livery in a chat, and Claude adds the layers to the file open here,
        looks at the result on the car, and fixes it. It runs on your Claude plan, so no API key is needed.
      </p>
      <div className="row">
        <span className="lbl">Link</span>
        {on ? (
          <span className="small">
            <span className={`dot ${info?.listening ? 'on' : ''}`} />
            {info?.listening ? `On, listening on 127.0.0.1:${info.port}` : info?.error ?? 'Starting...'}
          </span>
        ) : (
          <>
            <span className="small muted">Off</span>
            <button className="primary" onClick={() => void turnOn()}>
              Turn on the link
            </button>
          </>
        )}
      </div>
      <div className="row">
        <span className="lbl">Connect</span>
        <div className="seg">
          <button className={tab === 'desktop' ? 'on' : ''} onClick={() => setTab('desktop')}>
            Claude Desktop
          </button>
          <button className={tab === 'code' ? 'on' : ''} onClick={() => setTab('code')}>
            Claude Code
          </button>
          <button className={tab === 'other' ? 'on' : ''} onClick={() => setTab('other')}>
            Other MCP apps
          </button>
        </div>
      </div>
      {info && tab === 'desktop' && (
        <>
          {info.portable && <p className="small">This is the portable version, which moves each time it starts. Install Apex Livery Studio to use the link with Claude Desktop, or use Claude Code.</p>}
          <ol>
            <li>Keep Apex Livery Studio open with the link on.</li>
            <li>
              In Claude Desktop, open Settings, then Developer, and click Edit Config. That opens <code>{configPath}</code>.
            </li>
            <li>
              Copy the text below into that file. If the file already has an <code>mcpServers</code> section, add only the <code>apex-livery-studio</code> entry inside it.
            </li>
          </ol>
          <CopyBox value={info.claudeDesktopConfig} rows={12} />
          <ol start={4}>
            <li>Save the file, then quit Claude Desktop completely ({mac ? 'Claude menu, Quit' : 'right-click the tray icon, Quit'}) and open it again.</li>
            <li>
              In a new chat, check that <b>apex-livery-studio</b> shows in the tools menu (the search and tools button below the message box).
            </li>
            <li>Ask for a livery, for example: "Make a red livery with a white side stripe and number 27 on the doors in Apex Livery Studio."</li>
          </ol>
        </>
      )}
      {info && tab === 'code' && (
        <>
          <ol>
            <li>Keep Apex Livery Studio open with the link on.</li>
            <li>Run this in a terminal (it adds the link for all your projects):</li>
          </ol>
          <CopyBox value={info.claudeCodeCommand} rows={2} />
          <ol start={3}>
            <li>
              Start <code>claude</code> and type <code>/mcp</code> to check that apex-livery-studio is connected.
            </li>
            <li>Ask for a livery, for example: "Use apex-livery-studio to make a Gulf style livery on the open car."</li>
          </ol>
          <p className="small muted">
            To remove it later: <code>claude mcp remove apex-livery-studio</code>
          </p>
        </>
      )}
      {info && tab === 'other' && (
        <>
          <p className="small">Apps that connect to MCP servers over HTTP (Cursor, VS Code, Windsurf and others) take this:</p>
          <CopyBox value={info.genericHttpConfig} rows={9} />
          <p className="small">Apps that can only start a program (stdio) can run the bridge with these environment variables:</p>
          <CopyBox value={info.stdioCommand} />
          <CopyBox value={info.stdioEnv} />
        </>
      )}
      {info && (
        <p className="small muted">
          The setup holds a token made for this computer; only apps that have it can connect, and only from this computer.{' '}
          <button
            className="link"
            onClick={async () => {
              setInfo(await window.api.linkResetToken())
            }}
          >
            Make a new token
          </button>{' '}
          (apps set up with the old one then need the new setup).
        </p>
      )}
    </Modal>
  )
}
