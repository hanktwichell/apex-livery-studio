import alfaSlab from '../assets/fonts/AlfaSlabOne-Regular.ttf?url'
import anton from '../assets/fonts/Anton-Regular.ttf?url'
import bebas from '../assets/fonts/BebasNeue-Regular.ttf?url'
import bungee from '../assets/fonts/Bungee-Regular.ttf?url'
import racerProItalic from '../assets/fonts/RacerPro-Italic.woff2?url'
import racerPro from '../assets/fonts/RacerPro-Regular.woff2?url'
import racingSans from '../assets/fonts/RacingSansOne-Regular.ttf?url'
import russo from '../assets/fonts/RussoOne-Regular.ttf?url'
import sairaBlack from '../assets/fonts/SairaCondensed-Black.ttf?url'

// Fonts that come with the app, for numbers and lettering, with the license of each beside it in
// assets/fonts: SIL Open Font License, except Racer Pro (commercial, licensed for this app).
// They are loaded once, before any type is set. A family with an italic file lists it twice.

export const BUNDLED_FONTS: { family: string; url: string; style?: 'italic' }[] = [
  { family: 'Saira Condensed Black', url: sairaBlack },
  { family: 'Anton', url: anton },
  { family: 'Bebas Neue', url: bebas },
  { family: 'Racer Pro', url: racerPro },
  { family: 'Racer Pro', url: racerProItalic, style: 'italic' },
  { family: 'Racing Sans One', url: racingSans },
  { family: 'Russo One', url: russo },
  { family: 'Alfa Slab One', url: alfaSlab },
  { family: 'Bungee', url: bungee }
]

let ready: Promise<void> | null = null

/** Resolves once the app's fonts can be drawn with (a font that fails to load is skipped). */
export function loadBundledFonts(): Promise<void> {
  ready ??= Promise.all(
    BUNDLED_FONTS.map(async (f) => {
      const face = new FontFace(f.family, `url("${f.url}")`, { style: f.style ?? 'normal' })
      document.fonts.add(face)
      try {
        await face.load()
      } catch (err) {
        console.warn(`Could not load the font ${f.family}`, err)
      }
    })
  ).then(() => undefined)
  return ready
}
