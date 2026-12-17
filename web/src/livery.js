// Livery textures: decoding customskin / customskin_region images and turning
// the region map into PBR maps for the 3D preview.
import * as THREE from 'three';
import { TGALoader } from 'three/examples/jsm/loaders/TGALoader.js';

// Finish presets. Values feed MeshPhysicalMaterial maps:
// R = clearcoat, G = roughness, B = metalness. weave: bare carbon twill.
export const FINISHES = {
  gloss: { label: 'Gloss Paint', metal: 0.0, rough: 0.35, coat: 1.0 },
  metallic: { label: 'Metallic Paint', metal: 0.6, rough: 0.35, coat: 1.0 },
  pearl: { label: 'Pearl', metal: 0.35, rough: 0.25, coat: 1.0 },
  satin: { label: 'Satin Wrap', metal: 0.15, rough: 0.5, coat: 0.25 },
  matte: { label: 'Matte Wrap', metal: 0.0, rough: 0.85, coat: 0.0 },
  chrome: { label: 'Chrome', metal: 1.0, rough: 0.06, coat: 0.0 },
  carbon: { label: 'Carbon', metal: 0.25, rough: 0.32, coat: 1.0, weave: true },
  sticker: { label: 'Sticker', metal: 0.0, rough: 0.45, coat: 0.6 },
};

// LMU region map colours (customskin_region.tga). Pixels are classified by
// thresholding each channel at 50%, so anti-aliased edges snap to a region.
export const REGIONS = [
  { id: 'base', label: 'Base (Black)', bits: 0b000, finish: 'metallic' },
  { id: 'carbon', label: 'Carbon (Red)', bits: 0b100, finish: 'carbon' },
  { id: 'option1', label: 'Option 1 (Green)', bits: 0b010, finish: 'chrome' },
  { id: 'option2', label: 'Option 2 (Blue)', bits: 0b001, finish: 'matte' },
  { id: 'stickers', label: 'Stickers (White)', bits: 0b111, finish: 'sticker' },
];

const tga = new TGALoader();

// Decode a File/Blob (TGA, PNG, JPG, WebP) into an opaque canvas, top row first.
export async function decodeImage(file) {
  const name = (file.name || '').toLowerCase();
  let canvas;
  if (name.endsWith('.tga')) {
    let parsed;
    try {
      parsed = tga.parse(await file.arrayBuffer());
    } catch {
      throw new Error('it is not a valid TGA file');
    }
    const { data, width, height } = parsed;
    canvas = makeCanvas(width, height);
    const pixels = new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength);
    canvas.getContext('2d').putImageData(new ImageData(opaque(pixels), width, height), 0, 0);
  } else {
    const bitmap = await createImageBitmap(file, { premultiplyAlpha: 'none' }).catch(() => {
      throw new Error('it is not a supported image file');
    });
    canvas = makeCanvas(bitmap.width, bitmap.height);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, bitmap.width, bitmap.height);
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
  }
  return canvas;
}

// The skin alpha is not colour; drop it so premultiplication cannot black out RGB.
function opaque(pixels) {
  for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255;
  return pixels;
}

export function makeCanvas(width, height) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return c;
}

// glTF UVs have their origin at the top-left of the image, so no flipY.
export function canvasTexture(canvas, { color = true } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = false;
  tex.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

// Classify the region map once; returns a Uint8Array of region indices.
export function classifyRegions(regionCanvas) {
  const { width, height } = regionCanvas;
  const px = regionCanvas.getContext('2d').getImageData(0, 0, width, height).data;
  const byBits = new Uint8Array(8); // bits -> region index, unknown combos -> base
  REGIONS.forEach((r, i) => { byBits[r.bits] = i; });
  const out = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < out.length; i++, p += 4) {
    const bits = ((px[p] > 127) << 2) | ((px[p + 1] > 127) << 1) | (px[p + 2] > 127);
    out[i] = byBits[bits];
  }
  return { width, height, classes: out };
}

// Build the surface map from classified regions and the chosen finish per
// region: R = clearcoat, G = roughness, B = metalness, A = carbon weave.
// A DataTexture, not a canvas, so alpha never premultiplies the RGB away.
// Without a region map, everything is base.
export function buildSurfaceTexture(regions, finishByRegion) {
  const width = regions ? regions.width : 4;
  const height = regions ? regions.height : 4;
  const lut = REGIONS.map((r) => {
    const f = FINISHES[finishByRegion[r.id]] || FINISHES.gloss;
    return [f.coat * 255, f.rough * 255, f.metal * 255, f.weave ? 255 : 0];
  });
  const n = width * height;
  const d = new Uint8Array(n * 4);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const v = lut[regions ? regions.classes[i] : 0];
    d[p] = v[0];
    d[p + 1] = v[1];
    d[p + 2] = v[2];
    d[p + 3] = v[3];
  }
  return dataTexture(d, width, height);
}

// One repeat of a 2x2 twill: 4 x 4 tows, each over two and under two, the
// pattern stepping one tow per row. R, G = tangent-space normal (x, y),
// B = albedo factor around 0.5, A unused.
export function carbonWeaveTexture(size = 512) {
  const cells = 4;
  const cs = size / cells;
  const rnd = seeded(29);
  // Fibre streaks: brightness varies across each tow, constant along it.
  const streak = Float32Array.from({ length: size }, () => 0.86 + rnd() * 0.28);
  const d = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = Math.floor(x / cs);
      const j = Math.floor(y / cs);
      const fx = (x % cs + 0.5) / cs;
      const fy = (y % cs + 0.5) / cs;
      const phase = (i + j) % 4;
      const warp = phase < 2; // tow along u on top
      const across = (warp ? fy : fx) * 2 - 1;
      const along = ((warp ? phase : phase - 2) + (warp ? fx : fy)) / 2; // 0..1 over the float
      // Rounded tow cross-section, dipping under at both ends of the float.
      const tiltAcross = across * 0.55;
      const tiltAlong = -Math.cos(Math.PI * along) * 0.3;
      let nx = warp ? tiltAlong : tiltAcross;
      let ny = warp ? tiltAcross : tiltAlong;
      const len = Math.hypot(nx, ny);
      if (len > 0.95) { nx *= 0.95 / len; ny *= 0.95 / len; }
      const gap = 1 - 0.45 * Math.max(0, (Math.abs(across) - 0.82) / 0.18);
      const ends = 0.85 + 0.15 * Math.sin(Math.PI * along);
      const fibre = streak[warp ? y : x];
      const albedo = 0.5 * fibre * gap * ends * (warp ? 1 : 0.93);
      const p = (y * size + x) * 4;
      d[p] = Math.round((nx * 0.5 + 0.5) * 255);
      d[p + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      d[p + 2] = Math.round(Math.min(1, albedo) * 255);
      d[p + 3] = 255;
    }
  }
  const tex = dataTexture(d, size, size);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 16;
  return tex;
}

function dataTexture(data, width, height) {
  const tex = new THREE.DataTexture(data, width, height);
  tex.colorSpace = THREE.NoColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function seeded(seed) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

// Default texture before a livery is loaded: a labelled UV checker, so a new
// model's UV layout can be judged at a glance.
export function checkerCanvas(size = 2048, cells = 16) {
  const canvas = makeCanvas(size, size);
  const ctx = canvas.getContext('2d');
  const s = size / cells;
  for (let y = 0; y < cells; y++) {
    for (let x = 0; x < cells; x++) {
      ctx.fillStyle = (x + y) % 2 ? '#d8d8d8' : '#3a6fd8';
      ctx.fillRect(x * s, y * s, s, s);
      ctx.fillStyle = (x + y) % 2 ? '#3a3a3a' : '#ffffff';
      ctx.font = `${Math.round(s * 0.32)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${String.fromCharCode(65 + x)}${y + 1}`, x * s + s / 2, y * s + s / 2);
    }
  }
  return canvas;
}
