import { Muxer, ArrayBufferTarget } from 'mp4-muxer'
import { GIFEncoder, quantize, applyPalette } from 'gifenc'
import { avcCodecs, videoBitrate } from '../editor/showcase'

// Writes frames drawn on a canvas into a video file in memory: MP4 through the browser's own
// video encoder (WebCodecs: H.264 where the system has it, else VP9 or AV1 in the same MP4),
// or an animated GIF. Fully offline; nothing is sent anywhere.

export interface VideoWriter {
  /** What the file holds, for messages ("H.264", "GIF"). */
  readonly label: string
  add(frame: HTMLCanvasElement): Promise<void>
  finish(): Promise<Uint8Array>
  /** Drops the file (on cancel or an error). */
  close(): void
}

type Mp4Codec = 'avc' | 'vp9' | 'av1'

async function pickCodec(w: number, h: number, fps: number, bitrate: number): Promise<{ codec: string; mux: Mp4Codec; label: string } | null> {
  if (typeof VideoEncoder === 'undefined') return null
  const tries: { codec: string; mux: Mp4Codec; label: string }[] = [
    ...avcCodecs(w, h).map((codec) => ({ codec, mux: 'avc' as const, label: 'H.264' })),
    { codec: 'vp09.00.51.08', mux: 'vp9', label: 'VP9' },
    { codec: 'vp09.00.40.08', mux: 'vp9', label: 'VP9' },
    { codec: 'av01.0.12M.08', mux: 'av1', label: 'AV1' },
    { codec: 'av01.0.08M.08', mux: 'av1', label: 'AV1' }
  ]
  for (const t of tries) {
    try {
      const r = await VideoEncoder.isConfigSupported({ codec: t.codec, width: w, height: h, bitrate, framerate: fps, ...(t.mux === 'avc' ? { avc: { format: 'avc' as const } } : {}) })
      if (r.supported) return t
    } catch {
      /* next */
    }
  }
  return null
}

export async function createMp4Writer(w: number, h: number, fps: number): Promise<VideoWriter> {
  const bitrate = videoBitrate(w, h, fps)
  const pick = await pickCodec(w, h, fps, bitrate)
  if (!pick) throw new Error(`this computer has no video encoder for ${w} x ${h}. Try a smaller size or a GIF.`)
  const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: pick.mux, width: w, height: h, frameRate: fps }, fastStart: 'in-memory', firstTimestampBehavior: 'offset' })
  let failure: Error | null = null
  const encoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => (failure = e instanceof Error ? e : new Error(String(e)))
  })
  encoder.configure({ codec: pick.codec, width: w, height: h, bitrate, framerate: fps, latencyMode: 'quality', ...(pick.mux === 'avc' ? { avc: { format: 'avc' } } : {}) })
  let n = 0
  const frameUs = 1e6 / fps
  return {
    label: pick.label,
    async add(canvas) {
      if (failure) throw failure
      // Keep a few frames in flight: the encoder runs beside the renderer without piling up memory.
      while (encoder.encodeQueueSize > 4) await new Promise((r) => setTimeout(r, 4))
      const frame = new VideoFrame(canvas, { timestamp: Math.round(n * frameUs), duration: Math.round(frameUs) })
      // A key frame every two seconds, so players can seek.
      encoder.encode(frame, { keyFrame: n % (fps * 2) === 0 })
      frame.close()
      n++
    },
    async finish() {
      await encoder.flush()
      if (failure) throw failure
      encoder.close()
      muxer.finalize()
      return new Uint8Array(muxer.target.buffer)
    },
    close() {
      if (encoder.state !== 'closed') encoder.close()
    }
  }
}

export function createGifWriter(w: number, h: number, fps: number): VideoWriter {
  const gif = GIFEncoder()
  const delay = Math.round(1000 / fps)
  const scratch = document.createElement('canvas')
  scratch.width = w
  scratch.height = h
  const g = scratch.getContext('2d', { willReadFrequently: true })!
  g.imageSmoothingQuality = 'high'
  let first = true
  return {
    label: 'GIF',
    async add(canvas) {
      g.drawImage(canvas, 0, 0, w, h)
      const rgba = g.getImageData(0, 0, w, h).data
      // A palette per frame: paint colors stay true as the car turns into other light.
      const palette = quantize(rgba, 256, { format: 'rgb565' })
      const index = applyPalette(rgba, palette, 'rgb565')
      gif.writeFrame(index, w, h, { palette, delay, ...(first ? { repeat: 0 } : {}) })
      first = false
      // Let the window draw between frames.
      await new Promise((r) => setTimeout(r, 0))
    },
    async finish() {
      gif.finish()
      return gif.bytes()
    },
    close() {}
  }
}
