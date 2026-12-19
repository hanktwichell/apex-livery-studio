"""Make a sparse, inferred paint patch from two overlapping, calibrated views."""

import argparse
import json
import zipfile
from collections import defaultdict
from pathlib import Path

import cv2
import numpy as np
import trimesh
from scipy.spatial import Delaunay


def matches(rows, views, layout):
    by_view = {name: defaultdict(list) for name in views}
    for name, marker, corner, x, y, u, v, mirror in rows:
        if name not in by_view:
            continue
        m = layout["markers"][marker]
        if (u, v) != (
            m["x"] + m["s"] * (corner in (1, 2)),
            m["y"] + m["s"] * (corner in (2, 3)),
        ):
            raise ValueError("Detection and guide marker coordinates differ")
        by_view[name][marker, corner, mirror].append(
            (x, y, u, v, m["group"], int(mirror))
        )
    a, b = (by_view[name] for name in views)
    pairs = [
        (a[k][0], b[k][0])
        for k in sorted(a.keys() & b.keys())
        if len(a[k]) == len(b[k]) == 1
    ]
    if len(pairs) < 24:
        raise ValueError("Need at least 24 unambiguous shared corners")
    data = np.array(pairs, dtype=np.float64)
    return data[:, 0, :2].copy(), data[:, 1, :2].copy(), data[:, 0, 2:].copy()


def triangulate(a, b, K):
    E, mask = cv2.findEssentialMat(
        a, b, K, method=cv2.USAC_MAGSAC, prob=0.999, threshold=1.5
    )
    if E is None or E.shape != (3, 3):
        raise ValueError("Could not estimate a single essential matrix")
    proposals = [E]
    keep = mask.ravel() != 0
    if keep.sum() >= 8:
        # Refit to all robust inliers when a small sample is nearly planar.
        F, _ = cv2.findFundamentalMat(a[keep], b[keep], cv2.FM_8POINT)
        if F is not None:
            U, _, Vt = np.linalg.svd(K.T @ F @ K)
            proposals.append(U @ np.diag([1.0, 1.0, 0.0]) @ Vt)
    candidates = [solve(e, a, b, K, mask.copy()) for e in proposals]
    result = max(
        candidates, key=lambda r: (len(r[0]), -np.median(r[2]) if len(r[2]) else 0)
    )
    if len(result[0]) < 20:
        raise ValueError(
            "Too few consistent corners. Check the baseline, focal length and overlap."
        )
    return result


def solve(E, a, b, K, mask):
    _, R, T, mask = cv2.recoverPose(E, a, b, K, mask=mask)
    P = K @ np.eye(3, 4)
    Q = K @ np.column_stack((R, T))
    h = cv2.triangulatePoints(P, Q, a.T, b.T).T
    with np.errstate(divide="ignore", invalid="ignore"):
        X = h / h[:, 3:]

        def error(camera, obs):
            p = X @ camera.T
            return np.linalg.norm(p[:, :2] / p[:, 2:] - obs, axis=1)

        err = np.maximum(error(P, a), error(Q, b))
        v, w = X[:, :3], X[:, :3] + (R.T @ T).T
        cosine = (v * w).sum(1) / (
            np.linalg.norm(v, axis=1) * np.linalg.norm(w, axis=1)
        )
    good = (mask.ravel() != 0) & (err <= 2) & (cosine < np.cos(np.deg2rad(2)))
    return X[good, :3], good, err[good]


def contained(t, filled, group):
    x, y, w, h = cv2.boundingRect(t)
    if x < 0 or y < 0 or x + w > filled.shape[1] or y + h > filled.shape[0]:
        return False
    area = np.zeros((h, w), np.uint8)
    cv2.fillConvexPoly(area, t - [x, y], 1)
    return bool(np.all(filled[y : y + h, x : x + w][area != 0] == group))


def patch(xyz, anchors, filled):
    # Inferred connectivity only. Keep mirrored tracks separate.
    faces = []
    for group, mirror in np.unique(anchors[:, 2:], axis=0):
        ids = np.flatnonzero((anchors[:, 2] == group) & (anchors[:, 3] == mirror))
        uv = anchors[ids, :2]
        if group == 0 or len(ids) < 3 or np.linalg.matrix_rank(uv - uv.mean(0)) < 2:
            continue
        for tri in ids[Delaunay(uv).simplices]:
            p = anchors[tri, :2]
            if np.linalg.norm(p - np.roll(p, 1, axis=0), axis=1).max() > 96:
                continue
            if not contained(p.astype(np.int32), filled, group):
                continue
            a, b, c = xyz[tri]
            n = np.cross(b - a, c - a)
            if np.linalg.norm(n) < 1e-10:
                continue
            faces.append(tri if n @ a < 0 else tri[::-1])
    if not faces:
        raise ValueError("No supported triangles")
    used, indices = np.unique(np.array(faces).flatten(), return_inverse=True)
    # Trimesh uses bottom-left UVs and converts to glTF on export.
    uv = anchors[used, :2] / 4096
    uv[:, 1] = 1 - uv[:, 1]
    material = trimesh.visual.material.PBRMaterial(name="BODY_PAINT", doubleSided=True)
    visual = trimesh.visual.TextureVisuals(uv=uv, material=material)
    mesh = trimesh.Trimesh(
        vertices=xyz[used] * [1, -1, -1],
        faces=indices.reshape(-1, 3),
        visual=visual,
        process=False,
    )
    return mesh


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("guide_dir", type=Path)
    ap.add_argument("observations", type=Path)
    ap.add_argument("views", nargs=2)
    ap.add_argument(
        "--camera", type=float, nargs=3, metavar=("F", "CX", "CY"), required=True
    )
    ap.add_argument("--out", type=Path, required=True)
    args = ap.parse_args()
    if args.views[0] == args.views[1]:
        ap.error("Choose distinct views")
    stem = "pb_" + args.guide_dir.name
    with zipfile.ZipFile(args.guide_dir / (stem + ".zip")) as archive:
        layout = json.loads(archive.read(stem + "_layout.json"))
    a, b, anchors = matches(
        json.loads(args.observations.read_text())["rows"], args.views, layout
    )
    f, cx, cy = args.camera
    xyz, good, err = triangulate(a, b, np.array([[f, 0, cx], [0, f, cy], [0, 0, 1.0]]))
    with np.load(args.guide_dir / "evidence.npz") as evidence:
        mesh = patch(xyz, anchors[good], evidence["filled"])
    mesh.export(str(args.out), file_type="glb")
    print(
        f"{len(err)}/{len(a)} triangulated corners. Median worst-view error {np.median(err):.3f} px."
    )
    print(f"{len(mesh.faces)} inferred triangles. Scale is in camera baselines.")


if __name__ == "__main__":
    main()
