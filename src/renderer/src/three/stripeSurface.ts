import * as THREE from 'three'
import type { Surface } from './decals'
import { cmPerUnit } from './decals'
import type { CarParts } from './carParts'
import type { CarMetrics, StripeSurface } from '../editor/stripes'

/** The livery triangles in the car's frame (along, up, across) for the stripes layouts. */
export function stripeSurface(surf: Surface, parts: CarParts, modelMatrix: THREE.Matrix4): { surface: StripeSurface; metrics: CarMetrics } {
  const n = surf.count
  const { fwd, right, fMin, ground, rc, halfW } = parts.axes
  const e = modelMatrix.elements
  const nm = new THREE.Matrix3().getNormalMatrix(modelMatrix)
  const pos = new Float32Array(n * 9)
  const nrm = new Float32Array(n * 9)
  const v = new THREE.Vector3()
  for (let c = 0; c < n * 3; c++) {
    const x = surf.pos[c * 3]
    const y = surf.pos[c * 3 + 1]
    const z = surf.pos[c * 3 + 2]
    const cx = e[0] * x + e[4] * y + e[8] * z + e[12]
    const cy = e[1] * x + e[5] * y + e[9] * z + e[13]
    const cz = e[2] * x + e[6] * y + e[10] * z + e[14]
    pos[c * 3] = cx * fwd[0] + cy * fwd[1] + cz * fwd[2] - fMin
    pos[c * 3 + 1] = cy - ground
    pos[c * 3 + 2] = cx * right[0] + cy * right[1] + cz * right[2] - rc
    v.set(surf.nrm[c * 3], surf.nrm[c * 3 + 1], surf.nrm[c * 3 + 2]).applyMatrix3(nm).normalize()
    nrm[c * 3] = v.x * fwd[0] + v.y * fwd[1] + v.z * fwd[2]
    nrm[c * 3 + 1] = v.y
    nrm[c * 3 + 2] = v.x * right[0] + v.y * right[1] + v.z * right[2]
  }
  const cm = cmPerUnit(surf) ?? 100 * (4.7 / Math.max(1e-6, parts.frame.length))
  const metrics: CarMetrics = { length: parts.frame.length, roof: parts.frame.roofY, halfWidth: halfW, perCm: 1 / cm }
  return { surface: { count: n, uv: surf.uv, pos, nrm }, metrics }
}
