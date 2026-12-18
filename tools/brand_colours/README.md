# Brand color tools

Scripts behind `src/renderer/src/editor/brandColorData.ts`, the data of the Brand Colors dialog.
Every color keeps its source (the brand's, or its own `source` and `kind`); see `brandColors.ts`
for the source kinds.

- `brand_data.py`: reads and writes the data file as the app reads it, names colors, and holds
  the merge rule: a color closer than `NEAR` (CIE76) to one the brand already has is left out.
  A color from the brand's own guidelines (`official`) replaces such a value, except a pure black
  or white. Colors one source lists side by side are all kept.
- `apply_research.py`: merges `research/*.json` (hand-researched palettes, one entry per brand
  and source) into the data file. `--dry-run` shows what would change.
- `fetch_logos.py`: Wikidata lookup of each brand's Commons logo, the logo downloads, and website
  icons from icons.duckduckgo.com. These hosts are allowed only in the "Projects with Wikimedia
  access" cloud environment; set `BRAND_FETCH_CONTACT` to a contact URL so Wikimedia doesn't
  throttle the downloads.
- `fetch_site_logos.py`: a brand's logo from its own website (inline SVG, logo image or site icon) and its flat
  colors as a research file. Run it where the sites are reachable (not the cloud environments).
- `logo_colours.py`: the flat colors of a logo (an SVG's fills, or a flat image's main colors);
  `--logos` and `--icons` turn a download batch into a research file. Check the colors by eye
  before applying it: a name can match the wrong company.
- `test_brand_colours.py`: `python3 -m unittest tools/brand_colours/test_brand_colours.py`
  checks the data file (hex, sources, repeats), that it is up to date with `research/`, and the
  merge and extraction rules.

A logo batch, from the Wikimedia environment:

    python3 tools/brand_colours/fetch_logos.py wikidata names.txt found.json
    python3 tools/brand_colours/fetch_logos.py logos found.json .cache/logos
    python3 tools/brand_colours/logo_colours.py --logos found.json .cache/logos tools/brand_colours/research/DATE-logos.json
    python3 tools/brand_colours/apply_research.py
