# Capturing a car for the 3D view

LMU's car files are encrypted, so Apex Livery Studio can't read the cars. This is the fallback while there is no export from Studio 397: put a coded pattern livery on a car in LMU, take screenshots all round it, and rebuild the car from them. Every small square on the pattern is a marker that says which spot of the livery template it is, so the rebuilt car lines up with the template.

First car: **Porsche 911 GT3 R LMGT3 (2025)**, template `Template_GT3_Porsche911LMGT3R_2025.psd`.

## Files

- `pb_capture_porsche911_2025.tga`: the pattern livery (2,660 markers in three sizes; small parts get the small ones).
- `pb_capture_porsche911_2025_region.tga`: region map, all black, so the whole car is base paint.
- `pb_capture_porsche911_2025_preview.png`: the pattern with the template's wireframe over it. Red marks the few thin strips too narrow for a marker.

## 1. Load the pattern

1. Copy both `.tga` files into `...\steamapps\common\Le Mans Ultimate\UserData\Liveries`.
2. In the showroom, pick the Porsche 911 GT3 R LMGT3 (2025) and apply `pb_capture_porsche911_2025` as its custom livery, as you would one of yours.
3. Set the base paint finish to the flattest one LMU offers (matte if there is one). Shine is what makes markers hard to read.
4. If the game puts a race number or stickers on the car, leave them: they only cover a few markers.

## 2. Game settings

- Resolution: 4K (3840 x 2160) if your monitor or DSR/VSR allows it, otherwise the highest you have. Below 1440p the far-off markers stop reading.
- Texture quality: maximum.
- Off: motion blur, depth of field, film grain, chromatic aberration, lens flare, vignette, sharpening.
- Hide the HUD and menus in the shots if the showroom lets you.
- Lighting: the most even, flattest option. Avoid a bright light reflecting straight off the panel you're shooting.

## 3. Test shots first (5 minutes)

Before the full set, send me these 4 screenshots so I can check the markers read in LMU's lighting:

1. The whole car from the side, filling the width of the screen.
2. The whole car from a front 3/4 view.
3. A close-up of a door mirror.
4. A close-up of the rear wing.

Steam screenshots (F12) are fine, JPG or PNG.

## 4. The full set (about 150 screenshots)

Keep the car, livery, paint finish and lighting the same for the whole set. Move the camera about 10 to 15 degrees between shots, so each shot shares most of what it sees with the one before.

**Three rings round the car**, whole car in frame and as big as it fits:
- Ring 1, door-mirror height: 24 to 36 shots, all the way round.
- Ring 2, low (bumper height, looking slightly up): 24 shots. This is for the splitter, sills and diffuser.
- Ring 3, high (above the roof, looking down at about 45 degrees): 24 shots. This is for the roof, bonnet, engine cover and the top of the wing.

**Close-ups**, each from 2 or 3 angles, about 50 shots in all:
- Front splitter, front bumper, headlights, bonnet and its vents, canards
- Both door mirrors, front and back
- Windscreen pillars and roof edges
- Both sills and doors
- All four wheel arches
- Rear wing: top, underside, both endplates and the swan-neck mounts
- Rear deck, rear bumper, diffuser

Moving the camera closer is better than zooming in. Zooming is fine where you can't get closer.

If the showroom camera can't get high or low enough for a ring, take what it allows and tell me. Replays with a free camera are the fallback.

## 5. Send

Zip the screenshots and upload them here. If one zip is too big, split them by ring and close-ups.

## For developers

- `tools/capture/markers.py`: the 6x6 marker dictionary (`dictionary_6x6.json`, 4,096 codes; every code differs from every other code, in any rotation or mirror image, by at least 7 bits).
- `tools/capture/make_pattern.py`: makes a car's pattern from its template's Mask (Disable for export) layer: 64 px cells on a grid, then 40 and 32 px cells packed into what's left.
- `tools/capture/detect.py`: reads the markers in screenshots, also on mirrored UV islands, and writes each corner's image and template position (`--json`), the input to the reconstruction.
- `tools/capture/layouts/`: each car's marker layout, so screenshots can be read without the template.

Tested on renders of the pattern on a test model at 4K: markers read through gloss highlights and on curved and mirrored panels; JPG screenshots read as well as PNG.

Requirements: `pip install -r tools/capture/requirements.txt`.
