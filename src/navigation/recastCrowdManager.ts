import {
  Crowd,
  init as initRecast,
  NavMesh,
  NavMeshQuery,
  type CrowdAgent,
} from '@recast-navigation/core'
import { generateSoloNavMesh } from '@recast-navigation/generators'
import type { RoadGraph } from '../data/worldData'
import { computeRouteSync } from '../data/worldData'

export interface WalkableSlab {
  minX: number
  maxX: number
  minZ: number
  maxZ: number
  y?: number
}

function buildWalkableGeometryBuffers(slabs: WalkableSlab[]): {
  positions: Float32Array
  indices: Uint32Array
} {
  const pos: number[] = []
  const idx: number[] = []
  for (const s of slabs) {
    const base = pos.length / 3
    const y = s.y ?? 0
    pos.push(s.minX, y, s.minZ)
    pos.push(s.maxX, y, s.minZ)
    pos.push(s.maxX, y, s.maxZ)
    pos.push(s.minX, y, s.maxZ)
    idx.push(base, base + 2, base + 1, base, base + 3, base + 2)
  }
  return {
    positions: new Float32Array(pos),
    indices: new Uint32Array(idx),
  }
}

export class RecastCrowdManager {
  public initialized = false
  public navMesh: NavMesh | null = null
  public query: NavMeshQuery | null = null
  public crowd: Crowd | null = null
  public agents: { agent: CrowdAgent; goalX: number; goalZ: number; side: number }[] = []

  private worker: Worker | null = null
  private reqId = 0
  private graph: RoadGraph | null = null

  async init(graph: RoadGraph): Promise<boolean> {
    this.graph = graph
    this.initWorker(graph)
    if (this.initialized) return true

    try {
      await initRecast()
      // Build continuous sidewalk + Kartavya Path plaza navmesh corridors for pedestrian navigation.
      const slabs: WalkableSlab[] = [
        { minX: -220, maxX: 60, minZ: -26, maxZ: -6, y: 0 },
        { minX: -220, maxX: 60, minZ: 6, maxZ: 26, y: 0 },
        { minX: -52, maxX: 52, minZ: -28, maxZ: 28, y: 0 },
      ]
      const { positions, indices } = buildWalkableGeometryBuffers(slabs)
      const result = generateSoloNavMesh(positions, indices, {
        cs: 0.45,
        ch: 0.25,
        walkableSlopeAngle: 45,
        walkableHeight: 4,
        walkableClimb: 1,
        walkableRadius: 0.5,
        minRegionArea: 4,
        mergeRegionArea: 10,
      })

      if (!result.success || !result.navMesh) return false
      this.navMesh = result.navMesh
      this.query = new NavMeshQuery(this.navMesh)
      this.crowd = new Crowd(this.navMesh, {
        maxAgents: 24,
        maxAgentRadius: 0.45,
      })
      this.initialized = true
      return true
    } catch {
      this.initialized = false
      return false
    }
  }

  private initWorker(graph: RoadGraph): void {
    if (this.worker || typeof Worker === 'undefined') return
    try {
      this.worker = new Worker(new URL('../workers/navWorker.ts', import.meta.url), {
        type: 'module',
      })
      this.worker.postMessage({
        type: 'init',
        nodes: graph.navNodes,
        adj: graph.navAdj,
      })
    } catch {
      this.worker = null
    }
  }

  spawnPedestrianAgent(x: number, z: number, side: number): CrowdAgent | null {
    if (!this.crowd || !this.query) return null
    try {
      const snapped = this.query.findClosestPoint({ x, y: 0, z })
      const p = snapped.success ? snapped.point : { x, y: 0, z }
      const agent = this.crowd.addAgent(p, {
        radius: 0.35,
        height: 1.75,
        maxAcceleration: 6.5,
        maxSpeed: 1.25 + (this.agents.length % 4) * 0.14,
        collisionQueryRange: 3.5,
        pathOptimizationRange: 10,
        separationWeight: 1.8,
        obstacleAvoidanceType: 2,
      })
      const goalX = -158 + ((this.agents.length * 19) % 108)
      const goalZ = goalX * 0.055 + side * 9.1
      this.retargetAgent(agent, goalX, goalZ)
      this.agents.push({ agent, goalX, goalZ, side })
      return agent
    } catch {
      return null
    }
  }

  private retargetAgent(agent: CrowdAgent, gx: number, gz: number): void {
    if (!this.query) return
    const closest = this.query.findClosestPoint({ x: gx, y: 0, z: gz })
    if (closest.success) {
      agent.requestMoveTarget(closest.point)
    }
  }

  step(dt: number, playerX: number, playerZ: number): void {
    if (!this.crowd || !this.initialized) return
    this.crowd.update(dt)
    for (let i = 0; i < this.agents.length; i++) {
      const entry = this.agents[i]
      const pos = entry.agent.position()
      if (Math.hypot(pos.x - playerX, pos.z - playerZ) > 280) continue
      if (Math.hypot(pos.x - entry.goalX, pos.z - entry.goalZ) < 2.2) {
        entry.goalX = entry.goalX < -105 ? -52 - (i % 5) * 6 : -158 + (i % 5) * 7
        entry.goalZ = entry.goalX * 0.055 + entry.side * 9.0
        this.retargetAgent(entry.agent, entry.goalX, entry.goalZ)
      }
    }
  }

  computePedestrianPath(
    x1: number,
    z1: number,
    x2: number,
    z2: number,
  ): { x: number; y: number; z: number }[] {
    if (!this.query) return []
    const res = this.query.computePath({ x: x1, y: 0, z: z1 }, { x: x2, y: 0, z: z2 })
    return res.success ? res.path : []
  }

  requestRoadRouteAsync(
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    onDone: (pts: [number, number][]) => void,
  ): void {
    if (this.worker) {
      const id = ++this.reqId
      this.worker.onmessage = (e: MessageEvent<{ id: number; pts: [number, number][] }>) => {
        if (e.data?.id === id) onDone(e.data.pts)
      }
      this.worker.postMessage({ type: 'route', id, x1, z1, x2, z2 })
      return
    }
    if (this.graph) {
      onDone(computeRouteSync(this.graph, x1, z1, x2, z2))
    }
  }

  dispose(): void {
    this.worker?.terminate()
    this.worker = null
    if (this.navMesh) {
      this.navMesh.destroy()
      this.navMesh = null
    }
  }
}
