// Command search (Ctrl+K, Cmd+K on a Mac): finding menu commands and tools by name, and showing their shortcuts.
// No Electron and no DOM here, so it is unit tested in Node.

/** One command the search can run: a menu item (by its menu path) or a tool. */
export interface CommandEntry {
  /** Unique: the menu path ("File > Save PSD") or "tool:brush". */
  id: string
  label: string
  /** Where it lives, as shown under the name ("File", "Layer > Logo", "Tools"). */
  path: string
  /** An Electron accelerator ("CmdOrCtrl+Shift+S") or a tool key ("Shift+M"). */
  accelerator?: string
  /** A checkbox item's state. */
  checked?: boolean
}

/** Other words people type for a command (Photoshop's and other apps' names), by label. */
const ALIASES: Record<string, string> = {
  'Settings...': 'preferences options',
  'Free Transform': 'scale resize rotate skew',
  'Image Size...': 'resize resample',
  'Canvas Size...': 'resize',
  'Livery Colors...': 'recolor swap colors replace color palette',
  'Factory Paint Colors...': 'oem paint codes car colors',
  'Back to Car Selection': 'close file',
  'Photo Mode...': 'render screenshot picture',
  'Team Set...': 'roster drivers lineup team names',
  'Race Numbers on Car...': 'number',
  'Preset Design Elements and Shapes...': 'stripes two tone chevron shapes',
  'Export (Game of This File)': 'save tga game',
  'Place Logo or Image (SVG, PDF, AI, PNG, JPG, PSD)...': 'import logo sponsor',
  'Copy Layer to Other Side': 'mirror other side',
  'Move Livery to Another Car...': 'convert transfer sim',
  'Sharpen Logo...': 'trace vectorize blurry',
  'Gaussian Blur...': 'blur',
  'Duplicate Layer / Layer Via Copy': 'copy layer',
  'Hue / Saturation...': 'color',
  'Show Model UV Wireframe': 'uv wire',
  'Logo and Palette Library...': 'sponsors brands',
  'Livery Assistant...': 'ai prompt claude',
  'Export to Le Mans Ultimate...': 'lmu tga',
  'Create Region Group (LMU)': 'material map'
}

const MOD_ORDER_MAC = ['Ctrl', 'Alt', 'Shift', 'Cmd']
const MOD_ORDER_WIN = ['Ctrl', 'Alt', 'Shift']
const MAC_SYMBOL: Record<string, string> = { Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Cmd: '⌘' }
const KEY_NAMES: Record<string, [mac: string, other: string]> = {
  Left: ['←', 'Left'],
  Right: ['→', 'Right'],
  Up: ['↑', 'Up'],
  Down: ['↓', 'Down'],
  Backspace: ['⌫', 'Backspace'],
  Delete: ['⌦', 'Del'],
  Enter: ['↩', 'Enter'],
  Return: ['↩', 'Enter'],
  Escape: ['⎋', 'Esc'],
  Esc: ['⎋', 'Esc'],
  Tab: ['⇥', 'Tab'],
  Space: ['Space', 'Space'],
  Plus: ['+', 'Plus']
}

/**
 * How a shortcut reads on this system: "Ctrl+Shift+S" on Windows and Linux, "⇧⌘S" on a Mac. Takes Electron's
 * accelerators ("CmdOrCtrl+Alt+E") and the toolbox's keys ("Shift+M", "Shift+U twice", "H (or hold Space)").
 */
export function formatShortcut(accelerator: string | undefined, mac: boolean): string {
  if (!accelerator) return ''
  // Tool keys with words after them ("Shift+U twice") keep the words.
  const m = /^(\S+)(\s.*)?$/.exec(accelerator.trim())
  if (!m) return accelerator
  const tail = m[2] ?? ''
  const parts = m[1].split('+')
  // "CmdOrCtrl++" (the plus key) splits into empty parts.
  let key = parts.pop() ?? ''
  if (key === '' && parts.length && parts[parts.length - 1] === '') {
    parts.pop()
    key = '+'
  }
  const mods = new Set<string>()
  for (const p of parts) {
    const k = p.toLowerCase()
    if (k === 'cmdorctrl' || k === 'commandorcontrol') mods.add(mac ? 'Cmd' : 'Ctrl')
    else if (k === 'cmd' || k === 'command' || k === 'super' || k === 'meta') mods.add(mac ? 'Cmd' : 'Ctrl')
    else if (k === 'ctrl' || k === 'control') mods.add('Ctrl')
    else if (k === 'alt' || k === 'option' || k === 'altgr') mods.add('Alt')
    else if (k === 'shift') mods.add('Shift')
  }
  const named = KEY_NAMES[key]
  const keyText = named ? named[mac ? 0 : 1] : key.length === 1 ? key.toUpperCase() : key
  if (mac) return MOD_ORDER_MAC.filter((x) => mods.has(x)).map((x) => MAC_SYMBOL[x]).join('') + keyText + tail
  return [...MOD_ORDER_WIN.filter((x) => mods.has(x)), keyText].join('+') + tail
}

/** Lower case, accents and punctuation gone, "&" read as "and". */
function norm(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9°+]+/g, ' ')
    .trim()
}

function words(s: string): string[] {
  return norm(s).split(' ').filter(Boolean)
}

/** How well one typed word fits a command's words: 0 is no fit. */
function wordScore(q: string, label: string[], others: string[]): number {
  let best = 0
  for (const w of label) {
    if (w === q) best = Math.max(best, 10)
    else if (w.startsWith(q)) best = Math.max(best, 8)
    else if (q.length >= 3 && w.includes(q)) best = Math.max(best, 4)
  }
  for (const w of others) {
    if (w === q) best = Math.max(best, 5)
    else if (w.startsWith(q)) best = Math.max(best, 4)
    else if (q.length >= 3 && w.includes(q)) best = Math.max(best, 2)
  }
  return best
}

/** The command's initials ("gaussian blur" -> "gb") hold the typed letters, as in "gb" or "ftr". */
function initialsFit(q: string, label: string[]): boolean {
  if (q.length < 2) return false
  const initials = label.map((w) => w[0]).join('')
  return initials.startsWith(q)
}

/**
 * The commands that fit what was typed, best first. Every typed word has to fit the name, the menu it is in, or one
 * of its other names. With nothing typed, the recent commands come first and then the rest in menu order.
 */
export function searchCommands(list: CommandEntry[], query: string, recent: string[] = []): CommandEntry[] {
  const qs = words(query)
  if (!qs.length) {
    const byId = new Map(list.map((c) => [c.id, c]))
    const first = recent.map((id) => byId.get(id)).filter((c): c is CommandEntry => !!c)
    const seen = new Set(first.map((c) => c.id))
    return [...first, ...list.filter((c) => !seen.has(c.id))]
  }
  const scored: { c: CommandEntry; score: number; at: number }[] = []
  list.forEach((c, at) => {
    const label = words(c.label)
    const others = [...words(c.path), ...words(ALIASES[c.label] ?? '')]
    let score = 0
    if (qs.length === 1 && initialsFit(qs[0], label)) score = 9
    else {
      for (const q of qs) {
        const s = wordScore(q, label, others)
        if (!s) {
          score = 0
          break
        }
        score += s
      }
    }
    if (!score) return
    // The whole phrase at the start of the name beats the same words further in.
    if (norm(c.label).startsWith(norm(query))) score += 6
    // Recent commands get a nudge up.
    const r = recent.indexOf(c.id)
    if (r >= 0) score += 3 - Math.min(2, r * 0.5)
    // Shorter names first when the fit is the same ("Undo" before "Undo History").
    score -= label.length * 0.05
    scored.push({ c, score, at })
  })
  scored.sort((a, b) => b.score - a.score || a.at - b.at)
  return scored.map((s) => s.c)
}

/** The recent list after running a command: newest first, no repeats, at most `max`. */
export function pushRecent(recent: string[], id: string, max = 6): string[] {
  return [id, ...recent.filter((r) => r !== id)].slice(0, max)
}
