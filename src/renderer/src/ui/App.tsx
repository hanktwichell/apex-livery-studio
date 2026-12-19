import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { editor, type ToolId } from '../editor/Editor'
import CanvasView, { isTyping } from './CanvasView'
import { TeamBar } from './TeamBar'
import View3D from './View3D'
import LayersPanel from './LayersPanel'
import { ZonesPanel } from './ZonesPanel'
import { ColorPanel, MaterialsPanel, CarPanel, HistoryPanel, VersionsPanel } from './SidePanels'
import { PartsPanel } from './PartsPanel'
import { OptionsBar, StatusBar, Toolbox } from './Toolbars'
import { Overlays, Welcome } from './Dialogs'
import { AutosaveDialog } from './AutosaveDialog'
import { useEditor } from './useEditor'

type Tab = 'color' | 'materials' | 'car' | 'parts' | 'history' | 'versions'

// A key picks its group's tool; with Shift it steps to the group's next tool, as in Photoshop.
const KEY_TOOLS: Record<string, ToolId[]> = {
  v: ['move'],
  c: ['crop'],
  m: ['marquee', 'ellipse-marquee'],
  l: ['lasso', 'poly-lasso'],
  w: ['magic-wand'],
  b: ['brush'],
  e: ['eraser'],
  s: ['clone'],
  g: ['fill', 'gradient'],
  u: ['rect', 'ellipse', 'line'],
  p: ['pen'],
  t: ['text', 'number'],
  i: ['eyedropper'],
  h: ['hand'],
  z: ['zoom']
}

const IS_MAC = navigator.platform.toLowerCase().includes('mac')

// Ctrl+K (Cmd+K on a Mac) opens Search Commands from anywhere, also while typing in a box. The menu has the same
// shortcut; handling it here first covers systems where the menu doesn't see the key.
function onSearchKey(e: KeyboardEvent): void {
  if (e.key.toLowerCase() !== 'k' || e.altKey || e.shiftKey) return
  if (!(IS_MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey)) return
  e.preventDefault()
  void editor.command('command-search')
}

function onKeyDown(e: KeyboardEvent): void {
  if (isTyping() || editor.dialog || editor.busy) return
  const mod = e.ctrlKey || e.metaKey
  const k = e.key.toLowerCase()
  if (editor.transform) {
    if (e.key === 'Enter') {
      e.preventDefault()
      return editor.commitTransform()
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      return editor.cancelTransform()
    }
  }
  if (editor.pinLayerId != null && (e.key === 'Enter' || e.key === 'Escape')) {
    e.preventDefault()
    return editor.endCornerPin()
  }
  // Alt+Left and Alt+Right: the previous or next driver of a Team Set.
  if (e.altKey && !mod && editor.doc?.team && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    e.preventDefault()
    return void editor.stepTeamProfile(e.key === 'ArrowLeft' ? -1 : 1)
  }
  if (mod || e.altKey) return
  const s = editor.settings
  if (KEY_TOOLS[k]) {
    const group = KEY_TOOLS[k]
    const at = group.indexOf(editor.tool)
    if (e.shiftKey) editor.setTool(group[(at + 1) % group.length])
    else editor.setTool(at >= 0 ? editor.tool : group[0])
    return
  }
  switch (e.key) {
    case 'y':
    case 'Y':
      if (e.shiftKey) editor.toggleSymmetry()
      return
    case '/':
      return editor.toggleLockAlpha()
    case 'x':
    case 'X':
      return editor.swapColors()
    case 'd':
    case 'D':
      editor.setColor('fg', '#ffffff')
      editor.setColor('bg', '#000000')
      return
    case '[':
    case '{':
      if (e.shiftKey) s.hardness = Math.max(0, s.hardness - 0.25)
      else s.size = Math.max(1, Math.round(s.size > 10 ? s.size * 0.85 : s.size - 1))
      return editor.emit()
    case ']':
    case '}':
      if (e.shiftKey) s.hardness = Math.min(1, s.hardness + 0.25)
      else s.size = Math.min(2000, Math.round(s.size > 10 ? s.size / 0.85 : s.size + 1))
      return editor.emit()
    case 'Delete':
    case 'Backspace':
      e.preventDefault()
      return void editor.command(editor.selection ? 'clear' : 'delete-layer')
    case 'Escape':
      if (editor.tool === 'crop') return editor.cancelCrop()
      return editor.deselect()
    case 'Enter':
      if (editor.tool === 'move') editor.beginTransform()
      if (editor.tool === 'crop') editor.applyCrop()
      return
    case 'Tab':
      return
  }
  if (/^[0-9]$/.test(e.key)) {
    const v = e.key === '0' ? 1 : +e.key / 10
    if (['brush', 'eraser', 'fill', 'gradient'].includes(editor.tool)) {
      s.opacity = v
      editor.emit()
    } else {
      const l = editor.activeLayer
      if (l) editor.setProps(l, { opacity: v }, 'Opacity')
    }
    return
  }
  if (e.key.startsWith('Arrow') && editor.tool === 'move') {
    const l = editor.activeLayer
    if (!l || l.locked) return
    e.preventDefault()
    const step = e.shiftKey ? 10 : 1
    const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0
    const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0
    if (editor.transform) {
      editor.transform.xf.tx += dx
      editor.transform.xf.ty += dy
      editor.updateTransform()
      return
    }
    editor.nudge(l, dx, dy)
    editor.moveWithHistory(l, dx, dy, 'Nudge')
  }
}

function filePaths(e: React.DragEvent): string[] {
  const out: string[] = []
  for (const f of Array.from(e.dataTransfer.files)) {
    const p = window.api.pathForFile(f)
    if (p) out.push(p)
  }
  return out
}

export default function App() {
  useEditor()
  const [tabPicked, setTab] = useState<Tab>('color')
  // A plain image has no materials or car: those tabs go.
  const image = editor.doc?.game === 'image'
  const tab: Tab = image && (tabPicked === 'materials' || tabPicked === 'car' || tabPicked === 'parts') ? 'color' : tabPicked
  const [lowerPicked, setLower] = useState<'layers' | 'zones'>('layers')
  const lower = image ? 'layers' : lowerPicked
  useEffect(() => editor.setZonesPanelOpen(lower === 'zones'), [lower])
  const [split, setSplit] = useState(0.5)
  const [panelsW, setPanelsW] = useState(330)
  const [drag, setDrag] = useState(false)
  const wsRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    window.addEventListener('keydown', onSearchKey, true)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onSearchKey, true)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [])

  const layout = editor.layout
  // With the 3D view in its own window, the 2D view has the main window.
  const popped = editor.view3DWindow
  const poppedRoot = popped && !popped.closed ? popped.document.getElementById('view3d-root') : null
  // With no file open the start screen always shows, whatever the layout.
  const show2d = layout !== '3d' || !!poppedRoot || !editor.doc
  const show3d = layout !== '2d' && !poppedRoot

  const startSplit = (e: React.PointerEvent): void => {
    const ws = wsRef.current
    if (!ws) return
    e.preventDefault()
    const r = ws.getBoundingClientRect()
    const move = (ev: PointerEvent): void => setSplit(Math.min(0.85, Math.max(0.15, (ev.clientX - r.left) / r.width)))
    const up = (): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const startPanels = (e: React.PointerEvent): void => {
    e.preventDefault()
    const x0 = e.clientX
    const w0 = panelsW
    const move = (ev: PointerEvent): void => setPanelsW(Math.min(560, Math.max(260, w0 - (ev.clientX - x0))))
    const up = (): void => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  return (
    <div
      className="app"
      style={{ ['--panels-w' as string]: `${panelsW}px` }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          setDrag(true)
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDrag(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDrag(false)
        const paths = filePaths(e)
        if (paths.length) void editor.dropFiles(paths)
      }}
    >
      <OptionsBar />
      <Toolbox />
      <div className="workspace" ref={wsRef}>
        {show2d && (
          <div className="pane pane-2d" style={{ flex: show3d ? `0 0 ${split * 100}%` : '1 1 100%' }}>
            {editor.doc ? <CanvasView /> : <Welcome />}
          </div>
        )}
        {show2d && show3d && <div className="splitter" onPointerDown={startSplit} title="Drag to resize" />}
        {show3d && (
          <div className="pane pane-3d" style={{ flex: '1 1 0' }}>
            <View3D />
          </div>
        )}
        {poppedRoot && createPortal(<View3D popped />, poppedRoot)}
        {editor.doc?.team && <TeamBar />}
        {drag && <div className="drop-hint">Drop File</div>}
      </div>
      <div className="panels">
        <div className="panel-resize" onPointerDown={startPanels} />
        <div className="panel" style={{ flex: '0 1 auto', maxHeight: '46%' }}>
          <div className="panel-head">
            <button className={`tab${tab === 'color' ? ' on' : ''}`} onClick={() => setTab('color')}>
              Color
            </button>
            {!image && (
              <button className={`tab${tab === 'materials' ? ' on' : ''}`} onClick={() => setTab('materials')}>
                Materials
              </button>
            )}
            {!image && (
              <button className={`tab${tab === 'car' ? ' on' : ''}`} onClick={() => setTab('car')}>
                Car
              </button>
            )}
            {!image && (
              <button className={`tab${tab === 'parts' ? ' on' : ''}`} onClick={() => setTab('parts')}>
                Parts
              </button>
            )}
            <button className={`tab${tab === 'history' ? ' on' : ''}`} onClick={() => setTab('history')}>
              History
            </button>
            <button className={`tab${tab === 'versions' ? ' on' : ''}`} onClick={() => setTab('versions')}>
              Versions
            </button>
          </div>
          {tab === 'color' && <ColorPanel />}
          {tab === 'history' && <HistoryPanel />}
          {tab === 'versions' && <VersionsPanel />}
          {tab === 'materials' && <MaterialsPanel />}
          {tab === 'car' && <CarPanel />}
          {tab === 'parts' && <PartsPanel />}
        </div>
        <div className="panel grow">
          <div className="panel-head">
            <button className={`tab${lower === 'layers' ? ' on' : ''}`} onClick={() => setLower('layers')}>
              Layers
            </button>
            {!image && (
              <button className={`tab${lower === 'zones' ? ' on' : ''}`} onClick={() => setLower('zones')} title="Number, sponsor and keep-clear areas of the template">
                Zones
              </button>
            )}
          </div>
          {lower === 'layers' ? <LayersPanel /> : <ZonesPanel />}
        </div>
      </div>
      <StatusBar />
      <Overlays />
      <AutosaveDialog />
    </div>
  )
}
