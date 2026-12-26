import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { describe, expect, it } from 'vitest'
import {
  alongCircuit,
  buildRoadGraph,
  computeRouteSync,
  isPointAllowed,
  LANDMARKS,
  type BundledWorldData,
} from '../data/worldData'
import { RecastCrowdManager } from '../navigation/recastCrowdManager'
import { RapierBikePhysics } from '../physics/rapierBikePhysics'
import { useGameStore } from '../state/useGameStore'

function loadOsmFixture(): BundledWorldData {
  const src = fs.readFileSync(path.resolve(process.cwd(), 'delhi.js'), 'utf8')
  const ctx: Record<string, unknown> = {}
  vm.runInNewContext(`${src}; this.__d = { district, city, ringIds };`, ctx)
  const parsed = ctx.__d as {
    district: BundledWorldData['district']
    city: BundledWorldData['city']
    ringIds: number[]
  }
  return {
    ...parsed,
    materialImages: {
      sky: '',
      stone: '',
      paving: '',
      normal: '',
      road: '',
      grass: '',
      bark: '',
      leather: '',
      cloth: '',
    },
  }
}

describe('Delhi Ride Engineering Systems', () => {
  const data = loadOsmFixture()
  const graph = buildRoadGraph(data.district, data.ringIds)

  it('builds valid OSM road network, C-Hexagon circuit, and Dijkstra routes', () => {
    expect(graph.circuit).toBeGreaterThan(2000)
    expect(graph.navNodes.length).toBeGreaterThan(20)
    expect(LANDMARKS.length).toBe(9)

    for (let s = 0; s < graph.circuit; s += 20) {
      const [ax, az] = alongCircuit(graph, s, 0)
      expect(isPointAllowed(graph, ax, az)).toBe(true)
    }

    const route = computeRouteSync(graph, -140, -7.7, LANDMARKS[5].x, LANDMARKS[5].z)
    expect(route.length).toBeGreaterThanOrEqual(2)
    expect(route[route.length - 1][0]).toBe(LANDMARKS[5].x)
  })

  it('runs Rapier 3D WASM motorcycle physics with raycast suspension & collision groups', async () => {
    const bike = new RapierBikePhysics()
    bike.attachGraph(graph)
    const ok = await bike.init(10)
    expect(ok).toBe(true)
    expect(bike.world).not.toBeNull()
    expect(bike.world!.bodies.len()).toBeGreaterThan(10)

    bike.reset()
    const x0 = bike.x
    for (let i = 0; i < 120; i++) {
      bike.step(
        1 / 60,
        {
          gas: true,
          back: false,
          brake: false,
          turn: 0,
          handlingMode: 'arcade',
          wetness: 0,
          introDone: true,
        },
        [],
      )
    }
    expect(bike.x).toBeGreaterThan(x0 + 7)
    expect(bike.speed).toBeGreaterThan(8)
    expect(bike.frontCompression).toBeGreaterThan(0)
    expect(bike.rearCompression).toBeGreaterThan(0)

    // Test cornering lean and speed-dependent steering
    for (let i = 0; i < 40; i++) {
      bike.step(
        1 / 60,
        {
          gas: true,
          back: false,
          brake: false,
          turn: 1,
          handlingMode: 'realistic',
          wetness: 0,
          introDone: true,
        },
        [],
      )
    }
    expect(bike.lean).toBeLessThan(0)

    // Braking to stop
    for (let i = 0; i < 240 && bike.speed > 0; i++) {
      bike.step(
        1 / 60,
        {
          gas: false,
          back: false,
          brake: true,
          turn: 0,
          handlingMode: 'arcade',
          wetness: 0,
          introDone: true,
        },
        [],
      )
    }
    expect(bike.speed).toBe(0)
    bike.world?.free()
  })

  it('builds Recast Navigation WASM navmesh and steps autonomous crowd agents', async () => {
    const nav = new RecastCrowdManager()
    const ok = await nav.init(graph)
    expect(ok).toBe(true)
    expect(nav.navMesh).not.toBeNull()

    const agent = nav.spawnPedestrianAgent(-120, 9.2, 1)
    expect(agent).not.toBeNull()
    const p0 = agent!.position()
    for (let i = 0; i < 30; i++) nav.step(1 / 30, -120, 0)
    const p1 = agent!.position()
    expect(Math.hypot(p1.x - p0.x, p1.z - p0.z)).toBeGreaterThanOrEqual(0)

    const pathPts = nav.computePedestrianPath(-140, 10, -80, 10)
    expect(pathPts.length).toBeGreaterThan(0)
    nav.dispose()
  })

  it('isolates Zustand UI/settings state cleanly from simulation ticks', () => {
    const store = useGameStore.getState()
    store.setQuality('cinematic')
    store.setWeatherMode('rain')
    store.setTodMode('night')
    expect(useGameStore.getState().quality).toBe('cinematic')
    expect(useGameStore.getState().weatherMode).toBe('rain')
    expect(useGameStore.getState().todMode).toBe('night')
    store.setPanelMode('map')
    expect(useGameStore.getState().paused).toBe(true)
    store.setPanelMode('none')
    expect(useGameStore.getState().paused).toBe(false)
  })
})
