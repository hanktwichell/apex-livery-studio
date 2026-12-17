import { REGION_COLORS } from '../doc/types'
import type { Game } from '../doc/document'
import { SPEC_PRESETS, describeSpec } from '../iracing/spec'
import { FINISHES } from '../three/liveryMaterial'

// Layer finishes: the colours a layer can write into the material map, named for the game.
// LMU's five region colours carry the finish each previews with; iRacing's spec presets carry
// their own names.

export type Rgb = [number, number, number]

export interface FinishOption {
  key: string
  label: string
  rgb: Rgb
}

export function finishOptions(game: Game, regionFinishes: string[]): FinishOption[] {
  if (game === 'iracing') return SPEC_PRESETS.map((p) => ({ key: p.id, label: p.label, rgb: p.rgb }))
  if (game !== 'lmu') return []
  return REGION_COLORS.map((c, i) => {
    const f = FINISHES.find((x) => x.id === regionFinishes[i])
    return { key: c.key, label: f ? `${c.label}: ${f.label}` : c.label, rgb: [...c.rgb] as Rgb }
  })
}

export function sameRgb(a: Rgb, b: Rgb): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2]
}

/** The option a finish matches, or a name made from its values. */
export function finishName(game: Game, rgb: Rgb, regionFinishes: string[]): string {
  const hit = finishOptions(game, regionFinishes).find((o) => sameRgb(o.rgb, rgb))
  if (hit) return hit.label
  return game === 'iracing' ? describeSpec(...rgb) : `R ${rgb[0]} G ${rgb[1]} B ${rgb[2]}`
}
