import * as THREE from 'three'

// A procedural Le Mans prototype with a hand-laid UV layout, used to try the whole
// workflow before a real LMU car model is loaded. Livery parts carry userData.role = 'livery'.
// UVs follow OpenGL (v up): the livery texture uses flipY = true.

const TEX = 4096
const L = 4.7 // body length (m)
const PX = 720 // texture pixels per metre on the main islands

function uvOf(px: number, py: number): [number, number] {
  return [px / TEX, 1 - py / TEX]
}

function smooth(t: number): number {
  t = Math.min(1, Math.max(0, t))
  return t * t * (3 - 2 * t)
}

function gauss(x: number, s: number): number {
  return Math.exp(-(x * x) / (s * s))
}

/** Interpolates a profile table with smoothstep between points. */
function profile(table: [number, number][], s: number): number {
  if (s <= table[0][0]) return table[0][1]
  for (let i = 0; i < table.length - 1; i++) {
    const [s0, v0] = table[i]
    const [s1, v1] = table[i + 1]
    if (s <= s1) return v0 + (v1 - v0) * smooth((s - s0) / (s1 - s0))
  }
  return table[table.length - 1][1]
}

const SIDE_PROFILE: [number, number][] = [
  [0.0, 0.66],
  [0.06, 0.8],
  [0.3, 0.82],
  [0.44, 0.8],
  [0.62, 0.72],
  [0.8, 0.64],
  [0.93, 0.5],
  [1.0, 0.36]
]

const FRONT_AXLE = 0.79
const REAR_AXLE = 0.21
const WHEEL_R = 0.355
const ARCH_R = 0.41
const FLOOR_Y = 0.1

export function xOf(s: number): number {
  return -L / 2 + s * L
}

export function halfWidth(s: number): number {
  const nose = 1 - 0.38 * Math.pow(Math.max(0, (s - 0.86) / 0.14), 2)
  const tail = 1 - 0.12 * Math.pow(Math.max(0, (0.05 - s) / 0.05), 2)
  return 0.99 * nose * tail
}

/** Height of the top surface at length fraction s (0 tail, 1 nose) and lateral fraction w (-1..1). */
export function topHeight(s: number, w: number): number {
  const aw = Math.abs(w)
  const base = profile(SIDE_PROFILE, s)
  const shoulder = 1 - Math.pow(aw, 5) * 0.22
  let h = base * shoulder
  // Fenders over the wheels.
  h += 0.15 * gauss(s - FRONT_AXLE, 0.12) * gauss(aw - 0.8, 0.32)
  h += 0.09 * gauss(s - REAR_AXLE, 0.14) * gauss(aw - 0.8, 0.34)
  // Low channel between the front fenders.
  h -= 0.13 * smooth((s - 0.62) / 0.12) * gauss(aw, 0.42)
  // Cockpit canopy.
  const ds = s - 0.5
  const sig = ds > 0 ? 0.135 : 0.1
  h += 0.42 * Math.exp(-Math.pow(ds / sig, 2)) * Math.exp(-Math.pow(w / 0.37, 4))
  // Engine cover spine.
  h += 0.05 * smooth((0.42 - s) / 0.2) * gauss(aw, 0.25) * smooth(s / 0.1)
  return h
}

function archBottom(s: number): number {
  const x = xOf(s)
  let y = FLOOR_Y
  for (const axle of [FRONT_AXLE, REAR_AXLE]) {
    const dx = x - xOf(axle)
    if (Math.abs(dx) < ARCH_R) y = Math.max(y, WHEEL_R + Math.sqrt(ARCH_R * ARCH_R - dx * dx) * 0.98)
  }
  return y
}

interface Built {
  positions: number[]
  uvs: number[]
  indices: number[]
}

function geometryFrom(b: Built): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.positions, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uvs, 2))
  g.setIndex(b.indices)
  g.computeVertexNormals()
  return g
}

function grid(nu: number, nv: number, fn: (i: number, j: number) => { p: [number, number, number]; uv: [number, number] }, flip = false): Built {
  const b: Built = { positions: [], uvs: [], indices: [] }
  for (let j = 0; j <= nv; j++)
    for (let i = 0; i <= nu; i++) {
      const { p, uv } = fn(i, j)
      b.positions.push(...p)
      b.uvs.push(...uv)
    }
  const row = nu + 1
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++) {
      const a = j * row + i
      const bb = a + 1
      const c = a + row
      const d = c + 1
      if (flip) b.indices.push(a, bb, c, bb, d, c)
      else b.indices.push(a, c, bb, bb, c, d)
    }
  return b
}

const NS = 180
const NW = 72
const TOP_Z = 0.955 // the top surface ends slightly inboard of the widest point of the sides

/** Arc length across each top-surface row, used to lay the top island out without stretching. */
function topArc(): { arcs: number[][]; maxHalf: number } {
  const arcs: number[][] = []
  let maxHalf = 0
  for (let i = 0; i <= NS; i++) {
    const s = i / NS
    const row: number[] = [0]
    let prev: [number, number] | null = null
    let acc = 0
    for (let j = 0; j <= NW; j++) {
      const w = -1 + (2 * j) / NW
      const p: [number, number] = [w * halfWidth(s) * TOP_Z, topHeight(s, w)]
      if (prev) {
        acc += Math.hypot(p[0] - prev[0], p[1] - prev[1])
        row.push(acc)
      }
      prev = p
    }
    const mid = row[NW / 2]
    const centred = row.map((a) => a - mid)
    arcs.push(centred)
    maxHalf = Math.max(maxHalf, -centred[0], centred[NW])
  }
  return { arcs, maxHalf }
}

// Texture layout (image pixels, y down):
//   right side      x 356-3740, y  60-700
//   nose / tail     y 720-1170
//   top             x 356-3740, centred on y 2048
//   wing            y 2960-3200
//   left side       x 356-3740, y 3290-3990
const X0 = 356
const TOP_CY = 2048

function sToPx(s: number): number {
  return X0 + s * L * PX
}

export interface DemoCar {
  group: THREE.Group
  /** Islands to label in the generated template. */
  islands: { name: string; x: number; y: number; w: number; h: number }[]
}

export function buildDemoCar(): DemoCar {
  const group = new THREE.Group()
  group.name = 'LMU Paint Booth Demo Prototype'
  const islands: DemoCar['islands'] = []

  const placeholder = new THREE.MeshStandardMaterial({ color: 0xdddddd })
  const addLivery = (name: string, b: Built): THREE.Mesh => {
    const m = new THREE.Mesh(geometryFrom(b), placeholder)
    m.name = name
    m.userData.role = 'livery'
    m.castShadow = true
    m.receiveShadow = true
    group.add(m)
    return m
  }

  // Top surface.
  const { arcs } = topArc()
  const top = grid(NS, NW, (i, j) => {
    const s = i / NS
    const w = -1 + (2 * j) / NW
    const p: [number, number, number] = [xOf(s), topHeight(s, w), w * halfWidth(s) * TOP_Z]
    const py = TOP_CY - arcs[i][j] * PX
    return { p, uv: uvOf(sToPx(s), py) }
  })
  addLivery('Body top', top)
  let minArc = 0
  let maxArc = 0
  for (const r of arcs) {
    minArc = Math.min(minArc, r[0])
    maxArc = Math.max(maxArc, r[NW])
  }
  islands.push({ name: 'TOP (nose right)', x: X0, y: TOP_CY - maxArc * PX, w: L * PX, h: (maxArc - minArc) * PX })

  // Side walls. Left side (z < 0) is mirrored so text reads correctly from outside.
  const NH = 14
  for (const side of [-1, 1]) {
    const wall = grid(
      NS,
      NH,
      (i, j) => {
        const s = i / NS
        const edge = topHeight(s, side)
        const bottom = Math.min(archBottom(s), edge - 0.02)
        const t = j / NH
        const y = bottom + (edge - bottom) * t
        // Widest a third of the way up, tucked in towards the top edge.
        const bulge = t >= 0.3 ? 1 - (1 - TOP_Z) * Math.pow((t - 0.3) / 0.7, 2) : 1 - 0.015 * Math.pow((0.3 - t) / 0.3, 2)
        const z = side * halfWidth(s) * bulge
        const px = side < 0 ? X0 + (1 - s) * L * PX : sToPx(s)
        const py = side < 0 ? 3990 - y * PX : 760 - y * PX
        return { p: [xOf(s), y, z], uv: uvOf(px, py) }
      },
      side > 0
    )
    addLivery(side < 0 ? 'Body left side' : 'Body right side', wall)
  }
  islands.push({ name: 'LEFT SIDE (nose left)', x: X0, y: 3990 - 0.95 * PX, w: L * PX, h: 0.95 * PX - FLOOR_Y * PX })
  islands.push({ name: 'RIGHT SIDE (nose right)', x: X0, y: 760 - 0.95 * PX, w: L * PX, h: 0.95 * PX - FLOOR_Y * PX })

  // Nose and tail faces.
  for (const [s, name, x0] of [
    [1, 'Nose', 300],
    [0, 'Tail', 2000]
  ] as const) {
    const NF = 6
    const face = grid(
      NW,
      NF,
      (j, k) => {
        const w = -1 + (2 * j) / NW
        const hw = halfWidth(s)
        const z = w * hw * TOP_Z
        const yTop = topHeight(s, w)
        const y = FLOOR_Y + (yTop - FLOOR_Y) * (k / NF)
        const px = x0 + (s === 1 ? (z + 1) : (1 - z)) * PX
        const py = 1170 - (y - FLOOR_Y) * PX
        return { p: [xOf(s) + (s === 1 ? 0.0 : 0), y, z], uv: uvOf(px, py) }
      },
      s === 0
    )
    addLivery(name, face)
    islands.push({ name: name.toUpperCase(), x: x0, y: 1170 - 0.75 * PX, w: 2 * PX, h: 0.75 * PX })
  }

  // Rear wing: main plane, end plates, pylons.
  const wing = boxIsland([-2.48, 1.0, -0.93], [-2.16, 1.035, 0.93], 300, 2960, PX * 0.72)
  addLivery('Rear wing', wing.built)
  islands.push({ name: 'WING', x: 300, y: 2960, w: wing.w, h: wing.h })
  for (const side of [-1, 1]) {
    const plate = boxIsland(
      [-2.55, 0.62, side * 0.955 - 0.012],
      [-2.08, 1.12, side * 0.955 + 0.012],
      side < 0 ? 3480 : 3780,
      770,
      560,
      'zy'
    )
    addLivery(side < 0 ? 'Wing end plate left' : 'Wing end plate right', plate.built)
  }
  islands.push({ name: 'END PLATES', x: 3480, y: 770, w: 560, h: 300 })
  for (const side of [-1, 1]) {
    const pylon = boxIsland([-2.36, 0.76, side * 0.26 - 0.012], [-2.2, 1.0, side * 0.26 + 0.012], 3300, 2960, 600, 'zy')
    addLivery('Wing pylon', pylon.built)
  }

  // Mirrors on short stalks, standing on the front fenders.
  for (const side of [-1, 1]) {
    const sm = (0.69 + L / 2) / L
    const zc = side * halfWidth(sm) * 0.86
    const base = topHeight(sm, (side * 0.86) / TOP_Z)
    const mirror = boxIsland([0.62, base + 0.1, zc - 0.09], [0.76, base + 0.19, zc + 0.09], 3600, 2960, 700)
    addLivery('Mirror', mirror.built)
    const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.14, 0.05), new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.6 }))
    stalk.position.set(0.69, base + 0.05, zc)
    stalk.userData.role = 'black'
    group.add(stalk)
  }

  // Floor and inner wheel wells (dark, not part of the livery).
  const floorBuilt = grid(NS / 4, 8, (i, j) => {
    const s = i / (NS / 4)
    const w = -1 + (2 * j) / 8
    return { p: [xOf(s), FLOOR_Y, w * halfWidth(s) * 0.99], uv: [0, 0] }
  }, true)
  const floor = new THREE.Mesh(geometryFrom(floorBuilt), new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.8, side: THREE.DoubleSide }))
  floor.userData.role = 'black'
  group.add(floor)

  // Glass: windscreen and side windows follow the canopy, lifted off it slightly.
  const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x05070a, roughness: 0.04, metalness: 0.1, clearcoat: 1, envMapIntensity: 1.6 })
  const glassPatch = (s0: number, s1: number, w0: number, w1: number): THREE.Mesh => {
    const b = grid(24, 12, (i, j) => {
      const s = s0 + ((s1 - s0) * i) / 24
      const w = w0 + ((w1 - w0) * j) / 12
      return { p: [xOf(s), topHeight(s, w) + 0.006, w * halfWidth(s) * TOP_Z], uv: [0, 0] }
    })
    const m = new THREE.Mesh(geometryFrom(b), glassMat)
    m.userData.role = 'glass'
    group.add(m)
    return m
  }
  glassPatch(0.515, 0.6, -0.27, 0.27)
  glassPatch(0.43, 0.53, 0.24, 0.36)
  glassPatch(0.43, 0.53, -0.36, -0.24)

  // Lights.
  const head = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xe8f0ff, emissiveIntensity: 1.2 })
  const tail = new THREE.MeshStandardMaterial({ color: 0x400000, emissive: 0xff1010, emissiveIntensity: 1.4 })
  for (const side of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.03, 0.26), head)
    hl.position.set(xOf(0.955), topHeight(0.955, side * 0.75) + 0.004, side * 0.58)
    hl.rotation.z = -0.55
    hl.userData.role = 'original'
    group.add(hl)
  }
  const tl = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.03, 1.6), tail)
  tl.position.set(xOf(0) - 0.004, 0.6, 0)
  tl.userData.role = 'original'
  group.add(tl)

  // Wheels.
  const tyreMat = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.92 })
  const rimMat = new THREE.MeshStandardMaterial({ color: 0x2a2c30, metalness: 0.85, roughness: 0.32 })
  const nutMat = new THREE.MeshStandardMaterial({ color: 0xc8a020, metalness: 0.9, roughness: 0.3 })
  for (const axle of [FRONT_AXLE, REAR_AXLE]) {
    for (const side of [-1, 1]) {
      const wheel = new THREE.Group()
      const width = axle === FRONT_AXLE ? 0.29 : 0.31
      const tyre = new THREE.Mesh(new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, width, 48, 1, false), tyreMat)
      tyre.rotation.x = Math.PI / 2
      tyre.userData.role = 'tyre'
      tyre.castShadow = true
      wheel.add(tyre)
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.235, 0.235, width + 0.01, 36), rimMat)
      rim.rotation.x = Math.PI / 2
      rim.userData.role = 'rim'
      wheel.add(rim)
      for (let k = 0; k < 10; k++) {
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.2, 0.02), rimMat)
        const a = (k / 10) * Math.PI * 2
        spoke.position.set(Math.sin(a) * 0.12, Math.cos(a) * 0.12, side * (width / 2 + 0.006))
        spoke.rotation.z = -a
        spoke.userData.role = 'rim'
        wheel.add(spoke)
      }
      const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.03, 12), nutMat)
      nut.rotation.x = Math.PI / 2
      nut.position.z = side * (width / 2 + 0.015)
      nut.userData.role = 'rim'
      wheel.add(nut)
      wheel.position.set(xOf(axle), WHEEL_R, side * (halfWidth(axle) - width / 2 - 0.035))
      group.add(wheel)
    }
  }

  return { group, islands }
}

/**
 * A box whose two large faces get their own areas of the texture, side by side, and whose
 * thin faces are packed into a strip under them. `plane` names the axes of the large faces.
 */
function boxIsland(
  min: [number, number, number],
  max: [number, number, number],
  px0: number,
  py0: number,
  scale: number,
  plane: 'xz' | 'zy' = 'xz'
): { built: Built; w: number; h: number } {
  const b: Built = { positions: [], uvs: [], indices: [] }
  const [x0, y0, z0] = min
  const [x1, y1, z1] = max
  const quad = (p: [number, number, number][], uv: [number, number][]): void => {
    const base = b.positions.length / 3
    for (const v of p) b.positions.push(...v)
    for (const t of uv) b.uvs.push(...t)
    b.indices.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }
  let w = 0
  let h = 0
  if (plane === 'xz') {
    // Large faces: top (y1) and bottom (y0), projected on x (length) and z (span).
    const fw = (z1 - z0) * scale
    const fh = (x1 - x0) * scale
    const topUv = (x: number, z: number): [number, number] => uvOf(px0 + (z - z0) * scale, py0 + (x1 - x) * scale)
    const botUv = (x: number, z: number): [number, number] => uvOf(px0 + fw + 20 + (z - z0) * scale, py0 + (x1 - x) * scale)
    quad(
      [
        [x0, y1, z0],
        [x0, y1, z1],
        [x1, y1, z1],
        [x1, y1, z0]
      ],
      [topUv(x0, z0), topUv(x0, z1), topUv(x1, z1), topUv(x1, z0)]
    )
    quad(
      [
        [x0, y0, z0],
        [x1, y0, z0],
        [x1, y0, z1],
        [x0, y0, z1]
      ],
      [botUv(x0, z0), botUv(x1, z0), botUv(x1, z1), botUv(x0, z1)]
    )
    // Thin faces share a strip below.
    const sy = py0 + fh + 8
    const strip = (a: number, bb: number): [number, number][] => [
      uvOf(px0 + a, sy + 12),
      uvOf(px0 + bb, sy + 12),
      uvOf(px0 + bb, sy),
      uvOf(px0 + a, sy)
    ]
    quad([[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]], strip(0, fw))
    quad([[x0, y0, z1], [x0, y0, z0], [x0, y1, z0], [x0, y1, z1]], strip(fw + 20, 2 * fw + 20))
    quad([[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], strip(0, 20))
    quad([[x1, y0, z1], [x0, y0, z1], [x0, y1, z1], [x1, y1, z1]], strip(fw + 20, fw + 40))
    w = 2 * fw + 20
    h = fh + 20
  } else {
    // Large faces: outer (z1) and inner (z0), projected on x and y.
    const fw = (x1 - x0) * scale
    const fh = (y1 - y0) * scale
    const outUv = (x: number, y: number): [number, number] => uvOf(px0 + (x - x0) * scale, py0 + (y1 - y) * scale)
    const inUv = (x: number, y: number): [number, number] => uvOf(px0 + (x1 - x) * scale, py0 + fh + 10 + (y1 - y) * scale)
    quad(
      [
        [x0, y0, z1],
        [x1, y0, z1],
        [x1, y1, z1],
        [x0, y1, z1]
      ],
      [outUv(x0, y0), outUv(x1, y0), outUv(x1, y1), outUv(x0, y1)]
    )
    quad(
      [
        [x1, y0, z0],
        [x0, y0, z0],
        [x0, y1, z0],
        [x1, y1, z0]
      ],
      [inUv(x1, y0), inUv(x0, y0), inUv(x0, y1), inUv(x1, y1)]
    )
    const edge: [number, number][] = [uvOf(px0, py0), uvOf(px0 + 4, py0), uvOf(px0 + 4, py0 + 4), uvOf(px0, py0 + 4)]
    quad([[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0]], edge)
    quad([[x0, y0, z1], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1]], edge)
    quad([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], edge)
    quad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], edge)
    w = fw
    h = 2 * fh + 10
  }
  return { built: b, w, h }
}
