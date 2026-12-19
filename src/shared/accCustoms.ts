// ACC's Customs folder (Documents\Assetto Corsa Competizione\Customs): what Install in ACC writes.
//
//   Customs\Cars\<name>.json         the custom car: carModelType, race number, team, customSkinName
//   Customs\Liveries\<name>\decals.png, decals.json, sponsors.png, sponsors.json
//
// ACC writes the car file as UTF-16LE without a byte order mark, indented with four spaces, LF line
// ends, no final newline, keys in the order below. ACC reads a livery folder by the car file's
// customSkinName. When it first shows a livery it saves the PNGs as DDS beside them
// (decals_0.dds, decals_1.dds, sponsors_0.dds, sponsors_1.dds) and uses those from then on, so the
// DDS files of a PNG that changed have to go or the game keeps showing the old picture.
// No file content from ACC is copied here: only key names and default numbers.

/** The car file's keys, in the order ACC writes them. */
export const ACC_CAR_KEYS = [
  'carGuid',
  'teamGuid',
  'raceNumber',
  'raceNumberPadding',
  'auxLightKey',
  'auxLightColor',
  'skinTemplateKey',
  'skinColor1Id',
  'skinColor2Id',
  'skinColor3Id',
  'sponsorId',
  'skinMaterialType1',
  'skinMaterialType2',
  'skinMaterialType3',
  'rimColor1Id',
  'rimColor2Id',
  'rimMaterialType1',
  'rimMaterialType2',
  'teamName',
  'nationality',
  'displayName',
  'competitorName',
  'competitorNationality',
  'teamTemplateKey',
  'carModelType',
  'cupCategory',
  'licenseType',
  'useEnduranceKit',
  'customSkinName',
  'bannerTemplateKey'
] as const

export type AccCarKey = (typeof ACC_CAR_KEYS)[number]
export type AccCarFields = Partial<Record<AccCarKey, number | string>> & Record<string, unknown>

const STRING_KEYS = new Set<string>(['teamName', 'displayName', 'competitorName', 'customSkinName'])

/** Values for a new car file: the base paint colors and rims ACC's livery editor starts a new car with. */
const DEFAULTS: Partial<Record<AccCarKey, number>> = {
  carGuid: -1,
  teamGuid: -1,
  auxLightColor: 341,
  skinTemplateKey: 100,
  skinColor1Id: 341,
  skinColor2Id: 1,
  skinColor3Id: 243,
  rimColor1Id: 1,
  rimColor2Id: 340,
  rimMaterialType1: 2,
  rimMaterialType2: 1,
  useEnduranceKit: 1
}

function valueOf(f: AccCarFields, k: AccCarKey): string {
  const v = f[k]
  if (STRING_KEYS.has(k)) return JSON.stringify(typeof v === 'string' ? v : v == null ? '' : String(v))
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : (DEFAULTS[k] ?? 0)
  return String(Number.isFinite(n) ? Math.round(n) : (DEFAULTS[k] ?? 0))
}

/** The car file's text in ACC's own layout. Keys ACC doesn't know (kept from a file read back) follow its own. */
export function accCarText(f: AccCarFields): string {
  const keys: string[] = [...ACC_CAR_KEYS]
  for (const k of Object.keys(f)) if (!keys.includes(k)) keys.push(k)
  const lines = keys.map((k, i) => {
    const v = (ACC_CAR_KEYS as readonly string[]).includes(k) ? valueOf(f, k as AccCarKey) : JSON.stringify(f[k] ?? null)
    return `    ${JSON.stringify(k)}: ${v}${i + 1 < keys.length ? ',' : ''}`
  })
  return `{\n${lines.join('\n')}\n}`
}

/** UTF-16LE without a byte order mark, as ACC writes its car files. */
export function encodeUtf16le(s: string): Uint8Array {
  const out = new Uint8Array(s.length * 2)
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    out[i * 2] = c & 0xff
    out[i * 2 + 1] = c >> 8
  }
  return out
}

/** Text of a file ACC wrote (UTF-16LE with or without a mark) or a person saved (UTF-8, UTF-16BE). */
export function decodeAccText(b: Uint8Array): string {
  if (b.length >= 2 && b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2))
  if (b.length >= 2 && b[0] === 0xfe && b[1] === 0xff) {
    const sw = new Uint8Array(b.length - 2)
    for (let i = 2; i + 1 < b.length; i += 2) {
      sw[i - 2] = b[i + 1]
      sw[i - 1] = b[i]
    }
    return new TextDecoder('utf-16le').decode(sw)
  }
  if (b.length >= 3 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return new TextDecoder().decode(b.subarray(3))
  // No mark: UTF-16LE text has a zero in every other byte ("{" then 0).
  if (b.length >= 2 && b[1] === 0 && b[0] !== 0) return new TextDecoder('utf-16le').decode(b)
  return new TextDecoder().decode(b)
}

/** A car file's fields, or null when the bytes are not one. */
export function parseAccCar(b: Uint8Array): AccCarFields | null {
  try {
    const v = JSON.parse(decodeAccText(b).replace(/^\uFEFF/, ''))
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null
    if (!('carModelType' in v) && !('customSkinName' in v)) return null
    return v as AccCarFields
  } catch {
    return null
  }
}

/**
 * A livery name as a folder and file name that works on Windows and in ACC: no path or reserved
 * characters, no trailing dots or spaces, at most 64 characters. Empty when nothing is left.
 */
export function accSkinName(name: string): string {
  const s = name
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 64)
    .replace(/[. ]+$/, '')
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(s) ? `${s}_livery` : s
}

/** A race number ACC takes (0 to 999), or undefined when the text holds none. */
export function accRaceNumber(v: string | number | undefined): number | undefined {
  const n = typeof v === 'number' ? v : parseInt(String(v ?? '').replace(/[^\d]/g, ''), 10)
  return Number.isFinite(n) ? Math.max(0, Math.min(999, Math.round(n))) : undefined
}

export type AccLiveryFile = 'decals' | 'sponsors'

/** The DDS files ACC made from <which>.png (decals_0.dds, decals_1.dds, decals.dds). */
export function staleDds(files: string[], which: AccLiveryFile): string[] {
  const re = new RegExp(`^${which}(_\\d+)?\\.dds$`, 'i')
  return files.filter((f) => re.test(f))
}

/**
 * The car file after an install: an existing file keeps its colors, rims, nationality and the rest;
 * the car, the livery name and, when given, the number and team name change.
 */
export function mergeAccCar(old: AccCarFields | null, o: { modelType?: number; skinName: string; raceNumber?: number; teamName?: string }): AccCarFields {
  const f: AccCarFields = { ...(old ?? {}) }
  if (o.modelType != null) f.carModelType = o.modelType
  f.customSkinName = o.skinName
  if (o.raceNumber != null) f.raceNumber = o.raceNumber
  if (o.teamName != null && o.teamName.trim()) f.teamName = o.teamName.trim()
  return f
}

/** Customs, from a folder picked by the user: Customs itself, or its Liveries or Cars folder. */
export function customsFromPick(p: string, sep = p.includes('\\') ? '\\' : '/'): string {
  const parts = p.replace(/[\\/]+$/, '').split(/[\\/]/)
  const last = parts[parts.length - 1]?.toLowerCase()
  if (last === 'liveries' || last === 'cars') parts.pop()
  return parts.join(sep)
}

export interface AccInstallRequest {
  /** ACC's Customs folder (or its Liveries or Cars folder). */
  customs: string
  /** customSkinName: the livery folder's name and the car file's. */
  skinName: string
  /** carModelType. Left out, an existing car file keeps its car and no new one is made. */
  modelType?: number
  raceNumber?: number
  teamName?: string
  file: AccLiveryFile
  png: Uint8Array
  /** decals.json or sponsors.json text; left out, the one there stays. */
  material?: string
}

export interface AccInstallResult {
  liveryFolder: string
  /** The car file written, or null when none was (no car picked and none there). */
  carFile: string | null
  carFileNew: boolean
  written: string[]
  removed: string[]
}

/** The file calls the install needs (Node's fs in the app and in tests). mkdir makes parents; rm ignores a missing file. */
export interface AccFileIo {
  readdir(dir: string): Promise<string[]>
  readFile(path: string): Promise<Uint8Array>
  writeFile(path: string, data: Uint8Array | string): Promise<void>
  mkdir(dir: string): Promise<unknown>
  rm(path: string): Promise<void>
  join(...parts: string[]): string
}

async function readCars(io: AccFileIo, dir: string): Promise<{ file: string; fields: AccCarFields }[]> {
  let names: string[] = []
  try {
    names = (await io.readdir(dir)).filter((n) => /\.json$/i.test(n))
  } catch {
    return []
  }
  const out: { file: string; fields: AccCarFields }[] = []
  for (const n of names) {
    try {
      const fields = parseAccCar(await io.readFile(io.join(dir, n)))
      if (fields) out.push({ file: n, fields })
    } catch {
      /* unreadable: leave it */
    }
  }
  return out
}

/**
 * Writes Liveries/<name>/<file>.png (and its material .json), removes the DDS files ACC made from
 * the old picture, and writes or updates the car file whose customSkinName is <name>. A car file of
 * another livery is never overwritten: a new one gets the next free name.
 */
export async function installAccLivery(req: AccInstallRequest, io: AccFileIo): Promise<AccInstallResult> {
  const join = io.join
  const skin = accSkinName(req.skinName)
  if (!skin) throw new Error('Give the livery a name.')
  if (!req.png?.length) throw new Error('Nothing to write.')
  const customs = customsFromPick(req.customs)
  const liveryFolder = join(customs, 'Liveries', skin)
  const carsDir = join(customs, 'Cars')
  await io.mkdir(liveryFolder)
  const written: string[] = []
  const removed: string[] = []

  // The cached DDS of the old picture go first, so a failed write never leaves the game on them.
  for (const f of staleDds(await io.readdir(liveryFolder), req.file)) {
    await io.rm(join(liveryFolder, f))
    removed.push(`Liveries/${skin}/${f}`)
  }
  await io.writeFile(join(liveryFolder, `${req.file}.png`), req.png)
  written.push(`Liveries/${skin}/${req.file}.png`)
  if (req.material) {
    await io.writeFile(join(liveryFolder, `${req.file}.json`), req.material)
    written.push(`Liveries/${skin}/${req.file}.json`)
  }

  const cars = await readCars(io, carsDir)
  const same = cars.filter((c) => String(c.fields.customSkinName ?? '').toLowerCase() === skin.toLowerCase())
  const mine = same.find((c) => req.modelType == null || c.fields.carModelType === req.modelType) ?? same[0]
  let carFile: string | null = null
  let carFileNew = false
  if (mine || req.modelType != null) {
    let file = mine?.file
    if (!file) {
      const taken = new Set((await io.readdir(carsDir).catch(() => [] as string[])).map((n) => n.toLowerCase()))
      file = `${skin}.json`
      for (let i = 2; taken.has(file.toLowerCase()); i++) file = `${skin}_${i}.json`
      carFileNew = true
    }
    const fields = mergeAccCar(mine?.fields ?? null, { modelType: req.modelType, skinName: skin, raceNumber: req.raceNumber, teamName: req.teamName })
    await io.mkdir(carsDir)
    await io.writeFile(join(carsDir, file), encodeUtf16le(accCarText(fields)))
    carFile = join(carsDir, file)
    written.push(`Cars/${file}`)
  }
  return { liveryFolder, carFile, carFileNew, written, removed }
}
