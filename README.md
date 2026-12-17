# LMU Paint Booth (beta)

A livery editor for Le Mans Ultimate. Edit the 2D livery template on the left and see it on the car in 3D on the right, updated as you paint. It opens LMU's layered templates (.psd), saves them back as .psd, and exports the two files LMU reads: the livery `.tga` and the region map `_region.tga`.

Built as a proof of concept with Studio 397's permission, for the LMU livery community.

## Download

Builds for Windows and macOS are on the [Releases page](https://github.com/hanktwichell/le-mans-ultimate-paint-booth/releases) (the newest `beta-N` pre-release).

**Windows 10/11 (64-bit)**
- `LMU-Paint-Booth-<version>-win-x64.exe` installs the app (Start menu and desktop shortcut).
- `LMU-Paint-Booth-<version>-portable.exe` runs without installing.
- The beta isn't code-signed, so SmartScreen may say "Windows protected your PC". Click **More info**, then **Run anyway**.

**macOS (11 or later)**
- Apple silicon (M1 and later): `LMU-Paint-Booth-<version>-mac-arm64.dmg`. Intel Macs: `...-mac-x64.dmg`.
- Open the .dmg and drag the app to Applications.
- The beta isn't notarized by Apple. On first launch macOS blocks it: open **System Settings > Privacy & Security**, scroll down and click **Open Anyway** next to LMU Paint Booth. If macOS says the app "is damaged", run this once in Terminal, then open it again:

```bash
xattr -cr "/Applications/LMU Paint Booth.app"
```

## Quick start

1. Start the app and click **Open LMU template**. LMU's templates are in `...\steamapps\common\Le Mans Ultimate\Support\LiveryTemplates`.
2. Paint on the 2D template. The layers, masks, blend modes, Levels layer and Region group work as they do in Photoshop.
3. Press **Export to LMU** (Ctrl+E). The first time, pick the folder and a name: the app finds LMU through Steam and suggests `...\Le Mans Ultimate\UserData\Liveries`. After that Ctrl+E rewrites both TGAs in one keystroke.
4. In LMU's showroom, press **RELOAD** to see the change.
5. **File > Save** (Ctrl+S) keeps your work as a layered .psd that opens in Photoshop.

To try the 3D view right away, click **Demo car** on the start screen: a made-up prototype with its own template.

## The 3D view and car models

LMU's own car files are encrypted, so the app doesn't read them and ships with no LMU car. The 3D view needs each car as a regular 3D file whose body uses the same UV layout as its livery template:

- Formats: `.glb` / `.gltf` (best), `.fbx`, `.obj`.
- Load it with **File > Load 3D Car Model** (Ctrl+Shift+M), or drop the file on the window.
- In the **Car** tab, check that each part has the right role (Livery, Glass, Tyre, Rim, Black trim, Hidden, or its own material), then press **Link to template**. From then on the model opens automatically with that template.
- If the livery shows upside down on the car, tick **Flip** under Texture V. If the car lies on its side, use the rotate buttons.
- **Add Wire and Mask layers from model** draws a UV wireframe layer and an export mask from the model, for templates that lack them.

Until a template has a model, the 3D pane shows a notice instead of a car with the wrong layout. Studio 397 has the source models: the natural next step for this tool is S397 exporting each car's body as a .glb with its livery UVs. Until then, [docs/CarCapture.md](docs/CarCapture.md) is the fallback: rebuild a car from screenshots of a coded pattern livery in LMU.

## Materials (region map)

The region map tells LMU which finish each area gets:

| Colour | LMU's use |
| --- | --- |
| Black | Base paint. The only region where metallic and flake paints can be set in game |
| Red | Carbon (shows carbon whatever the livery colour is) |
| Green | Chrome, sticker or wrap |
| Blue | Chrome, sticker or wrap |
| White | Logos and number plates |

The app reads the template's **Region** group as the region map. The **Materials** tab sets which finish each colour previews with in 3D (gloss, metallic, flake, satin, matte, chrome, brushed metal, carbon, vinyl, sticker); the real finish is still picked in LMU. **Show region map** (Ctrl+R) shows the map in 2D and on the car. On export the region map is snapped to the five pure colours, as LMU expects.

## Working with Photoshop

If you'd rather keep painting in Photoshop, the app can follow it:

- **Follow a file** (File > Follow Photoshop File, Ctrl+L): pick the TGA you export from Photoshop. Each time Photoshop writes it (and its `_region.tga`), the 3D view reloads.
- **Photoshop plugin** (experimental): File > Install Photoshop Live Link Plugin, then **Copy the plugin to Documents**, puts a UXP plugin in `Documents\LMU Paint Booth\Photoshop Plugin`. Load it with Adobe's UXP Developer Tool, open its panel in Photoshop and press Connect. It sends the livery and the Region group about a second after each change, and leaves the document unchanged.

## Tools

Move (V), Rectangular and Elliptical Marquee (M, Shift+M), Brush (B), Eraser (E), Paint Bucket (G), Gradient (Shift+G), Rectangle and Ellipse (U, Shift+U), Line (L), Type (T), Eyedropper (I), Hand (H or hold Space), Zoom (Z).

- Brush size `[` `]`, hardness `Shift+[` `Shift+]`, opacity with the number keys. Pen pressure changes the size.
- Paint directly on the car in 3D with the brush, eraser, bucket or eyedropper (Paint on car in the 3D toolbar).
- Click a layer's mask thumbnail to paint on the mask (black hides, white shows).
- Free Transform (Ctrl+T) scales and rotates; drag a corner, Shift to unlock the proportions, drag outside the box to rotate.
- Place an image as a new layer: File > Place Image as Layer (Ctrl+Shift+P), or drop it on the window.
- Undo and redo (Ctrl+Z, Ctrl+Y or Cmd+Shift+Z) cover painting, layer changes and transforms.
- Layouts: 2D only, 2D + 3D, 3D only (Ctrl+1, Ctrl+2, Ctrl+3).

On macOS use Cmd where this page says Ctrl.

## File formats

| | Open | Save / export |
| --- | --- | --- |
| Photoshop .psd | Yes, with layers | Yes, with layers |
| .tga | Yes (with its `_region.tga`) | Livery and region map, 32-bit uncompressed |
| .png, .jpg, .webp | Yes | Yes (File > Export Livery Image) |
| .bmp, .gif | Yes | No |
| 3D view | | .png screenshot, 3840 x 2160 |

## Limits of the beta

- Text layers from Photoshop show as they were rendered; editing their text needs Photoshop. Text added in this app stays editable here.
- Smart objects keep their rendered pixels; vector shapes are kept as long as their layer isn't painted on.
- Layer effects supported: Color Overlay, Stroke, Gradient Overlay, Pattern Overlay, Drop Shadow. Others are kept in the file but not drawn.
- 8-bit RGB documents only, the format LMU's templates use.
- The Photoshop plugin is untested on a real Photoshop install.

## Building from source

Needs Node.js 22.

```bash
npm install
```

```bash
npm run dev
```

```bash
npm run dist:win
```

`dist:win` makes the Windows installer, `dist:mac` the macOS dmg (run each on its own OS). Pushing to `main` or a `claude/` branch runs the same builds on GitHub Actions and publishes them as a pre-release.

Code layout: `src/main` (Electron main process: files, LMU folder detection, file watching, the plugin's WebSocket server), `src/renderer/src/doc` (layer model and the Photoshop-style compositor), `src/renderer/src/io` (PSD, TGA and image files), `src/renderer/src/editor` (tools and undo), `src/renderer/src/three` (3D view, materials, model loading), `src/renderer/src/ui` (React interface), `resources/photoshop-plugin` (UXP plugin).
