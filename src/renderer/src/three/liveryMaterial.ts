import * as THREE from 'three'
import { sharpnessRampGlsl } from './texelDensity'

// The car body material. The livery texture gives the color; the region map (black, red,
// green, blue, white) picks the finish per pixel, as LMU does: each of the five regions gets
// its own roughness, metalness, clear coat, metal flake and carbon weave.

export interface Finish {
  id: string
  label: string
  roughness: number
  metalness: number
  clearcoat: number
  clearcoatRoughness: number
  flake: number
  /** 1 replaces the livery color with LMU's carbon texture (LMU's carbon region does). */
  carbon: number
}

export const FINISHES: Finish[] = [
  { id: 'gloss', label: 'Gloss paint', roughness: 0.3, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.03, flake: 0, carbon: 0 },
  { id: 'metallic', label: 'Metallic', roughness: 0.36, metalness: 0.55, clearcoat: 1, clearcoatRoughness: 0.03, flake: 0.35, carbon: 0 },
  { id: 'flake', label: 'Metal flake', roughness: 0.42, metalness: 0.7, clearcoat: 1, clearcoatRoughness: 0.02, flake: 1, carbon: 0 },
  { id: 'satin', label: 'Satin', roughness: 0.55, metalness: 0.05, clearcoat: 0.25, clearcoatRoughness: 0.35, flake: 0, carbon: 0 },
  { id: 'matte', label: 'Matte', roughness: 0.85, metalness: 0, clearcoat: 0, clearcoatRoughness: 0.5, flake: 0, carbon: 0 },
  { id: 'chrome', label: 'Chrome', roughness: 0.05, metalness: 1, clearcoat: 0, clearcoatRoughness: 0.1, flake: 0, carbon: 0 },
  { id: 'brushed', label: 'Brushed metal', roughness: 0.3, metalness: 1, clearcoat: 0, clearcoatRoughness: 0.1, flake: 0, carbon: 0 },
  { id: 'carbon', label: 'Carbon fiber', roughness: 0.32, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.03, flake: 0, carbon: 1 },
  { id: 'carbon-matte', label: 'Matte carbon', roughness: 0.6, metalness: 0, clearcoat: 0, clearcoatRoughness: 0.4, flake: 0, carbon: 1 },
  { id: 'sticker', label: 'Sticker (gloss)', roughness: 0.38, metalness: 0, clearcoat: 0.45, clearcoatRoughness: 0.08, flake: 0, carbon: 0 },
  { id: 'vinyl', label: 'Wrap vinyl (satin)', roughness: 0.5, metalness: 0, clearcoat: 0.15, clearcoatRoughness: 0.3, flake: 0, carbon: 0 }
]

/**
 * Defaults by region: black, red, green, blue, white. Green is a sticker: LMU's templates put the
 * number boards, class stickers and FIA/ACO logos in the green region, and chrome there showed
 * them nearly black in the 3D view.
 */
export const DEFAULT_REGION_FINISHES = ['gloss', 'carbon', 'sticker', 'vinyl', 'sticker']

export function finishById(id: string): Finish {
  return FINISHES.find((f) => f.id === id) ?? FINISHES[0]
}

export interface LiveryUniforms {
  regionMap: { value: THREE.Texture | null }
  useRegion: { value: number }
  showRegion: { value: number }
  /** 1: the map is an iRacing spec map (R metallic, G roughness, B clear coat). */
  specMode: { value: number }
  rRough: { value: number[] }
  rMetal: { value: number[] }
  rCoat: { value: number[] }
  rCoatRough: { value: number[] }
  rFlake: { value: number[] }
  rCarbon: { value: number[] }
  /** LMU's carbon texture, tiled `carbonRepeat` times across the livery's UV square. */
  carbonMap: { value: THREE.Texture | null }
  carbonOn: { value: number }
  carbonRepeat: { value: number }
  cursorUv: { value: THREE.Vector2 }
  cursorRadius: { value: number }
  cursorOn: { value: number }
  texSize: { value: number }
  /** The selection on the car: outside it is shaded. */
  selMap: { value: THREE.Texture | null }
  selOn: { value: number }
  /** Texture sharpness view: the car colored by file pixels per centimeter against `sharpRef`. */
  sharpOn: { value: number }
  /** The file's size in pixels. */
  sharpDoc: { value: THREE.Vector2 }
  /** Centimeters in one world unit. */
  sharpCmPerUnit: { value: number }
  /** The car's median pixels per centimeter (the ramp's green). */
  sharpRef: { value: number }
  /** Picture logos: red the share of pixels a flat logo keeps, green a wrapped logo's own pixels per cm (texelDensity.logoCapBytes). */
  capMap: { value: THREE.Texture | null }
  capOn: { value: number }
}

export function createLiveryMaterial(livery: THREE.Texture, region: THREE.Texture): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({
    map: livery,
    roughness: 0.3,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
    side: THREE.DoubleSide
  })
  const uniforms: LiveryUniforms = {
    regionMap: { value: region },
    useRegion: { value: 1 },
    showRegion: { value: 0 },
    specMode: { value: 0 },
    rRough: { value: [0, 0, 0, 0, 0] },
    rMetal: { value: [0, 0, 0, 0, 0] },
    rCoat: { value: [0, 0, 0, 0, 0] },
    rCoatRough: { value: [0, 0, 0, 0, 0] },
    rFlake: { value: [0, 0, 0, 0, 0] },
    rCarbon: { value: [0, 0, 0, 0, 0] },
    carbonMap: { value: null },
    carbonOn: { value: 0 },
    carbonRepeat: { value: 110 },
    cursorUv: { value: new THREE.Vector2(-10, -10) },
    cursorRadius: { value: 0 },
    cursorOn: { value: 0 },
    texSize: { value: 4096 },
    selMap: { value: null },
    selOn: { value: 0 },
    sharpOn: { value: 0 },
    sharpDoc: { value: new THREE.Vector2(4096, 4096) },
    sharpCmPerUnit: { value: 100 },
    sharpRef: { value: 5 },
    capMap: { value: null },
    capOn: { value: 0 }
  }
  mat.userData.uniforms = uniforms
  setRegionFinishes(mat, DEFAULT_REGION_FINISHES.map(finishById))

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D regionMap;
uniform float useRegion;
uniform float showRegion;
uniform float specMode;
vec3 spRgb;
uniform float rRough[5];
uniform float rMetal[5];
uniform float rCoat[5];
uniform float rCoatRough[5];
uniform float rFlake[5];
uniform float rCarbon[5];
uniform sampler2D carbonMap;
uniform float carbonOn;
uniform float carbonRepeat;
#define CARBON_SHADE 0.35
uniform vec2 cursorUv;
uniform float cursorRadius;
uniform float cursorOn;
uniform float texSize;
uniform sampler2D selMap;
uniform float selOn;
uniform float sharpOn;
uniform vec2 sharpDoc;
uniform float sharpCmPerUnit;
uniform float sharpRef;
uniform sampler2D capMap;
uniform float capOn;
${sharpnessRampGlsl()}
// File pixels per centimeter on the car at this point, in the direction with the fewest.
float sharpDensity(vec2 uv) {
  vec2 tp = uv * sharpDoc;
  vec2 tx = dFdx(tp);
  vec2 ty = dFdy(tp);
  vec3 px = dFdx(vViewPosition);
  vec3 py = dFdy(vViewPosition);
  float lx = max(length(px), 1e-12);
  vec3 e1 = px / lx;
  float a = dot(py, e1);
  float b = max(length(py - a * e1), 1e-12);
  vec2 c0 = tx / lx;
  vec2 c1 = (ty - c0 * a) / b;
  float s = dot(c0, c0) + dot(c1, c1);
  float det = abs(c0.x * c1.y - c1.x * c0.y);
  float mx = sqrt(max((s + sqrt(max(0.0, s * s - 4.0 * det * det))) * 0.5, 1e-24));
  return det / mx / sharpCmPerUnit;
}
float rgW[5];
float rgPick(float v[5]) { return v[0]*rgW[0] + v[1]*rgW[1] + v[2]*rgW[2] + v[3]*rgW[3] + v[4]*rgW[4]; }
vec3 rgHash3(vec2 p) {
  vec3 q = vec3(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)), dot(p, vec2(419.2, 371.9)));
  return fract(sin(q) * 43758.5453);
}
`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
#ifdef USE_MAP
  vec2 rgUv = vMapUv;
#else
  vec2 rgUv = vec2(0.0);
#endif
  vec3 rg = texture2D(regionMap, rgUv).rgb;
  float rgWhite = min(rg.r, min(rg.g, rg.b));
  vec3 rgC = max(rg - rgWhite, 0.0);
  float rgBlack = 1.0 - max(rg.r, max(rg.g, rg.b));
  rgW[0] = rgBlack; rgW[1] = rgC.r; rgW[2] = rgC.g; rgW[3] = rgC.b; rgW[4] = rgWhite;
  float rgSum = rgW[0] + rgW[1] + rgW[2] + rgW[3] + rgW[4];
  for (int i = 0; i < 5; i++) rgW[i] = useRegion > 0.5 ? rgW[i] / max(rgSum, 1e-4) : (i == 0 ? 1.0 : 0.0);
  spRgb = rg;
  if (specMode > 0.5) { for (int i = 0; i < 5; i++) rgW[i] = 0.0; }
  float rgCarbon = rgPick(rCarbon);
  // LMU's carbon texture (plain black until it has loaded).
  // The texture is an albedo for LMU's carbon shader, which darkens it; 0.35 brings it to the
  // dark carbon seen in the game.
  vec3 rgCarbonColor = carbonOn > 0.5 ? texture2D(carbonMap, rgUv * carbonRepeat).rgb * CARBON_SHADE : vec3(0.0);
  diffuseColor.rgb = mix(diffuseColor.rgb, rgCarbonColor, clamp(rgCarbon, 0.0, 1.0));
  if (showRegion > 0.5) diffuseColor.rgb = rg * rg;
  if (sharpOn > 0.5) {
    float dens = sharpDensity(rgUv);
    if (capOn > 0.5) {
      vec2 cap = texture2D(capMap, rgUv).rg;
      dens *= max(cap.r, 1.0 / 255.0);
      if (cap.g < 0.998) dens = min(dens, exp2(cap.g * 8.0 - 2.0));
    }
    vec3 heat = sharpRamp(dens / max(sharpRef, 1e-4));
    // A faint 64 pixel checker shows which way the texture is stretched.
    vec2 ck = rgUv * sharpDoc / 64.0;
    float fade = 1.0 - smoothstep(0.25, 0.6, max(length(fwidth(ck)), 0.0));
    float checker = mod(floor(ck.x) + floor(ck.y), 2.0);
    diffuseColor.rgb = heat * (1.0 - 0.18 * checker * fade);
    totalEmissiveRadiance += diffuseColor.rgb * 0.35;
  }
  if (selOn > 0.5) {
    float inSel = texture2D(selMap, rgUv).a;
    diffuseColor.rgb = mix(diffuseColor.rgb * vec3(0.32, 0.34, 0.4), diffuseColor.rgb, inSel);
  }
  if (cursorOn > 0.5) {
    float d = length((rgUv - cursorUv) * texSize);
    float aa = max(fwidth(d), 0.75);
    float ring = 1.0 - smoothstep(aa * 0.6, aa * 1.6, abs(d - cursorRadius));
    float ring2 = 1.0 - smoothstep(aa * 0.6, aa * 1.6, abs(d - cursorRadius - aa * 1.6));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.0), ring2 * 0.8);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), ring);
    totalEmissiveRadiance += vec3(ring * 0.6);
  }`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
  roughnessFactor = specMode > 0.5 ? clamp(spRgb.g, 0.04, 1.0) : rgPick(rRough);
  if (sharpOn > 0.5) roughnessFactor = 0.75;`
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
  metalnessFactor = specMode > 0.5 ? spRgb.r : rgPick(rMetal);
  if (sharpOn > 0.5) metalnessFactor = 0.0;`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
  float rgFlake = rgPick(rFlake);
  if (rgFlake > 0.001) {
    vec3 fh = rgHash3(floor(rgUv * texSize * 1.5)) - 0.5;
    normal = normalize(normal + rgFlake * 0.32 * fh);
  }`
      )
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
#ifdef USE_CLEARCOAT
  // iRacing's blue channel: 0 no clear coat, 16 very shiny up to 255 very dull.
  float spB = spRgb.b * 255.0;
  material.clearcoat = specMode > 0.5 ? (spB < 8.0 ? 0.0 : 1.0) : saturate(rgPick(rCoat));
  float spCoatRough = 0.03 + clamp((spB - 16.0) / 239.0, 0.0, 1.0) * 0.6;
  material.clearcoatRoughness = min(max(specMode > 0.5 ? spCoatRough : rgPick(rCoatRough), 0.045) + geometryRoughness, 1.0);
  if (sharpOn > 0.5) material.clearcoat = 0.0;
#endif`
      )
  }
  mat.customProgramCacheKey = () => 'lmu-livery-v5'
  return mat
}

export function liveryUniforms(mat: THREE.Material): LiveryUniforms {
  return mat.userData.uniforms as LiveryUniforms
}

export function setRegionFinishes(mat: THREE.Material, finishes: Finish[]): void {
  const u = liveryUniforms(mat)
  u.rRough.value = finishes.map((f) => f.roughness)
  u.rMetal.value = finishes.map((f) => f.metalness)
  u.rCoat.value = finishes.map((f) => f.clearcoat)
  u.rCoatRough.value = finishes.map((f) => f.clearcoatRoughness)
  u.rFlake.value = finishes.map((f) => f.flake)
  u.rCarbon.value = finishes.map((f) => f.carbon)
}
