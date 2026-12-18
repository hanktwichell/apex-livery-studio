import { createReadStream, createWriteStream, promises as fsp } from 'fs'
import { createHash } from 'crypto'
import { Transform } from 'stream'
import { pipeline } from 'stream/promises'
import { createInflateRaw } from 'zlib'

// Reads a .zip from disk a piece at a time: the list of files from its central directory, then
// each file streamed out on its own. Asset packs are several hundred MB per part (car models,
// templates, stock liveries), so nothing here holds a whole zip or a whole file in memory.
// Stored and deflated entries, and Zip64 (files or zips over 4 GB, over 65,535 entries).

export interface ZipEntry {
  /** Path inside the zip, with forward slashes. */
  name: string
  method: number
  csize: number
  usize: number
  /** Offset of the entry's local header. */
  local: number
  encrypted: boolean
}

async function readAt(fh: fsp.FileHandle, pos: number, len: number): Promise<Buffer> {
  const buf = Buffer.alloc(len)
  let got = 0
  while (got < len) {
    const { bytesRead } = await fh.read(buf, got, len - got, pos + got)
    if (!bytesRead) break
    got += bytesRead
  }
  return got === len ? buf : buf.subarray(0, got)
}

/** The files in a zip (directories left out). Throws when the file is not a zip. */
export async function listZip(path: string): Promise<ZipEntry[]> {
  const fh = await fsp.open(path, 'r')
  try {
    const size = (await fh.stat()).size
    const tailLen = Math.min(size, 22 + 0xffff + 20)
    const tail = await readAt(fh, size - tailLen, tailLen)
    let e = -1
    for (let i = tail.length - 22; i >= 0; i--) {
      if (tail.readUInt32LE(i) === 0x06054b50) {
        e = i
        break
      }
    }
    if (e < 0) throw new Error('it is not a zip file')
    let count = tail.readUInt16LE(e + 10)
    let cdSize = tail.readUInt32LE(e + 12)
    let cdStart = tail.readUInt32LE(e + 16)
    // Zip64: a locator right before the end record points at the Zip64 end record.
    if (e >= 20 && tail.readUInt32LE(e - 20) === 0x07064b50) {
      const at = Number(tail.readBigUInt64LE(e - 20 + 8))
      const z = await readAt(fh, at, 56)
      if (z.readUInt32LE(0) === 0x06064b50) {
        count = Number(z.readBigUInt64LE(32))
        cdSize = Number(z.readBigUInt64LE(40))
        cdStart = Number(z.readBigUInt64LE(48))
      }
    }
    if (cdStart + cdSize > size) throw new Error('the zip file is incomplete')
    const cd = await readAt(fh, cdStart, cdSize)
    const out: ZipEntry[] = []
    let p = 0
    for (let n = 0; n < count; n++) {
      if (p + 46 > cd.length || cd.readUInt32LE(p) !== 0x02014b50) throw new Error('the zip file is damaged')
      const flags = cd.readUInt16LE(p + 8)
      const method = cd.readUInt16LE(p + 10)
      let csize = cd.readUInt32LE(p + 20)
      let usize = cd.readUInt32LE(p + 24)
      const nameLen = cd.readUInt16LE(p + 28)
      const extraLen = cd.readUInt16LE(p + 30)
      const commentLen = cd.readUInt16LE(p + 32)
      let local = cd.readUInt32LE(p + 42)
      const raw = cd.subarray(p + 46, p + 46 + nameLen)
      const name = (flags & 0x800 ? raw.toString('utf8') : raw.toString('latin1')).replace(/\\/g, '/')
      // Zip64 sizes and offset, in that order, for the fields that are 0xffffffff.
      let x = p + 46 + nameLen
      const xEnd = x + extraLen
      while (x + 4 <= xEnd) {
        const id = cd.readUInt16LE(x)
        const len = cd.readUInt16LE(x + 2)
        if (id === 1) {
          let q = x + 4
          if (usize === 0xffffffff) (usize = Number(cd.readBigUInt64LE(q))), (q += 8)
          if (csize === 0xffffffff) (csize = Number(cd.readBigUInt64LE(q))), (q += 8)
          if (local === 0xffffffff) local = Number(cd.readBigUInt64LE(q))
        }
        x += 4 + len
      }
      p = xEnd + commentLen
      if (name.endsWith('/')) continue
      out.push({ name, method, csize, usize, local, encrypted: !!(flags & 1) })
    }
    return out
  } finally {
    await fh.close()
  }
}

/**
 * Writes one file of a zip to `dest`, calling `onBytes` as it goes. Returns the SHA-256 of what
 * was written. Throws for encrypted entries, other compression methods, or a size that does not
 * match the zip's list.
 */
export async function extractEntry(
  zip: string,
  e: ZipEntry,
  dest: string,
  onBytes: (n: number) => void = () => undefined,
  signal?: AbortSignal
): Promise<string> {
  if (e.encrypted) throw new Error(`${e.name} is encrypted`)
  if (e.method !== 0 && e.method !== 8) throw new Error(`${e.name} uses a compression the app cannot read`)
  const fh = await fsp.open(zip, 'r')
  let start: number
  try {
    const h = await readAt(fh, e.local, 30)
    if (h.length < 30 || h.readUInt32LE(0) !== 0x04034b50) throw new Error(`${e.name} is damaged in the zip`)
    start = e.local + 30 + h.readUInt16LE(26) + h.readUInt16LE(28)
  } finally {
    await fh.close()
  }
  const hash = createHash('sha256')
  let size = 0
  const tap = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      hash.update(chunk)
      size += chunk.length
      onBytes(chunk.length)
      cb(null, chunk)
    }
  })
  const src = e.csize ? createReadStream(zip, { start, end: start + e.csize - 1 }) : null
  if (!src) await fsp.writeFile(dest, new Uint8Array(0))
  else if (e.method === 8) await pipeline(src, createInflateRaw(), tap, createWriteStream(dest), { signal })
  else await pipeline(src, tap, createWriteStream(dest), { signal })
  if (size !== e.usize) throw new Error(`${e.name} is incomplete in the zip`)
  return hash.digest('hex')
}

/** One file of a zip in memory: only for small files (lists, palettes). */
export async function readEntry(zip: string, e: ZipEntry, max = 64 * 1024 * 1024): Promise<Buffer> {
  if (e.usize > max) throw new Error(`${e.name} is too large`)
  const chunks: Buffer[] = []
  const sink = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      chunks.push(chunk)
      cb()
    }
  })
  if (e.encrypted) throw new Error(`${e.name} is encrypted`)
  const fh = await fsp.open(zip, 'r')
  let start: number
  try {
    const h = await readAt(fh, e.local, 30)
    if (h.length < 30 || h.readUInt32LE(0) !== 0x04034b50) throw new Error(`${e.name} is damaged in the zip`)
    start = e.local + 30 + h.readUInt16LE(26) + h.readUInt16LE(28)
  } finally {
    await fh.close()
  }
  if (!e.csize) return Buffer.alloc(0)
  const src = createReadStream(zip, { start, end: start + e.csize - 1 })
  if (e.method === 8) await pipeline(src, createInflateRaw(), sink)
  else if (e.method === 0) await pipeline(src, sink)
  else throw new Error(`${e.name} uses a compression the app cannot read`)
  const buf = Buffer.concat(chunks)
  if (buf.length !== e.usize) throw new Error(`${e.name} is incomplete in the zip`)
  return buf
}
