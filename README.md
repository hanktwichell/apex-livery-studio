# LMU Paint Booth (beta)

A livery editor for Le Mans Ultimate, with an iRacing side. Edit the 2D livery template on the left and see it on the car in 3D on the right, updated as you paint. It opens LMU's layered templates (.psd), saves them back as .psd, and exports the two files LMU reads: the livery `.tga` and the region map `_region.tga`. For iRacing it exports the paint and its spec map under the names the sim looks for.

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

1. Start the app and pick a car under **Start from a template**. The gallery lists LMU's templates (the app finds them through Steam, in `...\steamapps\common\Le Mans Ultimate\Support\LiveryTemplates`), your iRacing templates and your own library. Search by name or filter by class. A template opens as a new, untitled file, so the template itself is never overwritten.
2. Paint on the 2D template. The layers, masks, blend modes, Levels layer and Region group work as they do in Photoshop.
3. Press **Export to LMU** (Ctrl+E). The first time, pick the folder and a name: the app finds LMU through Steam and suggests `...\Le Mans Ultimate\UserData\Liveries`. After that Ctrl+E rewrites both TGAs in one keystroke.
4. In LMU's showroom, press **RELOAD** to see the change.
5. **File > Save** (Ctrl+S) keeps your work as a layered .psd that opens in Photoshop.

To try the 3D view right away, click **Demo car** on the start screen: a made-up prototype with its own template.

## Templates

- **File > New From Template** (Ctrl+Alt+N) opens the same gallery as the start screen.
- **File > Save as Template** keeps the open file, with all its layers, in your library (`Documents\LMU Paint Booth\Templates`). Use it for a base livery you reuse: team colours, sponsor layout, number plates. It shows under **My library**.
- **Add...** in the gallery copies any .psd into your library. The folder button opens the library folder.
- iRacing templates: point **Settings > iRacing > Templates** at the folder where you keep iRacing's paint templates (.psd). They open in iRacing mode.
- Thumbnails come from the preview Photoshop saves in each .psd. A template without one gets a thumbnail the first time it is opened.

## iRacing

Make a new iRacing paint with **File > New iRacing Paint** (2048 x 2048), open an iRacing template, or switch any open file with the **LMU / iRacing** button at the bottom left of the status bar.

**Spec map.** iRacing reads the finish of each pixel from `car_spec_<ID>.tga`: red is how metallic, green how rough, blue the clear coat (0 none, 16 the shiniest, up to 255 dull). In iRacing mode the app keeps it in a **Spec map** group, the way LMU templates keep their Region group. **Layer > Create Spec Map Group (iRacing)** adds one, filled with gloss paint. The **Materials** tab then has finish presets (gloss, metallic, pearl, satin, matte, chrome, brushed metal, vinyl and more) and a metallic / roughness / clear coat mixer: pick one and paint in the Spec map group. **Show spec map** (Ctrl+R) shows it in 2D, and the 3D view uses it for the car's finish.

**Export to iRacing** (Ctrl+Alt+E, or Ctrl+E once set up) writes 24-bit TGAs, 2048 or 1024 square:

| Paint for | Files | Where |
| --- | --- | --- |
| Car | `car_<customer ID>.tga`, `car_spec_<customer ID>.tga` | `Documents\iRacing\paint\<car folder>` |
| Car with your own numbers | `car_num_<customer ID>.tga`, `car_spec_<customer ID>.tga` | `Documents\iRacing\paint\<car folder>` |
| Team car | `car_team_<team ID>.tga`, `car_spec_team_<team ID>.tga` | `Documents\iRacing\paint\<car folder>` |
| Helmet, suit | `helmet_<customer ID>.tga`, `suit_<customer ID>.tga` | `Documents\iRacing\paint` |

The dialog finds the paint folder, lists the car folders already in it and remembers the folder for each template. Your customer ID is on your iRacing account page. In the sim, press **Ctrl+R** to reload paints. Other drivers see your paint only through a paint service such as Trading Paints.

The 3D view needs the iRacing car as a model with the template's UVs, as for LMU (see below).

Sources: [iRacing: paint textures](https://support.iracing.com/support/solutions/articles/31000153524-paint-textures), [Trading Paints: spec maps](https://help.tradingpaints.com/painting/how-do-i-create-a-spec-map-file-for-use-in-iracing/), [Trading Paints: spec map guide](https://blog.tradingpaints.com/spec-map-freshly-waxed/), [Trading Paints: custom number paints](https://help.tradingpaints.com/painting/what-is-a-custom-number-paint-and-how-do-they-work/).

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

- **Follow a file** (File > Follow Photoshop File, Ctrl+Shift+L): pick the TGA you export from Photoshop. Each time Photoshop writes it (and its `_region.tga`), the 3D view reloads.
- **Photoshop plugin** (experimental): File > Install Photoshop Live Link Plugin, then **Copy the plugin to Documents**, puts a UXP plugin in `Documents\LMU Paint Booth\Photoshop Plugin`. Load it with Adobe's UXP Developer Tool, open its panel in Photoshop and press Connect. It sends the livery and the Region group about a second after each change, and leaves the document unchanged.

## Tools

Move (V), Rectangular and Elliptical Marquee (M, Shift+M), Lasso and Polygonal Lasso (L, Shift+L), Magic Wand (W), Brush (B), Eraser (E), Clone Stamp (S), Paint Bucket (G), Gradient (Shift+G), Rectangle, Ellipse and Line (U, Shift+U cycles), Type (T), Eyedropper (I), Hand (H or hold Space), Zoom (Z). A tool's key picks the first tool of its group; Shift with the key cycles through the group.

- Brush size `[` `]`, hardness `Shift+[` `Shift+]`, opacity with the number keys. Pen pressure changes the size.
- Paint directly on the car in 3D with the brush, eraser, bucket or eyedropper (Paint on car in the 3D toolbar).
- Click a layer's mask thumbnail to paint on the mask (black hides, white shows).
- Free Transform (Ctrl+T) scales and rotates; drag a corner, Shift to unlock the proportions, drag outside the box to rotate.
- Place an image as a new layer: File > Place Image as Layer (Ctrl+Shift+P), or drop it on the window.
- Undo and redo (Ctrl+Z, Ctrl+Y or Cmd+Shift+Z) cover painting, layer changes and transforms.
- Layouts: 2D only, 2D + 3D, 3D only (Ctrl+1, Ctrl+2, Ctrl+3).

### Selections

- Every selection tool has New, Add, Subtract and Intersect in its options bar. Shift adds and Alt subtracts while you drag, as in Photoshop and GIMP.
- Polygonal Lasso: click the corners; click the first point, double-click or press Enter to close; Backspace removes the last point, Esc cancels.
- Magic Wand: pick by colour, with tolerance and Contiguous. **Sample: UV islands** selects a whole panel of the car in one click (from the template's mask layer, or from the 3D model's UVs).
- **Select > Colour Range** selects every pixel close to a colour, anywhere (GIMP's Select by Colour). **Layer Transparency** selects a layer's pixels.
- **Select > Feather, Grow, Shrink, Border, Smooth** change the selection's edge.

### Filters and adjustment layers

- **Filter** menu: Gaussian Blur, Motion Blur, Sharpen (Unsharp Mask), Add Noise, Pixelate, Colour to Alpha, and under Adjustments Hue / Saturation (Ctrl+U), Brightness / Contrast, Levels (Ctrl+L), Colorize, Posterize, Threshold, Desaturate, Invert. Filters with settings preview live on the canvas and in 3D before you apply them. They work on the layer or mask being edited, inside the selection if there is one. **Repeat Last Filter** is Ctrl+Alt+F.
- **Layer > New Adjustment Layer**: Hue / Saturation, Brightness / Contrast, Levels, Invert. They change everything below them without touching the pixels, stay editable in the layer properties, and are saved in the .psd as Photoshop adjustment layers. A selection becomes the adjustment's mask.
- **Layer > New Pattern Layer**: carbon fibre, honeycomb, checkers, diagonal stripes, pinstripes, polka dots, chevrons, camouflage, digital camo, grain and halftone fade, scaled, rotated and coloured, filling the selection or the whole template.

### Painting aids (from Krita and GIMP)

- **Symmetry** (Shift+Y, or the Symmetry box in the brush options): left/right, top/bottom or four ways, around an axis you can move. Useful for templates where both sides of the car are drawn mirrored.
- **Lock transparency** (/ or the lock icon in the layer properties): paint only where the layer already has pixels, as Photoshop's lock and Krita's alpha lock do.
- **Smoothing** slider for the brush and eraser: steadies the line for long, clean stripes.
- **Clone Stamp** (S): Alt+click sets the source, then paint. **All layers** copies what you see; off, it copies from the layer you paint on.
- **Grid** (Ctrl+'), **Snap to grid** (Ctrl+Shift+'), **View > Grid Size**.
- **Rotate and mirror the view** without changing the image: Ctrl+Alt+Left and Right turn it in 15° steps, Ctrl+Alt+Up resets, View > Mirror View flips it. Painting follows the rotated view.
- **History** tab: every step, click one to go back to it.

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
- 8-bit RGB documents only, the format LMU's and iRacing's templates use.
- Adjustment layers from Photoshop other than the four above (Curves, Color Balance and others) are kept in the file but not drawn.
- The iRacing export is untested in the sim itself: check the files load before relying on them.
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
