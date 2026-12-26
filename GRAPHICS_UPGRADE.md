# Delhi Ride — Graphics & Realism Upgrade Report

## 1. Repository & Baseline Findings
- **Engine & Architecture**: Zero-server, offline-capable (`file://`) Three.js (`r160`, `three.min.js`) WebGL application.
- **Data & Asset Bundling**:
  - [delhi.js](file:///d:/yatraindia/delhi.js) (`912 KB`): OpenStreetMap road, park, water, and building polygons projected around India Gate (`import.cjs` from `gate.json` / `metro.json`).
  - [materials.js](file:///d:/yatraindia/materials.js) (`4.28 MB`): Base64-encoded Poly Haven CC0 textures (`pack.mjs` from `textures/`).
- **Pre-Upgrade Baseline**:
  - Legacy `MeshLambertMaterial` / `MeshPhongMaterial` across terrain, sandstone, facades, trees, motorcycle, rider, and traffic, with `NoToneMapping` and no `scene.environment` PMREM IBL.
  - Hardcoded wet mirror surface active even in clear golden-hour daylight (`640x360` `roadMirror`).
  - Bike, rider, and traffic had real shadow casting disabled (`castShadow` unset), relying on a 2D canvas stick silhouette (`paintShadow`).
  - Measured offscreen WebGL baseline (`preview.cjs` before chunk culling): `145` draw calls, `242,258` triangles.

## 2. Completed Implementations

### Rendering Foundation & PBR ([app.js](file:///d:/yatraindia/app.js))
- **PBR Material Pipeline**: Migrated world terrain, sandstone, building facades, matte props, foliage, bark, flags, motorcycle parts, rider garments, and traffic vehicles to `MeshStandardMaterial` and `MeshPhysicalMaterial` (clearcoat on tank paint, fenders, helmet, car bodies, and glass; cloth sheen on rider denim).
- **Lighting, IBL & Tone Mapping**:
  - Enabled `ACESFilmicToneMapping` (exposure `1.06`) and `PMREMGenerator` IBL from `materials.sky` when WebGL 2 / `OES_texture_half_float` is available, with equirectangular `envMap` fallback for WebGL 1 contexts.
  - Tightened `2048x2048` directional shadow frustum (`±64 m` tracking the active rider/walker every `12 m`) and enabled `castShadow` across motorcycle, rider, walking hero, monuments, trees, buildings, and traffic.
- **Optional HDR Bloom & Grading**: Added a WebGL 2 `HalfFloatType` HDR offscreen pass (`initBloom`, `renderFrame`) with thresholded 9-tap separable bloom, ACES Filmic curve, radial vignette, and gamma output (toggleable via `#postfx`; clean direct-render fallback on WebGL 1 / unsupported GPUs).

### Road, Architecture & Delhi Environment ([app.js](file:///d:/yatraindia/app.js))
- **Dry vs. Wet Road Differentiation (`finishGround`)**:
  - Clear weather renders **dry** sandstone paving, normal-mapped joints (`concrete_pavement-nor_gl.jpg`), tyre wear tracks, curb dust, multi-scale asphalt aggregate, procedural road cracks, tarmac patches, and Canvas2D zebra crossings / drainage grates.
  - Rain weather smoothly increases `wetness` (`0 → 1`), forming **localised** wheel-track puddles with damp porosity rims, raindrop ripple normals, and Fresnel-weighted planar reflections (`roadMirror` scaled up to `1024x576`).
- **Modular Delhi Architectural Kits & Landmarks**:
  - Classified OSM building footprints into Lutyens red-sandstone/cream civic styles vs. multi-storey commercial/Connaught-style blocks with ground-floor shopfront trims, balconies, and rooftop water tanks / AC units.
  - Added distinct procedural models at real OSM positions for **India Gate**, **Netaji Bose Canopy**, **National War Memorial**, **Baroda House**, **Vanijya Bhawan**, **Jaipur House / NGMA**, **Vigyan Bhavan**, **Sher Shah Suri Gate**, and the **Central Secretariat Metro** entrance (`-474, -39.5`).
- **Vegetation & Living Streets**:
  - Multi-species Delhi trees (Neem/Jamun, Ashoka columnar, Peepal) with wind sway & backlit translucency shaders, plus street furniture (planters, dustbins, utility boxes, benches, chai & chaat vendor carts, bollards, bus stops, directional signs, cycling traffic signals).
  - Living traffic simulation (`moveCars`) with 36 pooled Indian vehicles (DTC buses, auto-rickshaws, scooters, delivery vans, sedans, parked cars), C-Hexagon red-signal stopping, lane spacing, and player yielding, alongside 24 varied non-synchronized pedestrians across 5 archetypes + horn reactions (`H`).

### Exploration, Controls, Cameras & Audio ([app.js](file:///d:/yatraindia/app.js), [index.html](file:///d:/yatraindia/index.html), [styles.css](file:///d:/yatraindia/styles.css))
- **Walking & Cultural Exploration**: Press `F` below 12 km/h to dismount beside the parked Bullet 350 (`walkerHero`), walk/sprint (`WASD` + `Shift`), sit on benches, or open bilingual Hindi/English cultural cards and collect monument postcards at the 9 landmarks & 4 street stalls + metro station.
- **Road-Graph Navigation & Fast Travel**: Dijkstra shortest-path routing (`computeRoute`) across the OSM road network (`navNodes`), rendered onto both minimap (`#mini`) and full map (`#atlas`), with `#mapSearch` live filter and `#fastTravel` teleportation.
- **Motorcycle, Physics, Camera & Audio**: Disc brake rotor/caliper, twin-pod gauges, suspension compression, idle vibration, fixed `1/60 s` physics + render interpolation, wet traction loss, Arcade/Realistic handling, 4 cameras (Chase, Close, Wide, Helmet POV), Photo Mode (`P`), layered Web Audio with independent Engine/Environment/Dialogue sliders + park bird chirps, and expanded landscape touch controls.

### World Streaming, Presets & Adaptive HUD
- **Spatial Chunks & LOD**: `260 m` grid (`worldChunks`) with velocity-lead preloading, crossed billboard tree impostors (`340 m / 305 m` hysteresis), building shadow distance culling (`< 220 m`), inline Blob **Web Worker** async Dijkstra routing (`requestRouteAsync`), and **IndexedDB** state persistence.
- **Quality Presets & Telemetry**: `Low`, `Medium`, `High`, `Cinematic` presets (plus `ultra` internal alias), sustained-FPS adaptive downscaling (`updatePerf` cooldown 15 s when average frame time > 36 ms), traffic/pedestrian density selectors, shader precompilation (`renderer.compile`), and `F3` Performance HUD (with WebGL 2 `EXT_disjoint_timer_query_webgl2` GPU ms & JS heap).

## 3. Observed Verification & Benchmarks
- **Simulation & Unit Suite (`node test.cjs`)**: All assertions pass after final edits (exit code `0`), covering opening flight, `2263 m` circuit `allowed()`, 5 main discoveries + `9` `LANDMARKS`, crash recovery, stopping distances (`5.34 m` @ 36 km/h, `19.65 m` @ 72 km/h), speed-dependent turn rate (`0.762` vs `0.237 rad/s`), 30/144 Hz camera delta (`0.087 m`), reverse delay, rain/night states, chunks, tree LOD impostors, IDM traffic braking, Helmet POV, Photo Mode, Perf HUD, `computeRoute`, `toggleWalk()`, walking movement, chai stall cultural card interaction, `honk()`, `fastTravelTo()`, and density scaling.
- **CPU Simulation Benchmark** (Node `v22.24.0` offscreen harness after final edits, 600 fixed steps = 10 s ride): `475.79 ms` total (**`0.7930 ms` per step**).
- **Offscreen Software WebGL (`@kmamal/gl` WebGL 1.0, `960x480`)**:
  - `High` preset (`drawDist = 760`): `150` draw calls, `216,894` triangles (`20 / 70` active chunks), `96` geometries, `28` textures (down from `242,258` baseline triangles).
  - `Low` preset (`drawDist = 380`, `512` shadows): `148` draw calls, `190,046` triangles (`7 / 70` active chunks).
  - Rendered frames inspected via `read_file`: [chase.jpg](file:///d:/yatraindia/chase.jpg), [look.jpg](file:///d:/yatraindia/look.jpg), plus Rain, Night, Walking (Chai Stall), and Central Secretariat Metro offscreen captures.

## 4. Unresolved Limitations & Next Steps
- **Real GPU Browser Frame Times**: Headless Chrome inside the workspace sandbox cannot initialize a hardware GPU context; real WebGL 2 60 FPS / 1% low GPU frame times (including HDR bloom & `PMREMGenerator` IBL) and mobile browser touch layout must be verified by opening [index.html](file:///d:/yatraindia/index.html) directly in a desktop/mobile browser and pressing `F3`.
- **Single-Bundle Offline Format**: To preserve zero-server `file://` execution (`three.min.js` UMD), external Draco/KTX2 compressed `.glb` rigs were not added.
- **Procedural Building Approximations**: Surrounding OSM buildings outside the custom landmark models remain modular procedural approximations derived from OSM footprints (`gate.json` / `metro.json`).
