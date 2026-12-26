import * as THREE from 'three'
import { SoundEngine } from '../audio/soundEngine'
import {
  buildRoadGraph,
  computeRouteSync,
  isPointAllowed,
  LANDMARKS,
  loadBundledGlobals,
  nearestNavNode,
  queryStreet,
  STOPS,
  type RoadGraph,
} from '../data/worldData'
import { buildMotorcycleAndRider, type MotorcycleAndRiderRig } from '../entities/motorcycleAndRider'
import {
  buildTrafficAndPedestrians,
  type LivingWorldController,
} from '../entities/trafficAndPedestrians'
import {
  createEnvironmentLighting,
  createSkyDome,
  createWorldUniforms,
  loadPackedTextures,
  type WorldUniforms,
} from '../graphics/materialsAndShaders'
import { detectWebGPUSupport } from '../graphics/tslShaders'
import { RecastCrowdManager } from '../navigation/recastCrowdManager'
import { loadProgress, saveProgress } from '../persistence/storage'
import { RapierBikePhysics, type TrafficColliderSpec } from '../physics/rapierBikePhysics'
import { useGameStore } from '../state/useGameStore'
import type { InteractableDef, QualityPreset, TimeOfDay, WeatherMode } from '../types/game'
import { buildDelhiWorld, type DelhiWorldAssets } from '../world/delhiWorldBuilder'

const PRESET_CONFIG: Record<
  QualityPreset,
  { scale: number; shadow: number; refl: boolean; bloom: boolean; drawDist: number; trafficMax: number }
> = {
  low: { scale: 0.72, shadow: 512, refl: false, bloom: false, drawDist: 380, trafficMax: 10 },
  medium: { scale: 0.9, shadow: 1024, refl: false, bloom: false, drawDist: 540, trafficMax: 16 },
  high: { scale: 1.0, shadow: 2048, refl: true, bloom: true, drawDist: 760, trafficMax: 26 },
  cinematic: { scale: 1.35, shadow: 2048, refl: true, bloom: true, drawDist: 1250, trafficMax: 34 },
}

const TOD_TABLE: Record<
  TimeOfDay,
  {
    dir: [number, number, number]
    sun: number
    sunI: number
    sky: number
    gnd: number
    hemiI: number
    zen: number
    hor: number
    fog: number
    fogD: number
    night: number
  }
> = {
  morning: { dir: [-0.65, 0.32, 0.68], sun: 0xffe6c4, sunI: 2.25, sky: 0x9fc9ff, gnd: 0x8b755c, hemiI: 0.58, zen: 0x2b6ec4, hor: 0xf4cea3, fog: 0xeedbc2, fogD: 0.0044, night: 0 },
  afternoon: { dir: [-0.28, 0.86, -0.42], sun: 0xfff5e0, sunI: 2.85, sky: 0x9ad0ff, gnd: 0x8a7d66, hemiI: 0.68, zen: 0x1b68cf, hor: 0xcde0ef, fog: 0xdbe5ec, fogD: 0.0034, night: 0 },
  golden: { dir: [-0.427, 0.388, -0.816], sun: 0xffd6a1, sunI: 2.55, sky: 0xaacbff, gnd: 0x91755a, hemiI: 0.6, zen: 0x1f62b5, hor: 0xf4b678, fog: 0xead0b3, fogD: 0.0042, night: 0 },
  sunset: { dir: [-0.52, 0.13, -0.84], sun: 0xff9452, sunI: 1.95, sky: 0x6d7ab5, gnd: 0x66493d, hemiI: 0.5, zen: 0x19295e, hor: 0xf07f4c, fog: 0xd18a66, fogD: 0.0048, night: 0.38 },
  night: { dir: [-0.35, 0.55, -0.75], sun: 0x88aee6, sunI: 0.55, sky: 0x36528a, gnd: 0x2a2730, hemiI: 0.45, zen: 0x050918, hor: 0x172440, fog: 0x121b2e, fogD: 0.0044, night: 1 },
}

const clamp01 = (t: number) => Math.min(1, Math.max(0, t))
const ease = (t: number) => {
  const c = clamp01(t)
  return c * c * (3 - 2 * c)
}
const damp = (from: number, to: number, rate: number, dt: number) =>
  from + (to - from) * (1 - Math.exp(-rate * dt))

export class DelhiRideEngine {
  public readonly scene = new THREE.Scene()
  public readonly camera = new THREE.PerspectiveCamera(64, 1, 0.08, 650)
  public readonly renderer: THREE.WebGLRenderer
  public readonly graph: RoadGraph
  public readonly physics = new RapierBikePhysics()
  public readonly recast = new RecastCrowdManager()
  public readonly sound = new SoundEngine()

  private readonly uniforms: WorldUniforms
  private readonly hemi: THREE.HemisphereLight
  private readonly bounce: THREE.DirectionalLight
  private readonly sun: THREE.DirectionalLight
  private readonly sky: THREE.Mesh
  private readonly worldAssets: DelhiWorldAssets
  private readonly rig: MotorcycleAndRiderRig
  private readonly living: LivingWorldController
  private readonly roadMirror: THREE.WebGLRenderTarget
  private readonly mirrorCamera = new THREE.PerspectiveCamera()

  // Weather particle buffers
  private readonly rainGeo: THREE.BufferGeometry
  private readonly rainMat: THREE.LineBasicMaterial
  private readonly rainPoints: THREE.LineSegments
  private readonly sprayGeo: THREE.BufferGeometry
  private readonly sprayMat: THREE.PointsMaterial
  private readonly sprayPoints: THREE.Points
  private readonly sprayVel = Array.from({ length: 48 }, () => ({ vx: 0, vy: 0, vz: 0, life: 0 }))
  private sprayCursor = 0

  // HDR Bloom post-process
  private bloom: {
    enabled: boolean
    hdr: THREE.WebGLRenderTarget | null
    a: THREE.WebGLRenderTarget | null
    b: THREE.WebGLRenderTarget | null
    cam: THREE.OrthographicCamera
    scene: THREE.Scene
    quad: THREE.Mesh | null
    bright: THREE.ShaderMaterial | null
    blur: THREE.ShaderMaterial | null
    comp: THREE.ShaderMaterial | null
  }

  // GPU Timing query (WebGL2)
  private timerExt: {
    TIME_ELAPSED_EXT: number
    GPU_DISJOINT_EXT: number
  } | null = null
  private gpuQuery: WebGLQuery | null = null
  private gpuMs = 0
  private lastDrawCalls = 0
  private lastTriangles = 0

  // Simulation state
  private keys = new Set<string>()
  private visited = new Set<number>()
  private postcards = new Set<number>()
  private target = 0
  private customDest: { name: string; x: number; z: number } | null = null
  private navPath: [number, number][] = []
  private lastRouteX = Infinity
  private lastRouteZ = Infinity
  private lastRouteGoal = ''

  private intro = 0
  private readonly introDuration = 13
  private started = false
  private camMode = 0
  private onFoot = false
  private walkX = -140
  private walkZ = -7.7
  private walkYaw = 0
  private walkPhase = 0
  private sittingBench: InteractableDef | null = null
  private nearbyInteract: InteractableDef | null = null
  private vibTime = 0
  private rainAmt = 0
  private wetness = 0
  private releaseGas = false
  private toast = 0
  private shadowX = Infinity
  private shadowZ = Infinity

  private rigCam = {
    angle: 0,
    lift: 0,
    goal: 0,
    tilt: 0,
    pointer: null as number | null,
    startX: 0,
    startY: 0,
    from: 0,
    base: 0,
    linger: 0,
    arm: Infinity,
    mode: null as number[] | null,
    photoZoom: 1,
  }

  private minimapCanvas: HTMLCanvasElement | null = null
  private atlasCanvas: HTMLCanvasElement | null = null
  private latestColliders: TrafficColliderSpec[] = []
  private frameHist: number[] = []
  private adaptHist: number[] = []
  private lastAdapt = 0
  private lastFrameTs = performance.now()
  private lastHudPush = -Infinity
  private accum = 0
  private rafId = 0
  private disposed = false

  private tmpColA = new THREE.Color()
  private tmpColB = new THREE.Color()
  private tmpVec = new THREE.Vector3()
  private webgpuAvailable = false

  constructor(container: HTMLElement) {
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.06
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFShadowMap
    renderer.shadowMap.autoUpdate = false
    container.appendChild(renderer.domElement)
    this.renderer = renderer

    const data = loadBundledGlobals()
    this.graph = buildRoadGraph(data.district, data.ringIds)
    this.physics.attachGraph(this.graph)

    const tex = loadPackedTextures(data.materialImages)
    const fallbackEnv = createEnvironmentLighting(renderer, this.scene, tex.sky)
    this.uniforms = createWorldUniforms()

    this.scene.fog = new THREE.FogExp2(0xead0b3, 0.0042)
    this.scene.environmentIntensity = 0.52
    this.hemi = new THREE.HemisphereLight(0xb4d2ff, 0x997c60, 0.6)
    this.bounce = new THREE.DirectionalLight(0xe0a268, 0.45)
    this.bounce.position.set(42, -18, 84)
    this.sun = new THREE.DirectionalLight(0xffd6a1, 2.55)
    this.sun.position.set(-58, 52, -110)
    this.sun.castShadow = true
    const initPreset = useGameStore.getState().quality
    this.sun.shadow.mapSize.set(PRESET_CONFIG[initPreset].shadow, PRESET_CONFIG[initPreset].shadow)
    Object.assign(this.sun.shadow.camera, { left: -64, right: 64, top: 64, bottom: -64, near: 1, far: 240 })
    this.sun.shadow.camera.updateProjectionMatrix()
    this.sun.shadow.normalBias = 0.026
    this.sun.shadow.bias = -0.00022
    this.scene.add(this.hemi, this.bounce, this.sun, this.sun.target)

    this.roadMirror = new THREE.WebGLRenderTarget(1024, 576, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    })
    this.uniforms.reflectionMap.value = this.roadMirror.texture

    this.sky = createSkyDome(this.uniforms)
    this.scene.add(this.sky)

    this.worldAssets = buildDelhiWorld(this.scene, data, this.graph, tex, this.uniforms)
    this.rig = buildMotorcycleAndRider(this.scene, tex, fallbackEnv)
    this.living = buildTrafficAndPedestrians(
      this.scene,
      this.graph,
      fallbackEnv,
      this.rig.shadowQuad,
      this.rig.occlusionTex,
    )

    // Weather rain & rear-wheel spray
    const RAIN_N = 520
    this.rainGeo = new THREE.BufferGeometry()
    this.rainGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Array(RAIN_N * 6).fill(0), 3))
    this.rainMat = new THREE.LineBasicMaterial({ color: 0xc9d9e8, transparent: true, opacity: 0, depthWrite: false })
    this.rainPoints = new THREE.LineSegments(this.rainGeo, this.rainMat)
    this.rainPoints.frustumCulled = false
    this.scene.add(this.rainPoints)
    for (let i = 0; i < RAIN_N; i++) this.seedRainDrop(i)

    const SPRAY_N = 48
    this.sprayGeo = new THREE.BufferGeometry()
    this.sprayGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Array(SPRAY_N * 3).fill(-10), 3))
    this.sprayMat = new THREE.PointsMaterial({ color: 0xdde6ee, size: 0.16, transparent: true, opacity: 0, depthWrite: false })
    this.sprayPoints = new THREE.Points(this.sprayGeo, this.sprayMat)
    this.sprayPoints.frustumCulled = false
    this.scene.add(this.sprayPoints)

    this.bloom = {
      enabled: false,
      hdr: null,
      a: null,
      b: null,
      cam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1),
      scene: new THREE.Scene(),
      quad: null,
      bright: null,
      blur: null,
      comp: null,
    }
    this.initBloom()

    const glCtx = renderer.getContext?.()
    if (renderer.capabilities?.isWebGL2 && glCtx) {
      this.timerExt = glCtx.getExtension('EXT_disjoint_timer_query_webgl2') as typeof this.timerExt
    }

    this.resize()
    this.installPointerControls(renderer.domElement)
    this.installKeyboardAndWindowListeners()
    this.updateEnvironment(0)
    this.latestColliders = this.living.stepTrafficAndWalkers(0, {
      trafficMax: PRESET_CONFIG[initPreset].trafficMax,
      trafficMult: 1,
      pedMult: 1,
      playerX: this.physics.x,
      playerZ: this.physics.z,
      playerSpeed: 0,
      grace: 2,
      started: false,
      onFoot: false,
      camPos: this.camera.position,
      drawDist: PRESET_CONFIG[initPreset].drawDist,
      sigRed: this.worldAssets.sigRed,
      sigGreen: this.worldAssets.sigGreen,
    })

    if (typeof renderer.compile === 'function') renderer.compile(this.scene, this.camera)
    this.bootstrapAsyncModules()
    this.rafId = requestAnimationFrame(this.loop)
  }

  private async bootstrapAsyncModules(): Promise<void> {
    const [rapierOk, recastOk, gpuOk] = await Promise.all([
      this.physics.init(this.living.traffic.length),
      this.recast.init(this.graph),
      detectWebGPUSupport(),
    ])
    this.webgpuAvailable = gpuOk
    if (recastOk) this.living.attachRecastAgents(this.recast)

    loadProgress((saved) => {
      if (!saved) return
      for (const id of saved.visited || []) this.visited.add(id)
      for (const id of saved.postcards || []) this.postcards.add(id)
      if (saved.quality && PRESET_CONFIG[saved.quality]) {
        this.applyQualityPreset(saved.quality)
        useGameStore.getState().setQuality(saved.quality)
      }
      this.pushHudState()
    })

    useGameStore.getState().pushTelemetry({
      ...useGameStore.getState().telemetry,
      physicsEngine: rapierOk ? 'Rapier3D WASM' : 'Fallback',
      navEngine: recastOk ? 'Recast WASM + Worker' : 'Graph Worker',
      backend: gpuOk && useGameStore.getState().preferWebGPU ? 'webgpu' : 'webgl2',
    })
  }

  setMapCanvases(minimap: HTMLCanvasElement | null, atlas: HTMLCanvasElement | null): void {
    this.minimapCanvas = minimap
    this.atlasCanvas = atlas
    if (atlas) this.drawMap(true)
  }

  private seedRainDrop(i: number, y0?: number): void {
    const pos = this.rainGeo.attributes.position.array as Float32Array
    const rx = (Math.random() - 0.5) * 46
    const ry = y0 !== undefined ? y0 : Math.random() * 24
    const rz = (Math.random() - 0.5) * 46
    pos[i * 6] = rx
    pos[i * 6 + 1] = ry
    pos[i * 6 + 2] = rz
    pos[i * 6 + 3] = rx - 0.06
    pos[i * 6 + 4] = ry + 0.72
    pos[i * 6 + 5] = rz - 0.03
  }

  private updateWeatherParticles(dt: number): void {
    this.rainMat.opacity = this.rainAmt * 0.38
    this.rainPoints.visible = this.rainAmt > 0.02 && this.camera.position.y < 55
    if (this.rainPoints.visible) {
      this.rainPoints.position.set(this.camera.position.x, 0, this.camera.position.z)
      const p = this.rainGeo.attributes.position.array as Float32Array
      for (let i = 0; i < 520; i++) {
        p[i * 6 + 1] -= dt * 24
        p[i * 6] += dt * 1.9
        p[i * 6 + 4] -= dt * 24
        p[i * 6 + 3] += dt * 1.9
        if (p[i * 6 + 1] < 0) this.seedRainDrop(i, 18 + Math.random() * 6)
      }
      this.rainGeo.attributes.position.needsUpdate = true
    }

    const spraying = this.wetness > 0.22 && Math.abs(this.physics.speed) > 5 && this.intro >= this.introDuration
    this.sprayMat.opacity = spraying ? Math.min(0.48, (this.wetness * Math.abs(this.physics.speed)) / 35) : 0
    this.sprayPoints.visible = this.sprayMat.opacity > 0.02
    if (this.sprayPoints.visible) {
      const spPos = this.sprayGeo.attributes.position.array as Float32Array
      if (dt > 0) {
        const sv = this.sprayVel[this.sprayCursor]
        this.sprayCursor = (this.sprayCursor + 1) % 48
        const bx = this.physics.x - Math.sin(this.physics.yaw) * 0.78
        const bz = this.physics.z + Math.cos(this.physics.yaw) * 0.78
        spPos[this.sprayCursor * 3] = bx + (Math.random() - 0.5) * 0.16
        spPos[this.sprayCursor * 3 + 1] = 0.18 + Math.random() * 0.1
        spPos[this.sprayCursor * 3 + 2] = bz + (Math.random() - 0.5) * 0.16
        sv.vx = -Math.sin(this.physics.yaw) * this.physics.speed * 0.3 + (Math.random() - 0.5) * 0.9
        sv.vy = 1.1 + Math.random() * 1.4
        sv.vz = Math.cos(this.physics.yaw) * this.physics.speed * 0.3 + (Math.random() - 0.5) * 0.9
        sv.life = 0.42
      }
      for (let i = 0; i < 48; i++) {
        const sv = this.sprayVel[i]
        if (sv.life > 0) {
          sv.life -= dt
          sv.vy -= 6.5 * dt
          spPos[i * 3] += sv.vx * dt
          spPos[i * 3 + 1] = Math.max(0.03, spPos[i * 3 + 1] + sv.vy * dt)
          spPos[i * 3 + 2] += sv.vz * dt
        } else {
          spPos[i * 3 + 1] = -10
        }
      }
      this.sprayGeo.attributes.position.needsUpdate = true
    }
  }

  private initBloom(): void {
    const r = this.renderer
    if (!r.capabilities?.isWebGL2 || !r.extensions) return
    if (!r.extensions.has('EXT_color_buffer_float') && !r.extensions.has('EXT_color_buffer_half_float')) {
      return
    }
    const opts: THREE.RenderTargetOptions = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true }
    const bOpts: THREE.RenderTargetOptions = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false }
    this.bloom.hdr = new THREE.WebGLRenderTarget(1, 1, opts)
    this.bloom.a = new THREE.WebGLRenderTarget(1, 1, bOpts)
    this.bloom.b = new THREE.WebGLRenderTarget(1, 1, bOpts)
    const vs = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}'
    this.bloom.bright = new THREE.ShaderMaterial({
      uniforms: { tSrc: { value: null } },
      depthTest: false,
      depthWrite: false,
      vertexShader: vs,
      fragmentShader: `varying vec2 vUv;uniform sampler2D tSrc;void main(){vec3 c=texture2D(tSrc,vUv).rgb;float br=max(c.r,max(c.g,c.b));float w=smoothstep(.92,1.65,br);gl_FragColor=vec4(c*w*.55,1.);}`,
    })
    this.bloom.blur = new THREE.ShaderMaterial({
      uniforms: { tSrc: { value: null }, dir: { value: new THREE.Vector2() } },
      depthTest: false,
      depthWrite: false,
      vertexShader: vs,
      fragmentShader: `varying vec2 vUv;uniform sampler2D tSrc;uniform vec2 dir;void main(){vec3 sum=texture2D(tSrc,vUv).rgb*.227027;sum+=(texture2D(tSrc,vUv+dir*1.384615).rgb+texture2D(tSrc,vUv-dir*1.384615).rgb)*.316216;sum+=(texture2D(tSrc,vUv+dir*3.230769).rgb+texture2D(tSrc,vUv-dir*3.230769).rgb)*.070270;gl_FragColor=vec4(sum,1.);}`,
    })
    this.bloom.comp = new THREE.ShaderMaterial({
      uniforms: { tSrc: { value: null }, tBloom: { value: null }, exposure: { value: 1.06 } },
      depthTest: false,
      depthWrite: false,
      vertexShader: vs,
      fragmentShader: `varying vec2 vUv;uniform sampler2D tSrc,tBloom;uniform float exposure;vec3 aces(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}void main(){vec3 c=texture2D(tSrc,vUv).rgb+texture2D(tBloom,vUv).rgb*.26;c*=exposure;c=aces(c);vec2 d=vUv-.5;c*=1.-dot(d,d)*.16;gl_FragColor=vec4(pow(c,vec3(1./2.2)),1.);}`,
    })
    this.bloom.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.bloom.comp)
    this.bloom.scene.add(this.bloom.quad)
    this.bloom.enabled = true
  }

  resize = (): void => {
    const q = useGameStore.getState().quality
    const s = PRESET_CONFIG[q].scale
    const w = window.innerWidth
    const h = window.innerHeight
    this.renderer.setPixelRatio(Math.min(devicePixelRatio * s, 1.65, Math.max(0.65, s * Math.sqrt(2304000 / Math.max(1, w * h)))))
    this.renderer.setSize(w, h)
    this.camera.aspect = w / Math.max(1, h)
    this.camera.fov = this.camera.aspect < 1 ? 79 : 64
    this.camera.updateProjectionMatrix()
    this.renderer.getDrawingBufferSize(this.uniforms.screenSize.value)
    const mw = Math.max(240, Math.round(this.uniforms.screenSize.value.x * 0.5))
    const mh = Math.max(160, Math.round(this.uniforms.screenSize.value.y * 0.5))
    this.roadMirror.setSize(mw, mh)
  }

  applyQualityPreset(name: QualityPreset): void {
    const p = PRESET_CONFIG[name]
    const st = useGameStore.getState()
    st.setReflections(p.refl && window.innerWidth >= 700)
    st.setPostfx(p.bloom)
    if (this.sun.shadow.mapSize.x !== p.shadow) {
      this.sun.shadow.mapSize.set(p.shadow, p.shadow)
      if (this.sun.shadow.map) {
        this.sun.shadow.map.dispose()
        this.sun.shadow.map = null
      }
      this.renderer.shadowMap.needsUpdate = true
    }
    this.resize()
  }

  private resetRig(): void {
    Object.assign(this.rigCam, {
      pointer: null,
      angle: 0,
      goal: 0,
      tilt: 0,
      lift: 0,
      linger: 0,
      arm: Infinity,
      mode: null,
      photoZoom: 1,
    })
  }

  private installPointerControls(canvas: HTMLCanvasElement): void {
    canvas.onpointerdown = (e) => {
      const st = useGameStore.getState()
      if ((st.paused && !st.photoMode) || this.intro < this.introDuration || this.rigCam.pointer !== null || e.button !== 0) return
      this.rigCam.pointer = e.pointerId
      this.rigCam.startX = e.clientX
      this.rigCam.startY = e.clientY
      this.rigCam.from = this.rigCam.angle
      this.rigCam.base = this.rigCam.lift
      canvas.setPointerCapture(e.pointerId)
    }
    canvas.onpointermove = (e) => {
      if (e.pointerId !== this.rigCam.pointer) return
      this.rigCam.goal = this.rigCam.from - ((e.clientX - this.rigCam.startX) * 2 * Math.PI) / Math.max(window.innerWidth, 540)
      this.rigCam.tilt = Math.max(-0.16, Math.min(0.58, this.rigCam.base + ((e.clientY - this.rigCam.startY) * 1.65) / window.innerHeight))
    }
    canvas.onlostpointercapture = (e) => {
      if (this.rigCam.pointer !== e.pointerId) return
      this.rigCam.pointer = null
      this.rigCam.linger = 0.9
    }
    canvas.onwheel = (e) => {
      if (!useGameStore.getState().photoMode) return
      e.preventDefault()
      this.rigCam.photoZoom = Math.max(0.35, Math.min(2.4, this.rigCam.photoZoom + e.deltaY * 0.0012))
    }
  }

  private installKeyboardAndWindowListeners(): void {
    window.addEventListener('resize', this.resize)
    window.addEventListener('blur', this.handleBlur)
    window.addEventListener('keydown', this.handleKeyDown)
    window.addEventListener('keyup', this.handleKeyUp)
  }

  private handleBlur = (): void => {
    this.keys.clear()
    this.rigCam.pointer = null
    if (this.started && !useGameStore.getState().paused) this.openPanel(false)
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    const k = e.key.toLowerCase()
    if (document.activeElement && document.activeElement.id === 'mapSearch' && k !== 'escape') return
    const st = useGameStore.getState()
    if (k === 'f3') {
      e.preventDefault()
      st.setPerfVisible(!st.perfVisible)
      return
    }
    if (k === 'p' && this.intro >= this.introDuration) {
      e.preventDefault()
      this.togglePhotoMode()
      return
    }
    if (st.photoMode) {
      if (k === 'escape') this.togglePhotoMode(false)
      return
    }
    if (st.paused && k !== 'm' && k !== 'escape') return
    if ([' ', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown'].includes(k)) e.preventDefault()
    if (e.repeat) return
    if (this.intro < this.introDuration) {
      this.skipIntro()
      if (!['arrowup', 'w', 'arrowdown', 's'].includes(k)) return
    }
    if (k === 'm' || k === 'escape') {
      e.preventDefault()
      if (st.activeCard) st.setActiveCard(null)
      else this.openPanel(k === 'm')
    } else if (k === 'c') {
      this.changeView()
    } else if (k === 'v') {
      this.toggleSound()
    } else if (k === 'h') {
      this.honk()
    } else if (k === 'f' || k === 'e') {
      this.toggleWalk()
    } else if (k === 't') {
      const list: TimeOfDay[] = ['morning', 'afternoon', 'golden', 'sunset', 'night']
      const next = list[(list.indexOf(st.todMode) + 1) % list.length]
      st.setTodMode(next)
      this.notify('Time: ' + next)
    } else if (k === 'y') {
      const list: WeatherMode[] = ['clear', 'cloudy', 'rain', 'haze']
      const next = list[(list.indexOf(st.weatherMode) + 1) % list.length]
      st.setWeatherMode(next)
      this.notify('Weather: ' + next)
    } else {
      if (k === 'r') {
        this.resetBike()
        this.notify('Bike reset')
      }
      this.keys.add(k)
    }
  }

  private handleKeyUp = (e: KeyboardEvent): void => {
    const k = e.key.toLowerCase()
    this.keys.delete(k)
    if (k === 'arrowup' || k === 'w') this.releaseGas = false
  }

  setVirtualKey(key: string, down: boolean): void {
    if (this.intro < this.introDuration && down && (key === 'w' || key === 'arrowup')) {
      this.skipIntro()
    }
    if (down) this.keys.add(key)
    else this.keys.delete(key)
  }

  skipIntro = (): void => {
    this.resetRig()
    this.intro = this.introDuration
    this.rig.poseRider(1, {
      introDone: true,
      speed: 0,
      steer: 0,
      lean: 0,
      pitch: 0,
      pressure: 0,
      planted: 1,
      shift: 0,
    })
    this.keys.clear()
    this.pushHudState()
  }

  replayIntro = (): void => {
    this.resume()
    this.resetBike()
    this.intro = 0
    this.started = false
    this.pushHudState()
  }

  resetBike = (): void => {
    this.onFoot = false
    this.sittingBench = null
    this.rig.setRiderMountedVisible(true)
    this.rig.walkerHero.visible = false
    this.physics.reset()
    this.resetRig()
  }

  notify(msg: string): void {
    useGameStore.getState().setNotice(msg)
    this.toast = 2.5
  }

  toggleSound = (): void => {
    const enabled = this.sound.toggle()
    useGameStore.getState().setSoundEnabled(enabled)
  }

  honk = (): void => {
    const px = this.onFoot ? this.walkX : this.physics.x
    const pz = this.onFoot ? this.walkZ : this.physics.z
    this.living.triggerHornReaction(px, pz)
    this.sound.chirpHorn(true, useGameStore.getState().paused)
    this.notify('Horn!')
  }

  changeView = (): void => {
    this.camMode = (this.camMode + 1) % 4
    const label = ['Chase camera', 'Close camera', 'Wide camera', 'Helmet POV'][this.camMode]
    this.notify(label)
  }

  togglePhotoMode = (force?: boolean): void => {
    const st = useGameStore.getState()
    const next = force !== undefined ? force : !st.photoMode
    st.setPhotoMode(next)
    if (!next) this.rigCam.photoZoom = 1
  }

  openPanel = (map: boolean): void => {
    const st = useGameStore.getState()
    if (st.paused && !st.photoMode) {
      this.resume()
      return
    }
    if (st.photoMode) st.setPhotoMode(false)
    st.setActiveCard(null)
    this.keys.clear()
    this.rigCam.pointer = null
    st.setPanelMode(map ? 'map' : 'pause')
    if (map && this.atlasCanvas) this.drawMap(true)
  }

  resume = (): void => {
    useGameStore.getState().setPanelMode('none')
  }

  selectLandmarkTarget(idx: number): void {
    if (idx >= 0 && idx < 5) {
      this.target = idx
      this.customDest = null
    } else if (LANDMARKS[idx]) {
      this.customDest = { name: LANDMARKS[idx].name, x: LANDMARKS[idx].x, z: LANDMARKS[idx].z }
    }
    this.lastRouteX = Infinity
    this.pushHudState()
    if (this.atlasCanvas) this.drawMap(true)
    this.resume()
  }

  selectCustomDestination(name: string, x: number, z: number): void {
    this.customDest = { name, x, z }
    this.lastRouteX = Infinity
    this.pushHudState()
    if (this.atlasCanvas) this.drawMap(true)
    this.resume()
  }

  fastTravelTo(px: number, pz: number, label: string): void {
    const ni = nearestNavNode(this.graph, px, pz)
    const [nx, nz] = this.graph.navNodes[ni] || [px, pz]
    this.onFoot = false
    this.sittingBench = null
    this.rig.setRiderMountedVisible(true)
    this.rig.walkerHero.visible = false
    this.physics.reset(nx, nz, this.physics.yaw)
    this.checkDiscovery(nx, nz)
    this.notify('Arrived at ' + label)
    this.resume()
  }

  toggleWalk = (): void => {
    const st = useGameStore.getState()
    if (st.activeCard) {
      st.setActiveCard(null)
      return
    }
    if (this.onFoot) {
      if (this.sittingBench) {
        this.sittingBench = null
        this.notify('Standing')
        return
      }
      const bikeDist = Math.hypot(this.walkX - this.physics.x, this.walkZ - this.physics.z)
      if (
        this.nearbyInteract &&
        this.nearbyInteract.type !== 'landmark' &&
        Math.hypot(this.walkX - this.nearbyInteract.x, this.walkZ - this.nearbyInteract.z) < bikeDist
      ) {
        if (this.nearbyInteract.type === 'bench') {
          this.sittingBench = this.nearbyInteract
          this.walkX = this.nearbyInteract.x
          this.walkZ = this.nearbyInteract.z
          this.walkYaw = this.nearbyInteract.ry || 0
        }
        st.setActiveCard(this.nearbyInteract)
        if (this.sound.enabled) this.sound.playChime()
        return
      }
      if (bikeDist < 4.8) {
        this.onFoot = false
        this.sittingBench = null
        this.rig.setRiderMountedVisible(true)
        this.rig.walkerHero.visible = false
        this.rig.rider.rotation.z = 0
        this.notify('Mounted motorcycle')
        return
      }
      if (this.nearbyInteract) {
        st.setActiveCard(this.nearbyInteract)
        if (this.sound.enabled) this.sound.playChime()
        return
      }
      this.notify(`Walk back to bike (${Math.round(bikeDist)} m) to mount`)
    } else {
      if (Math.abs(this.physics.speed) >= 3.5) {
        this.notify('Slow down below 12 km/h to dismount')
        return
      }
      if (this.nearbyInteract && this.nearbyInteract.type === 'stall') {
        st.setActiveCard(this.nearbyInteract)
        if (this.sound.enabled) this.sound.playChime()
        return
      }
      this.physics.speed = 0
      this.onFoot = true
      this.sittingBench = null
      this.walkX = this.physics.x - Math.cos(this.physics.yaw) * 1.05
      this.walkZ = this.physics.z - Math.sin(this.physics.yaw) * 1.05
      this.walkYaw = this.physics.yaw
      this.rig.setRiderMountedVisible(false)
      this.notify('Walking mode · WASD walk, Shift sprint, F interact/mount')
    }
    this.pushHudState()
  }

  completeCardAction(): void {
    const st = useGameStore.getState()
    const card = st.activeCard
    if (!card) return
    if (card.idx !== undefined) {
      this.postcards.add(card.idx)
      saveProgress({
        visited: [...this.visited],
        postcards: [...this.postcards],
        quality: st.quality,
      })
    }
    this.notify(
      card.type === 'stall'
        ? `Tasted ${card.title.split(' · ')[0]} — refreshing!`
        : card.type === 'landmark'
          ? 'Saved landmark postcard'
          : 'Resuming exploration',
    )
    st.setActiveCard(null)
    this.pushHudState()
  }

  private getNavGoal(): { name: string; x: number; z: number } | null {
    if (this.customDest) return this.customDest
    if (this.target >= 0 && STOPS[this.target]) {
      return { name: STOPS[this.target][0], x: STOPS[this.target][1], z: STOPS[this.target][2] }
    }
    return null
  }

  drawMap(full = false): void {
    const canvas = full ? this.atlasCanvas : this.minimapCanvas
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const size = canvas.width
    const k = full ? 0.31 : 1.14
    const px = this.onFoot ? this.walkX : this.physics.x
    const pz = this.onFoot ? this.walkZ : this.physics.z
    const pyaw = this.onFoot ? this.walkYaw : this.physics.yaw

    ctx.save()
    ctx.fillStyle = '#385449'
    ctx.fillRect(0, 0, size, size)
    ctx.translate(size / 2, size / 2)
    ctx.scale(k, k)
    if (!full) {
      ctx.rotate(-pyaw)
      ctx.translate(-px, -pz)
    }

    ctx.drawImage(this.worldAssets.groundCanvas, -1024, -1024, 2048, 2048)

    const goal = this.getNavGoal()
    if (goal) {
      const gKey = `${goal.name}:${goal.x},${goal.z}`
      if (Math.hypot(px - this.lastRouteX, pz - this.lastRouteZ) > 18 || this.lastRouteGoal !== gKey) {
        this.lastRouteX = px
        this.lastRouteZ = pz
        this.lastRouteGoal = gKey
        if (!this.navPath.length) {
          this.navPath = computeRouteSync(this.graph, px, pz, goal.x, goal.z)
        }
        this.recast.requestRoadRouteAsync(px, pz, goal.x, goal.z, (pts) => {
          this.navPath = pts
        })
      }
      if (this.navPath.length > 1) {
        ctx.save()
        ctx.strokeStyle = '#ff8c3a'
        ctx.lineWidth = full ? 9 : 6
        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'
        ctx.setLineDash([12, 8])
        ctx.beginPath()
        ctx.moveTo(this.navPath[0][0], this.navPath[0][1])
        for (let i = 1; i < this.navPath.length; i++) ctx.lineTo(this.navPath[i][0], this.navPath[i][1])
        ctx.stroke()
        ctx.restore()
      }
    } else {
      this.navPath = []
    }

    const dot = (X: number, Z: number, r: number, c: string) => {
      ctx.fillStyle = c
      ctx.beginPath()
      ctx.arc(X, Z, r, 0, Math.PI * 2)
      ctx.fill()
    }

    for (let i = 0; i < LANDMARKS.length; i++) {
      const L = LANDMARKS[i]
      const isSel = (goal && goal.x === L.x && goal.z === L.z) || (i === this.target && !this.customDest)
      const isFound = i < 5 ? this.visited.has(i) : this.postcards.has(i)
      dot(L.x, L.z, full ? 15 : 12, '#132032')
      dot(L.x, L.z, full ? 10 : 8, isSel ? '#ff641d' : isFound ? '#54dc8e' : '#fff')
      if (full) {
        ctx.font = 'bold 30px Arial'
        ctx.textAlign = 'center'
        ctx.fillStyle = 'white'
        ctx.strokeStyle = '#121a29'
        ctx.lineWidth = 6
        const label = L.name.split(' · ')[0]
        ctx.strokeText(label, L.x, L.z + 50)
        ctx.fillText(label, L.x, L.z + 50)
      }
    }

    if (this.onFoot) {
      dot(this.physics.x, this.physics.z, 11, '#182436')
      dot(this.physics.x, this.physics.z, 7, '#f3c14b')
    }

    ctx.translate(px, pz)
    ctx.rotate(pyaw)
    ctx.beginPath()
    ctx.moveTo(0, -18)
    ctx.lineTo(12, 13)
    ctx.lineTo(0, 7)
    ctx.lineTo(-12, 13)
    ctx.closePath()
    ctx.lineWidth = 3
    ctx.strokeStyle = 'white'
    ctx.stroke()
    ctx.fillStyle = '#1284ed'
    ctx.fill()
    ctx.restore()
  }

  private checkDiscovery(px: number, pz: number): void {
    let dirty = false
    for (let i = 0; i < STOPS.length; i++) {
      const [name, X, Z] = STOPS[i]
      if (Math.hypot(px - X, pz - Z) < (i === 1 ? 66 : 25) && (!this.visited.has(i) || this.target === i)) {
        this.visited.add(i)
        this.postcards.add(i)
        dirty = true
        this.notify(
          this.visited.size === 5 ? 'All 5 main landmarks found · Keep exploring!' : `${name} discovered!`,
        )
        if (this.target === i) this.target = STOPS.findIndex((_, j) => !this.visited.has(j))
      }
    }
    for (let i = 0; i < LANDMARKS.length; i++) {
      const L = LANDMARKS[i]
      if (!this.postcards.has(i) && Math.hypot(px - L.x, pz - L.z) < 34) {
        this.postcards.add(i)
        dirty = true
        this.notify(`Postcard collected: ${L.name}`)
      }
    }
    if (dirty) {
      saveProgress({
        visited: [...this.visited],
        postcards: [...this.postcards],
        quality: useGameStore.getState().quality,
      })
    }
  }

  private updateInteractables(): void {
    const px = this.onFoot ? this.walkX : this.physics.x
    const pz = this.onFoot ? this.walkZ : this.physics.z
    let best: InteractableDef | null = null
    let bd = 5.2
    for (const item of this.worldAssets.interactables) {
      const d = Math.hypot(px - item.x, pz - item.z)
      if (d < bd) {
        bd = d
        best = item
      }
    }
    if (!best) {
      for (let i = 0; i < LANDMARKS.length; i++) {
        const L = LANDMARKS[i]
        if (Math.hypot(px - L.x, pz - L.z) < 28) {
          best = {
            type: 'landmark',
            idx: i,
            x: L.x,
            z: L.z,
            title: `${L.name} · ${L.hi}`,
            hi: `${L.hi} — दिल्ली धरोहर पोस्टकार्ड`,
            en: L.desc,
          }
          break
        }
      }
    }
    this.nearbyInteract = best
  }

  private updateEnvironment(dt: number): void {
    const st = useGameStore.getState()
    const rate = dt ? Math.min(1, dt * 2.4) : 1
    const t = TOD_TABLE[st.todMode]
    const isRain = st.weatherMode === 'rain'
    const isCloudy = st.weatherMode === 'cloudy' || isRain
    const isHaze = st.weatherMode === 'haze'

    this.rainAmt += ((isRain ? 1 : 0) - this.rainAmt) * rate
    this.wetness += ((isRain ? 0.94 : 0) - this.wetness) * rate
    this.uniforms.uWet.value = this.wetness
    this.uniforms.uCloud.value += ((isRain ? 0.92 : isCloudy ? 0.78 : 0) - this.uniforms.uCloud.value) * rate
    this.uniforms.uNight.value += (t.night - this.uniforms.uNight.value) * rate
    this.uniforms.uRainTime.value += dt
    this.uniforms.uWindTime.value += dt

    this.tmpVec.set(...t.dir).normalize()
    this.uniforms.uSunDir.value.lerp(this.tmpVec, rate).normalize()
    this.tmpColA.setHex(t.sun)
    if (isCloudy) this.tmpColA.lerp(this.tmpColB.setHex(0xc8d2de), 0.55)
    this.sun.color.lerp(this.tmpColA, rate)
    this.sun.intensity += (t.sunI * (isCloudy ? 0.42 : isHaze ? 0.72 : 1) - this.sun.intensity) * rate
    this.hemi.color.lerp(this.tmpColA.setHex(t.sky), rate)
    this.hemi.groundColor.lerp(this.tmpColB.setHex(t.gnd), rate)
    this.hemi.intensity += (t.hemiI * (isCloudy ? 0.88 : 1) - this.hemi.intensity) * rate
    this.bounce.intensity += (0.45 * (1 - 0.65 * t.night) * (isCloudy ? 0.6 : 1) - this.bounce.intensity) * rate
    this.scene.environmentIntensity = (0.55 - 0.35 * t.night) * (isCloudy ? 0.65 : 1)

    this.uniforms.uZenith.value.lerp(this.tmpColA.setHex(t.zen), rate)
    this.uniforms.uHorizon.value.lerp(this.tmpColB.setHex(isCloudy ? 0x98a4b0 : isHaze ? 0xe8c79e : t.hor), rate)
    const fogTarget = isCloudy ? 0x9ea8b2 : isHaze ? 0xe2c29d : t.fog
    ;(this.scene.fog as THREE.FogExp2).color.lerp(this.tmpColA.setHex(fogTarget), rate)
    const baseFogD = isRain ? 0.0054 : isHaze ? 0.0072 : isCloudy ? 0.0045 : t.fogD
    ;(this.scene.fog as THREE.FogExp2).density = baseFogD / (1 + Math.max(0, this.camera.position.y) * 0.047)

    const starMat = this.sky.userData.starMat as THREE.PointsMaterial
    starMat.opacity = clamp01((this.uniforms.uNight.value - 0.45) * 1.8) * (1 - this.uniforms.uCloud.value * 0.9)

    const glow = this.uniforms.uNight.value
    this.worldAssets.lampGlowMat.emissiveIntensity = 0.22 + glow * 2.4
    this.worldAssets.gateGlow.intensity = glow * 26
    this.worldAssets.canopyGlow.intensity = glow * 18
    this.rig.headBeam.intensity = 1.6 + glow * 11.5 + this.rainAmt * 2.2
    this.rig.headBeam.distance = 24 + glow * 16
    ;(this.rig.headLens.material as THREE.MeshStandardMaterial).emissiveIntensity = 1.6 + glow * 1.8
  }

  private cameraLimit(angle: number, len: number, rx: number, rz: number): number {
    const sx = Math.sin(angle)
    const cz = Math.cos(angle)
    const pa = Math.atan(0.055)
    for (let d = 0.45; d < len; d += 0.15) {
      const X = rx - sx * d
      const Z = rz + cz * d
      const side = Math.abs(Z * Math.cos(pa) - X * Math.sin(pa))
      if ((Math.abs(X * Math.cos(pa) + Z * Math.sin(pa)) < 8.95 && side > 5.28 && side < 14.4) || Math.hypot(X - 161, Z - 9) < 7.4) {
        return Math.max(0.5, d - 0.35)
      }
    }
    return len
  }

  private followCamera(dt: number, rx: number, rz: number, ry: number): void {
    const st = useGameStore.getState()
    const steady = st.steadyCamera
    const photo = st.photoMode
    const tx = this.onFoot ? this.walkX : rx
    const tz = this.onFoot ? this.walkZ : rz
    const ty = this.onFoot ? this.walkYaw : ry

    this.rigCam.linger -= dt
    const v = this.onFoot ? (this.sittingBench ? 0 : 2.2) : Math.abs(this.physics.speed)
    if (!photo && this.rigCam.pointer === null && this.rigCam.linger <= 0 && v > 0.35) {
      const turns = Math.round(this.rigCam.angle / (2 * Math.PI)) * 2 * Math.PI
      this.rigCam.goal = turns
      this.rigCam.tilt = 0
    }
    const smoothing = steady ? 1 : 1 - Math.exp(-dt * (this.rigCam.pointer === null ? 5 : 21))
    this.rigCam.angle += (this.rigCam.goal - this.rigCam.angle) * smoothing
    this.rigCam.lift += (this.rigCam.tilt - this.rigCam.lift) * smoothing

    if (this.camMode === 3 && !photo) {
      const tilt = steady ? 0 : this.physics.lean * 0.38
      const lookOff = this.keys.has('q') ? Math.PI : this.rigCam.angle
      this.camera.position.set(tx - Math.sin(ty) * 0.05, this.onFoot ? 1.68 : 1.62 + this.physics.suspOffset * 0.6, tz + Math.cos(ty) * 0.05)
      this.camera.rotation.order = 'YXZ'
      this.camera.rotation.set(-0.07 - (this.onFoot ? 0 : this.physics.pitch * 0.9) + this.rigCam.lift * 0.5, -ty - lookOff, this.onFoot ? 0 : tilt)
      this.camera.fov = (this.camera.aspect < 1 ? 78 : 66) + (steady || this.onFoot ? 0 : v * 0.22)
      this.rigCam.arm = 0.2
      return
    }

    const close = this.camMode === 1
    const wide = this.camMode === 2
    const desired = this.onFoot
      ? [3.6 * (photo ? this.rigCam.photoZoom : 1), 1.88, 0.11, this.camera.aspect < 1 ? 76 : 58]
      : [
          ((close ? 3.15 : wide ? 7.5 : 5.18) + v * 0.035) * (photo ? this.rigCam.photoZoom : 1),
          close ? 1.73 : wide ? 3.72 : 2.46,
          close ? 0.082 : wide ? 0.227 : 0.149,
          (this.camera.aspect < 1 ? 76 : close ? 62 : 57) + (steady || photo ? 0 : v * 0.26),
        ]
    if (!this.rigCam.mode || !dt || steady || photo) this.rigCam.mode = desired
    else this.rigCam.mode = desired.map((goal, i) => damp(this.rigCam.mode![i], goal, 8, dt))

    const offset = this.keys.has('q') ? Math.PI : this.rigCam.angle
    const facing = (this.onFoot ? this.walkYaw : this.physics.chase) + offset
    const [distance, height, down, fov] = this.rigCam.mode
    const desiredArm = distance * Math.cos(this.rigCam.lift)
    const limit = this.cameraLimit(facing, desiredArm, tx, tz)
    this.rigCam.arm = !Number.isFinite(this.rigCam.arm) || !dt || steady || photo ? limit : Math.min(limit, damp(this.rigCam.arm, limit, 9, dt))
    const pull = clamp01(1 - this.rigCam.arm / desiredArm)
    const bob = steady || photo || this.onFoot ? 0 : 0.009 * Math.sin(this.physics.travel * 2.4) * clamp01(v / 8) - this.physics.pitch * 1.2
    const cy = Math.max(1.05, height + bob + distance * Math.sin(this.rigCam.lift) + pull * 0.7)
    this.camera.position.set(tx - Math.sin(facing) * this.rigCam.arm, cy, tz + Math.cos(facing) * this.rigCam.arm)
    const focus = height - distance * Math.tan(down)
    const aim = Math.atan2(cy - focus, this.rigCam.arm)
    const peek = steady || photo || this.onFoot ? 0 : (ty - this.physics.chase) * 0.47 * Math.cos(offset)
    this.camera.rotation.order = 'YXZ'
    this.camera.rotation.set(-aim, -facing - peek, steady || this.onFoot ? 0 : this.physics.lean * 0.085)
    this.camera.fov = fov
  }

  private flyIntro(): void {
    const t = this.intro
    const h = 30000 * Math.exp(-8.67 * Math.pow(clamp01(t / 8), 1.42))
    const alpha = 0.7 * (1 - clamp01(t / 8)) - 0.4
    const destination = new THREE.Vector3(this.physics.x, 1, this.physics.z)
    const anchor = new THREE.Vector3(0, 0, 0).lerp(destination, ease((t - 4.8) / 3.2))
    const pos = new THREE.Vector3(-h * 0.4, h, h * alpha).add(anchor)
    const orbit = ease((t - 7.2) / 4.55) * 2.24
    const close = new THREE.Vector3(this.physics.x + 3.25 * Math.cos(orbit), 1.38 + 0.24 * Math.cos(orbit), this.physics.z - 3.25 * Math.sin(orbit))
    pos.lerp(close, ease((t - 6.4) / 1.85))
    const end = ease((t - 10.8) / 2.2)
    pos.lerp(new THREE.Vector3(this.physics.x - 5.18 * Math.sin(this.physics.yaw), 2.46, this.physics.z + 5.18 * Math.cos(this.physics.yaw)), end)
    this.camera.position.copy(pos)
    anchor.lerp(new THREE.Vector3(this.physics.x + 4 * Math.sin(this.physics.yaw), 1.08, this.physics.z - 4 * Math.cos(this.physics.yaw)), end)
    this.camera.lookAt(anchor)
    this.rig.poseRider(clamp01((t - 8.2) / 3.3), {
      introDone: false,
      speed: 0,
      steer: 0,
      lean: 0,
      pitch: 0,
      pressure: 0,
      planted: 1,
      shift: 0,
    })
  }

  private drawReflection(): void {
    const st = useGameStore.getState()
    if (!st.reflections || this.wetness < 0.08 || this.camera.position.y > 40) return
    this.mirrorCamera.copy(this.camera)
    this.mirrorCamera.position.y = -this.camera.position.y
    this.mirrorCamera.rotation.x = -this.mirrorCamera.rotation.x
    this.mirrorCamera.rotation.z = -this.mirrorCamera.rotation.z
    this.mirrorCamera.updateMatrixWorld()
    this.sky.visible = false
    this.rig.bike.visible = false
    this.renderer.setRenderTarget(this.roadMirror)
    this.renderer.render(this.scene, this.mirrorCamera)
    this.renderer.setRenderTarget(null)
    this.sky.visible = true
    this.rig.bike.visible = true
  }

  private projection(): void {
    const q = useGameStore.getState().quality
    this.worldAssets.updateChunks(this.camera.position, this.physics.yaw, this.physics.speed, PRESET_CONFIG[q].drawDist)
    const alt = Math.max(0, this.camera.position.y)
    this.camera.near = Math.max(0.06, alt * 0.009)
    this.camera.far = Math.max(2200, alt * 4)
    this.sky.scale.setScalar(this.camera.far / 520)
    this.sky.position.copy(this.camera.position)
    this.camera.updateProjectionMatrix()
    this.drawReflection()
  }

  private renderFrame(): void {
    const gl = this.renderer.capabilities?.isWebGL2
      ? (this.renderer.getContext() as WebGL2RenderingContext)
      : null
    if (this.timerExt && this.gpuQuery && gl) {
      if (gl.getQueryParameter(this.gpuQuery, gl.QUERY_RESULT_AVAILABLE)) {
        if (!gl.getParameter(this.timerExt.GPU_DISJOINT_EXT)) {
          this.gpuMs = (gl.getQueryParameter(this.gpuQuery, gl.QUERY_RESULT) as number) / 1e6
        }
        gl.deleteQuery(this.gpuQuery)
        this.gpuQuery = null
      }
    }

    const st = useGameStore.getState()
    const canQuery = Boolean(this.timerExt && !this.gpuQuery && st.perfVisible && gl)
    if (canQuery && gl && this.timerExt) {
      this.gpuQuery = gl.createQuery()
      if (this.gpuQuery) gl.beginQuery(this.timerExt.TIME_ELAPSED_EXT, this.gpuQuery)
    }

    if (!this.bloom.enabled || !st.postfx || !this.bloom.hdr || !this.bloom.a || !this.bloom.b || !this.bloom.quad || !this.bloom.bright || !this.bloom.blur || !this.bloom.comp) {
      this.renderer.render(this.scene, this.camera)
      this.lastDrawCalls = this.renderer.info.render.calls
      this.lastTriangles = this.renderer.info.render.triangles
      if (canQuery && gl && this.timerExt) gl.endQuery(this.timerExt.TIME_ELAPSED_EXT)
      return
    }

    this.renderer.getDrawingBufferSize(this.uniforms.screenSize.value)
    const w = Math.max(2, Math.round(this.uniforms.screenSize.value.x))
    const h = Math.max(2, Math.round(this.uniforms.screenSize.value.y))
    if (this.bloom.hdr.width !== w || this.bloom.hdr.height !== h) {
      this.bloom.hdr.setSize(w, h)
      this.bloom.a.setSize(Math.max(2, w >> 2), Math.max(2, h >> 2))
      this.bloom.b.setSize(Math.max(2, w >> 2), Math.max(2, h >> 2))
    }

    const prevTM = this.renderer.toneMapping
    this.renderer.toneMapping = THREE.NoToneMapping
    this.renderer.setRenderTarget(this.bloom.hdr)
    this.renderer.render(this.scene, this.camera)
    this.lastDrawCalls = this.renderer.info.render.calls
    this.lastTriangles = this.renderer.info.render.triangles
    this.bloom.quad.material = this.bloom.bright
    this.bloom.bright.uniforms.tSrc.value = this.bloom.hdr.texture
    this.renderer.setRenderTarget(this.bloom.a)
    this.renderer.render(this.bloom.scene, this.bloom.cam)
    this.bloom.quad.material = this.bloom.blur
    this.bloom.blur.uniforms.tSrc.value = this.bloom.a.texture
    this.bloom.blur.uniforms.dir.value.set(1 / this.bloom.a.width, 0)
    this.renderer.setRenderTarget(this.bloom.b)
    this.renderer.render(this.bloom.scene, this.bloom.cam)
    this.bloom.blur.uniforms.tSrc.value = this.bloom.b.texture
    this.bloom.blur.uniforms.dir.value.set(0, 1 / this.bloom.a.height)
    this.renderer.setRenderTarget(this.bloom.a)
    this.renderer.render(this.bloom.scene, this.bloom.cam)
    this.bloom.quad.material = this.bloom.comp
    this.bloom.comp.uniforms.tSrc.value = this.bloom.hdr.texture
    this.bloom.comp.uniforms.tBloom.value = this.bloom.a.texture
    this.renderer.setRenderTarget(null)
    this.renderer.render(this.bloom.scene, this.bloom.cam)
    this.renderer.toneMapping = prevTM
    if (canQuery && gl && this.timerExt) gl.endQuery(this.timerExt.TIME_ELAPSED_EXT)
  }

  private stepSimulation(dt: number): void {
    const st = useGameStore.getState()
    const trafficMult = st.trafficDensity === 'low' ? 0.4 : st.trafficDensity === 'medium' ? 0.72 : 1
    const pedMult = st.pedDensity === 'low' ? 0.4 : st.pedDensity === 'medium' ? 0.72 : 1

    this.worldAssets.breeze(dt)
    this.latestColliders = this.living.stepTrafficAndWalkers(dt, {
      trafficMax: PRESET_CONFIG[st.quality].trafficMax,
      trafficMult,
      pedMult,
      playerX: this.physics.x,
      playerZ: this.physics.z,
      playerSpeed: this.physics.speed,
      grace: this.physics.grace,
      started: this.started,
      onFoot: this.onFoot,
      camPos: this.camera.position,
      drawDist: PRESET_CONFIG[st.quality].drawDist,
      sigRed: this.worldAssets.sigRed,
      sigGreen: this.worldAssets.sigGreen,
    })
    this.updateWeatherParticles(dt)

    if (this.onFoot) {
      const held = (a: string, b: string) => this.keys.has(a) || this.keys.has(b)
      const moveF = Number(held('w', 'arrowup')) - Number(held('s', 'arrowdown'))
      const turn = Number(held('d', 'arrowright')) - Number(held('a', 'arrowleft'))
      const sprint = this.keys.has('shift')
      if (moveF !== 0) {
        this.sittingBench = null
        this.walkYaw += turn * dt * 2.4
        const sp = (sprint ? 4.6 : 2.25) * moveF
        const nx = this.walkX + Math.sin(this.walkYaw) * sp * dt
        const nz = this.walkZ - Math.cos(this.walkYaw) * sp * dt
        if (Math.max(Math.abs(nx), Math.abs(nz)) < 960) {
          this.walkX = nx
          this.walkZ = nz
        }
        this.walkPhase += Math.abs(sp) * dt * 3.4
      } else if (turn !== 0 && !this.sittingBench) {
        this.walkYaw += turn * dt * 2.6
      }
      this.checkDiscovery(this.walkX, this.walkZ)
      this.updateInteractables()
      return
    }

    const held = (a: string, b: string) => this.keys.has(a) || this.keys.has(b)
    if (!held('w', 'arrowup')) this.releaseGas = false
    const gas = !this.releaseGas && held('w', 'arrowup')
    const back = held('s', 'arrowdown')
    const brake = this.keys.has(' ')
    const turn = Number(held('d', 'arrowright')) - Number(held('a', 'arrowleft'))
    if (gas || back) this.started = true

    this.physics.step(
      dt,
      {
        gas,
        back,
        brake,
        turn,
        handlingMode: st.handlingMode,
        wetness: this.wetness,
        introDone: this.intro >= this.introDuration,
      },
      this.latestColliders,
      () => this.notify('Bike down · Recovering'),
    )
    for (const w of this.rig.wheels) w.rotation.x = -this.physics.travel / 0.342
    this.checkDiscovery(this.physics.x, this.physics.z)
    this.updateInteractables()
  }

  private renderView(dt: number, alpha: number): void {
    const p = this.physics
    const rx = p.prevX + (p.x - p.prevX) * alpha
    const rz = p.prevZ + (p.z - p.prevZ) * alpha
    const ry = p.prevYaw + (p.yaw - p.prevYaw) * alpha
    this.rig.bike.position.set(rx, 0, rz)
    this.rig.bike.rotation.y = -ry

    if (this.onFoot) {
      const st = useGameStore.getState()
      const moving = this.keys.has('w') || this.keys.has('arrowup') || this.keys.has('s') || this.keys.has('arrowdown')
      this.rig.poseWalker(this.walkX, this.walkZ, this.walkYaw, this.walkPhase, Boolean(this.sittingBench), moving, this.camMode !== 3 || st.photoMode)
      this.rig.rider.rotation.z = 0.08
      this.rig.rider.position.y = 0
      this.followCamera(dt, this.walkX, this.walkZ, this.walkYaw)
      this.sky.position.copy(this.camera.position)
      if (Math.hypot(this.walkX - this.shadowX, this.walkZ - this.shadowZ) > 12) {
        this.shadowX = this.walkX
        this.shadowZ = this.walkZ
        this.sun.target.position.set(this.walkX, 0, this.walkZ)
        this.sun.position.set(this.walkX + this.uniforms.uSunDir.value.x * 135, Math.max(18, this.uniforms.uSunDir.value.y * 135), this.walkZ + this.uniforms.uSunDir.value.z * 135)
        this.renderer.shadowMap.needsUpdate = true
      }
      return
    }

    this.rig.walkerHero.visible = false
    const fall = p.crash ? ease((1.45 - p.crash) / 0.47) : 0
    this.rig.rider.rotation.z = p.crash ? 1.37 * fall : p.lean
    this.rig.rider.position.y = fall * 0.19
    this.vibTime += dt
    const st = useGameStore.getState()
    const vib = st.steadyCamera || p.crash ? 0 : Math.sin(this.vibTime * p.rpm * 0.09) * 0.0018 * (0.4 + p.throttle * 0.6)
    this.rig.chassis.position.y = p.suspOffset + vib
    this.rig.chassis.rotation.x = -p.pitch
    this.rig.fork.rotation.y = -p.steer
    ;(this.rig.lamp.material as THREE.MeshPhysicalMaterial).emissiveIntensity = p.pressure * 2.6 + 0.6 + this.uniforms.uNight.value * 0.4

    if (this.intro >= this.introDuration) {
      this.rig.poseRider(1, {
        introDone: true,
        speed: p.speed,
        steer: p.steer,
        lean: p.lean,
        pitch: p.pitch,
        pressure: p.pressure,
        planted: p.planted,
        shift: p.shift,
      })
    }
    this.followCamera(dt, rx, rz, ry)
    this.sky.position.copy(this.camera.position)
    if (Math.hypot(rx - this.shadowX, rz - this.shadowZ) > 12) {
      this.shadowX = rx
      this.shadowZ = rz
      this.sun.target.position.set(rx, 0, rz)
      this.sun.position.set(rx + this.uniforms.uSunDir.value.x * 135, Math.max(18, this.uniforms.uSunDir.value.y * 135), rz + this.uniforms.uSunDir.value.z * 135)
      this.renderer.shadowMap.needsUpdate = true
    }
  }

  private roadHint(): string {
    const p = this.physics
    if (this.onFoot || p.crash || p.speed < 5 || Math.abs(p.steer) > 0.26) return ''
    const range = p.speed * 0.75 + (p.speed * p.speed) / 15 + 4
    const curve = Math.tan(p.steer) / 1.39
    for (let d = 2; d < range; d += 2) {
      const h = curve * d * 0.5
      const chord = Math.abs(h) < 0.0001 ? d : (d * Math.sin(h)) / h
      const X = p.x + Math.sin(p.yaw + h) * chord
      const Z = p.z - Math.cos(p.yaw + h) * chord
      if (!isPointAllowed(this.graph, X, Z)) {
        if (Math.max(Math.abs(X), Math.abs(Z)) > 960) return 'Map edge · Turn back'
        if (Math.hypot(X - 161, Z - 9) < 63) return 'Canopy circle · Brake and turn'
        return 'Road edge · Slow down'
      }
    }
    return ''
  }

  private pushHudState(): void {
    this.drawMap(false)
    const st = useGameStore.getState()
    const px = this.onFoot ? this.walkX : this.physics.x
    const pz = this.onFoot ? this.walkZ : this.physics.z
    const pyaw = this.onFoot ? this.walkYaw : this.physics.yaw
    const goal = this.getNavGoal()

    let interactPrompt: string | null = null
    if (!st.paused && !st.photoMode && (this.onFoot || Math.abs(this.physics.speed) < 3.5)) {
      if (this.nearbyInteract) {
        interactPrompt = this.sittingBench === this.nearbyInteract ? '[F] Stand up' : `[F] ${this.nearbyInteract.title}`
      } else if (this.onFoot && Math.hypot(this.walkX - this.physics.x, this.walkZ - this.physics.z) < 4.5) {
        interactPrompt = '[F] Mount Bullet 350'
      }
    }

    const introT = this.intro
    const isIntro = introT < this.introDuration
    const stName = queryStreet(this.graph, px, pz).name || (Math.hypot(px, pz) < 180 ? 'India Gate' : 'New Delhi')

    st.pushHudSnapshot({
      speedKmh: Math.round(this.onFoot ? (this.sittingBench ? 0 : this.keys.has('shift') ? 16 : 8) : Math.abs(this.physics.speed) * 3.6),
      gearLabel: this.onFoot ? 'W' : this.physics.speed < 0 ? 'R' : String(this.physics.gear || 'N'),
      targetName: goal ? goal.name : 'Free ride',
      distanceText: goal ? `${Math.round(Math.hypot(px - goal.x, pz - goal.z))} m` : `${this.postcards.size} / ${LANDMARKS.length}`,
      arrowRad: !goal ? 0 : Math.atan2(goal.x - px, goal.z - pz) - pyaw,
      foundText: `${this.visited.size} / 5 FOUND · ${this.postcards.size}/${LANDMARKS.length} CARDS`,
      areaName: `${this.onFoot ? '[On Foot] ' : ''}${stName}`,
      caution: this.roadHint(),
      onFoot: this.onFoot,
      isIntro,
      introChapter: introT < 4 ? 'DELHI' : introT < 8 ? 'INDIA GATE' : 'BULLET 350',
      introCaption:
        introT < 4
          ? 'INDIA   /   28.613° N   77.229° E'
          : introT < 8
            ? 'KARTAVYA PATH   /   NEW DELHI'
            : 'HERITAGE GREEN   /   350 CC',
      introOpacity: isIntro ? Math.min(ease(introT / 0.7), 1 - ease((introT - 11) / 1)) : 0,
      interactPrompt,
      visitedIds: [...this.visited],
      postcardIds: [...this.postcards],
      targetIndex: this.target,
      customDestName: this.customDest?.name ?? null,
    })
  }

  private pushTelemetryMetrics(frameMs: number, cpuMs: number): void {
    const st = useGameStore.getState()
    this.adaptHist.push(frameMs)
    if (this.adaptHist.length > 150) this.adaptHist.shift()
    if (this.adaptHist.length === 150 && st.quality !== 'low' && performance.now() - this.lastAdapt > 15000) {
      const avgAdapt = this.adaptHist.reduce((s, v) => s + v, 0) / this.adaptHist.length
      if (avgAdapt > 36) {
        const order: QualityPreset[] = ['cinematic', 'high', 'medium', 'low']
        const nxt = order[Math.min(order.length - 1, order.indexOf(st.quality) + 1)]
        if (nxt && nxt !== st.quality) {
          this.lastAdapt = performance.now()
          this.adaptHist.length = 0
          st.setQuality(nxt)
          this.applyQualityPreset(nxt)
          this.notify(`Adaptive quality: ${nxt.toUpperCase()}`)
        }
      }
    }

    if (!st.perfVisible) return
    this.frameHist.push(frameMs)
    if (this.frameHist.length > 90) this.frameHist.shift()
    const sorted = [...this.frameHist].sort((a, b) => b - a)
    const p99 = sorted[Math.max(0, Math.floor(sorted.length * 0.01))] || frameMs
    const avg = this.frameHist.reduce((s, v) => s + v, 0) / this.frameHist.length
    const info = this.renderer.info
    const perfMem = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory

    st.pushTelemetry({
      fps: Math.round(1000 / Math.max(0.1, avg)),
      low1Fps: Math.round(1000 / Math.max(0.1, p99)),
      frameMs,
      cpuMs,
      gpuMs: this.gpuMs,
      drawCalls: this.lastDrawCalls || info.render.calls,
      triangles: this.lastTriangles || info.render.triangles,
      activeChunks: this.worldAssets.activeChunksCount.value,
      totalChunks: this.worldAssets.worldChunks.size,
      activeCars: this.living.activeCars,
      activeWalkers: this.living.activeWalkers,
      recastAgents: this.recast.agents.length,
      rapierBodies: this.physics.world ? this.physics.world.bodies.len() : 0,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      heapMb: perfMem ? Math.round(perfMem.usedJSHeapSize / 1048576) : null,
      backend: this.webgpuAvailable && st.preferWebGPU ? 'webgpu' : 'webgl2',
      physicsEngine: this.physics.ready ? 'Rapier3D WASM' : 'Fallback',
      navEngine: this.recast.initialized ? 'Recast WASM + Worker' : 'Graph Worker',
    })
  }

  private loop = (now: number): void => {
    if (this.disposed) return
    const frameStart = performance.now()
    const dt = Math.min(0.08, Math.max(0, (now - this.lastFrameTs) / 1000))
    this.lastFrameTs = now

    const st = useGameStore.getState()
    this.sound.engVol = st.volEngine
    this.sound.envVol = st.volEnv
    this.sound.dlgVol = st.volDlg

    const px = this.onFoot ? this.walkX : this.physics.x
    const pz = this.onFoot ? this.walkZ : this.physics.z
    let minCarDist = 99
    for (const t of this.living.traffic) {
      if (!t.car.visible) continue
      const d = Math.hypot(t.car.position.x - px, t.car.position.z - pz)
      if (d < minCarDist) minCarDist = d
    }
    let minStallDist = 99
    for (const item of this.worldAssets.interactables) {
      if (item.type !== 'stall') continue
      const d = Math.hypot(item.x - px, item.z - pz)
      if (d < minStallDist) minStallDist = d
    }

    this.sound.update({
      dt,
      paused: st.paused,
      onFoot: this.onFoot,
      rpm: this.physics.rpm,
      throttle: this.physics.throttle,
      speed: this.physics.speed,
      pressure: this.physics.pressure,
      wetness: this.wetness,
      rainAmt: this.rainAmt,
      nightAmt: this.uniforms.uNight.value,
      activeCars: this.living.activeCars,
      minCarDist,
      minStallDist,
      px,
      pz,
    })

    this.updateEnvironment(dt)

    if (!st.paused) {
      if (this.toast > 0 && (this.toast -= dt) <= 0) st.setNotice('')
      if (this.intro < this.introDuration) {
        this.intro += dt
        this.living.stepTrafficAndWalkers(dt, {
          trafficMax: PRESET_CONFIG[st.quality].trafficMax,
          trafficMult: 1,
          pedMult: 1,
          playerX: this.physics.x,
          playerZ: this.physics.z,
          playerSpeed: 0,
          grace: 2,
          started: false,
          onFoot: false,
          camPos: this.camera.position,
          drawDist: PRESET_CONFIG[st.quality].drawDist,
          sigRed: this.worldAssets.sigRed,
          sigGreen: this.worldAssets.sigGreen,
        })
        this.updateWeatherParticles(dt)
        this.renderView(dt, 1)
        if (this.intro >= this.introDuration) this.skipIntro()
        else this.flyIntro()
        if (now - this.lastHudPush >= 50) {
          this.pushHudState()
          this.lastHudPush = now
        }
        this.projection()
        this.renderFrame()
        this.rafId = requestAnimationFrame(this.loop)
        return
      }

      this.accum += dt
      const step = 1 / 60
      while (this.accum >= step) {
        this.stepSimulation(step)
        this.accum -= step
      }
      this.renderView(dt, this.accum / step)
      this.projection()
      if (now - this.lastHudPush >= 50) {
        this.pushHudState()
        this.lastHudPush = now
      }
      const cpuMs = performance.now() - frameStart
      this.renderFrame()
      this.pushTelemetryMetrics(performance.now() - frameStart, cpuMs)
    } else if (st.photoMode) {
      this.followCamera(dt, this.physics.x, this.physics.z, this.physics.yaw)
      this.projection()
      this.renderFrame()
    }

    this.rafId = requestAnimationFrame(this.loop)
  }

  dispose(): void {
    this.disposed = true
    cancelAnimationFrame(this.rafId)
    window.removeEventListener('resize', this.resize)
    window.removeEventListener('blur', this.handleBlur)
    window.removeEventListener('keydown', this.handleKeyDown)
    window.removeEventListener('keyup', this.handleKeyUp)
    this.recast.dispose()
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }
}
