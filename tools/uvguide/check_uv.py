"""Compare an exported template layer or paint mesh to an official UV guide."""

import argparse
import io
import zipfile
from pathlib import Path

import cv2
import numpy as np
import trimesh
from guides import GUIDES
from PIL import Image


def rgba(image):
    if image.size != (4096, 4096):
        raise ValueError("Expected the unmodified 4096 by 4096 canvas")
    return np.asarray(image.convert("RGBA"))


def wireframe(path):
    scene = trimesh.load_scene(path, process=False)
    raster = np.zeros((4096, 4096), np.uint8)
    for obj in scene.geometry.values():
        if (
            not isinstance(obj, trimesh.Trimesh)
            or getattr(obj.visual, "uv", None) is None
        ):
            raise ValueError("Use a paint-only GLB with UVs on each mesh")
        uv = obj.visual.uv
        if not np.isfinite(uv).all() or uv.min() < 0 or uv.max() > 1:
            raise ValueError("UVs outside the single canvas")
        pixels = uv * [4096, -4096] + [0, 4096]
        pts = np.clip(np.floor(pixels), 0, 4095).astype(np.int32)
        cv2.polylines(raster, list(pts[obj.faces]), True, 1)
    if not raster.any():
        raise ValueError("No UV edges")
    return raster.astype(bool)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("archive", type=Path)
    ap.add_argument("car", choices=GUIDES)
    ap.add_argument(
        "--layer", type=Path, help="Isolated UV layer, at full opacity in normal mode"
    )
    ap.add_argument("--mesh", type=Path)
    ap.add_argument("--texture", type=Path)
    ap.add_argument("--overlay", type=Path)
    args = ap.parse_args()
    with zipfile.ZipFile(args.archive) as archive:
        guide = rgba(Image.open(io.BytesIO(archive.read(GUIDES[args.car]))))
    wire = guide[:, :, 1] >= 128
    if args.layer:
        sample = rgba(Image.open(args.layer))
        print("RGBA mismatches", int(np.any(sample != guide, axis=2).sum()))
        print("Wire mask mismatches", int(((sample[:, :, 1] >= 128) != wire).sum()))
    edges = np.zeros_like(wire)
    if args.mesh:
        edges = wireframe(args.mesh)
        for name, a, b in [
            ("mesh to guide", edges, wire),
            ("guide to mesh", wire, edges),
        ]:
            distances = cv2.distanceTransform(
                (~b).astype(np.uint8), cv2.DIST_L2, cv2.DIST_MASK_PRECISE
            )[a]
            print(
                name, "median and p95 distance (px)", np.percentile(distances, [50, 95])
            )
    if args.overlay:
        if args.overlay.exists():
            raise FileExistsError(args.overlay)
        rgb = np.zeros_like(guide[:, :, :3])
        if args.texture:
            rgb[:] = rgba(Image.open(args.texture))[:, :, :3]
        rgb[wire] = [0, 235, 255]
        rgb[edges] = [255, 160, 0]
        rgb[wire & edges] = [255, 255, 255]
        Image.fromarray(rgb).save(args.overlay)


if __name__ == "__main__":
    main()
