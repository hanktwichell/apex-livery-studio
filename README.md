# Liveryhaus

A livery editor for Le Mans Ultimate, with an iRacing side. Edit the 2D livery template on the left and see it on the car in 3D on the right, updated as you paint. It opens LMU's layered templates (.psd), saves them back as .psd, and exports the two files LMU reads: the livery `.tga` and the region map `_region.tga`. For iRacing it exports the paint and its spec map under the names the sim looks for.

**File > New Image** opens a blank canvas of any size for general image editing, exported as .png, .jpg, .webp, .tga or a layered .psd.

## See it in action

[![Liveryhaus demo: a Porsche 963 livery made in 60 seconds](docs/demo/apex-livery-studio-demo-poster.jpg)](docs/demo/apex-livery-studio-demo.mp4)

A 60 second demo recorded from the real app: pick the official Porsche 963 template, paint the base color, draw and turn stripes in 2D, place numbers and logos straight onto the 3D car, change the paint finish and turn the finished car around. Click the picture to play it. The scripts that recorded it are in [`tools/demo-video`](tools/demo-video).

## Download

Builds for Windows and macOS are on the [Releases page](https://github.com/hanktwichell/liveryhaus/releases) (the newest pre-release at the top). Pre-releases are tagged with the test stage and build number, such as `alpha-130`; builds before December 18, 2026 were tagged `beta-N`.

**Windows 10/11 (64-bit)**
- `Liveryhaus-<version>-win-x64.exe` installs the app (Start menu and desktop shortcut).
- `Liveryhaus-<version>-portable.exe` runs without installing.
- The app isn't code-signed yet, so SmartScreen may say "Windows protected your PC". Click **More info**, then **Run anyway**.

**macOS (11 or later)**
- Apple silicon (M1 and later): `Liveryhaus-<version>-mac-arm64.dmg`. Intel Macs: `...-mac-x64.dmg`.
- Open the .dmg and drag the app to Applications.
- The app is signed for free (ad-hoc) but isn't notarized by Apple, because that needs a paid Apple developer account. The first time you open it, macOS says **"Liveryhaus" Not Opened** ("Apple could not verify Liveryhaus is free of malware"). Click **Done**, open **System Settings > Privacy & Security**, scroll down to the message about Liveryhaus, click **Open Anyway**, and confirm with your password. After that it opens normally.
- If macOS instead says the app **"is damaged and can't be opened"**, you have a Mac build from before `alpha-240` (December 18, 2026). Download the newest build. If a newer build still says it, run this once in Terminal, then open the app again:

```bash
xattr -cr "/Applications/Liveryhaus.app"
```

**Updates**
- The app checks for a new build when it starts and every few hours. **Help > Check for Updates...** checks now; **Help > Check for Updates Automatically** turns the automatic check off.
- Windows installer: the new version downloads in the background, then the app asks to restart. If you choose Later, it installs the next time you quit.
- macOS and the Windows portable exe: the app says a new version is out and opens its download page. Install it the same way as the first time. (A Mac app can only replace itself when it is signed with a paid Apple developer account.)
- Builds older than the first one with this feature don't check, so install that one by hand.

## Quick start

1. Start the app and pick a car under **Start from a template**. The gallery lists LMU's templates (the app finds them through Steam, in `...\steamapps\common\Le Mans Ultimate\Support\LiveryTemplates`), your iRacing templates and your own library. Search by name or filter by class.
   The **Stock liveries** tab has the game's own liveries for every car (653). **Install Pack** downloads them all (4.9 GB) into `Documents/Liveryhaus/Stock Liveries`; **From Folder...** copies them from a folder you have.
2. Paint on the 2D template. The layers, masks, blend modes, Levels layer and Region group work as they do in Photoshop.
3. Press **Export to LMU** (Ctrl+E). The first time, pick the folder and a name: the app finds LMU through Steam and suggests `...\Le Mans Ultimate\UserData\Liveries`. After that Ctrl+E rewrites both TGAs in one keystroke.
4. In LMU's showroom, press **RELOAD** to see the change.
5. **File > Save** (Ctrl+S) keeps your work as a layered .psd that opens in Photoshop.

Choose a template with a linked model to preview your paint in 3D. You can also load a matching model from the Car panel and click **Link to template**.

## Logos (SVG, PDF, AI and PNG)

- **Place** a logo with File > Place Logo or Image (Ctrl+Shift+P), by dropping files on the window, or by pasting (Ctrl+V) what Illustrator, Inkscape, Figma, a browser or another app copied: SVG markup, an image, or image files.
- A placed logo keeps its original file, and each scale, rotation, skew or flip is redrawn from it. Twenty turns of 10° give the same pixels as one turn of 200°, and scaling down and back to 100% gives the original pixels. **Layer > Logo > Reset Transform** returns it to 100% and 0°.
- SVGs are redrawn from their vector shapes at the size shown. PDFs and Illustrator files are drawn from theirs at the size placed, and drawn again whenever the logo is scaled past that. PNGs and JPGs have their own pixel resolution as the limit.
- A PDF logo shows its first page. An .ai file opens when it was saved with PDF content (Illustrator's Create PDF Compatible File, on by default); one saved without it can't be read here.
- At 100% or a 90° turn a logo is a pixel copy. An unrotated logo's edges are drawn on pixel edges, and drag handles snap to whole pixels (Ctrl to place them freely).
- **Layer > Logo > Change SVG Colors** lists an SVG's colors, most used first, and swaps them, previewed live on the canvas and the car.
- **Layer > Logo > Replace Contents** puts a new file in the same place, size and angle.
- **Linked copies.** A copy of a logo made with Duplicate Layer (Ctrl+J) or Copy Layer to Other Side is linked with the original. Replace Contents, Change SVG Colors, Sharpen Logo, Pen tool edits and resizing (Free Transform, the W field, Ctrl + wheel on the car) then go to every copy at once, as one undo step: swap the hood's sponsor and the doors follow. Each copy keeps its own place, angle and wrap, and grows or shrinks by the same share, so a smaller door logo stays smaller than the hood's. **Layer > Logo > Link Copies of This Logo** links every layer that uses the same file (logos placed one by one, or a Photoshop file's copies of a smart object). The Layers panel shows how many copies a logo is linked with; **Unlink** (or Layer > Logo > Unlink This Copy) lets one copy be changed alone. Locked copies are left as they are. Links are saved in the .psd, and work the same in LMU, iRacing and ACC files. Every car of a Team Set shares the design, so they all get the change.
- Logos are saved in the .psd as Photoshop smart objects with the original file inside (SVG, PDF and AI files as vector smart objects), and open as logos again here or in Photoshop.
- To paint on a logo, use Layer > Rasterize Layer / Logo, or add a mask.

## Logos on the car

With a car model loaded, logos and shapes can be placed and moved on the car itself, and the 2D file follows.

- **Place on car** (in the 3D view's toolbar) opens a bar with **Logo file...** and four shapes (Rectangle, Ellipse, Circle, Stripe, in the foreground color). Pick one, then click the car where it should go.
- **Wrap** bends the logo over the bodywork, so it looks right from the side, across curves and seams between UV islands. **Flat** places it as a plain logo on the 2D texture, the way the 2D tools would, which can look stretched on a curved panel.
- Drag a logo on the car to slide it over the body. **Ctrl + wheel** resizes the selected logo, **Shift + wheel** turns it. **W** sets its width in centimeters (in model units when the model's scale isn't clear) and **Angle** its angle. Right drag orbits while this mode is on.
- **Mirror to other side** puts a copy on the other side of the car, the right way round to read there. Shift-click it for a mirror image.
- A wrapped logo is still a logo layer in 2D, marked **3D** in the Layers panel. Moving, turning, scaling or flipping it in 2D redraws it on the car from its original file, so edits in either view stay in step and never lose quality. In the Layers panel, **Flatten** turns it back into a plain logo and **Wrap to car** wraps a logo placed in 2D.
- Undo works the same in both views: a drag on the car is one step, and a run of wheel steps is one step.
- A wrapped logo is saved in the .psd as a smart object with its original file, plus the data needed to wrap it again here. Photoshop shows it as wrapped. If it is moved, turned or scaled in Photoshop, it is wrapped again at its new place when the file opens here.
- Wrapped logos belong to the model they were placed on. If a template opens with another model, or none, they keep their pixels and stay put until that model is loaded again.

## Both sides of the car

With a car model loaded, the app pairs each panel with its mirror image on the other side of the car, wherever the template puts it in 2D.

- **Symmetry: Car sides** (the Symmetry box in the brush options, or **Mirror** in the 3D toolbar) repeats every brush, eraser and bucket stroke at the matching spot on the other side, whether you paint in 2D or on the 3D car.
- **Layer > Mirror Left Side to Right** and **Mirror Right Side to Left** copy the layer from one side onto the other side's panels in one step. With a selection, only the selected part is copied. Text and logos come out reversed, as in a mirror, so place those on each side instead.
- **Layer > Panel Lines From Model** (also **Panel lines...** in the Car panel) draws the car's panel and shut lines on a new layer, read from the loaded 3D model: the edges of separate parts (doors, hood, flaps), sharp creases (the angle is set in the dialog) and, if wanted, the borders of the template's UV islands. The dialog shows the lines over the livery before they are added. The layer is a normal layer, so erase the lines you don't need or turn its opacity down. It works with any model the app has loaded, for LMU, iRacing and ACC files.
- Parts with no match on the other side are left as they are, and the app says how many.
- **Layer > Copy Layer to Other Side** (Ctrl+Alt+D, or **Other side** in the 3D toolbar) puts a copy of the selected logo, text, number, shape or group at the same place on the other side of the car, found through the 3D model, so it lands on the matching panel wherever the template put it. The copy reads the right way round; text and numbers stay editable. **Copy Layer to Other Side, Mirror Image** (or Shift-click **Other side**) makes a true mirror image instead. Something that sits on the car's center line, such as a logo on the hood, is its own other side and is left alone. This works the same for LMU, iRacing and ACC files, with any car model.
- The app finds which way the car's width runs from the model itself, so all of this works whichever way a model faces.

## Image editor

- **File > New Image**: presets for HD, 4K, square, portrait, story, banner, A4 and Letter, or any size up to 16384 px a side, on white, black, a color or transparent. Opening a .png, .jpg or other image that isn't a livery also opens in image mode. The **LMU / iRacing / Image** chip at the bottom left switches modes.
- **Image > Image Size** (Ctrl+Alt+I) in pixels or percent, **Canvas Size** (Ctrl+Alt+C) with an anchor and a color for the new area, **Crop to Selection**, **Trim Transparent Edges**, **Rotate Canvas** (90°, 180°, flip). Logos and text are redrawn at the new size. Turning or flipping the canvas doesn't resample.
- **Crop tool** (C): drag a box, move it or drag its handles, pick a ratio (1:1, 4:3, 16:9 and others) or hold Shift to keep the current one, type exact values in the options bar, then press Enter or double-click. Esc resets. Dragging outside the canvas adds transparent space.
- **File > Export Image** (Ctrl+Alt+Shift+E) writes .png, .jpg, .webp or .tga.

## Templates

- **File > New From Template** (Ctrl+Alt+N) opens the same gallery as the start screen.
- **File > Save as Template** keeps the open file, with all its layers, in your library (`Documents\Liveryhaus\Templates`). Use it for a base livery you reuse: team colors, sponsor layout, number plates. It shows under **My library**.
- **Add...** in the gallery copies any .psd into your library. The folder button opens the library folder.
- iRacing templates: point **Settings > iRacing > Templates** at the folder where you keep iRacing's paint templates (.psd). They open in iRacing mode.
- Thumbnails come from the preview Photoshop saves in each .psd. A template without one gets a thumbnail the first time it is opened.

## iRacing

Make a new iRacing paint with **File > New iRacing Paint** (2048 x 2048), open an iRacing template, or switch any open file with the **LMU / iRacing** button at the bottom left of the status bar.

**Spec map.** iRacing reads the finish of each pixel from `car_spec_<ID>.tga`: red is how metallic, green how rough, blue the clear coat (0 none, 16 the shiniest, up to 255 dull). In iRacing mode the app keeps it in a **Spec map** group, the way LMU templates keep their Region group. **Layer > Create Spec Map Group (iRacing)** adds one, filled with gloss paint. The **Materials** tab then has finish presets (gloss, metallic, pearl, satin, matte, chrome, brushed metal, vinyl and more) and a metallic / roughness / clear coat mixer: pick one and paint in the Spec map group. A layer's **Finish** works here as for LMU's region map (see Materials above), with the same presets or the foreground color; without a Spec map group, the rest of the car is gloss paint. **Show spec map** (Ctrl+R) shows it in 2D, and the 3D view uses it for the car's finish.

**Export to iRacing** (Ctrl+Alt+E, or Ctrl+E once set up) writes 24-bit TGAs, 2048 or 1024 square:

| Paint for | Files | Where |
| --- | --- | --- |
| Car | `car_<customer ID>.tga`, `car_spec_<customer ID>.tga` | `Documents\iRacing\paint\<car folder>` |
| Car with your own numbers | `car_num_<customer ID>.tga`, `car_spec_<customer ID>.tga` | `Documents\iRacing\paint\<car folder>` |
| Team car | `car_team_<team ID>.tga`, `car_spec_team_<team ID>.tga` | `Documents\iRacing\paint\<car folder>` |
| Helmet, suit | `helmet_<customer ID>.tga`, `suit_<customer ID>.tga` | `Documents\iRacing\paint` |

The dialog finds the paint folder, lists the car folders already in it and remembers the folder for each template. Your customer ID is on your iRacing account page. In the sim, press **Ctrl+R** to reload paints. Other drivers see your paint only through a paint service such as Trading Paints.

**Live in iRacing.** The **Live in iRacing** button next to Export to iRacing (also **File > Live Preview in iRacing**) writes the paint and spec map to the same files as the export about a second after each change, so iRacing's car viewer (Cars, then the 3D view of the car) shows the livery while you work. In a session, press **Ctrl+R** in the sim to reload paints. Export to iRacing once first so the app knows your ID, the paint folder and the car folder. It is off each time the app starts, and turns off when another file is opened or the file leaves iRacing mode. Before it first replaces a file, it copies the file that was there (your Trading Paints paint, an earlier export) into `Liveryhaus backup` in the car folder, and keeps that original until you restore it: **File > Restore iRacing Paint** puts it back and turns live preview off. Files are written whole and then swapped in, so iRacing never reads half a file. If the Trading Paints downloader is running, the app warns you. While live preview is on, the app checks its files every 3 seconds and writes your livery again if Trading Paints (or anything else) replaced them; the status bar counts how often. Pausing Trading Paints while you preview avoids the back and forth.

**Your current paint and Trading Paints.** **File > Import Current Game Paint as Layer** adds the `car_<ID>.tga` iRacing loads now (often your Trading Paints paint) as a layer, to design on top of it. **File > Send to Trading Paints** saves the paint as a TGA, copies the spec map's `.mip` next to it when the sim has made one, and opens the Trading Paints upload page. Uploading there is the lasting fix for Trading Paints putting its paint back over local files.

**Car patterns.** iRacing's template .psd for a car hides a Car Patterns group: about two dozen of iRacing's own designs for that car, laid out across every panel. **Layer > Car Pattern From Template** shows them in three colors you pick; click one to add it above the base layer as a starting point.

**Finish textures and ghost layers.** On an iRacing paint, a layer with a finish can also have a **Texture** (Layers panel, under Finish): metal flake, glitter, brushed metal or carbon weave. It varies the metallic and roughness of the finish pixel by pixel in the spec map, with a strength and size. **Weathered (from the paint)** takes the finish from the paint itself: dark parts (rust, patina, dirt) get a rough finish with no metal and almost no clear coat, bright parts keep the layer's finish (**Bright parts** turns it around). Textures need iRacing's spec map: LMU's region map has five set finishes and ACC one finish per file, so neither can vary pixel by pixel. **Ghost** leaves the layer out of the paint so it is seen only through its finish, in reflections; it still shows in the spec map view and on the 3D car. Ghost works on LMU liveries too, through the region map.

The spec map presets also have **Candy**, **Deep pearl**, **Soft pearl**, **Glaze** (pearl over artwork without dulling it) and **Neon**.

The car patterns, finish textures, fades, Row tool, template zones, corner pin, color separation, neon and vanta, weathering and starter graphics follow features of [Clearcoat](https://github.com/OblivionsPeak/clearcoat), used with its developer's agreement.

The 3D view needs the iRacing car as a model with the template's UVs, as for LMU (see below).

Sources: [iRacing: paint textures](https://support.iracing.com/support/solutions/articles/31000153524-paint-textures), [Trading Paints: spec maps](https://help.tradingpaints.com/painting/how-do-i-create-a-spec-map-file-for-use-in-iracing/), [Trading Paints: spec map guide](https://blog.tradingpaints.com/spec-map-freshly-waxed/), [Trading Paints: custom number paints](https://help.tradingpaints.com/painting/what-is-a-custom-number-paint-and-how-do-they-work/).

## The 3D view and car models

LMU's own car files are encrypted, so the app doesn't read them and ships with no LMU car. The 3D view needs each car as a regular 3D file whose body uses the same UV layout as its livery template:

- Formats: `.glb` / `.gltf` (best), `.fbx`, `.obj`.
- Load it with **File > Load 3D Car Model** (Ctrl+Shift+M), or drop the file on the window.
- In the **Car** tab, check that each part has the right role (Livery, Glass, Tire, Rim, Black trim, Hidden, or its own material), then press **Link to template**. From then on the model opens automatically with that template.
- If the livery shows upside down on the car, tick **Flip** under Texture V. If the car lies on its side, use the rotate buttons.
- **Add Wire and Mask layers from model** draws a UV wireframe layer and an export mask from the model, for templates that lack them.

Until a template has a model, the 3D pane shows a notice instead of a car with the wrong layout. Studio 397 has the source models: the natural next step for this tool is S397 exporting each car's body as a .glb with its livery UVs. Until then, [docs/CarCapture.md](docs/CarCapture.md) is the fallback: rebuild a car from screenshots of a coded pattern livery in LMU.

## Materials (region map)

The region map tells LMU which finish each area gets:

| Color | LMU's use |
| --- | --- |
| Black | Base paint. The only region where metallic and flake paints can be set in game |
| Red | Carbon (shows carbon whatever the livery color is) |
| Green | Chrome, sticker or wrap |
| Blue | Chrome, sticker or wrap |
| White | Logos and number plates |

The app reads the template's **Region** group as the region map. The **Materials** tab sets which finish each color previews with in 3D (gloss, metallic, flake, satin, matte, chrome, brushed metal, carbon, vinyl, sticker); the real finish is still picked in LMU. **Show region map** (Ctrl+R) shows the map in 2D and on the car. On export the region map is snapped to the five pure colors, as LMU expects.

**Layer finishes.** Instead of painting the Region group to match, give a layer a **Finish** in the Layers panel: a chrome stripe, a white sponsor sticker. The layer then writes that color into the region map wherever it shows, on top of the Region group. A layer above it in Normal mode with no finish covers it there (a logo on the stripe goes back to the Region group's color), while Multiply, Screen and other blend modes don't. A finish on a group covers everything in it, and a layer clipped to another can have its own. The **Materials** tab lists the layers with one. While you paint, the map catches up a moment after you stop. A file with layer finishes needs no Region group. The finishes are saved in the .psd; other programs ignore them.

## Before you export

The LMU and iRacing export windows list what to look at before the files go out:

- Transparent areas on the car. Transparent paint exports as black in the sim, and the check counts only the parts of the texture the car uses.
- LMU: no Region group, or a region map with colors between the five LMU reads. Snapping fixes the second.
- LMU: changes to the template's own parts (see below).
- Logos wrapped on the car that need wrapping again.
- Where others see the paint: iRacing's 2048 paint textures and Shader Quality settings, Trading Paints; LMU's driver line-up and RaceControl Pro.

Ctrl+E exports without the window. When the check finds something, a message after the export says what.

## Template parts

LMU's guide says the number plates, the Levels layer and the carbon areas must not be changed. When an LMU template opens, those layers (and the class stickers, car stickers and display panel position) are locked and marked **Template** in the Layers panel. The export window says if one has been moved, hidden, deleted or painted on since. If that was on purpose, **The changes are intended** takes the current state as the new reference. The reference is saved in the .psd.

## Update Template

When a car gets a new template, **File > Update Template...** moves the open livery onto it. Pick the new template's .psd (the same size as the open file). The window shows:

- **Swipe**: the livery under the old wire and under the new one, with a divider to drag across.
- **UV Parts**: the parts of the new layout that moved (green), changed shape (orange) or are new (blue), over the livery. Both files need their Mask layer for this.
- **Template Layers**: the wire, mask, number plates, carbon and other template layers that changed, are new or are gone. Tick the ones to take from the new template. Your own paint, logos and text are never replaced.

Under **Paint**, pick what happens to your design:

- **Leave it where it is**: nothing moves.
- **Move it with parts that moved** takes the paint, logos and text on a part that only moved to where the part is now. Paint on a part that changed shape stays where it was.
- **Carry it through the 3D cars** works when the layout was redrawn: parts turned, resized, cut differently or rearranged. Pick the **Old car** (the model the livery was painted on) and the **New car** (the one the new template is for). LMU's cars are picked for you from the templates' names. For iRacing and ACC, or any other model, pick a GLB, glTF, OBJ or FBX file. Each pixel of the new template then takes its paint from the same spot on the old car. Logos and text stay editable and are moved, turned and scaled to where they sat on the car; logos wrapped on the car are wrapped again on the new one. **Car Match** shows the result with the paint that came from another place in green and any part of the new car the old car has nothing for in red (left clear). After the update the new car is loaded in the 3D view.

If the two models are in different units, turned or moved, they are lined up first. A warning shows when a model's UVs don't fit its template, which usually means the wrong car was picked.

The update is one step to undo. The new template's parts become the reference for the export check, and the .psd remembers which template it is on.

## Move a livery to another car

**File > Move Livery to Another Car...** puts the open livery on a different car, in the same game or another one: an LMU BMW M4 GT3 livery on the Porsche 911 GT3 R, or a Trading Paints paint for an iRacing car (car_<id>.tga) on the matching LMU car.

1. Pick the car under **Move To**. Every LMU, iRacing and ACC template the app has is listed.
2. Check the two 3D cars. **Painted on** is the car loaded now; **Move to** is found from the template. For an iRacing or ACC car, pick the model you imported, or **Other model file...** (GLB, glTF, OBJ or FBX).
3. The right pane shows the livery on the new template. **Move Livery** opens it as a new file and loads the new car.

The two cars are lined up, turned and stretched over each other, whatever axis, units or direction each model uses, and every pixel of the new template takes the paint from the same spot on the old car. Logos and text stay editable and keep their size on the car. Logos wrapped on the car are wrapped again. The new template's carbon, stickers, number plates and wire stay on top. Finishes are left off when the game changes, because LMU's region map and iRacing's spec map mean different things.

## Approval sheet

**File > Export Approval Sheet** renders the car from the sides you pick, adds the flat livery, and puts a header on top with the title, car, version, date, designer and a line of notes. It saves one PNG (3840 x 2160 or 1920 x 1080) to send for sign-off. The version is the newest saved version's name, or goes up by one each time (v3, then v4), and the designer and views are remembered.

## Photo Mode

**View > Photo Mode** (Ctrl+Alt+P, Cmd+Option+P on a Mac), or **Photo Mode** on the 3D view's bar, takes pictures of the car to share. It works the same for LMU, iRacing and ACC files, with any car model loaded in the 3D view.

- **Scene**: Studio, Garage, White Studio, Gradient (two colors you pick), and Sunset, Track Day and Night at Le Mans. The 3D view shows the scene while the window is open and goes back to its own light when it closes.
- **Camera**: 3/4 front, low 3/4 front, front, both sides, 3/4 rear, rear and top, or drag the picture to move around the car and scroll to zoom. Lenses from 24 mm to 135 mm, and exposure in stops.
- **Depth of field**: blurs what is in front of and behind the car. "Keep the whole car sharp" is on by default; turned off, only the middle of the car is in focus.
- **Save PNG** at 4K (3840 x 2160), 2560 x 1440, 1920 x 1080, square or 4:5 portrait.
- **Save Contact Sheet**: four angles you pick in one PNG, 3840 or 1920 wide, with the livery name, car, game, designer and date under them.

The settings are remembered, and the Share Package uses them for its pictures.

### Showcase videos

The **Video** tab in Photo Mode (also **View > Showcase Video...**, or **Record** on the 3D view's bar) records the car with the scene, height, lens and zoom picked above, as an MP4 or a GIF:

- **Turntable**: one full turn of the car in 6, 8, 12 or 20 seconds, to the left or right. It loops without a jump, so a GIF can play forever. **Play** shows the turn in the preview first.
- **Build timelapse**: the file's saved versions (File > Save Version, Ctrl+Alt+S) one after another on the car, oldest first, fading from one to the next, ending on the file as it is now. The car can keep turning while it changes. Each version's name, note and date go in the caption.
- **Shape**: wide 16:9, square, portrait 4:5, or vertical 9:16 for phone screens.
- **MP4** at 720p, 1080p or 4K, 30 frames a second, H.264 (VP9 or AV1 where a computer has no H.264 encoder). **GIF** 480, 640 or 800 pixels on its long side, 20 frames a second.
- **Caption**: the livery name, car and game (turntable) or each version's name (timelapse) at the bottom.

It works for LMU, iRacing and ACC files with any car model in the 3D view, and nothing is sent anywhere: the video is made on your computer.

## Share package

**File > Export Share Package (.zip)** puts everything someone else needs in one zip: for a team owner who uploads the team's livery to LMU, or for posting a livery for download.

- The livery and region map as LMU reads them (for iRacing, the paint and spec map, with the steps to rename them to a customer or team ID).
- Pictures of the car from the front, rear and both sides plus a contact sheet (with a car model in the 3D view), in your Photo Mode scene, lens and depth of field, and the flat livery as a PNG.
- Optionally the layered .psd, for someone who will edit the livery.
- A README.txt with the car, designer, date and notes, where the files go, and what racing the livery online needs (the team owner uploads it with RaceControl Pro or Pro+, assigns it to a lineup, and it shows only in sessions registered for before the server started).

## Versions

**File > Save Version** (Ctrl+Alt+S, Cmd+Option+S on a Mac) saves the file and keeps a copy of it under a name: v1, v2, "Gulf colors", "sent to the team". The copies go in a folder named after the file, beside it (`Porsche 911 versions` next to `Porsche 911.psd`), each one as a PSD you can open anywhere, with its flat livery and material map as PNGs.

The **Versions** tab lists them with a picture of the car. Pick one to:

- **Compare** it with the open file, or any two versions with each other: side by side with zoom and pan shared, a divider to drag across the two, or the pixels that differ marked in pink. Show the flat livery or the car from any side. The list beside it says which layers were added, removed, moved, edited, hidden or retyped. **Save PNG** puts both (and the differences) in one image.
- **Go Back** to it: the open file becomes that version. The file on disk stays as it is until you save.
- **Show File**, or **Remove** it (to the Recycle Bin or Trash).

The approval sheet takes the newest version's name. Save As to a new name starts a new list; the old folder stays where it is.

## Car numbers

The **Number** tool (Shift+T, with the Type tool) puts a race number where you click.

- Pick a style and a font in the options bar first: Plain, One Outline, Two Outlines, or Three Outlines with a shadow. The fill takes the foreground color and the outlines alternate the background and foreground colors.
- The number stays editable in the layer properties: the digits, font, size and fill, **Slant**, **Width**, **Track** (space between the digits), up to four outlines (numbered from the inside out) and a hard **Shadow** with its offset.
- Outlines keep an even width all round, also on slanted and stretched numbers, and stay that way when the layer is turned or scaled.
- **Roster** puts the roster's number column in place of the digits (`{number}`), so each car in a [roster set](#roster-sets) gets its own number. A number stays centered where it was placed, however many digits it has.
- Seven fonts come with the app for numbers and lettering: Saira Condensed Black, Anton, Bebas Neue, Racing Sans One, Russo One, Alfa Slab One and Bungee, all under the SIL Open Font License (the license files are in the app's `fonts` folder). The Type tool can use them too.
- In the .psd, a number is a pixel layer for Photoshop and stays editable when the file is opened here again.

## Zones

Zones mark the parts of a template kept for something: the number boards, a windshield banner, the series' decals, or areas where nothing may go. They show over the 2D view in color and are not part of the export. Open the **Zones** tab beside Layers.

- **Number**, **Sponsor** and **Keep Clear** make a zone over the selection, or in the middle of the template when there is none. While the Zones tab is open, drag a zone to move it and drag its handles to resize it, or type its position and size.
- Clicking inside a number zone with the **Number** tool puts a number sized to fill the zone and centered in it. **Fill Number Zones** puts one in each number zone that has none, as one step.
- A number zone can carry a series' rules: **Min Height** for the digits (outlines not counted) and **Min Contrast** between the digits and their first outline, or the paint under them when they have none. 4.5:1 is the WCAG figure for text; the default is 3:1.
- **Check** tests the livery against the zones: a number layer in each number zone, the height and contrast rules, and no logo, text or number in a Keep Clear zone. The export window runs the same checks.
- **Zones From Template Blocks** (Layer menu, or **From Template** in the Zones tab) reads the sponsor and number blocks hidden in an iRacing template and makes a zone for each, paired with its twin on the other side of the car. The template's stock decals show whether a twin reads mirrored or upside down. LMU and ACC templates have no such blocks, so there the zones are drawn by hand.
- **Fit Logo to Zone** puts the active logo in the active zone (or the zone under it), as large as fits with a margin, and a copy in the zone's twin, flipped or turned to read the right way.
- The export checks warn about a layer that mostly falls where the template's export mask says the paint does not show (overspray), on any template that has an export mask.
- **Save for Template** keeps the zones for the template, and every new file from it starts with them. **Export...** saves them as a .json file for a league or team to share, and **Import...** loads one, scaled to the template's size.
- Zones are saved in the .psd, and move with the file on Image Size, Canvas Size, Crop and turns. **View > Show Zones** (Ctrl+;) hides them.

## Brand swatches

The Color tab keeps named groups of colors under the basic swatches: a sponsor's or team's colors, a series' palette.

- **New Group** makes an empty group in the file. **From Layer** makes one from the selected layer's colors: an SVG logo's own values, exactly, or the main colors of a PNG or other pixel layer.
- Click a swatch for the foreground color, Ctrl+click (Cmd+click) for the background, Alt+click to delete it, and double-click to name it. **+** on a group adds the foreground color. Double-click a group's name to rename it.
- Right-click a group, or click its **...** button, to add the selected layer's colors, export it, or delete it. **Add to Library** keeps a copy in the app, shown in every file; **Add to File** copies a library group into the open file.
- File groups are saved in the .psd. **Import...** reads Adobe Swatch Exchange (.ase, from Photoshop, Illustrator, InDesign and Affinity), Photoshop swatches (.aco) and GIMP and Krita palettes (.gpl). CMYK and Lab colors become their nearest RGB. **Export Swatches...** writes any of the three.
- **Brands...** opens Brand Colors, a built-in list of manufacturers', sponsors' and series' colors. Search by name, color or hex, or pick a category or a series (the brands that sponsored WEC, Formula 1, NASCAR Cup, IndyCar or MotoGP in 2026). Click a color for the foreground (Ctrl+click for the background); select brands (Ctrl and Shift for more than one) and choose **Add to File** or **Add to Library**, or double-click a brand to add it to the file. Each brand becomes a swatch group, with Pantone references in the names where the brand publishes them.
- **Car Paints...** (also Image > Factory Paint Colors) lists over 900 real factory paints from 23 makes (Porsche, BMW, Ferrari, Mercedes-AMG, Aston Martin, Corvette, Cadillac, Ford, Toyota, Lexus, Acura, Nissan and more) by name and paint code. **Paint Layer** paints the selected layer, or with a selection a new fill layer masked to it, and sets the finish: the spec map finish in iRacing, the region in LMU (set that region's material in LMU's livery showroom as the message says), the file finish in ACC (written to decals.json or sponsors.json by Export PNG). Colors are approximate.
- Each brand's sources are linked beside it, and each color's tooltip names its own. A brand's palette combines its sources, from the best down, leaving out another source's value for a color it already has. The sources: the brand's own guidelines; the flat colors of its logo, from its file on Wikimedia Commons or the [SVG Logos](https://github.com/gilbarbara/logos), [theSVG](https://thesvg.org), [car-brand-logos](https://github.com/vehiclespecs/brand-logos), [Car Logos Dataset](https://github.com/filippofilip95/car-logos-dataset) and [VectorLogoZone](https://www.vectorlogo.zone) sets; or a color reference ([Simple Icons](https://simpleicons.org), [brandcolors.net](https://brandcolors.net), the F1 team colors in [FastF1](https://github.com/theOehrly/Fast-F1), or a reference site checked against a second one); or, for brands with none of those, the icon of the brand's own website (through DuckDuckGo's icon service). The series sponsors come from the 2026 season's Wikipedia articles, team and series announcements, and [Behind the Jersey](https://github.com/Behind-the-Jersey/data) (CC BY 4.0). Brand names are used only to identify the colors; the trademarks belong to their owners.

## Team Set

One design, every driver or car of a team, each with its own number, name and flag:

1. **File > Team Set**. Add each driver: name, number and flag. The flag is a country code or name (FR, FRA or France, from [flag-icons](https://github.com/lipis/flag-icons), MIT), or **File...** for a picture of your own in any shape (PNG, JPEG or SVG). **Open CSV** or **Paste Table** read a spreadsheet with `number`, `driver 1`, `flag 1`, `team` columns.
2. **Endurance lineups**: up to six drivers in one car (LMU allows six), each car with its own number and an optional lineup name (Le Mans, Spa). Pick the drivers for each car from the team.
3. Place the names where you want them: type a driver's name (a row of names on a GT's roof rail, a stack on a prototype's door, one layer per driver or one for all), put it on the car, select it or its group, and pick its slot in **Team field** in the bar: a driver's flag and name, name or flag, every driver one per line, the race number or the team name. From then on each driver or car fills it in. **Add Race Numbers** puts linked numbers on the hood or nose, the roof and a prototype's fin. GT cars and prototypes carry no numbers on the doors; side numbers are for stock cars and stay off unless you tick them in Race Numbers on Car. **Add Name Boards** puts a board on each door and the team name on the windshield banner.
4. The bar at the bottom of the editor switches between drivers (or lineups): the arrows, the list, or Alt+Left and Alt+Right. Each driver's car shows in 2D and 3D. Moving a name, number or flag moves it for every driver. When one driver needs their own place (a very long name, a flag of another shape), select the layer or its group and tick **Unlink for this driver**, then move it; untick to put it back with the others. Switching is a step in the undo list.
5. **Accent color**: pick one of the design's colors, and give each driver or car its own. It replaces that color everywhere in the exported files.
6. Any text layer can hold a field: type `{number}`, `{driver 1}`, `{flag 1}`, `{team}` in curly brackets. For sponsors, make a group named `{sponsor}` with one layer per sponsor inside it, each named after the sponsor.
7. Export: each file is named after the team, the number and the lineup's name (or the driver's), so the versions are told apart. Two TGAs per driver or car for LMU, paint and spec map per iRacing ID, a folder with decals.png per car for ACC (`Customs\Liveries`), or a PNG per car. **A .zip for each driver** packs each one's files with install steps (and pictures of the car if ticked). **Fleet sheet** saves one image of every car from the 3/4 front.

The team, its flag pictures and the unlinked places are saved in the .psd with the design; the file itself always keeps the fields.

## Working with Photoshop

If you'd rather keep painting in Photoshop, the app can follow it:

- **Follow a file** (File > Follow Photoshop File, Ctrl+Shift+L): pick the TGA you export from Photoshop. Each time Photoshop writes it (and its `_region.tga`), the 3D view reloads.
- **Photoshop plugin** (experimental): File > Install Photoshop Live Link Plugin, then **Copy the plugin to Documents**, puts a UXP plugin in `Documents\Liveryhaus\Photoshop Plugin`. Load it with Adobe's UXP Developer Tool, open its panel in Photoshop and press Connect. It sends the livery and the Region group about a second after each change, and leaves the document unchanged.

## Tools

Move (V), Crop (C), Rectangular and Elliptical Marquee (M, Shift+M), Lasso and Polygonal Lasso (L, Shift+L), Magic Wand (W), Brush (B), Eraser (E), Clone Stamp (S), Paint Bucket (G), Gradient (Shift+G), Rectangle, Ellipse and Line (U, Shift+U cycles), Type and Number (T, Shift+T), Eyedropper (I), Hand (H or hold Space), Zoom (Z). A tool's key picks the first tool of its group; Shift with the key cycles through the group.

- Brush size `[` `]`, hardness `Shift+[` `Shift+]`, opacity with the number keys. Pen pressure changes the size.
- Paint directly on the car in 3D with the brush, eraser, bucket or eyedropper (Paint on car in the 3D toolbar).
- Click a layer's mask thumbnail to paint on the mask (black hides, white shows).
- **Move tool**: drag to move, Shift keeps to one axis, Alt+drag moves a copy, arrow keys nudge 1 px and Shift+arrows 10 px (a run of nudges is one undo step). **Auto-select** picks the layer or group under the pointer (Ctrl+click does it once when it's off). With **Transform controls** on, the layer's box has handles: dragging one starts Free Transform. **Smart guides** snap the layer's edges and center to the canvas, the selection and other layers, shown in magenta; hold Ctrl to move freely. The align buttons (and Edit > Align Layer) line the layer up with the selection, or with the canvas when there is none.
- **Free Transform** (Ctrl+T) scales, rotates and skews: drag a corner (Shift unlocks the proportions, Alt scales about the pivot), drag outside the box to rotate (Shift in 15° steps), Ctrl+drag a side to skew. The options bar takes exact X, Y, W, H, scale, angle and skew, and simple sums such as `250/2`. W and H stay in proportion while the link is on.
- **Pixel grid** (View > Pixel Grid): pixel edges drawn from 800% zoom up.
- Undo and redo (Ctrl+Z, Ctrl+Y or Cmd+Shift+Z) cover painting, layer changes and transforms.
- Layouts: 2D only, 2D + 3D, 3D only (Ctrl+1, Ctrl+2, Ctrl+3).
- **Pop Out** in the 3D toolbar (or View > 3D View in Its Own Window) moves the 3D view to a window of its own, for a second screen. **Keep on Top** keeps that window above the others. **Dock**, or closing the window, puts the view back.

### Selections

- Every selection tool has New, Add, Subtract and Intersect in its options bar. Shift adds and Alt subtracts while you drag, as in Photoshop and GIMP.
- Polygonal Lasso: click the corners; click the first point, double-click or press Enter to close; Backspace removes the last point, Esc cancels.
- Magic Wand: pick by color, with tolerance and Contiguous. **Sample: UV islands** selects a whole panel of the car in one click (from the template's mask layer, or from the 3D model's UVs). With Paint on car on, clicking the 3D car with the Magic Wand selects that panel, and the car is shaded outside the selection.
- **Select > Color Range** selects every pixel close to a color, anywhere (GIMP's Select by Color). **Layer Transparency** selects a layer's pixels.
- **Select > Feather, Grow, Shrink, Border, Smooth** change the selection's edge.

### Filters and adjustment layers

- **Filter** menu: Gaussian Blur, Motion Blur, Sharpen (Unsharp Mask), Add Noise, Pixelate, Color to Alpha, and under Adjustments Hue / Saturation (Ctrl+U), Brightness / Contrast, Levels (Ctrl+L), Colorize, Posterize, Threshold, Desaturate, Invert. Filters with settings preview live on the canvas and in 3D before you apply them. They work on the layer or mask being edited, inside the selection if there is one. **Repeat Last Filter** is Ctrl+Alt+F.
- **Layer > New Adjustment Layer**: Hue / Saturation, Brightness / Contrast, Levels, Invert. They change everything below them without touching the pixels, stay editable in the layer properties, and are saved in the .psd as Photoshop adjustment layers. A selection becomes the adjustment's mask.
- **Layer > New Pattern Layer**: carbon fiber, honeycomb, checkers, diagonal stripes, pinstripes, polka dots, chevrons, camouflage, digital camo, grain and halftone fade, scaled, rotated and colored, filling the selection or the whole template.

### Painting aids (from Krita and GIMP)

- **Symmetry** (Shift+Y, or the Symmetry box in the brush options): left/right, top/bottom or four ways, around an axis you can move, or **Car sides** (see [Both sides of the car](#both-sides-of-the-car)).
- **Lock transparency** (/ or the lock icon in the layer properties): paint only where the layer already has pixels, as Photoshop's lock and Krita's alpha lock do.
- **Smoothing** slider for the brush and eraser: steadies the line for long, clean stripes.
- **Clone Stamp** (S): Alt+click sets the source, then paint. **All layers** copies what you see; off, it copies from the layer you paint on.
- **Grid** (Ctrl+'), **Snap to grid** (Ctrl+Shift+'), **View > Grid Size**.
- **Rotate and mirror the view** without changing the image: Ctrl+Alt+Left and Right turn it in 15° steps, Ctrl+Alt+Up resets, View > Mirror View flips it. Painting follows the rotated view.
- **History** tab: every step, click one to go back to it.

On macOS use Cmd where this page says Ctrl.

More tools for liveries, for LMU, iRacing and ACC alike:

- **Edit > Corner Pin**: handles on the active logo's four corners, dragged one at a time, so it can taper to fit a fin, a wing or a door that narrows. Press Enter when done. The logo keeps its original, so it stays sharp, and moving or scaling it later keeps the pin. A pinned smart object is saved in the .psd as a perspective distort, which Photoshop opens as one too. **Edit > Remove Corner Pin** takes it off. Logos wrapped on the 3D car follow the car instead.
- **Layer > Separate Colors Into Layers**: the main colors of a flat picture (a paint imported from the game, a baked logo) become one layer each, in a group above it, so each can be changed on its own. Edges and shading stay with the nearest color. The original is hidden under the group.
- **Layer > Neon Glow**: a glow around the layer in its own main color, painted into the livery (no sim has a paint that gives off light). On iRacing the layer also gets the Neon spec finish. Pick it again to take the glow off.
- **Layer > Vanta Black**: the layer goes black (a black Color Overlay, so the artwork is kept) with a fully rough finish and no clear coat: the Flat black finish on iRacing, the region set to Matte on LMU. ACC has one finish per file, so set Matte when exporting.
- **Layer > Preset Design Elements and Shapes**: 95 preset shapes in two colors you pick (basic shapes, stars and bursts, arrows and chevrons, design elements such as flames, swooshes, shards, checkered and halftone fades, and gradients), placed as SVG logos in 2D or by clicking the 3D car. The Car layouts tab has ready-made layouts worked out on the loaded 3D car and drawn into the template as one layer you can edit again: center stripes, a side stripe, level and diagonal two-tone, a hockey stick, and a chevron, with an optional pinstripe. Works the same for LMU, iRacing, and ACC.
- **Layer > Starter Graphics**: 40 generic racing shapes (roundels, number plates, stripes, chevrons, flames, wreaths...) placed as SVG logos, to scale freely and recolor with Logo Colors.

- **Layer > Fade**: the layer breaks up toward one side, as halftone dots, bars, scanlines or a torn edge, drawn into the layer's mask so the layer stays whole and finishes follow the fade. **Glitch** cuts the end into shifted rows that drop out (with an optional color split); it moves pixels, so it makes a new layer and hides the original under it. Torn edge and glitch have **New pattern** for another random one.
- **Layer > Row Logos in Group**: the logos in the selected group go in one line, side by side or one above another, with even gaps and the same visible height (measured from their pixels, so a wide wordmark and a round crest look the same size). They fill the selection, else the active zone, else the box they are in now. Text layers are moved, not scaled.

## File formats

| | Open | Save / export |
| --- | --- | --- |
| Photoshop .psd | Yes, with layers | Yes, with layers |
| .tga | Yes (with its `_region.tga`) | Livery and region map, 32-bit uncompressed |
| .png, .jpg, .webp | Yes | Yes (File > Export Livery Image, or Export Image in image mode) |
| .svg | Yes (as a new image, or placed as a logo) | Inside a .psd, as a vector smart object |
| .pdf, .ai | Yes (the first page as a new image at 300 ppi, or placed as a logo) | Inside a .psd, as a vector smart object |
| .bmp, .gif | Yes | No |
| 3D view | | .png screenshot, 3840 x 2160; Photo Mode .png up to 3840 x 2160 and contact sheet; turntable and build timelapse .mp4 or .gif; approval sheet .png; comparison .png |
| Versions | From the Versions tab | `<name> versions` folder: .psd, .png and a `versions.json` list |
| .csv, .tsv | Roster table | |
| Zones .json | Zones tab > Import... | Zones tab > Export... |
| Swatches .ase, .aco, .gpl | Color tab > Import... | A swatch group's Export Swatches... |

## Current limits

- Text layers from Photoshop show as they were rendered; editing their text needs Photoshop, and roster fields work only in text made here. Text added in this app stays editable here, after a save and reopen too, unless Photoshop changed its size. Painting on a text layer turns it into pixels (undo brings the text back).
- Smart objects whose file is an SVG, PDF, AI, PNG, JPG, WebP, GIF, BMP or PSD open as logos with their original. Others (warped or filtered ones, or other file types) keep their rendered pixels. A PDF that Photoshop placed cropped to its artwork is cropped the same way here. Vector shapes are kept as long as their layer isn't painted on.
- SVG logos are drawn by the app's Chromium engine, as a browser draws an SVG used as an image: it can't load linked files or web fonts. Text in an SVG uses the fonts installed on the machine, so convert text to outlines in Illustrator or Inkscape before sharing a logo. The same goes for text in a PDF whose font isn't embedded.
- Layer effects supported: Color Overlay, Stroke, Gradient Overlay, Pattern Overlay, Drop Shadow. Others are kept in the file but not drawn.
- 8-bit RGB documents only, the format LMU's and iRacing's templates use.
- Adjustment layers from Photoshop other than the four above (Curves, Color Balance and others) are kept in the file but not drawn.
- The iRacing export is untested in the sim itself: check the files load before relying on them.
- The Photoshop plugin is untested on a real Photoshop install.
- A logo wrapped across a very sharp edge (over 80° from where it was placed) fades out there rather than bending round it.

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

## License

Liveryhaus is proprietary software: all rights reserved. You may view the code and use official builds, but not copy, modify or redistribute it without permission. See [LICENSE](LICENSE). Third-party libraries, fonts and logos keep their own licenses, listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). The privacy notice is in [PRIVACY.md](PRIVACY.md).
