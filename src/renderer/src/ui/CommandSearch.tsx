import { useEffect, useMemo, useRef, useState } from 'react'
import { editor } from '../editor/Editor'
import { formatShortcut, pushRecent, searchCommands, type CommandEntry } from '../../../shared/commandSearch'
import { TOOLS } from './Toolbars'

const RECENT_KEY = 'liveryhaus.commandSearch.recent'
const mac = navigator.platform.toLowerCase().includes('mac')

function loadRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

/** The toolbox's tools, so a tool can be picked by name too. */
const TOOL_ENTRIES: CommandEntry[] = TOOLS.map(([id, name, key]) => ({
  id: `tool:${id}`,
  label: `${name} Tool`,
  path: 'Tools',
  accelerator: key
}))

/** Search Commands (Help menu, Ctrl+K or Cmd+K): every menu command and tool by name, with its shortcut. */
export function CommandSearch() {
  const [list, setList] = useState<CommandEntry[]>([])
  const [query, setQuery] = useState('')
  const [at, setAt] = useState(0)
  const [recent] = useState(loadRecent)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void window.api.menuCommands().then((menu) => setList([...menu, ...TOOL_ENTRIES]))
    inputRef.current?.focus()
  }, [])

  const found = useMemo(() => searchCommands(list, query, recent), [list, query, recent])
  const recentCount = query.trim() ? 0 : found.filter((c) => recent.includes(c.id)).length
  useEffect(() => setAt(0), [query])
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-at="${at}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [at])

  const close = (): void => {
    editor.dialog = null
    editor.emit()
  }
  const run = (c: CommandEntry | undefined): void => {
    if (!c) return
    localStorage.setItem(RECENT_KEY, JSON.stringify(pushRecent(recent, c.id)))
    close()
    if (c.id.startsWith('tool:')) editor.setTool(c.id.slice(5) as (typeof TOOLS)[number][0])
    else void window.api.runMenuCommand(c.id)
  }

  const onKey = (e: React.KeyboardEvent): void => {
    e.stopPropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      close()
    } else if (e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey)) {
      e.preventDefault()
      setAt((i) => (found.length ? (i + 1) % found.length : 0))
    } else if (e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey)) {
      e.preventDefault()
      setAt((i) => (found.length ? (i - 1 + found.length) % found.length : 0))
    } else if (e.key === 'PageDown') {
      e.preventDefault()
      setAt((i) => Math.min(found.length - 1, i + 10))
    } else if (e.key === 'PageUp') {
      e.preventDefault()
      setAt((i) => Math.max(0, i - 10))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      run(found[at])
    }
  }

  return (
    <div className="modal-back cmdk-back" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="cmdk" onKeyDown={onKey}>
        <input
          ref={inputRef}
          className="cmdk-input"
          placeholder="Search commands and tools"
          value={query}
          spellCheck={false}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="cmdk-list" ref={listRef}>
          {found.map((c, i) => (
            <div key={c.id}>
              {i === 0 && recentCount > 0 && <div className="cmdk-head">Recent</div>}
              {i === recentCount && !query.trim() && <div className="cmdk-head">All commands</div>}
              <div
                data-at={i}
                className={`cmdk-row${i === at ? ' on' : ''}`}
                onMouseMove={() => i !== at && setAt(i)}
                onClick={() => run(c)}
              >
                <span className="cmdk-label">
                  {c.checked != null && <span className="cmdk-check">{c.checked ? '✓' : ''}</span>}
                  {c.label}
                  <span className="cmdk-path">{c.path}</span>
                </span>
                {c.accelerator && <kbd>{formatShortcut(c.accelerator, mac)}</kbd>}
              </div>
            </div>
          ))}
          {list.length > 0 && !found.length && <div className="cmdk-empty">No command matches "{query}".</div>}
        </div>
        <div className="cmdk-foot">
          <span>
            <kbd>↑</kbd> <kbd>↓</kbd> to choose, <kbd>{mac ? '↩' : 'Enter'}</kbd> to run, <kbd>{mac ? '⎋' : 'Esc'}</kbd> to close
          </span>
          <span>{formatShortcut('CmdOrCtrl+K', mac)} opens this anywhere</span>
        </div>
      </div>
    </div>
  )
}
