// TGA writer for the game files. LMU reads UserData\Liveries\customskin.tga and
// customskin_region.tga as TGA 1.0: type 2 (uncompressed true colour), 24 bits
// BGR, rows bottom to top, no footer.

export const TGA_HEADER_BYTES = 18;

// rgba: ImageData-style pixels, rows top to bottom. Alpha is ignored: callers
// pass opaque pixels (see decodeImage), and the game files carry no alpha.
export function encodeTga24(rgba, width, height) {
  if (rgba.length !== width * height * 4) throw new Error('pixel data does not match the size');
  const out = new Uint8Array(TGA_HEADER_BYTES + width * height * 3);
  out[2] = 2;
  out[12] = width & 0xff;
  out[13] = width >> 8;
  out[14] = height & 0xff;
  out[15] = height >> 8;
  out[16] = 24;
  out[17] = 0; // origin bottom left, no alpha bits
  let o = TGA_HEADER_BYTES;
  for (let y = height - 1; y >= 0; y--) {
    for (let i = y * width * 4, end = i + width * 4; i < end; i += 4, o += 3) {
      out[o] = rgba[i + 2];
      out[o + 1] = rgba[i + 1];
      out[o + 2] = rgba[i];
    }
  }
  return out;
}

export function canvasToTga(canvas) {
  const { width, height } = canvas;
  const { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
  return encodeTga24(data, width, height);
}
