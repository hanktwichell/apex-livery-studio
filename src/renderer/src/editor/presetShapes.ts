// Preset shapes for Layer > Preset Design Elements and Shapes: basic shapes, stars and bursts,
// arrows, racing design elements, and gradients, all drawn here from geometry (no outside
// artwork). Each is an SVG made in the two colors the user picks, placed as an SVG logo, so it
// scales without blurring, recolors with Logo Colors (gradient stops included), and works the
// same for LMU, iRacing, and ACC.

export type PresetCategory = 'basic' | 'stars' | 'arrows' | 'designs' | 'gradients'

export const PRESET_CATEGORIES: { id: PresetCategory; label: string }[] = [
  { id: 'basic', label: 'Basic shapes' },
  { id: 'stars', label: 'Stars and bursts' },
  { id: 'arrows', label: 'Arrows and chevrons' },
  { id: 'designs', label: 'Design elements' },
  { id: 'gradients', label: 'Gradients' }
]

export interface PresetShape {
  id: string
  name: string
  cat: PresetCategory
  /** Uses the second color too. */
  two?: boolean
  /** The SVG in color a (and b). */
  svg: (a: string, b: string) => string
}

const f = (n: number): string => (Math.round(n * 10) / 10).toString()

function svg(w: number, h: number, body: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`
}

/** Points of a regular polygon (or a star with `inner` > 0), first point straight up. */
function ring(n: number, cx: number, cy: number, r: number, inner = 0, rot = 0): string {
  const pts: string[] = []
  const k = inner > 0 ? 2 : 1
  for (let i = 0; i < n * k; i++) {
    const rr = inner > 0 && i % 2 ? inner : r
    const t = ((i / (n * k)) * 360 - 90 + rot) * (Math.PI / 180)
    pts.push(`${f(cx + rr * Math.cos(t))},${f(cy + rr * Math.sin(t))}`)
  }
  return pts.join(' ')
}

const poly = (pts: string, fill: string, extra = ''): string => `<polygon points="${pts}" fill="${fill}"${extra}/>`

/** A small fixed random sequence, so a design looks the same every time. */
function seeded(seed: number): () => number {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

let gid = 0
/** Gradient ids unique per SVG text, so two placed gradients never share one. */
const gradId = (): string => `lhg${(++gid).toString(36)}`

function linear(a: string, b: string, x2: number, y2: number, stops?: [number, string, number][]): { def: string; id: string } {
  const id = gradId()
  const s = (stops ?? [
    [0, a, 1],
    [1, b, 1]
  ])
    .map(([o, c, op]) => `<stop offset="${o}" stop-color="${c}"${op < 1 ? ` stop-opacity="${op}"` : ''}/>`)
    .join('')
  return { id, def: `<linearGradient id="${id}" x1="0" y1="0" x2="${x2}" y2="${y2}">${s}</linearGradient>` }
}

function radial(stops: [number, string, number][]): { def: string; id: string } {
  const id = gradId()
  const s = stops.map(([o, c, op]) => `<stop offset="${o}" stop-color="${c}"${op < 1 ? ` stop-opacity="${op}"` : ''}/>`).join('')
  return { id, def: `<radialGradient id="${id}" cx="0.5" cy="0.5" r="0.5">${s}</radialGradient>` }
}

const S = 512

export const PRESET_SHAPES: PresetShape[] = [
  // ------------------------------------------------------------ basic shapes
  { id: 'square', name: 'Square', cat: 'basic', svg: (a) => svg(S, S, `<rect width="${S}" height="${S}" fill="${a}"/>`) },
  { id: 'rectangle', name: 'Rectangle', cat: 'basic', svg: (a) => svg(800, 400, `<rect width="800" height="400" fill="${a}"/>`) },
  { id: 'rounded-square', name: 'Rounded square', cat: 'basic', svg: (a) => svg(S, S, `<rect width="${S}" height="${S}" rx="90" fill="${a}"/>`) },
  { id: 'rounded-rect', name: 'Rounded rectangle', cat: 'basic', svg: (a) => svg(800, 400, `<rect width="800" height="400" rx="70" fill="${a}"/>`) },
  { id: 'pill', name: 'Pill', cat: 'basic', svg: (a) => svg(800, 260, `<rect width="800" height="260" rx="130" fill="${a}"/>`) },
  { id: 'circle', name: 'Circle', cat: 'basic', svg: (a) => svg(S, S, `<circle cx="256" cy="256" r="256" fill="${a}"/>`) },
  { id: 'ellipse', name: 'Ellipse', cat: 'basic', svg: (a) => svg(800, 440, `<ellipse cx="400" cy="220" rx="400" ry="220" fill="${a}"/>`) },
  { id: 'semicircle', name: 'Semicircle', cat: 'basic', svg: (a) => svg(S, 256, `<path d="M0 256 A256 256 0 0 1 512 256 Z" fill="${a}"/>`) },
  { id: 'quarter-circle', name: 'Quarter circle', cat: 'basic', svg: (a) => svg(S, S, `<path d="M0 512 V0 A512 512 0 0 1 512 512 Z" fill="${a}"/>`) },
  { id: 'triangle', name: 'Triangle', cat: 'basic', svg: (a) => svg(S, 444, poly('256,0 512,444 0,444', a)) },
  { id: 'right-triangle', name: 'Right triangle', cat: 'basic', svg: (a) => svg(S, S, poly('0,0 512,512 0,512', a)) },
  { id: 'diamond', name: 'Diamond', cat: 'basic', svg: (a) => svg(380, S, poly('190,0 380,256 190,512 0,256', a)) },
  { id: 'parallelogram', name: 'Parallelogram', cat: 'basic', svg: (a) => svg(800, 300, poly('200,0 800,0 600,300 0,300', a)) },
  { id: 'trapezoid', name: 'Trapezoid', cat: 'basic', svg: (a) => svg(700, 320, poly('140,0 560,0 700,320 0,320', a)) },
  { id: 'pentagon', name: 'Pentagon', cat: 'basic', svg: (a) => svg(S, S, poly(ring(5, 256, 270, 256), a)) },
  { id: 'hexagon', name: 'Hexagon', cat: 'basic', svg: (a) => svg(S, S, poly(ring(6, 256, 256, 256, 0, 30), a)) },
  { id: 'octagon', name: 'Octagon', cat: 'basic', svg: (a) => svg(S, S, poly(ring(8, 256, 256, 270, 0, 22.5), a)) },
  { id: 'ring', name: 'Ring', cat: 'basic', svg: (a) => svg(S, S, `<path d="M256 0a256 256 0 1 0 0.01 0ZM256 90a166 166 0 1 1 -0.01 0Z" fill="${a}" fill-rule="evenodd"/>`) },
  { id: 'thin-ring', name: 'Thin ring', cat: 'basic', svg: (a) => svg(S, S, `<circle cx="256" cy="256" r="236" fill="none" stroke="${a}" stroke-width="40"/>`) },
  { id: 'arc', name: 'Arc', cat: 'basic', svg: (a) => svg(S, 280, `<path d="M40 260 A216 216 0 0 1 472 260" fill="none" stroke="${a}" stroke-width="60" stroke-linecap="butt"/>`) },
  { id: 'crescent', name: 'Crescent', cat: 'basic', svg: (a) => svg(S, S, `<path d="M330 20 A240 240 0 1 0 330 492 A190 190 0 1 1 330 20 Z" fill="${a}"/>`) },
  { id: 'heart', name: 'Heart', cat: 'basic', svg: (a) => svg(S, 470, `<path d="M256 470 L40 250 C-30 170 20 30 140 30 C200 30 240 70 256 110 C272 70 312 30 372 30 C492 30 542 170 472 250 Z" fill="${a}"/>`) },
  { id: 'plus', name: 'Plus', cat: 'basic', svg: (a) => svg(S, S, poly('176,0 336,0 336,176 512,176 512,336 336,336 336,512 176,512 176,336 0,336 0,176 176,176', a)) },
  { id: 'x', name: 'Cross', cat: 'basic', svg: (a) => svg(S, S, `<g transform="rotate(45 256 256)">${poly('196,-40 316,-40 316,196 552,196 552,316 316,316 316,552 196,552 196,316 -40,316 -40,196 196,196', a)}</g>`) },
  { id: 'teardrop', name: 'Teardrop', cat: 'basic', svg: (a) => svg(360, S, `<path d="M180 0 C180 0 360 230 360 332 A180 180 0 0 1 0 332 C0 230 180 0 180 0 Z" fill="${a}"/>`) },
  { id: 'shield', name: 'Shield', cat: 'basic', svg: (a) => svg(440, S, `<path d="M220 0 L440 60 V250 C440 380 340 470 220 512 C100 470 0 380 0 250 V60 Z" fill="${a}"/>`) },
  { id: 'bar', name: 'Bar', cat: 'basic', svg: (a) => svg(1600, 120, `<rect width="1600" height="120" fill="${a}"/>`) },
  { id: 'line', name: 'Thin line', cat: 'basic', svg: (a) => svg(1600, 24, `<rect width="1600" height="24" fill="${a}"/>`) },
  { id: 'square-outline', name: 'Square outline', cat: 'basic', svg: (a) => svg(S, S, `<rect x="24" y="24" width="464" height="464" fill="none" stroke="${a}" stroke-width="48"/>`) },
  { id: 'triangle-outline', name: 'Triangle outline', cat: 'basic', svg: (a) => svg(S, 450, `<polygon points="256,40 482,426 30,426" fill="none" stroke="${a}" stroke-width="44" stroke-linejoin="miter"/>`) },
  { id: 'hexagon-outline', name: 'Hexagon outline', cat: 'basic', svg: (a) => svg(S, S, `<polygon points="${ring(6, 256, 256, 228, 0, 30)}" fill="none" stroke="${a}" stroke-width="44"/>`) },
  { id: 'two-tone-circle', name: 'Circle with border', cat: 'basic', two: true, svg: (a, b) => svg(S, S, `<circle cx="256" cy="256" r="256" fill="${b}"/><circle cx="256" cy="256" r="206" fill="${a}"/>`) },
  { id: 'two-tone-square', name: 'Square with border', cat: 'basic', two: true, svg: (a, b) => svg(S, S, `<rect width="${S}" height="${S}" rx="40" fill="${b}"/><rect x="44" y="44" width="424" height="424" rx="18" fill="${a}"/>`) },

  // ------------------------------------------------------------ stars and bursts
  { id: 'star-4', name: '4-point star', cat: 'stars', svg: (a) => svg(S, S, poly(ring(4, 256, 256, 256, 70), a)) },
  { id: 'star-5', name: '5-point star', cat: 'stars', svg: (a) => svg(S, 490, poly(ring(5, 256, 270, 256, 104), a)) },
  { id: 'star-5-outline', name: 'Star outline', cat: 'stars', svg: (a) => svg(S, 490, `<polygon points="${ring(5, 256, 272, 226, 92)}" fill="none" stroke="${a}" stroke-width="30" stroke-linejoin="miter"/>`) },
  { id: 'star-6', name: '6-point star', cat: 'stars', svg: (a) => svg(S, S, poly(ring(6, 256, 256, 256, 148), a)) },
  { id: 'star-8', name: '8-point star', cat: 'stars', svg: (a) => svg(S, S, poly(ring(8, 256, 256, 256, 120), a)) },
  { id: 'burst-12', name: '12-point burst', cat: 'stars', svg: (a) => svg(S, S, poly(ring(12, 256, 256, 256, 190), a)) },
  { id: 'burst-24', name: 'Starburst', cat: 'stars', svg: (a) => svg(S, S, poly(ring(24, 256, 256, 256, 206), a)) },
  { id: 'sparkle', name: 'Sparkle', cat: 'stars', svg: (a) => svg(S, S, `<path d="M256 0 C276 180 332 236 512 256 C332 276 276 332 256 512 C236 332 180 276 0 256 C180 236 236 180 256 0 Z" fill="${a}"/>`) },
  {
    id: 'sun-rays',
    name: 'Sun rays',
    cat: 'stars',
    svg: (a) => {
      let p = ''
      for (let i = 0; i < 16; i++) {
        const t0 = ((i * 22.5 - 4.5) * Math.PI) / 180
        const t1 = ((i * 22.5 + 4.5) * Math.PI) / 180
        p += poly(`256,256 ${f(256 + 360 * Math.cos(t0))},${f(256 + 360 * Math.sin(t0))} ${f(256 + 360 * Math.cos(t1))},${f(256 + 360 * Math.sin(t1))}`, a)
      }
      return svg(S, S, `<svg width="512" height="512" viewBox="0 0 512 512" overflow="hidden">${p}</svg>`)
    }
  },
  { id: 'asterisk', name: 'Asterisk', cat: 'stars', svg: (a) => svg(S, S, [0, 60, 120].map((r) => `<rect x="216" y="0" width="80" height="512" rx="16" fill="${a}" transform="rotate(${r} 256 256)"/>`).join('')) },
  {
    id: 'compass-star',
    name: 'Compass star',
    cat: 'stars',
    two: true,
    svg: (a, b) => svg(S, S, poly(ring(4, 256, 256, 200, 50, 45), b) + poly(ring(4, 256, 256, 256, 56), a))
  },
  { id: 'star-roundel', name: 'Star roundel', cat: 'stars', two: true, svg: (a, b) => svg(S, S, `<circle cx="256" cy="256" r="256" fill="${b}"/>${poly(ring(5, 256, 268, 200, 80), a)}`) },

  // ------------------------------------------------------------ arrows and chevrons
  { id: 'arrow', name: 'Arrow', cat: 'arrows', svg: (a) => svg(800, 400, poly('0,130 520,130 520,0 800,200 520,400 520,270 0,270', a)) },
  { id: 'double-arrow', name: 'Double arrow', cat: 'arrows', svg: (a) => svg(900, 400, poly('0,200 240,0 240,130 660,130 660,0 900,200 660,400 660,270 240,270 240,400', a)) },
  { id: 'arrowhead', name: 'Arrowhead', cat: 'arrows', svg: (a) => svg(S, S, poly('0,0 512,256 0,512 120,256', a)) },
  { id: 'chevron', name: 'Chevron', cat: 'arrows', svg: (a) => svg(400, S, poly('0,0 170,0 400,256 170,512 0,512 230,256', a)) },
  { id: 'double-chevron', name: 'Double chevron', cat: 'arrows', svg: (a) => svg(640, S, poly('0,0 150,0 370,256 150,512 0,512 220,256', a) + poly('270,0 420,0 640,256 420,512 270,512 490,256', a)) },
  {
    id: 'chevron-strip',
    name: 'Chevron strip',
    cat: 'arrows',
    svg: (a) => svg(1600, 200, Array.from({ length: 10 }, (_, i) => poly(`${i * 160},0 ${i * 160 + 70},0 ${i * 160 + 140},100 ${i * 160 + 70},200 ${i * 160},200 ${i * 160 + 70},100`, a)).join(''))
  },
  { id: 'v-chevron', name: 'V chevron', cat: 'arrows', svg: (a) => svg(S, 340, poly('0,0 140,0 256,190 372,0 512,0 256,340', a)) },
  { id: 'notched-arrow', name: 'Notched arrow', cat: 'arrows', svg: (a) => svg(800, 300, poly('0,0 600,0 800,150 600,300 0,300 120,150', a)) },
  {
    id: 'curved-arrow',
    name: 'Curved arrow',
    cat: 'arrows',
    svg: (a) => svg(S, 400, `<path d="M40 380 C40 180 180 90 360 90" fill="none" stroke="${a}" stroke-width="70"/>${poly('330,0 512,90 330,180', a)}`)
  },
  {
    id: 'speed-arrows',
    name: 'Speed arrows',
    cat: 'arrows',
    two: true,
    svg: (a, b) => svg(900, 300, [0, 1, 2].map((i) => poly(`${i * 240},0 ${i * 240 + 120},0 ${i * 240 + 300},150 ${i * 240 + 120},300 ${i * 240},300 ${i * 240 + 180},150`, i === 1 ? b : a)).join(''))
  },

  // ------------------------------------------------------------ design elements
  {
    id: 'checker-block',
    name: 'Checkered block',
    cat: 'designs',
    two: true,
    svg: (a, b) => {
      let p = `<rect width="600" height="360" fill="${b}"/>`
      for (let y = 0; y < 6; y++) for (let x = 0; x < 10; x++) if ((x + y) % 2 === 0) p += `<rect x="${x * 60}" y="${y * 60}" width="60" height="60" fill="${a}"/>`
      return svg(600, 360, p)
    }
  },
  {
    id: 'checker-fade',
    name: 'Checkered fade',
    cat: 'designs',
    svg: (a) => {
      let p = ''
      const cols = 20
      for (let x = 0; x < cols; x++) {
        const k = 1 - x / cols
        for (let y = 0; y < 6; y++) if ((x + y) % 2 === 0) {
          const s = 60 * k
          p += `<rect x="${f(x * 60 + (60 - s) / 2)}" y="${f(y * 60 + (60 - s) / 2)}" width="${f(s)}" height="${f(s)}" fill="${a}"/>`
        }
      }
      return svg(1200, 360, p)
    }
  },
  {
    id: 'halftone-fade',
    name: 'Halftone fade',
    cat: 'designs',
    svg: (a) => {
      let p = ''
      for (let x = 0; x < 30; x++) for (let y = 0; y < 10; y++) {
        const r = 18 * (1 - x / 30)
        if (r > 1) p += `<circle cx="${x * 40 + (y % 2) * 20 + 20}" cy="${y * 36 + 20}" r="${f(r)}" fill="${a}"/>`
      }
      return svg(1220, 380, p)
    }
  },
  {
    id: 'pixel-fade',
    name: 'Pixel fade',
    cat: 'designs',
    svg: (a) => {
      const rnd = seeded(7)
      let p = ''
      for (let x = 0; x < 32; x++) for (let y = 0; y < 10; y++) if (rnd() < 1 - x / 30) p += `<rect x="${x * 40}" y="${y * 40}" width="40" height="40" fill="${a}"/>`
      return svg(1280, 400, p)
    }
  },
  {
    id: 'speed-lines',
    name: 'Speed lines',
    cat: 'designs',
    svg: (a) => {
      const rnd = seeded(3)
      let p = ''
      for (let i = 0; i < 14; i++) {
        const y = 10 + i * 28
        const x0 = rnd() * 500
        const h = 6 + rnd() * 12
        p += `<path d="M${f(x0)} ${y} L1600 ${f(y - h / 2)} L1600 ${f(y + h / 2)} Z" fill="${a}"/>`
      }
      return svg(1600, 400, p)
    }
  },
  { id: 'slashes', name: 'Slash marks', cat: 'designs', svg: (a) => svg(700, 400, [0, 1, 2].map((i) => poly(`${160 + i * 180},0 ${260 + i * 180},0 ${100 + i * 180},400 ${i * 180},400`, a)).join('')) },
  {
    id: 'shards',
    name: 'Shards',
    cat: 'designs',
    svg: (a) => {
      const rnd = seeded(11)
      let p = ''
      for (let i = 0; i < 10; i++) {
        const x = 130 + i * 135 + rnd() * 30
        const y = 200 + (rnd() - 0.5) * 160
        const s = 220 * (1 - i / 12)
        const t = rnd() * Math.PI
        const pt = (k: number, r: number): string => `${f(x + r * Math.cos(t + k))},${f(y + r * Math.sin(t + k))}`
        p += poly(`${pt(0, s)} ${pt(2.3, s * 0.45)} ${pt(3.6, s * 0.7)}`, a)
      }
      return svg(1500, 400, p)
    }
  },
  { id: 'swoosh', name: 'Swoosh', cat: 'designs', svg: (a) => svg(1200, 400, `<path d="M0 400 C300 360 700 220 1200 0 C820 280 420 400 0 400 Z" fill="${a}"/>`) },
  {
    id: 'double-swoosh',
    name: 'Double swoosh',
    cat: 'designs',
    two: true,
    svg: (a, b) => svg(1200, 420, `<path d="M0 420 C300 380 700 240 1200 20 C820 300 420 420 0 420 Z" fill="${a}"/><path d="M0 330 C300 300 680 180 1200 0 C900 160 560 300 0 330 Z" fill="${b}"/>`)
  },
  {
    id: 'flame',
    name: 'Flames',
    cat: 'designs',
    svg: (a) => {
      // Tongues of fire running back from a solid front, long and short in turn.
      let p = `<path d="M0 40 C120 30 200 60 240 120 L240 340 C200 400 120 420 0 420 Z" fill="${a}"/>`
      for (let i = 0; i < 5; i++) {
        const y = 80 + i * 75
        const L = i % 2 ? 640 + i * 30 : 940 - i * 40
        const w = 48
        // Each tongue swells, then curls up to a point.
        p += `<path d="M120 ${y - w} C${f(L * 0.3)} ${y - w - 50} ${f(L * 0.55)} ${y + 50} ${f(L * 0.8)} ${y - 10} C${f(L * 0.9)} ${y - 40} ${f(L * 0.95)} ${y - 60} ${L} ${y - 70} C${f(L * 0.92)} ${y + 10} ${f(L * 0.8)} ${y + 70} ${f(L * 0.6)} ${y + 50} C${f(L * 0.4)} ${y + 30} ${f(L * 0.3)} ${y + w + 30} 120 ${y + w} Z" fill="${a}"/>`
      }
      return svg(1000, 460, p)
    }
  },
  {
    id: 'blade',
    name: 'Blade',
    cat: 'designs',
    svg: (a) => svg(1200, 300, `<path d="M0 150 C200 60 500 20 1200 0 C900 70 700 120 560 150 C700 180 900 230 1200 300 C500 280 200 240 0 150 Z" fill="${a}"/>`)
  },
  {
    id: 'shark-teeth',
    name: 'Shark teeth',
    cat: 'designs',
    svg: (a) => svg(800, 260, poly(`0,0 ${Array.from({ length: 8 }, (_, i) => `${i * 100 + 50},260 ${i * 100 + 100},0`).join(' ')}`, a))
  },
  {
    id: 'zigzag',
    name: 'Zigzag stripe',
    cat: 'designs',
    svg: (a) => svg(1600, 200, `<polyline points="${Array.from({ length: 17 }, (_, i) => `${i * 100},${i % 2 ? 160 : 40}`).join(' ')}" fill="none" stroke="${a}" stroke-width="50" stroke-linejoin="miter"/>`)
  },
  {
    id: 'wave',
    name: 'Wave',
    cat: 'designs',
    svg: (a) => svg(1600, 300, `<path d="M0 150 ${Array.from({ length: 4 }, (_, i) => `C${i * 400 + 130} ${i % 2 ? 300 : 0} ${i * 400 + 270} ${i % 2 ? 300 : 0} ${i * 400 + 400} 150`).join(' ')}" fill="none" stroke="${a}" stroke-width="70"/>`)
  },
  {
    id: 'rally-stripes',
    name: 'Twin stripes',
    cat: 'designs',
    two: true,
    svg: (a, b) => svg(560, 1200, `<rect x="40" width="200" height="1200" fill="${a}"/><rect x="320" width="200" height="1200" fill="${a}"/><rect x="0" width="16" height="1200" fill="${b}"/><rect x="264" width="32" height="1200" fill="${b}"/><rect x="544" width="16" height="1200" fill="${b}"/>`)
  },
  {
    id: 'pinstripe-set',
    name: 'Pinstripe set',
    cat: 'designs',
    svg: (a) => svg(1600, 180, `<rect y="0" width="1600" height="60" fill="${a}"/><rect y="90" width="1600" height="24" fill="${a}"/><rect y="144" width="1600" height="10" fill="${a}"/>`)
  },
  {
    id: 'target',
    name: 'Target',
    cat: 'designs',
    two: true,
    svg: (a, b) => svg(S, S, [256, 200, 144, 88, 36].map((r, i) => `<circle cx="256" cy="256" r="${r}" fill="${i % 2 ? b : a}"/>`).join(''))
  },
  {
    id: 'number-roundel',
    name: 'Number roundel',
    cat: 'designs',
    two: true,
    svg: (a, b) => svg(S, S, `<circle cx="256" cy="256" r="256" fill="${a}"/><circle cx="256" cy="256" r="200" fill="${b}"/>`)
  },
  {
    id: 'number-board',
    name: 'Number board',
    cat: 'designs',
    two: true,
    svg: (a, b) => svg(640, 440, `<rect width="640" height="440" rx="40" fill="${a}"/><rect x="36" y="36" width="568" height="368" rx="20" fill="${b}"/>`)
  },
  {
    id: 'splatter',
    name: 'Splatter',
    cat: 'designs',
    svg: (a) => {
      const rnd = seeded(5)
      let p = `<circle cx="256" cy="256" r="120" fill="${a}"/>`
      for (let i = 0; i < 46; i++) {
        const t = rnd() * Math.PI * 2
        const d = 110 + rnd() * 140
        const r = 4 + rnd() * 30 * (1 - (d - 110) / 160)
        p += `<circle cx="${f(256 + d * Math.cos(t))}" cy="${f(256 + d * Math.sin(t))}" r="${f(r)}" fill="${a}"/>`
        if (i < 14) p += `<path d="M256 256 L${f(256 + (d - 10) * Math.cos(t - 0.06))} ${f(256 + (d - 10) * Math.sin(t - 0.06))} L${f(256 + (d - 10) * Math.cos(t + 0.06))} ${f(256 + (d - 10) * Math.sin(t + 0.06))} Z" fill="${a}"/>`
      }
      return svg(S, S, p)
    }
  },
  {
    id: 'honeycomb',
    name: 'Honeycomb patch',
    cat: 'designs',
    svg: (a) => {
      let p = ''
      for (let r = 0; r < 5; r++) for (let c = 0; c < 8; c++) p += `<polygon points="${ring(6, 60 + c * 104 + (r % 2) * 52, 60 + r * 90, 56, 0, 0)}" fill="none" stroke="${a}" stroke-width="12"/>`
      return svg(900, 480, p)
    }
  },
  {
    id: 'tiger-stripes',
    name: 'Claw marks',
    cat: 'designs',
    svg: (a) => svg(600, S, [0, 1, 2].map((i) => `<path d="M${120 + i * 160} 0 C${60 + i * 160} 180 ${80 + i * 160} 340 ${30 + i * 160} 512 C${150 + i * 160} 340 ${170 + i * 160} 180 ${120 + i * 160} 0 Z" fill="${a}"/>`).join(''))
  },
  {
    id: 'wing',
    name: 'Wing',
    cat: 'designs',
    svg: (a) => svg(800, 400, [0, 1, 2, 3, 4].map((i) => `<path d="M0 ${200 + i * 30} C${200 + i * 40} ${120 + i * 40} ${500 - i * 40} ${40 + i * 50} ${800 - i * 90} ${i * 60} C${520 - i * 60} ${110 + i * 50} ${260} ${200 + i * 40} 0 ${250 + i * 30} Z" fill="${a}"/>`).join(''))
  },
  {
    id: 'lightning',
    name: 'Lightning bolt',
    cat: 'designs',
    svg: (a) => svg(360, S, poly('220,0 40,290 160,290 100,512 330,200 200,200 290,0', a))
  },
  {
    id: 'sunburst-corner',
    name: 'Corner sunburst',
    cat: 'designs',
    svg: (a) => {
      let p = ''
      for (let i = 0; i < 9; i++) {
        const t0 = ((i * 10) * Math.PI) / 180
        const t1 = ((i * 10 + 5) * Math.PI) / 180
        p += poly(`0,512 ${f(800 * Math.sin(t0))},${f(512 - 800 * Math.cos(t0))} ${f(800 * Math.sin(t1))},${f(512 - 800 * Math.cos(t1))}`, a)
      }
      return svg(S, S, `<svg x="0" y="0" width="512" height="512" viewBox="0 0 512 512" overflow="hidden">${p}</svg>`)
    }
  },

  // ------------------------------------------------------------ gradients
  ...gradients()
]

function gradients(): PresetShape[] {
  const W = 1200
  const H = 400
  const rect = (fill: string, w = W, h = H): string => `<rect width="${w}" height="${h}" fill="${fill}"/>`
  const lin = (name: string, id: string, two: boolean, x2: number, y2: number, stops: (a: string, b: string) => [number, string, number][], w = W, h = H): PresetShape => ({
    id,
    name,
    cat: 'gradients',
    two,
    svg: (a, b) => {
      const g = linear(a, b, x2, y2, stops(a, b))
      return svg(w, h, `<defs>${g.def}</defs>${rect(`url(#${g.id})`, w, h)}`)
    }
  })
  const rad = (name: string, id: string, two: boolean, stops: (a: string, b: string) => [number, string, number][], shape: 'circle' | 'rect' = 'circle'): PresetShape => ({
    id,
    name,
    cat: 'gradients',
    two,
    svg: (a, b) => {
      const g = radial(stops(a, b))
      return svg(S, S, `<defs>${g.def}</defs>${shape === 'circle' ? `<circle cx="256" cy="256" r="256" fill="url(#${g.id})"/>` : rect(`url(#${g.id})`, S, S)}`)
    }
  })
  return [
    lin('Two colors, across', 'grad-h', true, 1, 0, (a, b) => [[0, a, 1], [1, b, 1]]),
    lin('Two colors, up and down', 'grad-v', true, 0, 1, (a, b) => [[0, a, 1], [1, b, 1]], 800, 800),
    lin('Two colors, diagonal', 'grad-d', true, 1, 1, (a, b) => [[0, a, 1], [1, b, 1]], 800, 800),
    lin('Fade out, across', 'fade-h', false, 1, 0, (a) => [[0, a, 1], [1, a, 0]]),
    lin('Fade out, downward', 'fade-v', false, 0, 1, (a) => [[0, a, 1], [1, a, 0]], 800, 800),
    lin('Fade both ends', 'fade-ends', false, 1, 0, (a) => [[0, a, 0], [0.5, a, 1], [1, a, 0]]),
    lin('Center band', 'grad-band', true, 0, 1, (a, b) => [[0, b, 1], [0.5, a, 1], [1, b, 1]], 1200, 600),
    {
      id: 'grad-steps',
      name: 'Stepped blend',
      cat: 'gradients',
      two: true,
      svg: (a, b) => {
        const mix = (k: number): string => {
          const p = (h: string, i: number): number => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16)
          return '#' + [0, 1, 2].map((i) => Math.round(p(a, i) + (p(b, i) - p(a, i)) * k).toString(16).padStart(2, '0')).join('')
        }
        return svg(1200, 400, Array.from({ length: 6 }, (_, i) => `<rect x="${i * 200}" width="200" height="400" fill="${mix(i / 5)}"/>`).join(''))
      }
    },
    {
      id: 'grad-lines',
      name: 'Line fade',
      cat: 'gradients',
      svg: (a) => svg(1200, 400, Array.from({ length: 20 }, (_, i) => `<rect x="0" y="${i * 20}" width="1200" height="${f(18 * (1 - i / 20) + 1)}" fill="${a}"/>`).join(''))
    },
    rad('Glow', 'glow', false, (a) => [[0, a, 1], [1, a, 0]]),
    rad('Soft spot', 'soft-spot', false, (a) => [[0, a, 1], [0.6, a, 0.8], [1, a, 0]]),
    rad('Radial, two colors', 'radial-2', true, (a, b) => [[0, a, 1], [1, b, 1]], 'rect'),
    rad('Ring glow', 'ring-glow', false, (a) => [[0, a, 0], [0.6, a, 0], [0.8, a, 1], [1, a, 0]]),
    lin('Metallic', 'metallic', false, 0, 1, (a) => [[0, a, 1], [0.45, '#ffffff', 1], [0.55, a, 1], [1, '#1b1d21', 1]], 1200, 400),
    lin('Spectrum', 'spectrum', false, 1, 0, () => [[0, '#e8202a', 1], [0.2, '#f5a623', 1], [0.4, '#f8e71c', 1], [0.6, '#2fbf4a', 1], [0.8, '#1e6fd9', 1], [1, '#7b2fd0', 1]])
  ]
}

export function presetShape(id: string): PresetShape | undefined {
  return PRESET_SHAPES.find((s) => s.id === id)
}
