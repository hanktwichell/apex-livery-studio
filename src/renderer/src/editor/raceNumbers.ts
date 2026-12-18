import * as THREE from 'three'
import type { BodyStyle, CarParts } from '../three/carParts'
import type { Surface, SurfaceHit } from '../three/decals'

// Race Numbers: one number placed at the spots series put them (both sides, the nose or hood, the
// roof, a prototype's fin), found on the loaded 3D car from its parts. The layers are linked race
// number type layers, so a change to one is a change to all.

export type NumberSpotId = 'side:left' | 'side:right' | 'nose' | 'roof' | 'fin:left' | 'fin:right'

/** Where a number on the top of the car is read from: the top of the digits points away from there. */
export type ReadFrom = 'front' | 'rear' | 'left' | 'right'

/** Team Set's spots for driver names (one board each side) and the team name on the windshield banner. */
export type NameSpotId = 'name:left' | 'name:right' | 'banner' | 'rail:left' | 'rail:right' | 'stack:left' | 'stack:right'

type Face = 'left' | 'right' | 'top' | 'front'

export interface NumberSpotDef {
  id: NumberSpotId | NameSpotId
  label: string
  protoLabel?: string
  face: Face
  /** Parts to look in, best first. */
  parts: (style: BodyStyle) => string[]
  /** Prototypes only. */
  proto?: boolean
  /** Off unless asked for. */
  optional?: boolean
  /** Where on the part, from its bottom (0) to its top (1): the middle when unset. */
  at?: number
  /** Degrees a face may turn from the spot's before it counts as a crease (62 when unset). */
  crease?: number
  /** Use the first part on the list that has a spot, even when a later one has more room. */
  firstFound?: boolean
  /** Keep to this share of the part's height round `at` (a thin strip such as a roof rail). */
  band?: number
  /** Where along the part the spot's middle goes (model units along its length), and how far from it it may be. */
  target?: { along: number; slack: number }
  /** `at` on a prototype, when it differs. */
  protoAt?: number
  /** How much being near the part's middle counts against room (0.6 when unset). */
  center?: number
}

export const NUMBER_SPOTS: NumberSpotDef[] = [
  { id: 'side:left', label: 'Left Side (stock cars)', face: 'left', parts: () => ['door:left', 'side:left', 'front-quarter:left', 'rear-quarter:left'] },
  { id: 'side:right', label: 'Right Side (stock cars)', face: 'right', parts: () => ['door:right', 'side:right', 'front-quarter:right', 'rear-quarter:right'] },
  { id: 'nose', label: 'Hood', protoLabel: 'Nose', face: 'top', parts: (s) => (s === 'prototype' ? ['nose', 'hood', 'front-bumper'] : ['hood', 'nose', 'front-bumper']) },
  { id: 'roof', label: 'Roof', face: 'top', parts: () => ['roof', 'banner'] },
  { id: 'fin:left', label: 'Fin, Left', face: 'left', parts: () => ['fin'], proto: true },
  { id: 'fin:right', label: 'Fin, Right', face: 'right', parts: () => ['fin'], proto: true }
]

/**
 * Driver name boards go high on the door (or the cockpit side), above where the number goes; the
 * team name goes on the windshield banner, read from the front.
 */
export const NAME_SPOTS: NumberSpotDef[] = [
  { id: 'name:left', label: 'Left Name Board', face: 'left', parts: () => ['door:left', 'window-trim:left', 'side:left', 'rear-quarter:left'], at: 0.8, firstFound: true },
  { id: 'name:right', label: 'Right Name Board', face: 'right', parts: () => ['door:right', 'window-trim:right', 'side:right', 'rear-quarter:right'], at: 0.8, firstFound: true },
  // A banner strip curves round the top of the windshield: names follow it, as a sticker would.
  { id: 'banner', label: 'Windshield Banner', face: 'front', parts: () => ['banner'], crease: 80 }
]

/**
 * Where race cars carry their drivers' names: along the roof rail above the side windows on a GT,
 * high on the door above the window on a prototype. Glass and openings are kept clear of.
 */
export const RAIL_SPOTS: NumberSpotDef[] = [
  { id: 'rail:left', label: 'Left Roof Rail', protoLabel: 'Left Door Top', face: 'left', parts: () => ['window-trim:left', 'door:left'], at: 0.99, protoAt: 0.8, band: 0.12, center: 2.5, firstFound: true, crease: 70 },
  { id: 'rail:right', label: 'Right Roof Rail', protoLabel: 'Right Door Top', face: 'right', parts: () => ['window-trim:right', 'door:right'], at: 0.99, protoAt: 0.8, band: 0.12, center: 2.5, firstFound: true, crease: 70 }
]

/** A prototype's drivers, one per line, on the door above its window. */
export const STACK_SPOTS: NumberSpotDef[] = [
  { id: 'stack:left', label: 'Left Door, Above the Window', face: 'left', parts: () => ['door:left', 'window-trim:left'], at: 0.95, band: 0.1, center: 2.5, firstFound: true, crease: 70 },
  { id: 'stack:right', label: 'Right Door, Above the Window', face: 'right', parts: () => ['door:right', 'window-trim:right'], at: 0.95, band: 0.1, center: 2.5, firstFound: true, crease: 70 }
]

export function spotLabel(d: NumberSpotDef, style: BodyStyle): string {
  return style === 'prototype' && d.protoLabel ? d.protoLabel : d.label
}

/** A spot found on the car: where the number's middle goes and how it stands there (model space). */
export interface SpotAnchor {
  hit: SurfaceHit
  /** The way the top of the digits points, before it is laid flat on the surface. */
  up: THREE.Vector3
  /** Room for the digits on the part (model units): their height and their width. */
  room: { h: number; w: number }
  /** The tallest number (its whole picture, `aspect` wide) that meets no sharp crease there. */
  flat: number
  /** The part the spot was found on. */
  part: string
  /** How big a number the spot takes (model units, for comparing spots). */
  size: number
}

const tmpA = new THREE.Vector3()
const tmpB = new THREE.Vector3()

/** Weighted quantile of values with weights. */
function quantile(vals: number[], weights: number[], q: number): number {
  const idx = vals.map((_, i) => i).sort((a, b) => vals[a] - vals[b])
  const total = weights.reduce((a, b) => a + b, 0)
  let acc = 0
  for (const i of idx) {
    acc += weights[i]
    if (acc >= total * q) return vals[i]
  }
  return vals[idx[idx.length - 1]]
}

/**
 * Finds a number spot on the car among the part's faces that face the right way (out to the side,
 * or up): near the middle of them, where a number of `aspect` (width over height) can be biggest
 * without crossing a sharp crease. Also gives the room the part has for the digits. `probe` only
 * checks there is such a part (the anchor's spot is then rough). `only` looks in that part alone.
 * `covered` says when another part of the model (a light panel, a mirror) sits over a point.
 */
export function findSpot(surf: Surface, parts: CarParts, modelMatrix: THREE.Matrix4, def: NumberSpotId | NumberSpotDef, readFrom: ReadFrom = 'left', aspect = 1.4, probe = false, only?: string, covered?: (p: THREE.Vector3, n: THREE.Vector3) => boolean): SpotAnchor | null {
  const spot = typeof def === 'string' ? [...NUMBER_SPOTS, ...NAME_SPOTS, ...RAIL_SPOTS, ...STACK_SPOTS].find((s) => s.id === def)! : def
  const at = Math.max(0.05, Math.min(0.99, (parts.style === 'prototype' ? spot.protoAt : undefined) ?? spot.at ?? 0.5))
  // The car's directions in the model's own space.
  const inv = new THREE.Matrix3().setFromMatrix4(modelMatrix).invert()
  const dir = (a: [number, number, number]): THREE.Vector3 => new THREE.Vector3(...a).applyMatrix3(inv).normalize()
  const fwd = dir(parts.axes.fwd)
  const up = dir(parts.axes.up)
  const right = dir(parts.axes.right)
  const facing = spot.face === 'top' ? up : spot.face === 'front' ? fwd : spot.face === 'right' ? right : right.clone().negate()
  // A windshield banner leans back, so it faces up as much as forward.
  const minDot = spot.face === 'top' ? 0.55 : spot.face === 'front' ? 0.25 : 0.45
  // Every part on the list is tried: the first one is used unless a later one takes a number half
  // as big again (a strongly curved door, with a flat sidepod below it).
  const found: { a: SpotAnchor; size: number }[] = []
  for (const part of only ? [only] : spot.parts(parts.style)) {
    if (spot.firstFound && found.length) break
    const tris: number[] = []
    const areas: number[] = []
    for (const sf of parts.surfaces) {
      if (sf.part !== part) continue
      for (const t of sf.tris) {
        const o = t * 9
        const n = tmpA.set(surf.nrm[o] + surf.nrm[o + 3] + surf.nrm[o + 6], surf.nrm[o + 1] + surf.nrm[o + 4] + surf.nrm[o + 7], surf.nrm[o + 2] + surf.nrm[o + 5] + surf.nrm[o + 8]).normalize()
        if (n.dot(facing) < minDot) continue
        const a = tmpA.set(surf.pos[o + 3] - surf.pos[o], surf.pos[o + 4] - surf.pos[o + 1], surf.pos[o + 5] - surf.pos[o + 2])
        const b = tmpB.set(surf.pos[o + 6] - surf.pos[o], surf.pos[o + 7] - surf.pos[o + 1], surf.pos[o + 8] - surf.pos[o + 2])
        const area = a.cross(b).length() / 2
        if (!(area > 0)) continue
        tris.push(t)
        areas.push(area)
      }
    }
    if (tris.length < 3) continue
    if (probe) {
      const t = tris[0]
      return { hit: { tri: t, point: new THREE.Vector3(), normal: facing.clone(), x: 0, y: 0 }, up: up.clone(), room: { h: 0, w: 0 }, flat: 0, part, size: 0 }
    }
    const centers = tris.map((t) => {
      const o = t * 9
      return new THREE.Vector3((surf.pos[o] + surf.pos[o + 3] + surf.pos[o + 6]) / 3, (surf.pos[o + 1] + surf.pos[o + 4] + surf.pos[o + 7]) / 3, (surf.pos[o + 2] + surf.pos[o + 5] + surf.pos[o + 8]) / 3)
    })
    // The digits' up and across directions on this spot.
    let digitUp: THREE.Vector3
    if (spot.face !== 'top') digitUp = up.clone()
    else if (readFrom === 'front') digitUp = fwd.clone().negate()
    else if (readFrom === 'rear') digitUp = fwd.clone()
    else if (readFrom === 'left') digitUp = right.clone()
    else digitUp = right.clone().negate()
    const across = spot.face === 'top' ? new THREE.Vector3().crossVectors(digitUp, up).normalize() : spot.face === 'front' ? right.clone() : fwd.clone()
    // The part's middle half: a few stray faces at its edges should not pull the number off it.
    const along = (v: THREE.Vector3): number[] => centers.map((c) => c.dot(v))
    const pu = along(digitUp)
    const pa = along(across)
    // The part's extent from its corners (a few large faces have their middles well inside it).
    const vu: number[] = []
    const va: number[] = []
    const vw: number[] = []
    for (let i = 0; i < tris.length; i++) {
      const o = tris[i] * 9
      for (let j = 0; j < 3; j++) {
        tmpB.set(surf.pos[o + j * 3], surf.pos[o + j * 3 + 1], surf.pos[o + j * 3 + 2])
        vu.push(tmpB.dot(digitUp))
        va.push(tmpB.dot(across))
        vw.push(areas[i] / 3)
      }
    }
    const u0 = quantile(vu, vw, 0.04)
    const u1 = quantile(vu, vw, 0.96)
    const a0 = quantile(va, vw, 0.04)
    const a1 = quantile(va, vw, 0.96)
    const mu = quantile(pu, areas, at)
    const ma = spot.target ? spot.target.along : quantile(pa, areas, 0.5)
    const room = { h: Math.max(1e-6, u1 - u0), w: Math.max(1e-6, a1 - a0) }
    // Where the number can sit: near the middle of the part, where the most of it lies on faces
    // that turn less than 55 degrees from the face under its middle (a sticker can't follow a
    // sharp crease, so a number across one would be cut off there).
    const span = Math.hypot(room.h, room.w)
    const mid = centers[0].clone().multiplyScalar(0)
    let wsum = 0
    for (let i = 0; i < tris.length; i++) {
      mid.addScaledVector(centers[i], areas[i])
      wsum += areas[i]
    }
    mid.multiplyScalar(1 / wsum)
    const near: number[] = []
    const nearC: THREE.Vector3[] = []
    const nearN: THREE.Vector3[] = []
    const nearA: number[] = []
    for (let t = 0; t < surf.count; t++) {
      const o = t * 9
      const c = new THREE.Vector3((surf.pos[o] + surf.pos[o + 3] + surf.pos[o + 6]) / 3, (surf.pos[o + 1] + surf.pos[o + 4] + surf.pos[o + 7]) / 3, (surf.pos[o + 2] + surf.pos[o + 5] + surf.pos[o + 8]) / 3)
      if (c.distanceTo(mid) > span * 1.2) continue
      near.push(t)
      tmpA.set(surf.pos[o + 3] - surf.pos[o], surf.pos[o + 4] - surf.pos[o + 1], surf.pos[o + 5] - surf.pos[o + 2])
      tmpB.set(surf.pos[o + 6] - surf.pos[o], surf.pos[o + 7] - surf.pos[o + 1], surf.pos[o + 8] - surf.pos[o + 2])
      nearA.push(tmpA.cross(tmpB).length() / 2)
      nearC.push(c, new THREE.Vector3(surf.pos[o], surf.pos[o + 1], surf.pos[o + 2]), new THREE.Vector3(surf.pos[o + 3], surf.pos[o + 4], surf.pos[o + 5]), new THREE.Vector3(surf.pos[o + 6], surf.pos[o + 7], surf.pos[o + 8]))
      nearN.push(new THREE.Vector3(surf.nrm[o] + surf.nrm[o + 3] + surf.nrm[o + 6], surf.nrm[o + 1] + surf.nrm[o + 4] + surf.nrm[o + 7], surf.nrm[o + 2] + surf.nrm[o + 5] + surf.nrm[o + 8]).normalize())
    }
    const ul = quantile(pu, areas, Math.max(0, at - 0.3))
    const uh = quantile(pu, areas, Math.min(1, at + 0.3))
    const al = spot.target ? spot.target.along - spot.target.slack : quantile(pa, areas, 0.2)
    const ah = spot.target ? spot.target.along + spot.target.slack : quantile(pa, areas, 0.8)
    const cand: number[] = []
    for (let i = 0; i < tris.length; i++) if (pu[i] >= ul && pu[i] <= uh && pa[i] >= al && pa[i] <= ah) cand.push(i)
    if (spot.band) {
      const keep = cand.filter((i) => Math.abs(pu[i] - mu) <= spot.band! * room.h)
      cand.length = 0
      cand.push(...keep)
    }
    if (!cand.length) for (let i = 0; i < tris.length; i++) cand.push(i)
    const stepC = Math.max(1, Math.floor(cand.length / 300))
    const cos = Math.cos(THREE.MathUtils.degToRad(spot.crease ?? 62))
    const scored: { i: number; score: number; fit: number; flat: number; n: THREE.Vector3 }[] = []
    const d = new THREE.Vector3()
    for (let k = 0; k < cand.length; k += stepC) {
      const i = cand[k]
      const c = centers[i]
      const o = tris[i] * 9
      const n = tmpA.set(surf.nrm[o] + surf.nrm[o + 3] + surf.nrm[o + 6], surf.nrm[o + 1] + surf.nrm[o + 4] + surf.nrm[o + 7], surf.nrm[o + 2] + surf.nrm[o + 5] + surf.nrm[o + 8]).normalize()
      // The biggest picture height whose footprint (aspect wide) has no more than a little of it on
      // faces turned away (a door handle is fine, the crease into a sidepod top is not).
      const bad: [number, number][] = []
      const good: [number, number][] = []
      for (let j = 0; j < near.length; j++) {
        const dot = nearN[j].dot(n)
        if (dot < -0.3) continue
        let lim = Infinity
        // The face's nearest corner (or middle) to the spot.
        for (let q = 0; q < 4; q++) {
          d.subVectors(nearC[j * 4 + q], c)
          const depth = d.dot(n)
          if (Math.abs(depth) > span * 0.25) continue
          const du = Math.abs(d.dot(digitUp))
          const da = Math.abs(d.dot(across))
          lim = Math.min(lim, Math.max(2 * du, (2 * da) / aspect))
        }
        if (lim < Infinity) (dot >= cos ? good : bad).push([lim, nearA[j]])
      }
      bad.sort((x, y) => x[0] - y[0])
      let flat = Infinity
      let cum = 0
      for (const [lim, area] of bad) {
        cum += area
        if (cum > 0.05 * lim * lim * aspect) {
          flat = lim
          break
        }
      }
      // And no further than the surface goes (the top edge of a fin, a window opening).
      good.sort((x, y) => x[0] - y[0])
      cum = 0
      for (const [lim, area] of good) {
        if (lim >= flat) break
        if (cum > 0 && cum < 0.75 * lim * lim * aspect) {
          flat = lim
          break
        }
        cum += area
      }
      const fit = Math.min(flat, room.h * 0.62, (room.w * 0.62) / aspect)
      const off = Math.hypot((pu[i] - mu) / room.h, (pa[i] - ma) / room.w)
      const score = fit * Math.max(0.02, 1 - (spot.center ?? 0.6) * off)
      scored.push({ i, score, fit, flat, n: n.clone() })
    }
    // The best few spots checked for parts of the model over them (glass, a light panel) and for
    // openings and edges, which the faces alone don't show: the number is made small enough to
    // stay on the body.
    scored.sort((x, y) => y.score - x.score)
    if (covered) {
      for (const sc of scored.slice(0, 20)) {
        const c = centers[sc.i]
        const h = sc.fit
        const w = sc.fit * aspect
        // Samples over the footprint, nearest the middle first; a few covered ones are fine (a door
        // handle), more than a tenth of those inside a size limits the size.
        const samples: { l: number; q: THREE.Vector3 }[] = []
        for (let gy = -4; gy <= 4; gy++)
          for (let gx = -4; gx <= 4; gx++) {
            const du = (gy / 4) * h * 0.5
            const da = (gx / 4) * w * 0.5
            samples.push({ l: Math.max(2 * Math.abs(du), (2 * Math.abs(da)) / aspect), q: c.clone().addScaledVector(digitUp, du).addScaledVector(across, da) })
          }
        samples.sort((x, y) => x.l - y.l)
        let lim = Infinity
        let hidden = 0
        for (let k = 0; k < samples.length; k++) {
          if (covered(samples[k].q, sc.n)) hidden++
          if (k >= 8 && hidden > Math.max(2, (k + 1) * 0.12)) {
            lim = samples[k].l
            break
          }
        }
        if (lim < Infinity) {
          const fit = Math.min(sc.fit, lim * 0.9)
          sc.score *= fit / Math.max(1e-9, sc.fit)
          sc.flat = Math.min(sc.flat, lim * 0.9)
          sc.fit = fit
        }
      }
      scored.sort((x, y) => y.score - x.score)
    }
    const best = scored[0].i
    const bestScore = scored[0].score
    const bestFlat = scored[0].flat
    const t = tris[best]
    const o = t * 9
    const normal = new THREE.Vector3(surf.nrm[o] + surf.nrm[o + 3] + surf.nrm[o + 6], surf.nrm[o + 1] + surf.nrm[o + 4] + surf.nrm[o + 7], surf.nrm[o + 2] + surf.nrm[o + 5] + surf.nrm[o + 8]).normalize()
    const u = surf.uv
    const hit: SurfaceHit = { tri: t, point: centers[best].clone(), normal, x: (u[t * 6] + u[t * 6 + 2] + u[t * 6 + 4]) / 3, y: (u[t * 6 + 1] + u[t * 6 + 3] + u[t * 6 + 5]) / 3 }
    found.push({ a: { hit, up: digitUp, room, flat: bestFlat, part, size: Math.max(0, bestScore) }, size: Math.max(0, bestScore) })
  }
  if (!found.length) return null
  let pick = found[0]
  for (const f of found.slice(1)) if (f.size > pick.size * 1.5 && f.size > found[0].size * 1.5) pick = f
  return pick.a
}

/**
 * A spot on one side of the car mirrored to the other: the same place across the car's middle,
 * on the nearest livery face there that faces out that side. Keeps the two side numbers matched.
 */
export function mirrorSpot(surf: Surface, parts: CarParts, modelMatrix: THREE.Matrix4, a: SpotAnchor): SpotAnchor | null {
  const inv = new THREE.Matrix3().setFromMatrix4(modelMatrix).invert()
  const right = new THREE.Vector3(...parts.axes.right).applyMatrix3(inv).normalize()
  // The car's middle across: halfway between its sides.
  let lo = Infinity
  let hi = -Infinity
  for (let i = 0; i < surf.pos.length; i += 3) {
    const r = surf.pos[i] * right.x + surf.pos[i + 1] * right.y + surf.pos[i + 2] * right.z
    if (r < lo) lo = r
    if (r > hi) hi = r
  }
  const mid = (lo + hi) / 2
  const p = a.hit.point
  const target = p.clone().addScaledVector(right, -2 * (p.dot(right) - mid))
  const side = Math.sign(target.dot(right) - mid) || 1
  let best = -1
  let bestD = Infinity
  const c = new THREE.Vector3()
  const n = new THREE.Vector3()
  for (let t = 0; t < surf.count; t++) {
    const o = t * 9
    c.set((surf.pos[o] + surf.pos[o + 3] + surf.pos[o + 6]) / 3, (surf.pos[o + 1] + surf.pos[o + 4] + surf.pos[o + 7]) / 3, (surf.pos[o + 2] + surf.pos[o + 5] + surf.pos[o + 8]) / 3)
    const dd = c.distanceToSquared(target)
    if (dd >= bestD) continue
    n.set(surf.nrm[o] + surf.nrm[o + 3] + surf.nrm[o + 6], surf.nrm[o + 1] + surf.nrm[o + 4] + surf.nrm[o + 7], surf.nrm[o + 2] + surf.nrm[o + 5] + surf.nrm[o + 8]).normalize()
    if (n.dot(right) * side < 0.3) continue
    bestD = dd
    best = t
  }
  if (best < 0) return null
  const o = best * 9
  const point = new THREE.Vector3((surf.pos[o] + surf.pos[o + 3] + surf.pos[o + 6]) / 3, (surf.pos[o + 1] + surf.pos[o + 4] + surf.pos[o + 7]) / 3, (surf.pos[o + 2] + surf.pos[o + 5] + surf.pos[o + 8]) / 3)
  const normal = new THREE.Vector3(surf.nrm[o] + surf.nrm[o + 3] + surf.nrm[o + 6], surf.nrm[o + 1] + surf.nrm[o + 4] + surf.nrm[o + 7], surf.nrm[o + 2] + surf.nrm[o + 5] + surf.nrm[o + 8]).normalize()
  const u = surf.uv
  const hit: SurfaceHit = { tri: best, point, normal, x: (u[best * 6] + u[best * 6 + 2] + u[best * 6 + 4]) / 3, y: (u[best * 6 + 1] + u[best * 6 + 3] + u[best * 6 + 5]) / 3 }
  const part = a.part.replace(/:(left|right)$/, (_, s) => `:${s === 'left' ? 'right' : 'left'}`)
  return { ...a, hit, part }
}

/**
 * The size of the number's picture on the car (model units) for the room at a spot: the digits fill
 * `fill` of the room's height, or of its width when the number is wide for it, and the whole picture
 * stays within `flat` (the tallest picture the spot takes without crossing a crease).
 */
export function spotSize(room: { h: number; w: number }, flat: number, img: { w: number; h: number }, ink: { w: number; h: number }, fill: number): { width: number; height: number } {
  const byH = (room.h * fill) / ink.h
  const byW = (room.w * fill) / ink.w
  // The whole picture stays off the creases round the spot.
  const byFlat = (flat * 0.95) / img.h
  const k = Math.min(byH, byW, byFlat)
  return { width: img.w * k, height: img.h * k }
}

/** A new link id for a set of race numbers. */
export function newLinkId(): string {
  return `rn-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`
}
