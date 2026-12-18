# Built-in brand logos

A folder per company with a file per logo variant, read by the Logo and Palette Library
(`src/main/logoLibrary.ts`):

    brand-logos/Mobil 1/Primary.svg
    brand-logos/Mobil 1/White.svg

- Name each company folder exactly as the brand's `name` in `src/renderer/src/editor/brandColorData.ts`, so the
  library shows the company's logos next to its built-in colors.
- The file name (without the extension) is the variant's name. Files can be svg, pdf, ai, png, jpg, webp, gif, bmp
  or psd.
- `index.json` (optional) gives each file's source and license, shown in the library:
  `{"Mobil 1": {"variants": [{"file": "Primary.svg", "name": "Primary", "source": "https://...", "license": "..."}]}}`

A logo pack that users import after installing (Logo and Palette Library > Import Pack) has the same layout, as a
.zip or a folder. Palette files (.ase, .aco, .gpl) in a company's folder of a pack become saved palettes for that
company. This README is left out of the build.
