import type * as THREE from 'three'

/**
 * The car's width in its own space (the model turned the way the 3D view shows it): the axis
 * across the car and where its center line is. Cars are longer than they are wide, so of the
 * two level axes the shorter one runs across. LMU's cars come with the width along z; an
 * iRacing or ACC model the user turned to face another way has it along x.
 */
export function carWidth(pos: Float32Array, modelMatrix: THREE.Matrix4): { axis: 0 | 2; center: number } {
  const e = modelMatrix.elements
  let x0 = Infinity
  let x1 = -Infinity
  let z0 = Infinity
  let z1 = -Infinity
  for (let i = 0; i < pos.length; i += 3) {
    const x = e[0] * pos[i] + e[4] * pos[i + 1] + e[8] * pos[i + 2] + e[12]
    const z = e[2] * pos[i] + e[6] * pos[i + 1] + e[10] * pos[i + 2] + e[14]
    if (x < x0) x0 = x
    if (x > x1) x1 = x
    if (z < z0) z0 = z
    if (z > z1) z1 = z
  }
  if (!(x1 >= x0)) return { axis: 2, center: 0 }
  // Only a clearly narrower x counts, so a square-ish part list keeps the usual z.
  return x1 - x0 < 0.8 * (z1 - z0) ? { axis: 0, center: (x0 + x1) / 2 } : { axis: 2, center: (z0 + z1) / 2 }
}
