LMU Paint Booth | 58 GLBs, 36 vehicles

This is a private integration handoff from the Paint Booth preview. Each GLB
is self-contained. Use catalog.json to build a vehicle selector. Read file
relative to the models directory. Use source as the unique ID and
group by vehicleFolder. Show name, year, category and the ELMS variant where
applicable. Several configurations share a model name and year. Keep them
separate. The template field is the matching PSD filename for reference.

Paint setup for Three.js
Load each GLB with GLTFLoader. The paint array lists exact material names.
Use paintMaterialIndices for original glTF material slots if the importer
renames them. Some cars have two paint materials, and the slot is not always
1. Replace only those paint surfaces. Use TEXCOORD_0 with flipY false and
sRGB for the color texture. Do not generate a new UV layout. The preview
uses a 4096 x 4096 paint document and rotates the scene root by +90 degrees
around Y for its +X forward camera convention. The files retain source axes.

The Ferrari and Aston examples include XITE artwork, and one Corvette
includes its reference livery. The remaining 55 use the source materials.
The preview's neutral paint, studio lighting and region shader are app
settings. No XCF, PSD, Blender, game archive or separate UV image is needed
to load the models. Guide references in the catalog describe the preview.
Check each glbSha256 or run sha256sum -c SHA256SUMS from the models directory.

Provenance
Known Enemies, LMU Livery Studio 3.3
https://www.knownenemies.com/livery-studio
These are third-party conversions. Original LMU car.mas geometry has not
been independently verified. The included MIT notice covers Studio software.
Game assets and artwork remain with their respective owners. Keep the assets
and custom paint private until redistribution rights have been established.
