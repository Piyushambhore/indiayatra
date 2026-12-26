import type {
  CircuitSegment,
  DistrictEntry,
  LandmarkDef,
  MaterialImagesMap,
  RoadSegment,
} from '../types/game'

export const STOPS: [string, number, number][] = [
  ['India Gate', 0, 0],
  ['Bose Canopy', 161, 9],
  ['Tilak Marg', 307, -290],
  ['Akbar Road', -185, 139],
  ['Kartavya Path', -463, -26],
]

export const LANDMARKS: LandmarkDef[] = [
  {
    name: 'India Gate',
    hi: 'इंडिया गेट',
    x: 0,
    z: 0,
    desc: '42-metre sandstone triumphal arch (1931) designed by Edwin Lutyens, honouring Indian soldiers of WWI.',
  },
  {
    name: 'Bose Canopy',
    hi: 'नेताजी सुभाष छतरी',
    x: 161,
    z: 9,
    desc: '6-column red sandstone chhatri east of India Gate housing the black granite statue of Netaji Subhas Chandra Bose.',
  },
  {
    name: 'Baroda House · Tilak Marg',
    hi: 'बड़ौदा हाउस · तिलक मार्ग',
    x: 307,
    z: -290,
    desc: 'Heritage Lutyens palace complex (92, -465) along Tilak Marg & C-Hexagon, built for the Maharaja of Baroda.',
  },
  {
    name: 'Vanijya Bhawan · Akbar Road',
    hi: 'वाणिज्य भवन · अकबर रोड',
    x: -185,
    z: 139,
    desc: 'Tree-lined Lutyens avenue connecting C-Hexagon toward Vanijya Bhawan and Vigyan Bhavan.',
  },
  {
    name: 'Central Secretariat · Kartavya Path',
    hi: 'केंद्रीय सचिवालय · कर्तव्य पथ',
    x: -463,
    z: -26,
    desc: 'Ceremonial boulevard flanked by DMRC Metro access, sandstone ministries, and manicured lawns.',
  },
  {
    name: 'National War Memorial',
    hi: 'राष्ट्रीय समर स्मारक',
    x: 346,
    z: 19,
    desc: 'Concentric Amar Chakra & Veerta Chakra granite-and-sandstone memorial with the eternal Amar Jawan Jyoti flame.',
  },
  {
    name: 'Jaipur House · NGMA',
    hi: 'जयपुर हाउस · राष्ट्रीय आधुनिक कला संग्रहालय',
    x: 413,
    z: 471,
    desc: 'Butterfly-plan Lutyens residence with central dome, now the National Gallery of Modern Art.',
  },
  {
    name: 'Vigyan Bhavan',
    hi: 'विज्ञान भवन',
    x: -897,
    z: 195,
    desc: 'Landmark tiered convention centre along Maulana Azad Road blending Lutyens sandstone with Buddhist arch motifs.',
  },
  {
    name: 'Sher Shah Suri Gate',
    hi: 'शेर शाह सूरी द्वार',
    x: 915,
    z: 497,
    desc: '16th-century Mughal red-sandstone & quartzite gateway (Lal Darwaza) near Purana Quila Road.',
  },
]

export interface BundledWorldData {
  district: DistrictEntry[]
  city: [number, [number, number][]][]
  ringIds: number[]
  materialImages: MaterialImagesMap
}

function readLexicalGlobal<T>(expr: string): T | undefined {
  try {
    return (0, eval)(expr) as T
  } catch {
    return undefined
  }
}

export function loadBundledGlobals(): BundledWorldData {
  const g = globalThis as unknown as {
    district?: DistrictEntry[]
    city?: [number, [number, number][]][]
    ringIds?: number[]
    materialImages?: MaterialImagesMap
  }
  const district =
    g.district ?? readLexicalGlobal<DistrictEntry[]>('typeof district !== "undefined" ? district : undefined') ?? []
  const city =
    g.city ?? readLexicalGlobal<[number, [number, number][]][]>('typeof city !== "undefined" ? city : undefined') ?? []
  const ringIds =
    g.ringIds ?? readLexicalGlobal<number[]>('typeof ringIds !== "undefined" ? ringIds : undefined') ?? []
  const materialImages =
    g.materialImages ??
    readLexicalGlobal<MaterialImagesMap>('typeof materialImages !== "undefined" ? materialImages : undefined') ?? {
      sky: '',
      stone: '',
      paving: '',
      normal: '',
      road: '',
      grass: '',
      bark: '',
      leather: '',
      cloth: '',
    }
  return { district, city, ringIds, materialImages }
}

export interface RoadGraph {
  roads: ['road', [number, number][], number, string, number][]
  grid: Map<number, Set<RoadSegment>>
  route: CircuitSegment[]
  circuit: number
  navNodes: [number, number][]
  navAdj: [number, number][][]
  ringSignals: number[]
}

export function segmentsOf(
  p: [number, number][],
  fn: (a: number, b: number, u: number, v: number, l: number) => void,
): void {
  for (let i = 1; i < p.length; i++) {
    const [a, b] = p[i - 1]
    const [c, d] = p[i]
    const l = Math.hypot(c - a, d - b)
    if (l > 0.01) fn(a, b, (c - a) / l, (d - b) / l, l)
  }
}

export function buildRoadGraph(
  district: DistrictEntry[],
  ringIds: number[],
): RoadGraph {
  const ring = ringIds.flatMap(
    (id) =>
      (district.find(
        (r) => r[0] === 'road' && r[4] === id,
      ) as ['road', [number, number][], number, string, number] | undefined)?.[1].slice(0, -1) ?? [],
  )
  if (ring.length > 0) ring.push(ring[0])

  const roads = (district.filter((r) => r[0] === 'road') as [
    'road',
    [number, number][],
    number,
    string,
    number,
  ][]).sort((a, b) => a[2] - b[2])

  const grid = new Map<number, Set<RoadSegment>>()
  const route: CircuitSegment[] = []
  let circuit = 0
  segmentsOf(ring, (a, b, u, v, l) => {
    route.push({ a, b, u, v, l, start: circuit })
    circuit += l
  })

  const navNodes: [number, number][] = []
  const navAdj: [number, number][][] = []
  const addNavNode = (px: number, pz: number): number => {
    for (let i = 0; i < navNodes.length; i++) {
      if (Math.hypot(navNodes[i][0] - px, navNodes[i][1] - pz) < 18) return i
    }
    navNodes.push([px, pz])
    navAdj.push([])
    return navNodes.length - 1
  }

  for (const [, p, w, name] of roads) {
    let prev = -1
    segmentsOf(p, (a, b, u, v, l) => {
      const r: RoadSegment = { a, b, u, v, l, w, name }
      const steps = Math.ceil(l / 20)
      for (let i = 0; i <= steps; i++) {
        const k = Math.min(l, i * 20)
        const X = Math.floor((a + u * k) / 32)
        const Z = Math.floor((b + v * k) / 32)
        for (let m = X - 1; m <= X + 1; m++) {
          for (let n = Z - 1; n <= Z + 1; n++) {
            const key = m * 10000 + n
            let bucket = grid.get(key)
            if (!bucket) {
              bucket = new Set()
              grid.set(key, bucket)
            }
            bucket.add(r)
          }
        }
      }
      if (w >= 4 && Math.abs(a) < 1020 && Math.abs(b) < 1020) {
        const u0 = prev >= 0 ? prev : addNavNode(a, b)
        const u1 = addNavNode(a + u * l, b + v * l)
        if (u0 !== u1) {
          navAdj[u0].push([u1, l])
          navAdj[u1].push([u0, l])
        }
        prev = u1
      }
    })
  }

  const ringSignals: number[] = []
  for (const r of route) {
    if (
      Math.abs(r.b) < 28 &&
      Math.abs(r.a) < 220 &&
      (ringSignals.length === 0 || Math.abs(r.start - ringSignals[ringSignals.length - 1]) > 80)
    ) {
      ringSignals.push(r.start)
    }
  }

  return { roads, grid, route, circuit, navNodes, navAdj, ringSignals }
}

export function alongCircuit(
  graph: RoadGraph,
  s: number,
  offset = 0,
): [number, number, number] {
  if (!graph.route.length || graph.circuit <= 0) return [0, 0, 0]
  const pos = ((s % graph.circuit) + graph.circuit) % graph.circuit
  const r = graph.route.find((seg) => pos < seg.start + seg.l) || graph.route[0]
  const f = pos - r.start
  return [r.a + r.u * f - r.v * offset, r.b + r.v * f + r.u * offset, Math.atan2(-r.u, -r.v)]
}

export function nearestNavNode(graph: RoadGraph, px: number, pz: number): number {
  let best = 0
  let bd = Infinity
  for (let i = 0; i < graph.navNodes.length; i++) {
    const d = Math.hypot(graph.navNodes[i][0] - px, graph.navNodes[i][1] - pz)
    if (d < bd) {
      bd = d
      best = i
    }
  }
  return best
}

export function computeRouteSync(
  graph: RoadGraph,
  x1: number,
  z1: number,
  x2: number,
  z2: number,
): [number, number][] {
  if (!graph.navNodes.length) {
    return [
      [x1, z1],
      [x2, z2],
    ]
  }
  const s = nearestNavNode(graph, x1, z1)
  const t = nearestNavNode(graph, x2, z2)
  const n = graph.navNodes.length
  const dist = new Float64Array(n).fill(Infinity)
  const prev = new Int32Array(n).fill(-1)
  const vis = new Uint8Array(n)
  dist[s] = 0

  for (let iter = 0; iter < n; iter++) {
    let u = -1
    let best = Infinity
    for (let i = 0; i < n; i++) {
      if (!vis[i] && dist[i] < best) {
        best = dist[i]
        u = i
      }
    }
    if (u < 0 || u === t) break
    vis[u] = 1
    for (const [v, w] of graph.navAdj[u]) {
      if (dist[u] + w < dist[v]) {
        dist[v] = dist[u] + w
        prev[v] = u
      }
    }
  }

  const out: [number, number][] = [[x2, z2]]
  for (let cur = t; cur >= 0; cur = prev[cur]) {
    out.push(graph.navNodes[cur])
    if (cur === s) break
  }
  out.push([x1, z1])
  return out.reverse()
}

export function queryStreet(
  graph: RoadGraph,
  X: number,
  Z: number,
  minWidth = 4,
): { dist: number; name: string } {
  let dist = Infinity
  let name = ''
  const bucket = graph.grid.get(Math.floor(X / 32) * 10000 + Math.floor(Z / 32))
  if (!bucket) return { dist, name }
  for (const r of bucket) {
    if (r.w < minWidth) continue
    const dx = X - r.a
    const dz = Z - r.b
    const k = Math.max(0, Math.min(r.l, dx * r.u + dz * r.v))
    const d = Math.hypot(dx - k * r.u, dz - k * r.v) - r.w / 2
    if (d < dist) {
      dist = d
      name = r.name
    }
  }
  return { dist, name }
}

export function isPointAllowed(graph: RoadGraph, X: number, Z: number): boolean {
  if (Math.max(Math.abs(X), Math.abs(Z)) > 960) return false
  const side = Math.abs(Z - 0.055 * X)
  if ((Math.abs(X) < 10 && side > 6.3 && side < 15) || Math.hypot(X - 161, Z - 9) < 8) {
    return false
  }
  return (X / 48) ** 2 + (Z / 26) ** 2 < 1 || queryStreet(graph, X, Z).dist < 0.55
}
