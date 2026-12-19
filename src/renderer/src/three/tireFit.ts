import * as THREE from 'three'

// Which tire a car wears and where its wheels are, for the tire lettering (tireBrand.ts).

export type TireBrand = 'michelin' | 'goodyear' | 'pirelli' | 'bridgestone' | 'hankook' | 'yokohama' | 'continental'
/** The setting: 'auto' is the game's own tire for the car, 'off' a plain black tire. */
export type TireBrandSetting = TireBrand | 'auto' | 'off'
/** Michelin marks its WEC Hypercar slicks by compound: soft white, medium yellow, hard red, wet blue. */
export type TireCompound = 'soft' | 'medium' | 'hard' | 'wet'
/** 'auto' is the game's look (a compound color on LMU Hypercars), 'plain' the brand's own lettering. */
export type TireCompoundSetting = TireCompound | 'auto' | 'plain'

export const TIRE_COMPOUNDS: Record<TireCompound, { label: string; ink: string }> = {
  soft: { label: 'Soft (white)', ink: '#ecece8' },
  medium: { label: 'Medium (yellow)', ink: '#f4c20d' },
  hard: { label: 'Hard (red)', ink: '#e1262d' },
  wet: { label: 'Wet (light blue)', ink: '#a9dcee' }
}

/** What the tires show: the brand, and a compound color (null for the brand's own lettering). */
export interface TireLook {
  brand: TireBrand
  compound: TireCompound | null
}

/**
 * The tire the game puts on the car. LMU follows the WEC and ELMS: Michelin on Hypercars, LMP3s,
 * GTEs and the Porsche Cup car, Goodyear on LMGT3s and LMP2s. ACC races on Pirelli (the GT World
 * Challenge's tire). iRacing's cars vary: Goodyear on its stock cars, otherwise Michelin, the
 * tire of IMSA's GTP and GTD classes. carName is the template or model name.
 */
export function gameTireBrand(game: string | undefined, carName: string): TireBrand {
  const n = carName.toLowerCase()
  if (game === 'acc') return 'pirelli'
  if (game === 'iracing') return /nascar|cup|xfinity|truck|stock|camaro|mustang|camry|late.?model|arca|supercar/.test(n) && !/gt3|gt4|gtd|porsche/.test(n) ? 'goodyear' : 'michelin'
  if (/(?:^|[^a-z])(gt3|lmgt3)|lmp2|oreca/.test(n)) return 'goodyear'
  return 'michelin'
}

export function resolveTireBrand(setting: TireBrandSetting | undefined, game: string | undefined, carName: string): TireBrand | null {
  const s = setting ?? 'auto'
  if (s === 'off') return null
  return s === 'auto' ? gameTireBrand(game, carName) : s
}

/** True for a part that is a tire: by its role, or (LMU's own materials) by its name. */
export function isTirePart(name: string, role: string): boolean {
  if (role === 'tyre') return true
  return role === 'original' && /tire|tyre/i.test(name) && !/spare|int(?:erior)?[_ ]/i.test(name)
}

/** True for a car LMU puts Michelin's color-coded Hypercar slicks on. */
export function isLmuHypercar(game: string | undefined, carName: string): boolean {
  return (game ?? 'lmu') !== 'acc' && game !== 'iracing' && /hyper|963|499p|9x8|gr0?10|tr010|valkyrie|a424|sc63|v-?series|cadv|m.?hybrid|bmwmh|vw680|vandervell|tipo.?6|scg|007|genesis|gmr/i.test(carName) && !/gt3|lmp2|lmp3|gte/i.test(carName)
}

export function resolveTireLook(brand: TireBrandSetting | undefined, compound: TireCompoundSetting | undefined, game: string | undefined, carName: string): TireLook | null {
  const b = resolveTireBrand(brand, game, carName)
  if (!b) return null
  const c = compound ?? 'auto'
  if (c === 'plain') return { brand: b, compound: null }
  if (c !== 'auto') return { brand: b, compound: c }
  return { brand: b, compound: b === 'michelin' && isLmuHypercar(game, carName) ? 'medium' : null }
}

// ---- Wheels from the tire's vertices ------------------------------------------------------------

export interface WheelFrame {
  /** In the mesh's own space. */
  center: THREE.Vector3
  axis: THREE.Vector3
  /** Across the sidewall, perpendicular to the axis. */
  u: THREE.Vector3
  /** The sidewall's inner (rim) and outer (tread) radius. */
  rIn: number
  rOut: number
}

export const MAX_WHEELS = 8

/**
 * The wheels in a tire mesh: one, or several when a model has its tires in one part (those are
 * split at the widest gap between them until each piece is wheel shaped: round across two axes,
 * narrower along the third).
 */
export function wheelFrames(geometry: THREE.BufferGeometry): WheelFrame[] {
  const pos = geometry.getAttribute('position') as THREE.BufferAttribute | undefined
  if (!pos || pos.count < 24) return []
  const all = new Uint32Array(pos.count)
  for (let i = 0; i < all.length; i++) all[i] = i
  const out: WheelFrame[] = []
  const split = (ids: Uint32Array, depth: number): void => {
    if (out.length >= MAX_WHEELS || ids.length < 24) return
    const lo = [Infinity, Infinity, Infinity]
    const hi = [-Infinity, -Infinity, -Infinity]
    for (const i of ids) {
      for (let k = 0; k < 3; k++) {
        const v = pos.getComponent(i, k)
        if (v < lo[k]) lo[k] = v
        if (v > hi[k]) hi[k] = v
      }
    }
    const ext = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]]
    const order = [0, 1, 2].sort((a, b) => ext[a] - ext[b])
    const [thin, mid, big] = order
    const round = ext[mid] > 0.85 * ext[big] && ext[thin] < 0.8 * ext[mid]
    if (round) {
      const f = frameOf(pos, ids, lo, hi, thin)
      if (f) out.push(f)
      return
    }
    if (depth > 4) return
    // Split along the longest axis at the widest empty gap.
    const vals = Array.from(ids, (i) => pos.getComponent(i, big)).sort((a, b) => a - b)
    let gap = 0
    let at = 0
    for (let i = 1; i < vals.length; i++) {
      const d = vals[i] - vals[i - 1]
      if (d > gap) {
        gap = d
        at = (vals[i] + vals[i - 1]) / 2
      }
    }
    if (gap < 0.05 * ext[big]) return
    const a: number[] = []
    const b: number[] = []
    for (const i of ids) (pos.getComponent(i, big) < at ? a : b).push(i)
    split(Uint32Array.from(a), depth + 1)
    split(Uint32Array.from(b), depth + 1)
  }
  split(all, 0)
  return out
}

function frameOf(pos: THREE.BufferAttribute, ids: Uint32Array, lo: number[], hi: number[], axisIndex: number): WheelFrame | null {
  const center = new THREE.Vector3((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2)
  const axis = new THREE.Vector3().setComponent(axisIndex, 1)
  const u = new THREE.Vector3().setComponent((axisIndex + 1) % 3, 1)
  let rIn = Infinity
  let rOut = 0
  const p = new THREE.Vector3()
  for (const i of ids) {
    p.fromBufferAttribute(pos, i).sub(center)
    p.addScaledVector(axis, -p.dot(axis))
    const r = p.length()
    if (r < rIn) rIn = r
    if (r > rOut) rOut = r
  }
  if (!(rOut > 0) || rIn > 0.95 * rOut) return null
  return { center, axis, u, rIn, rOut }
}

