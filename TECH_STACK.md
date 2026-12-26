# Delhi Ride — Technical Stack, Engineering Architecture & Verification Report

This document records the production engineering architecture, verified test & browser benchmark results, bundle breakdown, and dependency compatibility report for **Delhi Ride** (`d:\yatraindia`).

---

## 1. Active Production Technology Stack

- **Language & Build**: **TypeScript `7.1.2`** (`strict: true`, `tsconfig.json`) bundled via **Vite `8.4.6`** ([vite.config.ts](file:///d:/yatraindia/vite.config.ts)), plus zero-server fallback ([offline.html](file:///d:/yatraindia/offline.html) + [app.js](file:///d:/yatraindia/app.js)).
- **UI & State**: **React `19.3.1`** (`HudOverlay`, `ModalPanel`, `PerfOverlay`, `CulturalCard`, `TouchControls`) + **Zustand `5.1.1`** ([useGameStore.ts](file:///d:/yatraindia/src/state/useGameStore.ts)), decoupled from the `1/60 s` simulation loop (`pushHudSnapshot` throttled at 50 ms).
- **3D Graphics**: **Three.js `0.188.0`** (`MeshStandardMaterial`, `MeshPhysicalMaterial`, `ACESFilmicToneMapping`, `PMREMGenerator` IBL, HDR Bloom post-process, GLSL road/puddle/sandstone/foliage shaders) in [DelhiRideEngine.ts](file:///d:/yatraindia/src/engine/DelhiRideEngine.ts) & [materialsAndShaders.ts](file:///d:/yatraindia/src/graphics/materialsAndShaders.ts), plus **WebGPU / TSL (`three/webgpu`, `three/tsl`)** shader suite in [tslShaders.ts](file:///d:/yatraindia/src/graphics/tslShaders.ts) with runtime `navigator.gpu` capability probing (`detectWebGPUSupport`).
- **Physics Engine**: **Rapier 3D WASM (`@dimforge/rapier3d-compat` `0.21.0`)** in [rapierBikePhysics.ts](file:///d:/yatraindia/src/physics/rapierBikePhysics.ts) — `1/60 s` fixed timestep with render interpolation, static ground & India Gate / Canopy monument colliders, CCD-enabled dynamic motorcycle rigid body, kinematic traffic collider syncing, raycast front/rear suspension compression sampling, and custom single-track torque/traction/lean dynamics.
- **Navigation & Crowds**: **Recast Navigation WASM (`@recast-navigation/core` `0.44.0` + `@recast-navigation/generators`)** in [recastCrowdManager.ts](file:///d:/yatraindia/src/navigation/recastCrowdManager.ts) generating Kartavya Path / Plaza navmeshes & driving autonomous `CrowdAgent` pedestrians alongside an off-main-thread **Web Worker** ([navWorker.ts](file:///d:/yatraindia/src/workers/navWorker.ts)) running Dijkstra road-graph routing.
- **World Streaming, AI & Storage**: `260 m` spatial chunks (`worldChunks`) with heading-lead preloading, crossed billboard tree impostors, distance shadow culling, IDM traffic car-following ([trafficAndPedestrians.ts](file:///d:/yatraindia/src/entities/trafficAndPedestrians.ts)), **IndexedDB** progress persistence ([storage.ts](file:///d:/yatraindia/src/persistence/storage.ts)), and Web Audio procedural synth ([soundEngine.ts](file:///d:/yatraindia/src/audio/soundEngine.ts)).

---

## 2. Vite Production Bundle Breakdown (`dist/`)

Observed output of `npm run build` (`tsc --noEmit && vite build`):

| Chunk / Asset | Purpose | Raw Size | Gzipped |
|---|---|---|---|
| `dist/index.html` | App shell | 1.12 kB | 0.56 kB |
| `dist/assets/index-*.css` | HUD & mobile responsive layout | 8.06 kB | 2.68 kB |
| `dist/assets/navWorker-*.js` | Off-thread Dijkstra worker | 0.73 kB | — |
| `dist/assets/index-*.js` | Game engine, React HUD, shaders | 128.41 kB | 46.77 kB |
| `dist/assets/vendor-ui-*.js` | React 19 + Zustand | 218.10 kB | 68.30 kB |
| `dist/assets/vendor-three-*.js` | Three.js `0.188.0` | 593.60 kB | 148.12 kB |
| `dist/assets/vendor-recast-*.js` | Recast Navigation WASM + Detour | 766.71 kB | 229.98 kB |
| `dist/assets/vendor-rapier-*.js` | Rapier 3D WASM (`compat`) | 4,332.58 kB | 1,668.93 kB |
| `dist/delhi.js` | Offline OSM Central Delhi vectors | 912.44 kB | — |
| `dist/materials.js` | Bundled Poly Haven CC0 textures | 4,276.40 kB | — |
| **Total Production `dist/`** | **Complete client-side web app** | **11.24 MB** | — |

Well within the `< 50 MB` mobile and `< 100 MB` desktop first-play download budgets.

---

## 3. Verified Test & Benchmark Results

All checks executed cleanly after the final code edit:

| Check / Suite | Scope & Conditions | Observed Result |
|---|---|---|
| **TypeScript (`npm run build`)** | Strict type check (`tsc --noEmit`) + Vite 8 production build | **0 errors**, built in **444 ms** |
| **Vitest (`npm run test:unit`)** | Real `@dimforge/rapier3d-compat`, `@recast-navigation/*`, OSM road graph & Zustand store | **4 / 4 passed** (371 ms) |
| **Offline Simulation (`npm run test:legacy`)** | Circuit validation, braking (`5.34 m` @ 36 km/h, `19.65 m` @ 72 km/h), cornering, camera, LOD, IDM | **All assertions passed** (exit code 0) |
| **Playwright Chromium E2E (`vite preview`)** | Headless Chrome `1280×720` (`--use-angle=swiftshader`, WebGL 2, `HIGH` preset) | **`0` console/page errors**, `58–61 FPS` (`1% low 47`), `13.5 ms` frame / `10.5 ms` CPU, `146` draw calls, `211.9k` tris, `70 MB` JS heap, `Rapier3D WASM (44 bodies)`, `Recast WASM + Worker (18 agents)`, `20/70` chunks, map open/close verified |
| **Offscreen WebGL Software Benchmark** | Node v22 + `@kmamal/gl` `960×480` | `600` simulation steps in `475.79 ms` (**`0.7930 ms/step`**); `Low` preset `148` calls / `190,046` tris (`7/70` chunks) |

---

## 4. Compatibility & Remaining Limitations

- **WebGPU / TSL Path**: [tslShaders.ts](file:///d:/yatraindia/src/graphics/tslShaders.ts) provides full TSL node shaders (`MeshStandardNodeMaterial`, procedural asphalt/wetness/puddles, vertex wind) and runtime `detectWebGPUSupport()`. Default live rendering uses the proven WebGL 2 path for universal cross-browser compatibility and post-processed HDR Bloom + planar mirror reflections.
- **Hardware GPU Profiling**: Headless Chromium inside this workspace ran under SwiftShader ANGLE (`No available adapters` for WebGPU); native GPU frame times on desktop RTX/Radeon/Apple Silicon and mobile browsers should be measured directly via the built-in `F3` HUD (`EXT_disjoint_timer_query_webgl2`).
- **Procedural / Bundled 3D Assets**: Bundled OSM buildings, bike, rider, monuments, and textures (`materials.js`, Poly Haven CC0) ship self-contained without external `.glb`/`.ktx2` CDN fetches; `GLTFLoader` / `KTX2Loader` can be enabled seamlessly once hosted assets are added to CDN/R2 storage.
