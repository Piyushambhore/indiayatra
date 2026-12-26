import { MeshStandardNodeMaterial } from 'three/webgpu'
import {
  color,
  cos,
  dot,
  float,
  floor,
  fract,
  mix,
  positionLocal,
  positionWorld,
  sin,
  smoothstep,
  time,
  uniform,
  vec2,
  vec3,
} from 'three/tsl'
import type * as THREE from 'three'

export interface TslEnvironmentUniforms {
  wetness: ReturnType<typeof uniform>
  rainTime: ReturnType<typeof uniform>
  windTime: ReturnType<typeof uniform>
}

export async function detectWebGPUSupport(): Promise<boolean> {
  if (typeof navigator === 'undefined') return false
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter: () => Promise<unknown> } }).gpu
  if (!gpu) return false
  try {
    const adapter = await gpu.requestAdapter()
    return Boolean(adapter)
  } catch {
    return false
  }
}

/**
 * Creates Three.js Shading Language (TSL) NodeMaterials for WebGPURenderer paths:
 * - Procedural asphalt wear & localised wetness puddle darkening / specular smoothness
 * - Distance-faded roughness variation
 * - Lightweight vertex wind sway for Delhi avenue trees
 */
export function createTslMaterialSuite(
  terrainMap: THREE.Texture,
  leafMap: THREE.Texture,
): {
  uniforms: TslEnvironmentUniforms
  terrainNodeMat: MeshStandardNodeMaterial
  foliageNodeMat: MeshStandardNodeMaterial
} {
  const wetness = uniform(0)
  const rainTime = uniform(0)
  const windTime = uniform(0)

  const terrainNodeMat = new MeshStandardNodeMaterial({
    map: terrainMap,
    roughness: 0.9,
    metalness: 0.04,
  })

  // Procedural multi-scale asphalt wear + puddle mask using TSL nodes
  const wp = positionWorld.xz
  const cell = floor(wp.mul(0.085))
  const hashVal = fract(sin(dot(cell, vec2(12.9898, 78.233))).mul(43758.5453))
  const microGrain = fract(sin(dot(wp.mul(1.8), vec2(41.1, 19.7))).mul(9571.3))
  const puddleZone = smoothstep(float(0.56), float(0.84), hashVal.add(microGrain.mul(0.18)))
  const puddle = puddleZone.mul(wetness)

  terrainNodeMat.roughnessNode = mix(
    float(0.92).sub(microGrain.mul(0.08)),
    float(0.07),
    puddle.add(wetness.mul(0.32)).clamp(0, 1),
  )
  terrainNodeMat.colorNode = mix(
    color(0xffffff),
    vec3(0.56, 0.58, 0.62),
    puddle.mul(0.52),
  )

  const foliageNodeMat = new MeshStandardNodeMaterial({
    map: leafMap,
    alphaTest: 0.35,
    roughness: 0.72,
    metalness: 0.02,
    side: 2, // THREE.DoubleSide
  })

  const swayPhase = positionWorld.x.mul(0.35).add(positionWorld.z.mul(0.28)).add(windTime.mul(1.6))
  const swayOffset = vec3(
    sin(swayPhase).mul(0.09),
    cos(swayPhase.mul(0.85)).mul(0.03),
    cos(swayPhase.mul(1.1)).mul(0.07),
  ).mul(smoothstep(float(0), float(2.5), positionLocal.y.add(1.2)))
  foliageNodeMat.positionNode = positionLocal.add(swayOffset)
  void time
  void rainTime

  return {
    uniforms: { wetness, rainTime, windTime },
    terrainNodeMat,
    foliageNodeMat,
  }
}
