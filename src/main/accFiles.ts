import { promises as fsp, existsSync, mkdirSync } from 'fs'
import { join, basename, extname, dirname, resolve, relative, isAbsolute } from 'path'

// Copying a 3D model the user imports, with the files it refers to, into the app's ACC library.
// Kept apart from acc.ts (which needs Electron) so it can be tested with plain Node.

/** A relative file reference that stays inside the model's folder. */
export function safeRef(baseDir: string, ref: string): string | null {
  if (!ref || ref.startsWith('data:') || /^[a-z]+:\/\//i.test(ref)) return null
  let clean: string
  try {
    clean = decodeURIComponent(ref).replace(/^\.\//, '')
  } catch {
    return null
  }
  if (isAbsolute(clean)) return null
  const full = resolve(baseDir, clean)
  const rel = relative(baseDir, full)
  if (rel.startsWith('..') || isAbsolute(rel)) return null
  return rel
}

/** The files a model refers to (glTF buffers and images, OBJ materials and their textures). */
export async function modelRefs(src: string): Promise<string[]> {
  const ext = extname(src).toLowerCase()
  const dir = dirname(src)
  const refs: string[] = []
  if (ext === '.gltf') {
    const json = JSON.parse(await fsp.readFile(src, 'utf8')) as { buffers?: { uri?: string }[]; images?: { uri?: string }[] }
    for (const b of [...(json.buffers ?? []), ...(json.images ?? [])]) {
      const r = b.uri ? safeRef(dir, b.uri) : null
      if (r) refs.push(r)
    }
  } else if (ext === '.obj') {
    const text = await fsp.readFile(src, 'utf8')
    for (const m of text.matchAll(/^mtllib\s+(.+)$/gm)) {
      const r = safeRef(dir, m[1].trim())
      if (!r) continue
      refs.push(r)
      try {
        const mtl = await fsp.readFile(join(dir, r), 'utf8')
        for (const t of mtl.matchAll(/^\s*(?:map_\w+|bump|disp|decal|refl)\s+(?:-\S+\s+\S+\s+)*(.+)$/gim)) {
          const tr = safeRef(dirname(join(dir, r)), t[1].trim())
          if (tr) refs.push(relative(dir, join(dirname(join(dir, r)), tr)))
        }
      } catch {
        /* the loader reports a missing material */
      }
    }
  }
  return [...new Set(refs)]
}

/** Copies a model and the files it refers to into dir. Returns the new path and the files not found. */
export async function copyModel(src: string, dir: string): Promise<{ path: string; missing: string[] }> {
  mkdirSync(dir, { recursive: true })
  const dest = join(dir, basename(src))
  await fsp.copyFile(src, dest)
  const missing: string[] = []
  for (const r of await modelRefs(src)) {
    const from = join(dirname(src), r)
    const to = join(dir, r)
    if (!existsSync(from)) {
      missing.push(r)
      continue
    }
    mkdirSync(dirname(to), { recursive: true })
    await fsp.copyFile(from, to)
  }
  return { path: dest, missing }
}
