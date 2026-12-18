"""Make a capture-pattern livery for one LMU car from its livery template.

The pattern fills every UV island of the template with coded markers (markers.py).
Each marker's position on the template is saved in a layout file, so a marker found
in a screenshot of the car in LMU says exactly which template pixel is at that point.

Markers come in three sizes: 64 px cells on a grid first (readable in a whole-car
shot), then 40 px and 32 px cells packed into the space left over, so narrow trim
and small parts (mirrors, canards, endplates) carry markers too. Each cell is a
marker 3/4 of its size with a white margin round it.

Usage:
  python make_pattern.py --template Template_GT3_Porsche911LMGT3R_2025.psd \
      --name pb_capture_porsche911_2025 --out OUT_DIR

Writes OUT_DIR/<name>.tga, OUT_DIR/<name>_region.tga (all base paint), the layout
(<name>_layout.json) and a preview with the template's wireframe on top.
"""
import argparse
import json
import re
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image
from psd_tools import PSDImage

sys.path.insert(0, str(Path(__file__).parent))
import markers  # noqa: E402

DARK = 20  # Not pure black or white: LMU's templates keep paint inside 10..225 too.
LIGHT = 235
TIERS = [(64, 48), (40, 32), (32, 24)]  # (cell, marker) in template pixels
EDGE_MARGIN = 2  # pixels kept clear inside each island's edge


def island_mask(psd: PSDImage) -> np.ndarray:
    """True on the template's UV islands, from its "Mask (Disable for export)" layer."""
    name = re.compile(r'disable\s*for\s*export', re.I)
    for layer in psd:
        if not name.search(layer.name):
            continue
        m = layer.mask
        if m is None:
            break
        full = Image.new('L', (psd.width, psd.height), m.background_color)
        full.paste(m.topil(), (m.left, m.top))
        # The mask hides the dark cover layer where the car's parts are.
        return np.asarray(full) < 128
    raise SystemExit('No "Mask (Disable for export)" layer with a mask in this template.')


def wire_image(psd: PSDImage) -> np.ndarray | None:
    for layer in psd:
        if re.fullmatch(r'\s*(wire|wireframe|uvw|uv)\s*', layer.name, re.I):
            full = Image.new('RGBA', (psd.width, psd.height), (0, 0, 0, 255))
            full.paste(layer.topil(), (layer.left, layer.top))
            return np.asarray(full.convert('L'))
    return None


def place(islands: np.ndarray) -> list[tuple[int, int, int, int]]:
    """Cells (x, y, cell, marker) inside the islands, biggest first."""
    h, w = islands.shape
    free = cv2.erode(islands.astype(np.uint8), np.ones((2 * EDGE_MARGIN + 1,) * 2, np.uint8)).astype(bool)
    cells = []
    cell, mk = TIERS[0]
    for y in range(0, h - cell + 1, cell):
        for x in range(0, w - cell + 1, cell):
            if free[y:y + cell, x:x + cell].all():
                cells.append((x, y, cell, mk))
                free[y:y + cell, x:x + cell] = False
    for cell, mk in TIERS[1:]:
        fits = cv2.erode(free.astype(np.uint8), np.ones((cell, cell), np.uint8), anchor=(0, 0),
                         borderType=cv2.BORDER_CONSTANT, borderValue=0).astype(bool)
        ys, xs = np.nonzero(fits[::4, ::4])
        for y, x in zip(ys * 4, xs * 4):
            if y + cell <= h and x + cell <= w and free[y:y + cell, x:x + cell].all():
                cells.append((int(x), int(y), cell, mk))
                free[y:y + cell, x:x + cell] = False
    return cells


def render(size: tuple[int, int], cells, dictionary) -> np.ndarray:
    img = np.full(size[::-1], LIGHT, np.uint8)
    for i, (x, y, cell, mk) in enumerate(cells):
        m = cv2.aruco.generateImageMarker(dictionary, i, mk, borderBits=1)
        q = (cell - mk) // 2
        img[y + q:y + q + mk, x + q:x + q + mk] = np.where(m < 128, DARK, LIGHT)
    return img


def write_tga(path: Path, gray_or_rgb: np.ndarray) -> None:
    rgb = gray_or_rgb if gray_or_rgb.ndim == 3 else np.repeat(gray_or_rgb[:, :, None], 3, axis=2)
    rgba = np.dstack([rgb, np.full(rgb.shape[:2], 255, np.uint8)])
    # Uncompressed 32-bit, bottom-left origin: what Photoshop and Apex Livery Studio export.
    Image.fromarray(rgba, 'RGBA').save(path, format='TGA', compression=None)


def preview(img: np.ndarray, wire: np.ndarray | None, islands: np.ndarray, cells, path: Path) -> None:
    rgb = np.repeat(img[:, :, None], 3, axis=2).astype(np.float32)
    rgb[~islands] = rgb[~islands] * 0.35 + np.array([40, 40, 48]) * 0.65
    # Islands no marker fits in: red.
    covered = np.zeros_like(islands)
    for x, y, cell, _ in cells:
        covered[y:y + cell, x:x + cell] = True
    n, lab = cv2.connectedComponents(islands.astype(np.uint8))
    hit = np.unique(lab[covered])
    empty = islands & ~np.isin(lab, hit)
    rgb[empty] = [220, 40, 40]
    if wire is not None:
        a = (wire.astype(np.float32) / 255.0)[:, :, None] * 0.8
        rgb = rgb * (1 - a) + np.array([255, 140, 0]) * a
    Image.fromarray(rgb.clip(0, 255).astype(np.uint8)).resize((2048, 2048), Image.LANCZOS).save(path)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('--template', required=True, type=Path)
    ap.add_argument('--name', required=True)
    ap.add_argument('--out', required=True, type=Path)
    args = ap.parse_args()

    psd = PSDImage.open(args.template)
    islands = island_mask(psd)
    cells = place(islands)
    codes, min_distance = markers.load()
    if len(cells) > len(codes):
        raise SystemExit(f'{len(cells)} markers needed, the dictionary has {len(codes)}')
    dictionary = markers.opencv_dictionary(codes[:len(cells)], min_distance)
    img = render((psd.width, psd.height), cells, dictionary)

    args.out.mkdir(parents=True, exist_ok=True)
    write_tga(args.out / f'{args.name}.tga', img)
    write_tga(args.out / f'{args.name}_region.tga', np.zeros((psd.height, psd.width, 3), np.uint8))
    preview(img, wire_image(psd), islands, cells, args.out / f'{args.name}_preview.png')

    layout = {
        'template': args.template.name,
        'width': psd.width,
        'height': psd.height,
        'dictionary': markers.DICT_PATH.name,
        'note': 'Marker i is dictionary code i. x, y: top-left of the marker (not its cell) in template '
                'pixels, y down from the top row. Corners in OpenCV order: (x,y), (x+s,y), (x+s,y+s), (x,y+s).',
        'markers': [{'id': i, 'x': x + (c - s) // 2, 'y': y + (c - s) // 2, 's': s} for i, (x, y, c, s) in enumerate(cells)],
    }
    (args.out / f'{args.name}_layout.json').write_text(json.dumps(layout))
    sizes = {s: sum(1 for c in cells if c[3] == s) for _, s in TIERS}
    print(f'{len(cells)} markers {sizes}')


if __name__ == '__main__':
    main()
