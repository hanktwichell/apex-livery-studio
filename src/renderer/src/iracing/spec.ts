// iRacing's spec map (car_spec_<id>.tga): red is metallic (0 none to 255 full metal), green is
// roughness (0 smooth to 255 rough), blue is the clear coat (0 none, 16 very shiny up to 255
// very dull). These presets are starting points to paint the spec map group with.

export interface SpecPreset {
  id: string
  label: string
  rgb: [number, number, number]
}

export const SPEC_PRESETS: SpecPreset[] = [
  { id: 'gloss', label: 'Gloss paint', rgb: [0, 40, 16] },
  { id: 'metallic', label: 'Metallic paint', rgb: [210, 70, 16] },
  { id: 'pearl', label: 'Pearl', rgb: [110, 50, 16] },
  { id: 'satin', label: 'Satin paint', rgb: [0, 110, 110] },
  { id: 'matte', label: 'Matte paint', rgb: [0, 200, 0] },
  { id: 'matte-metal', label: 'Matte metallic', rgb: [200, 170, 0] },
  { id: 'chrome', label: 'Chrome', rgb: [255, 0, 0] },
  { id: 'polished', label: 'Polished metal', rgb: [255, 40, 0] },
  { id: 'brushed', label: 'Brushed metal', rgb: [255, 110, 0] },
  { id: 'vinyl', label: 'Matte vinyl', rgb: [0, 170, 0] },
  { id: 'decal', label: 'Gloss decal', rgb: [0, 60, 24] },
  { id: 'rubber', label: 'Flat black / rubber', rgb: [0, 255, 0] },
  // From Clearcoat's materials, with its clear coat (255 full) turned into this map's blue (16 full).
  { id: 'candy', label: 'Candy', rgb: [220, 25, 16] },
  { id: 'pearl-deep', label: 'Deep pearl', rgb: [165, 34, 92] },
  { id: 'pearl-soft', label: 'Soft pearl', rgb: [92, 48, 119] },
  { id: 'glaze', label: 'Glaze (pearl over artwork)', rgb: [75, 55, 16] },
  { id: 'neon', label: 'Neon (use with Neon Glow)', rgb: [0, 15, 16] }
]

/** Clearcoat's clear coat amount (0 none, 255 full) as this map's blue (0 none, 16 full, 255 dull). */
export function clearToBlue(clear: number): number {
  if (clear <= 0) return 0
  return Math.round(16 + ((255 - Math.min(255, clear)) * 239) / 255)
}

/** What the spec map shows where nothing is painted in a new document. */
export const DEFAULT_SPEC: [number, number, number] = SPEC_PRESETS[0].rgb

export function specHex(rgb: [number, number, number]): string {
  return '#' + rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')
}

export function describeSpec(r: number, g: number, b: number): string {
  const coat = b < 8 ? 'no clear coat' : b < 48 ? 'shiny clear coat' : b < 160 ? 'satin clear coat' : 'dull clear coat'
  return `${Math.round((r / 255) * 100)}% metallic, ${Math.round((g / 255) * 100)}% rough, ${coat}`
}

export type IracingKind = 'car' | 'car_num' | 'team' | 'helmet' | 'suit'

export const IRACING_KINDS: { id: IracingKind; label: string; hint: string }[] = [
  { id: 'car', label: 'Car (sim numbers)', hint: 'car_<ID>.tga: iRacing draws your number on it.' },
  { id: 'car_num', label: 'Car (own numbers)', hint: 'car_num_<ID>.tga: shown without iRacing\'s numbers to drivers with Hide Car Numbers on.' },
  { id: 'team', label: 'Team car', hint: 'car_team_<TeamID>.tga: used for the team\'s car in team events.' },
  { id: 'helmet', label: 'Helmet', hint: 'helmet_<ID>.tga in the paint folder itself.' },
  { id: 'suit', label: 'Suit', hint: 'suit_<ID>.tga in the paint folder itself.' }
]

/** iRacing's file names for each kind of paint and its spec map. */
export function iracingFileNames(kind: IracingKind, id: string): { paint: string; spec: string | null; inCarFolder: boolean } {
  switch (kind) {
    case 'car':
      return { paint: `car_${id}.tga`, spec: `car_spec_${id}.tga`, inCarFolder: true }
    case 'car_num':
      return { paint: `car_num_${id}.tga`, spec: `car_spec_${id}.tga`, inCarFolder: true }
    case 'team':
      return { paint: `car_team_${id}.tga`, spec: `car_spec_team_${id}.tga`, inCarFolder: true }
    case 'helmet':
      return { paint: `helmet_${id}.tga`, spec: null, inCarFolder: false }
    case 'suit':
      return { paint: `suit_${id}.tga`, spec: null, inCarFolder: false }
  }
}
