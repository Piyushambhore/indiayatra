import { useGameStore } from '../state/useGameStore'

export function PerfOverlay() {
  const perfVisible = useGameStore((s) => s.perfVisible)
  const quality = useGameStore((s) => s.quality)
  const t = useGameStore((s) => s.telemetry)

  if (!perfVisible) return null

  return (
    <div id="perf">
      {`PRESET ${quality.toUpperCase()} | ${t.fps} FPS (1% low ${t.low1Fps}) | ${t.backend.toUpperCase()}\n`}
      {`PHYS ${t.physicsEngine} (${t.rapierBodies} bodies) | NAV ${t.navEngine} (${t.recastAgents} agents)\n`}
      {`FRAME ${t.frameMs.toFixed(1)} ms | CPU ${t.cpuMs.toFixed(1)} ms | GPU ${t.gpuMs > 0 ? t.gpuMs.toFixed(1) + ' ms' : 'n/a'}\n`}
      {`DRAW ${t.drawCalls} | TRIS ${(t.triangles / 1000).toFixed(1)}k | HEAP ${t.heapMb !== null ? t.heapMb + ' MB' : 'n/a'}\n`}
      {`CHUNKS ${t.activeChunks}/${t.totalChunks} | VEH ${t.activeCars} | PED ${t.activeWalkers} | GEO ${t.geometries} | TEX ${t.textures}`}
    </div>
  )
}
