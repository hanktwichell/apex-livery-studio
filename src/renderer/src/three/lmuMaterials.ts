import type { Object3D, Mesh, MeshStandardMaterial } from 'three'

const body = /^WCCARBODY(?:\.001)?$/

// Preview settings for the fleet's generic material values. Keep each part's
// colour, texture, alpha and normal maps, including those on transparent rims.
const finishes: [RegExp, number, number][] = [
  [/GLASS|WINDOW|WINDSHIELD|LENS/, 0, 0.1],
  [/CARBON/, 0, 0.32],
  [/TIRE|TYRE|RUBBER/, 0, 0.91],
  [/BRAKE|DISC(?!GLOW)/, 0.68, 0.48],
  [/(?:^|_)RIM/, 0.82, 0.34],
  [/GRID|GRILLE|MESH/, 0.46, 0.52],
  [/LIGHTS?$/, 0.12, 0.22],
  [/SEAT|FOAM|HARNESS|SWHEEL/, 0, 0.84]
]

export function prepareLmuMaterials(scene: Object3D): void {
  const parts: Mesh[] = []
  scene.traverse(o => {
    const mesh = o as Mesh
    if (mesh.isMesh) parts.push(mesh)
  })
  if (!parts.some(p => !Array.isArray(p.material) && p.material.name === 'WCCARBODY')) return
  for (const part of parts) {
    if (Array.isArray(part.material)) continue
    const m = part.material as MeshStandardMaterial
    const paint = body.test(m.name)
    part.userData.role ??= paint ? 'livery' : 'original'
    if (paint || !m.isMeshStandardMaterial || m.roughnessMap || m.metalnessMap) continue
    if (m.metalness !== 0.15 || m.roughness !== 0.65) continue
    const finish = finishes.find(([pattern]) => pattern.test(m.name))
    if (finish) {
      m.metalness = finish[1]
      m.roughness = finish[2]
    }
  }
}
