// Texture sharpness on the car: how many of the file's pixels cover each centimeter of the
// body. A template gives some panels more pixels than others (the roof and hood usually get
// fewer than the sides), so the same logo looks crisp on a door and soft on a bumper. A logo
// picture smaller than the space it fills on the car is soft wherever it goes.
//
// No three.js or DOM here, so it runs in the Node tests. Lengths are in the model's own units;
// cmPerUnit turns them into centimeters.

/**
 * Centimeters in one model unit, from the car's longest side: glTF cars are in meters, FBX and
 * OBJ exports are often in centimeters or millimeters. Null when the size fits none of them.
 */
export function cmPerUnitForLength(len: number): number | null {
  if (len >= 2.5 && len <= 8) return 100
  if (len >= 250 && len <= 800) return 1
  if (len >= 2500 && len <= 8000) return 0.1
  return null
}

/**
 * The most and fewest file pixels per model unit across one triangle, in any direction on its
 * surface. `p` holds the three corners (x, y, z), `t` the three texture positions in file
 * pixels (x, y). The fewest is what a logo is limited by: a texture stretched one way is soft
 * that way. Null for a triangle with no area on the car or in the texture.
 */
export function triangleDensity(p: ArrayLike<number>, t: ArrayLike<number>): { min: number; max: number } | null {
  const e1x = p[3] - p[0], e1y = p[4] - p[1], e1z = p[5] - p[2]
  const e2x = p[6] - p[0], e2y = p[7] - p[1], e2z = p[8] - p[2]
  const l1 = Math.hypot(e1x, e1y, e1z)
  if (!(l1 > 0)) return null
  // A flat frame in the triangle's plane: x along the first edge.
  const ux = e1x / l1, uy = e1y / l1, uz = e1z / l1
  const a = e2x * ux + e2y * uy + e2z * uz
  const b = Math.hypot(e2x - a * ux, e2y - a * uy, e2z - a * uz)
  if (!(b > l1 * 1e-9)) return null
  // Texture edges.
  const t1x = t[2] - t[0], t1y = t[3] - t[1]
  const t2x = t[4] - t[0], t2y = t[5] - t[1]
  // M maps the flat frame to texture pixels: M * [l1 a; 0 b] = [t1 t2].
  const m00 = t1x / l1
  const m10 = t1y / l1
  const m01 = (t2x - m00 * a) / b
  const m11 = (t2y - m10 * a) / b
  return singularValues(m00, m01, m10, m11)
}

/** Largest and smallest singular values of the 2x2 matrix [a b; c d]. */
export function singularValues(a: number, b: number, c: number, d: number): { min: number; max: number } | null {
  const s = a * a + b * b + c * c + d * d
  const det = Math.abs(a * d - b * c)
  if (!(det > 0)) return null
  const root = Math.sqrt(Math.max(0, s * s - 4 * det * det))
  const max = Math.sqrt((s + root) / 2)
  return { min: det / max, max }
}

export interface DensityField {
  /** Cells across and down the file. */
  cols: number
  rows: number
  /** File pixels per centimeter in each cell (the fewest, where triangles overlap); 0 where nothing maps. */
  cells: Float32Array
  /** File width and height in pixels. */
  width: number
  height: number
  /** Per centimeter on the car, weighted by area on the car. */
  median: number
  low: number
  high: number
}

export interface DensityTriangles {
  /** Model-space corners, nine numbers per triangle. */
  pos: Float32Array
  /** File-pixel texture positions, six numbers per triangle. */
  uv: Float32Array
}

/**
 * The density across the file: each triangle's fewest pixels per centimeter, drawn into a grid
 * over the file, and the car's median weighted by area (so many small triangles in a grille
 * don't outweigh a door).
 */
export function densityField(tris: DensityTriangles, width: number, height: number, cmPerUnit: number, maxCells = 256): DensityField {
  const n = Math.floor(tris.uv.length / 6)
  const scale = maxCells / Math.max(width, height)
  const cols = Math.max(1, Math.round(width * scale))
  const rows = Math.max(1, Math.round(height * scale))
  const cells = new Float32Array(cols * rows)
  const sx = cols / width
  const sy = rows / height
  const samples: { d: number; w: number }[] = []
  const p = new Float64Array(9)
  const t = new Float64Array(6)
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 9; k++) p[k] = tris.pos[i * 9 + k]
    for (let k = 0; k < 6; k++) t[k] = tris.uv[i * 6 + k]
    const dens = triangleDensity(p, t)
    if (!dens) continue
    const d = dens.min / cmPerUnit
    const e1x = p[3] - p[0], e1y = p[4] - p[1], e1z = p[5] - p[2]
    const e2x = p[6] - p[0], e2y = p[7] - p[1], e2z = p[8] - p[2]
    const area = Math.hypot(e1y * e2z - e1z * e2y, e1z * e2x - e1x * e2z, e1x * e2y - e1y * e2x) / 2
    samples.push({ d, w: area })
    fillTriangle(cells, cols, rows, t[0] * sx, t[1] * sy, t[2] * sx, t[3] * sy, t[4] * sx, t[5] * sy, d)
  }
  samples.sort((a, b) => a.d - b.d)
  let total = 0
  for (const s of samples) total += s.w
  const at = (q: number): number => {
    if (!samples.length) return 0
    let acc = 0
    for (const s of samples) {
      acc += s.w
      if (acc >= q * total) return s.d
    }
    return samples[samples.length - 1].d
  }
  return { cols, rows, cells, width, height, median: at(0.5), low: at(0.1), high: at(0.9) }
}

/** Writes v into every cell whose center is inside the triangle (keeping the smaller value), or the cell under a triangle too small to hold a center. */
function fillTriangle(cells: Float32Array, cols: number, rows: number, ax: number, ay: number, bx: number, by: number, cx: number, cy: number, v: number): void {
  const put = (x: number, y: number): void => {
    if (x < 0 || y < 0 || x >= cols || y >= rows) return
    const i = y * cols + x
    if (cells[i] === 0 || v < cells[i]) cells[i] = v
  }
  const x0 = Math.max(0, Math.floor(Math.min(ax, bx, cx)))
  const x1 = Math.min(cols - 1, Math.ceil(Math.max(ax, bx, cx)))
  const y0 = Math.max(0, Math.floor(Math.min(ay, by, cy)))
  const y1 = Math.min(rows - 1, Math.ceil(Math.max(ay, by, cy)))
  const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
  let any = false
  if (area !== 0) {
    for (let y = y0; y <= y1; y++) {
      const py = y + 0.5
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5
        const w0 = ((bx - px) * (cy - py) - (by - py) * (cx - px)) / area
        const w1 = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) / area
        const w2 = 1 - w0 - w1
        if (w0 >= 0 && w1 >= 0 && w2 >= 0) {
          put(x, y)
          any = true
        }
      }
    }
  }
  if (!any) put(Math.floor((ax + bx + cx) / 3), Math.floor((ay + by + cy) / 3))
}

/**
 * The density under a box of the file (file pixels): the lowest of the cells it covers that
 * have any, or 0 when no part of the car maps there.
 */
export function densityIn(f: DensityField, x: number, y: number, w: number, h: number): number {
  const sx = f.cols / f.width
  const sy = f.rows / f.height
  const c0 = Math.max(0, Math.floor(x * sx))
  const c1 = Math.min(f.cols - 1, Math.floor((x + Math.max(w, 1) - 1e-6) * sx))
  const r0 = Math.max(0, Math.floor(y * sy))
  const r1 = Math.min(f.rows - 1, Math.floor((y + Math.max(h, 1) - 1e-6) * sy))
  const vals: number[] = []
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
    const v = f.cells[r * f.cols + c]
    if (v > 0) vals.push(v)
  }
  if (!vals.length) return 0
  // A low tenth rather than the very lowest: one sliver of a tight crease shouldn't decide.
  vals.sort((a, b) => a - b)
  return vals[Math.floor((vals.length - 1) * 0.1)]
}

export interface LogoSharpness {
  /** Pixels per centimeter the logo itself brings to the car. */
  logo: number
  /** Pixels per centimeter the template has where the logo sits. */
  template: number
  /** What shows on the car: the lower of the two. */
  shown: number
  /** How much the picture is blown up past its own pixels (1 or less is fine). */
  upscale: number
  /** The picture width (its own pixels) that would be as sharp as the template there. */
  neededWidth: number
}

/**
 * How sharp a picture logo comes out on the car. `scale` is file pixels per picture pixel for
 * a flat logo; `wrapWidth` the width of a wrapped logo in model units, or `logoPerCm` its own
 * pixels per centimeter when already known.
 */
export function logoSharpness(o: { width: number; scale?: number; wrapWidth?: number; logoPerCm?: number; cmPerUnit: number; template: number }): LogoSharpness | null {
  if (!(o.template > 0) || !(o.width > 0)) return null
  let logo: number
  if (o.logoPerCm && o.logoPerCm > 0) logo = o.logoPerCm
  else if (o.wrapWidth && o.wrapWidth > 0) logo = o.width / (o.wrapWidth * o.cmPerUnit)
  else if (o.scale && o.scale > 0) logo = o.template / o.scale
  else return null
  const shown = Math.min(logo, o.template)
  return { logo, template: o.template, shown, upscale: o.template / logo, neededWidth: Math.ceil(o.width * (o.template / logo)) }
}

/**
 * The heat colors by sharpness against the car's median: red is well under it, yellow a bit
 * under, green about the car's usual, blue well over. Shared by the shader and the legend.
 */
export const SHARPNESS_STOPS: { ratio: number; rgb: [number, number, number] }[] = [
  { ratio: 0.35, rgb: [214, 39, 40] },
  { ratio: 0.55, rgb: [245, 124, 32] },
  { ratio: 0.8, rgb: [240, 208, 48] },
  { ratio: 1.0, rgb: [92, 190, 80] },
  { ratio: 1.6, rgb: [40, 170, 170] },
  { ratio: 2.5, rgb: [52, 110, 220] }
]

/** The heat color (0-255) for a density this many times the car's median. */
export function sharpnessColor(ratio: number): [number, number, number] {
  const s = SHARPNESS_STOPS
  if (!(ratio > s[0].ratio)) return [...s[0].rgb]
  for (let i = 1; i < s.length; i++) {
    if (ratio <= s[i].ratio) {
      const t = Math.log(ratio / s[i - 1].ratio) / Math.log(s[i].ratio / s[i - 1].ratio)
      return s[i].rgb.map((v, k) => Math.round(s[i - 1].rgb[k] + (v - s[i - 1].rgb[k]) * t)) as [number, number, number]
    }
  }
  return [...s[s.length - 1].rgb]
}

/** The same ramp in GLSL: vec3 sharpRamp(float ratio), linear colors. */
export function sharpnessRampGlsl(): string {
  const s = SHARPNESS_STOPS
  const lin = (c: number): string => Math.pow(c / 255, 2.2).toFixed(4)
  const col = (i: number): string => `vec3(${s[i].rgb.map(lin).join(', ')})`
  let body = `  float lr = log(max(ratio, 1e-4));\n  if (lr <= ${Math.log(s[0].ratio).toFixed(5)}) return ${col(0)};\n`
  for (let i = 1; i < s.length; i++) {
    const a = Math.log(s[i - 1].ratio)
    const b = Math.log(s[i].ratio)
    body += `  if (lr <= ${b.toFixed(5)}) return mix(${col(i - 1)}, ${col(i)}, (lr - ${a.toFixed(5)}) / ${(b - a).toFixed(5)});\n`
  }
  body += `  return ${col(s.length - 1)};\n`
  return `vec3 sharpRamp(float ratio) {\n${body}}\n`
}

/**
 * The logo map's two channels for a picture logo, 0-255. Red: share of the template's pixels
 * a flat logo keeps (255 when it has enough of its own). Green: a wrapped logo's own pixels per
 * centimeter, on a log scale from 1/4 to 64 (255 when it has no limit).
 */
export function logoCapBytes(o: { scale?: number; logoPerCm?: number }): [number, number] {
  const r = o.scale && o.scale > 1 ? Math.max(1, Math.round(255 / o.scale)) : 255
  let g = 255
  if (o.logoPerCm && o.logoPerCm > 0) g = Math.max(0, Math.min(254, Math.round(((Math.log2(o.logoPerCm) + 2) / 8) * 255)))
  return [r, g]
}

/** Inverse of the green channel (as the shader reads it). */
export function logoCapPerCm(g: number): number {
  return g >= 255 ? Infinity : Math.pow(2, (g / 255) * 8 - 2)
}
