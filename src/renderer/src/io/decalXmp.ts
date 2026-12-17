import type { Decal } from '../doc/types'

// Logos wrapped on the car keep their 3D anchor in the PSD's XMP metadata, keyed by smart
// object. Photoshop keeps XMP it doesn't know; the layer's pixels already hold the result.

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

/** The XMP with the decals written in (or taken out when there are none). */
export function writeDecals(xmp: string | undefined, decals: Record<string, Decal>): string | undefined {
  const clean = xmp?.replace(BLOCK, '')
  if (!Object.keys(decals).length) return clean
  const block = `<rdf:Description rdf:about="" xmlns:lmupb="${NS}"><lmupb:decals>${encode(JSON.stringify(decals))}</lmupb:decals></rdf:Description>`
  if (clean && clean.includes('</rdf:RDF>')) return clean.replace('</rdf:RDF>', `${block}</rdf:RDF>`)
  return `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">${block}</rdf:RDF></x:xmpmeta><?xpacket end="w"?>`
}

export function readDecals(xmp: string | undefined): Record<string, Decal> {
  const m = xmp?.match(/<lmupb:decals>([^<]*)<\/lmupb:decals>/)
  if (!m) return {}
  try {
    const v = JSON.parse(decode(m[1])) as Record<string, Decal>
    return v && typeof v === 'object' ? v : {}
  } catch {
    return {}
  }
}
