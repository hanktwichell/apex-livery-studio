import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { MeshBVH, acceleratedRaycast } from 'three-mesh-bvh'
import { createLiveryMaterial, liveryUniforms, setRegionFinishes, finishById, type Finish } from './liveryMaterial'
import { Lighting, SCAPE_SHADOW_REACH } from './lighting'
import { liveryMetersPerUv, carbonRepeatFor } from './carbonScale'
import { cmPerUnitForLength, triangleDensity } from './texelDensity'
import { whenLmuCarbonReady, lmuCarbonImage, CARBON_TILE_METERS } from '../editor/lmuCarbon'
import { dollyDistance } from '../ui/photoTrace'
import { angleDirection, DepthOfField, type StudioLook } from './photo'
import { composeScape, scapeInCarFrame, scapeShadowMaterial, type CarNose, type ScapeScene } from './scape'
import type { Lighting3D, PartRole } from '../../../shared/ipc'

export type CameraView = 'front34' | 'rear34' | 'left' | 'right' | 'front' | 'rear' | 'top'

/** One picture in Photo Mode: where the camera is and how the lens draws. */
export interface PhotoShot {
  /** Degrees around the car from the nose toward its right side, and above the ground. */
  yaw: number
  pitch: number
  /** Vertical field of view in degrees. */
  fov: number
  /** 1 fits the car with a margin; more is closer. */
  fill: number
  /** Depth of field strength, 0 to 1. */
  dof: number
  sharpCar: boolean
}

export interface PartInfo {
  key: string
  name: string
  material: string
  role: PartRole
  triangles: number
  hasUv: boolean
  hasUv2: boolean
}

export interface PickResult {
  /** Texture pixel position in document space. */
  x: number
  y: number
  point: THREE.Vector3
}

export interface ViewerModelOptions {
  /** true for OBJ/FBX (v up), false for glTF (v down). */
  flipY: boolean
  uvChannel: 0 | 1
  roles?: Record<string, PartRole>
}

/** Pixel ratio while the camera turns or the paint changes: a Retina screen has 4x the pixels to shade at 2. */
const MOTION_RATIO = 1
/** How long after the last change the view waits before drawing at full resolution again. */
const MOTION_SETTLE_MS = 220

const ROLE_GUESS: [RegExp, PartRole][] = [
  [/glass|window|windscreen|windshield|visor|lens/i, 'glass'],
  [/tyre|tire|rubber/i, 'tyre'],
  [/rim|wheel|hub|brake|disc|caliper/i, 'rim'],
  [/body|livery|skin|paint|carbody|chassis|wing|bodywork|decal/i, 'livery']
]

/**
 * The livery parts of a model that is not shown, picked the way setModel picks them: the roles
 * saved for it, else the role a part's name suggests, else every part with UVs.
 */
export function liveryMeshesOf(object: THREE.Object3D, roles?: Record<string, PartRole>): THREE.Mesh[] {
  const meshes: THREE.Mesh[] = []
  object.traverse((o) => {
    const m = o as THREE.Mesh
    if (m.isMesh) meshes.push(m)
  })
  const guess = (mesh: THREE.Mesh): PartRole => {
    const preset = mesh.userData.role as PartRole | undefined
    if (preset) return preset
    const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
    const label = `${mesh.name} ${mat?.name ?? ''}`
    return ROLE_GUESS.find(([re]) => re.test(label))?.[1] ?? 'original'
  }
  const guessed = meshes.map(guess)
  const anyLivery = guessed.includes('livery')
  return meshes.filter((mesh, i) => {
    const r = roles?.[partKey(mesh, i)]
    if (r) return r === 'livery'
    return guessed[i] === 'livery' || (!anyLivery && !!mesh.geometry.getAttribute('uv'))
  })
}

export function partKey(mesh: THREE.Mesh, index: number): string {
  const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
  return `${index}:${mesh.name || 'mesh'}:${mat?.name || ''}`
}

/**
 * Gives a car part a bounding volume tree, so a pick under the pointer tests a few dozen
 * triangles instead of all of them (a car has about 400,000; each plain pick took 7 to 10 ms
 * and a fast brush stroke makes dozens per pointer move). The tree is "indirect": the
 * geometry's own triangle order is left alone for the code that walks it. Kept on the
 * geometry, so a model moving to the popped out view keeps its tree.
 */
function accelerate(mesh: THREE.Mesh): void {
  const g = mesh.geometry as THREE.BufferGeometry & { boundsTree?: MeshBVH }
  if ((mesh as THREE.SkinnedMesh).isSkinnedMesh || Object.keys(g.morphAttributes).length || !g.getAttribute('position')) return
  try {
    g.boundsTree ??= new MeshBVH(g, { indirect: true })
    mesh.raycast = acceleratedRaycast
  } catch {
    /* plain raycast */
  }
}

export class Viewer {
  readonly renderer: THREE.WebGLRenderer
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera(32, 1, 0.05, 200)
  readonly controls: OrbitControls
  readonly liveryTexture: THREE.CanvasTexture
  readonly regionTexture: THREE.CanvasTexture
  readonly liveryMaterial: THREE.MeshPhysicalMaterial
  private readonly glass: THREE.MeshPhysicalMaterial
  private readonly tire: THREE.MeshStandardMaterial
  private readonly rim: THREE.MeshStandardMaterial
  private readonly black: THREE.MeshStandardMaterial
  private readonly modelRoot = new THREE.Group()
  readonly lighting: Lighting
  private model: THREE.Object3D | null = null
  private parts: { mesh: THREE.Mesh; key: string; original: THREE.Material | THREE.Material[]; role: PartRole }[] = []
  private needsRender = true
  private disposed = false
  /** Only the nearest hit is used (parts with role 'hidden' are not tested). */
  private raycaster = Object.assign(new THREE.Raycaster(), { firstHitOnly: true })
  private resizeObserver: ResizeObserver
  private flipY = true
  private radius = 3
  private center = new THREE.Vector3()
  private bounds = new THREE.Box3()
  /** The last preset view, re-framed on resize until the user moves the camera. */
  private presetView: CameraView | null = 'front34'
  docWidth = 4096
  docHeight = 4096
  turntable = false
  /** Bumped when the model or its parts' roles change. */
  modelVersion = 0
  onRender?: () => void
  /** The window the view is in: the main one, or the 3D view's own. */
  private readonly win: Window

  constructor(readonly container: HTMLElement, liveryCanvas: HTMLCanvasElement, regionCanvas: HTMLCanvasElement) {
    this.win = container.ownerDocument.defaultView ?? window
    const canvas = container.ownerDocument.createElement('canvas')
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false })
    this.renderer.setPixelRatio(Math.min(this.win.devicePixelRatio, 2))
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.0
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.domElement.style.display = 'block'
    this.renderer.domElement.style.width = '100%'
    this.renderer.domElement.style.height = '100%'
    container.appendChild(this.renderer.domElement)
    canvas.addEventListener('webglcontextlost', () => this.contextLosses++)

    // Studio or the Circuit de la Sarthe, with exposure metered like the game's.
    this.lighting = new Lighting(this.renderer, this.scene)
    this.lighting.onChange = () => this.requestRender()
    // Shadow maps are drawn again only when the light or the car changes, not on every frame:
    // turning the camera or painting leaves them as they are. Every render of the scene
    // through a camera that sees the car checks first.
    this.renderer.shadowMap.autoUpdate = false
    const render = this.renderer.render.bind(this.renderer)
    this.renderer.render = (scene, camera) => {
      if (scene === this.scene && camera.layers.isEnabled(0)) this.syncShadows()
      render(scene, camera)
    }
    this.scene.add(this.modelRoot)
    // The contact shadow turns with the car on the turntable.
    this.modelRoot.add(this.lighting.contact)

    this.liveryTexture = new THREE.CanvasTexture(liveryCanvas)
    this.liveryTexture.colorSpace = THREE.SRGBColorSpace
    this.liveryTexture.anisotropy = this.renderer.capabilities.getMaxAnisotropy()
    this.liveryTexture.wrapS = this.liveryTexture.wrapT = THREE.RepeatWrapping
    this.regionTexture = new THREE.CanvasTexture(regionCanvas)
    this.regionTexture.colorSpace = THREE.NoColorSpace
    this.regionTexture.wrapS = this.regionTexture.wrapT = THREE.RepeatWrapping
    this.regionTexture.minFilter = THREE.LinearFilter
    this.regionTexture.generateMipmaps = false
    this.liveryMaterial = createLiveryMaterial(this.liveryTexture, this.regionTexture)
    whenLmuCarbonReady(() => {
      const carbon = new THREE.Texture(lmuCarbonImage()!)
      carbon.colorSpace = THREE.SRGBColorSpace
      carbon.wrapS = carbon.wrapT = THREE.RepeatWrapping
      carbon.anisotropy = this.renderer.capabilities.getMaxAnisotropy()
      carbon.needsUpdate = true
      const u = liveryUniforms(this.liveryMaterial)
      u.carbonMap.value = carbon
      u.carbonOn.value = 1
      this.requestRender()
    })

    this.glass = new THREE.MeshPhysicalMaterial({ color: 0x0b0d10, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.72, clearcoat: 1, clearcoatRoughness: 0.02, side: THREE.DoubleSide })
    this.tire = new THREE.MeshStandardMaterial({ color: 0x161616, roughness: 0.9, metalness: 0 })
    this.rim = new THREE.MeshStandardMaterial({ color: 0x1c1d20, roughness: 0.35, metalness: 0.85 })
    this.black = new THREE.MeshStandardMaterial({ color: 0x0e0e0f, roughness: 0.6, metalness: 0.1, side: THREE.DoubleSide })

    this.controls = new OrbitControls(this.camera, this.renderer.domElement)
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.12
    this.controls.screenSpacePanning = true
    this.controls.maxPolarAngle = Math.PI * 0.495
    // Right drag orbits too, so the left button can paint on the car.
    this.controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE }
    this.controls.addEventListener('change', () => this.requestRender())
    this.controls.addEventListener('start', () => (this.presetView = null))
    this.camera.position.set(4, 2, 5)

    this.resizeObserver = new (this.win as Window & typeof globalThis).ResizeObserver(() => this.resize())
    this.resizeObserver.observe(container)
    this.resize()
    this.loop()
  }

  dispose(): void {
    this.disposed = true
    this.resizeObserver.disconnect()
    this.controls.dispose()
    this.lighting.dispose()
    this.dof?.dispose()
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }

  requestRender(): void {
    this.needsRender = true
  }

  private shadowKey = ''

  /** Asks for new shadow maps when a shadow casting light, or the car, changed. */
  private syncShadows(): void {
    let h = this.modelVersion * 31 + 7
    const mix = (n: number): void => {
      h = Math.imul(h ^ Math.round(n * 4096), 0x5bd1e995) >>> 0
    }
    this.modelRoot.updateMatrixWorld()
    for (const e of this.modelRoot.matrixWorld.elements) mix(e)
    this.model?.traverseVisible((o) => {
      const m = o as THREE.Mesh
      if (!m.isMesh || !m.castShadow) return
      mix(m.id)
      const mats = Array.isArray(m.material) ? m.material : [m.material]
      for (const mat of mats) mix(mat.id)
      for (const e of m.matrixWorld.elements) mix(e)
    })
    const key = `${h}|${this.lighting.shadowKey()}`
    if (key !== this.shadowKey) {
      this.shadowKey = key
      this.renderer.shadowMap.needsUpdate = true
    }
  }

  /** When the view last moved or its picture changed: it draws at a lower resolution until it settles. */
  private lastMotion = -Infinity

  /** The pixel ratio to draw at: the screen's while the view is still, 1 while it moves. */
  private wantedRatio(now: number): number {
    const full = Math.min(this.win.devicePixelRatio, 2)
    return now - this.lastMotion < MOTION_SETTLE_MS ? Math.min(full, MOTION_RATIO) : full
  }

  /** Marks the view as moving, so frames draw quickly at the lower resolution. */
  noteMotion(): void {
    this.lastMotion = performance.now()
  }

  private loop = (): void => {
    if (this.disposed) return
    this.win.requestAnimationFrame(this.loop)
    // A video is being drawn on this canvas: the view waits.
    if (this.capture) return
    if (this.turntable) {
      this.modelRoot.rotation.y += 0.004
      this.needsRender = true
    }
    const moved = this.controls.update()
    if (moved || this.turntable) this.noteMotion()
    if (moved) this.needsRender = true
    // Once the view has settled, one more frame at full resolution.
    const ratio = this.wantedRatio(performance.now())
    if (ratio !== this.renderer.getPixelRatio()) {
      this.renderer.setPixelRatio(ratio)
      this.needsRender = true
    }
    if (!this.needsRender) return
    this.needsRender = false
    // Keep drawing while the exposure adapts.
    if (this.lighting.expose(this.camera)) this.needsRender = true
    this.renderer.render(this.scene, this.camera)
    this.onRender?.()
  }

  private resize(): void {
    // The window may have moved to a screen of another pixel density.
    const ratio = this.wantedRatio(performance.now())
    if (ratio !== this.renderer.getPixelRatio()) this.renderer.setPixelRatio(ratio)
    const w = Math.max(1, this.container.clientWidth)
    const h = Math.max(1, this.container.clientHeight)
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    if (this.presetView) this.setView(this.presetView)
    this.requestRender()
  }

  /** Tells the viewer the composite canvases changed. */
  updateLivery(): void {
    this.liveryTexture.needsUpdate = true
    this.noteMotion()
    this.requestRender()
  }

  /**
   * Puts `part` into the livery texture at (x, y) (canvas pixels, top left), on the GPU, without
   * sending the whole texture again; the texture's smaller levels are made again from it. False
   * when the texture isn't on the GPU yet or is due to be sent whole anyway.
   */
  updateLiveryArea(part: HTMLCanvasElement, x: number, y: number): boolean {
    const tex = this.liveryTexture
    const image = tex.image as HTMLCanvasElement
    const props = this.renderer.properties.get(tex) as { __webglTexture?: WebGLTexture; __version?: number }
    if (!props.__webglTexture || props.__version !== tex.version) return false
    // Straight WebGL, as three.js sends the whole picture (same unpack settings), but only this
    // part. Not copyTextureToTexture: it reads unpack settings back with getParameter, and each
    // read waits for the GPU.
    const gl = this.renderer.getContext()
    const state = this.renderer.state
    state.activeTexture(gl.TEXTURE0)
    state.bindTexture(gl.TEXTURE_2D, props.__webglTexture)
    state.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, tex.flipY)
    state.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, tex.premultiplyAlpha)
    state.pixelStorei(gl.UNPACK_ALIGNMENT, tex.unpackAlignment)
    state.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, tex.flipY ? image.height - y - part.height : y, gl.RGBA, gl.UNSIGNED_BYTE, part)
    if (tex.generateMipmaps) gl.generateMipmap(gl.TEXTURE_2D)
    state.unbindTexture()
    this.noteMotion()
    this.requestRender()
    return true
  }

  updateRegion(): void {
    this.regionTexture.needsUpdate = true
    this.requestRender()
  }

  /** Swaps the canvases (when the 3D texture size changes). */
  setCanvases(livery: HTMLCanvasElement, region: HTMLCanvasElement): void {
    this.liveryTexture.image = livery
    this.regionTexture.image = region
    this.liveryTexture.dispose()
    this.regionTexture.dispose()
    this.updateLivery()
    this.updateRegion()
  }

  setRegionFinishes(ids: string[]): void {
    this.setFinishes(ids.map(finishById))
  }

  /** The five region finishes as values (ACC's file material goes in the first). */
  setFinishes(finishes: Finish[]): void {
    setRegionFinishes(this.liveryMaterial, finishes)
    this.requestRender()
  }

  /** iRacing documents: read the material map as a spec map instead of LMU regions. */
  setSpecMode(on: boolean): void {
    liveryUniforms(this.liveryMaterial).specMode.value = on ? 1 : 0
    this.requestRender()
  }

  private selTexture: THREE.CanvasTexture | null = null

  /** Shades the car outside the selection; null clears it. */
  setSelectionMask(mask: HTMLCanvasElement | null): void {
    const u = liveryUniforms(this.liveryMaterial)
    if (!mask) {
      u.selOn.value = 0
      u.selMap.value = null
      this.selTexture?.dispose()
      this.selTexture = null
      this.requestRender()
      return
    }
    if (!this.selTexture || this.selTexture.image !== mask) {
      this.selTexture?.dispose()
      this.selTexture = new THREE.CanvasTexture(mask)
      this.selTexture.colorSpace = THREE.NoColorSpace
      this.selTexture.wrapS = this.selTexture.wrapT = THREE.RepeatWrapping
      this.selTexture.generateMipmaps = false
      this.selTexture.minFilter = THREE.LinearFilter
    }
    this.selTexture.flipY = this.liveryTexture.flipY
    this.selTexture.channel = this.liveryTexture.channel
    this.selTexture.needsUpdate = true
    u.selMap.value = this.selTexture
    u.selOn.value = 1
    this.requestRender()
  }

  /** Centimeters in one world unit of the loaded car (glTF meters unless the car's size says otherwise). */
  cmPerWorldUnit = 100
  private capTexture: THREE.CanvasTexture | null = null

  /**
   * The texture sharpness view: the car colored by file pixels per centimeter against `median`
   * (the car's usual). Off with null.
   */
  setSharpness(median: number | null): void {
    const u = liveryUniforms(this.liveryMaterial)
    u.sharpOn.value = median ? 1 : 0
    if (median) u.sharpRef.value = median
    u.sharpDoc.value.set(this.docWidth, this.docHeight)
    this.requestRender()
  }

  get sharpnessOn(): boolean {
    return liveryUniforms(this.liveryMaterial).sharpOn.value > 0.5
  }

  /** Where picture logos limit the sharpness (texelDensity.logoCapBytes), or null for none. */
  setLogoCaps(map: HTMLCanvasElement | null): void {
    const u = liveryUniforms(this.liveryMaterial)
    if (!map) {
      u.capOn.value = 0
      u.capMap.value = null
      this.capTexture?.dispose()
      this.capTexture = null
      this.requestRender()
      return
    }
    if (!this.capTexture || this.capTexture.image !== map) {
      this.capTexture?.dispose()
      this.capTexture = new THREE.CanvasTexture(map)
      this.capTexture.colorSpace = THREE.NoColorSpace
      this.capTexture.wrapS = this.capTexture.wrapT = THREE.RepeatWrapping
      this.capTexture.generateMipmaps = false
      this.capTexture.minFilter = THREE.NearestFilter
      this.capTexture.magFilter = THREE.NearestFilter
    }
    this.capTexture.flipY = this.liveryTexture.flipY
    this.capTexture.channel = this.liveryTexture.channel
    this.capTexture.needsUpdate = true
    u.capMap.value = this.capTexture
    u.capOn.value = 1
    this.requestRender()
  }

  /**
   * File pixels per centimeter on the livery under a client point (the fewest in any
   * direction), with the file position, or null off the livery.
   */
  densityAt(clientX: number, clientY: number): { perCm: number; x: number; y: number } | null {
    const rect = this.renderer.domElement.getBoundingClientRect()
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1)
    this.camera.updateMatrixWorld()
    this.raycaster.setFromCamera(ndc, this.camera)
    const targets = this.parts.filter((p) => p.role !== 'hidden').map((p) => p.mesh)
    const h = this.raycaster.intersectObjects(targets, false)[0]
    if (!h || !h.face) return null
    const part = this.parts.find((p) => p.mesh === h.object)
    if (!part || part.role !== 'livery') return null
    const g = part.mesh.geometry
    const pos = g.getAttribute('position')
    const uv = g.getAttribute(this.liveryTexture.channel === 1 ? 'uv1' : 'uv')
    if (!pos || !uv) return null
    const p: number[] = []
    const t: number[] = []
    const v = new THREE.Vector3()
    for (const i of [h.face.a, h.face.b, h.face.c]) {
      v.fromBufferAttribute(pos as THREE.BufferAttribute, i).applyMatrix4(part.mesh.matrixWorld)
      p.push(v.x, v.y, v.z)
      t.push(uv.getX(i) * this.docWidth, uv.getY(i) * this.docHeight)
    }
    const d = triangleDensity(p, t)
    const hit = h.uv1 && this.liveryTexture.channel === 1 ? h.uv1 : h.uv
    if (!d || !hit) return null
    const u = hit.x - Math.floor(hit.x)
    const w = hit.y - Math.floor(hit.y)
    return { perCm: d.min / this.cmPerWorldUnit, x: u * this.docWidth, y: (this.flipY ? 1 - w : w) * this.docHeight }
  }

  setShowRegion(on: boolean): void {
    liveryUniforms(this.liveryMaterial).showRegion.value = on ? 1 : 0
    this.requestRender()
  }

  setUseRegion(on: boolean): void {
    liveryUniforms(this.liveryMaterial).useRegion.value = on ? 1 : 0
    this.requestRender()
  }

  /** Studio backdrop color. */
  setBackground(color: string): void {
    this.lighting.setBackground(color)
    this.requestRender()
  }

  /** Multiplies the metered exposure. */
  setExposure(v: number): void {
    this.lighting.compensation = v
    this.requestRender()
  }

  setLighting(patch: Partial<Lighting3D>): void {
    this.lighting.update(patch)
  }

  setModel(object: THREE.Object3D, opts: ViewerModelOptions): PartInfo[] {
    this.setSeamOverlay(null)
    if (this.model) {
      this.modelRoot.remove(this.model)
      this.model.traverse((o) => {
        const m = o as THREE.Mesh
        if (m.isMesh) m.geometry.dispose()
      })
    }
    this.model = object
    this.modelVersion++
    this.modelRoot.rotation.set(0, 0, 0)
    this.flipY = opts.flipY
    this.liveryTexture.flipY = opts.flipY
    this.regionTexture.flipY = opts.flipY
    this.liveryTexture.channel = opts.uvChannel
    this.regionTexture.channel = opts.uvChannel
    this.liveryTexture.needsUpdate = true
    this.regionTexture.needsUpdate = true
    this.liveryMaterial.needsUpdate = true

    this.parts = []
    let index = 0
    const meshes: THREE.Mesh[] = []
    object.traverse((o) => {
      const m = o as THREE.Mesh
      if (m.isMesh) meshes.push(m)
    })
    const guessed = new Map<THREE.Mesh, PartRole>()
    let anyLivery = false
    for (const mesh of meshes) {
      const preset = mesh.userData.role as PartRole | undefined
      let role: PartRole | undefined = preset
      if (!role) {
        const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
        const label = `${mesh.name} ${mat?.name ?? ''}`
        role = ROLE_GUESS.find(([re]) => re.test(label))?.[1] ?? 'original'
      }
      if (role === 'livery') anyLivery = true
      guessed.set(mesh, role)
    }
    for (const mesh of meshes) {
      const key = partKey(mesh, index++)
      let role = opts.roles?.[key] ?? guessed.get(mesh)!
      if (!opts.roles?.[key] && !anyLivery && mesh.geometry.getAttribute('uv')) role = 'livery'
      mesh.castShadow = true
      mesh.receiveShadow = true
      accelerate(mesh)
      this.parts.push({ mesh, key, original: mesh.material, role })
      this.applyRole(this.parts[this.parts.length - 1])
    }

    // Carbon at the same real size on every car.
    const livery = this.parts.filter((p) => p.role === 'livery').map((p) => p.mesh)
    liveryUniforms(this.liveryMaterial).carbonRepeat.value = carbonRepeatFor(liveryMetersPerUv(livery, opts.uvChannel), CARBON_TILE_METERS)

    this.fitModel(object)
    this.modelRoot.add(object)
    const size = this.bounds.getSize(new THREE.Vector3())
    this.cmPerWorldUnit = cmPerUnitForLength(Math.max(size.x, size.y, size.z)) ?? 100
    liveryUniforms(this.liveryMaterial).sharpCmPerUnit.value = this.cmPerWorldUnit
    this.setView('front34')
    return this.partInfo()
  }

  /**
   * Takes the model out of this view, with its own materials back on, to load into another
   * view (the 3D view moving between windows). Its geometry is kept.
   */
  releaseModel(): { object: THREE.Object3D; roles: Record<string, PartRole> } | null {
    const m = this.model
    if (!m) return null
    this.highlightPart(null)
    this.setSeamOverlay(null)
    const roles: Record<string, PartRole> = {}
    for (const p of this.parts) {
      roles[p.key] = p.role
      p.mesh.material = p.original
      p.mesh.visible = true
    }
    this.modelRoot.remove(m)
    this.model = null
    this.parts = []
    this.modelVersion++
    return { object: m, roles }
  }

  private seamOverlay: THREE.Mesh | null = null

  /**
   * Seam Check's ribbons along the template's seams, in the model's own space (null takes them
   * away). They are drawn over the paint and left out of screenshots and photos.
   */
  setSeamOverlay(r: { position: Float32Array; color: Float32Array } | null): void {
    const old = this.seamOverlay
    if (old) {
      old.removeFromParent()
      old.geometry.dispose()
      ;(old.material as THREE.Material).dispose()
      this.seamOverlay = null
    }
    if (r && r.position.length && this.model) {
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.BufferAttribute(r.position, 3))
      g.setAttribute('color', new THREE.BufferAttribute(r.color, 3))
      const m = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 })
      const mesh = new THREE.Mesh(g, m)
      mesh.name = 'Seam Check'
      mesh.renderOrder = 10
      mesh.castShadow = mesh.receiveShadow = false
      mesh.raycast = () => undefined
      this.model.add(mesh)
      this.seamOverlay = mesh
    }
    this.requestRender()
  }

  private hideSeams(): boolean {
    const o = this.seamOverlay
    if (!o || !o.visible) return false
    o.visible = false
    return true
  }

  private showSeams(was: boolean): void {
    if (was && this.seamOverlay) this.seamOverlay.visible = true
  }

  /** Turns the camera to look straight at a point of the model (its own space) along its normal. */
  lookAtModelPoint(point: THREE.Vector3, normal: THREE.Vector3, distance: number): void {
    if (!this.model) return
    this.model.updateMatrixWorld(true)
    const m = this.model.matrixWorld
    const p = point.clone().applyMatrix4(m)
    const n = normal.clone().transformDirection(m)
    // A little from above, so the camera is not under the floor for a seam under the car.
    if (n.y < 0.15) n.y = 0.15
    n.normalize()
    const scale = new THREE.Vector3().setFromMatrixScale(m).x || 1
    this.turntable = false
    this.presetView = null
    this.controls.target.copy(p)
    this.camera.position.copy(p).addScaledVector(n, Math.max(this.controls.minDistance, distance * scale))
    this.controls.update()
    this.requestRender()
  }

  /** The camera and turntable, to carry over to another view. */
  cameraState(): { position: THREE.Vector3; target: THREE.Vector3; preset: CameraView | null; turntable: boolean; spin: number } {
    return { position: this.camera.position.clone(), target: this.controls.target.clone(), preset: this.presetView, turntable: this.turntable, spin: this.modelRoot.rotation.y }
  }

  setCameraState(s: ReturnType<Viewer['cameraState']>): void {
    this.turntable = s.turntable
    this.modelRoot.rotation.y = s.spin
    if (s.preset) {
      this.setView(s.preset)
      return
    }
    this.presetView = null
    this.camera.position.copy(s.position)
    this.controls.target.copy(s.target)
    this.controls.update()
    this.requestRender()
  }

  /**
   * Sets the vertical field of view in degrees, moving the camera back or in so the car keeps
   * its size on screen. Used to match the lens of a reference photo.
   */
  setLens(fov: number): void {
    const next = Math.min(60, Math.max(4, fov))
    const old = this.camera.fov
    if (Math.abs(next - old) < 1e-6) return
    const target = this.controls.target
    const dir = this.camera.position.clone().sub(target)
    const d = dir.length()
    const nd = dollyDistance(d, old, next)
    this.camera.fov = next
    this.camera.updateProjectionMatrix()
    // Room for the longest lens.
    this.controls.maxDistance = Math.max(this.controls.maxDistance, nd * 1.5)
    this.camera.position.copy(target).addScaledVector(dir.normalize(), nd)
    this.controls.update()
    this.requestRender()
  }

  /** Stands the model on the ground, centered, and sizes lights and camera limits to it. */
  private fitModel(object: THREE.Object3D): void {
    object.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(object)
    const size = box.getSize(new THREE.Vector3())
    const c = box.getCenter(new THREE.Vector3())
    object.position.x -= c.x
    object.position.z -= c.z
    object.position.y -= box.min.y
    object.updateMatrixWorld(true)
    this.bounds.setFromObject(object)
    this.radius = Math.max(size.x, size.y, size.z) * 0.62
    this.center.set(0, size.y * 0.4, 0)
    this.lighting.fit(this.radius, this.center, size)
    this.camera.near = this.radius * 0.02
    // Far enough for the grass beyond the tree line.
    this.camera.far = this.radius * 100
    this.camera.updateProjectionMatrix()
    this.controls.minDistance = this.radius * 0.3
    this.controls.maxDistance = this.radius * 12
  }

  partInfo(): PartInfo[] {
    return this.parts.map((p) => {
      const g = p.mesh.geometry
      const tri = g.index ? g.index.count / 3 : (g.getAttribute('position')?.count ?? 0) / 3
      const mat = Array.isArray(p.original) ? p.original[0] : p.original
      return {
        key: p.key,
        name: p.mesh.name || '(unnamed)',
        material: mat?.name || '',
        role: p.role,
        triangles: Math.round(tri),
        hasUv: !!g.getAttribute('uv'),
        hasUv2: !!g.getAttribute('uv1')
      }
    })
  }

  setPartRole(key: string, role: PartRole): void {
    const p = this.parts.find((q) => q.key === key)
    if (!p) return
    p.role = role
    this.modelVersion++
    this.applyRole(p)
    this.requestRender()
  }

  highlightPart(key: string | null): void {
    for (const p of this.parts) {
      const on = p.key === key
      if (on && !p.mesh.userData.__hl) {
        p.mesh.userData.__hl = p.mesh.material
        p.mesh.material = new THREE.MeshBasicMaterial({ color: 0xff8a00, wireframe: false, transparent: true, opacity: 0.85 })
      } else if (!on && p.mesh.userData.__hl) {
        ;(p.mesh.material as THREE.Material).dispose()
        p.mesh.material = p.mesh.userData.__hl
        delete p.mesh.userData.__hl
      }
    }
    this.requestRender()
  }

  private applyRole(p: { mesh: THREE.Mesh; original: THREE.Material | THREE.Material[]; role: PartRole }): void {
    p.mesh.visible = p.role !== 'hidden'
    switch (p.role) {
      case 'livery':
        p.mesh.material = this.liveryMaterial
        break
      case 'glass':
        p.mesh.material = this.glass
        p.mesh.castShadow = false
        break
      case 'tyre':
        p.mesh.material = this.tire
        break
      case 'rim':
        p.mesh.material = this.rim
        break
      case 'black':
        p.mesh.material = this.black
        break
      default:
        p.mesh.material = p.original
    }
  }

  setView(view: CameraView): void {
    // Far enough that every corner of the model's box is inside the view.
    const vfov = THREE.MathUtils.degToRad(this.camera.fov)
    const tv = Math.tan(vfov / 2)
    const th = tv * this.camera.aspect
    this.presetView = view
    const c = this.center
    const dirs: Record<CameraView, [number, number, number]> = {
      front34: [0.78, 0.32, 0.62],
      rear34: [-0.78, 0.32, -0.62],
      left: [0, 0.12, -1],
      right: [0, 0.12, 1],
      front: [1, 0.18, 0],
      rear: [-1, 0.18, 0],
      top: [0.0001, 1, 0]
    }
    // The viewer expects the front of the car to face +x. Loaded models are
    // usually -z forward (glTF); the user can rotate them in the parts panel.
    const d = new THREE.Vector3(...dirs[view]).normalize()
    const r = this.fitDistance(d, tv, th)
    this.camera.position.copy(c).addScaledVector(d, r)
    this.controls.target.copy(c)
    this.controls.update()
    this.requestRender()
  }

  /**
   * How far from the center along d the camera has to be for every corner of the model's box
   * to be inside the view, with a margin. tv and th are the tangents of half the field of view.
   */
  private fitDistance(d: THREE.Vector3, tv: number, th: number): number {
    const c = this.center
    if (this.bounds.isEmpty()) return this.radius * 2.25
    const up0 = Math.abs(d.y) > 0.99 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)
    const right = new THREE.Vector3().crossVectors(up0, d).normalize()
    const up = new THREE.Vector3().crossVectors(d, right).normalize()
    const b = this.bounds
    const p = new THREE.Vector3()
    let r = 0
    for (let i = 0; i < 8; i++) {
      p.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).sub(c)
      const z = p.dot(d)
      r = Math.max(r, z + Math.abs(p.dot(right)) / th, z + Math.abs(p.dot(up)) / tv)
    }
    return r * 1.08
  }

  /** Turns the model 90 degrees at a time: around Y to face it forward, X or Z to stand it up. */
  rotateModel(degrees: number, axis: 'x' | 'y' | 'z' = 'y'): void {
    const m = this.model
    if (!m) return
    // Turn about the parent's axes, so each button always does the same thing on screen.
    const v = new THREE.Vector3(axis === 'x' ? 1 : 0, axis === 'y' ? 1 : 0, axis === 'z' ? 1 : 0)
    m.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(v, (degrees * Math.PI) / 180))
    m.position.set(0, 0, 0)
    m.updateMatrixWorld(true)
    this.fitModel(m)
    if (this.presetView) this.setView(this.presetView)
    this.requestRender()
  }

  modelRotation(): [number, number, number] {
    const r = this.model?.rotation
    return r ? [r.x, r.y, r.z] : [0, 0, 0]
  }

  get modelObject(): THREE.Object3D | null {
    return this.model
  }

  liveryMeshes(): THREE.Mesh[] {
    return this.parts.filter((p) => p.role === 'livery').map((p) => p.mesh)
  }

  /** Meshes with a role, with their original material names (for car parts). */
  meshesWithRole(role: PartRole): THREE.Mesh[] {
    return this.parts.filter((p) => p.role === role).map((p) => p.mesh)
  }

  /** A part's own material name (its mesh wears the livery material). */
  originalMaterialName(mesh: THREE.Mesh): string {
    const p = this.parts.find((q) => q.mesh === mesh)
    const m = p ? (Array.isArray(p.original) ? p.original[0] : p.original) : null
    return m?.name ?? ''
  }

  /** A world point in the model's own space. */
  toModel(p: THREE.Vector3): THREE.Vector3 {
    if (!this.model) return p.clone()
    this.model.updateMatrixWorld(true)
    return p.clone().applyMatrix4(new THREE.Matrix4().copy(this.model.matrixWorld).invert())
  }

  /** The screen's up direction in the model's own space. */
  screenUp(): THREE.Vector3 {
    this.camera.updateMatrixWorld()
    const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1)
    if (!this.model) return up
    this.model.updateMatrixWorld(true)
    return up.transformDirection(new THREE.Matrix4().copy(this.model.matrixWorld).invert())
  }

  /** The model's matrix inside the turntable (its own space to the car's: +x front, +y up, z across). */
  modelMatrix(): THREE.Matrix4 {
    if (!this.model) return new THREE.Matrix4()
    this.model.updateMatrix()
    return this.model.matrix.clone()
  }

  /**
   * True when, looking down `normal` from `lift` above a point (model space), the first thing seen
   * is not the livery surface: another part of the model over it (a light panel, a mirror, glass),
   * or nothing within twice `lift` (the point is off the edge of the body or over an opening).
   */
  coveredAt(point: THREE.Vector3, normal: THREE.Vector3, lift: number): boolean {
    if (!this.model) return false
    this.model.updateMatrixWorld(true)
    const m = this.model.matrixWorld
    const p = point.clone().applyMatrix4(m)
    const n = normal.clone().transformDirection(m)
    const scale = new THREE.Vector3().setFromMatrixScale(m).x || 1
    const from = p.clone().addScaledVector(n, lift * scale)
    this.raycaster.set(from, n.clone().negate())
    this.raycaster.far = lift * scale * 2
    const targets = this.parts.filter((q) => q.role !== 'hidden').map((q) => q.mesh)
    const hits = this.raycaster.intersectObjects(targets, false)
    this.raycaster.far = Infinity
    for (const h of hits) {
      const part = this.parts.find((q) => q.mesh === h.object)
      if (part) return part.role !== 'livery'
    }
    return true
  }

  /** Livery-mapped surface under a client point, in document pixels. */
  pick(clientX: number, clientY: number): PickResult | null {
    const rect = this.renderer.domElement.getBoundingClientRect()
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1)
    // A view change sets the camera before the next frame updates its world matrix.
    this.camera.updateMatrixWorld()
    this.raycaster.setFromCamera(ndc, this.camera)
    const targets = this.parts.filter((p) => p.role !== 'hidden').map((p) => p.mesh)
    const hits = this.raycaster.intersectObjects(targets, false)
    for (const h of hits) {
      const part = this.parts.find((p) => p.mesh === h.object)
      if (!part) continue
      if (part.role !== 'livery') return null
      const uv = this.liveryTexture.channel === 1 ? h.uv1 : h.uv
      if (!uv) return null
      const u = uv.x - Math.floor(uv.x)
      const v = uv.y - Math.floor(uv.y)
      const x = u * this.docWidth
      const y = (this.flipY ? 1 - v : v) * this.docHeight
      return { x, y, point: h.point.clone() }
    }
    return null
  }

  setCursor(pos: { x: number; y: number } | null, radiusPx: number): void {
    const u = liveryUniforms(this.liveryMaterial)
    if (!pos) {
      if (u.cursorOn.value !== 0) {
        u.cursorOn.value = 0
        this.requestRender()
      }
      return
    }
    u.cursorOn.value = 1
    u.texSize.value = this.docWidth
    const cu = pos.x / this.docWidth
    const cv = this.flipY ? 1 - pos.y / this.docHeight : pos.y / this.docHeight
    u.cursorUv.value.set(cu, cv)
    u.cursorRadius.value = radiusPx
    this.noteMotion()
    this.requestRender()
  }

  /** Renders at the given size and returns a PNG data URL. */
  /** Renders the car from each preset view at width x height; the user's camera is left as it was. */
  renderViews(views: CameraView[], width: number, height: number): HTMLCanvasElement[] {
    const seams = this.hideSeams()
    const oldSize = this.renderer.getSize(new THREE.Vector2())
    const oldRatio = this.renderer.getPixelRatio()
    const oldAspect = this.camera.aspect
    const oldPos = this.camera.position.clone()
    const oldTarget = this.controls.target.clone()
    const oldPreset = this.presetView
    // The paint cursor and the region map preview stay out of the renders.
    const u = liveryUniforms(this.liveryMaterial)
    const oldRegion = u.showRegion.value
    const oldSharp = u.sharpOn.value
    u.sharpOn.value = 0
    const oldCursor = u.cursorOn.value
    const oldSel = u.selOn.value
    u.showRegion.value = 0
    u.cursorOn.value = 0
    u.selOn.value = 0
    const out: HTMLCanvasElement[] = []
    try {
      this.renderer.setPixelRatio(1)
      this.renderer.setSize(width, height, false)
      this.camera.aspect = width / height
      this.camera.updateProjectionMatrix()
      this.lighting.settle(this.camera)
      for (const view of views) {
        this.setView(view)
        this.camera.updateMatrixWorld()
        this.renderer.render(this.scene, this.camera)
        const c = document.createElement('canvas')
        c.width = width
        c.height = height
        c.getContext('2d')!.drawImage(this.renderer.domElement, 0, 0)
        out.push(c)
      }
    } finally {
      this.renderer.setPixelRatio(oldRatio)
      this.renderer.setSize(oldSize.x, oldSize.y, false)
      this.camera.aspect = oldAspect
      this.camera.updateProjectionMatrix()
      this.camera.position.copy(oldPos)
      this.controls.target.copy(oldTarget)
      this.controls.update()
      this.presetView = oldPreset
      u.showRegion.value = oldRegion
      u.sharpOn.value = oldSharp
      u.cursorOn.value = oldCursor
      u.selOn.value = oldSel
      this.requestRender()
    }
    this.showSeams(seams)
    return out
  }

  // ---------------------------------------------------------------- photo mode

  private photoSaved: { lighting: Lighting3D; compensation: number } | null = null
  /** Times the graphics context was lost (a picture drawn across one is blank). */
  private contextLosses = 0
  private dof: DepthOfField | null = null

  /** Sets Photo Mode's scene: a studio look, or the circuit's light. endPhoto() puts the view's own back. */
  setPhotoScene(look: StudioLook | null, lighting: Lighting3D | null, exposureStops: number): void {
    if (!this.photoSaved) this.photoSaved = { lighting: { ...this.lighting.settings }, compensation: this.lighting.compensation }
    this.lighting.update(lighting ?? { mode: 'studio' })
    this.lighting.setLook(look)
    this.lighting.compensation = this.photoSaved.compensation * 2 ** exposureStops
    this.requestRender()
  }

  /** Changes only the exposure of the photo scene. */
  setPhotoExposure(exposureStops: number): void {
    if (!this.photoSaved) return
    this.lighting.compensation = this.photoSaved.compensation * 2 ** exposureStops
    this.requestRender()
  }

  get inPhotoMode(): boolean {
    return !!this.photoSaved
  }

  endPhoto(): void {
    const s = this.photoSaved
    if (!s) return
    this.photoSaved = null
    this.lighting.update(s.lighting)
    this.lighting.setLook(null)
    this.lighting.compensation = s.compensation
    this.requestRender()
  }

  /** The largest picture the graphics card can draw in one go. */
  maxPhotoSize(): number {
    const caps = this.renderer.capabilities
    const gl = this.renderer.getContext()
    const rb = gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number
    const vp = gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array
    return Math.min(caps.maxTextureSize, rb, vp[0], vp[1])
  }

  /**
   * Renders the car for Photo Mode at width x height: the camera from the shot, the turntable
   * at rest, no paint cursor, selection or region preview, and depth of field when asked.
   * The user's camera and view are left as they were.
   */
  renderPhoto(shots: PhotoShot[], width: number, height: number): HTMLCanvasElement[] {
    const seams = this.hideSeams()
    const max = this.maxPhotoSize()
    if (width > max || height > max) throw new Error(`This graphics card draws pictures up to ${max} pixels across. Pick a smaller size.`)
    const oldSize = this.renderer.getSize(new THREE.Vector2())
    const oldRatio = this.renderer.getPixelRatio()
    const oldAspect = this.camera.aspect
    const oldFov = this.camera.fov
    const oldPos = this.camera.position.clone()
    const oldQuat = this.camera.quaternion.clone()
    const oldSpin = this.modelRoot.rotation.y
    const u = liveryUniforms(this.liveryMaterial)
    const oldRegion = u.showRegion.value
    const oldSharp = u.sharpOn.value
    u.sharpOn.value = 0
    const oldCursor = u.cursorOn.value
    const oldSel = u.selOn.value
    u.showRegion.value = 0
    u.cursorOn.value = 0
    u.selOn.value = 0
    this.modelRoot.rotation.y = 0
    this.modelRoot.updateMatrixWorld(true)
    this.lighting.flush()
    const out: HTMLCanvasElement[] = []
    const losses = this.contextLosses
    try {
      this.renderer.setPixelRatio(1)
      this.renderer.setSize(width, height, false)
      this.camera.aspect = width / height
      for (const shot of shots) {
        this.camera.fov = Math.min(90, Math.max(4, shot.fov))
        this.camera.updateProjectionMatrix()
        const tv = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2)
        const d = angleDirection(shot.yaw, shot.pitch)
        const r = this.fitDistance(d, tv, tv * this.camera.aspect) / Math.max(0.2, shot.fill)
        this.camera.position.copy(this.center).addScaledVector(d, r)
        this.camera.up.set(0, 1, 0)
        this.camera.lookAt(this.center)
        this.camera.updateMatrixWorld()
        this.lighting.settle(this.camera)
        this.renderer.render(this.scene, this.camera)
        const c = document.createElement('canvas')
        c.width = width
        c.height = height
        // Kept in memory rather than on the graphics card, so a big picture can't be lost
        // when the card runs short of memory.
        const g = c.getContext('2d', { willReadFrequently: true })!
        g.drawImage(this.renderer.domElement, 0, 0)
        if (shot.dof > 0.001) {
          this.renderer.getContext().finish()
          this.dof ??= new DepthOfField()
          this.dof.apply(this.renderer, this.scene, this.camera, c, this.focusRange(d, r, shot.sharpCar), shot.dof)
        }
        if (this.renderer.getContext().isContextLost() || this.contextLosses !== losses) throw new Error('The graphics card stopped while drawing the picture. Try a smaller size or less blur.')
        out.push(c)
      }
    } finally {
      // Big buffers go back to the graphics card at once; a second 4K picture can fail on a
      // card short of memory if they are kept.
      if (width * height > 2560 * 1440) this.dof?.release()
      this.renderer.setPixelRatio(oldRatio)
      this.renderer.setSize(oldSize.x, oldSize.y, false)
      this.camera.fov = oldFov
      this.camera.aspect = oldAspect
      this.camera.updateProjectionMatrix()
      this.camera.position.copy(oldPos)
      this.camera.quaternion.copy(oldQuat)
      this.modelRoot.rotation.y = oldSpin
      u.showRegion.value = oldRegion
      u.sharpOn.value = oldSharp
      u.cursorOn.value = oldCursor
      u.selOn.value = oldSel
      this.requestRender()
    }
    this.showSeams(seams)
    return out
  }

  /** The model's nose axis: along its longer level side, toward +z or +x (LMU's cars face +z). */
  carNose(): CarNose {
    const s = this.bounds.getSize(new THREE.Vector3())
    return s.x > s.z ? '+x' : '+z'
  }

  /**
   * Scene Photos: draws the car into a photo at width x height. The camera, the ground (a
   * banked turn leans the car with it) and the sun come from the scene; the car and its sun
   * shadow are drawn twice, over black and over white, and laid over the photo
   * (composeScape). The user's camera and view are left as they were.
   */
  renderScape(scene: ScapeScene, spotIndex: number, photo: CanvasImageSource, width: number, height: number, exposure = 0, nose: CarNose = this.carNose()): HTMLCanvasElement {
    const spot = scene.spots[Math.max(0, Math.min(scene.spots.length - 1, spotIndex))]
    const max = this.maxPhotoSize()
    if (width > max || height > max) throw new Error(`This graphics card draws pictures up to ${max} pixels across. Pick a smaller size.`)
    const seams = this.hideSeams()
    const oldSize = this.renderer.getSize(new THREE.Vector2())
    const oldRatio = this.renderer.getPixelRatio()
    const oldAspect = this.camera.aspect
    const oldFov = this.camera.fov
    const oldNear = this.camera.near
    const oldFar = this.camera.far
    const oldPos = this.camera.position.clone()
    const oldQuat = this.camera.quaternion.clone()
    const oldSpin = this.modelRoot.rotation.y
    const oldComp = this.lighting.compensation
    const u = liveryUniforms(this.liveryMaterial)
    const old = { region: u.showRegion.value, sharp: u.sharpOn.value, cursor: u.cursorOn.value, sel: u.selOn.value }
    u.showRegion.value = 0
    u.sharpOn.value = 0
    u.cursorOn.value = 0
    u.selOn.value = 0
    this.modelRoot.rotation.y = 0
    this.modelRoot.updateMatrixWorld(true)

    const view = scapeInCarFrame(scene.camera, spot, scene.sun, width / height, nose)
    // The ground around the car, invisible except for the car's shadow on it.
    const catcher = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), scapeShadowMaterial(scene.shadow))
    catcher.rotation.x = -Math.PI / 2
    // As far as the sun's shadow map reaches, fading out before its edge.
    catcher.scale.setScalar(this.radius * SCAPE_SHADOW_REACH * 2)
    catcher.position.y = this.radius * 0.001
    catcher.receiveShadow = true
    catcher.renderOrder = -1
    this.modelRoot.add(catcher)
    const contactOpacity = this.lighting.contact.material.opacity
    this.lighting.setScape(view.sun)
    this.lighting.contact.material.opacity = contactOpacity * scene.shadow
    this.lighting.compensation = 2 ** (scene.exposure + exposure)
    const losses = this.contextLosses
    try {
      this.renderer.setPixelRatio(1)
      this.renderer.setSize(width, height, false)
      this.camera.aspect = width / height
      this.camera.fov = scene.camera.fov
      this.camera.near = Math.max(0.05, spot.distance * 0.02)
      this.camera.far = spot.distance * 10 + this.radius * 20
      this.camera.updateProjectionMatrix()
      this.camera.position.copy(view.position)
      this.camera.quaternion.copy(view.quaternion)
      this.camera.updateMatrixWorld()
      this.lighting.settle(this.camera)
      const blur = scene.softness * height
      const pass = (color: number): ImageData => {
        this.lighting.setScapeBackground(new THREE.Color(color))
        this.renderer.render(this.scene, this.camera)
        const c = document.createElement('canvas')
        c.width = width
        c.height = height
        const g = c.getContext('2d', { willReadFrequently: true })!
        if (blur > 0.05) g.filter = `blur(${blur.toFixed(2)}px)`
        // Blur pulls in the edge; draw the background color first so it does not darken.
        g.fillStyle = color ? '#fff' : '#000'
        g.fillRect(0, 0, width, height)
        g.drawImage(this.renderer.domElement, 0, 0)
        return g.getImageData(0, 0, width, height)
      }
      const black = pass(0x000000)
      const white = pass(0xffffff)
      if (this.renderer.getContext().isContextLost() || this.contextLosses !== losses) throw new Error('The graphics card stopped while drawing the picture. Try a smaller size.')
      return composeScape(photo, black, white, width, height)
    } finally {
      this.modelRoot.remove(catcher)
      catcher.geometry.dispose()
      catcher.material.dispose()
      this.lighting.contact.material.opacity = contactOpacity
      this.lighting.compensation = oldComp
      this.lighting.setScape(null)
      this.renderer.setPixelRatio(oldRatio)
      this.renderer.setSize(oldSize.x, oldSize.y, false)
      this.camera.fov = oldFov
      this.camera.aspect = oldAspect
      this.camera.near = oldNear
      this.camera.far = oldFar
      this.camera.updateProjectionMatrix()
      this.camera.position.copy(oldPos)
      this.camera.quaternion.copy(oldQuat)
      this.modelRoot.rotation.y = oldSpin
      u.showRegion.value = old.region
      u.sharpOn.value = old.sharp
      u.cursorOn.value = old.cursor
      u.selOn.value = old.sel
      this.showSeams(seams)
      this.requestRender()
    }
  }

  // ---------------------------------------------------------------- video

  private capture: { size: THREE.Vector2; ratio: number; aspect: number; fov: number; pos: THREE.Vector3; quat: THREE.Quaternion; spin: number; turntable: boolean; region: number; cursor: number; sel: number; settled: boolean } | null = null

  /**
   * Starts drawing video frames at width x height: the view's own drawing stops (the turntable
   * rests), the paint cursor, selection and region preview are hidden. endCapture() puts it all back.
   */
  beginCapture(width: number, height: number): void {
    if (this.capture) this.endCapture()
    const max = this.maxPhotoSize()
    if (width > max || height > max) throw new Error(`This graphics card draws pictures up to ${max} pixels across. Pick a smaller size.`)
    const u = liveryUniforms(this.liveryMaterial)
    this.capture = {
      size: this.renderer.getSize(new THREE.Vector2()),
      ratio: this.renderer.getPixelRatio(),
      aspect: this.camera.aspect,
      fov: this.camera.fov,
      pos: this.camera.position.clone(),
      quat: this.camera.quaternion.clone(),
      spin: this.modelRoot.rotation.y,
      turntable: this.turntable,
      region: u.showRegion.value,
      cursor: u.cursorOn.value,
      sel: u.selOn.value,
      settled: false
    }
    this.turntable = false
    u.showRegion.value = 0
    u.cursorOn.value = 0
    u.selOn.value = 0
    this.lighting.flush()
    this.renderer.setPixelRatio(1)
    this.renderer.setSize(width, height, false)
    this.camera.aspect = width / height
    this.contextLossesAtCapture = this.contextLosses
  }

  private contextLossesAtCapture = 0

  /**
   * Draws one frame: the camera from the shot and the car turned `spinDeg` degrees on its
   * turntable (positive turns it to its left, seen from above). Returns the WebGL canvas, which
   * holds the frame until the next draw. With sweep, the car is framed for every turn (a
   * turntable); without, for this one (a still car). The exposure is metered once, on the first frame, so
   * the light does not pump as the car turns.
   */
  captureFrame(shot: PhotoShot, spinDeg: number, sweep = true): HTMLCanvasElement {
    const c = this.capture
    if (!c) throw new Error('beginCapture first')
    this.camera.fov = Math.min(90, Math.max(4, shot.fov))
    this.camera.updateProjectionMatrix()
    const tv = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2)
    const d = angleDirection(shot.yaw, shot.pitch)
    // Framed for the widest the car gets as it turns, so the nose never leaves the picture.
    const r = (sweep ? this.spinFitDistance(d, tv, tv * this.camera.aspect) : this.fitDistance(d, tv, tv * this.camera.aspect)) / Math.max(0.2, shot.fill)
    this.camera.position.copy(this.center).addScaledVector(d, r)
    this.camera.up.set(0, 1, 0)
    this.camera.lookAt(this.center)
    this.camera.updateMatrixWorld()
    this.modelRoot.rotation.y = THREE.MathUtils.degToRad(spinDeg)
    this.modelRoot.updateMatrixWorld(true)
    if (!c.settled) {
      this.lighting.settle(this.camera)
      c.settled = true
    }
    this.renderer.render(this.scene, this.camera)
    if (this.renderer.getContext().isContextLost() || this.contextLosses !== this.contextLossesAtCapture) throw new Error('The graphics card stopped while drawing the video. Try a smaller size.')
    return this.renderer.domElement
  }

  endCapture(): void {
    const c = this.capture
    if (!c) return
    this.capture = null
    const u = liveryUniforms(this.liveryMaterial)
    this.renderer.setPixelRatio(c.ratio)
    this.renderer.setSize(c.size.x, c.size.y, false)
    this.camera.fov = c.fov
    this.camera.aspect = c.aspect
    this.camera.updateProjectionMatrix()
    this.camera.position.copy(c.pos)
    this.camera.quaternion.copy(c.quat)
    this.modelRoot.rotation.y = c.spin
    this.turntable = c.turntable
    u.showRegion.value = c.region
    u.cursorOn.value = c.cursor
    u.selOn.value = c.sel
    this.requestRender()
  }

  get capturing(): boolean {
    return !!this.capture
  }

  /** fitDistance for every turn of the car: the box's corners turned about the turntable's axis. */
  private spinFitDistance(d: THREE.Vector3, tv: number, th: number): number {
    const c = this.center
    if (this.bounds.isEmpty()) return this.radius * 2.25
    const up0 = Math.abs(d.y) > 0.99 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)
    const right = new THREE.Vector3().crossVectors(up0, d).normalize()
    const up = new THREE.Vector3().crossVectors(d, right).normalize()
    const b = this.bounds
    const p = new THREE.Vector3()
    let r = 0
    // The turntable turns about the world y axis through x = z = 0 (fitModel centers the car there).
    for (let k = 0; k < 48; k++) {
      const a = (k / 48) * Math.PI * 2
      const cos = Math.cos(a)
      const sin = Math.sin(a)
      for (let i = 0; i < 8; i++) {
        const x = i & 1 ? b.max.x : b.min.x
        const z = i & 4 ? b.max.z : b.min.z
        p.set(x * cos + z * sin, i & 2 ? b.max.y : b.min.y, -x * sin + z * cos).sub(c)
        const depth = p.dot(d)
        r = Math.max(r, depth + Math.abs(p.dot(right)) / th, depth + Math.abs(p.dot(up)) / tv)
      }
    }
    return r * 1.04
  }

  /**
   * Copies the picture on the WebGL canvas into a 2D context. The pictures are opaque, so a
   * copy with no alpha means the browser's snapshot of a big canvas failed while the card was
   * still busy; the pixels are then read back directly.
   */
  /** The depths that stay sharp: the car's nearest and farthest points, or its center. */
  private focusRange(d: THREE.Vector3, r: number, wholeCar: boolean): { near: number; far: number } {
    if (!wholeCar || this.bounds.isEmpty()) return { near: r, far: r }
    const b = this.bounds
    const p = new THREE.Vector3()
    let near = Infinity
    let far = 0
    for (let i = 0; i < 8; i++) {
      p.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).sub(this.center)
      const z = r - p.dot(d)
      near = Math.min(near, z)
      far = Math.max(far, z)
    }
    return { near: Math.max(this.camera.near, near), far }
  }

  screenshot(width = 2560, height = 1440): string {
    const seams = this.hideSeams()
    const oldSize = this.renderer.getSize(new THREE.Vector2())
    const oldRatio = this.renderer.getPixelRatio()
    const oldAspect = this.camera.aspect
    // The paint cursor and the selection's shading stay out of the picture.
    const u = liveryUniforms(this.liveryMaterial)
    const oldCursor = u.cursorOn.value
    const oldSel = u.selOn.value
    u.cursorOn.value = 0
    u.selOn.value = 0
    this.renderer.setPixelRatio(1)
    this.renderer.setSize(width, height, false)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
    this.lighting.settle(this.camera)
    this.renderer.render(this.scene, this.camera)
    const url = this.renderer.domElement.toDataURL('image/png')
    u.cursorOn.value = oldCursor
    u.selOn.value = oldSel
    this.renderer.setPixelRatio(oldRatio)
    this.renderer.setSize(oldSize.x, oldSize.y, false)
    this.camera.aspect = oldAspect
    this.camera.updateProjectionMatrix()
    this.requestRender()
    this.showSeams(seams)
    return url
  }
}
