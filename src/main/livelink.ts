import { WebSocketServer, WebSocket, RawData } from 'ws'
import type { LiveLinkFrameHeader, LiveLinkStatus } from '../shared/ipc'

interface Handlers {
  onFrame: (header: LiveLinkFrameHeader, pixels: Uint8Array) => void
  onStatus: (status: LiveLinkStatus) => void
}

/**
 * Local WebSocket server the Photoshop plugin connects to. It only listens on 127.0.0.1.
 * Binary messages: [u32 little-endian header length][header JSON][RGBA pixels].
 * Text messages: JSON, e.g. {"type":"hello","name":"Photoshop 26.0"}.
 */
export class LiveLinkServer {
  private wss: WebSocketServer | null = null
  private clientNames = new Map<WebSocket, string>()
  private lastName: string | null = null
  private error: string | undefined

  constructor(
    private port: number,
    private handlers: Handlers
  ) {}

  start(): void {
    try {
      this.wss = new WebSocketServer({ host: '127.0.0.1', port: this.port, maxPayload: 512 * 1024 * 1024 })
    } catch (err) {
      this.error = String(err)
      this.emit()
      return
    }
    this.wss.on('error', (err) => {
      this.error = String(err)
      this.emit()
    })
    this.wss.on('listening', () => this.emit())
    this.wss.on('connection', (ws) => {
      this.clientNames.set(ws, 'Photoshop')
      this.emit()
      ws.on('message', (data: RawData, isBinary: boolean) => this.onMessage(ws, data, isBinary))
      ws.on('close', () => {
        this.clientNames.delete(ws)
        this.emit()
      })
      ws.send(JSON.stringify({ type: 'welcome', app: 'Apex Livery Studio' }))
    })
  }

  private onMessage(ws: WebSocket, data: RawData, isBinary: boolean): void {
    const buf = Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data as Buffer)
    if (!isBinary) {
      try {
        const msg = JSON.parse(buf.toString('utf8'))
        if (msg.type === 'hello' && typeof msg.name === 'string') {
          this.clientNames.set(ws, msg.name)
          this.lastName = msg.name
          this.emit()
        }
      } catch {
        /* ignore malformed text */
      }
      return
    }
    if (buf.length < 4) return
    const headerLen = buf.readUInt32LE(0)
    if (headerLen <= 0 || 4 + headerLen > buf.length) return
    let header: LiveLinkFrameHeader
    try {
      header = JSON.parse(buf.subarray(4, 4 + headerLen).toString('utf8'))
    } catch {
      return
    }
    const pixels = buf.subarray(4 + headerLen)
    if (pixels.length !== header.width * header.height * 4) return
    this.handlers.onFrame(header, new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength))
  }

  broadcast(msg: unknown): void {
    const text = JSON.stringify(msg)
    for (const ws of this.clientNames.keys()) if (ws.readyState === WebSocket.OPEN) ws.send(text)
  }

  status(): LiveLinkStatus {
    return {
      listening: !!this.wss && !this.error,
      port: this.port,
      clients: this.clientNames.size,
      lastClientName: this.lastName,
      error: this.error
    }
  }

  private emit(): void {
    this.handlers.onStatus(this.status())
  }

  stop(): void {
    for (const ws of this.clientNames.keys()) ws.close()
    this.wss?.close()
    this.wss = null
  }
}
