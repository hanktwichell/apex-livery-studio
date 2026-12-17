import { createRoot } from 'react-dom/client'
import './ui/styles.css'
import App from './ui/App'
import { editor } from './editor/Editor'
import { importPsd } from './io/psdImport'
import { Compositor } from './doc/compositor'
import { createCanvas } from './doc/document'
import { buildDemoSetup } from './three/demoTemplate'
import { Viewer } from './three/Viewer'

declare global {
  interface Window {
    __test?: Record<string, unknown>
  }
}

window.__test = {
  async demo(view: string) {
    const t0 = performance.now()
    const { doc, model } = buildDemoSetup()
    const t1 = performance.now()
    const comp = new Compositor(doc)
    const livery = createCanvas(doc.width, doc.height)
    comp.renderLivery(livery)
    const region = createCanvas(doc.width, doc.height)
    comp.renderRegion(region)
    const overlay = createCanvas(doc.width, doc.height)
    overlay.getContext('2d')!.drawImage(livery, 0, 0)
    comp.renderOverlays(overlay)
    const t2 = performance.now()
    const tex = createCanvas(2048, 2048)
    tex.getContext('2d')!.drawImage(livery, 0, 0, 2048, 2048)
    const rtex = createCanvas(2048, 2048)
    rtex.getContext('2d')!.drawImage(region, 0, 0, 2048, 2048)
    const host = document.createElement('div')
    host.style.cssText = 'position:fixed;left:0;top:0;width:1280px;height:720px'
    document.body.appendChild(host)
    const viewer = new Viewer(host, tex, rtex)
    viewer.setModel(model, { flipY: true, uvChannel: 0 })
    const shots: Record<string, string> = {}
    for (const v of view.split(',')) {
      viewer.setView(v as never)
      shots[v] = viewer.screenshot(1600, 900)
    }
    viewer.setShowRegion(true)
    viewer.setView('front34')
    shots.regionView = viewer.screenshot(1600, 900)
    const small = (c: HTMLCanvasElement): string => {
      const s = createCanvas(1024, 1024)
      s.getContext('2d')!.drawImage(c, 0, 0, 1024, 1024)
      return s.toDataURL('image/png')
    }
    return { buildMs: t1 - t0, compMs: t2 - t1, livery: small(overlay), region: small(region), shots }
  },
  async compositeFile(path: string) {
    const f = await window.api.readFile(path)
    const t0 = performance.now()
    const doc = await importPsd(f.data, f.name)
    const t1 = performance.now()
    const comp = new Compositor(doc)
    const livery = createCanvas(doc.width, doc.height)
    comp.renderLivery(livery)
    const t2 = performance.now()
    comp.renderLivery(livery)
    const t3 = performance.now()
    const region = createCanvas(doc.width, doc.height)
    comp.renderRegion(region)
    const small = (c: HTMLCanvasElement): string => {
      const s = createCanvas(1024, 1024)
      s.getContext('2d')!.drawImage(c, 0, 0, 1024, 1024)
      return s.toDataURL('image/png')
    }
    const layers: string[] = []
    for (const { layer, depth } of doc.walk()) layers.push(`${'  '.repeat(depth)}${layer.kind} ${layer.name} ${layer.role ?? ''} vis=${layer.visible} ${layer.kind === 'pixel' ? `${layer.canvas.width}x${layer.canvas.height}@${layer.x},${layer.y}` : ''} ${layer.kind === 'fill' ? JSON.stringify(layer.color) : ''} mask=${layer.mask ? `${layer.mask.canvas.width}x${layer.mask.canvas.height} def${layer.mask.defaultColor}` : '-'} fx=${layer.effects ? Object.keys(layer.effects).join(',') : ''}`)
    return { parseMs: t1 - t0, firstMs: t2 - t1, secondMs: t3 - t2, livery: small(livery), region: small(region), layers }
  }
}

// Test hooks for the end-to-end tests (tests/e2e).
window.__test.editor = editor

createRoot(document.getElementById('root')!).render(<App />)
void editor.init()
