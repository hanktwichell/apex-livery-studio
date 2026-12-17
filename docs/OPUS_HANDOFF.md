# Opus handoff for Paint Booth

## Desktop app

The main branch at 349b042 generated a prototype on viewer startup. This branch removes the generator, its template, the menu and gallery entries, and the overlay that let the user paint the wrong car. Keep the 3D pane visible in split view. It waits for a linked car or a manual import. Keep the existing template profile, orientation, UV channel and part roles when loading a real car.

Tested the production renderer with a local file bridge and a blank template traced from the BMW model's UV triangles. With no document the 3D pane prompts for a template. An unlinked template offers model import. The linked 2026 BMW loads with four paintable parts. TypeScript and the production build passed.

## Preview and reproduction

[Download the one-minute video](preview/Paint-Booth-M4-60s.mp4) or serve [the chapter player](preview/index.html) over HTTP. The video uses the app renderer, with edited timing, pointer, highlights and original audio. The closing spin samples the app turntable. The highlights are video annotations.

1. Open the blank M4 LMGT3 template in 2D + 3D. Set base paint to `#112A87`. Draw a lime `#D6FF21` stripe with two narrow white borders in 2D.
2. At 00:20 use Place on car. Center a white circle on the door, set width to 60 cm and mirror it. Add [27.svg](preview/27.svg) at 31 cm above both circles in the layer stack. Mirror the number and check that both doors read 27.
3. Add a wrapped lime stripe at 156 cm and -120 degrees, then mirror. Watch the UV islands update. At 00:51 check the complete rotation.
4. Save and reopen the PSD. The test preserved all six 3D decals and the 4096 × 4096 composite matched pixel for pixel. [Flat paint](preview/BMW-M4-27.png) is available for comparison.

## Model integration

The private 58-configuration handoff uses LMU Livery Studio 3.3 conversions. Original game mesh identity and redistribution rights remain unverified. Keep the GLBs, Blender files, source artwork and model-derived PSD outside the public build. The separate private Garage preview uses corrected GLBs. Desktop users still need matching local models.

Run the tools from the repository root with Python 3 and NumPy installed. For each affected original GLB run `python tools/align_lmu_rims.py original.glb aligned.glb`. The tool requires an exact input hash and a new output path. It changes only the Y translation of each rim assembly, including decals. Keep source hashes and update the local GLB checksum and profile path. Skip already corrected files. Do not apply offsets to the whole fleet or to a different export.

| Catalog codes | Model | Upward adjustment | Nodes per file |
| --- | --- | ---: | ---: |
| studio-01, studio-02 | Alpine A424 | 25 mm | 8 |
| studio-10, studio-11 | BMW M4 LMGT3 | 269.149 mm | 12 |

Run `python tools/check_lmu_wheels.py models/*.glb` on the resulting fleet. [Audit results](wheel-audit.csv) give maximum absolute rim-to-tire center differences across four wheels per configuration, in millimeters. The checker uses the widest barrel at each wheel and flags offsets above 35 mm laterally or 10 mm vertically or longitudinally. Separate rings and covers can be asymmetric. All 232 main rims passed after correction. Maximum vertical difference was 1.06 mm.

The broader scan checked 3,063 mesh nodes for finite positions, index bounds and isolated parts. Sampling triangle surfaces resolved several apparent rear wing gaps from the vertex-only check. Review the Alpine pit light and display panel, Porsche 963 display panel and Vanwall steering display in context before moving anything. Sparse interior geometry can leave those parts isolated. These checks do not establish exact factory placement.

## Surface checks for review

The table gives approximate nearest sampled surface distances in millimeters. Subdividing large triangles reduced the apparent gaps at the flagged rear wings to under 4 mm. A gap in a display mesh can reflect a missing interior support. No support geometry or new transforms were inferred.

| Configuration | Part | Distance (mm) |
| --- | --- | ---: |
| Alpine A424 01 and 02 | Pit light | 135 |
| Alpine A424 01 | Display panel | 280 |
| Porsche 963 52 | Display panel | 144 |
| Vanwall 57 | Steering display | 120 |
| McLaren 720S 38 and 39 | Display panel | 28 |

The private `LMU-four-rim-fixes.zip` supersedes the earlier two-BMW patch. Extract it over the original 58-model handoff. It updates all four GLBs, the full catalog and SHA256SUMS. The Blender files are unchanged.

## Cockpit follow-up

The Vanwall steering display was already positioned correctly. The steering wheel sat below the floor. Across all 58 original GLBs, five steering wheel meshes had a position that differed from their matching decal node by more than 5 mm on any axis. The original files retain the decal transforms even where the decal has no mesh. Copy that translation to the steering wheel alone. The Vanwall display backing independently matches the decal anchor within 0.003 mm.

| Original configurations | Steering wheel | Source of translation |
| --- | --- | --- |
| Cadillac V-Series.R 12, 13, 14 | CADV_SWHEEL_lod0.gmt | CADV_SWHEEL_DECALS.gmt |
| Glickenhaus 007 32 | SGC007_SWHEEL_lod0.gmt | SGC007_SWHEEL_DECALS.gmt |
| Vanwall 680 57 | VW680_SWHEEL_lod0.gmt | VW680_SWHEEL_DECALS.gmt |

Run `python tools/align_lmu_cockpit.py original.glb corrected.glb` with a fresh output path. Update the local file and its catalog checksum using the printed SHA-256. Run `LMU_MODELS=/path/to/original-package python tools/test_lmu_cockpit.py` against the extracted package containing catalog.json and models/. Both tests passed. The five outputs had zero glTF validator errors and warnings. The GLB binary chunks were identical. Only the steering wheel node translation changed in each JSON chunk.

The display panel variants in Alpine 01, McLaren 39 and Porsche 52 have identical triangle indices to the corresponding full-size panels in 02, 40 and 53, with positions scaled down and shifted inside the car. McLaren 38 has the same tiny bounds as 39. These appear to be inactive variants. Moving them outside would change the chosen specification. Both Alpine pit light nodes are identical centered 12-triangle boxes. There is no verified alternate mount in these files. Leave all of these nodes intact.
