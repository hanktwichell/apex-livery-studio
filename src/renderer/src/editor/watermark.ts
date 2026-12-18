/** The watermark for this build's stage (see watermarkCore.ts and RELEASE_STAGE). */
import { RELEASE_STAGE } from '../../../shared/releaseStage'
import * as core from './watermarkCore'

export { dataUrlCanvas } from './watermarkCore'
export const watermarkText = (): string => core.watermarkText(RELEASE_STAGE)
export const watermarkTexture = (src: HTMLCanvasElement): HTMLCanvasElement => core.watermarkTexture(src, RELEASE_STAGE)
export const watermarkPicture = (src: HTMLCanvasElement): HTMLCanvasElement => core.watermarkPicture(src, RELEASE_STAGE)
