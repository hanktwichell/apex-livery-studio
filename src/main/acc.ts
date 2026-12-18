import { app } from 'electron'
import { promises as fsp, mkdirSync } from 'fs'
import { join, basename, extname } from 'path'
import { copyModel } from './accFiles'
import { ACC_CARS, accCar, accFolderName } from '../shared/accCars'
import type { AccLibraryCar } from '../shared/ipc'

// The app's ACC library: one folder per ACC car under Documents/Apex Livery Studio/ACC, holding
// the paint template and the 3D model the user imported for it. The app ships neither: ACC's
// templates and models are not published by Kunos for reuse, so they only come from the user.

const TEMPLATE_EXTS = new Set(['.psd', '.psb'])
const MODEL_EXTS = new Set(['.glb', '.gltf', '.obj', '.fbx'])

export function accRoot(): string {
  const dir = join(app.getPath('documents'), 'Apex Livery Studio', 'ACC')
  mkdirSync(dir, { recursive: true })
  return dir
}

function carFolder(modelType: number): string {
  const car = accCar(modelType)
  if (!car) throw new Error(`No ACC car with number ${modelType}.`)
  const dir = join(accRoot(), accFolderName(car))
  mkdirSync(dir, { recursive: true })
  return dir
}

async function filesIn(dir: string): Promise<string[]> {
  try {
    return (await fsp.readdir(dir, { withFileTypes: true })).filter((e) => e.isFile() && !e.name.startsWith('.')).map((e) => join(dir, e.name))
  } catch {
    return []
  }
}

/** Every ACC car, with the template and model imported for it, if any. */
export async function listAccLibrary(): Promise<AccLibraryCar[]> {
  const root = accRoot()
  const out: AccLibraryCar[] = []
  for (const car of ACC_CARS) {
    const folder = join(root, accFolderName(car))
    const templates = (await filesIn(folder)).filter((p) => TEMPLATE_EXTS.has(extname(p).toLowerCase()))
    const model = (await filesIn(join(folder, 'model'))).find((p) => MODEL_EXTS.has(extname(p).toLowerCase())) ?? null
    let template: AccLibraryCar['template'] = null
    if (templates.length) {
      const st = await fsp.stat(templates[0])
      template = { path: templates[0], name: basename(templates[0], extname(templates[0])), size: st.size, mtime: st.mtimeMs }
    }
    out.push({ ...car, folder, template, model })
  }
  return out
}

/** Copies a template into the car's folder, in place of the one imported before. */
export async function importAccTemplate(modelType: number, src: string): Promise<string> {
  const ext = extname(src).toLowerCase()
  if (!TEMPLATE_EXTS.has(ext)) throw new Error('ACC templates are imported as .psd files.')
  const dir = carFolder(modelType)
  const car = accCar(modelType)!
  for (const old of await filesIn(dir)) if (TEMPLATE_EXTS.has(extname(old).toLowerCase())) await fsp.rm(old, { force: true })
  const dest = join(dir, `${car.name} ${car.year} ACC template${ext}`)
  await fsp.copyFile(src, dest)
  return dest
}

/**
 * Copies a model, with the files it refers to, into the car's folder in place of the one imported
 * before. Returns the new path and the referenced files that were not found next to it.
 */
export async function importAccModel(modelType: number, src: string): Promise<{ path: string; missing: string[] }> {
  const ext = extname(src).toLowerCase()
  if (!MODEL_EXTS.has(ext)) throw new Error('ACC models are imported as .glb, .gltf, .obj or .fbx files.')
  const dir = join(carFolder(modelType), 'model')
  await fsp.rm(dir, { recursive: true, force: true })
  return copyModel(src, dir)
}

/** Removes an imported template or model (the app's copy only). */
export async function removeAccItem(modelType: number, what: 'template' | 'model'): Promise<void> {
  const dir = carFolder(modelType)
  if (what === 'model') return fsp.rm(join(dir, 'model'), { recursive: true, force: true })
  for (const f of await filesIn(dir)) if (TEMPLATE_EXTS.has(extname(f).toLowerCase())) await fsp.rm(f, { force: true })
}
