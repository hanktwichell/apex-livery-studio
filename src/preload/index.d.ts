import type { PaintBoothApi } from './index'

declare global {
  interface Window {
    api: PaintBoothApi
  }
}
