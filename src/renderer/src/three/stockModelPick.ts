// Which of a car's 3D models a stock livery is painted for. A car folder in LMU holds one model
// per season (the Cadillac has 2024, 2025, and the 2026 EVO), and their UV layouts can differ, so
// a 2026 livery on the 2024 model does not line up. The season is in the livery's name in the
// game ("Cadillac WTR 2026 #101:LM") and in its file name ("101_26_wtr_lm").
//
// The game's own configuration codes (genString) are not used: checked against how well each
// livery's paint carries across the UV seams of each model, they point at the wrong season for
// several cars (the 2026 Jota Cadillacs among them), while the season always matched.

export interface ModelYear {
  /** The model file, e.g. "Cadillac_V-lmdh_2023__CadV_EVO26.glb". */
  file: string
  /** The season the model is for. */
  year: number
  /** The ELMS version of the car. */
  elms: boolean
}

export interface StockLiveryNames {
  /** "<vehicle folder>/<file name without .psd>". */
  id: string
  /** The game's names for the cars that use it, e.g. "Cadillac WTR 2026 #101:LM". */
  descriptions: string[]
  /** The model files of the car folder. */
  models: string[]
}

/** The season a stock livery is for: from its name in the game, else its file name ("101_26_wtr_lm"); null for the first season's liveries, which carry no year. */
export function stockLiveryYear(l: StockLiveryNames): number | null {
  for (const d of l.descriptions) {
    const m = /\b(20\d\d)\b/.exec(d)
    if (m) return Number(m[1])
  }
  const file = l.id.split('/').pop() ?? ''
  const m = /^\d+_(2\d)(?=[a-z_])/i.exec(file)
  return m ? 2000 + Number(m[1]) : null
}

/** Whether a stock livery is for the ELMS version of the car. */
export function stockLiveryIsElms(l: StockLiveryNames): boolean {
  const file = l.id.split('/').pop() ?? ''
  return l.descriptions.some((d) => /\belms\d*\b/i.test(d)) || /elms/i.test(file)
}

/**
 * The car's models, best first: the ELMS or non-ELMS version as the livery is, then the model
 * for the livery's season, else the newest one before it, else the oldest. A livery with no
 * year is from the first season, so it gets the oldest model. Models not in the list keep their
 * order, last. `exact` is true when a model for the livery's own season was found.
 */
export function orderStockModels(l: StockLiveryNames, catalog: ModelYear[]): { order: string[]; exact: boolean } {
  const info = new Map(catalog.map((c) => [c.file.toLowerCase(), c]))
  const known = l.models.filter((m) => info.has(m.toLowerCase()))
  const unknown = l.models.filter((m) => !info.has(m.toLowerCase()))
  if (known.length < 2) return { order: [...known, ...unknown], exact: known.length === 1 }
  const year = stockLiveryYear(l)
  const elms = stockLiveryIsElms(l)
  const hasElmsMatch = known.some((m) => info.get(m.toLowerCase())!.elms === elms)
  const target = year ?? Math.min(...known.map((m) => info.get(m.toLowerCase())!.year))
  // Lower is better: the wrong version first, then a later season (it may not fit at all),
  // then how many seasons away.
  const cost = (m: string): number => {
    const c = info.get(m.toLowerCase())!
    const wrongKind = hasElmsMatch && c.elms !== elms ? 1000 : 0
    const after = c.year > target ? 100 : 0
    return wrongKind + after + Math.abs(c.year - target)
  }
  const order = known
    .map((m, i) => ({ m, i, c: cost(m) }))
    .sort((a, b) => a.c - b.c || a.i - b.i)
    .map((x) => x.m)
  const first = info.get(order[0].toLowerCase())!
  return { order: [...order, ...unknown], exact: year !== null && first.year === year && (!hasElmsMatch || first.elms === elms) }
}
