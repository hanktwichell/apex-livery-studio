import * as THREE from 'three'
import type { Surface } from './decals'
import { createCanvas, ctx2d } from '../doc/document'

// Car parts: the livery surfaces sorted into the panels a designer works on (hood, doors,
// bumpers, wing...). The livery triangles are welded into surfaces (UV islands). Each surface
// goes to a part by its mesh name when that names one, otherwise by where it sits on the car:
// the axles, the cabin (roof, windshield base, rear window base) and the beltline are measured
// from the model itself. A surface that spans several parts (a template that lays the whole
// side out as one island) is cut along the part boundaries. Corrections are kept per model.

/** GT, the Innovative Car (the Garage 56 Camaro) and prototypes. */
export type BodyStyle = 'gt' | 'ic' | 'prototype'

export interface PartGroupDef {
  id: string
  label: string
  /** The name on prototypes, where it differs. */
  protoLabel?: string
  /** One per side of the car. */
  sided: boolean
  /** Body styles that have it (all when unset). */
  styles?: BodyStyle[]
}

/** Front to rear. */
export const PART_GROUPS: PartGroupDef[] = [
  { id: 'hood', label: 'Hood', sided: false, styles: ['gt', 'ic'] },
  { id: 'nose', label: 'Grille', protoLabel: 'Nose', sided: false },
  { id: 'front-bumper', label: 'Front Bumper', sided: false },
  { id: 'splitter', label: 'Splitter', sided: false },
  { id: 'front-quarter', label: 'Front Quarter Panel', sided: true },
  { id: 'mirror', label: 'Mirror', sided: true },
  { id: 'door', label: 'Door', sided: true },
  { id: 'window-trim', label: 'Window Trim', sided: true },
  { id: 'banner', label: 'Windshield Banner', sided: false },
  { id: 'roof', label: 'Roof', sided: false },
  { id: 'wheel-cover', label: 'Wheel Covers', sided: true },
  { id: 'side', label: 'Side Skirt', protoLabel: 'Sidepod', sided: true },
  { id: 'rear-quarter', label: 'Rear Quarter Panel', sided: true },
  { id: 'fin', label: 'Shark Fin', sided: false, styles: ['prototype'] },
  { id: 'engine-cover', label: 'Engine Cover', sided: false, styles: ['prototype'] },
  { id: 'deck-lid', label: 'Rear Deck Lid', sided: false, styles: ['gt', 'ic'] },
  { id: 'rear-wing', label: 'Rear Wing', sided: false },
  { id: 'tail', label: 'Rear Panel', protoLabel: 'Tail', sided: false },
  { id: 'rear-bumper', label: 'Rear Bumper', sided: false, styles: ['gt', 'ic'] },
  { id: 'diffuser', label: 'Diffuser', sided: false },
  { id: 'other', label: 'Other', sided: false }
]

const GROUP_BY_ID = new Map(PART_GROUPS.map((g) => [g.id, g]))

/** A group and side as one key: 'hood', 'door:left'. */
export function partKeyOf(id: string, side: 'left' | 'right' | null): string {
  return GROUP_BY_ID.get(id)?.sided && side ? `${id}:${side}` : id
}

export function partLabel(key: string, style: BodyStyle): string {
  const [id, side] = key.split(':')
  const g = GROUP_BY_ID.get(id)
  if (!g) return key
  const name = style === 'prototype' && g.protoLabel ? g.protoLabel : g.label
  return side ? `${side === 'left' ? 'Left' : 'Right'} ${name}` : name
}

/** Every part key for a body style, front to rear, left before right. */
export function partKeys(style: BodyStyle): string[] {
  const out: string[] = []
  for (const g of PART_GROUPS) {
    if (g.styles && !g.styles.includes(style)) continue
    if (g.sided) out.push(`${g.id}:left`, `${g.id}:right`)
    else out.push(g.id)
  }
  return out
}

export interface CarSurface {
  /** Stable across loads of the same model: corrections are stored under it. */
  key: string
  /** Part key ('door:left'), after the user's corrections. */
  part: string
  /** What the model gave before corrections. */
  auto: string
  /** Triangle indices into the Surface. */
  tris: Uint32Array
  /** Square meters. */
  area: number
  /** The mesh it comes from. */
  mesh: string
}

export interface CarFrame {
  /** Axle positions along the car, 0 rear to 1 front. */
  front: number
  rear: number
  /** Wheel radius, meters. */
  wheel: number
  length: number
  /** Roof, windshield base, rear window base: fractions along the car. */
  roofFront: number
  roofRear: number
  cowl: number
  rearWindow: number
  /** Heights above the ground, meters. */
  roofY: number
  hoodY: number
  deckY: number
  beltY: number
  /** Half widths as a fraction of the car's: the cabin, and the hood or deck between the fenders. */
  cabinW: number
  hoodW: number
}

export interface CarParts {
  style: BodyStyle
  autoStyle: BodyStyle
  surfaces: CarSurface[]
  frame: CarFrame
  /**
   * The car's axes in its own space (after the model matrix): a point's distance along the car
   * from the rear is dot(p, fwd) - fMin, its height y - ground, and across dot(p, right) - rc.
   */
  axes: CarAxes
}

export interface CarAxes {
  fwd: [number, number, number]
  up: [number, number, number]
  right: [number, number, number]
  fMin: number
  ground: number
  rc: number
  halfW: number
}

export interface CarPartsInput {
  surf: Surface
  /** The model's own space to the car's (+x front, +y up, z across) as the viewer shows it. */
  modelMatrix: THREE.Matrix4
  /** Mesh name of each triangle range, in the Surface's order. */
  meshRanges: { name: string; start: number; count: number }[]
  /** Tire boxes in the car's space, for the axles; may be empty. */
  wheels: THREE.Box3[]
  /** The model's and the template's file names: LMU's template names carry the class. */
  name?: string
  /** The user's choice of body style, if any. */
  style?: BodyStyle
  /** The user's corrections: surface key to part key. */
  moves?: Record<string, string>
}

// Mesh names that say which part a mesh is (game models often keep detachable panels apart).
const NAME_HINTS: [RegExp, string][] = [
  [/hood|bonnet/i, 'hood'],
  [/grill|grille/i, 'nose'],
  [/splitter|front.?lip|canard|dive.?plane/i, 'splitter'],
  [/front.?bumper|bumper.?f(ront)?\b|f.?bumper/i, 'front-bumper'],
  [/rear.?bumper|bumper.?r(ear)?\b|r.?bumper/i, 'rear-bumper'],
  [/diffuser/i, 'diffuser'],
  [/mirror/i, 'mirror'],
  [/door/i, 'door'],
  [/banner|sun.?strip|windscreen.?strip/i, 'banner'],
  [/roof|scoop/i, 'roof'],
  [/shark|fin\b/i, 'fin'],
  [/engine.?cover/i, 'engine-cover'],
  [/deck.?lid|trunk|boot.?lid|hatch/i, 'deck-lid'],
  [/rear.?wing|spoiler|end.?plate|swan.?neck|wing.?(pylon|stand|support|mount|end)/i, 'rear-wing'],
  [/skirt|sill|side.?pod/i, 'side'],
  [/wheel.?cover|rim.?cover|aero.?cover|hub.?cap/i, 'wheel-cover'],
  [/window.?trim|pillar/i, 'window-trim'],
  [/fender|quarter|arch/i, 'quarter'],
  [/^nose\b|nose.?cone/i, 'nose'],
  [/^tail\b|rear.?panel|tail.?panel/i, 'tail']
]

function nameHint(name: string): string | null {
  for (const [re, id] of NAME_HINTS) if (re.test(name)) return id
  return null
}

const median = (a: number[]): number => {
  if (!a.length) return NaN
  const s = [...a].sort((x, y) => x - y)
  return s[Math.floor(s.length / 2)]
}

const NS = 80
const NW = 20

export function analyseCar(input: CarPartsInput): CarParts {
  const { surf, modelMatrix } = input
  const n = surf.count
  const e = modelMatrix.elements
  const nm = new THREE.Matrix3().setFromMatrix4(modelMatrix)

  // Car-space corners and averaged normals.
  const car = new Float32Array(n * 9)
  const nrm = new Float32Array(n * 3)
  const v = new THREE.Vector3()
  for (let c = 0; c < n * 3; c++) {
    const x = surf.pos[c * 3]
    const y = surf.pos[c * 3 + 1]
    const z = surf.pos[c * 3 + 2]
    car[c * 3] = e[0] * x + e[4] * y + e[8] * z + e[12]
    car[c * 3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]
    car[c * 3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14]
  }
  for (let t = 0; t < n; t++) {
    const o = t * 9
    v.set(surf.nrm[o] + surf.nrm[o + 3] + surf.nrm[o + 6], surf.nrm[o + 1] + surf.nrm[o + 4] + surf.nrm[o + 7], surf.nrm[o + 2] + surf.nrm[o + 5] + surf.nrm[o + 8])
    v.applyMatrix3(nm).normalize()
    nrm[t * 3] = v.x
    nrm[t * 3 + 1] = v.y
    nrm[t * 3 + 2] = v.z
  }

  // The car's axes: the long one is the length. The rear wing, or failing that the
  // viewer's convention, says which end is the front.
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < car.length; i += 3)
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], car[i + k])
      hi[k] = Math.max(hi[k], car[i + k])
    }
  const alongX = hi[0] - lo[0] >= hi[2] - lo[2]
  let fwd = alongX ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, -1)
  {
    // Upward faces high up near each end: the end with the wing is the rear.
    const ax = alongX ? 0 : 2
    const span = hi[ax] - lo[ax]
    let lowEnd = 0
    let highEnd = 0
    const top = lo[1] + (hi[1] - lo[1]) * 0.72
    for (let t = 0; t < n; t++) {
      if (nrm[t * 3 + 1] < 0.4) continue
      const p = (car[t * 9 + ax] + car[t * 9 + 3 + ax] + car[t * 9 + 6 + ax]) / 3
      const y = (car[t * 9 + 1] + car[t * 9 + 4] + car[t * 9 + 7]) / 3
      if (y < top) continue
      if (p < lo[ax] + span * 0.12) lowEnd++
      else if (p > hi[ax] - span * 0.12) highEnd++
    }
    const lowIsRear = lowEnd > highEnd * 2 && lowEnd > 8
    const highIsRear = highEnd > lowEnd * 2 && highEnd > 8
    if (alongX && highIsRear) fwd = new THREE.Vector3(-1, 0, 0)
    if (!alongX && (lowIsRear || highIsRear)) fwd = new THREE.Vector3(0, 0, lowIsRear ? 1 : -1)
  }
  const up = new THREE.Vector3(0, 1, 0)
  const right = new THREE.Vector3().crossVectors(fwd, up)

  // Frame coordinates per corner: f along the car, y up, r to the right.
  let fMin = Infinity
  let fMax = -Infinity
  let rMin = Infinity
  let rMax = -Infinity
  let yMin = Infinity
  let yMax = -Infinity
  const F = new Float32Array(n * 3)
  const R = new Float32Array(n * 3)
  const Y = new Float32Array(n * 3)
  for (let c = 0; c < n * 3; c++) {
    const x = car[c * 3]
    const y = car[c * 3 + 1]
    const z = car[c * 3 + 2]
    F[c] = x * fwd.x + z * fwd.z
    R[c] = x * right.x + z * right.z
    Y[c] = y
    fMin = Math.min(fMin, F[c])
    fMax = Math.max(fMax, F[c])
    rMin = Math.min(rMin, R[c])
    rMax = Math.max(rMax, R[c])
    yMin = Math.min(yMin, y)
    yMax = Math.max(yMax, y)
  }
  const L = Math.max(1e-6, fMax - fMin)
  const rc = (rMin + rMax) / 2
  const halfW = Math.max(1e-6, (rMax - rMin) / 2)

  // Axles from the tires when there are any.
  let front = 0.79
  let rear = 0.21
  let wheel = 0.072 * L
  let ground = yMin
  const fMid = (fMin + fMax) / 2
  if (input.wheels.length >= 2) {
    const fr: number[] = []
    const rr: number[] = []
    const radii: number[] = []
    let gy = Infinity
    for (const b of input.wheels) {
      const c = b.getCenter(new THREE.Vector3())
      const f = c.x * fwd.x + c.z * fwd.z
      ;(f > fMid ? fr : rr).push((f - fMin) / L)
      radii.push((b.max.y - b.min.y) / 2)
      gy = Math.min(gy, b.min.y)
    }
    if (fr.length && rr.length) {
      front = fr.reduce((a, b) => a + b, 0) / fr.length
      rear = rr.reduce((a, b) => a + b, 0) / rr.length
      wheel = median(radii)
      ground = gy
    }
  }
  const rS = wheel / L

  // Per triangle: position along the car (0 rear, 1 front), height, lateral fraction, normal.
  const S = new Float32Array(n)
  const H = new Float32Array(n)
  const W = new Float32Array(n)
  const NF = new Float32Array(n)
  const NU = new Float32Array(n)
  const NR = new Float32Array(n)
  const area = new Float32Array(n)
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  let total = 0
  for (let t = 0; t < n; t++) {
    const c0 = t * 3
    S[t] = ((F[c0] + F[c0 + 1] + F[c0 + 2]) / 3 - fMin) / L
    H[t] = (Y[c0] + Y[c0 + 1] + Y[c0 + 2]) / 3 - ground
    W[t] = ((R[c0] + R[c0 + 1] + R[c0 + 2]) / 3 - rc) / halfW
    const nx = nrm[t * 3]
    const nz = nrm[t * 3 + 2]
    NF[t] = nx * fwd.x + nz * fwd.z
    NU[t] = nrm[t * 3 + 1]
    NR[t] = nx * right.x + nz * right.z
    a.set(car[t * 9 + 3] - car[t * 9], car[t * 9 + 4] - car[t * 9 + 1], car[t * 9 + 5] - car[t * 9 + 2])
    b.set(car[t * 9 + 6] - car[t * 9], car[t * 9 + 7] - car[t * 9 + 1], car[t * 9 + 8] - car[t * 9 + 2])
    area[t] = a.cross(b).length() / 2
    total += area[t]
  }

  // The body's top: per cell along and across the car, the lowest upward facing surface,
  // which may not rise faster than a body panel does going rearward. Anything well above it
  // (a wing over the deck) is not body.
  const cellMin = new Float32Array(NS * NW).fill(Infinity)
  const cell = (s: number, w: number): number => {
    const i = Math.min(NS - 1, Math.max(0, Math.floor(s * NS)))
    const j = Math.min(NW - 1, Math.max(0, Math.floor(((w + 1) / 2) * NW)))
    return i * NW + j
  }
  for (let t = 0; t < n; t++) {
    if (NU[t] < 0.35) continue
    for (let k = 0; k < 4; k++) {
      const c = t * 3 + Math.min(k, 2)
      const s = k < 3 ? (F[c] - fMin) / L : S[t]
      const w = k < 3 ? (R[c] - rc) / halfW : W[t]
      const h = k < 3 ? Y[c] - ground : H[t]
      const id = cell(s, w)
      if (h < cellMin[id]) cellMin[id] = h
    }
  }
  const top = new Float32Array(NS * NW).fill(NaN)
  const step = 0.02 + 0.4 * (L / NS)
  for (let j = 0; j < NW; j++) {
    let prev = Infinity
    for (let i = NS - 1; i >= 0; i--) {
      const m = cellMin[i * NW + j]
      if (!Number.isFinite(m)) continue
      const tv = Math.min(m, prev + step)
      top[i * NW + j] = tv
      prev = tv
    }
  }
  const topAt = (s: number, w: number): number => top[cell(s, w)]

  // Center line profile: roof, hood and deck heights, and where the cabin starts and ends.
  const prof = new Float32Array(NS).fill(NaN)
  for (let i = 0; i < NS; i++) {
    let m = NaN
    for (let j = 0; j < NW; j++) {
      const wc = ((j + 0.5) / NW) * 2 - 1
      if (Math.abs(wc) > 0.3) continue
      const tv = top[i * NW + j]
      if (Number.isFinite(tv) && !(tv <= m)) m = tv
    }
    prof[i] = m
  }
  const profIn = (s0: number, s1: number): number[] => {
    const out: number[] = []
    for (let i = Math.max(0, Math.floor(s0 * NS)); i <= Math.min(NS - 1, Math.floor(s1 * NS)); i++) if (Number.isFinite(prof[i])) out.push(prof[i])
    return out
  }
  const hood0 = median(profIn(front - 0.04, front + 0.06))
  const deck0 = median(profIn(rear - 0.06, rear + 0.04))
  let roofY = -Infinity
  let roofI = Math.floor(NS / 2)
  for (let i = Math.floor((rear + 0.05) * NS); i <= Math.floor((front - 0.05) * NS); i++)
    if (Number.isFinite(prof[i]) && prof[i] > roofY) {
      roofY = prof[i]
      roofI = i
    }
  const hoodY = Number.isFinite(hood0) ? hood0 : roofY * 0.75
  const deckY = Number.isFinite(deck0) ? deck0 : roofY * 0.75
  if (!Number.isFinite(roofY)) roofY = Math.max(hoodY, deckY)
  const rise = Math.max(0, roofY - Math.max(hoodY, deckY))
  const roofCut = roofY - 0.3 * rise
  let rf = roofI
  while (rf + 1 < NS && prof[rf + 1] >= roofCut) rf++
  let rr = roofI
  while (rr - 1 >= 0 && prof[rr - 1] >= roofCut) rr--
  let cw = rf
  while (cw + 1 < NS && !(prof[cw + 1] <= hoodY + 0.2 * (roofY - hoodY))) cw++
  let rw = rr
  while (rw - 1 >= 0 && !(prof[rw - 1] <= deckY + 0.2 * (roofY - deckY))) rw--
  const roofFront = (rf + 1) / NS
  const roofRear = rr / NS
  const cowl = Math.min(front - 0.02, (cw + 1) / NS)
  const rearWindow = Math.max(rear + 0.02, rw / NS)

  // Cabin width at the middle of the roof, the shoulder below it, the fenders either side of
  // the hood.
  const midS = (roofFront + roofRear) / 2
  let cabinW = 0.55
  {
    const i = Math.min(NS - 1, Math.floor(midS * NS))
    let wMax = 0
    for (let j = 0; j < NW; j++) {
      const tv = top[i * NW + j]
      const wc = Math.abs(((j + 0.5) / NW) * 2 - 1)
      if (Number.isFinite(tv) && tv >= roofY - 0.5 * rise && wc > wMax) wMax = wc
    }
    if (wMax > 0) cabinW = Math.min(0.9, wMax + 1 / NW)
  }
  let beltY = (hoodY + deckY) / 2
  {
    const sh: number[] = []
    for (const s of [midS, (midS + cowl) / 2, (midS + rearWindow) / 2])
      for (let j = 0; j < NW; j++) {
        const wc = Math.abs(((j + 0.5) / NW) * 2 - 1)
        if (wc < cabinW + 0.08 || wc > 0.97) continue
        const tv = topAt(s, ((j + 0.5) / NW) * 2 - 1)
        if (Number.isFinite(tv)) sh.push(tv)
      }
    if (sh.length) beltY = median(sh)
  }
  let hoodW = 0.62
  {
    // The fender crowns: the highest point either side of the center near the front axle.
    let best = -Infinity
    let bestW = 0.8
    for (let j = 0; j < NW; j++) {
      const wc = Math.abs(((j + 0.5) / NW) * 2 - 1)
      if (wc < 0.35) continue
      const tv = topAt(front, ((j + 0.5) / NW) * 2 - 1)
      if (Number.isFinite(tv) && tv > best) {
        best = tv
        bestW = wc
      }
    }
    hoodW = Math.min(0.8, Math.max(0.4, bestW - 0.16))
  }

  // Body style: prototypes have a narrow canopy and a fin on the center line.
  let finArea = 0
  for (let t = 0; t < n; t++)
    if (Math.abs(W[t]) < 0.08 && Math.abs(NR[t]) > 0.8 && H[t] > beltY && S[t] < roofRear + 0.02 && S[t] > rear - 0.1) finArea += area[t]
  const named = [input.name ?? '', ...input.meshRanges.map((r) => r.name)].join(' ')
  // "Template_GT3_...", "Template_HYPER_...", "Template_IC_...": the class settles it.
  const cls = /(?:^|[\\/_\s])(GT3|GTE|HYPER|LMP2|LMP3|IC)(?=[_\s.]|$)/.exec(input.name ?? '')?.[1]
  const autoStyle: BodyStyle = cls
    ? cls === 'IC' ? 'ic' : cls === 'GT3' || cls === 'GTE' ? 'gt' : 'prototype'
    : finArea > 0.04 || cabinW < 0.45 ? 'prototype' : /camaro|garage.?56|nascar/i.test(named) ? 'ic' : 'gt'
  const style = input.style ?? autoStyle
  // Closed bodies: GT and the Innovative Car.
  const gt = style !== 'prototype'

  const frame: CarFrame = { front, rear, wheel, length: L, roofFront, roofRear, cowl, rearWindow, roofY, hoodY, deckY, beltY, cabinW, hoodW }

  // Door edges: the front at the windshield base, the rear by the B pillar.
  const doorFront = Math.min(cowl + 0.01, front - 1.05 * rS)
  const doorRear = Math.max(rear + 1.3 * rS, roofRear + 0.3 * (roofFront - roofRear) * (gt ? 1 : 0))
  const bumperFront = front + 0.6 * (1 - front)
  const bumperRear = rear * 0.4

  const sideOf = (t: number): string => (W[t] >= 0 ? 'right' : 'left')
  const sided = (id: string, t: number): string => `${id}:${sideOf(t)}`

  const sideRules = (t: number): string => {
    const s = S[t]
    const h = H[t]
    const aw = Math.abs(W[t])
    if (h > beltY + 0.03 && s >= rearWindow - 0.01 && s <= cowl + 0.01 && aw <= cabinW + 0.3) return sided('window-trim', t)
    if (s > front + 1.05 * rS) return 'front-bumper'
    if (s < rear - 1.05 * rS) return gt ? 'rear-bumper' : 'tail'
    if (s > rear + 1.0 * rS && s < front - 1.0 * rS && h < 0.9 * wheel) return sided('side', t)
    if (s >= doorFront) return sided('front-quarter', t)
    if (s >= doorRear) return sided('door', t)
    return sided('rear-quarter', t)
  }

  const classify = (t: number): string => {
    const s = S[t]
    const h = H[t]
    const w = W[t]
    const aw = Math.abs(w)
    const nf = NF[t]
    const nu = NU[t]
    const nside = NR[t] * Math.sign(w || 1)
    // Wheel covers: on the outside of the car inside a wheel's circle.
    for (const ax of [front, rear]) {
      const d = Math.hypot((s - ax) * L, h - wheel)
      if (d < 0.95 * wheel && aw > 0.6 && nside > 0.5) return sided('wheel-cover', t)
    }
    // Rear wing: at the back, well above the body.
    const bt = topAt(s, w)
    if (s < rear + 0.5 * rS && Number.isFinite(bt) && h > bt + 0.07) return 'rear-wing'
    // Shark fin: upright on the center line behind the cockpit.
    if (!gt && aw < 0.12 && Math.abs(NR[t]) > 0.7 && h > beltY && s < roofRear + 0.02 && s > rear - 0.1) return 'fin'
    // Mirrors: out past the cabin near the windshield base, above the body.
    if (s > cowl - 0.14 && s < cowl + 0.1 && aw > cabinW + 0.15 && h > beltY - 0.08 && h < roofY - 0.05 && Number.isFinite(bt) && h > bt + 0.04) return sided('mirror', t)

    const down = -nu
    const back = -nf
    const lat = Math.abs(NR[t])
    const most = Math.max(nu, nf, back, down, lat)
    if (most === down && down > 0.4) {
      if (s > front && h < 0.35 * wheel) return 'splitter'
      if (s < rear && h < 0.5 * wheel) return 'diffuser'
      return 'other'
    }
    if (most === nu) {
      if (s >= cowl) {
        if (gt && s > bumperFront) return 'front-bumper'
        if (aw < hoodW) return gt ? 'hood' : 'nose'
        return s > front + 1.05 * rS ? 'front-bumper' : sided('front-quarter', t)
      }
      if (s >= roofFront) {
        if (aw < cabinW) return 'banner'
        return s >= doorFront ? sided('front-quarter', t) : sided('door', t)
      }
      if (s >= roofRear) {
        if (aw <= cabinW + 0.05) return 'roof'
        return s >= doorRear ? sided('door', t) : sided('rear-quarter', t)
      }
      if (s >= rearWindow) {
        if (aw <= cabinW) return gt ? (h > (roofY + deckY) / 2 ? 'roof' : 'deck-lid') : 'engine-cover'
        return sided('rear-quarter', t)
      }
      if (gt && s < bumperRear) return 'rear-bumper'
      if (aw < (gt ? hoodW : 0.55)) return gt ? 'deck-lid' : 'engine-cover'
      return s < rear - 1.05 * rS ? (gt ? 'rear-bumper' : 'tail') : sided('rear-quarter', t)
    }
    if (most === nf && s > front) {
      if (h < 0.35 * wheel) return 'splitter'
      if (aw < 0.45) return 'nose'
      return 'front-bumper'
    }
    if (most === back && s < rear) {
      if (h < 0.45 * wheel) return 'diffuser'
      if (!gt) return 'tail'
      return h > deckY * 0.75 ? 'tail' : 'rear-bumper'
    }
    return sideRules(t)
  }

  // Weld corners (position and UV) into points; triangles sharing an edge are one surface.
  const tol = L * 2e-4
  const pid = new Int32Array(n * 3)
  {
    const points = new Map<string, number>()
    for (let c = 0; c < n * 3; c++) {
      const k = `${Math.round(car[c * 3] / tol)},${Math.round(car[c * 3 + 1] / tol)},${Math.round(car[c * 3 + 2] / tol)},${Math.round(surf.uv[c * 2] * 4)},${Math.round(surf.uv[c * 2 + 1] * 4)}`
      let id = points.get(k)
      if (id === undefined) {
        id = points.size
        points.set(k, id)
      }
      pid[c] = id
    }
  }
  const parent = new Int32Array(n)
  for (let t = 0; t < n; t++) parent[t] = t
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]]
      x = parent[x]
    }
    return x
  }
  const nbr: number[][] = Array.from({ length: n }, () => [])
  {
    const edges = new Map<number, number>()
    const P = 2 ** 26
    for (let t = 0; t < n; t++)
      for (let k = 0; k < 3; k++) {
        const p = pid[t * 3 + k]
        const q = pid[t * 3 + ((k + 1) % 3)]
        if (p === q) continue
        const key = Math.min(p, q) * P + Math.max(p, q)
        const o = edges.get(key)
        if (o === undefined) edges.set(key, t)
        else {
          nbr[t].push(o)
          nbr[o].push(t)
          const ra = find(t)
          const rb = find(o)
          if (ra !== rb) parent[ra] = rb
        }
      }
  }

  // Mesh of each triangle, and what its name says.
  const meshOf = new Int32Array(n)
  const hints: (string | null)[] = []
  input.meshRanges.forEach((m, i) => {
    hints.push(nameHint(m.name))
    for (let t = m.start; t < m.start + m.count && t < n; t++) meshOf[t] = i
  })

  const pieces = new Map<number, number[]>()
  for (let t = 0; t < n; t++) {
    const r = find(t)
    let list = pieces.get(r)
    if (!list) pieces.set(r, (list = []))
    list.push(t)
  }

  const label = new Array<string>(n)
  const surfaces: CarSurface[] = []
  const meshName = (t: number): string => input.meshRanges[meshOf[t]]?.name || 'Mesh'
  const hintPart = (id: string, t: number, list: number[]): string => {
    if (id === 'quarter') {
      const s = list.reduce((acc, i) => acc + S[i] * area[i], 0) / Math.max(1e-9, list.reduce((acc, i) => acc + area[i], 0))
      return sided(s > (front + rear) / 2 ? 'front-quarter' : 'rear-quarter', t)
    }
    if (id === 'hood' && !gt) return 'nose'
    if ((id === 'deck-lid' || id === 'rear-bumper') && !gt) return id === 'deck-lid' ? 'engine-cover' : 'tail'
    if ((id === 'engine-cover' || id === 'fin') && gt) return id === 'fin' ? 'roof' : 'deck-lid'
    return GROUP_BY_ID.get(id)?.sided ? sided(id, t) : id
  }

  for (const list of pieces.values()) {
    list.sort((x, y) => x - y)
    let pieceArea = 0
    let wSum = 0
    for (const t of list) {
      pieceArea += area[t]
      wSum += W[t] * area[t]
    }
    const first = list[0]
    const key = `${first}:${list.length}`
    // A mesh whose name says what it is.
    const hint = hints[meshOf[first]]
    if (hint && list.every((t) => meshOf[t] === meshOf[first])) {
      const mid = list[Math.floor(list.length / 2)]
      // Sided parts take the side of the piece as a whole.
      const part = hintPart(hint, W[mid] === 0 ? first : mid, list)
      const fixed = part.includes(':') ? `${part.split(':')[0]}:${wSum >= 0 ? 'right' : 'left'}` : part
      for (const t of list) label[t] = fixed
      surfaces.push({ key, part: fixed, auto: fixed, tris: Uint32Array.from(list), area: pieceArea, mesh: meshName(first) })
      continue
    }
    for (const t of list) label[t] = classify(t)
    // Mostly one part, or small: all of it (a vent on the hood is hood).
    const share = new Map<string, number>()
    for (const t of list) share.set(label[t], (share.get(label[t]) ?? 0) + area[t])
    let best = ''
    let bestA = -1
    for (const [k, ar] of share)
      if (ar > bestA) {
        best = k
        bestA = ar
      }
    if (bestA >= 0.7 * pieceArea || pieceArea < 0.012 * total) {
      // A sided part on a piece centered on one side takes that side.
      const whole = best.includes(':') ? `${best.split(':')[0]}:${wSum >= 0 ? 'right' : 'left'}` : best
      for (const t of list) label[t] = whole
      surfaces.push({ key, part: whole, auto: whole, tris: Uint32Array.from(list), area: pieceArea, mesh: meshName(first) })
      continue
    }
    // Spans several parts: tidy the edges, then cut it where the part changes.
    for (let pass = 0; pass < 2; pass++) {
      const next = list.map((t) => {
        const votes = new Map<string, number>([[label[t], area[t] * 1.01]])
        for (const o of nbr[t]) votes.set(label[o], (votes.get(label[o]) ?? 0) + area[o])
        let lb = label[t]
        let va = -1
        for (const [k, ar] of votes)
          if (ar > va) {
            lb = k
            va = ar
          }
        return lb
      })
      list.forEach((t, i) => (label[t] = next[i]))
    }
    const seen = new Set<number>()
    for (const t0 of list) {
      if (seen.has(t0)) continue
      const part = label[t0]
      const comp: number[] = []
      const stack = [t0]
      seen.add(t0)
      while (stack.length) {
        const t = stack.pop()!
        comp.push(t)
        for (const o of nbr[t])
          if (!seen.has(o) && label[o] === part) {
            seen.add(o)
            stack.push(o)
          }
      }
      comp.sort((x, y) => x - y)
      let ar = 0
      for (const t of comp) ar += area[t]
      surfaces.push({ key: `${key}:${part}:${comp[0]}`, part, auto: part, tris: Uint32Array.from(comp), area: ar, mesh: meshName(comp[0]) })
    }
  }

  // Slivers left by a cut join the neighbor they share the most edge with.
  const bySurface = new Int32Array(n).fill(-1)
  surfaces.forEach((sf, i) => sf.tris.forEach((t) => (bySurface[t] = i)))
  const keep = surfaces.map((sf) => sf.area >= total * 0.0004 || !sf.key.includes(':', sf.key.indexOf(':') + 1))
  surfaces.forEach((sf, i) => {
    if (keep[i]) return
    const votes = new Map<number, number>()
    for (const t of sf.tris)
      for (const o of nbr[t]) {
        const j = bySurface[o]
        if (j !== i && keep[j]) votes.set(j, (votes.get(j) ?? 0) + 1)
      }
    let target = -1
    let most = 0
    for (const [j, c] of votes)
      if (c > most) {
        target = j
        most = c
      }
    if (target < 0) {
      keep[i] = true
      return
    }
    const into = surfaces[target]
    const merged = new Uint32Array(into.tris.length + sf.tris.length)
    merged.set(into.tris)
    merged.set(sf.tris, into.tris.length)
    into.tris = merged
    into.area += sf.area
    sf.tris.forEach((t) => (bySurface[t] = target))
  })
  const out = surfaces.filter((_, i) => keep[i])

  const moves = input.moves ?? {}
  const valid = new Set(partKeys(style))
  for (const sf of out) {
    if (!valid.has(sf.auto)) sf.auto = sf.part = 'other'
    const m = moves[sf.key]
    if (m && valid.has(m)) sf.part = m
  }
  const axes: CarAxes = { fwd: [fwd.x, fwd.y, fwd.z], up: [0, 1, 0], right: [right.x, right.y, right.z], fMin, ground, rc, halfW }
  return { style, autoStyle, surfaces: out, frame, axes }
}

/**
 * The surfaces' UV triangles filled in white on a document-sized canvas (or `scale` times
 * that), grown by `pad` pixels.
 */
export function drawSurfaces(surf: Surface, list: CarSurface[], width: number, height: number, pad = 2, scale = 1): HTMLCanvasElement {
  const canvas = createCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)))
  const g = ctx2d(canvas)
  g.scale(scale, scale)
  g.fillStyle = '#fff'
  g.strokeStyle = '#fff'
  g.lineWidth = (pad * 2) / scale
  g.lineJoin = 'round'
  const uv = surf.uv
  let count = 0
  g.beginPath()
  for (const sf of list)
    for (const t of sf.tris) {
      const o = t * 6
      g.moveTo(uv[o], uv[o + 1])
      g.lineTo(uv[o + 2], uv[o + 3])
      g.lineTo(uv[o + 4], uv[o + 5])
      g.closePath()
      if (++count % 4000 === 0) {
        g.fill()
        if (pad > 0) g.stroke()
        g.beginPath()
      }
    }
  g.fill()
  if (pad > 0) g.stroke()
  return canvas
}

/** Each livery mesh's triangle range, in the order the Surface takes them. */
export function meshRanges(meshes: THREE.Mesh[], channel: 0 | 1, nameOf: (mesh: THREE.Mesh) => string): CarPartsInput['meshRanges'] {
  const out: CarPartsInput['meshRanges'] = []
  let start = 0
  for (const mesh of meshes) {
    const g = mesh.geometry
    if (!g.getAttribute('position') || !g.getAttribute(channel === 1 ? 'uv1' : 'uv')) continue
    const count = Math.floor((g.index ? g.index.count : g.getAttribute('position').count) / 3)
    out.push({ name: nameOf(mesh), start, count })
    start += count
  }
  return out
}

/** Boxes of the given meshes in the car's space (the model's own space through its matrix). */
export function carBoxes(root: THREE.Object3D, modelMatrix: THREE.Matrix4, meshes: THREE.Mesh[]): THREE.Box3[] {
  root.updateMatrixWorld(true)
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert()
  return meshes.map((mesh) => {
    const g = mesh.geometry
    if (!g.boundingBox) g.computeBoundingBox()
    const m = new THREE.Matrix4().multiplyMatrices(modelMatrix, new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld))
    return g.boundingBox!.clone().applyMatrix4(m)
  })
}
