"""Trace the three LMU layers at native resolution and make showroom patterns."""

import argparse
import hashlib
import io
import json
import sys
import zipfile
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as ndi
from skimage.morphology import skeletonize

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "capture"))
import make_pattern as pattern
import markers

GUIDES = {
    "corvette_2024": "Template_GT3_CorvetteZ06LMGT3_Body_UV.png",
    "corvette_2025_elms": "Template_GT3_CorvetteZ06LMGT3_2025_UVW.png",
    "valkyrie_2025": "Template_HYPER_AstonMartinValkyrie_UVW.png",
}
EIGHT = np.ones((3, 3), np.uint8)


def components(wire):
    """8-connected strokes, 4-connected voids. No dilation or bridging."""
    ink, count = ndi.label(wire, EIGHT)
    cells, n = ndi.label(~wire)
    border = np.unique(np.concatenate((cells[0], cells[-1], cells[:, 0], cells[:, -1])))
    outside = np.zeros(n + 1, bool)
    outside[border] = True
    outside[0] = False
    cells[outside[cells]] = 0
    return (
        ink,
        cells,
        {
            "ink_components": count,
            "enclosed_voids": n - int(outside.sum()),
            "ink_pixels": int(wire.sum()),
        },
    )


def trace(green, out):
    sweep = {}
    for threshold in (64, 180, 128):
        wire = green >= threshold
        ink, cells, sweep[threshold] = components(wire)
    # Label a filled area with its outer connected component, even if it
    # encloses a hole or a smaller component. Ink labels stay separate.
    filled, _ = ndi.label(wire | (cells != 0), EIGHT)
    center = skeletonize(wire)
    degree = ndi.convolve(center.astype(np.uint8), EIGHT, mode="constant") - center
    junction = center & (degree >= 3)
    strokes, n = ndi.label(center & ~junction, EIGHT)
    np.savez_compressed(
        out / "evidence.npz",
        green=green,
        ink=ink,
        enclosed=cells,
        inferred_strokes=strokes,
        ambiguous=junction,
        filled=filled,
    )
    sizes = np.bincount(ink.ravel())
    boxes = [
        {
            "id": i,
            "ink_pixels": int(sizes[i]),
            "xyxy_exclusive": [x.start, y.start, x.stop, y.stop],
        }
        for i, (y, x) in enumerate(ndi.find_objects(ink), 1)
    ]
    (out / "components.json").write_text(json.dumps(boxes, indent=2))
    return filled, {
        "thresholds": sweep,
        "candidate_strokes": n,
        "junction_clusters": ndi.label(junction, EIGHT)[1],
        "endpoints": int((center & (degree == 1)).sum()),
        "filled_components": int(filled.max()),
        "verified_mesh_edges": [],
    }


def capture(filled, name, source, out):
    cells = pattern.place(filled > 0)
    codes, distance = markers.load()
    if not 0 < len(cells) <= len(codes):
        raise ValueError(f"{len(cells)} cells for {len(codes)} markers")
    dictionary = markers.opencv_dictionary(codes[: len(cells)], distance)
    image = pattern.render(filled.shape[::-1], cells, dictionary)
    layout = {
        "template": source,
        "width": 4096,
        "height": 4096,
        "dictionary": markers.DICT_PATH.name,
        "markers": [
            {
                "id": i,
                "x": x + (c - s) // 2,
                "y": y + (c - s) // 2,
                "s": s,
                "group": int(filled[y, x]),
            }
            for i, (x, y, c, s) in enumerate(cells)
        ],
    }
    stem = "pb_" + name
    with zipfile.ZipFile(out / (stem + ".zip"), "w", zipfile.ZIP_DEFLATED) as archive:
        for suffix, gray in [("", image), ("_region", np.zeros_like(image))]:
            path = out / (stem + suffix + ".tga")
            pattern.write_tga(path, gray)
            with Image.open(path) as decoded:
                if not np.array_equal(decoded.getchannel("R"), gray):
                    raise ValueError("TGA round-trip failed")
            archive.write(path, path.name)
            path.unlink()
        archive.writestr(stem + "_layout.json", json.dumps(layout))
    return {
        "markers": len(cells),
        "groups_with_markers": len({m["group"] for m in layout["markers"]}),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("out", type=Path)
    args = parser.parse_args()
    with zipfile.ZipFile(args.archive) as archive:
        for name, source in GUIDES.items():
            data = archive.read(source)
            im = Image.open(io.BytesIO(data))
            if im.size != (4096, 4096) or im.mode != "RGBA":
                raise ValueError(source)
            # Green records both white and green wires. Alpha is opaque.
            green = np.array(im.getchannel("G"))
            out = args.out / name
            out.mkdir(parents=True, exist_ok=False)
            filled, report = trace(green, out)
            report.update(
                source=source,
                sha256=hashlib.sha256(data).hexdigest(),
                **capture(filled, name, source, out),
            )
            (out / "summary.json").write_text(json.dumps(report, indent=2) + "\n")
            print(name, report, flush=True)


if __name__ == "__main__":
    main()
