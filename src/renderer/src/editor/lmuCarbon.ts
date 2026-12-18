import carbonUrl from '../assets/lmu/carbon2.jpg?url'

// LMU's most shared carbon fiber texture (Carbon_2_Ferrari_Alb, the exterior carbon of the
// Cadillac, BMW M Hybrid, Ferrari 499P, ADESS, Duqueine and Ginetta, taken from the bundled car
// models). The game adds its own carbon to the livery's carbon region, which is not in any file
// we have, so this stands in for it in 3D and in the Carbon fiber pattern. It tiles with no seam.
// 1024 px holds 3 twill repeats (12 tows) on each side.

/** Real size of one tile on the car, in meters (a 4 mm tow). */
export const CARBON_TILE_METERS = 0.048

export const lmuCarbonUrl: string = carbonUrl

let image: HTMLImageElement | null = null
const waiting: (() => void)[] = []

/** The texture once it has loaded, or null. Starts loading on first call. */
export function lmuCarbonImage(): HTMLImageElement | null {
  if (!image) {
    image = new Image()
    image.onload = () => waiting.splice(0).forEach((f) => f())
    image.src = carbonUrl
  }
  return image.complete && image.naturalWidth ? image : null
}

/** Runs `f` when the texture has loaded (now, if it has). */
export function whenLmuCarbonReady(f: () => void): void {
  if (lmuCarbonImage()) f()
  else waiting.push(f)
}
