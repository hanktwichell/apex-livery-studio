import * as THREE from 'three'
import type { Lighting3D, PhotoSettings } from '../../../shared/ipc'

// Photo Mode: pictures of the car to share, with a choice of camera angle, lens, scene
// (lighting and backdrop), depth of field and size, and a contact sheet of four angles.
// This file holds the presets and the math; Viewer.renderPhoto draws the picture.

export type PhotoSceneId = 'studio' | 'garage' | 'white' | 'gradient' | 'sunset' | 'track' | 'night'

/** A studio scene: which reflections the paint sees, the backdrop and the floor. */
export interface StudioLook {
  env: 'studio' | 'garage' | 'white'
  /** Backdrop from top to bottom, CSS colors. */
  top: string
  horizon: string
  bottom: string
  /** Floor gray, linear 0 to 1, and how glossy it is. */
  floor: number
  floorRoughness: number
  /** Radius of the lit floor around the car, in car radii; beyond it the backdrop shows. */
  floorSize: number
  /** Darkness of the soft shadow under the car. */
  contact: number
}

export interface PhotoScene {
  id: PhotoSceneId
  label: string
  hint: string
  /** Studio scenes set a look; outdoor scenes set the circuit's light. */
  look?: StudioLook
  lighting?: Lighting3D
}

export const PHOTO_SCENES: PhotoScene[] = [
  {
    id: 'studio',
    label: 'Studio',
    hint: 'Dark studio with softboxes',
    look: { env: 'studio', top: '#08090b', horizon: '#2a2d33', bottom: '#111215', floor: 0.02, floorRoughness: 0.45, floorSize: 4, contact: 0.75 }
  },
  {
    id: 'garage',
    label: 'Garage',
    hint: 'Pit garage: rows of strip lights, polished concrete',
    look: { env: 'garage', top: '#1d1f22', horizon: '#4a4d52', bottom: '#2c2e31', floor: 0.09, floorRoughness: 0.28, floorSize: 8, contact: 0.7 }
  },
  {
    id: 'white',
    label: 'White Studio',
    hint: 'Bright white backdrop, soft shadows',
    look: { env: 'white', top: '#e9ebee', horizon: '#f7f8f9', bottom: '#d7d9dc', floor: 0.62, floorRoughness: 0.7, floorSize: 6, contact: 0.45 }
  },
  {
    id: 'gradient',
    label: 'Gradient',
    hint: 'Studio light on a backdrop in two colors you pick',
    look: { env: 'studio', top: '#0d1b2a', horizon: '#3a5a7a', bottom: '#0b0f14', floor: 0.03, floorRoughness: 0.4, floorSize: 4, contact: 0.75 }
  },
  { id: 'sunset', label: 'Sunset', hint: 'Le Mans at 21:30, low sun, clear sky', lighting: { mode: 'track', time: 21.5, heading: 300, weather: 'clear' } },
  { id: 'track', label: 'Track Day', hint: 'Le Mans in the afternoon, light clouds', lighting: { mode: 'track', time: 15.5, heading: 20, weather: 'light-clouds' } },
  { id: 'night', label: 'Night', hint: 'Under the floodlights', lighting: { mode: 'track', time: 0.5, heading: 0, weather: 'clear' } }
]

export function photoScene(id: string): PhotoScene {
  return PHOTO_SCENES.find((s) => s.id === id) ?? PHOTO_SCENES[0]
}

/** The look for a scene, with the user's two colors on the Gradient backdrop. */
export function sceneLook(s: PhotoSettings): StudioLook | null {
  const scene = photoScene(s.scene)
  if (!scene.look) return null
  if (scene.id !== 'gradient') return scene.look
  return { ...scene.look, top: s.top, horizon: mix(s.top, s.bottom, 0.5, 1.6), bottom: shade(s.bottom, 0.5) }
}

export type PhotoAngleId = 'front34' | 'front34low' | 'front' | 'right' | 'left' | 'rear34' | 'rear' | 'top'

/** Camera angles. Yaw is around the car from its nose (0) toward its right side (90). */
export const PHOTO_ANGLES: { id: PhotoAngleId; label: string; yaw: number; pitch: number }[] = [
  { id: 'front34', label: '3/4 Front', yaw: 38.5, pitch: 17.8 },
  { id: 'front34low', label: 'Low 3/4 Front', yaw: 32, pitch: 4 },
  { id: 'front', label: 'Front', yaw: 0, pitch: 10 },
  { id: 'right', label: 'Right Side', yaw: 90, pitch: 6.8 },
  { id: 'left', label: 'Left Side', yaw: -90, pitch: 6.8 },
  { id: 'rear34', label: '3/4 Rear', yaw: -141.5, pitch: 17.8 },
  { id: 'rear', label: 'Rear', yaw: 180, pitch: 10 },
  { id: 'top', label: 'Top', yaw: 90, pitch: 89.5 }
]

export function photoAngle(id: string): (typeof PHOTO_ANGLES)[number] {
  return PHOTO_ANGLES.find((a) => a.id === id) ?? PHOTO_ANGLES[0]
}

/** Lenses by focal length on a full frame camera. */
export const PHOTO_LENSES = [24, 35, 50, 85, 135]

/** Vertical field of view in degrees for a focal length on a full frame (36 x 24 mm) camera. */
export function lensFov(mm: number): number {
  return THREE.MathUtils.radToDeg(2 * Math.atan(12 / Math.max(1, mm)))
}

export const PHOTO_SIZES: { id: string; label: string; w: number; h: number }[] = [
  { id: '3840x2160', label: '4K, 3840 x 2160', w: 3840, h: 2160 },
  { id: '2560x1440', label: '2560 x 1440', w: 2560, h: 1440 },
  { id: '1920x1080', label: 'Full HD, 1920 x 1080', w: 1920, h: 1080 },
  { id: '2160x2160', label: 'Square, 2160 x 2160', w: 2160, h: 2160 },
  { id: '1080x1080', label: 'Square, 1080 x 1080', w: 1080, h: 1080 },
  { id: '1728x2160', label: 'Portrait 4:5, 1728 x 2160', w: 1728, h: 2160 },
  { id: '1080x1350', label: 'Portrait 4:5, 1080 x 1350', w: 1080, h: 1350 }
]

export function photoSize(id: string): { w: number; h: number } {
  return PHOTO_SIZES.find((s) => s.id === id) ?? PHOTO_SIZES[0]
}

export const PHOTO_DEFAULTS: PhotoSettings = {
  scene: 'studio',
  top: '#0d1b2a',
  bottom: '#24425f',
  angle: 'front34',
  yaw: 38.5,
  pitch: 17.8,
  lens: 50,
  fill: 1,
  dof: 0.35,
  sharpCar: true,
  exposure: 0,
  size: '3840x2160',
  sheetAngles: ['front34', 'right', 'rear34', 'top'],
  sheetWidth: 3840,
  caption: true
}

/** Saved settings with anything missing or out of range put back to the defaults. */
export function cleanPhotoSettings(s: Partial<PhotoSettings> | undefined): PhotoSettings {
  const o = { ...PHOTO_DEFAULTS, ...(s ?? {}) }
  if (!PHOTO_SCENES.some((x) => x.id === o.scene)) o.scene = PHOTO_DEFAULTS.scene
  if (!PHOTO_SIZES.some((x) => x.id === o.size)) o.size = PHOTO_DEFAULTS.size
  const angles = Array.isArray(o.sheetAngles) ? o.sheetAngles.filter((a) => PHOTO_ANGLES.some((x) => x.id === a)) : []
  o.sheetAngles = angles.length === 4 ? angles : [...PHOTO_DEFAULTS.sheetAngles]
  o.lens = clampNum(o.lens, 14, 200, 50)
  o.fill = clampNum(o.fill, 0.4, 1.6, 1)
  o.dof = clampNum(o.dof, 0, 1, 0)
  o.exposure = clampNum(o.exposure, -3, 3, 0)
  o.yaw = clampNum(o.yaw, -360, 360, 38.5)
  o.pitch = clampNum(o.pitch, -5, 89.5, 17.8)
  o.sheetWidth = o.sheetWidth === 1920 ? 1920 : 3840
  return o
}

function clampNum(v: unknown, lo: number, hi: number, def: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def
}

/**
 * The direction from the car to the camera, in the viewer's frame: the nose at +x, the car's
 * right side at +z, up at +y.
 */
export function angleDirection(yawDeg: number, pitchDeg: number): THREE.Vector3 {
  const yaw = THREE.MathUtils.degToRad(yawDeg)
  const pitch = THREE.MathUtils.degToRad(Math.min(89.9, pitchDeg))
  const c = Math.cos(pitch)
  // A whisker of x at the top, so the camera's up stays defined.
  return new THREE.Vector3(Math.cos(yaw) * c + (pitchDeg > 89 ? 1e-4 : 0), Math.sin(pitch), Math.sin(yaw) * c).normalize()
}

// ---------------------------------------------------------------- contact sheet

export interface ContactLayout {
  width: number
  height: number
  gutter: number
  tileW: number
  tileH: number
  footer: number
  /** Top left of each tile, in order: top left, top right, bottom left, bottom right. */
  tiles: { x: number; y: number }[]
}

/** Four 16:9 pictures in a 2 x 2 grid, with an optional caption strip under them. */
export function contactLayout(width: number, caption: boolean): ContactLayout {
  const gutter = Math.round(width / 480)
  const tileW = Math.floor((width - gutter * 3) / 2)
  const tileH = Math.round((tileW * 9) / 16)
  const footer = caption ? Math.round(width * 0.04) : 0
  const height = tileH * 2 + gutter * 3 + footer
  const tiles = [0, 1, 2, 3].map((i) => ({ x: gutter + (i % 2) * (tileW + gutter), y: gutter + Math.floor(i / 2) * (tileH + gutter) }))
  return { width, height, gutter, tileW, tileH, footer, tiles }
}

export interface ContactCaption {
  title: string
  subtitle: string
  right: string
}

export function composeContactSheet(L: ContactLayout, tiles: HTMLCanvasElement[], caption: ContactCaption | null, light: boolean): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = L.width
  c.height = L.height
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.fillStyle = light ? '#f1f2f4' : '#0c0d0f'
  g.fillRect(0, 0, c.width, c.height)
  tiles.forEach((t, i) => {
    const p = L.tiles[i]
    if (p) g.drawImage(t, p.x, p.y, L.tileW, L.tileH)
  })
  if (caption && L.footer) {
    const y0 = L.height - L.footer
    const mid = y0 + L.footer / 2 - L.gutter / 2
    const big = Math.round(L.footer * 0.36)
    const small = Math.round(L.footer * 0.24)
    g.textBaseline = 'middle'
    g.fillStyle = light ? '#15171a' : '#f2f3f5'
    g.font = `600 ${big}px "Segoe UI", "Helvetica Neue", Arial, sans-serif`
    const x = L.gutter * 4
    g.fillText(caption.title, x, mid)
    const tw = g.measureText(caption.title).width
    g.fillStyle = light ? '#5b6068' : '#9aa0a8'
    g.font = `400 ${small}px "Segoe UI", "Helvetica Neue", Arial, sans-serif`
    if (caption.subtitle) g.fillText(caption.subtitle, x + tw + big * 0.8, mid + big * 0.06)
    if (caption.right) {
      g.textAlign = 'right'
      g.fillText(caption.right, L.width - x, mid + big * 0.06)
      g.textAlign = 'left'
    }
  }
  return c
}

// ---------------------------------------------------------------- colors

function rgb(css: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(css.trim())
  if (!m) return [0, 0, 0]
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function hex(c: [number, number, number]): string {
  return '#' + c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')
}

function mix(a: string, b: string, t: number, lift = 1): string {
  const x = rgb(a)
  const y = rgb(b)
  return hex([0, 1, 2].map((i) => (x[i] + (y[i] - x[i]) * t) * lift) as [number, number, number])
}

function shade(a: string, k: number): string {
  return hex(rgb(a).map((v) => v * k) as [number, number, number])
}

/** A vertical backdrop: top, a lighter band at the horizon, bottom. */
export function backdropCanvas(look: StudioLook): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = 4
  c.height = 512
  const g = c.getContext('2d')!
  const grad = g.createLinearGradient(0, 0, 0, 512)
  grad.addColorStop(0, look.top)
  grad.addColorStop(0.58, look.horizon)
  grad.addColorStop(1, look.bottom)
  g.fillStyle = grad
  g.fillRect(0, 0, 4, 512)
  return c
}

/** Is the backdrop light (dark text on the contact sheet)? */
export function isLightLook(look: StudioLook | null): boolean {
  if (!look) return false
  const [r, g, b] = rgb(look.horizon)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 150
}

// ---------------------------------------------------------------- depth of field

function depthTarget(w: number, h: number): THREE.WebGLRenderTarget {
  const t = new THREE.WebGLRenderTarget(w, h)
  t.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType)
  return t
}

/**
 * Depth of field as a pass over the finished picture: the scene's depth gives each pixel a
 * blur size, and a gather on a golden angle spiral blurs it (after Dennis Gustafsson's single
 * pass bokeh). A sharp pixel in front never smears onto the blurred background behind it, and
 * the background never bleeds onto the car. Between near and far the picture stays sharp; with
 * "keep the whole car sharp" that is the car's depth, otherwise the plane through its center.
 */
export class DepthOfField {
  private depthTarget: THREE.WebGLRenderTarget
  private outTarget: THREE.WebGLRenderTarget | null = null
  private readonly material: THREE.ShaderMaterial
  private readonly quad: THREE.Mesh
  private readonly cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  private readonly sceneQ = new THREE.Scene()

  constructor() {
    this.depthTarget = depthTarget(1, 1)
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        tColor: { value: null },
        tDepth: { value: null },
        texel: { value: new THREE.Vector2() },
        near: { value: 0.1 },
        far: { value: 100 },
        focusNear: { value: 1 },
        focusFar: { value: 1 },
        maxRadius: { value: 10 },
        radStep: { value: 0.5 },
        gain: { value: 3 }
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tColor;
        uniform sampler2D tDepth;
        uniform vec2 texel;
        uniform float near, far, focusNear, focusFar, maxRadius, radStep, gain;
        varying vec2 vUv;
        const float GOLDEN = 2.39996323;
        float viewZ(vec2 uv) {
          float d = texture2D(tDepth, uv).x;
          return (near * far) / ((far - near) * d - far) * -1.0;
        }
        float coc(float z) {
          float k = z > focusFar ? (1.0 - focusFar / z) : z < focusNear ? (focusNear / z - 1.0) : 0.0;
          return clamp(k * gain, 0.0, 1.0) * maxRadius;
        }
        void main() {
          float cz = viewZ(vUv);
          float cs = coc(cz);
          vec3 color = texture2D(tColor, vUv).rgb;
          float tot = 1.0;
          float radius = radStep;
          for (int i = 0; i < 400; i++) {
            if (radius >= maxRadius) break;
            float ang = float(i) * GOLDEN;
            vec2 tc = vUv + vec2(cos(ang), sin(ang)) * texel * radius;
            vec3 sc = texture2D(tColor, tc).rgb;
            float sz = viewZ(tc);
            float ss = coc(sz);
            if (sz > cz) ss = clamp(ss, 0.0, cs * 2.0);
            float m = smoothstep(radius - 0.5, radius + 0.5, ss);
            color += mix(color / tot, sc, m);
            tot += 1.0;
            radius += radStep / radius;
          }
          gl_FragColor = vec4(color / tot, 1.0);
        }
      `,
      depthTest: false,
      depthWrite: false,
      toneMapped: false
    })
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material)
    this.quad.frustumCulled = false
    this.sceneQ.add(this.quad)
  }

  /** Frees the picture-sized buffers (kept between renders of the same size otherwise). */
  release(): void {
    this.outTarget?.dispose()
    this.outTarget = null
    this.depthTarget.depthTexture?.dispose()
    this.depthTarget.dispose()
    this.depthTarget = depthTarget(1, 1)
  }

  dispose(): void {
    this.outTarget?.dispose()
    this.depthTarget.depthTexture?.dispose()
    this.depthTarget.dispose()
    this.material.dispose()
    this.quad.geometry.dispose()
  }

  /**
   * Blurs the picture (a 2D canvas holding what the camera just drew) by depth, in place.
   * Strength is 0 to 1.
   */
  apply(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    picture: HTMLCanvasElement,
    focus: { near: number; far: number },
    strength: number
  ): void {
    // Works in bands across the picture, each with its own depth render (through the camera's
    // view offset) and a margin as deep as the blur, in buffers of its own. Small buffers and
    // short stretches of work keep a 4K picture within what any graphics card copes with; the
    // canvas on screen is never part of the pass.
    const w = picture.width
    const h = picture.height
    // Blur up to 1.6% of the picture's width at full strength; the step keeps about 240 taps
    // per pixel whatever the size.
    const maxRadius = Math.max(1, w * 0.016 * strength)
    const taps = 240
    const margin = Math.ceil(maxRadius) + 2
    const band = Math.max(64, Math.min(h, Math.floor(1_200_000 / w)))
    const g = picture.getContext('2d', { willReadFrequently: true })!
    const src = document.createElement('canvas')
    src.width = w
    const prevTarget = renderer.getRenderTarget()
    const prevAuto = renderer.autoClear
    const gl = renderer.getContext()
    const u = this.material.uniforms
    u.near.value = camera.near
    u.far.value = camera.far
    u.focusNear.value = focus.near
    u.focusFar.value = focus.far
    u.maxRadius.value = maxRadius
    u.radStep.value = Math.max(0.5, (maxRadius * maxRadius) / (2 * taps))
    u.gain.value = 3
    // Bands are cut from the sharp picture, not from bands already blurred.
    const sharp = g.getImageData(0, 0, w, h)
    try {
      for (let y = 0; y < h; y += band) {
        const top = Math.max(0, y - margin)
        const bottom = Math.min(h, y + band + margin)
        const bh = bottom - top
        this.size(w, bh)
        src.height = bh
        src.getContext('2d')!.putImageData(sharp, 0, -top)
        const color = new THREE.CanvasTexture(src)
        color.colorSpace = THREE.NoColorSpace
        color.minFilter = THREE.LinearFilter
        color.magFilter = THREE.LinearFilter
        color.generateMipmaps = false
        try {
          camera.setViewOffset(w, h, 0, top, w, bh)
          renderer.setRenderTarget(this.depthTarget)
          renderer.autoClear = true
          renderer.clear()
          renderer.render(scene, camera)
          gl.finish()
          u.tColor.value = color
          u.tDepth.value = this.depthTarget.depthTexture
          u.texel.value.set(1 / w, 1 / bh)
          renderer.setRenderTarget(this.outTarget)
          renderer.autoClear = false
          renderer.render(this.sceneQ, this.cam)
          const buf = new Uint8Array(w * bh * 4)
          renderer.readRenderTargetPixels(this.outTarget!, 0, 0, w, bh, buf)
          const rows = Math.min(band, h - y)
          const img = g.createImageData(w, rows)
          const row = w * 4
          // Rows come back bottom to top; keep the band without its margins.
          for (let i = 0; i < rows; i++) {
            const yy = y + i - top
            img.data.set(buf.subarray((bh - 1 - yy) * row, (bh - yy) * row), i * row)
          }
          g.putImageData(img, 0, y)
        } finally {
          camera.clearViewOffset()
          color.dispose()
        }
      }
    } finally {
      renderer.autoClear = prevAuto
      renderer.setRenderTarget(prevTarget)
    }
  }

  private size(w: number, h: number): void {
    if (this.depthTarget.width === w && this.depthTarget.height === h && this.outTarget) return
    this.release()
    this.depthTarget = depthTarget(w, h)
    this.outTarget = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false })
  }
}
