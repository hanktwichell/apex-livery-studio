// Apex Livery Studio Link: sends the active document's livery and region map to
// Apex Livery Studio over a local WebSocket, so its 3D view follows the edits.
// Message: [u32 little-endian header length][header JSON][RGBA pixels].
const { app, core, imaging } = require('photoshop')

let ws = null
let lastState = null
let busy = false
let frameId = 0

const $ = (id) => document.getElementById(id)
const status = (t) => ($('status').textContent = t)

function setConnected(on) {
  $('dot').className = on ? 'dot on' : 'dot'
  $('connect').textContent = on ? 'Disconnect' : 'Connect'
}

function connect() {
  if (ws) {
    ws.close()
    return
  }
  const port = parseInt($('port').value, 10) || 39797
  status('Connecting...')
  ws = new WebSocket(`ws://127.0.0.1:${port}`)
  ws.binaryType = 'arraybuffer'
  ws.onopen = () => {
    setConnected(true)
    ws.send(JSON.stringify({ type: 'hello', name: `Photoshop ${app.version}` }))
    status('Connected.')
    lastState = null
    sendNow()
  }
  ws.onclose = () => {
    ws = null
    setConnected(false)
    status('Disconnected.')
  }
  ws.onerror = () => status(`Couldn't reach Apex Livery Studio on port ${port}. Is it running?`)
}

function utf8(s) {
  const out = []
  for (const ch of unescape(encodeURIComponent(s))) out.push(ch.charCodeAt(0))
  return new Uint8Array(out)
}

const isRegion = (l) => /^regions?$/i.test(l.name.trim())
const isWire = (l) => /^(wire|uvw|uv\b|uv wire)/i.test(l.name.trim())
const isMask = (l) => /mask/i.test(l.name) && /(export|disable)/i.test(l.name)

async function grab(doc, size) {
  const res = await imaging.getPixels({
    documentID: doc.id,
    targetSize: { width: size, height: size },
    componentSize: 8,
    colorSpace: 'RGB'
  })
  const img = res.imageData
  const data = await img.getData({ chunky: true })
  const w = img.width
  const h = img.height
  const n = img.components
  const rgba = new Uint8Array(w * h * 4)
  for (let i = 0, j = 0; i < w * h; i++, j += n) {
    rgba[i * 4] = data[j]
    rgba[i * 4 + 1] = data[j + 1]
    rgba[i * 4 + 2] = data[j + 2]
    rgba[i * 4 + 3] = 255
  }
  img.dispose()
  return { w, h, rgba }
}

function send(kind, doc, frame) {
  const header = utf8(JSON.stringify({ kind, width: frame.w, height: frame.h, docName: doc.title.replace(/\.[^.]+$/, ''), frameId: ++frameId }))
  const buf = new Uint8Array(4 + header.length + frame.rgba.length)
  new DataView(buf.buffer).setUint32(0, header.length, true)
  buf.set(header, 4)
  buf.set(frame.rgba, 4 + header.length)
  ws.send(buf.buffer)
}

async function sendNow() {
  const doc = app.activeDocument
  if (!ws || ws.readyState !== 1 || !doc || busy) return
  busy = true
  const size = parseInt($('size').value, 10)
  const t0 = Date.now()
  try {
    await core.executeAsModal(
      async (ctx) => {
        // Hide the guide layers and the regions for the livery, then show only the
        // regions for the region map. The history is rolled back afterwards, so the
        // document is left exactly as it was.
        const sid = await ctx.hostControl.suspendHistory({ documentID: doc.id, name: 'Apex Livery Studio preview' })
        try {
          const top = doc.layers
          const regions = top.filter(isRegion)
          for (const l of top) if (isRegion(l) || isWire(l) || isMask(l)) l.visible = false
          send('livery', doc, await grab(doc, size))
          if (regions.length) {
            for (const l of top) l.visible = false
            regions[0].visible = true
            send('region', doc, await grab(doc, size))
          }
        } finally {
          await ctx.hostControl.resumeHistory(sid, false)
        }
      },
      { commandName: 'Apex Livery Studio preview' }
    )
    status(`Sent ${doc.title} at ${new Date().toLocaleTimeString()} (${Date.now() - t0} ms).`)
  } catch (err) {
    status(`Send failed: ${err.message || err}`)
  } finally {
    busy = false
  }
}

// Auto mode: send whenever the document's history state changes.
setInterval(() => {
  if (!$('auto').checked || !ws || busy) return
  const doc = app.activeDocument
  if (!doc) return
  let key
  try {
    key = `${doc.id}:${doc.activeHistoryState.id}`
  } catch {
    return
  }
  if (key !== lastState) {
    lastState = key
    sendNow()
  }
}, 1200)

$('connect').addEventListener('click', connect)
$('send').addEventListener('click', () => {
  lastState = null
  sendNow()
})
