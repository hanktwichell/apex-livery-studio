import { createCanvas } from '../doc/document'

// Paint bucket: the area around a point whose colour is within the tolerance, as an alpha mask.

export function floodMask(img: ImageData, sx: number, sy: number, tolerance: number, contiguous: boolean): HTMLCanvasElement {
  const { width: w, height: h, data } = img
  const out = new ImageData(w, h)
  const od = out.data
  sx = Math.floor(sx)
  sy = Math.floor(sy)
  const canvas = createCanvas(w, h)
  if (sx < 0 || sy < 0 || sx >= w || sy >= h) return canvas
  const i0 = (sy * w + sx) * 4
  const r0 = data[i0]
  const g0 = data[i0 + 1]
  const b0 = data[i0 + 2]
  const a0 = data[i0 + 3]
  const tol = tolerance
  const match = (i: number): boolean =>
    Math.abs(data[i] - r0) <= tol && Math.abs(data[i + 1] - g0) <= tol && Math.abs(data[i + 2] - b0) <= tol && Math.abs(data[i + 3] - a0) <= tol

  if (!contiguous) {
    for (let i = 0; i < w * h * 4; i += 4) {
      if (match(i)) {
        od[i] = od[i + 1] = od[i + 2] = 255
        od[i + 3] = 255
      }
    }
  } else {
    const seen = new Uint8Array(w * h)
    const stack: number[] = [sx, sy]
    while (stack.length) {
      const y = stack.pop()!
      let x = stack.pop()!
      let p = y * w + x
      while (x >= 0 && !seen[p] && match(p * 4)) {
        x--
        p--
      }
      x++
      p++
      let up = false
      let down = false
      while (x < w && !seen[p] && match(p * 4)) {
        seen[p] = 1
        const o = p * 4
        od[o] = od[o + 1] = od[o + 2] = 255
        od[o + 3] = 255
        if (y > 0) {
          const q = p - w
          const ok = !seen[q] && match(q * 4)
          if (ok && !up) {
            stack.push(x, y - 1)
            up = true
          } else if (!ok) up = false
        }
        if (y < h - 1) {
          const q = p + w
          const ok = !seen[q] && match(q * 4)
          if (ok && !down) {
            stack.push(x, y + 1)
            down = true
          } else if (!ok) down = false
        }
        x++
        p++
      }
    }
  }
  canvas.getContext('2d')!.putImageData(out, 0, 0)
  return canvas
}
