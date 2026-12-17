"""Generate synthetic test assets for the 3D preview: a box "car" (.glb) with a
labelled UV layout, a matching customskin.tga and customskin_region.tga.

No game data is used. Output goes to models/test/ (gitignored).

    python scripts/make-test-assets.py
    npm run dev  ->  /?model=/models/test/test_car.glb&livery=/models/test/customskin.tga&region=/models/test/customskin_region.tga
"""
import json
import struct
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

OUT = Path(__file__).resolve().parent.parent / "models" / "test"
SIZE = 2048

# Body faces: name, centre, normal, u-axis, v-axis, half extents, UV rect (u0, v0, u1, v1).
# u-axis x v-axis = normal, so corners wind counter-clockwise seen from outside.
# UV rects use the glTF convention: v = 0 is the top row of the image.
L, H, W = 2.3, 0.5, 1.0
FACES = [
    ("top", (0, H, 0), (1, 0, 0), (0, 0, -1), (L, W), (0.25, 0.00, 0.75, 0.25)),
    ("left", (0, 0, W), (1, 0, 0), (0, 1, 0), (L, H), (0.00, 0.25, 1.00, 0.50)),
    ("right", (0, 0, -W), (-1, 0, 0), (0, 1, 0), (L, H), (0.00, 0.50, 1.00, 0.75)),
    ("front", (L, 0, 0), (0, 0, -1), (0, 1, 0), (W, H), (0.00, 0.75, 0.25, 1.00)),
    ("rear", (-L, 0, 0), (0, 0, 1), (0, 1, 0), (W, H), (0.25, 0.75, 0.50, 1.00)),
    ("bottom", (0, -H, 0), (1, 0, 0), (0, 0, 1), (L, W), (0.50, 0.75, 1.00, 1.00)),
]


def cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def box_faces(faces, offset=(0, 0, 0), scale=(1, 1, 1)):
    pos, nrm, uv, idx = [], [], [], []
    for _, c, a, b, (hu, hv), (u0, v0, u1, v1) in faces:
        n = cross(a, b)
        base = len(pos)
        for s, t in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            p = [c[i] + a[i] * s * hu + b[i] * t * hv for i in range(3)]
            pos.append(tuple(p[i] * scale[i] + offset[i] for i in range(3)))
            nrm.append(n)
            uv.append((u0 + (s + 1) / 2 * (u1 - u0), v0 + (1 - (t + 1) / 2) * (v1 - v0)))
        idx += [base, base + 1, base + 2, base, base + 2, base + 3]
    return pos, nrm, uv, idx


def unit_box():
    """Box spanning -1..1 on every axis; each face maps the whole UV square."""
    rect = (0, 0, 1, 1)
    return [(n, cross(a, b), a, b, (1, 1), rect) for n, _, a, b, _, _ in FACES]


def write_glb(path, primitives, materials):
    blob = bytearray()
    views, accessors, meshes, nodes = [], [], [], []

    def add(data, fmt, count, kind, target, mn=None, mx=None, comp=5126):
        while len(blob) % 4:
            blob.append(0)
        offset = len(blob)
        blob.extend(struct.pack(f"<{len(data)}{fmt}", *data))
        views.append({"buffer": 0, "byteOffset": offset, "byteLength": len(blob) - offset, "target": target})
        acc = {"bufferView": len(views) - 1, "componentType": comp, "count": count, "type": kind}
        if mn is not None:
            acc["min"], acc["max"] = mn, mx
        accessors.append(acc)
        return len(accessors) - 1

    for name, (pos, nrm, uv, idx), mat in primitives:
        flat = [v for p in pos for v in p]
        mn = [min(p[i] for p in pos) for i in range(3)]
        mx = [max(p[i] for p in pos) for i in range(3)]
        attrs = {
            "POSITION": add(flat, "f", len(pos), "VEC3", 34962, mn, mx),
            "NORMAL": add([v for n in nrm for v in n], "f", len(nrm), "VEC3", 34962),
            "TEXCOORD_0": add([v for t in uv for v in t], "f", len(uv), "VEC2", 34962),
        }
        ind = add(idx, "H", len(idx), "SCALAR", 34963, comp=5123)
        meshes.append({"name": name, "primitives": [{"attributes": attrs, "indices": ind, "material": mat}]})
        nodes.append({"name": name, "mesh": len(meshes) - 1})

    while len(blob) % 4:
        blob.append(0)
    gltf = {
        "asset": {"version": "2.0", "generator": "make-test-assets.py"},
        "scene": 0,
        "scenes": [{"nodes": list(range(len(nodes)))}],
        "nodes": nodes,
        "meshes": meshes,
        "materials": materials,
        "accessors": accessors,
        "bufferViews": views,
        "buffers": [{"byteLength": len(blob)}],
    }
    js = json.dumps(gltf, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    total = 12 + 8 + len(js) + 8 + len(blob)
    with open(path, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, total))
        f.write(struct.pack("<II", len(js), 0x4E4F534A) + js)
        f.write(struct.pack("<II", len(blob), 0x004E4942) + bytes(blob))


def font(px):
    for name in ("DejaVuSans-Bold.ttf", "Arial Bold.ttf", "arialbd.ttf"):
        try:
            return ImageFont.truetype(name, px)
        except OSError:
            pass
    return ImageFont.load_default(px)


def rect_px(r):
    u0, v0, u1, v1 = r
    return (round(u0 * SIZE), round(v0 * SIZE), round(u1 * SIZE) - 1, round(v1 * SIZE) - 1)


def make_textures():
    skin = Image.new("RGB", (SIZE, SIZE), (25, 25, 30))
    region = Image.new("RGB", (SIZE, SIZE), (0, 0, 0))
    ds, dr = ImageDraw.Draw(skin), ImageDraw.Draw(region)
    colours = {"top": (225, 6, 0), "left": (20, 90, 200), "right": (20, 160, 90),
               "front": (240, 180, 0), "rear": (150, 60, 200), "bottom": (90, 90, 90)}
    for name, *_, r in FACES:
        x0, y0, x1, y1 = rect_px(r)
        ds.rectangle((x0, y0, x1, y1), fill=colours[name])
        ds.text(((x0 + x1) / 2, (y0 + y1) / 2), name.upper(), font=font(120), anchor="mm", fill=(255, 255, 255))
    # Side stripes: chrome (green) and matte (blue) bands, carbon (red) sills,
    # white sticker panels with a race number.
    for r in (FACES[1][-1], FACES[2][-1]):
        x0, y0, x1, y1 = rect_px(r)
        h = y1 - y0
        ds.rectangle((x0, y0 + h * 0.08, x1, y0 + h * 0.16), fill=(210, 210, 215))
        dr.rectangle((x0, y0 + h * 0.08, x1, y0 + h * 0.16), fill=(0, 255, 0))
        ds.rectangle((x0, y0 + h * 0.20, x1, y0 + h * 0.26), fill=(30, 30, 35))
        dr.rectangle((x0, y0 + h * 0.20, x1, y0 + h * 0.26), fill=(0, 0, 255))
        ds.rectangle((x0, y1 - h * 0.15, x1, y1), fill=(40, 40, 40))
        dr.rectangle((x0, y1 - h * 0.15, x1, y1), fill=(255, 0, 0))
        cx = x0 + (x1 - x0) * 0.75
        ds.ellipse((cx - h * 0.28, y0 + h * 0.3, cx + h * 0.28, y0 + h * 0.84), fill=(255, 255, 255))
        dr.ellipse((cx - h * 0.28, y0 + h * 0.3, cx + h * 0.28, y0 + h * 0.84), fill=(255, 255, 255))
        ds.text((cx, y0 + h * 0.57), "24", font=font(round(h * 0.4)), anchor="mm", fill=(0, 0, 0))
    skin.save(OUT / "customskin.tga")
    region.save(OUT / "customskin_region.tga")


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    wheel = (0.36, 0.36, 0.14)
    prims = [("body", box_faces(FACES), 0),
             ("cockpit", box_faces(unit_box(), (-0.3, 0.8, 0), (0.9, 0.3, 0.75)), 1)]
    for i, (x, z) in enumerate(((1.5, 1.05), (1.5, -1.05), (-1.5, 1.05), (-1.5, -1.05))):
        prims.append((f"wheel_{i}", box_faces(unit_box(), (x, -0.5, z), wheel), 2))
    materials = [
        {"name": "body_skin", "pbrMetallicRoughness": {"baseColorFactor": [1, 1, 1, 1]}},
        {"name": "glass", "pbrMetallicRoughness": {"baseColorFactor": [0.1, 0.12, 0.15, 1], "roughnessFactor": 0.05}},
        {"name": "tyre", "pbrMetallicRoughness": {"baseColorFactor": [0.03, 0.03, 0.03, 1], "metallicFactor": 0, "roughnessFactor": 0.9}},
    ]
    write_glb(OUT / "test_car.glb", prims, materials)
    make_textures()
    print(f"wrote {OUT}/test_car.glb, customskin.tga, customskin_region.tga")


if __name__ == "__main__":
    main()
