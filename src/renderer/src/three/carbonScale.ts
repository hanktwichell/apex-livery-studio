import * as THREE from 'three'

/**
 * How many meters of car one unit of the livery's UV square covers, from the livery parts'
 * surface area on the car and in UV space. LMU cars come out at 5 to 7 m. Null when the parts
 * have no UVs. Model units are taken as meters (glTF's unit).
 */
export function liveryMetersPerUv(meshes: THREE.Mesh[], uvChannel: number): number | null {
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  let world = 0
  let uvArea = 0
  for (const mesh of meshes) {
    const geo = mesh.geometry
    const pos = geo.getAttribute('position')
    const uv = geo.getAttribute(uvChannel ? `uv${uvChannel}` : 'uv')
    if (!pos || !uv) continue
    mesh.updateWorldMatrix(true, false)
    const m = mesh.matrixWorld
    const index = geo.getIndex()
    const count = index ? index.count : pos.count
    for (let i = 0; i + 2 < count; i += 3) {
      const i0 = index ? index.getX(i) : i
      const i1 = index ? index.getX(i + 1) : i + 1
      const i2 = index ? index.getX(i + 2) : i + 2
      a.fromBufferAttribute(pos, i0).applyMatrix4(m)
      b.fromBufferAttribute(pos, i1).applyMatrix4(m)
      c.fromBufferAttribute(pos, i2).applyMatrix4(m)
      world += b.sub(a).cross(c.sub(a)).length() / 2
      const u0 = uv.getX(i0), v0 = uv.getY(i0)
      const du1 = uv.getX(i1) - u0, dv1 = uv.getY(i1) - v0
      const du2 = uv.getX(i2) - u0, dv2 = uv.getY(i2) - v0
      uvArea += Math.abs(du1 * dv2 - du2 * dv1) / 2
    }
  }
  if (!(world > 0 && uvArea > 0)) return null
  return Math.sqrt(world / uvArea)
}

/** Tiles of the carbon texture across the livery's UV square, kept in a sane range. */
export function carbonRepeatFor(metersPerUv: number | null, tileMeters: number): number {
  if (!metersPerUv) return 110
  return Math.min(400, Math.max(20, metersPerUv / tileMeters))
}
