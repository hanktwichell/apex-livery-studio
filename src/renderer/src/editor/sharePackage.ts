// The share package: one .zip with the files the sim reads, pictures of the car and a text file
// that says where the files go. For a team owner who uploads the team's livery to LMU, and for
// people who download a livery from a site and need to install it.

import type { Game } from '../../../shared/ipc'

export interface ShareOptions {
  /** File name stem for the TGAs, the pictures and the zip. */
  name: string
  designer: string
  notes: string
  /** Texture size in pixels, square. */
  size: number
  /** Include the layered .psd so someone else can edit the livery. */
  psd: boolean
  /** Include a PNG of the flat livery. */
  flat: boolean
  /** Include renders of the car (needs a car model). */
  renders: boolean
}

export interface ShareContents {
  game: Game
  name: string
  car: string
  files: string[]
  hasRegion: boolean
  hasSpec: boolean
  /** ACC: the package holds the car file (Customs/Cars/<name>.json). */
  accCarFile?: boolean
}

/** A file name stem that works on Windows, macOS and in LMU's folder. */
export function cleanShareName(s: string): string {
  return s.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_') || 'livery'
}

export function readmeText(o: ShareOptions, c: ShareContents, date: string): string {
  const L: string[] = []
  L.push(o.name)
  L.push('='.repeat(Math.max(4, o.name.length)))
  if (c.car) L.push(`Car: ${c.car}`)
  if (o.designer.trim()) L.push(`Designer: ${o.designer.trim()}`)
  L.push(`Date: ${date}`)
  if (o.notes.trim()) L.push('', o.notes.trim())
  L.push('', 'In this package', '---------------')
  for (const f of c.files) L.push(`  ${f}`)
  L.push('')
  if (c.game === 'acc') {
    L.push('Install in Assetto Corsa Competizione', '-------------------------------------')
    L.push('1. Unzip this package into Documents\\Assetto Corsa Competizione, so its Customs folder merges with')
    L.push("   the game's own Customs folder.")
    if (c.accCarFile) {
      L.push(`2. Start ACC. The car is in the livery list with the custom cars, as "${c.name}". Change its number,`)
      L.push("   colors, and rims in the game's livery editor if you like.")
    } else {
      L.push("2. In the game's livery editor, make a custom car for the right model, save it, then open its file in")
      L.push(`   Customs\\Cars and set "customSkinName" to "${c.name}" (the folder in Customs\\Liveries).`)
    }
    L.push(`3. When you update the livery later, delete the .dds files in Customs\\Liveries\\${c.name} first, so the`)
    L.push('   game makes them again from the new decals.png.')
    L.push('', 'Other drivers see the livery only when they have the same files installed.')
  } else if (c.game === 'iracing') {
    L.push('Install in iRacing', '------------------')
    L.push(`1. Rename ${c.name}.tga to car_<your customer ID>.tga${c.hasSpec ? ` and ${c.name}_spec.tga to car_spec_<your customer ID>.tga` : ''}.`)
    L.push('   Your customer ID is on your iRacing account page. For a team car use car_team_<team ID>.tga and car_spec_team_<team ID>.tga.')
    L.push('2. Copy the files to Documents\\iRacing\\paint\\<car folder>, the folder iRacing uses for this car.')
    L.push('3. In the sim, press Ctrl+R to reload paints.')
    L.push('', 'Other drivers see the paint only through a paint service such as Trading Paints.')
  } else {
    L.push('Install in Le Mans Ultimate', '---------------------------')
    L.push(`1. Copy ${c.name}.tga${c.hasRegion ? ` and ${c.name}_region.tga` : ''} to the UserData\\Liveries folder in the game's folder:`)
    L.push('   ...\\steamapps\\common\\Le Mans Ultimate\\UserData\\Liveries')
    L.push('   (In Steam: right-click Le Mans Ultimate, Manage, Browse local files.) Make the Liveries folder if there is none.')
    L.push('2. Keep the two files together and keep their names: the region file must be named after the livery file plus _region.')
    L.push('3. In the game, open Teams, Liveries, apply it to the car and press RELOAD.')
    L.push('', 'To race it online:')
    L.push('- Only the team owner can upload a livery. Send them this package if that is not you.')
    L.push('- The owner needs RaceControl Pro or Pro+. Uploads take about 10 minutes to process.')
    L.push('- Assign the livery to a lineup in the Team Hub, or it will not show in the car selection.')
    L.push('- It shows only in sessions you were registered for before the server started.')
    if (!c.hasRegion) L.push('', 'This livery has no region map, so the whole car gets the base paint finish.')
  }
  if (o.psd) L.push('', `${c.name}.psd is the layered file, for editing. It opens in Photoshop too. The game does not need it.`)
  return L.join('\r\n') + '\r\n'
}
