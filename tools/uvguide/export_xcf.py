"""Run in GIMP 3's Python batch interpreter. Never save changes to the XCF."""

import os
from pathlib import Path

from gi.repository import Gimp, Gio


def export_xcf():
    src = Path(os.environ["LMU_XCF"]).resolve()
    out = Path(os.environ["LMU_EXPORT"]).resolve()
    out.mkdir(parents=True, exist_ok=False)
    image = Gimp.file_load(Gimp.RunMode.NONINTERACTIVE, Gio.File.new_for_path(str(src)))
    try:
        uv = image.get_layer_by_name(os.environ.get("LMU_LAYER", "UVW"))
        if uv is None or uv not in image.get_layers():
            raise ValueError("Expected a top-level wire layer")
        if (image.get_width(), image.get_height()) != (4096, 4096):
            raise ValueError("Unexpected canvas size")
        uv.set_visible(False)
        Gimp.Selection.none(image)
        # Project before saving. Direct batch export can clip pass-through
        # groups to the extent of the first visible group.
        projected = Gimp.Layer.new_from_visible(image, image, "Projection")
        image.insert_layer(projected, None, 0)
        for layer in image.get_layers()[1:]:
            layer.set_visible(False)
        Gimp.file_save(
            Gimp.RunMode.NONINTERACTIVE,
            image,
            Gio.File.new_for_path(str(out / "art.png")),
        )
        image.remove_layer(projected)
        uv.set_visible(True)
        uv.set_opacity(100.0)
        uv.set_mode(Gimp.LayerMode.NORMAL)
        Gimp.file_save(
            Gimp.RunMode.NONINTERACTIVE,
            image,
            Gio.File.new_for_path(str(out / "wire.png")),
        )
    finally:
        image.delete()


export_xcf()
