// The Le Mans Ultimate templates the gallery's Le Mans Ultimate tab may show: Studio 397's
// official livery templates, as listed in github.com/hanktwichell/lmu-livery-templates
// (templates/templates.json). Any other .psd found in a scanned folder is not an LMU template,
// so it is left out of the gallery; the user's own files go in My library.

/** Names (file name without extension) of the official templates when this build was made. */
export const OFFICIAL_TEMPLATE_NAMES: readonly string[] = [
  'Template_GT3_AstonMartinVantage',
  'Template_GT3_AstonMartinVantage_2025',
  'Template_GT3_AstonMartinVantage_2025_ELMS',
  'Template_GT3_BMWM4LMGT3',
  'Template_GT3_BMWM4LMGT3_2025',
  'Template_GT3_CorvetteZ06LMGT3',
  'Template_GT3_CorvetteZ06LMGT3_2025',
  'Template_GT3_CorvetteZ06LMGT3_2025_ELMS',
  'Template_GT3_Ferrari296LMGT3',
  'Template_GT3_Ferrari296LMGT3_2025',
  'Template_GT3_Ferrari296LMGT3_2025_ELMS',
  'Template_GT3_Ferrari296LMGT3_EVO_2026',
  'Template_GT3_Ferrari296LMGT3_EVO_2026_ELMS',
  'Template_GT3_FordMustangLMGT3',
  'Template_GT3_FordMustangLMGT3_2025',
  'Template_GT3_FordMustang_EVO_LMGT3',
  'Template_GT3_LamborghiniHuracan',
  'Template_GT3_LexusRCF',
  'Template_GT3_LexusRCF_2025',
  'Template_GT3_McLaren720EVO',
  'Template_GT3_McLaren720EVO_2025',
  'Template_GT3_McLaren720EVO_2025 _ELMS',
  'Template_GT3_MercedesAMG_2025',
  'Template_GT3_MercedesAMG_2025_ELMS',
  'Template_GT3_Porsche911LMGT3R',
  'Template_GT3_Porsche911LMGT3R_2025',
  'Template_GT3_Porsche911LMGT3R_2025_ELMS',
  'Template_GT3_Porsche911LMGT3R_2026',
  'Template_GTE_AstonMartinVantage',
  'Template_GTE_CorvetteC8R',
  'Template_GTE_Ferrari488',
  'Template_GTE_PorscheRSR',
  'Template_HYPER_AlpineA424',
  'Template_HYPER_AlpineA424_2026',
  'Template_HYPER_AstonMartinValkyrie',
  'Template_HYPER_BMWMHybrid',
  'Template_HYPER_BMWMHybrid_EVO',
  'Template_HYPER_CadillacVSeries',
  'Template_HYPER_CadillacVSeries_EVO_2026',
  'Template_HYPER_Ferrari499P',
  'Template_HYPER_Ferrari499P_2025',
  'Template_HYPER_GenesisGMR001',
  'Template_HYPER_GlickenhausSCG007',
  'Template_HYPER_IsottaFraschiniTipo6',
  'Template_HYPER_LamborghiniSC63',
  'Template_HYPER_Peugeot9x8_2023',
  'Template_HYPER_Peugeot9x8_2024',
  'Template_HYPER_Peugeot9x8_2026',
  'Template_HYPER_Porsche963',
  'Template_HYPER_Porsche963_2025',
  'Template_HYPER_ToyotaGR010',
  'Template_HYPER_ToyotaGR010_2025',
  'Template_HYPER_ToyotaTR010_2026',
  'Template_HYPER_Vanwall680',
  'Template_IC_CamaroZL1_2023',
  'Template_LMP2_Oreca07',
  'Template_LMP2_Oreca07_2025',
  'Template_LMP2_Oreca07_ELMS_2025',
  'Template_LMP3_ADESS_AD25',
  'Template_LMP3_Duqueine_D09',
  'Template_LMP3_Ginetta_G61Evo',
  'Template_LMP3_Ligier_JSP325',
]

/** A name test for official templates: the built-in names plus any from the template list. */
export function officialTemplateSet(...extra: Iterable<string>[]): Set<string> {
  const set = new Set(OFFICIAL_TEMPLATE_NAMES.map((n) => n.toLowerCase()))
  for (const list of extra) for (const n of list) set.add(n.toLowerCase())
  return set
}

/** Keeps every non-LMU entry, and only the LMU entries whose name is an official template. */
export function onlyOfficialLmu<T extends { source: string; name: string }>(entries: T[], official: Set<string>): T[] {
  return entries.filter((e) => e.source !== 'lmu' || official.has(e.name.toLowerCase()))
}
