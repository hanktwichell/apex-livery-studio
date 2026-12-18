import { prepareLmuMaterials } from './lmuMaterials'
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js'
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js'

// Loads a car model the user (or Studio 397) supplies. Its livery parts must carry UVs laid
// out like the LMU template for that car. glTF/GLB, OBJ and FBX are read.

export interface LoadedModel {
  object: THREE.Object3D
  /** glTF stores v down: its textures use flipY = false. */
  flipY: boolean
  format: string
  warnings: string[]
}

function dirOf(path: string): string {
  const i = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return i >= 0 ? path.slice(0, i + 1) : ''
}

function joinPath(dir: string, rel: string): string {
  const clean = decodeURIComponent(rel).replace(/^\.\//, '')
  if (/^([a-zA-Z]:[\\/]|\/)/.test(clean)) return clean
  return dir + clean
}

function mimeOf(name: string): string {
  const ext = name.toLowerCase().split('.').pop()
  if (ext === 'png') return 'image/png'
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg'
  if (ext === 'webp') return 'image/webp'
  return 'application/octet-stream'
}

/** Reads the files a model refers to and hands the loaders blob URLs for them. */
async function blobManager(baseDir: string, refs: string[], warnings: string[]): Promise<{ manager: THREE.LoadingManager; revoke: () => void }> {
  const map = new Map<string, string>()
  for (const ref of refs) {
    if (!ref || ref.startsWith('data:') || map.has(ref)) continue
    try {
      const f = await window.api.readFile(joinPath(baseDir, ref))
      const url = URL.createObjectURL(new Blob([f.data as BlobPart], { type: mimeOf(ref) }))
      map.set(ref, url)
    } catch {
      warnings.push(`Missing file next to the model: ${ref}`)
    }
  }
  const manager = new THREE.LoadingManager()
  manager.setURLModifier((url) => {
    if (url.startsWith('data:') || url.startsWith('blob:')) return url
    const key = [...map.keys()].find((k) => url.endsWith(k) || url.endsWith(encodeURI(k)))
    return key ? map.get(key)! : url
  })
  return { manager, revoke: () => map.forEach((u) => URL.revokeObjectURL(u)) }
}

export async function loadModel(path: string): Promise<LoadedModel> {
  const file = await window.api.readFile(path)
  const ext = path.toLowerCase().split('.').pop() ?? ''
  const dir = dirOf(path)
  const warnings: string[] = []
  const bytes = file.data
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer

  if (ext === 'glb' || ext === 'gltf') {
    let refs: string[] = []
    if (ext === 'gltf') {
      const json = JSON.parse(new TextDecoder().decode(bytes))
      refs = [...(json.buffers ?? []), ...(json.images ?? [])].map((b: { uri?: string }) => b.uri ?? '').filter(Boolean)
    }
    const { manager, revoke } = await blobManager(dir, refs, warnings)
    const loader = new GLTFLoader(manager)
    const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => loader.parse(buffer, '', resolve, reject))
    revoke()
    prepareLmuMaterials(gltf.scene)
    return { object: gltf.scene, flipY: false, format: 'glTF', warnings }
  }
  if (ext === 'obj') {
    const text = new TextDecoder().decode(bytes)
    const obj = new OBJLoader().parse(text)
    return { object: obj, flipY: true, format: 'OBJ', warnings }
  }
  if (ext === 'fbx') {
    const { manager, revoke } = await blobManager(dir, [], warnings)
    const fbx = new FBXLoader(manager).parse(buffer, dir)
    revoke()
    // FBX files are often in centimeters.
    const box = new THREE.Box3().setFromObject(fbx)
    const size = box.getSize(new THREE.Vector3())
    if (Math.max(size.x, size.y, size.z) > 50) fbx.scale.multiplyScalar(0.01)
    return { object: fbx, flipY: true, format: 'FBX', warnings }
  }
  throw new Error(`Unsupported model format .${ext}. Use GLB, glTF, OBJ or FBX.`)
}
