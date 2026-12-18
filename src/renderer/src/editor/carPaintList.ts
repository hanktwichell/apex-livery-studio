import { CAR_PAINT_DATA } from './carPaintData'
import { ACC_PRESETS, PAINT_TYPE_LABEL, fromRow, iracingSpecId, lmuRegionFor, type CarPaint, type PaintType } from './carPaints'
import { REGION_COLORS, type RegionKey } from '../doc/types'
import { SPEC_PRESETS } from '../iracing/spec'
import { finishById } from '../three/liveryMaterial'
import type { Game } from '../doc/document'

// The built-in factory paints, and the finishes they get in each sim by name.

export const CAR_PAINTS: CarPaint[] = CAR_PAINT_DATA.map(fromRow)

export const PAINT_MAKES: string[] = [...new Set(CAR_PAINTS.map((p) => p.make))].sort()

/** iRacing: the spec map color (R metallic, G roughness, B clear coat) for the paint type. */
export function iracingSpecFor(type: PaintType): [number, number, number] {
  const p = SPEC_PRESETS.find((x) => x.id === iracingSpecId(type)) ?? SPEC_PRESETS[0]
  return [...p.rgb] as [number, number, number]
}

export function regionIndex(key: RegionKey): number {
  return REGION_COLORS.findIndex((c) => c.key === key)
}

/** What the finish is called in the game, for the dialog. */
export function finishText(game: Game, type: PaintType): string {
  if (game === 'iracing') return `spec map ${SPEC_PRESETS.find((x) => x.id === iracingSpecId(type))?.label ?? 'Gloss paint'}`
  if (game === 'lmu') {
    const r = lmuRegionFor(type)
    return `${REGION_COLORS[regionIndex(r.region)].label.toLowerCase()} region, set to ${finishById(r.finish).label} in LMU's livery showroom`
  }
  if (game === 'acc') return `${(ACC_PRESETS.find((p) => p.id === type) ?? ACC_PRESETS[0]).label} in decals.json or sponsors.json`
  return PAINT_TYPE_LABEL[type]
}
