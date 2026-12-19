import { useEffect, useRef, useState } from 'react'

/**
 * Styled tooltips for the whole app, shown sooner than the system's own, the way Photoshop and Krita do.
 *
 * Any element with data-tip (and optionally data-tip-key, data-tip-hint, data-tip-side="right") gets one.
 * Elements with a plain title get one too: the title is moved to data-title while the pointer is over the
 * element, so the system tooltip doesn't show as well, and put back when it leaves.
 */
interface Tip {
  name: string
  key?: string
  hint?: string
  rect: DOMRect
  side: 'right' | 'below'
}

const FIRST_DELAY = 450
/** Moving from one tooltip to the next within this time shows the next one at once (like a toolbox). */
const CHAIN_MS = 600

export function TooltipLayer() {
  const [tip, setTip] = useState<Tip | null>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const boxRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let current: HTMLElement | null = null
    let timer = 0
    let hiddenAt = 0

    const restoreTitle = (el: HTMLElement | null): void => {
      if (el && el.dataset.title !== undefined) {
        // React may have set a new title while the pointer was over it; keep that one.
        if (!el.hasAttribute('title')) el.setAttribute('title', el.dataset.title)
        delete el.dataset.title
      }
    }
    const hide = (): void => {
      clearTimeout(timer)
      if (current) hiddenAt = performance.now()
      restoreTitle(current)
      current = null
      setTip(null)
    }
    const read = (el: HTMLElement): Tip | null => {
      const name = el.dataset.tip ?? el.dataset.title ?? ''
      if (!name.trim()) return null
      const side = el.dataset.tipSide === 'right' ? 'right' : 'below'
      let rect = el.getBoundingClientRect()
      // Toolbox tooltips open past the toolbox's edge, so they never cover the next tool.
      const box = side === 'right' ? el.closest('.toolbox') : null
      if (box) {
        const b = box.getBoundingClientRect()
        rect = new DOMRect(rect.left, rect.top, b.right - rect.left, rect.height)
      }
      return { name, key: el.dataset.tipKey || undefined, hint: el.dataset.tipHint || undefined, rect, side }
    }
    const over = (e: MouseEvent): void => {
      const target = e.target as HTMLElement | null
      const el = target?.closest?.('[data-tip],[title],[data-title]') as HTMLElement | null
      if (el === current) return
      if (current) hide()
      if (!el || el.closest('.no-tip')) return
      if (el.hasAttribute('title')) {
        el.dataset.title = el.getAttribute('title') ?? ''
        el.removeAttribute('title')
      }
      current = el
      const show = (): void => {
        if (current !== el || !el.isConnected) return
        setTip(read(el))
      }
      if (performance.now() - hiddenAt < CHAIN_MS) show()
      else timer = window.setTimeout(show, FIRST_DELAY)
    }
    const out = (e: MouseEvent): void => {
      if (!current) return
      const to = e.relatedTarget as Node | null
      if (to && current.contains(to)) return
      hide()
    }
    const press = (): void => {
      hide()
      hiddenAt = 0
    }
    document.addEventListener('mouseover', over, true)
    document.addEventListener('mouseout', out, true)
    document.addEventListener('pointerdown', press, true)
    document.addEventListener('wheel', press, { capture: true, passive: true })
    window.addEventListener('blur', press)
    window.addEventListener('keydown', press, true)
    return () => {
      hide()
      document.removeEventListener('mouseover', over, true)
      document.removeEventListener('mouseout', out, true)
      document.removeEventListener('pointerdown', press, true)
      document.removeEventListener('wheel', press, true)
      window.removeEventListener('blur', press)
      window.removeEventListener('keydown', press, true)
    }
  }, [])

  // Place the box once its size is known: to the right of toolbox buttons, under everything else,
  // and kept inside the window.
  useEffect(() => {
    const box = boxRef.current
    if (!tip || !box) return setPos(null)
    const w = box.offsetWidth
    const h = box.offsetHeight
    const vw = window.innerWidth
    const vh = window.innerHeight
    const r = tip.rect
    let left: number
    let top: number
    if (tip.side === 'right') {
      left = r.right + 6
      top = r.top + r.height / 2 - h / 2
    } else {
      left = r.left + r.width / 2 - w / 2
      top = r.bottom + 6
      if (top + h > vh - 4) top = r.top - h - 6
    }
    left = Math.max(4, Math.min(left, vw - w - 4))
    top = Math.max(4, Math.min(top, vh - h - 4))
    setPos({ left, top })
  }, [tip])

  if (!tip) return null
  return (
    <div
      ref={boxRef}
      className={`tooltip${tip.hint ? ' rich' : ''}`}
      role="tooltip"
      style={pos ? { left: pos.left, top: pos.top } : { left: -9999, top: -9999 }}
    >
      <div className="tooltip-head">
        <span className="tooltip-name">{tip.name}</span>
        {tip.key && <kbd>{tip.key}</kbd>}
      </div>
      {tip.hint && <div className="tooltip-hint">{tip.hint}</div>}
    </div>
  )
}
