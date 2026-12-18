# Factory paint colors

`src/renderer/src/editor/carPaintData.ts` (Image > Factory Paint Colors) is made here. Change the data
through these files, not by hand.

- `fetch_carwhere.py [make ...]` reads CarWhere's public color pages (www.carwhere.com/car-colors/<make>)
  into `research/carwhere.json`: the paint's name, paint codes, paint type, model years and CarWhere's
  approximate on-screen swatch, with the page's address. CarWhere's robots.txt allows this
  (`Content-Signal: ai-input=yes`). It fetches one page a second. CarWhere has color pages for
  Porsche, BMW, Ferrari, Lamborghini, McLaren and Audi.
- `fetch_paintscratch.py [make ...]` reads PaintScratch's model-year pages
  (www.paintscratch.com/touch_up_paint/<Make>/<year>-<Make>-<Model>.html) for the road cars behind the
  race cars in LMU, iRacing and ACC (the list is at the top of the file) into `research/paintscratch.json`:
  each factory color with its paint code and the hex value its swatch is named by. Its robots.txt allows
  this. Given makes, only those are fetched again.
- `build_data.py` writes `carPaintData.ts` from `research/*.json`. The paint type picks the finish in
  each sim (`editor/carPaints.ts`): solid, metallic, pearl, matte, satin or chrome. A name with Frozen
  or Matte makes the paint matte, Pearl or Tricoat makes it pearl. Where both sources list a paint,
  CarWhere's entry is kept. PaintScratch's grey placeholder swatch, wheel and trim colors, and a swatch
  with no color for a paint named for one (Designo Hyacinth Red as near white) are left out.

To add another make or source, put its rows in a new `research/<source>.json`, read it in
`build_data.py`, and keep a link to the page for every paint. Colors are approximate on-screen
colors: no maker publishes hex values for its paints.
