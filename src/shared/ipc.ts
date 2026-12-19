// Types shared by the main process, the preload bridge and the renderer.

export interface FileFilter {
  name: string
  extensions: string[]
}

export interface OpenFileResult {
  path: string
  name: string
  data: Uint8Array
}

export interface AppSettings {
  lmuInstallPath: string | null
  exportFolder: string | null
  templatesFolder: string | null
  recentFiles: string[]
  carProfiles: Record<string, CarProfile>
  liveLinkPort: number
  autoExportOnSave: boolean
  lastExportName: string | null
  textureResolution3D: 1024 | 2048 | 4096
  /** Finish per region (black, red, green, blue, white) for the 3D preview. */
  regionFinishes: string[]
  /** Set once the green region's default moved from chrome to sticker (see settings.ts). */
  greenStickerDefault?: boolean
  exportSize: 4096 | 2048
  snapRegionColors: boolean
  layout: 'split' | '2d' | '3d'
  showWire: boolean
  showExportMask: boolean
  background3D: string
  /** The 3D view's lighting. */
  lighting3D?: Lighting3D
  /** Lettering on the 3D car's tires: 'auto' (the game's tire for the car), 'off', or a brand id. */
  tireBrand3D?: string
  /** Tire lettering color: 'auto' (Michelin's compound color on LMU Hypercars), 'plain', or a compound. */
  tireCompound3D?: string
  /** Car parts per model (by model signature): body style and surfaces moved to another part. */
  carParts?: Record<string, CarPartsEdits>
  fg: string
  bg: string
  /**
   * 3D models the user has loaded that are cars in the model catalog, by catalog id
   * (CatalogCar.id): opening that car's template loads its model.
   */
  carModels?: Record<string, string>
  /** Model used last, kept loaded when a template has no linked model. */
  lastModelPath: string | null
  /** Game a new document is for when the file doesn't say. */
  defaultGame: Game
  iracingCustomerId: string
  iracingTeamId: string
  /** Documents\iRacing\paint, found or picked. */
  iracingPaintFolder: string | null
  /** ACC's Customs\\Liveries folder (Documents\\Assetto Corsa Competizione\\Customs\\Liveries), last used for a Team Set. */
  accLiveriesFolder?: string | null
  /** ACC's Customs folder, found or picked, for Install in ACC. */
  accCustomsFolder?: string | null
  /** Install in ACC choices per file (by the file's path, or its name while unsaved). */
  accInstalls?: Record<string, AccInstallSettings>
  /** Where the user keeps iRacing's paint templates (unzipped from the member site). */
  iracingTemplatesFolder: string | null
  /** Car folder (under paint) last used for each template, by template key. */
  iracingCarFolders: Record<string, string>
  lastIracingExport: IracingExportSettings | null
  showGrid: boolean
  gridSize: number
  snapToGrid: boolean
  /** Move tool: what a click picks (off: the active layer stays). */
  autoSelect: 'off' | 'layer' | 'group'
  /** Move tool: the active layer's box and handles, without Ctrl+T. */
  showTransformControls: boolean
  /** Moving and scaling snap to the canvas, the selection and other layers' edges and centers. */
  smartGuides: boolean
  /** Lines between pixels when zoomed in to 800% and more. */
  pixelGrid: boolean
  /** The approval sheet's last settings. */
  approvalSheet?: ApprovalSheetSettings
  /** The share package's last settings. */
  sharePackage?: SharePackageSettings
  /** Photo Mode's last settings (scene, camera, depth of field, size, contact sheet). */
  photoMode?: PhotoSettings
  /** Photo Mode's Video tab (turntable and build timelapse). */
  showcase?: ShowcaseSettings
  /** Zones per template (by zoneKey: template name and size). */
  zonePresets?: Record<string, ZonePreset[]>
  /** Zones drawn over the 2D view. */
  showZones?: boolean
  /** Checks for a new version on start and every few hours (Help menu). Missing means on. */
  checkForUpdates?: boolean
  /** Swatch groups shown in every file. */
  swatchLibrary?: SwatchGroupData[]
  /** Minutes between autosave copies of a changed file; 0 turns autosave off. Unset: 1. */
  autosaveMinutes?: number
  /** The Livery Assistant (text to layers with an AI model). Off by default; off means no network use. */
  aiEnabled?: boolean
  aiProvider?: AiProviderId
  /** Model per provider, when the user picked another than the default. */
  aiModels?: Partial<Record<AiProviderId, string>>
  /** Server address per provider, when the user changed it (local servers, the custom service). */
  aiBaseUrls?: Partial<Record<AiProviderId, string>>
  /** The Claude link: a local MCP server for Claude Desktop, Claude Code and other MCP clients. Off by default. */
  aiLinkEnabled?: boolean
  aiLinkPort?: number
}

export interface McpLinkInfo {
  enabled: boolean
  listening: boolean
  error: string | null
  port: number
  url: string
  token: string
  /** The Windows portable build, whose program path changes each run. */
  portable: boolean
  claudeDesktopConfig: string
  claudeCodeCommand: string
  genericHttpConfig: string
  stdioCommand: string
  stdioEnv: string
}

export type AiProviderId = 'ollama' | 'lmstudio' | 'gemini' | 'groq' | 'openrouter' | 'openai' | 'anthropic' | 'custom'

export interface AiProviderInfo {
  id: AiProviderId
  label: string
  /** Where it runs and what it costs, shown in Settings. */
  note: string
  baseUrl: string
  model: string
  needsKey: boolean
  /** Asks for JSON output (OpenAI's response_format). */
  jsonMode: boolean
  /** Where the user gets a key or the program. */
  link: string
}

/** The services the Livery Assistant can use. All but Anthropic speak OpenAI's chat API. */
export const AI_PROVIDERS: AiProviderInfo[] = [
  {
    id: 'ollama',
    label: 'Ollama (on this computer)',
    note: 'Free. Runs on this computer, so nothing leaves it and it works offline. Needs Ollama installed and a model pulled; 16 GB of memory or more works best.',
    baseUrl: 'http://localhost:11434/v1',
    model: 'qwen3:8b',
    needsKey: false,
    jsonMode: true,
    link: 'https://ollama.com/download'
  },
  {
    id: 'lmstudio',
    label: 'LM Studio (on this computer)',
    note: 'Free. Runs on this computer. Start the local server in LM Studio and load a model.',
    baseUrl: 'http://localhost:1234/v1',
    model: '',
    needsKey: false,
    jsonMode: false,
    link: 'https://lmstudio.ai'
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    note: 'Free tier with a daily limit, no card needed. Google may use free-tier requests to improve its models.',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    model: 'gemini-2.5-flash',
    needsKey: true,
    jsonMode: true,
    link: 'https://aistudio.google.com/apikey'
  },
  {
    id: 'groq',
    label: 'Groq',
    note: 'Free tier with a daily limit, no card needed. Open models, fast answers.',
    baseUrl: 'https://api.groq.com/openai/v1',
    model: 'llama-3.3-70b-versatile',
    needsKey: true,
    jsonMode: true,
    link: 'https://console.groq.com/keys'
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    note: 'One key for many models. Models ending in :free cost nothing, with a daily limit.',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'meta-llama/llama-3.3-70b-instruct:free',
    needsKey: true,
    jsonMode: false,
    link: 'https://openrouter.ai/keys'
  },
  {
    id: 'openai',
    label: 'OpenAI',
    note: 'Paid, billed by OpenAI to your account.',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4.1-mini',
    needsKey: true,
    jsonMode: true,
    link: 'https://platform.openai.com/api-keys'
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude',
    note: 'Paid, billed by Anthropic to your account.',
    baseUrl: 'https://api.anthropic.com/v1',
    model: 'claude-sonnet-5-5',
    needsKey: true,
    jsonMode: false,
    link: 'https://console.anthropic.com/settings/keys'
  },
  {
    id: 'custom',
    label: 'Other (OpenAI-compatible)',
    note: 'Any service with an OpenAI-compatible chat API: give its address, your key and a model.',
    baseUrl: '',
    model: '',
    needsKey: false,
    jsonMode: false,
    link: ''
  }
]

export function aiProvider(id: AiProviderId | undefined): AiProviderInfo {
  return AI_PROVIDERS.find((p) => p.id === id) ?? AI_PROVIDERS[0]
}

export interface AiChatRequest {
  system: string
  user: string
}

export type AiChatResult = { ok: true; text: string; model?: string } | { ok: false; error: string }

export interface AiKeyStatus {
  has: Partial<Record<AiProviderId, boolean>>
  /** Keys are encrypted with the system keychain. */
  encrypted: boolean
}

export interface SwatchGroupData {
  id: string
  name: string
  colors: { hex: string; name?: string }[]
  /** The company the palette belongs to, for the logo and palette library. */
  company?: string
}

/** A saved logo: a variant of a company's logo, in the user's library or built in. */
export interface LibraryLogo {
  company: string
  variant: string
  path: string
  /** File extension, lower case. */
  ext: string
  builtIn: boolean
  size: number
  mtime: number
  /** Where a built-in logo came from, and its license, when the pack names them. */
  source?: string
  license?: string
}

export interface LogoPackResult {
  /** Logos copied in. */
  logos: number
  /** Logos already in the library. */
  skipped: number
  companies: string[]
  /** Palette files (.ase, .aco, .gpl) for the app to read. */
  palettes: { company: string; name: string; file: string; data: Uint8Array }[]
}

/** An item of a menu shown at the pointer. */
export interface PopupItem {
  id?: string
  label?: string
  enabled?: boolean
  type?: 'separator'
}

/** A zone as kept in settings and zone files (zones.ts's Zone). */
export interface ZonePreset {
  id: string
  name: string
  kind: 'number' | 'sponsor' | 'clear'
  x: number
  y: number
  w: number
  h: number
  minHeight?: number
  minContrast?: number
}

export interface CarPartsEdits {
  style?: 'gt' | 'ic' | 'prototype'
  /** Surface key to part key ('door:left'). */
  moves: Record<string, string>
}

export interface Lighting3D {
  mode: 'studio' | 'track'
  /** Clock time at Le Mans in race week, in hours. */
  time: number
  /** The car's compass heading in degrees. */
  heading: number
  /** An id from WEATHER in three/lighting.ts. */
  weather: string
}

export interface ApprovalSheetSettings {
  designer: string
  version: string
  views: string[]
  texture: boolean
  height: 1080 | 2160
}

export interface PhotoSettings {
  /** An id from PHOTO_SCENES in three/photo.ts. */
  scene: string
  /** The Gradient backdrop's colors. */
  top: string
  bottom: string
  /** The last angle preset picked (PHOTO_ANGLES), or 'custom' once the camera is moved. */
  angle: string
  /** Around the car from its nose toward its right side, and above the ground, in degrees. */
  yaw: number
  pitch: number
  /** Focal length in mm on a full frame camera. */
  lens: number
  /** How much of the picture the car fills: 1 fits it with a margin, more is closer. */
  fill: number
  /** Depth of field strength, 0 (off) to 1. */
  dof: number
  /** Depth of field keeps the whole car sharp and blurs only what is in front and behind. */
  sharpCar: boolean
  /** Exposure in stops on top of the metered exposure. */
  exposure: number
  /** An id from PHOTO_SIZES, as width x height. */
  size: string
  /** The four angles on the contact sheet. */
  sheetAngles: string[]
  sheetWidth: number
  caption: boolean
}

export interface ShowcaseSettings {
  /** A 360 degree turn of the car, or the livery's saved versions one after another. */
  kind: 'turntable' | 'timelapse'
  format: 'mp4' | 'gif'
  /** An id from SHOWCASE_SHAPES in editor/showcase.ts. */
  shape: string
  /** MP4: the short side in pixels (720, 1080, 2160). */
  mp4Size: number
  /** GIF: the long side in pixels (480, 640, 800). */
  gifSize: number
  /** Seconds for one full turn of the car (the turntable's length). */
  turnSeconds: number
  /** 1 turns the car to its left (counterclockwise seen from above), -1 to its right. */
  direction: 1 | -1
  /** Timelapse: the car keeps turning while the versions change. */
  spin: boolean
  /** Timelapse: seconds each version is shown, and the cross fade between two. */
  hold: number
  fade: number
  /** Timelapse: the open file as it is now comes last. */
  includeNow: boolean
  /** Livery name and car (turntable), or each version's name (timelapse), at the bottom. */
  caption: boolean
}

export interface SharePackageSettings {
  designer: string
  psd: boolean
  flat: boolean
  renders: boolean
}

/** What a document is for: an LMU livery, an iRacing paint, an ACC livery, or a plain image (standalone editing). */
export type Game = 'lmu' | 'iracing' | 'acc' | 'image'

export type IracingPaintKind = 'car' | 'car_num' | 'team' | 'helmet' | 'suit'

export interface IracingExportSettings {
  kind: IracingPaintKind
  carFolder: string
  size: 2048 | 1024
  spec: boolean
}

export type TemplateSource = 'lmu' | 'iracing' | 'acc' | 'library'

export interface TemplateEntry {
  path: string
  name: string
  source: TemplateSource
  folder: string
  size: number
  mtime: number
  /** An LMU template from the template list that is not on disk yet; path is where it will go. */
  remote?: { download: number }
}

/** An ACC car in the app's ACC library, with what the user imported for it. */
/** What Install in ACC wrote for a file, so Ctrl+E repeats it without the window. */
export interface AccInstallSettings {
  skinName: string
  modelType: number | null
  raceNumber: number | null
  teamName: string
  file: 'decals' | 'sponsors'
  size: 2048 | 4096
}

export interface AccLibraryCar {
  modelType: number
  name: string
  year: number
  cls: string
  folder: string
  template: { path: string; name: string; size: number; mtime: number } | null
  model: string | null
}

/** A download in progress: bytes received of the total. */
export interface TemplateProgress {
  name: string
  got: number
  total: number
}

/** A stock livery from the stock livery pack (stock-liveries/catalog.json). */
export interface StockLivery {
  /** "<vehicle folder>/<file name without .psd>", unique across cars. */
  id: string
  vehicleFolder: string
  /** The car, e.g. "ORECA 07 WEC / Le Mans". */
  displayName: string
  /** "custom" for a Custom Team sheet, "team" for a team or event livery. */
  kind: string
  /** The game's names for the cars that use it, e.g. "Prema Racing #63:MZ". */
  descriptions: string[]
  /** Model files (.glb) for this car folder, and the ones whose configuration matches exactly. */
  models: string[]
  exactModels: string[]
  bytes: number
  /** SHA-256 of the .psd as it ships, to know a copy of it opened from anywhere. */
  sha256: string
  /** Where the .psd is, or goes once installed. */
  path: string
  installed: boolean
}

/** Progress of an asset pack import. */
export interface AssetPackProgress {
  /** Bytes written so far and in all. */
  got: number
  bytes: number
  files: number
  totalFiles: number
  /** The file being written. */
  current: string
  running: boolean
}

/** What an asset pack import added, by where it went. */
export interface AssetPackResult {
  models: number
  templates: number
  stock: number
  acc: number
  library: number
  logos: number
  /** Files already in the app (same file there, or bundled with it). */
  already: number
  /** Files that did not match their list (damaged or changed), by name. */
  bad: string[]
  /** Files in the packs the app does not use. */
  ignored: number
  cancelled: boolean
  /** Items in a list (models, templates, stock liveries) whose files are in other parts not imported yet. */
  missing: { models: number; templates: number; stock: number }
  /** Palette files (.ase, .aco, .gpl) of companies, for the app to read. */
  palettes: { company: string; name: string; file: string; data: Uint8Array }[]
  /** Company palettes from company-palettes.json. */
  companyPalettes: { company: string; colors: { hex: string; name?: string }[] }[]
  /** Companies that got logos or palettes. */
  companies: string[]
}

/** Progress of installing the stock livery pack. */
export interface StockPackProgress {
  done: number
  total: number
  got: number
  bytes: number
  running: boolean
  error?: string
}

/** How a 3D model maps onto a livery template. Stored per model in settings. */
export interface CarProfile {
  id: string
  name: string
  modelPath: string | null
  /** Template file names (without extension) this model is used for, e.g. Template_GT3_Porsche911LMGT3R_2025 */
  templates: string[]
  flipV: boolean
  uvChannel: number
  /** mesh or material name -> role */
  parts: Record<string, PartRole>
  rotation: [number, number, number]
  scale: number
}

export type PartRole = 'livery' | 'original' | 'glass' | 'tyre' | 'rim' | 'black' | 'hidden'

export interface LiveLinkFrameHeader {
  kind: 'livery' | 'region'
  width: number
  height: number
  docName: string
  docPath?: string
  frameId: number
}

export interface LiveLinkStatus {
  listening: boolean
  port: number
  clients: number
  lastClientName: string | null
  error?: string
}

export interface LmuExportRequest {
  folder: string
  baseName: string
  livery: Uint8Array
  region: Uint8Array | null
}

export interface LmuExportResult {
  liveryPath: string
  regionPath: string | null
}

export type MenuCommand =
  | 'new-blank'
  | 'new-image'
  | 'open'
  | 'open-template'
  | 'close'
  | 'save'
  | 'save-as'
  | 'export-lmu'
  | 'export-lmu-quick'
  | 'export-image'
  | 'install-acc'
  | 'export-region'
  | 'follow-file'
  | 'stop-follow'
  | 'import-image'
  | 'logo-library'
  | 'import-asset-packs'
  | 'import-model'
  | 'undo'
  | 'redo'
  | 'layout-2d'
  | 'layout-split'
  | 'layout-3d'
  | 'zoom-in'
  | 'zoom-out'
  | 'zoom-fit'
  | 'toggle-region-view'
  | 'toggle-sharpness'
  | 'toggle-uv-wire'
  | 'reset-3d-view'
  | 'settings'
  | 'about'
  | 'command-search'
  | 'license'
  | 'install-ps-plugin'
  | 'free-transform'
  | 'duplicate-layer'
  | 'delete-layer'
  | 'new-layer'
  | 'new-group'
  | 'merge-down'
  | 'screenshot-3d'
  | 'photo-mode'
  | 'showcase-video'
  | 'approval-sheet'
  | 'share-package'
  | 'roster'
  | 'save-version'
  | 'compare-versions'
  | 'open-autosave'
  | 'update-template'
  | 'move-livery'
  | 'cut'
  | 'copy'
  | 'copy-merged'
  | 'paste'
  | 'clear'
  | 'fill-fg'
  | 'flip-h'
  | 'flip-v'
  | 'rotate-cw'
  | 'rotate-ccw'
  | 'new-fill'
  | 'group-layer'
  | 'add-mask'
  | 'delete-mask'
  | 'rasterize'
  | 'bring-forward'
  | 'send-backward'
  | 'create-region'
  | 'generate-guides'
  | 'panel-lines'
  | 'select-all'
  | 'deselect'
  | 'invert-selection'
  | 'new-from-template'
  | 'save-as-template'
  | 'new-iracing'
  | 'export-iracing'
  | 'export-iracing-quick'
  | 'iracing-live'
  | 'iracing-restore'
  | 'iracing-import-paint'
  | 'send-trading-paints'
  | 'row-logos'
  | 'corner-pin'
  | 'separate-colors'
  | 'starter-graphics'
  | 'neon-glow'
  | 'layer-style'
  | 'layer-style-bevel'
  | 'layer-style-stroke'
  | 'layer-style-inner-shadow'
  | 'layer-style-inner-glow'
  | 'layer-style-satin'
  | 'layer-style-color-overlay'
  | 'layer-style-gradient-overlay'
  | 'layer-style-pattern-overlay'
  | 'layer-style-outer-glow'
  | 'layer-style-drop-shadow'
  | 'copy-layer-style'
  | 'paste-layer-style'
  | 'clear-layer-style'
  | 'vanta-black'
  | 'remove-corner-pin'
  | 'fade'
  | 'car-patterns'
  | 'row-logos-vertical'
  | 'select-color-range'
  | 'select-layer-alpha'
  | 'select-feather'
  | 'select-grow'
  | 'select-shrink'
  | 'select-border'
  | 'select-smooth'
  | 'filter-gaussian-blur'
  | 'filter-motion-blur'
  | 'filter-sharpen'
  | 'filter-noise'
  | 'filter-pixelate'
  | 'filter-hue-saturation'
  | 'filter-brightness-contrast'
  | 'filter-levels'
  | 'filter-colorize'
  | 'filter-posterize'
  | 'filter-threshold'
  | 'filter-color-to-alpha'
  | 'filter-desaturate'
  | 'filter-invert'
  | 'filter-repeat'
  | 'adj-hue-saturation'
  | 'adj-brightness-contrast'
  | 'adj-levels'
  | 'adj-invert'
  | 'new-pattern-layer'
  | 'lock-alpha'
  | 'toggle-grid'
  | 'toggle-zones'
  | 'race-numbers'
  | 'seam-check'
  | 'fill-number-zones'
  | 'zones-from-template'
  | 'fit-logo-zone'
  | 'livery-assistant'
  | 'toggle-snap'
  | 'grid-settings'
  | 'view-flip'
  | 'logo-replace'
  | 'logo-reset'
  | 'logo-colors'
  | 'logo-sharpen'
  | 'logo-link'
  | 'logo-unlink'
  | 'livery-colors'
  | 'car-paints'
  | 'align-left'
  | 'align-hcenter'
  | 'align-right'
  | 'align-top'
  | 'align-vcenter'
  | 'align-bottom'
  | 'toggle-pixel-grid'
  | 'new-image'
  | 'image-size'
  | 'canvas-size'
  | 'crop-selection'
  | 'trim'
  | 'canvas-rot-cw'
  | 'canvas-rot-ccw'
  | 'canvas-rot-180'
  | 'canvas-flip-h'
  | 'canvas-flip-v'
  | 'view-rotate-left'
  | 'view-rotate-right'
  | 'view-rotate-reset'
  | 'toggle-symmetry'
  | 'mirror-left-to-right'
  | 'mirror-right-to-left'
  | 'mirror-other-side'
  | 'mirror-other-side-flipped'
  | 'stripes'
  | 'place-svg-shapes'
  | 'make-shapes-editable'
  | 'pop-out-3d'
  | 'create-spec-map'
  | 'toggle-game'
