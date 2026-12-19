import { createRoot } from 'react-dom/client'
import { TooltipLayer } from './ui/Tooltip'
import './ui/styles.css'
import App from './ui/App'
import { editor } from './editor/Editor'
import { importPsd } from './io/psdImport'
import { Compositor } from './doc/compositor'
import { createCanvas } from './doc/document'
import { loadFonts } from './editor/fonts'
import { renderText } from './editor/text'
import { svgToShape } from './editor/svgShapes'
import { shapeSvg } from './editor/vectorPath'
import { prepareSvg } from './editor/layerSource'

declare global {
  interface Window {
    __test?: Record<string, unknown>
  }
}

window.__test = {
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
window.__test.renderText = renderText
window.__test.svgToShape = svgToShape
window.__test.shapeSvg = shapeSvg
window.__test.prepareSvg = prepareSvg

void loadFonts()
createRoot(document.getElementById('root')!).render(
  <>
    <App />
    <TooltipLayer />
  </>
)
void editor.init()
