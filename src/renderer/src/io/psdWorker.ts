/// <reference lib="webworker" />
// Parses a PSD off the UI thread. Layer pixels come back as ImageBitmaps (transferred, no copy).
import { readPsd, initializeCanvas, type Layer as PsdLayer, type Psd } from 'ag-psd'

initializeCanvas(
  (w, h) => new OffscreenCanvas(w, h) as unknown as HTMLCanvasElement,
  (w, h) => new ImageData(w, h)
)

export interface WorkerLayerPixels {
  bitmap: number
  /** Set when every pixel is the same opaque colour and the layer covers the document. */
  uniform?: { r: number; g: number; b: number }
}

interface ParseRequest {
  buffer: ArrayBuffer
}

const ctx = self as unknown as DedicatedWorkerGlobalScope

ctx.onmessage = async (e: MessageEvent<ParseRequest>) => {
  try {
    const psd = readPsd(e.data.buffer, {
      useImageData: true,
      skipThumbnail: true,
      skipCompositeImageData: true,
      skipLinkedFilesData: false,
      logMissingFeatures: true,
      totalMemoryLimit: undefined
    })
    const bitmaps: ImageBitmap[] = []
    const jobs: Promise<void>[] = []

    const visit = (layers: PsdLayer[] | undefined): void => {
      if (!layers) return
      for (const layer of layers) {
        if (layer.children) visit(layer.children)
        const img = layer.imageData
        if (img && img.width > 0 && img.height > 0) {
          const data = img.data as Uint8ClampedArray
          const info: WorkerLayerPixels = { bitmap: -1 }
          const coversDoc =
            (layer.left ?? 0) <= 0 &&
            (layer.top ?? 0) <= 0 &&
            (layer.right ?? 0) >= psd.width &&
            (layer.bottom ?? 0) >= psd.height
          if (coversDoc) {
            const u = uniformColor(data)
            if (u) info.uniform = u
          }
          if (!info.uniform) {
            const idx = bitmaps.length
            bitmaps.push(null as unknown as ImageBitmap)
            info.bitmap = idx
            const imageData = new ImageData(new Uint8ClampedArray(data.buffer as ArrayBuffer, data.byteOffset, data.length), img.width, img.height)
            jobs.push(
              createImageBitmap(imageData).then((b) => {
                bitmaps[idx] = b
              })
            )
          }
          ;(layer as unknown as Record<string, unknown>).__pixels = info
          delete layer.imageData
        }
        const mask = layer.mask
        if (mask && mask.imageData && mask.imageData.width > 0 && mask.imageData.height > 0) {
          const src = mask.imageData.data
          const n = mask.imageData.width * mask.imageData.height
          // Masks arrive as grey RGB; the compositor wants the value in alpha.
          const alpha = new Uint8ClampedArray(n * 4)
          const stride = src.length / n
          for (let i = 0; i < n; i++) alpha[i * 4 + 3] = src[i * stride]
          const idx = bitmaps.length
          bitmaps.push(null as unknown as ImageBitmap)
          jobs.push(
            createImageBitmap(new ImageData(alpha, mask.imageData.width, mask.imageData.height)).then((b) => {
              bitmaps[idx] = b
            })
          )
          ;(mask as unknown as Record<string, unknown>).__bitmap = idx
          delete mask.imageData
        }
        if (layer.realMask) {
          delete layer.realMask.imageData
          delete layer.realMask.canvas
        }
        delete layer.canvas
        if (layer.mask) delete layer.mask.canvas
      }
    }
    visit(psd.children)
    await Promise.all(jobs)

    // Pattern data (Pattern Overlay effects) as RGBA bitmaps.
    const patterns: { id: string; name: string; bitmap: number }[] = []
    for (const p of (psd as Psd & { patterns?: { id: string; name: string; bounds: { w: number; h: number }; data: Uint8Array }[] }).patterns ?? []) {
      try {
        const b = await createImageBitmap(new ImageData(new Uint8ClampedArray(p.data), p.bounds.w, p.bounds.h))
        patterns.push({ id: p.id, name: p.name, bitmap: bitmaps.length })
        bitmaps.push(b)
      } catch {
        /* skip a pattern we can't decode */
      }
    }

    ctx.postMessage({ ok: true, psd, bitmaps, patterns }, bitmaps)
  } catch (err) {
    ctx.postMessage({ ok: false, error: err instanceof Error ? err.message : String(err) })
  }
}

function uniformColor(data: Uint8ClampedArray): { r: number; g: number; b: number } | null {
  const r = data[0]
  const g = data[1]
  const b = data[2]
  if (data[3] !== 255) return null
  // Sample first, then confirm on every pixel.
  const n = data.length / 4
  const step = Math.max(1, Math.floor(n / 4096))
  for (let i = 0; i < n; i += step) {
    const o = i * 4
    if (data[o] !== r || data[o + 1] !== g || data[o + 2] !== b || data[o + 3] !== 255) return null
  }
  const u32 = data.byteOffset % 4 === 0 ? new Uint32Array(data.buffer, data.byteOffset, n) : new Uint32Array(data.slice().buffer)
  const ref = u32[0]
  for (let i = 0; i < n; i++) if (u32[i] !== ref) return null
  return { r, g, b }
}
