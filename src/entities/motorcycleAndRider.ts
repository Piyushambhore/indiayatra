import * as THREE from 'three'
import { canvas2d, type MaterialTextures } from '../graphics/materialsAndShaders'

export interface MotorcycleAndRiderRig {
  bike: THREE.Group
  rider: THREE.Group
  chassis: THREE.Group
  fork: THREE.Group
  torso: THREE.Group
  helmet: THREE.Group
  wheels: THREE.Group[]
  lamp: THREE.Mesh
  headBeam: THREE.SpotLight
  headLens: THREE.Mesh
  limbs: THREE.Mesh[]
  walkerHero: THREE.Group
  wLegs: THREE.Group[]
  wArms: THREE.Group[]
  shadowQuad: THREE.PlaneGeometry
  occlusionTex: THREE.CanvasTexture
  poseRider: (
    t: number,
    opts: {
      introDone: boolean
      speed: number
      steer: number
      lean: number
      pitch: number
      pressure: number
      planted: number
      shift: number
    },
  ) => void
  poseWalker: (
    walkX: number,
    walkZ: number,
    walkYaw: number,
    walkPhase: number,
    sitting: boolean,
    moving: boolean,
    visible: boolean,
  ) => void
  setRiderMountedVisible: (vis: boolean) => void
}

export function buildMotorcycleAndRider(
  scene: THREE.Scene,
  tex: MaterialTextures,
  fallbackEnv: THREE.Texture,
): MotorcycleAndRiderRig {
  const bike = new THREE.Group()
  const rider = new THREE.Group()
  const machine = new THREE.Group()
  const torso = new THREE.Group()
  scene.add(bike)
  bike.add(rider)
  rider.add(machine, torso)

  const cube = new THREE.BoxGeometry()
  const ball = new THREE.DodecahedronGeometry(0.5, 0)
  const tube = new THREE.CylinderGeometry(0.5, 0.5, 1, 16)
  const smooth = new THREE.SphereGeometry(0.5, 20, 12)
  const pedShape = new THREE.SphereGeometry(0.5, 12, 8)
  const tmp = new THREE.Object3D()
  const batch = new Map<THREE.BufferGeometry, [THREE.Matrix4, THREE.Color][]>()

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
  const oval = (c: number, x: number, y: number, z: number, w: number, h: number, d: number, rx = 0, ry = 0, rz = 0) =>
    part(smooth, c, x, y, z, w, h, d, rx, ry, rz)

  const rod = (c: number, a: THREE.Vector3, b: THREE.Vector3, r: number) => {
    const dir = new THREE.Vector3().subVectors(b, a)
    const mid = a.clone().lerp(b, 0.5)
    const e = new THREE.Euler().setFromQuaternion(
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize()),
    )
    cyl(c, mid.x, mid.y, mid.z, r, dir.length(), r, e.x, e.y, e.z)
  }

  const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z)

  const dark = 0x19212a
  const white = 0xfff5df
  const glass = 0x354c58
  const metal = 0xb1babd
  const paint = 0x12382c
  const brass = 0xe9b762
  const leather = 0x49291b

  const brightwork = new THREE.MeshStandardMaterial({
    color: 0xf4f7fb,
    metalness: 0.9,
    roughness: 0.12,
    envMap: fallbackEnv,
    envMapIntensity: 1.6,
  })
  const enamel = new THREE.MeshPhysicalMaterial({
    metalness: 0.22,
    roughness: 0.2,
    clearcoat: 1,
    clearcoatRoughness: 0.06,
    envMap: fallbackEnv,
    envMapIntensity: 1.5,
  })
  const saddleMat = new THREE.MeshStandardMaterial({
    map: tex.leather,
    bumpMap: tex.leather,
    bumpScale: 0.014,
    roughness: 0.58,
    metalness: 0.04,
    envMapIntensity: 0.75,
  })
  saddleMat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      'diffuseColor.rgb*=1.7+texture2D(map,vMapUv*2.).rrr*2.4;',
    )
  }
  const tyreMat = new THREE.MeshStandardMaterial({ roughness: 0.84, metalness: 0.04, envMapIntensity: 0.45 })
  const softSteel = new THREE.MeshStandardMaterial({ roughness: 0.44, metalness: 0.52, envMapIntensity: 0.95 })
  const softRubber = new THREE.MeshStandardMaterial({
    color: 0x16171b,
    roughness: 0.85,
    metalness: 0.02,
    envMapIntensity: 0.45,
  })
  const piping = new THREE.MeshStandardMaterial({
    color: 0xe5b458,
    metalness: 0.86,
    roughness: 0.2,
    envMap: fallbackEnv,
    envMapIntensity: 1.3,
  })

  const finishBike = (parent: THREE.Object3D): void => {
    for (const [g, items] of batch) {
      const byMat = new Map<THREE.Material, [THREE.Matrix4, THREE.Color][]>()
      for (const item of items) {
        const c = item[1].getHex()
        const mat =
          c === metal
            ? brightwork
            : c === paint || c === brass || c === 0xff841b || c === 0x821e16
              ? enamel
              : c === leather || c === 0x543428
                ? saddleMat
                : c === 0x10141a
                  ? tyreMat
                  : softSteel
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
          mesh.setColorAt(i, c)
        })
        mesh.castShadow = mesh.receiveShadow = true
        parent.add(mesh)
      }
    }
    batch.clear()
  }

  const curvePipe = (parent: THREE.Object3D, points: THREE.Vector3[], r: number, mat: THREE.Material) => {
    const tubeGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 32, r, 8, false)
    const mesh = new THREE.Mesh(tubeGeo, mat)
    mesh.castShadow = mesh.receiveShadow = true
    parent.add(mesh)
    return mesh
  }

  const wheels: THREE.Group[] = []
  const chassis = new THREE.Group()
  const fork = new THREE.Group()
  machine.add(chassis, fork)
  fork.position.set(0, 0.94, -0.47)

  for (const s of [-1, 1]) {
    const hub = new THREE.Group()
    hub.position.set(0, 0.342, 0.695 * s)
    machine.add(hub)
    wheels.push(hub)
    for (const [r, d] of [
      [0.279, 0.063],
      [0.225, 0.016],
      [0.147, 0.009],
    ]) {
      const m = new THREE.Mesh(new THREE.TorusGeometry(r, d, 12, 56), r > 0.26 ? softRubber : brightwork)
      m.rotation.y = Math.PI / 2
      m.castShadow = m.receiveShadow = true
      hub.add(m)
    }
    for (let i = 0; i < 36; i++) {
      const a = (i * Math.PI) / 18
      rod(
        metal,
        V(i % 2 ? 0.04 : -0.04, 0.065 * Math.cos(a + 0.32), 0.065 * Math.sin(a + 0.32)),
        V(0, 0.225 * Math.cos(a), 0.225 * Math.sin(a)),
        0.006,
      )
    }
    cyl(metal, 0, 0, 0, 0.145, 0.18, 0.145, 0, 0, Math.PI / 2)
    if (s < 0) {
      cyl(metal, 0.076, 0, 0, 0.32, 0.016, 0.32, 0, 0, Math.PI / 2)
      cyl(dark, 0.076, 0, 0, 0.18, 0.02, 0.18, 0, 0, Math.PI / 2)
    }
    finishBike(hub)
  }

  const mudguard = (side: number, parent: THREE.Object3D): void => {
    const points: THREE.Vector3[] = []
    for (let i = 0; i <= 40; i++) {
      const a = -1.18 + i * 0.06
      points.push(V(0, 0.342 + 0.371 * Math.cos(a), side * 0.695 + 0.371 * Math.sin(a)))
    }
    const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 44, 0.086, 16, false)
    const p = g.attributes.position
    for (let i = 0; i < p.count; i++) {
      const py = p.getY(i) - 0.342
      const pz = p.getZ(i) - side * 0.695
      const k = (0.372 + (Math.hypot(py, pz) - 0.372) * 0.23) / Math.hypot(py, pz)
      p.setXYZ(i, p.getX(i), 0.342 + py * k, side * 0.695 + pz * k)
    }
    g.computeVertexNormals()
    const fender = new THREE.Mesh(
      g,
      new THREE.MeshPhysicalMaterial({
        color: paint,
        metalness: 0.32,
        roughness: 0.19,
        clearcoat: 1,
        clearcoatRoughness: 0.06,
        envMap: fallbackEnv,
        envMapIntensity: 1.3,
      }),
    )
    fender.castShadow = fender.receiveShadow = true
    parent.add(fender)
  }

  mudguard(1, chassis)
  const steering = new THREE.Group()
  steering.position.copy(fork.position).negate()
  fork.add(steering)
  steering.add(wheels[0])
  mudguard(-1, steering)

  for (const s of [-1, 1]) {
    rod(metal, V(0.105 * s, 0.34, -0.695), V(0.105 * s, 0.99, -0.45), 0.052)
    rod(paint, V(0.105 * s, 0.72, -0.553), V(0.105 * s, 0.99, -0.45), 0.071)
    rod(metal, V(0, 1, -0.47), V(0.387 * s, 1.07, -0.355), 0.028)
    cyl(dark, 0.338 * s, 1.07, -0.355, 0.046, 0.142, 0.046, 0, 0, Math.PI / 2)
    rod(metal, V(0.29 * s, 1.07, -0.355), V(0.375 * s, 1.28, -0.415), 0.014)
    cyl(metal, 0.375 * s, 1.28, -0.414, 0.118, 0.04, 0.118, Math.PI / 2)
    cyl(glass, 0.375 * s, 1.28, -0.39, 0.105, 0.01, 0.105, Math.PI / 2)
    rod(metal, V(0.09 * s, 0.88, -0.51), V(0.164 * s, 0.88, -0.575), 0.021)
    cyl(0xff841b, 0.18 * s, 0.88, -0.575, 0.068, 0.076, 0.068, Math.PI / 2)
  }
  cyl(dark, 0, 0.92, -0.585, 0.21, 0.14, 0.21, Math.PI / 2)
  cyl(metal, 0, 0.92, -0.618, 0.228, 0.088, 0.228, Math.PI / 2)
  cyl(metal, -0.055, 1.06, -0.49, 0.085, 0.032, 0.085, 1.1)
  cyl(0x141a1e, -0.055, 1.068, -0.488, 0.068, 0.015, 0.068, 1.1)
  cyl(metal, 0.045, 1.055, -0.49, 0.052, 0.032, 0.052, 1.1)
  box(dark, 0.086, 0.45, -0.64, 0.052, 0.09, 0.065)
  rod(dark, V(0.092, 0.48, -0.64), V(0.102, 0.84, -0.48), 0.008)
  cyl(metal, 0, 0.72, -0.58, 0.22, 0.075, 0.22)
  finishBike(steering)

  const headLens = new THREE.Mesh(
    new THREE.CylinderGeometry(0.088, 0.088, 0.02, 24),
    new THREE.MeshStandardMaterial({ color: white, emissive: 0xffe49c, emissiveIntensity: 1.6, roughness: 0.1 }),
  )
  headLens.rotation.x = Math.PI / 2
  headLens.position.set(0, 0.92, -0.65)
  steering.add(headLens)

  const headBeam = new THREE.SpotLight(0xffe6b0, 1.8, 32, 0.56, 0.65, 1.5)
  headBeam.position.set(0, 0.92, -0.68)
  const headTarget = new THREE.Object3D()
  headTarget.position.set(0, 0, -14)
  steering.add(headBeam, headTarget)
  headBeam.target = headTarget

  // Chassis
  for (const s of [-1, 1]) {
    rod(dark, V(0.12 * s, 0.44, -0.22), V(0, 0.86, -0.45), 0.048)
    rod(dark, V(0.1 * s, 0.25, -0.05), V(0.12 * s, 0.44, -0.22), 0.048)
    rod(dark, V(0.12 * s, 0.25, 0.04), V(0.11 * s, 0.72, 0.16), 0.048)
    rod(dark, V(0.11 * s, 0.72, 0.16), V(0.08 * s, 0.78, 0.58), 0.048)
    rod(dark, V(0.1 * s, 0.34, 0.1), V(0.12 * s, 0.34, 0.695), 0.048)
    rod(dark, V(0.12 * s, 0.34, 0.695), V(0.12 * s, 0.73, 0.52), 0.042)
    for (let i = 0; i < 9; i++) {
      cyl(metal, 0.14 * s, 0.4 + i * 0.028, 0.652 - i * 0.019, 0.076, 0.012, 0.076, -0.61)
    }
    cyl(metal, 0.124 * s, 0.375, 0, 0.253, 0.1, 0.253, 0, 0, Math.PI / 2)
    cyl(dark, 0.19 * s, 0.3, -0.12, 0.046, 0.18, 0.046, 0, 0, Math.PI / 2)
    oval(paint, 0.14 * s, 0.56, 0.26, 0.124, 0.248, 0.338)
    oval(brass, 0.183 * s, 0.765, -0.215, 0.021, 0.137, 0.242)
    oval(0x821e16, 0.191 * s, 0.765, -0.215, 0.018, 0.101, 0.18)
  }

  box(paint, 0, 0.54, 0.16, 0.24, 0.356, 0.408)
  box(paint, 0, 0.702, 0.366, 0.247, 0.103, 0.667)
  box(dark, 0, 0.61, 0.922, 0.14, 0.158, 0.053)
  box(dark, 0, 0.568, 0.95, 0.18, 0.088, 0.067)
  box(metal, 0, 0.655, 0.944, 0.166, 0.124, 0.062)
  for (let i = 0; i < 9; i++) box(i % 2 ? dark : metal, 0, 0.434 + i * 0.024, -0.156, 0.279, 0.021, 0.225)
  oval(paint, 0, 0.769, -0.208, 0.405, 0.343, 0.572, -0.17)
  oval(leather, 0, 0.77, 0.389, 0.36, 0.15, 0.8)
  for (let i = 0; i < 12; i++) oval(0x543428, 0, 0.797, 0.114 + i * 0.048, 0.316, 0.092, 0.077)
  cyl(metal, 0.196, 0.26, 0.515, 0.119, 0.96, 0.119, Math.PI / 2)
  cyl(dark, 0.196, 0.26, 1, 0.092, 0.02, 0.092, Math.PI / 2)
  box(dark, 0, 0.565, 0.989, 0.195, 0.108, 0.014)
  rod(paint, V(0, 0.627, 0.926), V(0, 0.549, 0.989), 0.076)
  box(paint, 0, 0.72, 0.622, 0.195, 0.087, 0.242)

  for (const s of [-1, 1]) {
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4
      cyl(0x706964, 0.177 * s, 0.375 + 0.1 * Math.cos(a), 0.1 * Math.sin(a), 0.017, 0.02, 0.017, 0, 0, Math.PI / 2)
    }
    cyl(metal, s * 0.177, 0.375, 0, 0.165, 0.014, 0.165, 0, 0, Math.PI / 2)
    cyl(0x4e5358, s * 0.186, 0.375, 0, 0.126, 0.006, 0.126, 0, 0, Math.PI / 2)
    cyl(metal, s * 0.191, 0.375, 0, 0.113, 0.007, 0.113, 0, 0, Math.PI / 2)
    const line: THREE.Vector3[] = []
    for (let i = 0; i <= 44; i++) {
      const a = (2 * Math.PI * i) / 44
      const py = 0.117 * Math.sin(a)
      const pz = 0.215 * Math.cos(a)
      const side = 0.205 * Math.sqrt(Math.max(0, 1 - (py / 0.1715) ** 2 - (pz / 0.286) ** 2))
      line.push(V(s * side, 0.769 + py * 0.986 + pz * 0.169, -0.208 + pz * 0.986 - py * 0.169))
    }
    curvePipe(chassis, line, 0.004, piping)
    rod(metal, V(0.145 * s, 0.685, 0.48), V(0.152 * s, 0.83, 0.678), 0.019)
    cyl(metal, 0.146 * s, 0.828, 0.671, 0.022, 0.31, 0.022, Math.PI / 2)
    for (let i = 0; i < 8; i++) oval(brass, s * 0.15, 0.753, 0.23 + i * 0.047, 0.016, 0.015, 0.015)
    oval(0x483221, 0.121 * s, 0.746, 0.228, 0.045, 0.097, 0.07)
    cyl(metal, 0.144 * s, 0.724, 0.221, 0.031, 0.023, 0.031, 0, 0, Math.PI / 2)
  }
  cyl(metal, 0, 0.937, -0.259, 0.092, 0.026, 0.092, -0.17)
  cyl(0x575455, 0, 0.951, -0.261, 0.073, 0.011, 0.073, -0.17)
  cyl(metal, 0, 0.829, 0.815, 0.022, 0.305, 0.022, 0, 0, Math.PI / 2)
  cyl(metal, 0.196, 0.26, 0.98, 0.126, 0.054, 0.126, Math.PI / 2)
  cyl(metal, 0.196, 0.26, 0.16, 0.125, 0.032, 0.125, Math.PI / 2)
  cyl(0x39373a, 0.196, 0.26, 1.009, 0.095, 0.01, 0.095, Math.PI / 2)
  cyl(0x0a0b0c, 0.196, 0.26, 1.016, 0.064, 0.007, 0.064, Math.PI / 2)
  curvePipe(chassis, [V(0.135, 0.505, -0.256), V(0.158, 0.467, -0.344), V(0.184, 0.263, -0.31), V(0.196, 0.26, 0.093)], 0.033, brightwork)
  cyl(metal, 0, 0.67, 0.991, 0.141, 0.04, 0.141, Math.PI / 2)
  finishBike(chassis)

  const lamp = new THREE.Mesh(
    new THREE.CylinderGeometry(0.059, 0.059, 0.04, 32),
    new THREE.MeshPhysicalMaterial({ color: 0xc20e04, emissive: 0xff1a05, roughness: 0.1, clearcoat: 1 }),
  )
  lamp.rotation.x = Math.PI / 2
  lamp.position.set(0, 0.67, 1.024)
  chassis.add(lamp)

  const plate = canvas2d(256)
  plate.fillStyle = '#fff9e6'
  plate.fillRect(0, 0, 256, 256)
  plate.fillStyle = '#181b1b'
  plate.font = 'bold 72px Arial'
  plate.textAlign = 'center'
  plate.fillText('DL 3S', 128, 103)
  plate.fillText('0350', 128, 201)
  const badge = new THREE.Mesh(
    new THREE.PlaneGeometry(0.183, 0.093),
    new THREE.MeshStandardMaterial({
      map: new THREE.CanvasTexture(plate.canvas),
      color: 0xe5ddc0,
      roughness: 0.58,
      metalness: 0.1,
    }),
  )
  badge.position.set(0, 0.565, 1)
  chassis.add(badge)

  // Articulated Rider with tailoring folds & IK limbs
  const jacket = 0x8d5834
  const denim = 0x486b92
  oval(denim, 0, 0.018, 0, 0.348, 0.21, 0.287)

  const tailoring = (rows: [number, number, number, number?][], folds = 0): THREE.BufferGeometry => {
    const pos: number[] = []
    const uv: number[] = []
    const index: number[] = []
    const n = 24
    rows.forEach(([y, rx, rz, shift = 0], i) => {
      for (let j = 0; j <= n; j++) {
        const a = (j * 2 * Math.PI) / n
        const f = 1 + folds * Math.sin(i * 2.83 + Math.sin(a * 2)) * Math.sin((i * Math.PI) / (rows.length - 1))
        pos.push(rx * f * Math.cos(a), y, rz * f * Math.sin(a) + shift)
        uv.push(j / n, i / (rows.length - 1))
        const k = i * (n + 1) + j
        if (i && j) index.push(k - n - 2, k - 1, k, k - n - 2, k, k - n - 1)
      }
    })
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    g.setIndex(index)
    g.computeVertexNormals()
    return g
  }

  const coat = tailoring(
    [
      [0.042, 0.176, 0.134],
      [0.071, 0.192, 0.143],
      [0.096, 0.185, 0.138],
      [0.113, 0.188, 0.143],
      [0.153, 0.194, 0.145, -0.005],
      [0.187, 0.189, 0.142, -0.012],
      [0.217, 0.194, 0.146, -0.016],
      [0.259, 0.185, 0.137, -0.025],
      [0.314, 0.199, 0.147, -0.039],
      [0.404, 0.221, 0.154, -0.057],
      [0.48, 0.234, 0.147, -0.071],
      [0.533, 0.222, 0.131, -0.082],
      [0.563, 0.162, 0.115, -0.09],
      [0.585, 0.117, 0.102, -0.1],
      [0.605, 0.11, 0.1, -0.107],
    ],
    0.043,
  )
  part(coat, jacket, 0, 0, 0, 1, 1, 1)
  oval(dark, 0, 0.58, -0.11, 0.251, 0.15, 0.216)
  oval(0x523220, 0, 0.079, -0.006, 0.402, 0.082, 0.311)
  oval(0x5e3b26, 0, 0.542, -0.097, 0.306, 0.114, 0.257)
  for (const s of [-1, 1]) oval(jacket, s * 0.194, 0.488, -0.081, 0.16, 0.195, 0.197)

  const simpleFinish = (parent: THREE.Object3D, mat: THREE.Material) => {
    for (const [g, items] of batch) {
      const mesh = new THREE.InstancedMesh(g, mat, items.length)
      items.forEach(([m, c], i) => {
        mesh.setMatrixAt(i, m)
        mesh.setColorAt(i, c)
      })
      mesh.castShadow = mesh.receiveShadow = true
      parent.add(mesh)
    }
    batch.clear()
  }

  const fabric = (texture: THREE.Texture, isDenim = false): THREE.MeshPhysicalMaterial => {
    const mat = new THREE.MeshPhysicalMaterial({
      map: texture,
      bumpMap: texture,
      bumpScale: isDenim ? 0.008 : 0.014,
      roughness: isDenim ? 0.86 : 0.56,
      metalness: 0.03,
      sheen: isDenim ? 0.45 : 0,
      sheenRoughness: 0.75,
      sheenColor: new THREE.Color(0x9cb8d8),
      envMapIntensity: 0.75,
      side: THREE.DoubleSide,
    })
    mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        'diffuseColor.rgb*=1.15+texture2D(map,vMapUv*vec2(1.35,.8)).rrr*2.8;',
      )
    }
    return mat
  }

  const hide = fabric(tex.leather, false)
  const jeans = fabric(tex.cloth, true)
  simpleFinish(torso, hide)

  const helmet = new THREE.Group()
  helmet.position.set(0, 0.75, -0.116)
  torso.add(helmet)
  oval(0x20252b, 0, 0, 0, 0.349, 0.357, 0.377)
  oval(0x141419, 0, -0.087, -0.049, 0.336, 0.166, 0.364)
  oval(0x283641, 0, -0.012, -0.093, 0.359, 0.185, 0.3)
  oval(0x11171a, 0, -0.119, -0.134, 0.282, 0.09, 0.191)
  for (const s of [-1, 1]) {
    cyl(0x1b1b1b, 0.175 * s, -0.021, -0.025, 0.064, 0.015, 0.064, 0, 0, Math.PI / 2)
    cyl(0xd6b577, 0.182 * s, -0.021, -0.025, 0.033, 0.012, 0.033, 0, 0, Math.PI / 2)
    for (let i = 0; i < 3; i++) box(0x090c0e, 0.037 * s, -0.101 + 0.014 * i, -0.224, 0.048, 0.006, 0.012)
  }
  for (const [X, w] of [
    [0, 0.028],
    [-0.027, 0.007],
    [0.027, 0.007],
  ]) {
    const line: THREE.Vector3[] = []
    for (let i = 0; i <= 32; i++) {
      const a = -1.22 + (3.68 * i) / 32
      line.push(V(X, 0.178 * Math.cos(a), 0.189 * Math.sin(a)))
    }
    const stripe = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(line), 36, w * 0.5, 8, false),
      new THREE.MeshStandardMaterial({ color: 0xe4b45d, metalness: 0.75, roughness: 0.22 }),
    )
    stripe.castShadow = true
    helmet.add(stripe)
  }
  const lacquer = new THREE.MeshPhysicalMaterial({
    roughness: 0.18,
    metalness: 0.16,
    clearcoat: 1,
    clearcoatRoughness: 0.04,
    envMap: fallbackEnv,
    envMapIntensity: 1.35,
  })
  simpleFinish(helmet, lacquer)

  const trimGroup = new THREE.Group()
  torso.add(trimGroup)
  oval(0x633b22, 0, 0.555, -0.09, 0.341, 0.094, 0.306)
  for (const s of [-1, 1]) {
    rod(0x9a6d43, V(0, 0.446, 0.091), V(0.163 * s, 0.469, 0.035), 0.01)
    rod(0x6b4024, V(0.159 * s, 0.462, 0.037), V(0.15 * s, 0.186, 0.082), 0.01)
    oval(0x784a2d, 0.215 * s, 0.517, -0.084, 0.132, 0.113, 0.227)
  }
  rod(0x6b4024, V(0, 0.436, 0.094), V(0, 0.118, 0.143), 0.005)
  simpleFinish(trimGroup, new THREE.MeshStandardMaterial({ roughness: 0.76, metalness: 0.06 }))

  const limbs: THREE.Mesh[] = []
  const addLimb = (c: number, r: number): void => {
    const type = limbs.length % 6
    const profile = [
      [0.64, 0.98, 1.06, 1.01, 1.05, 1.04, 1.08, 1.12, 1.18, 1.12, 0.61],
      [0.69, 0.85, 1, 0.94, 0.99, 1.06, 1.12, 1.03, 1.08, 1.07, 0.71],
      [0.54, 0.82, 0.88, 1.03, 1.05, 1.01, 0.85, 0.3],
      [0.62, 0.87, 1.02, 0.97, 1.06, 1.09, 1.12, 1.15, 1.19, 1.08, 0.74],
      [0.65, 0.88, 0.82, 0.96, 1, 1.08, 1, 1.09, 1.13, 1, 0.72],
      [0.1, 0.91, 1.04, 0.9, 0.73],
    ][type]
    const shape = tailoring(
      profile.map((k, i) => [i / (profile.length - 1) - 0.5, r * k, r * k * (type === 0 ? 1.12 : 0.99)]),
      type % 3 === 2 ? 0 : 0.086,
    )
    const baseMat =
      c === jacket
        ? hide.clone()
        : c === denim
          ? jeans.clone()
          : new THREE.MeshStandardMaterial({ color: c, roughness: type % 3 === 2 ? 0.58 : 0.5, metalness: 0.05 })
    if (c === jacket || c === denim) {
      baseMat.color.set(c)
      baseMat.onBeforeCompile = (c === jacket ? hide : jeans).onBeforeCompile
    }
    const m = new THREE.Mesh(shape, baseMat)
    m.castShadow = m.receiveShadow = true
    rider.add(m)
    limbs.push(m)
  }
  for (const _ of [-1, 1]) {
    addLimb(denim, 0.091)
    addLimb(denim, 0.069)
    addLimb(0x241b19, 0.065)
    addLimb(jacket, 0.073)
    addLimb(jacket, 0.064)
    addLimb(dark, 0.05)
  }

  // Contact shadow disc
  const blur = canvas2d(128)
  const fade = blur.createRadialGradient(64, 64, 2, 64, 64, 64)
  fade.addColorStop(0, '#130f12ef')
  fade.addColorStop(0.54, '#1f161ade')
  fade.addColorStop(1, '#19192100')
  blur.fillStyle = fade
  blur.fillRect(0, 0, 128, 128)
  const occlusionTex = new THREE.CanvasTexture(blur.canvas)
  const shadowQuad = new THREE.PlaneGeometry(2, 2)
  const mkShadow = (parent: THREE.Object3D, w: number, d: number, zOff = 0) => {
    const m = new THREE.Mesh(
      shadowQuad,
      new THREE.MeshBasicMaterial({ map: occlusionTex, transparent: true, opacity: 0.45, depthWrite: false }),
    )
    m.rotation.x = -Math.PI / 2
    m.scale.set(w, d, 1)
    m.position.set(0, 0.033, zOff)
    parent.add(m)
  }
  mkShadow(bike, 0.52, 1.38)
  for (const s of [-1, 1]) mkShadow(bike, 0.16, 0.36, 0.695 * s)

  // Standalone Walking Hero Rig
  const walkerHero = new THREE.Group()
  const wLegs: THREE.Group[] = []
  const wArms: THREE.Group[] = []
  {
    const whSkin = 0xb6754d
    const whHelm = 0x283641
    const whMat = new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.06 })
    part(pedShape, 0x593620, 0, 1.12, 0, 0.46, 0.71, 0.285)
    part(pedShape, 0x593620, 0, 1.32, 0, 0.503, 0.26, 0.296)
    part(pedShape, denim, 0, 0.86, 0, 0.41, 0.22, 0.26)
    part(pedShape, whSkin, 0, 1.56, 0, 0.24, 0.3, 0.24)
    part(pedShape, whHelm, 0, 1.65, 0, 0.33, 0.34, 0.35)
    simpleFinish(walkerHero, whMat)
    for (const s of [-1, 1]) {
      const a = new THREE.Group()
      a.position.set(s * 0.23, 1.36, 0)
      wArms.push(a)
      walkerHero.add(a)
      part(pedShape, 0x593620, 0, -0.12, 0, 0.145, 0.33, 0.16)
      cyl(whSkin, 0, -0.36, 0, 0.105, 0.39, 0.105)
      simpleFinish(a, whMat)

      const l = new THREE.Group()
      l.position.set(s * 0.1, 0.88, 0)
      wLegs.push(l)
      walkerHero.add(l)
      cyl(denim, 0, -0.41, 0, 0.174, 0.85, 0.18)
      part(pedShape, 0x241b19, 0, -0.826, -0.046, 0.174, 0.127, 0.3)
      simpleFinish(l, whMat)
    }
    mkShadow(walkerHero, 0.36, 0.52)
    walkerHero.visible = false
    scene.add(walkerHero)
  }

  const clamp01 = (t: number) => Math.min(1, Math.max(0, t))
  const ease = (t: number) => {
    const c = clamp01(t)
    return c * c * (3 - 2 * c)
  }

  const poseRider: MotorcycleAndRiderRig['poseRider'] = (t, opts) => {
    const k = ease((t - 0.18) / 0.72)
    const lift = Math.sin(Math.PI * k)
    torso.position.set(-0.415 * (1 - k), 0.935 + 0.093 * lift - 0.078 * ease((t - 0.76) / 0.24), 0.195)
    const ride = t === 1 && opts.introDone
    const tuck = ride ? clamp01(Math.abs(opts.speed) / 30) : 0
    const look = ride ? Math.max(-0.6, Math.min(0.6, -opts.steer * 0.69 + opts.lean * 0.61)) : 0
    torso.rotation.set(-0.13 * tuck - (ride ? opts.pitch * 1.45 : 0), look * 0.24, ride ? opts.lean * 0.14 : 0)
    helmet.rotation.set(tuck * 0.09, look, ride ? -opts.lean * 0.42 : 0)
    if (ride) torso.position.y -= 0.016 * tuck + 0.009 * opts.pressure * clamp01(Math.abs(opts.speed) / 3)

    let idx = 0
    const link = (a: THREE.Vector3, b: THREE.Vector3) => {
      const m = limbs[idx++]
      const d = b.clone().sub(a)
      m.position.copy(a).lerp(b, 0.5)
      m.scale.y = d.length() + 0.045
      m.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize())
    }
    for (const s of [-1, 1]) {
      const hip = torso.position.clone().add(V(0.097 * s, 0, 0))
      const swing = s > 0 ? lift : 0
      const foot = V(-0.411 + 0.133 * s, 0.078, 0.14).lerp(V(0.212 * s, 0.313, -0.095), s > 0 ? k : ease((t - 0.78) / 0.22))
      foot.z += swing * 0.88
      foot.y += swing * 0.84
      if (s < 0 && t > 0.86) {
        const reach = opts.planted * ease((t - 0.86) / 0.14)
        foot.y -= 0.23 * reach
        foot.x -= 0.082 * reach
        foot.z += 0.16 * reach
        if (ride) foot.y += 0.042 * Math.sin(Math.PI * clamp01(opts.shift / 0.15))
      }
      const knee = hip.clone().lerp(foot, 0.5)
      knee.z -= 0.055 + 0.21 * k - 0.25 * swing
      knee.x += s * (0.074 * k + 0.21 * swing)
      knee.y += 0.13 * k + 0.25 * swing
      link(hip, knee)
      link(knee, foot)
      link(foot, foot.clone().add(V(0, 0, -0.171)))

      const shoulder = V(0.19 * s, 0.506, -0.081).applyQuaternion(torso.quaternion).add(torso.position)
      const hand = shoulder.clone().add(V(0.055 * s, -0.47, -0.053)).lerp(V(0.34 * s, 1.08, -0.355), ease((t - (s > 0 ? 0.34 : 0)) / 0.46))
      if (t === 1) hand.sub(fork.position).applyAxisAngle(V(0, 1, 0), -opts.steer).add(fork.position)
      const arm = hand.clone().sub(shoulder)
      const span = arm.length()
      arm.normalize()
      const pole = V(s * 0.7, -0.66, 0.93)
      pole.addScaledVector(arm, -arm.dot(pole)).normalize()
      const elbow = shoulder.clone().lerp(hand, 0.5).addScaledVector(pole, Math.sqrt(Math.max(0.001, 0.3 ** 2 - span ** 2 * 0.25)))
      link(shoulder, elbow)
      link(elbow, hand)
      link(hand, hand.clone().add(V(0, -0.033, -0.062)))
    }
    void ball
  }

  const poseWalker: MotorcycleAndRiderRig['poseWalker'] = (
    walkX,
    walkZ,
    walkYaw,
    walkPhase,
    sitting,
    moving,
    visible,
  ) => {
    walkerHero.visible = visible
    walkerHero.position.set(walkX, sitting ? 0.45 : Math.abs(Math.sin(walkPhase)) * 0.025, walkZ)
    walkerHero.rotation.y = -walkYaw
    const stride = sitting ? 0 : moving ? Math.sin(walkPhase) : 0
    wLegs[0].rotation.x = sitting ? -1.35 : 0.44 * stride
    wLegs[1].rotation.x = sitting ? -1.35 : -0.44 * stride
    wArms[0].rotation.x = sitting ? -0.35 : -0.32 * stride
    wArms[1].rotation.x = sitting ? -0.35 : 0.32 * stride
  }

  const setRiderMountedVisible = (vis: boolean): void => {
    torso.visible = vis
    limbs.forEach((m) => {
      m.visible = vis
    })
  }

  return {
    bike,
    rider,
    chassis,
    fork,
    torso,
    helmet,
    wheels,
    lamp,
    headBeam,
    headLens,
    limbs,
    walkerHero,
    wLegs,
    wArms,
    shadowQuad,
    occlusionTex,
    poseRider,
    poseWalker,
    setRiderMountedVisible,
  }
}
