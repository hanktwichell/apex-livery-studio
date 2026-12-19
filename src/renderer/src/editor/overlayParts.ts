import type { GroupLayer, Layer } from '../doc/types'

// LMU's number boards and the series' stickers (class stickers, car stickers, the display panel)
// must show on the finished car, so a design drawn over the whole car goes under them. Names as
// LMU's templates spell them, typos included ("Nimber Plates", "Dsiplay Panel").
const OVERLAYS: RegExp[] = [
  /n[ui]mber\s*(plates?|boards?)/i,
  /^num\s*plates?\b/i,
  /\bclass\s*(stickers?|icons?)/i,
  /\bcar\s*(stickers?|icons?)/i,
  /d(is|si)play\s*panel/i,
]

export function isOverlayPart(name: string): boolean {
  return OVERLAYS.some((p) => p.test(name.trim()))
}

function hasOverlay(l: Layer): boolean {
  if (isOverlayPart(l.name)) return true
  return l.kind === 'group' && l.children.some(hasOverlay)
}

function holds(l: Layer, target: Layer): boolean {
  return l === target || (l.kind === 'group' && l.children.some((c) => holds(c, target)))
}

/**
 * Moves `layer` under the number boards and stickers when it sits above them: just below the
 * lowest of them in the same group. A group that holds both (a template kept in one folder) is
 * looked into. Returns true when the layer moved. Children are listed bottom first.
 */
export function sinkBelowOverlays(root: GroupLayer, layer: Layer): boolean {
  let g = root
  for (;;) {
    const list = g.children
    const at = list.findIndex((c) => holds(c, layer))
    if (at < 0) return false
    const lowest = list.findIndex(hasOverlay)
    if (lowest < 0) return false
    const holder = list[at]
    if (at === lowest) {
      if (holder === layer || holder.kind !== 'group') return false
      g = holder
      continue
    }
    if (at < lowest) return false
    // Take it out of wherever it is under list[at], then put it just below the lowest overlay.
    const detach = (p: GroupLayer): boolean => {
      const i = p.children.indexOf(layer)
      if (i >= 0) {
        p.children.splice(i, 1)
        return true
      }
      return p.children.some((c) => c.kind === 'group' && detach(c))
    }
    detach(g)
    list.splice(lowest, 0, layer)
    return true
  }
}

/** True when a group (the document root) has number boards or series stickers anywhere in it. */
export function hasOverlayLayers(root: GroupLayer): boolean {
  return root.children.some(hasOverlay)
}

/** The top-level layers of a template that hold its number boards and series stickers. */
export function overlayLayers(root: GroupLayer): Layer[] {
  return root.children.filter((l) => !l.role && hasOverlay(l))
}

/** Name of the layer that lifts a flat livery's number boards and stickers above the design. */
export const LIFTED_OVERLAYS = 'Number Plates and Stickers (kept on top)'
