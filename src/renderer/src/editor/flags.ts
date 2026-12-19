import { flagCode } from './roster'

// Real flags (flag-icons, MIT) loaded as images when a Team Set needs them. The SVGs ship with
// the app and are read on first use, so a set with no flags loads none.

const files = import.meta.glob('../../../../node_modules/flag-icons/flags/4x3/*.svg', { query: '?url', import: 'default' }) as Record<string, () => Promise<string>>
const byCode = new Map(Object.entries(files).map(([p, load]) => [p.replace(/^.*\//, '').replace(/\.svg$/, ''), load]))

/** Every code there is a flag for. */
export const FLAG_CODES: readonly string[] = [...byCode.keys()]

const images = new Map<string, HTMLImageElement>()
const pending = new Map<string, Promise<void>>()

/** Flags the user loaded from files (img:<key>), as pictures. */
const custom = new Map<string, { url: string; img: HTMLImageElement }>()

/** Makes the team's own flag files drawable; call before drawing names that use them. */
export async function setCustomFlags(images: Record<string, string>): Promise<void> {
  await Promise.all(
    Object.entries(images).map(async ([key, url]) => {
      const k = `img:${key}`
      if (custom.get(k)?.url === url) return
      const img = new Image()
      img.src = url
      try {
        await img.decode()
        custom.set(k, { url, img })
      } catch (err) {
        console.warn(`Could not load the flag ${key}`, err)
      }
    })
  )
}

/** A flag's picture once loaded (4:3 for the built-in ones, any shape for the user's), or null. */
export function flagImage(value: string): HTMLImageElement | null {
  if (value.startsWith('img:')) return custom.get(value)?.img ?? null
  const c = flagCode(value, FLAG_CODES)
  return c ? (images.get(c) ?? null) : null
}

/** Loads the flags for these cell values; the ones that name no flag are skipped. */
export async function loadFlags(values: string[]): Promise<void> {
  const codes = [...new Set(values.map((v) => flagCode(v, FLAG_CODES)).filter(Boolean))]
  await Promise.all(
    codes.map((c) => {
      if (images.has(c)) return Promise.resolve()
      let p = pending.get(c)
      if (!p) {
        p = (async () => {
          const url = await byCode.get(c)!()
          const img = new Image()
          img.src = url
          await img.decode()
          images.set(c, img)
        })().catch((err) => console.warn(`Could not load the flag ${c}`, err))
        pending.set(c, p)
      }
      return p
    })
  )
}
