"""Check decoded calibration TGAs at native scale in both orientations."""

import argparse
import io
import json
import sys
import zipfile
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "capture"))
import detect


def check(path):
    with zipfile.ZipFile(path) as archive:
        name = path.stem
        layout = json.loads(archive.read(name + "_layout.json"))
        image = Image.open(io.BytesIO(archive.read(name + ".tga")))
        region = Image.open(io.BytesIO(archive.read(name + "_region.tga")))
        if (
            image.size != (4096, 4096)
            or region.size != image.size
            or region.getextrema() != ((0, 0),) * 3 + ((255, 255),)
        ):
            raise ValueError("Invalid canvas or region map")
        gray = np.array(image.convert("L"))
    markers = layout["markers"]
    detector = detect.detector(len(markers))
    for flipped in (False, True):
        found = detect.detect(detector, gray[:, ::-1].copy() if flipped else gray)
        if sorted(i for i, _, _ in found) != list(range(len(markers))):
            raise ValueError("Missing or duplicate marker IDs")
        errors = []
        for i, corners, mirrored in found:
            if mirrored != flipped:
                raise ValueError(f"Orientation mismatch on marker {i}")
            if flipped:
                corners[:, 0] = gray.shape[1] - 1 - corners[:, 0]
            # OpenCV reports centers at integer coordinates. Layout uses cell edges.
            errors.extend(
                np.linalg.norm(
                    corners + 0.5 - detect.template_corners(markers[i]), axis=1
                )
            )
        print(
            name,
            "mirrored" if flipped else "normal",
            len(found),
            "max corner error (px)",
            max(errors),
        )
        if max(errors) > 0.5:
            raise ValueError("Unexpected native-scale error")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archives", type=Path, nargs="+")
    for path in parser.parse_args().archives:
        check(path)
