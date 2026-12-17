import type { BlendMode } from 'ag-psd'

const MAP: Partial<Record<BlendMode, GlobalCompositeOperation>> = {
  normal: 'source-over',
  'pass through': 'source-over',
  dissolve: 'source-over',
  multiply: 'multiply',
  screen: 'screen',
  overlay: 'overlay',
  darken: 'darken',
  'darker color': 'darken',
  lighten: 'lighten',
  'lighter color': 'lighten',
  'color dodge': 'color-dodge',
  'linear dodge': 'lighter',
  'color burn': 'color-burn',
  'linear burn': 'color-burn',
  'hard light': 'hard-light',
  'soft light': 'soft-light',
  'vivid light': 'hard-light',
  'linear light': 'hard-light',
  'pin light': 'hard-light',
  'hard mix': 'hard-light',
  difference: 'difference',
  exclusion: 'exclusion',
  subtract: 'difference',
  divide: 'color-dodge',
  hue: 'hue',
  saturation: 'saturation',
  color: 'color',
  luminosity: 'luminosity'
}

export function compositeOp(mode: BlendMode): GlobalCompositeOperation {
  return MAP[mode] ?? 'source-over'
}

/** Blend modes offered in the Layers panel, in Photoshop's order. */
export const BLEND_MODES: BlendMode[] = [
  'normal',
  'darken',
  'multiply',
  'color burn',
  'linear burn',
  'darker color',
  'lighten',
  'screen',
  'color dodge',
  'linear dodge',
  'lighter color',
  'overlay',
  'soft light',
  'hard light',
  'vivid light',
  'linear light',
  'pin light',
  'hard mix',
  'difference',
  'exclusion',
  'subtract',
  'divide',
  'hue',
  'saturation',
  'color',
  'luminosity'
]

export function blendLabel(m: BlendMode): string {
  return m.replace(/\b\w/g, (c) => c.toUpperCase())
}
