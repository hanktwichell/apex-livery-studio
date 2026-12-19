import * as THREE from 'three'
import michelinUrl from '../assets/tires/michelin.svg?url'
import goodyearUrl from '../assets/tires/goodyear.svg?url'
import pirelliUrl from '../assets/tires/pirelli.svg?url'
import bridgestoneUrl from '../assets/tires/bridgestone.svg?url'
import hankookUrl from '../assets/tires/hankook.svg?url'
import yokohamaUrl from '../assets/tires/yokohama.svg?url'
import continentalUrl from '../assets/tires/continental.svg?url'
import sairaBlack from '../assets/fonts/SairaCondensed-Black.ttf?url'
import { MAX_WHEELS, type TireBrand, type TireCompound, type WheelFrame } from './tireFit'

export { gameTireBrand, isTirePart, resolveTireBrand, resolveTireLook, wheelFrames, TIRE_COMPOUNDS, type TireBrand, type TireBrandSetting, type TireCompound, type TireCompoundSetting, type TireLook, type WheelFrame } from './tireFit'

/**
 * Tire sidewall branding in the 3D view and Photo Mode. The games draw their own tires (the
 * series' supplier, like Michelin on Hypercars), and a livery file can't change that, so this is
 * only for the preview: the car looks the way it will on track.
 *
 * Nothing here reads the tire's UVs (LMU's tires have no texture, and other games' UVs differ):
 * each wheel's center, axle and radii come from its vertices, and the shader lays the lettering
 * around the sidewall in polar coordinates, on both sides, reading clockwise with the tops of
 * the letters outward, as on a real tire.
 */

interface BrandSpec {
  label: string
  logo: string
  /** The tire's line, set smaller between the logos. */
  line: string
  ink: string
}

export const TIRE_BRANDS: Record<TireBrand, BrandSpec> = {
  michelin: { label: 'Michelin', logo: michelinUrl, line: 'PILOT SPORT', ink: '#e9e9e6' },
  goodyear: { label: 'Goodyear', logo: goodyearUrl, line: 'EAGLE F1', ink: '#f2c21b' },
  pirelli: { label: 'Pirelli', logo: pirelliUrl, line: 'P ZERO', ink: '#e9e9e6' },
  bridgestone: { label: 'Bridgestone', logo: bridgestoneUrl, line: 'POTENZA', ink: '#e9e9e6' },
  hankook: { label: 'Hankook', logo: hankookUrl, line: 'VENTUS', ink: '#e9e9e6' },
  yokohama: { label: 'Yokohama', logo: yokohamaUrl, line: 'ADVAN', ink: '#e9e9e6' },
  continental: { label: 'Continental', logo: continentalUrl, line: 'RACE', ink: '#e9e9e6' }
}

// ---- The lettering texture ----------------------------------------------------------------

/** One repeat of the lettering: the logo, then the tire's line. v runs across the sidewall. */
const TILE_W = 2048
const TILE_H = 256
/** Tile length over sidewall height, so the letters keep their shape on any tire. */
const TILE_ASPECT = TILE_W / TILE_H / 0.78

const textures = new Map<string, Promise<THREE.CanvasTexture>>()
let fontReady: Promise<void> | null = null

function loadFont(): Promise<void> {
  fontReady ??= (async () => {
    try {
      const f = new FontFace('LiveryhausTireLine', `url(${sairaBlack})`)
      await f.load()
      document.fonts.add(f)
    } catch {
      /* the fallback font */
    }
  })()
  return fontReady
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error(`Could not load ${url}`))
    img.src = url
  })
}

/** The logo as a white shape, cropped to what it draws. */
async function logoMask(url: string, height: number): Promise<HTMLCanvasElement> {
  const img = await loadImage(url)
  const iw = img.naturalWidth || img.width || 1000
  const ih = img.naturalHeight || img.height || 100
  const k = (height * 2) / ih
  const c = document.createElement('canvas')
  c.width = Math.ceil(iw * k)
  c.height = Math.ceil(ih * k)
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.drawImage(img, 0, 0, c.width, c.height)
  g.globalCompositeOperation = 'source-in'
  g.fillStyle = '#fff'
  g.fillRect(0, 0, c.width, c.height)
  const a = g.getImageData(0, 0, c.width, c.height).data
  let x0 = c.width
  let y0 = c.height
  let x1 = -1
  let y1 = -1
  for (let y = 0; y < c.height; y++) {
    for (let x = 0; x < c.width; x++) {
      if (a[(y * c.width + x) * 4 + 3] > 8) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
    }
  }
  if (x1 < 0) return c
  const out = document.createElement('canvas')
  out.width = x1 - x0 + 1
  out.height = y1 - y0 + 1
  out.getContext('2d')!.drawImage(c, -x0, -y0)
  return out
}

/** Michelin's own blue and yellow. */
const MICHELIN_BLUE = '#27509b'
const MICHELIN_YELLOW = '#fce500'

/** The compound band's color on Michelin's Hypercar tires, and the color of the type on it. */
const COMPOUND_BAND: Record<TireCompound, { band: string; text: string }> = {
  soft: { band: '#f1f1ee', text: MICHELIN_BLUE },
  medium: { band: MICHELIN_YELLOW, text: MICHELIN_BLUE },
  hard: { band: '#e1262d', text: '#ffffff' },
  wet: { band: '#5fb4ea', text: MICHELIN_BLUE }
}

function tintedLogo(logo: HTMLCanvasElement, color: string): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = logo.width
  c.height = logo.height
  const g = c.getContext('2d')!
  g.drawImage(logo, 0, 0)
  g.globalCompositeOperation = 'source-in'
  g.fillStyle = color
  g.fillRect(0, 0, c.width, c.height)
  return c
}

function lineFont(size: number): string {
  return `${Math.round(size)}px LiveryhausTireLine, "Arial Narrow", sans-serif`
}

/**
 * Michelin's Hypercar sidewall, as LMU draws it: a blue band with MICHELIN in white, then a band
 * in the compound's color (yellow for medium) with PILOT SPORT, each closed off by a small square
 * in the other color. The bands fill the sidewall from rim to shoulder.
 */
function drawMichelinHypercar(g: CanvasRenderingContext2D, logo: HTMLCanvasElement, compound: TireCompound): void {
  const W = TILE_W
  const H = TILE_H
  const top = H * 0.04
  const h = H * 0.92
  const band = COMPOUND_BAND[compound]
  const gap = W * 0.02
  const blueW = W * 0.56
  const colorW = W - blueW - 2 * gap
  const tab = h * 0.62
  // Blue band, a compound colored square at its start.
  const x0 = gap / 2
  g.fillStyle = MICHELIN_BLUE
  g.fillRect(x0, top, blueW, h)
  g.fillStyle = band.band
  g.fillRect(x0 + h * 0.12, top + (h - tab) / 2, tab, tab)
  let lh = h * 0.5
  let lw = (logo.width / logo.height) * lh
  if (lw > blueW * 0.72) {
    lw = blueW * 0.72
    lh = (logo.height / logo.width) * lw
  }
  g.drawImage(tintedLogo(logo, '#ffffff'), x0 + h * 0.12 + tab + (blueW - h * 0.12 - tab - lw) / 2, top + (h - lh) / 2, lw, lh)
  // Compound band, a blue square at its end.
  const x1 = x0 + blueW + gap
  g.fillStyle = band.band
  g.fillRect(x1, top, colorW, h)
  g.fillStyle = MICHELIN_BLUE
  g.fillRect(x1 + colorW - h * 0.12 - tab, top + (h - tab) / 2, tab, tab)
  g.fillStyle = band.text
  g.font = lineFont(h * 0.36)
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText('PILOT SPORT', x1 + (colorW - tab - h * 0.12) / 2, top + h / 2 + h * 0.02)
  g.fillStyle = band.band === '#ffffff' ? MICHELIN_BLUE : '#ffffff'
  g.font = lineFont(tab * 0.8)
  g.fillText('M', x1 + colorW - h * 0.12 - tab / 2, top + h / 2 + h * 0.02)
}

/**
 * The lettering for a brand, in color on clear. With a compound, Michelin gets its color-coded
 * Hypercar bands; other brands get the lettering in the compound's color with a line near the rim.
 */
export function tireTexture(brand: TireBrand, compound: TireCompound | null = null): Promise<THREE.CanvasTexture> {
  const key = `${brand}:${compound ?? ''}`
  let p = textures.get(key)
  if (!p) {
    p = (async () => {
      const spec = TIRE_BRANDS[brand]
      await loadFont()
      const c = document.createElement('canvas')
      c.width = TILE_W
      c.height = TILE_H
      const g = c.getContext('2d')!
      const logo = await logoMask(spec.logo, TILE_H)
      if (brand === 'michelin' && compound) {
        drawMichelinHypercar(g, logo, compound)
      } else {
        const ink = compound ? COMPOUND_BAND[compound].band : spec.ink
        // The logo fills a little under half the sidewall's height, as on a race tire.
        let h = TILE_H * 0.46
        let w = (logo.width / logo.height) * h
        if (w > TILE_W * 0.56) {
          w = TILE_W * 0.56
          h = (logo.height / logo.width) * w
        }
        g.drawImage(tintedLogo(logo, ink), TILE_W * 0.31 - w / 2, TILE_H / 2 - h / 2, w, h)
        g.fillStyle = ink
        g.font = lineFont(TILE_H * 0.3)
        g.textAlign = 'center'
        g.textBaseline = 'middle'
        g.fillText(spec.line, TILE_W * 0.8, TILE_H / 2 + TILE_H * 0.01)
        if (compound) g.fillRect(0, TILE_H * 0.9, TILE_W, TILE_H * 0.05)
      }
      const t = new THREE.CanvasTexture(c)
      t.colorSpace = THREE.SRGBColorSpace
      t.wrapS = THREE.RepeatWrapping
      t.wrapT = THREE.ClampToEdgeWrapping
      t.anisotropy = 8
      t.needsUpdate = true
      return t
    })()
    textures.set(key, p)
  }
  return p
}

// ---- The material ------------------------------------------------------------------------------

interface TireUniforms {
  tireMap: { value: THREE.Texture | null }
  tireInk: { value: THREE.Color }
  tireCount: { value: number }
  tireCenter: { value: THREE.Vector3[] }
  tireAxis: { value: THREE.Vector3[] }
  tireU: { value: THREE.Vector3[] }
  /** x: band start radius, y: band end radius, z: repeats around the tire. */
  tireBand: { value: THREE.Vector3[] }
}

/**
 * A copy of a tire's material with the lettering on its sidewalls. The copy has its own
 * uniforms (each tire has its own wheels), and the base material is left as it was.
 */
export function brandedTireMaterial(base: THREE.Material, wheels: WheelFrame[], map: THREE.Texture, ink: string, wide = false): THREE.Material {
  const m = base.clone() as THREE.MeshStandardMaterial
  m.name = base.name
  const pad = <T>(list: T[], make: () => T): T[] => {
    const a = list.slice(0, MAX_WHEELS)
    while (a.length < MAX_WHEELS) a.push(make())
    return a
  }
  const uniforms: TireUniforms = {
    tireMap: { value: map },
    tireInk: { value: new THREE.Color(ink) },
    tireCount: { value: Math.min(wheels.length, MAX_WHEELS) },
    tireCenter: { value: pad(wheels.map((w) => w.center), () => new THREE.Vector3()) },
    tireAxis: { value: pad(wheels.map((w) => w.axis), () => new THREE.Vector3(1, 0, 0)) },
    tireU: { value: pad(wheels.map((w) => w.u), () => new THREE.Vector3(0, 1, 0)) },
    tireBand: {
      value: pad(
        wheels.map((w) => {
          const h = w.rOut - w.rIn
          // The lettering sits on the flat of the sidewall, clear of the rim and the shoulder.
          // Michelin's Hypercar bands reach further toward the rim and the shoulder.
          const a = w.rIn + (wide ? 0.12 : 0.14) * h
          const b = w.rOut - (wide ? 0.18 : 0.2) * h
          const mean = (a + b) / 2
          const reps = Math.max(1, Math.round((2 * Math.PI * mean) / ((b - a) * TILE_ASPECT)))
          return new THREE.Vector3(a, b, reps)
        }),
        () => new THREE.Vector3(0, 0, 1)
      )
    }
  }
  m.userData.tireUniforms = uniforms
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTirePos;\nvarying vec3 vTireN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTirePos = position;\nvTireN = objectNormal;')
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vTirePos;
varying vec3 vTireN;
uniform sampler2D tireMap;
uniform vec3 tireInk;
uniform int tireCount;
uniform vec3 tireCenter[${MAX_WHEELS}];
uniform vec3 tireAxis[${MAX_WHEELS}];
uniform vec3 tireU[${MAX_WHEELS}];
uniform vec3 tireBand[${MAX_WHEELS}];`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
{
  vec3 c = tireCenter[0]; vec3 ax = tireAxis[0]; vec3 bu = tireU[0]; vec3 band = tireBand[0];
  float best = 1e20;
  for (int i = 0; i < ${MAX_WHEELS}; i++) {
    if (i >= tireCount) break;
    vec3 d = vTirePos - tireCenter[i];
    float dd = dot(d, d);
    if (dd < best) { best = dd; c = tireCenter[i]; ax = tireAxis[i]; bu = tireU[i]; band = tireBand[i]; }
  }
  vec3 d = vTirePos - c;
  float along = dot(d, ax);
  vec3 radial = d - ax * along;
  float r = length(radial);
  vec3 bv = cross(ax, bu);
  float side = along >= 0.0 ? 1.0 : -1.0;
  float x = dot(radial, bu);
  float y = dot(radial, bv);
  // Clockwise as seen from this side, with two cuts so the texture's slope never jumps.
  float s1 = -side * atan(y, x) / 6.28318530718 * band.z;
  float s2 = -side * atan(-y, -x) / 6.28318530718 * band.z;
  vec2 g1 = vec2(dFdx(s1), dFdy(s1));
  vec2 g2 = vec2(dFdx(s2), dFdy(s2));
  vec2 ga = dot(g1, g1) < dot(g2, g2) ? g1 : g2;
  float vt = (r - band.x) / max(band.y - band.x, 1e-6);
  vec2 gv = vec2(dFdx(vt), dFdy(vt));
  float onSide = smoothstep(0.55, 0.8, abs(dot(normalize(vTireN), ax)));
  float inBand = step(0.0, vt) * step(vt, 1.0);
  vec4 lettering = textureGrad(tireMap, vec2(s1, vt), vec2(ga.x, gv.x), vec2(ga.y, gv.y));
  float ink = lettering.a * onSide * inBand;
  diffuseColor.rgb = mix(diffuseColor.rgb, lettering.rgb, ink);
}`
      )
  }
  m.customProgramCacheKey = () => `tire-brand-${MAX_WHEELS}`
  m.needsUpdate = true
  return m
}
