# Liveryhaus

A desktop livery editor for Le Mans Ultimate, with an iRacing side, that also works as a standalone photo editor. It
is built like Photoshop, with a live 3D view of the car next to the 2D file being edited.

## What it does

- Opens the layered template PSDs that LMU ships and exports what LMU reads: the livery as `<name>.tga` and a second
  `<name>_region.tga` in red, green, blue, white and black (the material map).
- Saves and exports .psd and .tga, plus .png, .jpg and the other common image formats.
- Shows the car in 3D while the 2D file is edited, and updates as you paint.
- Places shapes and logos directly on the 3D car, either wrapped to the car's contours or flat. Whatever is placed in
  3D appears in the 2D file. You can design in 2D, in 3D, or both at once, and everything stays in sync.
- Takes SVG, PDF, Illustrator and PNG logos, with precise tools for moving, scaling and turning them.
- Has a Photo Mode (`three/photo.ts`, `ui/PhotoMode.tsx`, `Viewer.renderPhoto`): scenes, camera angles, lens, depth of field,
  PNG up to 4K and a four angle contact sheet. The share package's pictures use its settings. Its Video tab records
  showcase videos (`editor/showcase.ts` frame plans, `Editor.recordShowcase`, `Viewer.beginCapture`/`captureFrame`,
  `io/videoWriter.ts`): a 360 degree turntable framed for every turn, or a build timelapse of the saved versions
  (cross faded on the 3D texture, region map switched halfway), as MP4 (WebCodecs H.264, else VP9 or AV1, muxed by
  mp4-muxer) or GIF (gifenc), offline.
- Shows tire lettering on the 3D car, in Photo Mode, and in videos (Tires in the Car panel and Photo Mode;
  `three/tireBrand.ts`, `three/tireFit.ts`): the game's own tire for the car by default (LMU: Michelin on Hypercars,
  LMP3s, and GTEs, Goodyear on LMGT3s and LMP2s; ACC: Pirelli; iRacing: Goodyear on stock cars, else Michelin), another
  brand, or plain. LMU Hypercars get Michelin's color-coded bands as on the real tires and in LMU (Michelin Man on a yellow tab,
  blue MICHELIN band, then PILOT SPORT and the compound letter on the compound's color: soft white, medium yellow, the
  default, hard red, wet light blue; Compound setting; two repeats per side). Only the preview: the games draw their own tires and a livery can't change them. Each wheel's
  center, axle, and radii come from the tire's vertices (tires merged into one part are split), and the shader letters
  the sidewalls in polar coordinates, so it needs no tire UVs and works for any game's models.
- Paints both sides of the car at once, or copies one side onto the other. The 3D view can move to a second screen.
- Copies a logo, text, number, shape or group to the same place on the other side of the car (Layer > Copy Layer to
  Other Side, or Other side in the 3D view), reading the right way round, or as a mirror image. The car's width axis
  is found from the model (`three/carWidth.ts`), so it works however the model is turned.
- Has Photoshop's Layer Style dialog (double-click a layer, the fx button in the Layers panel, or Layer > Layer Style;
  `ui/LayerStyleDialog.tsx`, `editor/layerStyle.ts`, drawn by `doc/effects.ts` with `doc/effectsMath.ts`): Bevel and
  Emboss, Stroke (color, gradient or pattern), Inner Shadow, Inner Glow, Satin, Color, Gradient and Pattern Overlay,
  Outer Glow, Drop Shadow, Fill Opacity, ready-made styles, and copy, paste and clear. Styles are ag-psd's layer effects,
  so they save as Photoshop's own; patterns used are written into the PSD. Pattern Overlay offers the New Pattern Layer
  tiles in any colors, patterns from the PSD, and any picture. On a logo wrapped on the car the style is drawn on the
  flat logo and then wrapped (`setStyledDecalRenderer`, `Editor.styledDecal`), so a stroke follows the logo across
  template seams. Groups' own layer styles are not drawn yet.
- Has Search Commands (Help menu, Ctrl+K, Cmd+K on a Mac; `ui/CommandSearch.tsx`, `src/shared/commandSearch.ts`): finds any
  app menu command or toolbox tool by name, menu, or another common name ("preferences" finds Settings), shows its
  shortcut the way the system writes it, lists recent commands first, and runs the menu item itself (`menu:commands`
  and `menu:run` in `src/main/index.ts`), so new menu items show up with no extra work.
- Has features found in Krita and GIMP (selections, filters, adjustment layers, painting aids).
- Starts new work from existing templates (LMU's, iRacing's, or the user's own library).
- Knows which car an LMU template is for (`three/carCatalog.ts`, made from `models/catalog.json` by
  `tools/gen_car_catalog.py`) and loads that car's 3D model. A file whose name says nothing is matched by its
  wireframe layer (`three/templatePrints.ts`, made by `tools/gen_template_prints.mjs` from the 62 templates).
- Moves a livery onto a newer version of its template, showing what changed in the layers and the UV layout. When the
  layout was redrawn, the paint is carried through the old and new 3D cars (`editor/uvTransfer.ts`: old UV to 3D point
  to new UV), for any game's models.
- Moves a livery to another car or another game (File > Move Livery to Another Car, `editor/moveLivery.ts`,
  `ui/MoveLiveryDialog.tsx`): the design layers go into the other car's template, carried through the two 3D cars.
  `fitCars` in `uvTransfer.ts` turns (any of 24 axis turns, never a mirror) and stretches the new car over the old one,
  so models from other games (Z up, centimeters, facing the other way) line up. Works for a flat iRacing paint (TGA).
- Has Seam Check (Layer menu, or Seams in the 3D view; `editor/seamCheck.ts`, `ui/SeamCheckDialog.tsx`): finds the
  model's UV seams (edges of the car that lie in two places on the template), reads the livery just inside both sides
  and marks in red on the 3D car where the design breaks (`Viewer.setSeamOverlay`; left out of screenshots and photos).
  A seam where one side is one color all along and the other differs all along (black trim, a two-tone split) is a
  panel edge, not a break. Show turns the 3D view to a seam. Fix (one seam or all) wraps flat logos, shapes and type
  that cross the seam to the car (`setLogoWrap`), then carries plain paint (stripes, color blocks) across through the
  3D car on a new "Seam fix" layer above the design, only where the two sides differ, fading into the other side over
  the fix width. Works from the model's triangles alone, so it is the same for LMU, iRacing and ACC.
- Lets a layer carry a finish that writes LMU's region map or iRacing's spec map where the layer shows.
- Has a Pen tool (P, `ui/penTool.ts`, `editor/vectorPath.ts`): click for corners, drag for curves, click the first point
  to close. A shape is a placed SVG layer whose markup is only path elements with absolute M, L, C and Z, and the
  anchors are read back from each path's d, so it saves in the PSD as a smart object and moves, scales and wraps like
  any logo. With the Pen tool on such a layer its points and handles can be dragged, added (click a line), removed
  (Delete) or switched between corner and curve (Alt-click), and its fill and stroke changed. File > Place SVG as
  Shapes (`editor/svgShapes.ts`) and Layer > Logo > Make Shapes Editable bring an SVG's shapes in the same form;
  gradients, pictures, type, masks and clipping that cuts something off are refused with a message. Logo tracing
  writes the same form.
- Links copies of a logo (`PixelLayer.logoLink`, `editor/linkedLogos.ts`, saved in the PSD's XMP by layer id): Duplicate
  Layer and Copy Layer to Other Side link the copy with its original, and Layer > Logo > Link Copies of This Logo
  links every placed logo using the same file. Replace Contents, Change SVG Colors, Sharpen Logo, Pen tool edits and
  any resize (Free Transform, the size field, the mouse wheel on the car) go to every copy as one undo step; each copy
  keeps its own place, angle, flip and wrap, and grows by the same share. Locked copies are left alone. Unlink in the
  Layers panel or Layer > Logo > Unlink This Copy. Team Set cars share the design, so they get the change too.
- Sets text on an arc (bent up or down, up to a full circle), still editable as text.
- Has a Number tool for race numbers: bundled fonts, outlines, slant, shadow, and the roster's number per car.
- Has Race Numbers on Car (Layer menu, `editor/raceNumbers.ts`, `ui/RaceNumbersDialog.tsx`): one number placed in one step
  at the sides, hood or nose, roof and a prototype's fin, found from the car's parts on the 3D model and kept off creases,
  openings and parts over the body. The layers are linked race numbers (`TextData.link`): editing one edits all. A
  number can sit on a plate or roundel (`TextData.panel`).
- Has Team Set (File menu, `ui/TeamSetDialog.tsx`, `ui/TeamBar.tsx`, `editor/team.ts`, `editor/roster.ts`): a team of drivers
  (name, number, flag as a country or the user's own picture) or endurance lineups of up to six drivers per car (LMU allows six), kept
  in the PSD's XMP (`doc.team`) and turned into roster rows that fill the design's `{field}` text layers. The bar over
  the editor shows one driver at a time (`Editor.showTeamProfile`, an undo step): the field layers are filled in place
  and, when left, a move goes to every driver unless the layer is unlinked for that driver (`PixelLayer.teamPlacement`,
  saved by layer id). Saving always writes the fields (`withBaseDesign`). The user places their own name rail or stack
  and makes it a field from the bar (Team field, `Editor.useForTeam`, `teamSlots`); Hank had Autoset removed (it missed
  on too many models). Numbers never go on GT or prototype doors by default (side numbers are for stock cars only).
  Race numbers, door name boards and the windshield team name are still placed on the 3D car (`NAME_SPOTS`,
  `Editor.placeTeamText`). File names add the lineup's (or driver's) name. Flags are drawn by plain
  type from flag markers (`editor/flags.ts`, flag-icons SVGs). Exports each driver or car for LMU, iRacing, ACC
  (`<name>/decals.png`) or PNG, with a .zip per car and a per-car accent color through a Livery Colors session.
- Has zones on the template (number, sponsor, keep clear) with a series' number height and contrast rules, checked before export and kept per template.
- Has Livery Colors (Image menu, Ctrl+Alt+K, `editor/liveryColors.ts`): lists the colors of every shown, unlocked
  design layer (paint pixels, logos, SVGs, text and fills, never the region or spec map) and swaps any of them for
  another everywhere at once, or recolors the livery from a palette (file, library or brand colors), previewed in
  2D and 3D, as one undo step. Shading and antialiased edges move with their colors. Locked layers keep theirs.
  The dialog's Paint only choice (the default) keeps logos and text: text layers and placed logos are left alone
  (`isLogoOrText` in Editor.ts; Pen tool, built-in shapes, starter graphics and stripes still change), and logos and
  lettering painted into a flat layer (stock liveries) are found by `detailMask` (small shapes in a shade of their own,
  not paint showing between stripes) and keep their colors. Everything changes them too, as Team Set's accent does.
- Has Sharpen Logo (Layer > Logo, or Sharpen on a picture logo, `editor/trace/traceLogo.ts`, `ui/DialogsImage.tsx`): a small
  or blurry logo picture (a JPEG or PNG off a web page) is traced into a SVG of one path per color, with the background
  found from the picture's edges and removed, the same color inside the logo kept in plates and cleared in holes, edges
  placed from the antialiasing and square corners put back. Fully offline, no DOM in the tracer (unit tested in Node).
  The layer keeps its place, turn, corner pin and wrap on the car, so it works the same for LMU, iRacing and ACC. Its
  SVGs are the form the pen tool reads and edits: path elements directly under the root, absolute M, L, C and Z.
- Has Texture Sharpness on Car (View menu, Sharpness in the 3D bar; `three/texelDensity.ts`, `editor/sharpness.ts`,
  `ui/SharpnessPanel.tsx`): the car is colored by how many of the file's pixels cover each centimeter (the fewest in
  any direction, worked out per pixel in the livery shader from screen derivatives) against the car's median, red
  softer, blue sharper, with a faint 64 pixel checker. Picture logos (PNG, JPEG) drawn bigger than their own pixels
  lower it where they sit (a logo map texture), and the key lists them with the picture width that would match the
  template there and a Sharpen button. SVG, PDF and type never limit it. Same for LMU, iRacing and ACC.
- Has Factory Paint Colors (Image menu, Car Paints... in Swatches, `editor/carPaints.ts`, `ui/CarPaintsDialog.tsx`): real
  factory paints by make (900+, 23 makes) with paint codes and a source page each, made by `tools/car_paints` (its README). Painting one
  sets the finish its type needs: iRacing's spec map preset, LMU's region (only black can be metallic; matte and
  satin go in blue, chrome in green) and that region's material in the 3D view, or ACC's file material, written to
  decals.json or sponsors.json by Export PNG. With a selection the paint goes on a new fill layer masked to it.
- Has brand swatch groups in the file or the app's library, read and written as .ase, .aco and .gpl, and taken from a logo layer.
- Has a Logo and Palette Library (File menu, `ui/LogoLibraryDialog.tsx`): saved logos sorted by company with a
  file per variant in Documents/Liveryhaus/Logos (`src/main/logoLibrary.ts`), built-in logos in
  `resources/brand-logos` (same layout, see its README), logo packs imported as a .zip or folder, and palettes tied
  to a company (library swatch groups with `company`) next to the company's built-in brand colors.
- Has Import Pack (template gallery, File > Import Asset Packs..., `src/main/assetPacks.ts`, routes in
  `assetPacksCore.ts`, zips streamed by `zipStream.ts`): one or more .zip parts (or folders) whose car models go to
  Documents/Liveryhaus/Car Models, blank LMU templates to LMU Templates, stock liveries to Stock Liveries, ACC car
  folders to ACC, other .psd files to Templates, and Logos/COMPANY/FILE plus company-palettes.json to the logo
  library. Files with a checksum in their list are checked as they are written. `bundled.ts` lists the imported
  models and templates after the bundled ones, so a build without bundled assets works after an import.
- Has Preset Design Elements and Shapes (Layer menu, formerly Stripes and Two-Tone; `editor/stripes.ts`, `ui/StripesDialog.tsx`): center stripes, side stripes,
  level and diagonal two-tone, hockey stick and chevron, worked out on the loaded 3D car (along its length, height and
  center line) and drawn into the template through the UVs as one layer that can be edited again (`PixelLayer.stripes`,
  saved in the PSD's XMP). Needs a car loaded; works the same for LMU, iRacing and ACC. The same menu item opens
  `ui/PresetsDialog.tsx`: 95 shapes drawn in `editor/presetShapes.ts` (basic shapes, stars and bursts, arrows and
  chevrons, design elements, gradients), each an SVG in two picked colors placed as an SVG logo, in 2D or by
  clicking the 3D car. On LMU, a preset layer goes under the template's number boards and stickers
  (`editor/overlayParts.ts`). Draw new presets from geometry; don't copy another game's artwork.
- Has a built-in list of brand colors (`brandColorData.ts`), each color with a named source; add brands and colors only with a source link, through `tools/brand_colours/` (its README).
- Makes iRacing liveries: paint, spec map and the file names iRacing reads. Live in iRacing (`iracing/livePreview.ts`,
  `src/main/iracingLive.ts`) writes them to the paint folder after each change, with a backup of what was there.
- Ports of Clearcoat features (its developer agreed): car patterns from iRacing templates (`iracing/carPatterns.ts`),
  spec map finish textures, weathering and ghost layers (`iracing/specTexture.ts`), fades (`editor/fade.ts`), Row
  (`editor/rowLayout.ts`), template zones (`editor/templateZones.ts`), corner pin (`editor/cornerPin.ts`, stored as
  `LayerSource.pin`), color separation (`editor/separate.ts`), starter graphics (`editor/starterGraphics.ts`). New
  editing features must work for LMU, iRacing and ACC unless the game makes it impossible; say why where it does.
- Has an ACC side (Assetto Corsa Competizione): the template gallery's ACC tab lists every ACC car
  (`src/shared/accCars.ts`, by carModelType) and imports the user's own .psd template and 3D model per car into
  Documents/Liveryhaus/ACC (`src/main/acc.ts`). The model loads with that car's template. Install in ACC (toolbar, File menu, Ctrl+E on an ACC file;
  `installAccLivery` in `src/shared/accCustoms.ts`, Customs found by `src/main/accInstall.ts`) writes
  Customs\Liveries\<name>\decals.png (or sponsors.png) with its finish .json, writes or updates the car file in
  Customs\Cars (UTF-16LE, no BOM, ACC's key order; an existing file for the same livery keeps its colors and rims, one
  for another livery is never overwritten) and removes ACC's DDS copies of the old picture (decals_0.dds, decals_1.dds).
  Team Set into Customs\Liveries and ACC share packages (laid out as Customs/) write car files too. Never bundle or
  download ACC templates or models: Kunos has not published them for reuse and the ACC EULA bars extracting them.
- Adds features that answer common complaints from livery designers, and key features of the tools used to design
  NASCAR liveries: export checks, locked template parts, approval sheets, roster sets, named versions to compare.
- Has a Livery Assistant (Layer menu, off by default in Settings): a livery described in words becomes normal layers
  (vector shapes, type, numbers, masks cut to car parts) in one group. The AI is the user's choice: a model on this
  computer (Ollama, LM Studio), a service with their own key (Gemini, Groq, OpenRouter, OpenAI, Anthropic, any
  OpenAI-compatible one), or Claude Desktop / Claude Code through the Claude link, a local MCP server on 127.0.0.1
  with a token. While it is off nothing calls the network. Never ship an API key; keys are kept with safeStorage.
- Has Liveryhaus Pro (`src/shared/license.ts`, `src/main/license.ts`, `src/main/licenseCore.ts`, `ui/LicenseDialogs.tsx`):
  a one-time license sold through Polar (merchant of record). The app activates, checks and signs out keys through
  Polar's public customer-portal license API (no token; never add a Polar access token anywhere), keeps the result in
  a signed file in userData, and works offline for 180 days after the last check. `editor.requirePro(feature)` gates
  only 3D painting and placing, Photo Mode, Team Set and Livery Assistant with the Claude link (the owner's list; Preset Design Elements and Shapes,
  Race Numbers, Livery Colors, Copy to Other Side and Update Template stay free), and opens the Unlock Pro prompt. Exporting is never gated. The paywall is
  off (`STORE.paywallEnabled = false`) until the owner says to turn it on, and alpha and beta builds never paywall
  anything whatever that switch says (`paywallForStage`, keyed on `RELEASE_STAGE`); only the full release can. Test with `tools/license-mock/server.mjs`
  and the LIVERYHAUS_LICENSE_API / LIVERYHAUS_ORG_ID / LIVERYHAUS_BENEFIT_ID / LIVERYHAUS_PAYWALL env vars, which only
  work when running from source.
- Alpha and beta builds stop running after `TEST_BUILD_LAST_DAY` in `src/shared/releaseStage.ts` (now 2027-01-15,
  Hank's date): at launch they show where to download a newer build (`DOWNLOAD_PAGE`) and quit (`src/main/buildExpiry.ts`).
  Move the date for each new test round. The full release never expires and never calls the network for this.
  Against a clock set back (`src/main/buildClock.ts`): the date comes from the Date header of HTTPS servers (GitHub,
  Polar, the download page) through Node's own fetch first (it ignores certificates added to the computer); a signed
  file in userData (`test-build-clock.json`, the license's device secret, `src/main/deviceSecret.ts`) keeps the latest
  time seen, which time never goes back from; and without an online date for 7 days or 40 launches (or on a first
  launch) the app asks to go online before it opens. With a good saved state the window opens at once and the online
  check runs behind it. LIVERYHAUS_TODAY fakes the date and LIVERYHAUS_OFFLINE=1 fakes no network, from source only.
- Runs on Windows and macOS.

## Rules from the owner

- Every layer looks aligned to the pixel grid, but transforms are lossless. Rotating a logo 10° twenty times, or
  scaling it down and back up, must not lose quality, and the user never has to import the logo again to get it back.
- The tools for moving logos have to be exact.
- No AI-sounding labels in the app's text or the docs. Example of what was removed: "SVG logos stay sharp at any
  size". Write labels, hints and messages plainly.
- No em dashes in any text you write (app text, docs, comments, commit messages) unless absolutely necessary.

## Stack and layout

Electron, electron-vite, React, TypeScript, three.js, ag-psd, electron-builder.

- `src/main/`: the Electron main process (menus, file dialogs, file writes, finding LMU and iRacing folders).
- `src/preload/`, `src/shared/ipc.ts`: the bridge between the main process and the app, and the settings types.
- `src/renderer/src/doc/`: the layered document and the compositor.
- `src/renderer/src/editor/`: the editor (`Editor.ts`), tools, history, transforms, text, export checks, roster.
- `src/renderer/src/io/`: PSD, TGA and image reading and writing.
- `src/renderer/src/three/`: the 3D view, car models and logos placed on the car.
- `src/renderer/src/ui/`: the React interface.
- `resources/photoshop-plugin/`: a Photoshop plugin that sends the livery to the app.

`npm run dev` runs the app, `npm run typecheck` checks types, `npm test` runs the tests in `tests/`, `npm run build` builds it. A push to `main` or a
`claude/**` branch builds the Windows and macOS installers and publishes them as a `<stage>-<n>` pre-release, where `<stage>` comes from `src/shared/releaseStage.ts` (now `alpha`; the About box reads it too) and `<n>` is the workflow run number. Older releases are tagged `beta-<n>` and are left as they are. The README doesn't name the stage, so it needs no edit when the stage changes. Each build's version is `0.1.<n>` (set by the workflow, package.json stays 0.1.0). Builds from `main` also go into the `update-feed-<stage>` release that the in-app updater reads (`src/main/updater.ts`, `src/main/updateFeed.ts`): the Windows installer updates itself, macOS (not code signed) and the portable exe get a prompt that opens the download page.

## Private beta assets

Keep the GLBs and blank LMU templates bundled in private beta builds so a Mac with no LMU installation can use the editor offline. The stock livery PSDs (653 files, 4.9 GB) are outside this bundle because GitHub release files are limited to 2 GB; the hook bundles only their list and pictures (resources/stock-liveries, checked against scripts/stock-previews.sha256), and the app's Stock liveries tab installs the PSDs once from the pinned commit in src/main/stockLiveries.ts, after which they open offline. To move to a new stock archive commit, change it in both files and regenerate stock-previews.sha256. The electron-builder afterPack hook in scripts/private-beta.cjs copies the 58 GLBs and verifies 62 blank PSDs from the pinned template feed before signing. Keep the hook when updating the beta. Before sharing with friends or building for the public, set LMU_NO_PRIVATE_ASSETS=1 and verify that fleet and blank-templates are absent from the packaged resources. Keep private assets and history out of the separate public repo.
