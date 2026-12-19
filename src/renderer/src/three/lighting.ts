import * as THREE from 'three'
import { Sky } from 'three/addons/objects/Sky.js'
import type { Lighting3D } from '../../../shared/ipc'
import { backdropCanvas, type StudioLook } from './photo'

// Lighting for the 3D view, modeled on how Le Mans Ultimate shows a car: the sun and sky
// over the Circuit de la Sarthe in race week, paint that reflects the sky and the track
// surroundings (asphalt, grass, tree line), filmic tone mapping, and exposure that adapts
// to the light the way the game's does. A dark studio with softboxes stands in for the
// showroom.

const { degToRad, lerp, smoothstep, clamp } = THREE.MathUtils

// Le Mans, race week: latitude 47.95 N, longitude 0.21 E, sun declination +23.3 degrees,
// clocks on CEST (UTC+2). The equation of time is under a minute in mid-June and is
// ignored. Sunrise comes out near 06:05, solar noon near 13:59 and sunset near 21:55,
// matching published times for that week.
const LAT = degToRad(47.95)
const DEC = degToRad(23.3)
const LON_DEG = 0.21
const UTC_OFFSET = 2

/** Elevation above the horizon and azimuth clockwise from north, in radians. */
export function sunPosition(clockHours: number): { elevation: number; azimuth: number } {
  const solarHours = clockHours - UTC_OFFSET + LON_DEG / 15
  const h = degToRad(15 * (solarHours - 12))
  const sinEl = Math.sin(LAT) * Math.sin(DEC) + Math.cos(LAT) * Math.cos(DEC) * Math.cos(h)
  const azimuth = Math.atan2(-Math.sin(h) * Math.cos(DEC), Math.cos(LAT) * Math.sin(DEC) - Math.sin(LAT) * Math.cos(DEC) * Math.cos(h))
  return { elevation: Math.asin(sinEl), azimuth: (azimuth + 2 * Math.PI) % (2 * Math.PI) }
}

export function formatClock(hours: number): string {
  const total = Math.round((((hours % 24) + 24) % 24) * 60)
  return `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

export const TIME_PRESETS = [
  { label: 'Dawn', time: 6.25 },
  { label: 'Midday', time: 14 },
  { label: 'Race Start', time: 16 },
  { label: 'Sunset', time: 21.75 },
  { label: 'Night', time: 1 }
]

/** The sky conditions offered in the game's session settings. */
export const WEATHER = [
  { id: 'clear', label: 'Clear', clouds: 0, wet: 0 },
  { id: 'light-clouds', label: 'Light Clouds', clouds: 0.22, wet: 0 },
  { id: 'partly-cloudy', label: 'Partially Cloudy', clouds: 0.45, wet: 0 },
  { id: 'mostly-cloudy', label: 'Mostly Cloudy', clouds: 0.68, wet: 0 },
  { id: 'overcast', label: 'Overcast', clouds: 0.9, wet: 0 },
  { id: 'light-rain', label: 'Light Rain', clouds: 0.95, wet: 0.6 },
  { id: 'rain', label: 'Rain', clouds: 1, wet: 1 }
]

export const LIGHTING_DEFAULTS: Lighting3D = { mode: 'studio', time: 16, heading: 0, weather: 'light-clouds' }

// Exposure is metered off an 18% gray ball at the car, seen from the camera, so the
// livery's own colors never change the exposure. KEY is the ball's mean linear luminance
// after exposure; ADAPT is the adaptation time in seconds.
const KEY = 0.16
const ADAPT = 0.6
const METER_LAYER = 2
const METER_SIZE = 16
/** A new light reading once the camera has turned more than about 2 degrees. */
const METER_TURN_COS = Math.cos((2 * Math.PI) / 180)
/** At most one light reading per this many milliseconds. */
const METER_SPACING_MS = 150

// Direct sun relative to the sky shader's brightness, measured with the meter: the sun
// gives about five times the sky's light on a level surface under a high, clear sun, as it
// does outdoors.
const SUN_SCALE = 260

/** How far the sun's shadow map reaches around the car in a scene photo, in car radii. */
export const SCAPE_SHADOW_REACH = 2.4

// Sun strength by elevation, the same falloff three's Sky shader uses for the sky itself
// (Preetham), so sun and sky dim together toward the horizon.
function sunStrength(elevation: number): number {
  const zenith = Math.PI / 2 - elevation
  return Math.max(0, 1 - Math.exp(-(1.6110731556870734 - zenith) / 1.5))
}

interface TrackMaterials {
  asphalt: THREE.MeshStandardMaterial
  grass: THREE.MeshStandardMaterial
  trees: THREE.MeshStandardMaterial
}

export class Lighting {
  readonly settings: Lighting3D = { ...LIGHTING_DEFAULTS }
  /** Multiplies the metered exposure (the Exposure slider). */
  compensation = 1
  /** Called when the scene needs a new frame. */
  onChange?: () => void
  /** Soft dark patch under the car standing in for ambient occlusion. Parent it to the turntable. */
  readonly contact: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>
  private radius = 3
  private readonly center = new THREE.Vector3(0, 0.5, 0)
  private readonly size = new THREE.Vector3(4.8, 1.1, 2)
  private readonly sunDir = new THREE.Vector3()
  private readonly pmrem: THREE.PMREMGenerator
  private readonly studioEnv: THREE.Texture
  private readonly studioBackground = new THREE.Color(0x17191d)
  private readonly sky = new Sky()
  private readonly skyScene = new THREE.Scene()
  private readonly envScene = new THREE.Scene()
  private readonly envSky: THREE.Mesh
  private readonly envSun = new THREE.DirectionalLight(0xffffff, 1)
  private readonly mainSky: THREE.Mesh
  private skyTarget: THREE.WebGLRenderTarget | null = null
  private envTarget: THREE.WebGLRenderTarget | null = null
  private readonly mats: TrackMaterials
  private readonly track: THREE.Group
  private readonly envTrack: THREE.Group
  private readonly studioFloor: THREE.Mesh<THREE.CircleGeometry, THREE.MeshStandardMaterial>
  private readonly sun = new THREE.DirectionalLight(0xffffff, 1)
  private readonly floods: THREE.SpotLight[]

  /**
   * What the shadow maps depend on, besides the car: the shadow casting lights, where they
   * point and their shadow cameras. Changes when the light is set up again.
   */
  shadowKey(): string {
    const parts: number[] = []
    for (const l of [this.sun, ...this.floods]) {
      if (!l.castShadow) {
        parts.push(0)
        continue
      }
      l.updateMatrixWorld()
      l.target.updateMatrixWorld()
      const c = l.shadow.camera as THREE.OrthographicCamera & THREE.PerspectiveCamera
      parts.push(1, ...l.matrixWorld.elements, ...l.target.matrixWorld.elements, l.shadow.mapSize.x, c.near, c.far, c.left ?? 0, c.right ?? 0, c.top ?? 0, c.bottom ?? 0)
    }
    return parts.join(',')
  }
  private readonly meterBall: THREE.Mesh
  private readonly meterCam = new THREE.PerspectiveCamera(30, 1, 0.01, 10)
  private readonly meterTarget = new THREE.WebGLRenderTarget(METER_SIZE, METER_SIZE, { type: THREE.FloatType })
  private readonly meterBuf = new Float32Array(METER_SIZE * METER_SIZE * 4)
  private readonly asyncBuf = new Float32Array(METER_SIZE * METER_SIZE * 4)
  private readonly meterDir = new THREE.Vector3()
  /** Where the last reading was taken from, when, and for which light. */
  private readonly lastMeterDir = new THREE.Vector3()
  private lastMeterGeneration = -1
  private lastMeterTime = -Infinity
  private meterTimer = 0
  private readonly clearColor = new THREE.Color()
  private logExposure = 0
  private targetLog = 0
  private snap = true
  private metering = false
  /** Frames drawn since the reading in flight was taken. */
  private sinceMeter = 0
  /** Bumped when the light changes, so a reading taken before is dropped. */
  private generation = 0
  private lastTime = 0
  private pending = false
  /** Photo Mode's studio look, in place of the plain studio while it is set. */
  private look: StudioLook | null = null
  /** Scene Photos: the sun's direction in the car's frame, and the background to draw the car over. */
  private scape: { sun: THREE.Vector3; background: THREE.Color } | null = null
  private lookBackdrop: THREE.CanvasTexture | null = null
  private readonly envs = new Map<StudioLook['env'], THREE.Texture>()

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene
  ) {
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFShadowMap
    this.pmrem = new THREE.PMREMGenerator(renderer)

    // Studio: dark room, softboxes; prefiltered once.
    this.studioEnv = this.pmrem.fromScene(studioScene(), 0.02).texture

    // Sky, in three places sharing one material: a sky-only scene (to light the
    // surroundings in the reflection pass), the reflection scene (sky plus surroundings,
    // seen from the car) and the main scene (the backdrop).
    this.skyScene.add(this.sky)
    this.envSky = new THREE.Mesh(this.sky.geometry, this.sky.material)
    this.envScene.add(this.envSky, this.envSun, this.envSun.target)
    this.mainSky = new THREE.Mesh(this.sky.geometry, this.sky.material)
    this.mainSky.frustumCulled = false
    scene.add(this.mainSky)

    this.mats = trackMaterials(renderer)
    this.track = makeTrack(this.mats, true)
    this.envTrack = makeTrack(this.mats, false)
    scene.add(this.track)
    this.envScene.add(this.envTrack)

    this.studioFloor = new THREE.Mesh(
      new THREE.CircleGeometry(1, 96),
      new THREE.MeshStandardMaterial({ color: new THREE.Color().setScalar(0.018), roughness: 0.5, transparent: true, alphaMap: radialFade() })
    )
    this.studioFloor.rotation.x = -Math.PI / 2
    this.studioFloor.receiveShadow = true
    scene.add(this.studioFloor)

    this.contact = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.6, alphaMap: contactShadow(), depthWrite: false })
    )
    this.contact.rotation.x = -Math.PI / 2
    this.contact.renderOrder = 1
    scene.add(this.contact)

    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(2048, 2048)
    this.sun.shadow.bias = -0.0004
    this.sun.shadow.normalBias = 0.02
    this.sun.layers.enable(METER_LAYER) // lights are culled by layer too
    scene.add(this.sun, this.sun.target)

    // Floodlights on four masts, used after dusk.
    this.floods = [0, 1, 2, 3].map((i) => {
      const spot = new THREE.SpotLight(0xfff1dc, 0, 0, 0.55, 0.6, 0)
      spot.castShadow = i < 2
      spot.shadow.mapSize.set(1024, 1024)
      spot.shadow.bias = -0.0005
      spot.layers.enable(METER_LAYER)
      scene.add(spot, spot.target)
      return spot
    })

    // Light meter: a gray ball only the meter camera sees.
    this.meterBall = new THREE.Mesh(
      new THREE.SphereGeometry(1, 32, 16),
      new THREE.MeshStandardMaterial({ color: new THREE.Color().setScalar(0.18), roughness: 1, metalness: 0 })
    )
    this.meterBall.layers.set(METER_LAYER)
    scene.add(this.meterBall)
    this.meterCam.layers.set(METER_LAYER)

    this.fit(3)
  }

  dispose(): void {
    window.clearTimeout(this.meterTimer)
    for (const t of this.envs.values()) t.dispose()
    this.lookBackdrop?.dispose()
    this.skyTarget?.dispose()
    this.envTarget?.dispose()
    this.studioEnv.dispose()
    this.meterTarget.dispose()
    this.pmrem.dispose()
  }

  /** Studio backdrop color. */
  setBackground(color: string): void {
    this.studioBackground.set(color)
    if (this.settings.mode === 'studio' && !this.look) this.scene.background = this.studioBackground
    this.onChange?.()
  }

  /** Photo Mode's studio look (backdrop, floor, reflections), or null for the plain studio. */
  setLook(look: StudioLook | null): void {
    this.look = look
    this.lookBackdrop?.dispose()
    this.lookBackdrop = null
    if (look) {
      this.lookBackdrop = new THREE.CanvasTexture(backdropCanvas(look))
      this.lookBackdrop.colorSpace = THREE.SRGBColorSpace
    }
    this.pending = false
    this.apply()
  }

  /**
   * Scene Photos: outdoor light with the sun from `sun` (in the car's frame) instead of from
   * the clock, and no sky or track drawn, only `background`, so the car can be laid over a
   * photo. null goes back to the normal view.
   */
  setScape(sun: THREE.Vector3 | null, background = new THREE.Color(0x000000)): void {
    this.scape = sun ? { sun: sun.clone().normalize(), background } : null
    // A wider shadow map, so the car's shadow on the photo's ground is not cut short.
    const cam = this.sun.shadow.camera
    const reach = this.radius * (sun ? SCAPE_SHADOW_REACH : 1.4)
    cam.left = cam.bottom = -reach
    cam.right = cam.top = reach
    cam.far = this.radius * (sun ? 14 : 10)
    cam.updateProjectionMatrix()
    this.pending = false
    this.apply()
  }

  /** The Scene Photos background, changed between the two passes of a render. */
  setScapeBackground(color: THREE.Color): void {
    if (!this.scape) return
    this.scape.background.copy(color)
    this.scene.background = this.scape.background
  }

  /** Applies a change from update() now instead of on the next frame (for renders). */
  flush(): void {
    if (!this.pending) return
    this.pending = false
    this.apply()
  }

  update(patch: Partial<Lighting3D>): void {
    Object.assign(this.settings, patch)
    if (!WEATHER.some((w) => w.id === this.settings.weather)) this.settings.weather = LIGHTING_DEFAULTS.weather
    // Slider drags fire fast; rebuild the reflections at most once per frame.
    if (this.pending) return
    this.pending = true
    requestAnimationFrame(() => {
      if (!this.pending) return
      this.pending = false
      this.apply()
    })
  }

  /**
   * Sizes everything to the car: the radius of its bounding sphere, the point the camera
   * orbits, and its bounding box size (its length is the longer of x and z).
   */
  fit(radius: number, center = new THREE.Vector3(0, radius * 0.2, 0), size: THREE.Vector3 | null = null): void {
    const r = radius
    this.radius = r
    this.center.copy(center)
    if (size) this.size.copy(size)
    else this.size.set(r * 1.7, r * 0.4, r * 0.7)
    const alongX = this.size.x >= this.size.z
    const carWidth = Math.min(this.size.x, this.size.z)
    layoutTrack(this.track, r, carWidth, alongX)
    layoutTrack(this.envTrack, r, carWidth, alongX)
    this.mats.asphalt.map!.repeat.set(1, (r * 180) / (carWidth * 6.5))

    for (const sky of [this.sky, this.envSky, this.mainSky]) sky.scale.setScalar(r * 150)
    this.studioFloor.scale.setScalar(r * 30)
    this.contact.scale.set(this.size.x * 1.6, this.size.z * 1.6, 1)
    this.contact.position.set(0, r * 0.002, 0)

    const cam = this.sun.shadow.camera
    cam.left = cam.bottom = -r * 1.4
    cam.right = cam.top = r * 1.4
    cam.near = r * 0.1
    cam.far = r * 10
    cam.updateProjectionMatrix()
    this.floods.forEach((spot, i) => {
      const a = Math.PI / 4 + (i * Math.PI) / 2
      spot.position.set(Math.cos(a) * r * 2.2, r * 2.4, Math.sin(a) * r * 2.2)
      spot.target.position.copy(this.center)
      spot.shadow.camera.near = r * 0.3
      spot.shadow.camera.far = r * 8
    })
    this.meterBall.position.copy(this.center)
    this.meterBall.scale.setScalar(r * 0.05)
    this.apply()
  }

  private apply(): void {
    if (this.settings.mode === 'track' || this.scape) this.applyTrack()
    else this.applyStudio()
    if (this.scape) {
      this.mainSky.visible = false
      this.track.visible = false
      this.scene.background = this.scape.background
    }
    // A dark floodlight casts no shadow, but three.js would still draw the car into its
    // shadow map on every frame.
    this.floods.forEach((spot, i) => (spot.castShadow = i < 2 && spot.intensity > 0))
    this.sun.target.position.copy(this.center)
    this.sun.position.copy(this.center).addScaledVector(this.sunDir, this.radius * 4)
    // A new light sets the exposure at once; adaptation is for moving the camera.
    this.snap = true
    this.generation++
    this.onChange?.()
  }

  private applyStudio(): void {
    const { scene, look } = this
    scene.environment = look ? this.lookEnv(look.env) : this.studioEnv
    scene.background = look ? this.lookBackdrop : this.studioBackground
    scene.environmentIntensity = 1
    this.mainSky.visible = false
    this.track.visible = false
    this.studioFloor.visible = true
    this.studioFloor.material.color.setScalar(look ? look.floor : 0.018)
    this.studioFloor.material.roughness = look ? look.floorRoughness : 0.5
    this.studioFloor.scale.setScalar(this.radius * (look ? look.floorSize : 30))
    // Key light straight down from the overhead softboxes, for the shadow.
    this.sunDir.set(0.25, 1, 0.15).normalize()
    this.sun.color.set(0xffffff)
    this.sun.intensity = 1.6
    this.sun.shadow.radius = 10
    for (const spot of this.floods) spot.intensity = 0
    this.contact.material.opacity = look ? look.contact : 0.75
  }

  private lookEnv(kind: StudioLook['env']): THREE.Texture {
    if (kind === 'studio') return this.studioEnv
    let t = this.envs.get(kind)
    if (!t) {
      t = this.pmrem.fromScene(kind === 'garage' ? garageScene() : whiteScene(), 0.02).texture
      this.envs.set(kind, t)
    }
    return t
  }

  private applyTrack(): void {
    const { scene, settings, radius: r } = this
    const weather = this.scape ? WEATHER[0] : (WEATHER.find((w) => w.id === settings.weather) ?? WEATHER[1])
    const { clouds, wet } = weather
    const sun = sunPosition(settings.time)
    let elevation = sun.elevation
    // Scene north is -Z. Heading is the car's compass heading, so turning the car to the
    // east moves the sun the other way around it.
    const az = sun.azimuth - degToRad(settings.heading)
    this.sunDir.set(Math.sin(az) * Math.cos(elevation), Math.sin(elevation), -Math.cos(az) * Math.cos(elevation))
    if (this.scape) {
      this.sunDir.copy(this.scape.sun)
      elevation = Math.asin(clamp(this.sunDir.y, -1, 1))
    }

    const u = this.sky.material.uniforms
    u.sunPosition.value.copy(this.sunDir)
    // Little haze under cloud, so the cloud deck, not blue haze, sets the color of the
    // light: overcast reads gray, as in the game.
    u.turbidity.value = lerp(2.5, 4, clouds)
    u.rayleigh.value = lerp(1.6, 1, clouds)
    u.mieCoefficient.value = lerp(0.005, 0.01, clouds)
    u.mieDirectionalG.value = 0.8
    if (u.cloudCoverage) u.cloudCoverage.value = clouds
    if (u.cloudDensity) u.cloudDensity.value = lerp(0.3, 0.95, clouds)
    if (u.showSunDisc) u.showSunDisc.value = clouds < 0.75 ? 1 : 0

    const sinEl = Math.sin(elevation)
    const day = smoothstep(sinEl, Math.sin(degToRad(-4)), Math.sin(degToRad(4)))
    const direct = sunStrength(elevation) * (1 - 0.94 * smoothstep(clouds, 0.35, 0.92))
    const golden = smoothstep(sinEl, 0.02, 0.4)
    const sunColor = new THREE.Color().setRGB(1, lerp(0.62, 0.96, golden), lerp(0.36, 0.9, golden))
    const sunIntensity = SUN_SCALE * direct * (1 - 0.5 * wet)

    const m = this.mats
    m.asphalt.color.setScalar(lerp(0.36, 0.17, wet))
    m.asphalt.roughness = lerp(0.9, 0.12, wet)
    m.grass.color.set(0x4d5c30).multiplyScalar(lerp(1, 0.75, wet))
    m.grass.roughness = lerp(1, 0.6, wet)

    // Pass 1: the sky alone, to light the surroundings. Pass 2: sky and surroundings seen
    // from the car, for the paint's reflections.
    this.skyTarget?.dispose()
    this.skyTarget = this.pmrem.fromScene(this.skyScene, 0, r * 0.05, r * 250)
    this.envScene.environment = this.skyTarget.texture
    this.envSun.color.copy(sunColor)
    this.envSun.intensity = sunIntensity
    this.envSun.target.position.copy(this.center)
    this.envSun.position.copy(this.center).addScaledVector(this.sunDir, r * 10)
    this.envTarget?.dispose()
    this.envTarget = this.pmrem.fromScene(this.envScene, 0, r * 0.05, r * 250, { position: this.center })

    scene.environment = this.envTarget.texture
    scene.background = null
    scene.environmentIntensity = 1
    this.mainSky.visible = true
    this.track.visible = true
    this.studioFloor.visible = false

    this.sun.color.copy(sunColor)
    this.sun.intensity = sunIntensity
    this.sun.shadow.radius = 1.5 + clouds * 14
    for (const spot of this.floods) spot.intensity = 2.2 * (1 - day)
    this.contact.material.opacity = lerp(0.45, 0.7, clouds)
  }

  /**
   * Call before each render. Meters the light (one reading in flight at a time; the read
   * back is asynchronous, so it never stalls the GPU) and eases the exposure toward the
   * reading, as the game's eye adaptation does. Returns true while the exposure is still
   * settling. The view draws on demand, so a reading that comes back after the last frame
   * asks for another frame if the view changed since it was taken.
   */
  expose(camera: THREE.Camera): boolean {
    const now = performance.now()
    const dt = this.lastTime ? Math.min(0.1, (now - this.lastTime) / 1000) : 0
    this.lastTime = now
    this.meterDir.copy(camera.position).sub(this.center).normalize()
    if (this.snap) {
      this.settle(camera)
      return false
    }
    this.sinceMeter++
    // The gray ball's brightness depends only on the light and the side it is seen from, so
    // painting, or a camera that barely turned, needs no new reading. A reading makes the
    // GPU finish all its work before the next frame, so they are also spaced out.
    const turned = this.meterDir.dot(this.lastMeterDir) < METER_TURN_COS || this.generation !== this.lastMeterGeneration
    const wait = METER_SPACING_MS - (now - this.lastMeterTime)
    if (!this.metering && turned && wait > 0) {
      window.clearTimeout(this.meterTimer)
      this.meterTimer = window.setTimeout(() => this.onChange?.(), wait)
    }
    if (!this.metering && turned && wait <= 0) {
      this.lastMeterDir.copy(this.meterDir)
      this.lastMeterGeneration = this.generation
      this.lastMeterTime = now
      this.metering = true
      this.sinceMeter = 0
      const generation = this.generation
      this.renderMeter(this.meterDir)
      this.renderer.readRenderTargetPixelsAsync(this.meterTarget, 0, 0, METER_SIZE, METER_SIZE, this.asyncBuf).then(
        (buf) => {
          this.metering = false
          if (generation === this.generation) this.setTarget(meanLuminance(buf as Float32Array))
          if (this.sinceMeter > 0 || Math.abs(this.targetLog - this.logExposure) > 0.01) this.onChange?.()
        },
        () => (this.metering = false)
      )
    }
    this.logExposure += (this.targetLog - this.logExposure) * (1 - Math.exp(-dt / ADAPT))
    this.renderer.toneMappingExposure = 2 ** this.logExposure * this.compensation
    return Math.abs(this.targetLog - this.logExposure) > 0.01
  }

  /** Meters now, waiting for the reading, and sets the exposure to it (for renders and screenshots). */
  settle(camera: THREE.Camera): void {
    if (this.snap) {
      this.snap = false
      this.meterDir.copy(camera.position).sub(this.center).normalize()
      this.renderMeter(this.meterDir)
      this.renderer.readRenderTargetPixels(this.meterTarget, 0, 0, METER_SIZE, METER_SIZE, this.meterBuf)
      this.setTarget(meanLuminance(this.meterBuf))
      this.lastMeterDir.copy(this.meterDir)
      this.lastMeterGeneration = this.generation
      this.lastMeterTime = performance.now()
      this.logExposure = this.targetLog
    }
    this.renderer.toneMappingExposure = 2 ** this.logExposure * this.compensation
  }

  private setTarget(lum: number): void {
    if (lum > 1e-6) this.targetLog = clamp(Math.log2(KEY / lum), -14, 14)
  }

  /** Renders the gray ball, seen from the given direction, into the meter target. */
  private renderMeter(dir: THREE.Vector3): void {
    const { renderer, scene, meterCam: cam, meterBall: ball } = this
    const d = ball.scale.x / Math.sin(degToRad(cam.fov / 2))
    cam.position.copy(ball.position).addScaledVector(dir, d)
    cam.near = d * 0.5
    cam.far = d * 2
    cam.lookAt(ball.position)
    cam.updateProjectionMatrix()

    const prevTarget = renderer.getRenderTarget()
    const prevBackground = scene.background
    const prevAutoUpdate = renderer.shadowMap.autoUpdate
    const prevAlpha = renderer.getClearAlpha()
    renderer.getClearColor(this.clearColor)
    scene.background = null
    renderer.shadowMap.autoUpdate = false
    renderer.setRenderTarget(this.meterTarget)
    renderer.setClearColor(0x000000, 0)
    renderer.clear()
    renderer.render(scene, cam)
    renderer.setRenderTarget(prevTarget)
    renderer.setClearColor(this.clearColor, prevAlpha)
    renderer.shadowMap.autoUpdate = prevAutoUpdate
    scene.background = prevBackground
  }
}

/** Mean linear luminance of the pixels the ball covers. */
function meanLuminance(b: Float32Array): number {
  let sum = 0
  let n = 0
  for (let i = 0; i < b.length; i += 4) {
    if (b[i + 3] < 0.5) continue
    sum += 0.2126 * b[i] + 0.7152 * b[i + 1] + 0.0722 * b[i + 2]
    n++
  }
  return n ? sum / n : 0
}

// ---------- scene pieces ----------

function studioScene(): THREE.Scene {
  const s = new THREE.Scene()
  const basic = (v: number): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ color: new THREE.Color().setScalar(v), side: THREE.DoubleSide })
  const roomMat = basic(0.012)
  roomMat.side = THREE.BackSide
  const room = new THREE.Mesh(new THREE.BoxGeometry(40, 14, 40), roomMat)
  room.position.y = 5
  s.add(room)
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), basic(0.02))
  floor.rotation.x = -Math.PI / 2
  floor.position.y = -1.99
  s.add(floor)
  const panel = (w: number, h: number, v: number, x: number, y: number, z: number): void => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), basic(v))
    m.position.set(x, y, z)
    m.lookAt(0, y > 6 ? 0 : y, 0)
    s.add(m)
  }
  // Overhead strips, long highlights along the roof and bonnet.
  for (const x of [-3.2, 0, 3.2]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 18), basic(5))
    m.rotation.x = Math.PI / 2
    m.position.set(x, 8, 0)
    s.add(m)
  }
  // Low strips on all four walls: a clean horizon line along the flanks.
  panel(22, 0.9, 2.2, 0, 1.2, -19)
  panel(22, 0.9, 2.2, 0, 1.2, 19)
  panel(22, 0.9, 2.2, -19, 1.2, 0)
  panel(22, 0.9, 2.2, 19, 1.2, 0)
  // Key and fill softboxes.
  panel(9, 6, 2.6, 13, 5, 11)
  panel(9, 6, 0.9, -13, 5, -11)
  return s
}

/** A pit garage: gray walls, rows of strip lights across the ceiling, a bright door behind. */
function garageScene(): THREE.Scene {
  const s = new THREE.Scene()
  const basic = (v: number): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ color: new THREE.Color().setScalar(v), side: THREE.DoubleSide })
  const roomMat = basic(0.05)
  roomMat.side = THREE.BackSide
  const room = new THREE.Mesh(new THREE.BoxGeometry(24, 8, 14), roomMat)
  room.position.y = 2
  s.add(room)
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(24, 14), basic(0.08))
  floor.rotation.x = -Math.PI / 2
  floor.position.y = -1.99
  s.add(floor)
  // Strip lights in rows across the car.
  for (let x = -9; x <= 9; x += 3) {
    for (const z of [-3.5, 0, 3.5]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 2.4), basic(6))
      m.rotation.x = Math.PI / 2
      m.position.set(x, 5.9, z)
      s.add(m)
    }
  }
  // The open garage door onto the pit lane, and a lit tool wall at the back.
  const door = new THREE.Mesh(new THREE.PlaneGeometry(10, 4.5), basic(1.8))
  door.position.set(0, 0.6, 6.95)
  door.lookAt(0, 0.6, 0)
  s.add(door)
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(14, 1.2), basic(0.7))
  wall.position.set(0, 1.5, -6.95)
  wall.lookAt(0, 1.5, 0)
  s.add(wall)
  return s
}

/** A white cyclorama: bright walls, a big overhead softbox and soft side light. */
function whiteScene(): THREE.Scene {
  const s = new THREE.Scene()
  const basic = (v: number): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ color: new THREE.Color().setScalar(v), side: THREE.DoubleSide })
  const roomMat = basic(0.55)
  roomMat.side = THREE.BackSide
  const room = new THREE.Mesh(new THREE.BoxGeometry(30, 14, 30), roomMat)
  room.position.y = 5
  s.add(room)
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), basic(0.45))
  floor.rotation.x = -Math.PI / 2
  floor.position.y = -1.99
  s.add(floor)
  const top = new THREE.Mesh(new THREE.PlaneGeometry(10, 16), basic(3))
  top.rotation.x = Math.PI / 2
  top.position.set(0, 8, 0)
  s.add(top)
  for (const z of [-12, 12]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(16, 5), basic(1.6))
    m.position.set(0, 3, z)
    m.lookAt(0, 3, 0)
    s.add(m)
  }
  return s
}

function trackMaterials(renderer: THREE.WebGLRenderer): TrackMaterials {
  const asphaltMap = new THREE.CanvasTexture(asphaltCanvas())
  asphaltMap.colorSpace = THREE.SRGBColorSpace
  asphaltMap.wrapS = asphaltMap.wrapT = THREE.RepeatWrapping
  asphaltMap.anisotropy = renderer.capabilities.getMaxAnisotropy()
  const treeMap = new THREE.CanvasTexture(treeCanvas())
  treeMap.colorSpace = THREE.SRGBColorSpace
  treeMap.wrapS = THREE.RepeatWrapping
  treeMap.repeat.set(9, 1)
  return {
    asphalt: new THREE.MeshStandardMaterial({ map: asphaltMap, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 }),
    grass: new THREE.MeshStandardMaterial({ color: 0x4d5c30, roughness: 1 }),
    trees: new THREE.MeshStandardMaterial({ color: 0x3a4a2c, map: treeMap, roughness: 1, alphaTest: 0.5, side: THREE.DoubleSide })
  }
}

function makeTrack(mats: TrackMaterials, receiveShadow: boolean): THREE.Group {
  const group = new THREE.Group()
  const grass = new THREE.Mesh(new THREE.CircleGeometry(1, 96), mats.grass)
  grass.rotation.x = -Math.PI / 2
  grass.name = 'grass'
  const asphalt = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mats.asphalt)
  asphalt.rotation.x = -Math.PI / 2
  asphalt.name = 'asphalt'
  const trees = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 160, 1, true), mats.trees)
  trees.name = 'trees'
  grass.receiveShadow = asphalt.receiveShadow = receiveShadow
  group.add(grass, asphalt, trees)
  return group
}

// A straight: track 6.5 car widths wide running along the car, grass, and a tree line
// about four degrees high all round.
function layoutTrack(group: THREE.Group, r: number, carWidth: number, alongX: boolean): void {
  const grass = group.getObjectByName('grass')!
  const asphalt = group.getObjectByName('asphalt')!
  const trees = group.getObjectByName('trees')!
  grass.scale.setScalar(r * 90)
  asphalt.scale.set(carWidth * 6.5, r * 180, 1)
  asphalt.rotation.z = alongX ? Math.PI / 2 : 0
  trees.scale.set(r * 45, r * 3.2, r * 45)
  trees.position.y = r * 1.6
}

function seeded(seed: number): () => number {
  let s = seed
  return () => (s = (s * 16807) % 2147483647) / 2147483647
}

function asphaltCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = c.height = 512
  const g = c.getContext('2d')!
  const img = g.createImageData(512, 512)
  const rnd = seeded(11)
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 118 + (rnd() - 0.5) * 34 - (rnd() < 0.02 ? 30 : 0)
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v
    img.data[i + 3] = 255
  }
  g.putImageData(img, 0, 0)
  // Painted edge lines.
  g.fillStyle = '#e6e6e6'
  g.fillRect(512 * 0.02, 0, 512 * 0.016, 512)
  g.fillRect(512 * 0.964, 0, 512 * 0.016, 512)
  return c
}

function treeCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = 2048
  c.height = 128
  const g = c.getContext('2d')!
  const rnd = seeded(7)
  g.fillStyle = 'rgb(200,200,200)'
  g.fillRect(0, 104, c.width, 24) // undergrowth
  for (let x = -24; x < c.width + 24; x += 5 + rnd() * 11) {
    const top = 6 + rnd() * 70
    const w = 9 + rnd() * 20
    const tall = rnd() < 0.18 // poplars
    const shade = Math.round(170 + rnd() * 85)
    g.fillStyle = `rgb(${shade},${shade},${shade})`
    g.beginPath()
    g.ellipse(x, top + (tall ? w * 2.2 : w), tall ? w * 0.45 : w, tall ? w * 2.2 : w * 1.05, 0, 0, Math.PI * 2)
    g.fill()
    g.fillRect(x - w * 0.5, top + w, w, 128)
  }
  return c
}

function radialFade(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')!
  const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128)
  grad.addColorStop(0, '#fff')
  grad.addColorStop(0.35, '#fff')
  grad.addColorStop(1, '#000')
  g.fillStyle = grad
  g.fillRect(0, 0, 256, 256)
  return new THREE.CanvasTexture(c)
}

function contactShadow(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')!
  g.fillStyle = '#000'
  g.fillRect(0, 0, 128, 128)
  g.filter = 'blur(12px)'
  g.fillStyle = '#fff'
  g.fillRect(28, 28, 72, 72)
  return new THREE.CanvasTexture(c)
}
