# Car models for the 3D preview

The 3D preview paints a car mesh with `customskin.tga` and uses `customskin_region.tga` to set the finish per area. It needs a mesh whose UVs match the official LMU livery template for that car.

## Where meshes come from

- LMU keeps car meshes in `car.mas`, which is encrypted. MAS2Extract reads `car-upgrade.mas` only (after its magic is changed to `LMU100_MAS_2.90`); `car.mas` uses a different scheme. This project does not decrypt game files.
- The source is Studio 397. Ask for the body meshes of each car in FBX, OBJ or glTF. Their meshes are what the templates were unwrapped from, so the UVs match exactly.
- Unencrypted `.mas` or GMT files from Studio 397 can also work. The unencrypted MAS layout is public; GMT has no public spec, so a converter would be written against their sample files.
- iRacing models are out of scope. The iRacing EULA forbids reproducing its content, and iRacing UV layouts do not match LMU templates.

## Preparing a mesh

1. Import the FBX or OBJ in Blender.
2. Keep the body panels that carry the livery on their own material, named with `skin`, `livery`, `body` or `paint` so the preview selects it automatically. Other materials can stay as they are.
3. Export as glTF 2.0 binary (`.glb`) with UVs and normals.
4. Save it as `models/<car>/<car>.glb`. The `models/` folder and all `.glb`/`.gltf` files are gitignored. Never commit meshes to this public repo.

## Using the preview

```bash
npm install
npm run dev
```

Open the printed URL and drop the `.glb`, `customskin.tga` and `customskin_region.tga` on the page, or open them by URL:

```
/?model=/models/<car>/<car>.glb&livery=/models/<car>/customskin.tga&region=/models/<car>/customskin_region.tga
```

`customskin.tga` and `customskin_region.tga` are the files LMU reads from `UserData/Liveries/`.

## Checking a mesh against the template

- **UV layout** tab: draws the mesh UVs over the loaded livery. Load the template's wireframe or a known-good livery and the lines should sit on the panel edges.
- **UV layout PNG**: exports the UV wireframe at 4096 × 4096 on transparency, to stack over the template PSD.
- The panel shows the share of livery UVs inside the 0 to 1 square. A template-matched body sits at or near 100%.
- If text reads backwards on the car, toggle **Mirror left/right**. If the paint is upside down, toggle **Flip V**. If the car lies on its side, set **Up axis** to Z.

## Limits

- Region finishes are an approximation of LMU's paint shader: each region colour maps to a metalness, roughness and clearcoat preset that you pick per region. Exact in-game look still needs the showroom (RELOAD).
- `scripts/make-test-assets.py` builds a synthetic box car with a matching livery and region map for testing without game data.
