import { create } from 'zustand'
import type {
  DensityLevel,
  HandlingMode,
  InteractableDef,
  QualityPreset,
  RenderBackendKind,
  TelemetrySnapshot,
  TimeOfDay,
  WeatherMode,
} from '../types/game'

export interface HudSnapshot {
  speedKmh: number
  gearLabel: string
  distanceText: string
  targetName: string
  arrowRad: number
  foundText: string
  areaName: string
  caution: string
  onFoot: boolean
  isIntro: boolean
  introChapter: string
  introCaption: string
  introOpacity: number
  interactPrompt: string | null
  visitedIds: number[]
  postcardIds: number[]
  targetIndex: number
  customDestName: string | null
}

interface GameStore extends HudSnapshot {
  quality: QualityPreset
  todMode: TimeOfDay
  weatherMode: WeatherMode
  handlingMode: HandlingMode
  trafficDensity: DensityLevel
  pedDensity: DensityLevel
  preferWebGPU: boolean
  reflections: boolean
  postfx: boolean
  steadyCamera: boolean
  perfVisible: boolean
  volEngine: number
  volEnv: number
  volDlg: number
  soundEnabled: boolean
  paused: boolean
  panelMode: 'none' | 'map' | 'pause'
  photoMode: boolean
  activeCard: InteractableDef | null
  cardLang: 'en' | 'hi'
  notice: string
  camModeName: string
  activeBackend: RenderBackendKind
  telemetry: TelemetrySnapshot

  setQuality: (q: QualityPreset) => void
  setTodMode: (t: TimeOfDay) => void
  setWeatherMode: (w: WeatherMode) => void
  setHandlingMode: (h: HandlingMode) => void
  setTrafficDensity: (d: DensityLevel) => void
  setPedDensity: (d: DensityLevel) => void
  setPreferWebGPU: (v: boolean) => void
  setReflections: (v: boolean) => void
  setPostfx: (v: boolean) => void
  setSteadyCamera: (v: boolean) => void
  setPerfVisible: (v: boolean) => void
  setVolEngine: (v: number) => void
  setVolEnv: (v: number) => void
  setVolDlg: (v: number) => void
  setSoundEnabled: (v: boolean) => void
  setPanelMode: (m: 'none' | 'map' | 'pause') => void
  setPhotoMode: (v: boolean) => void
  setActiveCard: (c: InteractableDef | null) => void
  toggleCardLang: () => void
  setNotice: (msg: string) => void
  setActiveBackend: (b: RenderBackendKind) => void
  pushHudSnapshot: (patch: Partial<HudSnapshot>) => void
  pushTelemetry: (t: TelemetrySnapshot) => void
}

const detectAutoPreset = (): QualityPreset => {
  if (typeof navigator === 'undefined') return 'high'
  const lowMem =
    'deviceMemory' in navigator &&
    typeof (navigator as Navigator & { deviceMemory?: number }).deviceMemory === 'number' &&
    ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) <= 4
  const narrow = typeof window !== 'undefined' && window.innerWidth < 760
  const reduced =
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  return lowMem || narrow || reduced ? 'medium' : 'high'
}

export const useGameStore = create<GameStore>((set) => ({
  speedKmh: 0,
  gearLabel: 'N',
  distanceText: '140 m',
  targetName: 'India Gate',
  arrowRad: 0,
  foundText: '0 / 5 FOUND · 0/9 CARDS',
  areaName: 'Kartavya Path',
  caution: '',
  onFoot: false,
  isIntro: true,
  introChapter: 'DELHI',
  introCaption: 'INDIA   /   28.613° N   77.229° E',
  introOpacity: 0,
  interactPrompt: null,
  visitedIds: [],
  postcardIds: [],
  targetIndex: 0,
  customDestName: null,

  quality: detectAutoPreset(),
  todMode: 'golden',
  weatherMode: 'clear',
  handlingMode: 'arcade',
  trafficDensity: 'high',
  pedDensity: 'high',
  preferWebGPU: false,
  reflections: true,
  postfx: true,
  steadyCamera:
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches,
  perfVisible: false,
  volEngine: 0.8,
  volEnv: 0.8,
  volDlg: 0.8,
  soundEnabled: false,
  paused: false,
  panelMode: 'none',
  photoMode: false,
  activeCard: null,
  cardLang: 'en',
  notice: '',
  camModeName: 'Chase camera',
  activeBackend: 'webgl2',
  telemetry: {
    fps: 60,
    low1Fps: 60,
    frameMs: 16.6,
    cpuMs: 1.0,
    gpuMs: 0,
    drawCalls: 0,
    triangles: 0,
    activeChunks: 0,
    totalChunks: 0,
    activeCars: 0,
    activeWalkers: 0,
    recastAgents: 0,
    rapierBodies: 0,
    geometries: 0,
    textures: 0,
    heapMb: null,
    backend: 'webgl2',
    physicsEngine: 'Rapier3D WASM',
    navEngine: 'Recast WASM + Worker',
  },

  setQuality: (quality) => set({ quality }),
  setTodMode: (todMode) => set({ todMode }),
  setWeatherMode: (weatherMode) => set({ weatherMode }),
  setHandlingMode: (handlingMode) => set({ handlingMode }),
  setTrafficDensity: (trafficDensity) => set({ trafficDensity }),
  setPedDensity: (pedDensity) => set({ pedDensity }),
  setPreferWebGPU: (preferWebGPU) => set({ preferWebGPU }),
  setReflections: (reflections) => set({ reflections }),
  setPostfx: (postfx) => set({ postfx }),
  setSteadyCamera: (steadyCamera) => set({ steadyCamera }),
  setPerfVisible: (perfVisible) => set({ perfVisible }),
  setVolEngine: (volEngine) => set({ volEngine }),
  setVolEnv: (volEnv) => set({ volEnv }),
  setVolDlg: (volDlg) => set({ volDlg }),
  setSoundEnabled: (soundEnabled) => set({ soundEnabled }),
  setPanelMode: (panelMode) =>
    set({ panelMode, paused: panelMode !== 'none' }),
  setPhotoMode: (photoMode) =>
    set({ photoMode, paused: photoMode }),
  setActiveCard: (activeCard) => set({ activeCard }),
  toggleCardLang: () =>
    set((s) => ({ cardLang: s.cardLang === 'en' ? 'hi' : 'en' })),
  setNotice: (notice) => set({ notice }),
  setActiveBackend: (activeBackend) => set({ activeBackend }),
  pushHudSnapshot: (patch) => set(patch),
  pushTelemetry: (telemetry) => set({ telemetry }),
}))
