import * as THREE from 'three'
import { alongCircuit, type RoadGraph } from '../data/worldData'
import type { RecastCrowdManager } from '../navigation/recastCrowdManager'
import type { TrafficColliderSpec } from '../physics/rapierBikePhysics'

export type VehicleKind = 'car' | 'auto' | 'bus' | 'scooter' | 'van'

export interface TrafficActor {
  car: THREE.Group
  pos: number
  dir: number
  auto: boolean
  bus: boolean
  scooter: boolean
  van: boolean
  kind: VehicleKind
  speed: number
  parked: boolean
  braking: boolean
}

export interface WalkerActor {
  person: THREE.Group
  legs: THREE.Group[]
  arms: THREE.Group[]
  X: number
  s: number
  v: number
  phase: number
  chat: boolean
  arch: number
  react: number
  recastIndex: number
}

export interface LivingWorldController {
  traffic: TrafficActor[]
  walkers: WalkerActor[]
  activeCars: number
  activeWalkers: number
  stepTrafficAndWalkers: (
    dt: number,
    opts: {
      trafficMax: number
      trafficMult: number
      pedMult: number
      playerX: number
      playerZ: number
      playerSpeed: number
      grace: number
      started: boolean
      onFoot: boolean
      camPos: THREE.Vector3
      drawDist: number
      sigRed: THREE.MeshStandardMaterial
      sigGreen: THREE.MeshStandardMaterial
    },
  ) => TrafficColliderSpec[]
  triggerHornReaction: (px: number, pz: number) => void
  attachRecastAgents: (recast: RecastCrowdManager) => void
}

export function buildTrafficAndPedestrians(
  scene: THREE.Scene,
  graph: RoadGraph,
  fallbackEnv: THREE.Texture,
  shadowQuad: THREE.PlaneGeometry,
  occlusionTex: THREE.CanvasTexture,
): LivingWorldController {
  const dark = 0x19212a
  const white = 0xfff5df
  const gold = 0xffb418
  const red = 0xce3821
  const glass = 0x354c58
  const metal = 0xb1babd

  const pedMat = new THREE.MeshStandardMaterial({ roughness: 0.76, metalness: 0.06 })
  const carGlass = new THREE.MeshPhysicalMaterial({
    color: 0x1b2b34,
    roughness: 0.06,
    metalness: 0.85,
    clearcoat: 1,
    envMap: fallbackEnv,
    envMapIntensity: 1.4,
  })
  const carPaint = new THREE.MeshPhysicalMaterial({
    roughness: 0.24,
    metalness: 0.32,
    clearcoat: 0.9,
    clearcoatRoughness: 0.08,
    envMap: fallbackEnv,
    envMapIntensity: 1.25,
  })
  const carTail = new THREE.MeshStandardMaterial({
    color: 0xd82a1a,
    emissive: 0xd91808,
    emissiveIntensity: 1.1,
    roughness: 0.2,
  })
  const carHead = new THREE.MeshStandardMaterial({
    color: 0xfff7dc,
    emissive: 0xffdf9a,
    emissiveIntensity: 1.4,
    roughness: 0.15,
  })

  const cube = new THREE.BoxGeometry()
  const tube = new THREE.CylinderGeometry(0.5, 0.5, 1, 16)
  const pedShape = new THREE.SphereGeometry(0.5, 12, 8)
  const tmp = new THREE.Object3D()
  const batch = new Map<THREE.BufferGeometry, [THREE.Matrix4, THREE.Color][]>()

  let seed = 109
  const rand = () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }

  const part = (
    g: THREE.BufferGeometry,
    c: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ) => {
    tmp.position.set(x, y, z)
    tmp.rotation.set(rx, ry, rz)
    tmp.scale.set(w, h, d)
    tmp.updateMatrix()
    let arr = batch.get(g)
    if (!arr) {
      arr = []
      batch.set(g, arr)
    }
    arr.push([tmp.matrix.clone(), new THREE.Color(c)])
  }
  const box = (c: number, x: number, y: number, z: number, w: number, h: number, d: number, rx = 0, ry = 0, rz = 0) =>
    part(cube, c, x, y, z, w, h, d, rx, ry, rz)
  const cyl = (c: number, x: number, y: number, z: number, w: number, h: number, d: number, rx = 0, ry = 0, rz = 0) =>
    part(tube, c, x, y, z, w, h, d, rx, ry, rz)
  const mkShadow = (parent: THREE.Object3D, w: number, d: number) => {
    const m = new THREE.Mesh(
      shadowQuad,
      new THREE.MeshBasicMaterial({ map: occlusionTex, transparent: true, opacity: 0.45, depthWrite: false }),
    )
    m.rotation.x = -Math.PI / 2
    m.scale.set(w, d, 1)
    m.position.set(0, 0.033, 0)
    parent.add(m)
  }

  const walkers: WalkerActor[] = []
  const walkerTops = [0x2c3e55, 0xeab95c, 0x973233, 0xf1e9dd, 0x2e6f6e, 0x5a3e6b, 0x3d5c3a]
  const walkerPants = [0x242a32, 0x3a4858, 0x4a3d33, 0x1e2228]

  const flushPed = (parent: THREE.Object3D) => {
    for (const [g, items] of batch) {
      const m = new THREE.InstancedMesh(g, pedMat, items.length)
      items.forEach(([mat, col], i) => {
        m.setMatrixAt(i, mat)
        m.setColorAt(i, col)
      })
      m.castShadow = m.receiveShadow = true
      parent.add(m)
    }
    batch.clear()
  }

  for (let i = 0; i < 24; i++) {
    const person = new THREE.Group()
    const legs: THREE.Group[] = []
    const arms: THREE.Group[] = []
    const arch = i % 5
    const top = walkerTops[i % walkerTops.length]
    const pants = walkerPants[i % walkerPants.length]
    const skin = [0x995c3b, 0x854e32, 0xa86b49][i % 3]
    part(pedShape, top, 0, 1.12, 0, 0.46, 0.71, 0.285)
    part(pedShape, top, 0, 1.32, 0, 0.503, 0.26, 0.296)
    if (arch === 1) box(0x284b70, 0, 1.18, 0.21, 0.3, 0.36, 0.15)
    part(pedShape, skin, 0, 1.566, 0, 0.244, 0.315, 0.243)
    part(pedShape, arch === 2 ? 0xd6c39a : 0x231e1a, 0, 1.663, 0.021, arch === 2 ? 0.34 : 0.256, arch === 2 ? 0.14 : 0.18, arch === 2 ? 0.34 : 0.251)
    flushPed(person)

    for (const side of [-1, 1]) {
      const arm = new THREE.Group()
      arm.position.set(side * 0.227, 1.36, 0)
      arms.push(arm)
      person.add(arm)
      part(pedShape, top, 0, -0.12, 0, 0.145, 0.33, 0.16)
      cyl(skin, 0, -0.36, 0, 0.105, 0.392, 0.106)
      flushPed(arm)

      const leg = new THREE.Group()
      leg.position.set(side * 0.1, 0.88, 0)
      legs.push(leg)
      person.add(leg)
      cyl(pants, 0, -0.41, 0, 0.174, 0.85, 0.18)
      part(pedShape, dark, 0, -0.826, -0.046, 0.174, 0.127, 0.3)
      flushPed(leg)
    }
    person.scale.setScalar(0.88 + rand() * 0.21)
    mkShadow(person, 0.35, 0.53)
    scene.add(person)
    const chat = i >= 18
    const cx = chat ? -142 + (i - 18) * 15 : -162 + i * 6.5
    const cs = i % 2 ? 1 : -1
    walkers.push({
      person,
      legs,
      arms,
      X: cx,
      s: cs,
      v: chat ? 0 : (0.76 + rand() * 0.65) * (i % 3 ? -1 : 1),
      phase: rand() * Math.PI * 2,
      chat,
      arch,
      react: 0,
      recastIndex: -1,
    })
  }

  const traffic: TrafficActor[] = []
  const tyre = (x: number, y: number, z: number, r: number) => {
    cyl(0x10141a, x, y, z, r, 0.23, r, 0, 0, Math.PI / 2)
    cyl(metal, x, y, z, r * 0.68, 0.24, r * 0.68, 0, 0, Math.PI / 2)
    cyl(dark, x, y, z, r * 0.52, 0.25, r * 0.52, 0, 0, Math.PI / 2)
  }

  const spawnVehicle = (pos: number, dir: number, kind: VehicleKind, color: number, parked = false) => {
    const car = new THREE.Group()
    const auto = kind === 'auto'
    const bus = kind === 'bus'
    const scooter = kind === 'scooter'
    const van = kind === 'van'
    if (bus) {
      box(color, 0, 1.45, 0, 2.45, 2.4, 8.6)
      box(glass, 0, 1.78, 0, 2.49, 0.95, 7.8)
      box(dark, 0, 2.7, 0, 2.2, 0.18, 7.9)
      for (const s of [-1, 1]) {
        tyre(s * 1.12, 0.45, 2.6, 0.9)
        tyre(s * 1.12, 0.45, -2.5, 0.9)
        box(red, 0.82 * s, 0.75, 4.32, 0.36, 0.24, 0.08)
        box(white, 0.82 * s, 0.75, -4.32, 0.4, 0.24, 0.08)
      }
    } else if (scooter) {
      box(color, 0, 0.62, 0, 0.46, 0.52, 1.65)
      box(dark, 0, 0.86, 0.18, 0.34, 0.18, 0.68)
      box(color, 0, 1.02, -0.56, 0.52, 0.32, 0.22)
      box(0x283645, 0, 1.34, 0.08, 0.36, 0.68, 0.26)
      box(dark, 0, 1.82, 0.02, 0.32, 0.32, 0.32)
      tyre(0, 0.26, 0.58, 0.52)
      tyre(0, 0.26, -0.58, 0.52)
      box(red, 0, 0.78, 0.85, 0.18, 0.12, 0.06)
      box(white, 0, 0.92, -0.7, 0.18, 0.16, 0.06)
    } else if (van) {
      box(color, 0, 1.02, 0, 2.05, 1.45, 4.85)
      box(glass, 0, 1.45, -1.65, 1.86, 0.58, 1.25)
      box(dark, 0, 0.4, 2.44, 2.06, 0.18, 0.1)
      box(dark, 0, 0.4, -2.44, 2.06, 0.18, 0.1)
    } else if (auto) {
      box(0x16854c, 0, 0.68, 0, 1.6, 0.96, 2.62)
      box(gold, 0, 1.55, 0.07, 1.66, 0.99, 2.53)
      box(glass, 0, 1.52, 0.04, 1.71, 0.68, 2.59)
      box(gold, 0, 2, 0.04, 1.79, 0.24, 2.71)
      box(dark, 0, 1.53, 1.35, 1.68, 0.87, 0.04)
      box(glass, 0, 1.59, 1.39, 1, 0.43, 0.04)
      tyre(0, 0.32, -1.25, 0.62)
    } else {
      box(color, 0, 0.62, 0, 1.94, 0.66, 4.28)
      box(dark, 0, 0.38, 2.15, 1.96, 0.18, 0.12)
      box(dark, 0, 0.38, -2.15, 1.96, 0.18, 0.12)
      box(glass, 0, 1.24, 0.18, 1.76, 0.58, 2.35)
      box(color, 0, 1.56, 0.22, 1.72, 0.11, 1.95)
      box(glass, 0, 1.22, -1.04, 1.74, 0.52, 0.36, -0.48)
      box(glass, 0, 1.24, 1.38, 1.74, 0.5, 0.32, 0.42)
      box(dark, 0, 0.64, -2.15, 0.9, 0.28, 0.06)
    }
    if (!bus && !scooter) {
      for (const s of [-1, 1]) {
        tyre(s * (auto ? 0.78 : 0.95), 0.33, auto ? 0.85 : van ? 1.5 : 1.32, 0.66)
        if (!auto) tyre(s * 0.95, 0.33, van ? -1.5 : -1.32, 0.66)
        box(red, 0.63 * s, 0.83, auto ? 1.33 : van ? 2.44 : 2.12, 0.32, 0.22, 0.07)
        box(white, 0.63 * s, 0.83, auto ? -1.32 : van ? -2.44 : -2.12, 0.36, 0.22, 0.07)
        box(auto ? gold : color, s * (auto ? 0.84 : 0.92), 1.5, 0, 0.09, 0.81, 0.13)
      }
      box(gold, 0, 0.54, auto ? 1.34 : van ? 2.44 : 2.12, 0.49, 0.16, 0.08)
    }
    for (const [g, items] of batch) {
      const byMat = new Map<THREE.Material, [THREE.Matrix4, THREE.Color][]>()
      for (const item of items) {
        const hex = item[1].getHex()
        const mat =
          hex === glass
            ? carGlass
            : hex === red
              ? carTail
              : hex === white
                ? carHead
                : hex === 0x10141a || hex === dark
                  ? pedMat
                  : carPaint
        let arr = byMat.get(mat)
        if (!arr) {
          arr = []
          byMat.set(mat, arr)
        }
        arr.push(item)
      }
      for (const [mat, parts] of byMat) {
        const mesh = new THREE.InstancedMesh(g, mat, parts.length)
        parts.forEach(([m, c], i) => {
          mesh.setMatrixAt(i, m)
          mesh.setColorAt(i, mat === carGlass || mat === carTail || mat === carHead ? new THREE.Color(0xffffff) : c)
        })
        mesh.receiveShadow = true
        car.add(mesh)
      }
    }
    batch.clear()
    mkShadow(car, scooter ? 0.48 : bus ? 1.85 : 1.35, scooter ? 1.1 : bus ? 4.7 : auto ? 1.7 : 2.52)
    scene.add(car)
    traffic.push({
      car,
      pos,
      dir,
      auto,
      bus,
      scooter,
      van,
      kind,
      speed: bus ? 8.2 : scooter ? 11.8 : 10.4,
      parked,
      braking: false,
    })
  }

  for (let i = 0; i < 36; i++) {
    const kind: VehicleKind =
      i % 12 === 0 ? 'bus' : i % 7 === 0 ? 'scooter' : i % 9 === 0 ? 'van' : i % 3 === 0 ? 'auto' : 'car'
    const col =
      kind === 'bus'
        ? i % 2
          ? 0x1f8c4d
          : 0xc73624
        : kind === 'van'
          ? 0xf2ede0
          : [white, 0x355576, red, 0x969da1, 0x274e5e][i % 5]
    spawnVehicle((i * graph.circuit) / 36, 1, kind, col, false)
  }
  for (const [px, pz, pr, pc] of [
    [156, 56, 0.42, 0x969da1],
    [-174, 48, 1.45, 0x355576],
    [-172, -44, 1.65, white],
  ]) {
    spawnVehicle(0, 1, 'car', pc, true)
    const p = traffic[traffic.length - 1]
    p.car.position.set(px, 0, pz)
    p.car.rotation.y = pr
  }

  // Batch traffic + walker geometry into global InstancedMesh buckets for minimal draw calls
  interface BucketItem {
    m: THREE.InstancedMesh
    matrix: THREE.Matrix4
    color: THREE.Color
  }
  const buckets = new Map<string, { geometry: THREE.BufferGeometry; material: THREE.Material; isShadow: boolean; items: BucketItem[]; mesh?: THREE.InstancedMesh }>()
  const identity = new THREE.Matrix4()
  const neutral = new THREE.Color()
  const actors: THREE.Group[] = [...walkers.map((w) => w.person), ...traffic.map((v) => v.car)]

  for (const root of actors) {
    root.traverse((obj) => {
      const m = obj as THREE.InstancedMesh
      if (!m.isMesh) return
      const key = m.geometry === shadowQuad ? 'shadows' : m.geometry.uuid + ':' + (m.material as THREE.Material).uuid
      let b = buckets.get(key)
      if (!b) {
        b = {
          geometry: m.geometry,
          material: m.material as THREE.Material,
          isShadow: m.geometry === shadowQuad,
          items: [],
        }
        buckets.set(key, b)
      }
      for (let i = 0; i < (m.count || 1); i++) {
        const matrix = identity.clone()
        const color = neutral.clone()
        if (m.isInstancedMesh) {
          m.getMatrixAt(i, matrix)
          m.getColorAt(i, color)
        }
        b.items.push({ m, matrix, color })
      }
      m.visible = false
    })
  }

  for (const b of buckets.values()) {
    const im = new THREE.InstancedMesh(b.geometry, b.material, b.items.length)
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    im.frustumCulled = false
    im.castShadow = !b.isShadow
    im.receiveShadow = b.material === pedMat || b.material === carPaint
    scene.add(im)
    b.mesh = im
  }

  let sigClock = 0
  let walkTick = 0
  let recastRef: RecastCrowdManager | null = null
  const transform = new THREE.Matrix4()

  const controller: LivingWorldController = {
    traffic,
    walkers,
    activeCars: 0,
    activeWalkers: 0,
    attachRecastAgents(recast) {
      recastRef = recast
      if (!recast.initialized) return
      for (let i = 0; i < walkers.length; i++) {
        const w = walkers[i]
        if (w.chat) continue
        const agent = recast.spawnPedestrianAgent(w.X, w.X * 0.055 + w.s * 8.8, w.s)
        if (agent) w.recastIndex = recast.agents.length - 1
      }
    },
    triggerHornReaction(px, pz) {
      for (const w of walkers) {
        if (Math.hypot(w.X - px, w.person.position.z - pz) < 28) w.react = 2.2
      }
    },
    stepTrafficAndWalkers(dt, opts) {
      sigClock += dt
      const phase = Math.floor(sigClock / 10) % 3
      opts.sigRed.emissiveIntensity = phase === 0 ? 1.8 : 0.12
      opts.sigGreen.emissiveIntensity = phase === 1 ? 1.8 : 0.12
      const redLight = phase === 0

      // Pedestrians synced with Recast Crowd where available + distance throttling
      walkTick++
      if (recastRef?.initialized && dt > 0) {
        recastRef.step(dt, opts.playerX, opts.playerZ)
      }
      for (let i = 0; i < walkers.length; i++) {
        const p = walkers[i]
        const pzEst = p.X * 0.055 + p.s * 8.8
        const dist = Math.hypot(p.X - opts.camPos.x, pzEst - opts.camPos.z)
        if (dist > 280) continue
        const far = dist > 95
        if (far && walkTick % 3 !== i % 3) continue
        const stepDt = far ? dt * 3 : dt
        if (p.react > 0) p.react = Math.max(0, p.react - stepDt)

        if (!p.chat && recastRef?.initialized && p.recastIndex >= 0 && recastRef.agents[p.recastIndex]) {
          const ag = recastRef.agents[p.recastIndex].agent
          const pos = ag.position()
          const vel = ag.velocity()
          const speedMag = Math.hypot(vel.x, vel.z)
          p.X = pos.x
          p.phase += speedMag * stepDt * 4.2
          const stride = Math.sin(p.phase)
          p.person.position.set(pos.x, Math.abs(stride) * 0.026, pos.z)
          if (speedMag > 0.1) p.person.rotation.y = Math.atan2(-vel.x, -vel.z)
          p.legs[0].rotation.x = 0.39 * stride
          p.legs[1].rotation.x = -p.legs[0].rotation.x
          p.arms[0].rotation.x = p.react > 0 ? -1.2 : -0.28 * stride
          p.arms[1].rotation.x = 0.28 * stride
        } else {
          if (!p.chat) {
            p.X += p.v * stepDt * (p.react > 0 ? 1.65 : 1)
            if (p.X > -44 || p.X < -166) p.v *= -1
            p.phase += Math.abs(p.v) * stepDt * 4.8
          } else {
            p.phase += stepDt * 1.8
          }
          const stride = p.chat ? 0 : Math.sin(p.phase)
          p.person.position.set(p.X, Math.abs(stride) * 0.026, p.X * 0.055 + p.s * (p.chat ? 9.2 : 8.79))
          p.person.rotation.y = p.chat ? (i % 2 ? 0 : Math.PI) : p.v > 0 ? -Math.PI / 2 : Math.PI / 2
          p.legs[0].rotation.x = 0.39 * stride
          p.legs[1].rotation.x = -p.legs[0].rotation.x
          p.arms[0].rotation.x = p.react > 0 ? -1.2 : -0.28 * stride
          p.arms[1].rotation.x = p.chat ? 0.25 * Math.sin(p.phase) : 0.28 * stride
        }
      }

      // IDM traffic simulation
      const aMax = 2.2
      const bComf = 3.2
      const s0 = 2.8
      const headway = 1.35
      const sqrtAB = 2 * Math.sqrt(aMax * bComf)
      const carCap = Math.round(opts.trafficMax * opts.trafficMult)
      const pedCap = Math.round(walkers.length * opts.pedMult)

      for (let i = 0; i < traffic.length; i++) {
        const v = traffic[i]
        if (v.parked || (dt > 0 && i >= carCap)) continue
        const lane = v.auto ? -3 : 3
        const v0 = v.scooter ? 11.8 : v.bus ? 8.2 : 10.4
        let sMin = 999
        let leadV = v0
        for (let j = 0; j < traffic.length; j++) {
          if (i === j || traffic[j].parked || j >= carCap) continue
          const o = traffic[j]
          if ((o.auto ? -3 : 3) !== lane) continue
          const gap = ((o.pos - v.pos + graph.circuit) % graph.circuit) - (o.bus ? 5.2 : 3.2)
          if (gap > 0 && gap < sMin) {
            sMin = gap
            leadV = o.speed
          }
        }
        if (redLight) {
          for (const sp of graph.ringSignals) {
            const sg = (sp - v.pos + graph.circuit) % graph.circuit
            if (sg > 1 && sg < 28 && sg < sMin) {
              sMin = sg
              leadV = 0
            }
          }
        }
        if (dt > 0 && opts.grace <= 0 && opts.started && !opts.onFoot) {
          const dx = opts.playerX - v.car.position.x
          const dz = opts.playerZ - v.car.position.z
          if (dx * dx + dz * dz < 225) {
            const fx = -Math.sin(v.car.rotation.y)
            const fz = -Math.cos(v.car.rotation.y)
            const fwd = dx * fx + dz * fz
            const side = Math.abs(dx * fz - dz * fx)
            if (fwd > 1.5 && fwd < sMin && side < 2.6) {
              sMin = fwd - 1.4
              leadV = Math.max(0, opts.playerSpeed)
            }
          }
        }
        const dv = v.speed - leadV
        const sStar = s0 + Math.max(0, v.speed * headway + (v.speed * dv) / sqrtAB)
        const idmAccel = dt > 0 ? aMax * (1 - (v.speed / v0) ** 4 - (sStar / Math.max(0.35, sMin)) ** 2) : 0
        v.speed = Math.max(0, Math.min(v0, v.speed + idmAccel * dt))
        v.braking = idmAccel < -1.1
        v.pos = (v.pos + dt * v.speed) % graph.circuit
        const [ax, az, heading] = alongCircuit(graph, v.pos, lane)
        v.car.position.set(ax, 0, az)
        v.car.rotation.y = heading
      }

      // Visibility & batched matrix update + Rapier collider list
      let vc = 0
      let wc = 0
      const maxD = Math.min(opts.drawDist, 560)
      const colliders: TrafficColliderSpec[] = []
      for (let i = 0; i < actors.length; i++) {
        const root = actors[i]
        const isCar = i >= walkers.length
        const carIdx = i - walkers.length
        const withinCap = isCar ? carIdx < carCap || traffic[carIdx].parked : i < pedCap
        const d = Math.hypot(root.position.x - opts.camPos.x, root.position.z - opts.camPos.z)
        root.visible = withinCap && opts.camPos.y < 950 && d < maxD
        if (root.visible) {
          root.updateMatrixWorld()
          if (isCar) {
            vc++
            const tv = traffic[carIdx]
            colliders.push({
              x: root.position.x,
              z: root.position.z,
              yaw: root.rotation.y,
              halfW: tv.bus ? 1.45 : tv.auto ? 1.09 : 1.27,
              halfL: tv.bus ? 4.45 : tv.auto ? 1.66 : 2.39,
            })
          } else {
            wc++
          }
        }
      }
      controller.activeCars = vc
      controller.activeWalkers = wc

      for (const b of buckets.values()) {
        if (!b.mesh) continue
        let n = 0
        for (const { m, matrix, color } of b.items) {
          let root: THREE.Object3D | null = m.parent
          while (root && root.parent !== scene) root = root.parent
          if (!root || !root.visible) continue
          b.mesh.setMatrixAt(n, transform.multiplyMatrices(m.matrixWorld, matrix))
          b.mesh.setColorAt(n++, color)
        }
        b.mesh.count = n
        b.mesh.visible = n > 0
        b.mesh.instanceMatrix.needsUpdate = true
        if (n && b.mesh.instanceColor) b.mesh.instanceColor.needsUpdate = true
      }

      return colliders
    },
  }

  return controller
}
