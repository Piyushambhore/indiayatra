import * as THREE from 'three'
import {
  alongCircuit,
  LANDMARKS,
  queryStreet,
  segmentsOf,
  type BundledWorldData,
  type RoadGraph,
} from '../data/worldData'
import {
  attachRoadPuddleShader,
  canvas2d,
  createCanopyTexture,
  tracePoly,
  type MaterialTextures,
  type WorldUniforms,
} from '../graphics/materialsAndShaders'
import type { InteractableDef } from '../types/game'

export interface ChunkEntry {
  group: THREE.Group
  treeDetail: THREE.Group
  treeImp: THREE.Group
  bldg: THREE.Mesh | null
  lodNear: boolean
  cx: number
  cz: number
}

export interface DelhiWorldAssets {
  world: THREE.Group
  groundCanvas: HTMLCanvasElement
  worldChunks: Map<number, ChunkEntry>
  activeChunksCount: { value: number }
  interactables: InteractableDef[]
  flags: {
    cloth: THREE.Mesh
    height: number
    angle: number
  }[]
  sigRed: THREE.MeshStandardMaterial
  sigGreen: THREE.MeshStandardMaterial
  lampGlowMat: THREE.MeshStandardMaterial
  gateGlow: THREE.PointLight
  canopyGlow: THREE.PointLight
  breeze: (dt: number) => void
  updateChunks: (camPos: THREE.Vector3, yaw: number, speed: number, drawDist: number) => number
}

export function buildDelhiWorld(
  scene: THREE.Scene,
  data: BundledWorldData,
  graph: RoadGraph,
  tex: MaterialTextures,
  u: WorldUniforms,
): DelhiWorldAssets {
  const world = new THREE.Group()
  scene.add(world)

  const pathAngle = Math.atan(0.055)
  const leafCard = new THREE.PlaneGeometry(1, 1)
  const branch = new THREE.CylinderGeometry(0.11, 0.25, 1, 7)
  const canopyTex = createCanopyTexture()

  const leaves = new THREE.MeshStandardMaterial({
    map: canopyTex,
    alphaTest: 0.35,
    side: THREE.DoubleSide,
    roughness: 0.72,
    metalness: 0.02,
    envMapIntensity: 0.85,
  })
  leaves.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = u.uWindTime
    shader.uniforms.uSunDir = u.uSunDir
    shader.vertexShader =
      'uniform float uTime;varying vec3 vWorldPos;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        vec4 wp=vec4(transformed,1.);
        #ifdef USE_INSTANCING
         wp=instanceMatrix*wp;
        #endif
        wp=modelMatrix*wp;
        float sway=sin(wp.x*.35+wp.z*.28+uTime*1.55)*cos(wp.z*.4+uTime*.9)*smoothstep(0.,3.5,transformed.y+1.2);
        transformed.x+=sway*.09;
        transformed.z+=sway*.07;
        vWorldPos=wp.xyz;
        `,
      )
    shader.fragmentShader =
      'uniform vec3 uSunDir;varying vec3 vWorldPos;\n' +
      shader.fragmentShader.replace(
        '#include <lights_fragment_end>',
        `
        #include <lights_fragment_end>
        float rimSun=pow(max(dot(normalize(vWorldPos-cameraPosition),normalize(uSunDir)),0.),4.);
        reflectedLight.directDiffuse+=diffuseColor.rgb*vec3(.32,.46,.08)*rimSun*.75;
        `,
      )
  }

  const bark = new THREE.MeshStandardMaterial({
    map: tex.bark,
    bumpMap: tex.bark,
    bumpScale: 0.035,
    color: 0xa27e5d,
    roughness: 0.92,
    metalness: 0.02,
  })
  tex.bark.repeat.set(1, 3)

  const cube = new THREE.BoxGeometry()
  const ball = new THREE.DodecahedronGeometry(0.5, 0)
  const tube = new THREE.CylinderGeometry(0.5, 0.5, 1, 16)
  const cone = new THREE.CylinderGeometry(0.28, 0.5, 1, 12)

  const matte = new THREE.MeshStandardMaterial({ roughness: 0.76, metalness: 0.06 })
  matte.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec3 mPos;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        #ifdef USE_INSTANCING
         mPos=(instanceMatrix*vec4(position,1.)).xyz;
        #else
         mPos=position;
        #endif
        `,
      )
    shader.fragmentShader =
      'varying vec3 mPos;\n' +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `
          #include <color_fragment>
          float grain=fract(sin(dot(floor(mPos*14.),vec3(12.9898,78.233,37.719)))*43758.5453);
          diffuseColor.rgb*=.93+.14*grain;
          `,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `
          #include <roughnessmap_fragment>
          float lum=dot(diffuseColor.rgb,vec3(.299,.587,.114));
          float isGold=step(.28,diffuseColor.r-diffuseColor.b)*step(.45,diffuseColor.r);
          float isDarkIron=1.-smoothstep(.04,.16,lum);
          roughnessFactor=mix(.78,.42,isDarkIron);
          roughnessFactor=mix(roughnessFactor,.22,isGold);
          `,
        )
        .replace(
          '#include <metalnessmap_fragment>',
          `
          #include <metalnessmap_fragment>
          metalnessFactor=mix(metalnessFactor,.35,isDarkIron);
          metalnessFactor=mix(metalnessFactor,.82,isGold);
          `,
        )
  }

  let seed = 42
  const rand = (): number => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }

  const tmp = new THREE.Object3D()
  const batch = new Map<THREE.BufferGeometry, [THREE.Matrix4, THREE.Color][]>()

  const part = (
    g: THREE.BufferGeometry,
    c: number | THREE.Color,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ): void => {
    tmp.position.set(x, y, z)
    tmp.rotation.set(rx, ry, rz)
    tmp.scale.set(w, h, d)
    tmp.updateMatrix()
    let arr = batch.get(g)
    if (!arr) {
      arr = []
      batch.set(g, arr)
    }
    arr.push([tmp.matrix.clone(), c instanceof THREE.Color ? c : new THREE.Color(c)])
  }

  const finish = (parent: THREE.Object3D = world): void => {
    for (const [g, items] of batch) {
      const mat = g === leafCard ? leaves : g === branch ? bark : matte
      const mesh = new THREE.InstancedMesh(g, mat, items.length)
      items.forEach(([m, c], i) => {
        mesh.setMatrixAt(i, m)
        mesh.setColorAt(i, c)
      })
      mesh.castShadow = true
      mesh.receiveShadow = true
      parent.add(mesh)
    }
    batch.clear()
  }

  const box = (
    c: number | THREE.Color,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ) => part(cube, c, x, y, z, w, h, d, rx, ry, rz)

  const orb = (
    c: number | THREE.Color,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
  ) => part(ball, c, x, y, z, w, h, d)

  const cyl = (
    c: number | THREE.Color,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ) => part(tube, c, x, y, z, w, h, d, rx, ry, rz)

  const dark = 0x19212a
  const white = 0xfff5df
  const gold = 0xffb418
  const stone = 0xd3a87c
  const trim = 0xecd2a0
  const rust = 0x995137

  // Tricolour flag grid
  const flagCanvas = canvas2d(512)
  for (let i = 0; i < 3; i++) {
    flagCanvas.fillStyle = ['#ff8b27', '#fffdf7', '#118942'][i]
    flagCanvas.fillRect(0, (i * 512) / 3, 512, 172)
  }
  flagCanvas.strokeStyle = '#0b2580'
  flagCanvas.lineWidth = 6
  flagCanvas.beginPath()
  flagCanvas.ellipse(256, 256, 48, 72, 0, 0, Math.PI * 2)
  flagCanvas.stroke()
  flagCanvas.lineWidth = 2
  for (let i = 0; i < 24; i++) {
    flagCanvas.beginPath()
    flagCanvas.moveTo(256, 256)
    flagCanvas.lineTo(256 + 48 * Math.cos((i * Math.PI) / 12), 256 + 72 * Math.sin((i * Math.PI) / 12))
    flagCanvas.stroke()
  }
  const flagTex = new THREE.CanvasTexture(flagCanvas.canvas)
  flagTex.colorSpace = THREE.SRGBColorSpace
  const silk = new THREE.MeshStandardMaterial({
    map: flagTex,
    side: THREE.DoubleSide,
    roughness: 0.7,
    metalness: 0,
    emissive: 0x1b1206,
    emissiveIntensity: 0.45,
  })
  const flags: { cloth: THREE.Mesh; height: number; angle: number }[] = []
  const addFlag = (x: number, y: number, z: number, k: number, base = 0): void => {
    cyl(0x494844, x, (y + base) / 2, z, 0.061, y - base, 0.061)
    orb(0xd5b468, x, y + 0.03, z, 0.112, 0.137, 0.112)
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 18, 5), silk)
    cloth.scale.set(2.62 * k, 1.8 * k, k)
    cloth.position.set(x, y - 0.9 * k, z)
    cloth.castShadow = true
    world.add(cloth)
    flags.push({ cloth, height: y - 0.9 * k, angle: 3 * k - 1.3 })
  }

  let wind = 0
  const breeze = (dt: number): void => {
    wind += dt * 4.5
    for (const { cloth, height, angle } of flags) {
      cloth.position.y = height
      const p = cloth.geometry.attributes.position as THREE.BufferAttribute
      for (let j = 0; j < p.count; j++) {
        const f = p.getX(j) + 0.5
        const v = p.getY(j)
        const a = wind - f * 5.2 + angle
        p.setXYZ(
          j,
          2.62 * f + 0.07 * f * Math.sin(a),
          1.8 * v - 0.16 * f * f + 0.066 * f * Math.sin(a + 0.8),
          f * (0.43 + 0.35 * Math.sin(a) + 0.08 * Math.sin(2 * a)),
        )
      }
      p.needsUpdate = true
      cloth.geometry.computeVertexNormals()
    }
  }

  // City aerial overview backdrop
  const aerial = canvas2d(2048)
  aerial.translate(1024, 1024)
  aerial.scale(1 / 31.25, 1 / 31.25)
  aerial.fillStyle = '#a29b76'
  aerial.fillRect(-32000, -32000, 64000, 64000)
  for (let i = 0; i < 62000; i++) {
    aerial.fillStyle = i % 2 ? '#c2b98a22' : '#64764c20'
    aerial.fillRect(rand() * 64000 - 32000, rand() * 64000 - 32000, 500, 500)
  }
  aerial.lineCap = aerial.lineJoin = 'round'
  for (const [k, p] of data.city) {
    tracePoly(aerial, p)
    aerial.lineWidth = [110, 480, 100, 260, 70][k] ?? 70
    aerial.strokeStyle = ['#686e75', '#518595', '#5e959f', '#89888c', '#827f78'][k] ?? '#7a7a7a'
    aerial.stroke()
  }

  // Detailed Central Delhi terrain map
  const ground = canvas2d(4096)
  ground.translate(2048, 2048)
  ground.scale(2, 2)
  ground.fillStyle = '#999869'
  ground.fillRect(-1024, -1024, 2048, 2048)
  for (const kind of ['park', 'water']) {
    for (const entry of data.district) {
      if (entry[0] === kind) {
        tracePoly(ground, entry[1])
        ground.fillStyle = kind === 'water' ? '#539190' : '#7c9648'
        ground.fill()
      }
    }
  }
  for (let i = 0; i < 130000; i++) {
    ground.fillStyle = i % 2 ? '#fff6b115' : '#263a1417'
    ground.fillRect(rand() * 2048 - 1024, rand() * 2048 - 1024, rand() * 4, rand() * 3)
  }
  ground.lineCap = ground.lineJoin = 'round'
  for (const edge of [true, false]) {
    for (const [, p, w, n] of graph.roads) {
      tracePoly(ground, p)
      ground.lineWidth = w + (edge ? 1.4 : 0)
      ground.strokeStyle = edge
        ? '#d5ba95'
        : w === 16 || n === 'Kartavya Path'
          ? '#ba9478'
          : w < 4
            ? '#dac6a6'
            : '#505358'
      ground.stroke()
    }
  }
  ground.fillStyle = '#bf997a'
  ground.beginPath()
  ground.ellipse(0, 0, 48, 26, 0.055, 0, Math.PI * 2)
  ground.fill()
  ground.setLineDash([4, 6])
  ground.strokeStyle = '#fff6da'
  ground.lineWidth = 0.32
  for (const [, p, w, n] of graph.roads) {
    if (w >= 7 && w !== 16 && n !== 'Kartavya Path') {
      tracePoly(ground, p)
      ground.stroke()
    }
  }
  ground.setLineDash([])
  ground.fillStyle = '#ece4cf'
  for (const X of [-174, -46, 56]) {
    ground.save()
    ground.translate(X, X * 0.055)
    ground.rotate(Math.atan(0.055))
    for (let j = -6; j <= 6; j += 1.6) ground.fillRect(-1.4, j - 0.35, 2.8, 0.65)
    ground.restore()
  }
  ground.fillStyle = '#24282e'
  for (const s of [-1, 1]) {
    for (let X = -162; X < -52; X += 18) {
      ground.fillRect(X, X * 0.055 + s * 7.55 - 0.22, 0.9, 0.44)
    }
  }

  const mkSurface = (source: CanvasRenderingContext2D, size: number, y: number): THREE.Mesh => {
    const map = new THREE.CanvasTexture(source.canvas)
    map.anisotropy = 8
    map.colorSpace = THREE.SRGBColorSpace
    const mat = new THREE.MeshStandardMaterial({
      map,
      roughness: 0.9,
      metalness: 0.04,
      envMapIntensity: 0.9,
    })
    const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat)
    m.rotation.x = -Math.PI / 2
    m.position.y = y
    m.receiveShadow = true
    world.add(m)
    return m
  }
  mkSurface(aerial, 64000, -2)
  const terrain = mkSurface(ground, 2048, 0)
  attachRoadPuddleShader(terrain.material as THREE.MeshStandardMaterial, tex, u)

  // Kartavya Path lights, planters, dustbins, flags, bollards & trees
  const lampGlowMat = new THREE.MeshStandardMaterial({
    color: 0xffe6ab,
    emissive: 0xffbe5c,
    emissiveIntensity: 0.25,
    roughness: 0.2,
  })
  const bulbGeo = new THREE.CylinderGeometry(0.41, 0.41, 0.69, 12)
  const avenue = (X: number, Y: number, S: number, w: number, h: number, d: number, c: number) =>
    box(c, X, Y, X * 0.055 + S, w, h, d, 0, -pathAngle)

  const treeAt = (x: number, z: number, species = 0): void => {
    const tall = species === 1 ? 1.28 : species === 2 ? 1.15 : 1.0
    const h = (7.6 + rand() * 5.4) * tall
    part(branch, 0xffffff, x, h * 0.245, z, species === 1 ? 0.44 : 0.56, h * 0.49, species === 1 ? 0.44 : 0.56)
    const near = Math.abs(x) < 210 && Math.abs(z) < 85
    const tintG =
      species === 1
        ? 0.64 + 0.2 * rand()
        : species === 2
          ? 0.72 + 0.22 * rand()
          : 0.66 + 0.22 * rand()
    const shade = new THREE.Color().setRGB(0.58 + 0.28 * rand(), tintG, 0.52 + 0.26 * rand())
    const n = near ? 9 : 3
    for (let i = 0; i < n; i++) {
      const a = i * 2.4 + h
      const r = (i % 3 === 0 ? 0.07 : species === 1 ? 0.13 : species === 2 ? 0.28 : 0.22) * h
      const X = x + Math.sin(a) * r * 1.32
      const Z = z + Math.cos(a) * r * 1.32
      const Y = h * (i % 3 === 0 ? 0.84 : species === 1 ? 0.66 : 0.54) + rand() * 1.35
      if (near) {
        const start = new THREE.Vector3(x, h * 0.28, z)
        const end = new THREE.Vector3(X, Y, Z)
        const dir = end.clone().sub(start)
        const e = new THREE.Euler().setFromQuaternion(
          new THREE.Quaternion().setFromUnitVectors(
            new THREE.Vector3(0, 1, 0),
            dir.clone().normalize(),
          ),
        )
        part(
          branch,
          0xf4e9cf,
          (x + X) / 2,
          (Y + h * 0.28) / 2,
          (z + Z) / 2,
          0.23,
          dir.length(),
          0.23,
          e.x,
          e.y,
          e.z,
        )
      }
      const width = h * (near ? (species === 1 ? 0.46 : 0.68) : species === 1 ? 0.62 : 0.92)
      part(
        leafCard,
        shade,
        X,
        Y,
        Z,
        width,
        width * (species === 1 ? 0.9 : 0.68),
        1,
        rand() * 0.91 - 0.45,
        a,
        rand() - 0.5,
      )
      if (near) part(leafCard, shade, X, Y + 0.22, Z, width, width * 0.66, 1, 0.72, a + 1.35, 0.3)
    }
  }

  for (const s of [-1, 1]) {
    for (let i = 0; i < 59; i++) {
      const X = -166 + i * 2
      avenue(X, 0.085, 8.3 * s, 2.02, 0.17, 0.52, i % 2 ? 0xe6c49d : 0xab6950)
      if (i % 10 === 0) {
        const z = X * 0.055 + s * 9.6
        cyl(dark, X, 2.45, z, 0.125, 4.9, 0.125)
        cyl(dark, X, 0.4, z, 0.34, 0.8, 0.34)
        cyl(gold, X, 4.74, z, 0.27, 0.12, 0.27)
        const bMesh = new THREE.Mesh(bulbGeo, lampGlowMat)
        bMesh.position.set(X, 5.12, z)
        world.add(bMesh)
        cyl(dark, X, 4.78, z, 0.51, 0.08, 0.51)
        cyl(dark, X, 5.49, z, 0.59, 0.071, 0.59)
        part(cone, dark, X, 5.6, z, 0.62, 0.188, 0.62)
        orb(gold, X, 5.746, z, 0.115, 0.154, 0.115)
        for (let ring = 0; ring < 4; ring++) {
          cyl(
            dark,
            X + 0.203 * Math.cos((ring * Math.PI) / 2),
            5.12,
            z + 0.203 * Math.sin((ring * Math.PI) / 2),
            0.029,
            0.73,
            0.029,
          )
        }
        for (const y of [0.14, 0.77, 0.88, 4.56]) {
          cyl(0x775636, X, y, z, y > 4 ? 0.21 : 0.37, 0.05, y > 4 ? 0.21 : 0.37)
        }
        addFlag(X + 2, 5.1, z + s * 1.8, 0.63)
      }
      if (i % 2 === 0) {
        avenue(X, 0.4, s * 11.4, 4.1, 0.8, 1.3, 0x45612a)
        for (let f = 0; f < 8; f++) {
          orb(
            f % 3 ? 0xea821e : 0xffbf29,
            X + rand() * 4 - 2,
            0.84,
            X * 0.055 + s * 11.4 + rand() - 0.5,
            0.21,
            0.24,
            0.19,
          )
        }
      }
    }
    for (let X = -48; X <= -38; X += 2.5) {
      const z = X * 0.055 + s * 8.2
      cyl(dark, X, 0.42, z, 0.13, 0.84, 0.13)
      orb(gold, X, 0.87, z, 0.15, 0.14, 0.15)
    }
    for (let X = -160; X <= -60; X += 24) {
      const z = X * 0.055 + s * 9.3
      box(0x2d6a4f, X, 0.38, z, 0.46, 0.76, 0.46)
      box(0x88929b, X + 1.2, 0.48, z, 0.5, 0.96, 0.38)
      box(0xb98258, X - 1.5, 0.28, z, 0.9, 0.56, 0.7)
      orb(0x4f7c34, X - 1.5, 0.68, z, 0.75, 0.45, 0.6)
    }
    for (let i = 0; i < 17; i++) {
      treeAt(-156 + i * 7.1, (-156 + i * 7.1) * 0.055 + s * (17 + rand() * 3), i % 3 === 0 ? 1 : 0)
    }
  }

  const roadSign = (x: number, z: number, ry: number, title: string): void => {
    cyl(dark, x, 1.6, z, 0.09, 3.2, 0.09)
    const c = canvas2d(256)
    c.fillStyle = '#135846'
    c.fillRect(0, 0, 256, 128)
    c.strokeStyle = '#eef3ee'
    c.lineWidth = 6
    c.strokeRect(8, 8, 240, 112)
    c.fillStyle = 'white'
    c.font = 'bold 34px Arial'
    c.textAlign = 'center'
    c.fillText(title, 128, 76, 220)
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(1.7, 0.85, 0.06),
      new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(c.canvas), roughness: 0.5 }),
    )
    m.position.set(x, 2.8, z)
    m.rotation.y = ry
    m.castShadow = true
    world.add(m)
  }

  // Central Secretariat DMRC Metro Entrance Canopy
  {
    const mx = -474
    const mz = -39.5
    box(0x1b4d89, mx, 3.2, mz, 6.4, 0.35, 4.2, 0, -pathAngle)
    box(0xcfd6dc, mx, 1.6, mz - 1.9, 6.2, 3.2, 0.18, 0, -pathAngle)
    for (const dx of [-2.8, 2.8]) cyl(0xb0b8c0, mx + dx, 1.6, mz + 1.8, 0.12, 3.2, 0.12)
    box(0x2c343d, mx, 0.4, mz, 5.4, 0.8, 3.2, 0, -pathAngle)
    roadSign(mx, mz + 2.3, -pathAngle, 'M  METRO · मेट्रो')
  }

  roadSign(-152, -17.8, Math.PI / 2, 'INDIA GATE  ↑')
  roadSign(104, 17.2, -Math.PI / 2, 'WAR MEMORIAL  ↑')

  const busStop = (x: number, z: number, ry: number): void => {
    const g = new THREE.Group()
    g.position.set(x, 0, z)
    g.rotation.y = ry
    world.add(g)
    const m = new THREE.MeshStandardMaterial({ color: 0x1b6645, roughness: 0.45, metalness: 0.3 })
    const roof = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.14, 1.7), m)
    roof.position.y = 2.6
    roof.castShadow = true
    g.add(roof)
    const back = new THREE.Mesh(
      new THREE.BoxGeometry(4.2, 1.9, 0.08),
      new THREE.MeshStandardMaterial({ color: 0x27404e, roughness: 0.15, metalness: 0.7 }),
    )
    back.position.set(0, 1.3, -0.72)
    g.add(back)
    for (const sx of [-1.9, 1.9]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.6, 8), m)
      p.position.set(sx, 1.3, -0.72)
      p.castShadow = true
      g.add(p)
    }
    const seat = new THREE.Mesh(
      new THREE.BoxGeometry(3.2, 0.12, 0.55),
      new THREE.MeshStandardMaterial({ color: 0x8a5230, roughness: 0.75 }),
    )
    seat.position.set(0, 0.52, -0.38)
    g.add(seat)
  }
  busStop(-105, 5.5, 0)
  busStop(186, -19.5, Math.PI)

  const sigRed = new THREE.MeshStandardMaterial({
    color: 0x550808,
    emissive: 0xff2010,
    emissiveIntensity: 1.6,
    roughness: 0.2,
  })
  const sigGreen = new THREE.MeshStandardMaterial({
    color: 0x084518,
    emissive: 0x18e050,
    emissiveIntensity: 0.1,
    roughness: 0.2,
  })
  for (const [sx, sz, ry] of [
    [-170, -18, Math.PI / 2],
    [130, 36, 0],
    [182, -28, Math.PI],
  ]) {
    cyl(dark, sx, 2.9, sz, 0.14, 5.8, 0.14)
    box(dark, sx, 5.2, sz, 0.48, 1.3, 0.42, 0, ry)
    const rOrb = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), sigRed)
    const gOrb = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), sigGreen)
    rOrb.position.set(sx + Math.sin(ry) * 0.22, 5.5, sz + Math.cos(ry) * 0.22)
    gOrb.position.set(sx + Math.sin(ry) * 0.22, 4.9, sz + Math.cos(ry) * 0.22)
    world.add(rOrb, gOrb)
  }

  for (const side of [-1, 1]) {
    for (let j = 0; j < 204; j++) {
      const a = -167 + j * 0.592
      for (let q = 0; q < 2; q++) {
        const tint = q === 0 ? 0xc7df85 : 0xa2c36e
        part(
          leafCard,
          tint,
          a,
          0.45 + 0.05 * Math.sin(7 * j),
          a * 0.055 + (10.71 + 0.37 * q) * side,
          1.47,
          1.12,
          1,
          q * 1.43,
          -pathAngle,
          Math.sin(j) * 0.24,
        )
      }
    }
  }
  for (let i = 0; i < graph.circuit; i += 3) {
    const [, , y] = alongCircuit(graph, i)
    for (const s of [-1, 1]) {
      const [X, Z] = alongCircuit(graph, i, s * 6)
      box(white, X, 0.019, Z, 0.16, 0.027, 1.45, 0, y)
    }
    if (i % 36 === 0) {
      const [X, Z] = alongCircuit(graph, i, 11)
      if (queryStreet(graph, X, Z).dist > 1) {
        cyl(dark, X, 3.6, Z, 0.16, 7.2, 0.16)
        orb(white, X, 7.3, Z, 0.72, 0.48, 0.72)
      }
    }
  }
  finish()

  // 260m Spatial World Chunks + Tree Billboard Impostors
  const worldChunks = new Map<number, ChunkEntry>()
  const getChunk = (wx: number, wz: number): ChunkEntry => {
    const cx = Math.floor(wx / 260)
    const cz = Math.floor(wz / 260)
    const key = cx * 100 + cz
    let ch = worldChunks.get(key)
    if (!ch) {
      const group = new THREE.Group()
      const treeDetail = new THREE.Group()
      const treeImp = new THREE.Group()
      treeImp.visible = false
      group.add(treeDetail, treeImp)
      world.add(group)
      ch = {
        group,
        treeDetail,
        treeImp,
        bldg: null,
        lodNear: true,
        cx: cx * 260 + 130,
        cz: cz * 260 + 130,
      }
      worldChunks.set(key, ch)
    }
    return ch
  }

  let pixels: Uint8ClampedArray | null = ground.getImageData(0, 0, 4096, 4096).data
  const treeBuckets = new Map<number, [number, number, number][]>()
  for (let i = 0; i < 2300; i++) {
    const a = rand() * 1960 - 980
    const b = rand() * 1960 - 980
    if (Math.abs(b - 0.055 * a) < 25 || queryStreet(graph, a, b, 1).dist < 6 || Math.hypot(a - 346, b - 18) < 75) {
      continue
    }
    const idx = Math.floor(2048 + a * 2) + 4096 * Math.floor(2048 + b * 2)
    if (pixels[4 * idx + 2] < 120) {
      const key = Math.floor(a / 260) * 100 + Math.floor(b / 260)
      let bucket = treeBuckets.get(key)
      if (!bucket) {
        bucket = []
        treeBuckets.set(key, bucket)
      }
      bucket.push([a, b, i % 3])
    }
  }
  for (const [key, list] of treeBuckets) {
    const cx = Math.floor(key / 100) * 260 + 130
    const cz = (key % 100) * 260 + 130
    const ch = getChunk(cx, cz)
    for (const [tx, tz, sp] of list) treeAt(tx, tz, sp)
    finish(ch.treeDetail)
    for (const [tx, tz, sp] of list) {
      const h = 9.5 + (sp === 1 ? 2.5 : 0)
      part(branch, 0xffffff, tx, h * 0.22, tz, 0.48, h * 0.44, 0.48)
      const shade = sp === 1 ? 0x5c8b3f : sp === 2 ? 0x6c9c4a : 0x639244
      part(leafCard, shade, tx, h * 0.64, tz, h * 0.72, h * 0.65, 1, 0, 0.2, 0)
      part(leafCard, shade, tx, h * 0.64, tz, h * 0.72, h * 0.65, 1, 0, Math.PI / 2 + 0.2, 0)
    }
    finish(ch.treeImp)
    ch.treeImp.children.forEach((m) => {
      m.castShadow = false
    })
  }
  treeBuckets.clear()
  pixels = null

  // Modular Lutyens / Commercial Building Kits per chunk
  const blocks = new Map<
    number,
    {
      position: number[]
      normal: number[]
      color: number[]
      ax: number
      az: number
      props: [number, number, number, boolean][]
    }
  >()
  for (const entry of data.district) {
    if (entry[0] !== 'building') continue
    const [, p, h] = entry
    const [a, b] = p[0]
    if (Math.abs(a) > 1024 || Math.abs(b) > 1024 || Math.hypot(a - 155, b) < 350) continue
    const bh = h || 5 + rand() * 10
    const shape = new THREE.Shape(p.map(([X, Z]) => new THREE.Vector2(X, -Z)))
    const geo = new THREE.ExtrudeGeometry(shape, { depth: bh, bevelEnabled: false })
    geo.rotateX(-Math.PI / 2)
    const key = Math.floor(a / 260) * 100 + Math.floor(b / 260)
    let chunk = blocks.get(key)
    if (!chunk) {
      chunk = { position: [], normal: [], color: [], ax: a, az: b, props: [] }
      blocks.set(key, chunk)
    }
    const lutyens = Math.abs(a) < 560 && Math.abs(b) < 560
    const palette = lutyens ? [0xd9b388, 0xc9966b, 0xe5cfa8] : [0xd5bd9e, 0xb89f86, 0xc9b49c, 0x9fa7ae]
    const tint = new THREE.Color(palette[Math.floor(rand() * palette.length)])
    for (const v of geo.attributes.position.array) chunk.position.push(v)
    for (const v of geo.attributes.normal.array) chunk.normal.push(v)
    for (let j = 0; j < geo.attributes.position.count; j++) chunk.color.push(tint.r, tint.g, tint.b)
    if (chunk.props.length < 24) chunk.props.push([a, bh, b, lutyens])
    geo.dispose()
  }

  const facade = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0.04 })
  facade.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = u.uNight
    shader.vertexShader =
      'varying vec3 loc;varying vec3 axis;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n loc=position;axis=normal;',
      )
    shader.fragmentShader =
      'uniform float uNight;\nvarying vec3 loc;varying vec3 axis;\n' +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `
          #include <color_fragment>
          float isPane=0.,litWin=0.;
          float heightAO=mix(.70,1.,smoothstep(0.,4.5,loc.y));
          diffuseColor.rgb*=heightAO;
          if(abs(axis.y)<.1){
           vec2 gridPos=vec2(dot(loc.xz,vec2(axis.z,-axis.x))*.31,loc.y*.28);
           vec2 pane=fract(gridPos);
           if(pane.y>.88)diffuseColor.rgb*=.60;
           if(loc.y<3.2&&pane.y>.75)diffuseColor.rgb*=vec3(.78,.42,.32);
           if(pane.x>.18&&pane.x<.82&&pane.y>.23&&pane.y<.79){
            isPane=1.-step(.48,pane.x)*step(pane.x,.52);
            vec2 cell=floor(gridPos);
            litWin=isPane*step(.64,fract(sin(dot(cell,vec2(12.98,78.23)))*43758.5))*uNight;
            diffuseColor.rgb=mix(vec3(.04,.068,.09),vec3(.28),step(.48,pane.x)*step(pane.x,.52));
           }
          }else if(axis.y>.5){diffuseColor.rgb*=.85;}
          `,
        )
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.10,isPane);')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor=mix(metalnessFactor,.78,isPane);')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vec3(1.1,.78,.42)*litWin*1.65;')
  }

  for (const chunk of blocks.values()) {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(chunk.position, 3))
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(chunk.normal, 3))
    geo.setAttribute('color', new THREE.Float32BufferAttribute(chunk.color, 3))
    const m = new THREE.Mesh(geo, facade)
    m.castShadow = m.receiveShadow = true
    const ch = getChunk(chunk.ax, chunk.az)
    ch.group.add(m)
    ch.bldg = m
    for (const [px, py, pz, lut] of chunk.props) {
      if (!lut) {
        cyl(0x28323c, px, py + 0.7, pz, 1.4, 1.4, 1.4)
        box(0xc8cdd2, px + 1.8, py + 0.35, pz + 1.2, 0.9, 0.7, 0.6)
      } else {
        box(0xecd2a0, px, py + 0.35, pz, 4.2, 0.7, 4.2)
      }
    }
    finish(ch.group)
  }
  blocks.clear()

  // India Gate Monument
  const gate = new THREE.Group()
  gate.rotation.y = -Math.PI / 2 - pathAngle
  gate.scale.set(1.05, 1.55, 1.55)
  world.add(gate)

  const sign = (label: string, x: number, y: number, z: number, w: number, h: number, bg = '#b37b4d', angle = 0): void => {
    const canvas = document.createElement('canvas')
    canvas.width = 512
    canvas.height = 128
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, 512, 128)
    ctx.strokeStyle = '#d6a374'
    ctx.lineWidth = 4
    ctx.strokeRect(6, 6, 500, 116)
    ctx.font = 'bold 62px Arial'
    ctx.textAlign = 'center'
    ctx.fillStyle = '#5c381c'
    ctx.fillText(label, 258, 88, 474)
    ctx.fillStyle = '#f3d6b0'
    ctx.fillText(label, 256, 86, 474)
    const map = new THREE.CanvasTexture(canvas)
    map.colorSpace = THREE.SRGBColorSpace
    const panel = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshStandardMaterial({ map, roughness: 0.84, metalness: 0.02 }),
    )
    panel.position.set(x, y, z)
    panel.rotation.y = angle
    panel.receiveShadow = true
    gate.add(panel)
  }

  const arch = (x: number, y: number, z: number, r: number, depth: number, c: number): void => {
    for (let i = 0; i < 24; i++) {
      const a = (Math.PI * (i + 0.5)) / 24
      box(c, x + r * Math.cos(a), y + r * Math.sin(a), z, r * 0.15, 1.3, depth, 0, 0, a - Math.PI / 2)
    }
  }

  for (const s of [-1, 1]) {
    box(stone, 9 * s, 9, 0, 7, 18, 10)
    for (const h of [1, 3, 11, 17, 18]) box(h === 1 ? rust : trim, 9 * s, h, 0, 7.7, h === 1 ? 2 : 0.56, 10.7)
    for (const j of [-1, 1]) {
      box(trim, 9 * s + 2.4 * j, 9, 0, 0.55, 14, 10.6)
      cyl(trim, 9 * s, 15, 5.15 * j, 2.6, 0.45, 2.6, Math.PI / 2)
    }
  }
  arch(0, 11, 0, 6.1, 10.9, trim)
  for (let i = -11; i <= 11; i++) {
    const bottom = 11 + Math.sqrt(36 - (i * 0.5) ** 2)
    box(stone, i * 0.5, (bottom + 18) / 2, 0, 0.52, 18 - bottom, 10)
  }
  for (const [h, w, d, b, c] of [
    [19, 26, 11, 2, stone],
    [20.3, 28, 12, 0.8, trim],
    [22, 24, 10, 3, stone],
    [23.7, 26, 11, 0.6, trim],
    [25, 19, 8, 2, stone],
    [26.2, 21, 9, 0.6, trim],
  ]) {
    box(c, 0, h, 0, w, b, d)
  }
  for (let i = -8; i <= 8; i++) box(trim, i * 1.4, 19.6, 0, 0.6, 0.55, 11.5)
  sign('I N D I A', 0, 22, 5.04, 6, 1.6, '#b87747')
  sign('I N D I A', 0, 22, -5.04, 6, 1.6, '#b87747', Math.PI)
  for (const s of [-1, 1]) {
    for (let i = 0; i < 14; i++) box(0xb57a52, 9 * s, 4 + i * 0.92, 0, 7.09, 0.035, 10.12)
    for (let i = 0; i < 5; i++) box(0xd69861, 9 * s, 10 + i * 0.28, 0, 3.2, 0.04, 10.22)
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        cyl([rust, stone, trim][i], 9 * s, 15, (5.39 + i * 0.038) * side, 2.42 - i * 0.33, 0.078, 2.42 - i * 0.33, Math.PI / 2)
      }
      for (let i = 0; i < 34; i++) box(0xa87050, 9 * s, 5 + i * 0.235, side * 5.1, 3.8, 0.049, 0.058)
    }
    for (let i = 0; i < 8; i++) {
      box(i % 2 ? stone : trim, 9 * s, 1.9 + i * 0.104, 0, 8.3 - i * 0.135, 0.108, 11.6 - i * 0.128)
    }
  }
  cyl(stone, 0, 26.6, 0, 6, 0.45, 6)
  cyl(trim, 0, 26.94, 0, 7, 0.27, 7)
  finish(gate)

  const sandstone = new THREE.MeshStandardMaterial({
    map: tex.stone,
    color: 0xf8f0e2,
    roughness: 0.84,
    metalness: 0.02,
    envMapIntensity: 0.75,
  })
  sandstone.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec3 rockPos;varying vec3 rockAxis;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        rockPos=(instanceMatrix*vec4(position,1.)).xyz;
        rockAxis=normalize(mat3(instanceMatrix)*normal);
        `,
      )
    shader.fragmentShader =
      'varying vec3 rockPos;varying vec3 rockAxis;\n' +
      shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `
          vec2 st=abs(rockAxis.y)>.75?rockPos.xz:vec2(abs(rockAxis.x)>.75?rockPos.z:rockPos.x,rockPos.y);
          vec2 stoneUv=st/vec2(3.,2.4);
          vec3 blockSample=texture2D(map,stoneUv).rgb;
          float plinthAO=mix(.74,1.,smoothstep(0.,2.6,rockPos.y));
          float archShade=1.-.26*smoothstep(10.,17.2,rockPos.y)*(1.-smoothstep(4.5,7.2,abs(rockPos.x)))*smoothstep(-.2,.6,-rockAxis.y);
          diffuseColor.rgb*=(.52+blockSample*1.18)*plinthAO*archShade;
          `,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `
          #include <normal_fragment_maps>
          float h0=dot(blockSample,vec3(.333));
          float hx=dot(texture2D(map,stoneUv+vec2(.009,0.)).rgb,vec3(.333));
          float hy=dot(texture2D(map,stoneUv+vec2(0.,.009)).rgb,vec3(.333));
          vec3 bumpLocal=abs(rockAxis.y)>.75?vec3(h0-hx,0.,h0-hy):abs(rockAxis.x)>.75?vec3(0.,h0-hy,h0-hx):vec3(h0-hx,h0-hy,0.);
          normal=normalize(normal+mat3(viewMatrix)*bumpLocal*1.45);
          `,
        )
  }
  gate.traverse((m) => {
    if ((m as THREE.InstancedMesh).isInstancedMesh) (m as THREE.Mesh).material = sandstone
  })

  // Bose Canopy + Statue
  const canopy = new THREE.Group()
  world.add(canopy)
  for (let i = 0; i < 3; i++) box(i === 0 ? rust : stone, 161, 0.35 + i * 0.32, 9, 17.5 - i * 1.6, 0.68, 17.5 - i * 1.6)
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2
    const X = 161 + Math.cos(a) * 5.8
    const Z = 9 + Math.sin(a) * 5.8
    cyl(stone, X, 8, Z, 1.45, 15.5, 1.45)
    cyl(trim, X, 1.3, Z, 2.3, 1.6, 2.3)
    cyl(trim, X, 15.2, Z, 2.5, 1.6, 2.5)
  }
  box(stone, 161, 16.1, 9, 13.2, 1.5, 13.2)
  box(trim, 161, 17, 9, 14.8, 0.55, 14.8)
  box(rust, 161, 15.3, 9, 15.8, 0.38, 15.8)
  cyl(stone, 161, 18.1, 9, 11.2, 2.1, 11.2)
  orb(stone, 161, 19.4, 9, 11.2, 10.2, 11.2)
  cyl(trim, 161, 24.4, 9, 0.65, 3.2, 0.65)
  orb(gold, 161, 26.1, 9, 0.9, 1.2, 0.9)
  finish(canopy)
  canopy.traverse((m) => {
    if ((m as THREE.InstancedMesh).isInstancedMesh) {
      ;(m as THREE.Mesh).material = sandstone
      m.castShadow = true
    }
  })

  const gateGlow = new THREE.PointLight(0xffa94a, 0, 58, 1.5)
  gateGlow.position.set(0, 3.5, 0)
  world.add(gateGlow)
  const canopyGlow = new THREE.PointLight(0xffb860, 0, 40, 1.5)
  canopyGlow.position.set(161, 3.5, 9)
  world.add(canopyGlow)

  box(dark, 161, 2.3, 9, 2.4, 2.6, 2.4)
  cyl(dark, 161, 4.8, 9, 1.15, 2.4, 1.15)
  orb(dark, 161, 6.35, 9, 0.95, 1.1, 0.95)

  // National War Memorial
  for (let i = 0; i < 4; i++) cyl(i % 2 ? 0xb86646 : stone, 346, 0.28 + i * 0.42, 19, 108 - i * 21, 0.5, 108 - i * 21)
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6
    cyl(stone, 346 + Math.cos(a) * 28, 2.2, 19 + Math.sin(a) * 28, 1.1, 4.4, 1.1)
  }
  part(cone, stone, 346, 9.5, 19, 4.2, 19, 4.2)
  orb(0xff9b35, 346, 2.5, 24, 0.7, 0.9, 0.7)

  // 5 OSM-anchored landmark palaces / Mughal gateway inside worldChunks
  const lutyensPalace = (lx: number, lz: number, w: number, h: number, d: number, domeR: number): void => {
    const g = getChunk(lx, lz).group
    box(trim, lx, h / 2, lz, w, h, d)
    box(rust, lx, 1.2, lz, w + 1.2, 2.4, d + 1.2)
    box(stone, lx, h + 0.5, lz, w + 1.4, 0.9, d + 1.4)
    for (let s = -2; s <= 2; s++) cyl(trim, lx + s * (w * 0.18), h * 0.45, lz + d * 0.52, 0.55, h * 0.9, 0.55)
    if (domeR) {
      cyl(stone, lx, h + 1.5, lz, domeR * 1.4, 2.2, domeR * 1.4)
      orb(trim, lx, h + 3.2, lz, domeR * 1.3, domeR * 1.1, domeR * 1.3)
    }
    finish(g)
  }
  lutyensPalace(LANDMARKS[2].x - 215, LANDMARKS[2].z - 175, 42, 14, 24, 6) // Baroda House (92, -465)
  lutyensPalace(-442, 165, 36, 16, 22, 0) // Vanijya Bhawan
  lutyensPalace(413, 471, 44, 13, 26, 5.5) // Jaipur House / NGMA
  lutyensPalace(-897, 195, 48, 17, 28, 0) // Vigyan Bhavan

  {
    const sg = getChunk(915, 497).group
    box(rust, 915, 7.5, 497, 18, 15, 8)
    box(trim, 915, 15.4, 497, 19, 0.8, 8.8)
    for (const sx of [-9.2, 9.2]) {
      cyl(rust, 915 + sx, 8, 497, 4.2, 16, 4.2)
      orb(trim, 915 + sx, 17.2, 497, 3.4, 2.8, 3.4)
    }
    arch(915, 7.5, 497, 4.2, 8.4, trim)
    finish(sg)
  }

  // Benches, Food/Chai Stalls, Metro Interactables
  const interactables: InteractableDef[] = []
  for (const s of [-1, 1]) {
    for (const X of [-153, -115, -79, -57]) {
      const Z = X * 0.055 + 9.69 * s
      for (const offset of [-0.77, 0.77]) {
        box(dark, X + offset, 0.29, Z, 0.075, 0.58, 0.48)
        box(dark, X + offset, 0.74, Z + s * 0.235, 0.075, 0.6, 0.055)
      }
      for (let j = 0; j < 4; j++) {
        box(0x814224, X, 0.51, Z + s * (j * 0.125 - 0.17), 2.16, 0.07, 0.114)
        box(0x985130, X, 0.645 + j * 0.113, Z + s * 0.25, 2.16, 0.094, 0.055)
      }
      interactables.push({
        type: 'bench',
        x: X,
        z: Z,
        ry: s > 0 ? Math.PI : 0,
        title: 'Park Bench · विश्राम बेंच',
        hi: 'पार्क बेंच',
        en: 'Rest along Kartavya Path and watch Delhi pass by.',
      })
    }
  }

  const vendor = (X: number, s: number, color: number, label: string, hiLabel: string, desc: string): void => {
    const Z = X * 0.055 + s * 9.47
    box(color, X, 0.79, Z, 1.89, 0.6, 0.88)
    box(white, X, 1.1, Z, 2, 0.075, 1)
    for (const side of [-1, 1]) {
      for (const d of [-1, 1]) {
        cyl(dark, X + 0.64 * side, 0.31, Z + d * 0.39, 0.605, 0.078, 0.605, Math.PI / 2)
        cyl(0x9e9b87, X + 0.64 * side, 0.31, Z + d * 0.39, 0.495, 0.093, 0.495, Math.PI / 2)
        cyl(dark, X + 0.64 * side, 0.31, Z + d * 0.39, 0.419, 0.099, 0.419, Math.PI / 2)
        cyl(0xbeab82, X + 0.85 * side, 1.71, Z + d * 0.36, 0.037, 1.41, 0.037)
      }
    }
    for (let i = 0; i < 11; i++) {
      const c = i % 2 ? white : color
      box(c, X - 1 + 0.2 * i, 2.42, Z, 0.204, 0.1, 1.45)
      box(c, X - 1 + 0.2 * i, 2.3, Z - s * 0.69, 0.203, 0.21, 0.04)
      for (let j = 0; j < 3; j++) {
        orb([0xe99421, 0xa8b537, 0xc74916][Math.floor(i / 4)], X - 0.75 + i * 0.146, 1.21 + rand() * 0.063, Z + j * 0.14 - 0.2, 0.16, 0.16, 0.16)
      }
    }
    const c = canvas2d(512)
    c.fillStyle = '#72371e'
    c.fillRect(0, 0, 512, 512)
    c.font = 'bold 94px Arial'
    c.textAlign = 'center'
    c.fillStyle = '#fff1c1'
    c.fillText(label, 256, 232, 465)
    c.font = 'bold 87px Arial'
    c.fillText('NEW DELHI', 256, 355, 410)
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(1.64, 0.49),
      new THREE.MeshStandardMaterial({ map: new THREE.CanvasTexture(c.canvas), roughness: 0.74, metalness: 0.04 }),
    )
    m.position.set(X, 0.79, Z - 0.452 * s)
    m.rotation.y = s > 0 ? Math.PI : 0
    m.receiveShadow = true
    world.add(m)
    interactables.push({
      type: 'stall',
      x: X,
      z: Z,
      title: `${label} · ${hiLabel}`,
      hi: 'नमस्ते! गरमा-गरम लीजिए (Enjoy fresh Delhi street fare!)',
      en: desc,
    })
  }

  vendor(-144, 1, 0x8f4c1e, 'GARAM CHAI', 'गरम चाय', 'Steaming masala chai brewed with ginger & cardamom on Kartavya Path.')
  vendor(-128, -1, 0xb22219, 'FRUIT CHAAT', 'फ्रूट चाट', 'Fresh spiced fruit chaat tossed with rock salt and lemon.')
  vendor(-93, 1, 0x1d7869, 'FRESH JUICE', 'ताज़ा जूस', 'Chilled mosambi & sugarcane juice pressed to order.')
  vendor(-52, -1, 0xaf3c21, 'STREET CHAAT', 'दिल्ली चाट', 'Crispy aloo tikki and golgappe served by evening stalls.')
  interactables.push({
    type: 'metro',
    x: -474,
    z: -39.5,
    title: 'Central Secretariat Metro · केंद्रीय सचिवालय',
    hi: 'मेट्रो स्टेशन — येलो और वायलेट लाइन इंटरचेंज',
    en: 'Interchange hub linking Kartavya Path, Connaught Place, and Old Delhi.',
  })
  finish()

  const activeChunksCount = { value: worldChunks.size }
  const updateChunks = (
    camPos: THREE.Vector3,
    yaw: number,
    speed: number,
    drawDist: number,
  ): number => {
    const leadX = camPos.x + Math.sin(yaw) * Math.min(120, Math.abs(speed) * 4)
    const leadZ = camPos.z - Math.cos(yaw) * Math.min(120, Math.abs(speed) * 4)
    let count = 0
    for (const c of worldChunks.values()) {
      const d = Math.min(Math.hypot(c.cx - camPos.x, c.cz - camPos.z), Math.hypot(c.cx - leadX, c.cz - leadZ))
      const vis = d < drawDist
      c.group.visible = vis
      if (vis) {
        count++
        const thr = c.lodNear ? Math.min(340, drawDist * 0.62) : Math.min(305, drawDist * 0.56)
        c.lodNear = d < thr
        c.treeDetail.visible = c.lodNear
        c.treeImp.visible = !c.lodNear
        if (c.bldg) c.bldg.castShadow = d < 220
      }
    }
    activeChunksCount.value = count
    return count
  }

  return {
    world,
    groundCanvas: ground.canvas,
    worldChunks,
    activeChunksCount,
    interactables,
    flags,
    sigRed,
    sigGreen,
    lampGlowMat,
    gateGlow,
    canopyGlow,
    breeze,
    updateChunks,
  }
}
