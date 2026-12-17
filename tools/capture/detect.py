"""Find the capture pattern's markers in screenshots.

For each image, prints how many markers were read and writes a copy with each one
outlined (green: read upright, blue: read in the mirrored image, which is how a
marker on a mirrored UV island looks).

Usage:
  python detect.py LAYOUT.json IMAGE... [--annotate OUT_DIR] [--json OUT.json]

With --json, writes every corner found: image, marker id, corner index, image x/y
and the template x/y it belongs to. That is the input to the reconstruction.
"""
import argparse
import json
import sys
from pathlib import Path

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
import markers  # noqa: E402


def detector(count: int) -> cv2.aruco.ArucoDetector:
    codes, min_distance = markers.load()
    params = cv2.aruco.DetectorParameters()
    params.cornerRefinementMethod = cv2.aruco.CORNER_REFINE_SUBPIX
    params.adaptiveThreshWinSizeMin = 5
    params.adaptiveThreshWinSizeMax = 45
    params.adaptiveThreshWinSizeStep = 8
    params.minMarkerPerimeterRate = 0.005
    params.perspectiveRemovePixelPerCell = 6
    params.errorCorrectionRate = 0.5
    return cv2.aruco.ArucoDetector(markers.opencv_dictionary(codes[:count], min_distance), params)


def template_corners(m: dict) -> np.ndarray:
    x, y, s = m['x'], m['y'], m['s']
    return np.array([[x, y], [x + s, y], [x + s, y + s], [x, y + s]], np.float64)


def detect(det: cv2.aruco.ArucoDetector, gray: np.ndarray) -> list[tuple[int, np.ndarray, bool]]:
    """(id, 4x2 image corners, mirrored) for every marker read."""
    found: list[tuple[int, np.ndarray, bool]] = []
    corners, ids, _ = det.detectMarkers(gray)
    seen = set()
    if ids is not None:
        for c, i in zip(corners, ids.ravel()):
            found.append((int(i), c.reshape(4, 2), False))
            seen.add(int(i))
    # Mirrored islands: read the flipped image, then flip the corners back.
    w = gray.shape[1]
    corners, ids, _ = det.detectMarkers(cv2.flip(gray, 1))
    if ids is not None:
        for c, i in zip(corners, ids.ravel()):
            if int(i) in seen:
                continue
            c = c.reshape(4, 2).copy()
            c[:, 0] = w - 1 - c[:, 0]
            found.append((int(i), c, True))
    return found


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('layout', type=Path)
    ap.add_argument('images', nargs='+', type=Path)
    ap.add_argument('--annotate', type=Path)
    ap.add_argument('--json', type=Path)
    args = ap.parse_args()

    layout = json.loads(args.layout.read_text())
    by_id = {m['id']: m for m in layout['markers']}
    det = detector(len(layout['markers']))
    rows = []
    total = 0
    for path in args.images:
        img = cv2.imread(str(path))
        if img is None:
            print(f'{path.name}: could not read')
            continue
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        found = detect(det, gray)
        mirrored = sum(1 for f in found if f[2])
        dup = len(found) - len({f[0] for f in found})
        sizes = {}
        for i, _, _ in found:
            s = by_id[i]['s']
            sizes[s] = sizes.get(s, 0) + 1
        print(f'{path.name}: {len(found)} markers ({mirrored} mirrored), by size {dict(sorted(sizes.items(), reverse=True))}'
              + (f', {dup} read twice' if dup else ''))
        total += len(found)
        for i, c, flipped in found:
            t = template_corners(by_id[i])
            for k in range(4):
                rows.append([path.name, i, k, float(c[k, 0]), float(c[k, 1]), float(t[k, 0]), float(t[k, 1]), flipped])
        if args.annotate:
            args.annotate.mkdir(parents=True, exist_ok=True)
            out = img.copy()
            for i, c, flipped in found:
                cv2.polylines(out, [c.astype(np.int32)], True, (255, 120, 0) if flipped else (0, 220, 0), 3)
            cv2.imwrite(str(args.annotate / f'{path.stem}_markers.jpg'), out, [cv2.IMWRITE_JPEG_QUALITY, 85])
    print(f'total {total} markers in {len(args.images)} images')
    if args.json:
        args.json.write_text(json.dumps({'columns': ['image', 'id', 'corner', 'img_x', 'img_y', 'tpl_x', 'tpl_y', 'mirrored'],
                                         'rows': rows}))


if __name__ == '__main__':
    main()
