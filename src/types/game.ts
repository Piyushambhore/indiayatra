export type QualityPreset = 'low' | 'medium' | 'high' | 'cinematic'
export type TimeOfDay = 'morning' | 'afternoon' | 'golden' | 'sunset' | 'night'
export type WeatherMode = 'clear' | 'cloudy' | 'rain' | 'haze'
export type HandlingMode = 'arcade' | 'realistic'
export type DensityLevel = 'low' | 'medium' | 'high'
export type RenderBackendKind = 'webgpu' | 'webgl2'

export type DistrictEntry =
  | ['road', [number, number][], number, string, number]
  | ['water', [number, number][]]
  | ['park', [number, number][]]
  | ['building', [number, number][], number]

export interface MaterialImagesMap {
  sky: string
  stone: string
  paving: string
  normal: string
  road: string
  grass: string
  bark: string
  leather: string
  cloth: string
}

export interface LandmarkDef {
  name: string
  hi: string
  x: number
  z: number
  desc: string
}

export interface InteractableDef {
  type: 'bench' | 'stall' | 'metro' | 'landmark'
  x: number
  z: number
  ry?: number
  idx?: number
  title: string
  hi: string
  en: string
}

export interface RoadSegment {
  a: number
  b: number
  u: number
  v: number
  l: number
  w: number
  name: string
}

export interface CircuitSegment {
  a: number
  b: number
  u: number
  v: number
  l: number
  start: number
}

export interface TelemetrySnapshot {
  fps: number
  low1Fps: number
  frameMs: number
  cpuMs: number
  gpuMs: number
  drawCalls: number
  triangles: number
  activeChunks: number
  totalChunks: number
  activeCars: number
  activeWalkers: number
  recastAgents: number
  rapierBodies: number
  geometries: number
  textures: number
  heapMb: number | null
  backend: RenderBackendKind
  physicsEngine: 'Rapier3D WASM' | 'Fallback'
  navEngine: 'Recast WASM + Worker' | 'Graph Worker'
}
