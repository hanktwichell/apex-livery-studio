# LMU wireframes and showroom capture

The [patterns](patterns) folder has three ZIPs. Each contains a 4096 × 4096 paint TGA, a black region TGA and a marker layout for [the detector](../capture/detect.py). These are calibration textures. A car mesh still needs measurements from the showroom or another 3D source.

| Model | Layer | Wire groups at 128 | Enclosed spaces | Groups with markers / filled groups | Markers |
|---|---|---:|---:|---:|---:|
| [Valkyrie 2025](patterns/pb_valkyrie_2025.zip) | UVW | 221 | 42,449 | 96 / 207 | 3,506 |
| [Corvette original](patterns/pb_corvette_2024.zip) | Body_UV | 155 | 75,242 | 113 / 153 | 3,113 |
| [Corvette 2025 and 2025 ELMS](patterns/pb_corvette_2025_elms.zip) | UVW | 155 | 76,029 | 114 / 153 | 3,133 |

## First capture

1. Extract the pack for the correct model. Copy both TGA files together into `Le Mans Ultimate/UserData/Liveries`. Keep the layout JSON for detection.
2. Select the matching car in the showroom, apply the pattern and choose a matte finish. Use high texture quality, ideally 4K. Disable depth of field, motion blur and overlays.
3. Save a side view, then orbit toward the front in three steps of about 12 degrees each. Keep the whole car large in frame. Use a fixed field of view and resolution. Keep the original PNGs uncropped. Record the field of view and whether it is horizontal or vertical if available.
4. Check the four views first. Aim for shared markers on several surfaces at different depths. For a full scan, follow the [low, middle and high rings and close-ups](../../docs/CarCapture.md) with this car's pack. Capture matching views of a familiar livery for independent checks.

## Evidence and limits

The authoritative input is the supplied LMU_UV_Guides.zip. Its single 2025 Corvette PNG serves both series per the supplied layer notes. The original and 2025 Corvette foreground masks differ at 910,453 pixels. Keep their artwork separate. The decoded Valkyrie UVW from a layered livery matched the entire guide in RGBA at zero offset. This checks 2D registration only.

The guides have opaque alpha. Green captures both green and white lines. The JSON files list input SHA-256 hashes and measurements at three green thresholds. Both Corvette masks are stable across these thresholds. Valkyrie goes from 214 groups at 64 to 221 at 128 and 15,809 at 180. At 180 thin lines break apart.

The analysis uses threshold 128, eight neighbors for ink and four for background. The NPZ keeps each array in native [y,x] order. The top left pixel is [0,0] and its center is (0.5,0.5). No crop, resize, flip, gap repair or UV packing is applied.

* `green` stores the measured channel. `ink` labels connected pixels and `enclosed` labels background regions that cannot reach the canvas border. Component boxes use exclusive right and bottom edges.
* `inferred_strokes` labels skeleton runs after removing junction pixels marked in `ambiguous`. A crossing could represent multiple edges or an actual vertex. Short artifacts, stacked faces and coincident seams cannot be resolved from pixels alone. No original mesh edges are verified.
* `filled` combines ink with enclosed regions to place markers. Nested pieces and holes can merge. Thin strips may have no markers. These groups are provisional constraints, not counts of panels or polygon faces.

## Rebuild and check

Use Python 3.11 or newer in a virtual environment. Run from the repository root. Use new output directories. The original guides and livery files stay local.

```sh
python -m pip install -r tools/uvguide/requirements.txt
python tools/uvguide/guides.py LMU_UV_Guides.zip scan
python tools/uvguide/test_guides.py
python tools/uvguide/check_pattern.py tools/uvguide/patterns/*.zip
```

In the native TGA tests all 9,752 IDs decoded in each orientation, including mirrored copies. Maximum corner error was 0.273 pixels rounded up. Lighting, curvature and texture filtering still need in-game testing.

For a GIMP 3 XCF with a top-level UVW layer, use the batch interpreter below. The script projects visible artwork with UVW off, then exports the isolated wire layer at full opacity. It leaves the XCF unchanged. Set LMU_LAYER to Body_UV for the original Corvette. Keep region layers hidden in the artwork view.

```sh
LMU_XCF=car.xcf LMU_EXPORT=layers gimp-console -n -i --batch-interpreter=python-fu-eval -b 'exec(open("tools/uvguide/export_xcf.py").read())' --quit
python tools/uvguide/check_uv.py LMU_UV_Guides.zip valkyrie_2025 --layer layers/wire.png --texture layers/art.png --overlay check.png
```

Add `--mesh paint.glb` for a paint-only model. Cyan shows guide lines, orange shows mesh edges and white shows exact pixel overlap. The two nearest-edge distances measure wire agreement. Different triangulation can change both scores. Check logo orientation and seams against held-out game views before accepting a fit.

## Experimental two-view fit

Extract the layout from the same pack used for capture. For example, use the following commands with a pair of 3840 × 2160 frames and a measured focal length F in pixels. For a horizontal FOV, F equals half the image width divided by the tangent of half the angle.

```sh
python tools/capture/detect.py pb_valkyrie_2025_layout.json a.png b.png --json corners.json --annotate detections
python tools/uvguide/fit_pair.py scan/valkyrie_2025 corners.json a.png b.png --camera F 1919.5 1079.5 --out patch.glb
```

The fit assumes square pixels, fixed intrinsics and no lens distortion. It estimates relative pose from matching corners, rejects reprojection errors above two pixels and requires at least two degrees of parallax. Delaunay triangles use the observed template coordinates, stay within a filled group and have edges no longer than 96 template pixels. The fit keeps mirror flags separate, but the existing detector can suppress a mirrored instance when the same ID is visible upright. Inspect repeated markings and holes manually.

The patch is in units of camera separation. Its triangles are inferred. Each pair has its own coordinate frame. A finished car needs multi-view registration, constraints across panel seams, coverage of missed strips and independent livery checks. Synthetic tests passed the GLB round trip in Blender 4.3.2 for 3,184 marker corners across three test patches. No simulated surfaces are included as vehicle geometry.
