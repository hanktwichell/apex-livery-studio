# Brand logos

Scripts behind `resources/brand-logos/`, the built-in logos of the Logo and Palette Library: a folder per company
(named as the brand in `brandColorData.ts`) with a file per logo variant, and `index.json` with each file's source
and license.

- `plans/*-companies.json`: each company on the sponsor list (`plans/sponsor-list-2021-2026.txt`), its folder name,
  Wikidata item and brand category.
- `plans/*-commons.json`, `plans/*-enwiki.json`: the logo files of each company on Wikimedia Commons (its Wikidata
  logo, current and past, and the logo files in its Commons category) and on its English Wikipedia article.
- `plans/*-sets.json`: logos from theSVG (`@thesvg/icons` on npm) and gilbarbara/logos (`@iconify-json/logos`).
- `plans/*-exclude.json`: downloads left out after checking them by eye.
- `plans/*-official-sources.json`: logos taken from the companies' own sites (file URL and page per variant), and
  `plans/*-official-skipped.txt`: companies whose site blocked downloads, was offline, or that could not be identified.
- `plans/*-no-logo.txt`: companies with no logo from any of these sources yet.
- `download_commons.py PLAN OUT_DIR`: downloads a plan's files. Wikimedia throttles cloud addresses, so run it from
  a home connection with `BRAND_FETCH_CONTACT` set to a contact URL.
- `build_pack.py OUT_DIR RESEARCH.json --raw DIR... --thesvg DIST --iconify ICONS.json`: lays the downloads and the
  icon sets out as the library, leaves out photos (rasters with no flat colors) and caps rasters at 1000 px. It also
  writes each company's flat logo colors as a research file for `tools/brand_colours/apply_research.py`, taken from
  the current logo only (the primary file and the icon sets), not old logos or sub-brands.

The Dec 18 run: the downloads are on the branch `claude/sponsor-logos-raw-dlcusd` (`raw/` and `raw-en/`).

    npm pack @thesvg/icons @iconify-json/logos   # then untar both
    python3 tools/brand_logos/build_pack.py resources/brand-logos tools/brand_colours/research/2026-12-18-sponsor-logos.json \
      --raw raw --raw raw-en --official sponsor-logos-official --thesvg package/dist --iconify package/icons.json
    python3 tools/brand_colours/apply_research.py

The logos are the trademarks of their owners. Files from English Wikipedia can be non-free (`index.json` says so).
