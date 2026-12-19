import type { Decal, TeamPlacement, TextData, XForm } from '../doc/types'
import type { Team } from '../editor/team'
import type { TemplateMarks } from '../editor/templateGuard'
import type { Roster } from '../editor/roster'
import type { Zone } from '../editor/zones'
import type { SwatchGroup } from '../editor/swatches'
import type { StripeData } from '../editor/stripes'
import type { AccMaterial } from '../editor/carPaints'

// The app's own data in the PSD's XMP metadata: logos wrapped on the car keep their 3D anchor,
// keyed by smart object, and a template keeps the state its protected layers had when it was
// first opened. Text made here keeps its type (by layer id) so it can be edited again, and the
// roster table is kept with the file. Photoshop keeps XMP it doesn't know; the layers' pixels
// already hold the result.

/** A text layer's type, its placement when moved or turned, and its box when saved. */
export interface SavedText {
  t: TextData
  xf?: XForm
  decal?: Decal
  box: [number, number, number, number]
}

export interface PinSave {
  pin: [number, number][]
  xf: XForm
}

export interface AppXmp {
  decals: Record<string, Decal>
  /** Corner pins of placed logos by smart object id, with the placement they were saved at. */
  pins?: Record<string, PinSave>
  template?: TemplateMarks
  texts?: Record<string, SavedText>
  roster?: Roster
  /** Team Set's drivers and lineups. */
  team?: Team
  /** Team Set layers unlinked for some drivers, by layer id. */
  teamPlacements?: Record<string, Record<string, TeamPlacement | null>>
  /** Linked logos (copies that share their file, size and colors) by layer id. */
  logoLinks?: Record<string, string>
  /** The template file the livery was made on, or last updated to. */
  templateInfo?: { name: string; game?: string }
  /** Layer finishes (region or spec map color) by layer id. */
  finishes?: Record<string, [number, number, number]>
  /** Finish textures and ghost layers by layer id. */
  finishExtras?: Record<string, { texture?: unknown; ghost?: boolean }>
  /** Number, sponsor and keep-clear zones. */
  zones?: Zone[]
  /** Brand swatch groups. */
  swatches?: SwatchGroup[]
  /** Stripes and two-tone layouts by layer id, so they can be edited again. */
  stripes?: Record<string, StripeData>
  /** ACC: the material for decals.json or sponsors.json. */
  accMaterial?: AccMaterial
  /** The stock livery the file was started from (its id in the stock livery list). */
  stockLivery?: { id: string }
}

// XMP namespace stored inside saved files. It keeps the old repo name so files saved by
// earlier versions still load; it is an identifier, not a link.
const NS = 'https://github.com/hanktwichell/le-mans-ultimate-paint-booth/ns/1.0/'
const BLOCK = /<rdf:Description[^>]*xmlns:lmupb="[^"]*"[^>]*>[\s\S]*?<\/rdf:Description>\s*/g

function encode(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s)
}

function decode(b64: string): string {
  const s = atob(b64.trim())
  const bytes = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i)
  return new TextDecoder().decode(bytes)
}

/** The XMP with the app's data written in (or taken out when there is none). */
export function writeAppXmp(xmp: string | undefined, data: AppXmp): string | undefined {
  const clean = xmp?.replace(BLOCK, '')
  const parts: string[] = []
  if (Object.keys(data.decals).length) parts.push(`<lmupb:decals>${encode(JSON.stringify(data.decals))}</lmupb:decals>`)
  if (data.pins && Object.keys(data.pins).length) parts.push(`<lmupb:pins>${encode(JSON.stringify(data.pins))}</lmupb:pins>`)
  if (data.template) parts.push(`<lmupb:template>${encode(JSON.stringify(data.template))}</lmupb:template>`)
  if (data.texts && Object.keys(data.texts).length) parts.push(`<lmupb:texts>${encode(JSON.stringify(data.texts))}</lmupb:texts>`)
  if (data.roster && data.roster.rows.length) parts.push(`<lmupb:roster>${encode(JSON.stringify(data.roster))}</lmupb:roster>`)
  if (data.team) parts.push(`<lmupb:team>${encode(JSON.stringify(data.team))}</lmupb:team>`)
  if (data.teamPlacements && Object.keys(data.teamPlacements).length) parts.push(`<lmupb:teamplacements>${encode(JSON.stringify(data.teamPlacements))}</lmupb:teamplacements>`)
  if (data.logoLinks && Object.keys(data.logoLinks).length) parts.push(`<lmupb:logolinks>${encode(JSON.stringify(data.logoLinks))}</lmupb:logolinks>`)
  if (data.finishes && Object.keys(data.finishes).length) parts.push(`<lmupb:finishes>${encode(JSON.stringify(data.finishes))}</lmupb:finishes>`)
  if (data.finishExtras && Object.keys(data.finishExtras).length) parts.push(`<lmupb:finishextras>${encode(JSON.stringify(data.finishExtras))}</lmupb:finishextras>`)
  if (data.zones && data.zones.length) parts.push(`<lmupb:zones>${encode(JSON.stringify(data.zones))}</lmupb:zones>`)
  if (data.swatches && data.swatches.length) parts.push(`<lmupb:swatches>${encode(JSON.stringify(data.swatches))}</lmupb:swatches>`)
  if (data.stripes && Object.keys(data.stripes).length) parts.push(`<lmupb:stripes>${encode(JSON.stringify(data.stripes))}</lmupb:stripes>`)
  if (data.accMaterial) parts.push(`<lmupb:accmaterial>${encode(JSON.stringify(data.accMaterial))}</lmupb:accmaterial>`)
  if (data.stockLivery) parts.push(`<lmupb:stocklivery>${encode(JSON.stringify(data.stockLivery))}</lmupb:stocklivery>`)
  if (data.templateInfo) parts.push(`<lmupb:templateinfo>${encode(JSON.stringify(data.templateInfo))}</lmupb:templateinfo>`)
  if (!parts.length) return clean
  const block = `<rdf:Description rdf:about="" xmlns:lmupb="${NS}">${parts.join('')}</rdf:Description>`
  if (clean && clean.includes('</rdf:RDF>')) return clean.replace('</rdf:RDF>', `${block}</rdf:RDF>`)
  return `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">${block}</rdf:RDF></x:xmpmeta><?xpacket end="w"?>`
}

function readField<T>(xmp: string | undefined, name: string): T | undefined {
  const m = xmp?.match(new RegExp(`<lmupb:${name}>([^<]*)</lmupb:${name}>`))
  if (!m) return undefined
  try {
    const v = JSON.parse(decode(m[1])) as T
    return v && typeof v === 'object' ? v : undefined
  } catch {
    return undefined
  }
}

export function readAppXmp(xmp: string | undefined): AppXmp {
  return {
    decals: readField<Record<string, Decal>>(xmp, 'decals') ?? {},
    pins: readField<Record<string, PinSave>>(xmp, 'pins'),
    template: readField<TemplateMarks>(xmp, 'template'),
    texts: readField<Record<string, SavedText>>(xmp, 'texts'),
    roster: readField<Roster>(xmp, 'roster'),
    team: readField<Team>(xmp, 'team'),
    teamPlacements: readField<Record<string, Record<string, TeamPlacement | null>>>(xmp, 'teamplacements'),
    logoLinks: readField<Record<string, string>>(xmp, 'logolinks'),
    templateInfo: readField<{ name: string; game?: string }>(xmp, 'templateinfo'),
    finishes: readField<Record<string, [number, number, number]>>(xmp, 'finishes'),
    finishExtras: readField<Record<string, { texture?: unknown; ghost?: boolean }>>(xmp, 'finishextras'),
    zones: readField<Zone[]>(xmp, 'zones'),
    swatches: readField<SwatchGroup[]>(xmp, 'swatches'),
    accMaterial: readField<AccMaterial>(xmp, 'accmaterial'),
    stockLivery: readField<{ id: string }>(xmp, 'stocklivery'),
    stripes: readField<Record<string, StripeData>>(xmp, 'stripes')
  }
}
