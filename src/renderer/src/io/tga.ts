// Truevision TGA reader and writer.
// LMU reads 32-bit uncompressed TGA (livery and _region map) at 4096 x 4096.

export interface RGBAImage {
  width: number
  height: number
  data: Uint8ClampedArray
}

export function readTga(bytes: Uint8Array): RGBAImage {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const idLength = bytes[0]
  const colorMapType = bytes[1]
  const imageType = bytes[2]
  const cmFirst = dv.getUint16(3, true)
  const cmLength = dv.getUint16(5, true)
  const cmDepth = bytes[7]
  const width = dv.getUint16(12, true)
  const height = dv.getUint16(14, true)
  const depth = bytes[16]
  const descriptor = bytes[17]
  const topToBottom = (descriptor & 0x20) !== 0
  const rightToLeft = (descriptor & 0x10) !== 0
  const alphaBits = descriptor & 0x0f

  if (![1, 2, 3, 9, 10, 11].includes(imageType)) throw new Error(`Unsupported TGA type ${imageType}`)
  if (!width || !height) throw new Error('Empty TGA image')

  let offset = 18 + idLength
  let palette: Uint8Array | null = null
  const cmBytes = Math.ceil(cmDepth / 8)
  if (colorMapType === 1) {
    palette = new Uint8Array(256 * 4)
    for (let i = 0; i < cmLength; i++) {
      const idx = cmFirst + i
      if (idx < 256) readColor(bytes, offset + i * cmBytes, cmDepth, palette, idx * 4, true)
    }
    offset += cmLength * cmBytes
  }

  const bpp = Math.ceil(depth / 8)
  const pixelCount = width * height
  // Decode to a flat list of raw pixels first (handles RLE), then convert.
  let raw: Uint8Array
  if (imageType >= 9) {
    raw = new Uint8Array(pixelCount * bpp)
    let p = 0
    while (p < pixelCount * bpp && offset < bytes.length) {
      const packet = bytes[offset++]
      const count = (packet & 0x7f) + 1
      if (packet & 0x80) {
        const px = bytes.subarray(offset, offset + bpp)
        offset += bpp
        for (let i = 0; i < count; i++) {
          raw.set(px, p)
          p += bpp
        }
      } else {
        const n = count * bpp
        raw.set(bytes.subarray(offset, offset + n), p)
        offset += n
        p += n
      }
    }
  } else {
    raw = bytes.subarray(offset, offset + pixelCount * bpp)
  }

  const out = new Uint8ClampedArray(pixelCount * 4)
  const gray = imageType === 3 || imageType === 11
  const mapped = imageType === 1 || imageType === 9
  const useAlpha = depth === 32 && alphaBits > 0
  for (let y = 0; y < height; y++) {
    const dstY = topToBottom ? y : height - 1 - y
    for (let x = 0; x < width; x++) {
      const dstX = rightToLeft ? width - 1 - x : x
      const si = (y * width + x) * bpp
      const di = (dstY * width + dstX) * 4
      if (mapped && palette) {
        const pi = raw[si] * 4
        out[di] = palette[pi]
        out[di + 1] = palette[pi + 1]
        out[di + 2] = palette[pi + 2]
        out[di + 3] = palette[pi + 3]
      } else if (gray) {
        out[di] = out[di + 1] = out[di + 2] = raw[si]
        out[di + 3] = bpp === 2 ? raw[si + 1] : 255
      } else {
        readColor(raw, si, depth, out, di, useAlpha)
      }
    }
  }
  return { width, height, data: out }
}

function readColor(src: Uint8Array, si: number, depth: number, dst: Uint8Array | Uint8ClampedArray, di: number, alpha: boolean): void {
  if (depth === 24 || depth === 32) {
    dst[di] = src[si + 2]
    dst[di + 1] = src[si + 1]
    dst[di + 2] = src[si]
    dst[di + 3] = depth === 32 && alpha ? src[si + 3] : 255
  } else if (depth === 15 || depth === 16) {
    const v = src[si] | (src[si + 1] << 8)
    dst[di] = (((v >> 10) & 0x1f) * 255) / 31
    dst[di + 1] = (((v >> 5) & 0x1f) * 255) / 31
    dst[di + 2] = ((v & 0x1f) * 255) / 31
    dst[di + 3] = depth === 16 && alpha ? (v & 0x8000 ? 255 : 0) : 255
  } else {
    dst[di] = dst[di + 1] = dst[di + 2] = src[si]
    dst[di + 3] = 255
  }
}

export interface TgaWriteOptions {
  /** 32 writes an alpha channel, 24 doesn't. */
  bits?: 24 | 32
  rle?: boolean
  /** Photoshop writes bottom-up TGAs, the most widely read layout. */
  topDown?: boolean
  /** Force the alpha channel to 255 (LMU doesn't use livery transparency). */
  opaque?: boolean
}

export function writeTga(img: RGBAImage, opts: TgaWriteOptions = {}): Uint8Array {
  const bits = opts.bits ?? 32
  const bpp = bits / 8
  const { width, height, data } = img
  const header = new Uint8Array(18)
  header[2] = opts.rle ? 10 : 2
  header[12] = width & 0xff
  header[13] = width >> 8
  header[14] = height & 0xff
  header[15] = height >> 8
  header[16] = bits
  header[17] = (bits === 32 ? 8 : 0) | (opts.topDown ? 0x20 : 0)

  const row = new Uint8Array(width * bpp)
  const chunks: Uint8Array[] = [header]
  let total = 18
  for (let r = 0; r < height; r++) {
    const y = opts.topDown ? r : height - 1 - r
    let si = y * width * 4
    for (let x = 0, di = 0; x < width; x++, si += 4, di += bpp) {
      row[di] = data[si + 2]
      row[di + 1] = data[si + 1]
      row[di + 2] = data[si]
      if (bpp === 4) row[di + 3] = opts.opaque ? 255 : data[si + 3]
    }
    const encoded = opts.rle ? rleRow(row, width, bpp) : row.slice()
    chunks.push(encoded)
    total += encoded.length
  }
  // TGA 2.0 footer, as Photoshop writes it.
  const footer = new Uint8Array(26)
  const sig = 'TRUEVISION-XFILE.'
  for (let i = 0; i < sig.length; i++) footer[8 + i] = sig.charCodeAt(i)
  footer[25] = 0
  chunks.push(footer)
  total += footer.length

  const out = new Uint8Array(total)
  let o = 0
  for (const c of chunks) {
    out.set(c, o)
    o += c.length
  }
  return out
}

function rleRow(row: Uint8Array, width: number, bpp: number): Uint8Array {
  const out: number[] = []
  const same = (a: number, b: number): boolean => {
    for (let k = 0; k < bpp; k++) if (row[a * bpp + k] !== row[b * bpp + k]) return false
    return true
  }
  let x = 0
  while (x < width) {
    let run = 1
    while (x + run < width && run < 128 && same(x, x + run)) run++
    if (run > 1) {
      out.push(0x80 | (run - 1))
      for (let k = 0; k < bpp; k++) out.push(row[x * bpp + k])
      x += run
    } else {
      let lit = 1
      while (x + lit < width && lit < 128 && !(x + lit + 1 < width && same(x + lit, x + lit + 1))) lit++
      out.push(lit - 1)
      for (let i = 0; i < lit * bpp; i++) out.push(row[x * bpp + i])
      x += lit
    }
  }
  return Uint8Array.from(out)
}
