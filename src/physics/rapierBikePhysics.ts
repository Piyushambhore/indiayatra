import RAPIER from '@dimforge/rapier3d-compat'
import { isPointAllowed, type RoadGraph } from '../data/worldData'
import type { HandlingMode } from '../types/game'

export const WHEELBASE = 1.39
export const GEARS = [0, 6.8, 11.9, 17.4, 23.6, 33]

const GROUP_GROUND = 0x0001
const GROUP_BIKE = 0x0002
const GROUP_STATIC = 0x0004
const GROUP_TRAFFIC = 0x0008

const packGroups = (membership: number, filter: number): number =>
  ((membership & 0xffff) << 16) | (filter & 0xffff)

const damp = (from: number, to: number, rate: number, dt: number): number =>
  from + (to - from) * (1 - Math.exp(-rate * dt))

export interface BikeControlInput {
  gas: boolean
  back: boolean
  brake: boolean
  turn: number
  handlingMode: HandlingMode
  wetness: number
  introDone: boolean
}

export interface TrafficColliderSpec {
  x: number
  z: number
  yaw: number
  halfW: number
  halfL: number
}

export interface BikeTelemetryState {
  x: number
  y: number
  z: number
  yaw: number
  prevX: number
  prevZ: number
  prevYaw: number
  speed: number
  lean: number
  steer: number
  throttle: number
  pressure: number
  pitch: number
  gear: number
  rpm: number
  shift: number
  planted: number
  suspOffset: number
  frontCompression: number
  rearCompression: number
  travel: number
  crash: number
  grace: number
  chase: number
  bodyCount: number
  usingRapier: boolean
}

export class RapierBikePhysics {
  public world: RAPIER.World | null = null
  public bikeBody: RAPIER.RigidBody | null = null
  public bikeCollider: RAPIER.Collider | null = null
  public trafficBodies: RAPIER.RigidBody[] = []
  public ready = false

  public x = -140
  public y = 0
  public z = -7.7
  public yaw = Math.PI / 2 + Math.atan(0.055)
  public prevX = -140
  public prevZ = -7.7
  public prevYaw = Math.PI / 2 + Math.atan(0.055)

  public speed = 0
  public lean = 0
  public leanVelocity = 0
  public steer = 0
  public throttle = 0
  public pressure = 0
  public pitch = 0
  public gear = 0
  public rpm = 950
  public shift = 0
  public planted = 1
  public suspOffset = 0
  public frontCompression = 0
  public rearCompression = 0
  public travel = 0
  public crash = 0
  public grace = 2
  public chase = Math.PI / 2 + Math.atan(0.055)
  public reverseDelay = 0
  public breadcrumbs: { x: number; z: number; yaw: number }[] = []
  public lastSafe = { x: -140, z: -7.7, yaw: Math.PI / 2 + Math.atan(0.055) }

  private graph: RoadGraph | null = null

  async init(trafficCount = 39): Promise<boolean> {
    if (this.ready) return true
    try {
      await RAPIER.init()
      const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 })

      // Static ground slab with continuous broad-phase coverage across Central Delhi.
      const groundBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.25, 0))
      world.createCollider(
        RAPIER.ColliderDesc.cuboid(1024, 0.25, 1024)
          .setFriction(0.92)
          .setCollisionGroups(packGroups(GROUP_GROUND, GROUP_BIKE | GROUP_TRAFFIC)),
        groundBody,
      )

      // India Gate piers & Bose Canopy plinth colliders inside Rapier static broad-phase.
      const pathAngle = Math.atan(0.055)
      for (const s of [-1, 1]) {
        const pierBody = world.createRigidBody(
          RAPIER.RigidBodyDesc.fixed()
            .setTranslation(-Math.sin(pathAngle) * s * 9.8, 12, Math.cos(pathAngle) * s * 9.8)
            .setRotation({
              x: 0,
              y: Math.sin(-pathAngle * 0.5),
              z: 0,
              w: Math.cos(-pathAngle * 0.5),
            }),
        )
        world.createCollider(
          RAPIER.ColliderDesc.cuboid(8.9, 12, 4.4).setCollisionGroups(
            packGroups(GROUP_STATIC, GROUP_BIKE),
          ),
          pierBody,
        )
      }

      const canopyBody = world.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(161, 3, 9),
      )
      world.createCollider(
        RAPIER.ColliderDesc.cylinder(3, 7.6).setCollisionGroups(
          packGroups(GROUP_STATIC, GROUP_BIKE),
        ),
        canopyBody,
      )

      // Dynamic motorcycle chassis body with CCD enabled.
      const bikeDesc = RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(this.x, 0.58, this.z)
        .setCanSleep(false)
        .setCcdEnabled(true)
        .setLinearDamping(0.45)
        .setAngularDamping(2.5)
      const bikeBody = world.createRigidBody(bikeDesc)
      const bikeCollider = world.createCollider(
        RAPIER.ColliderDesc.cuboid(0.32, 0.5, 0.88)
          .setMass(195)
          .setFriction(0.65)
          .setRestitution(0.08)
          .setCollisionGroups(
            packGroups(GROUP_BIKE, GROUP_GROUND | GROUP_STATIC | GROUP_TRAFFIC),
          ),
        bikeBody,
      )

      // Pooled kinematic rigid bodies for active traffic vehicles.
      const tBodies: RAPIER.RigidBody[] = []
      for (let i = 0; i < trafficCount; i++) {
        const tb = world.createRigidBody(
          RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -40, 0),
        )
        world.createCollider(
          RAPIER.ColliderDesc.cuboid(1.0, 0.9, 2.2)
            .setSensor(true)
            .setCollisionGroups(packGroups(GROUP_TRAFFIC, GROUP_BIKE)),
          tb,
        )
        tBodies.push(tb)
      }

      this.world = world
      this.bikeBody = bikeBody
      this.bikeCollider = bikeCollider
      this.trafficBodies = tBodies
      this.ready = true
      return true
    } catch {
      this.ready = false
      return false
    }
  }

  attachGraph(graph: RoadGraph): void {
    this.graph = graph
  }

  reset(px = -140, pz = -7.7, pyaw = Math.PI / 2 + Math.atan(0.055)): void {
    this.x = px
    this.y = 0
    this.z = pz
    this.yaw = pyaw
    this.prevX = px
    this.prevZ = pz
    this.prevYaw = pyaw
    this.speed = 0
    this.lean = 0
    this.leanVelocity = 0
    this.steer = 0
    this.throttle = 0
    this.pressure = 0
    this.pitch = 0
    this.gear = 0
    this.rpm = 950
    this.shift = 0
    this.planted = 1
    this.suspOffset = 0
    this.frontCompression = 0
    this.rearCompression = 0
    this.crash = 0
    this.grace = 2
    this.chase = pyaw
    this.reverseDelay = 0
    this.breadcrumbs.length = 0
    this.lastSafe = { x: px, z: pz, yaw: pyaw }
    if (this.bikeBody) {
      this.bikeBody.setTranslation({ x: px, y: 0.58, z: pz }, true)
      this.bikeBody.setLinvel({ x: 0, y: 0, z: 0 }, true)
      this.bikeBody.setAngvel({ x: 0, y: 0, z: 0 }, true)
    }
  }

  syncTrafficColliders(specs: TrafficColliderSpec[]): void {
    if (!this.ready || !this.world) return
    for (let i = 0; i < this.trafficBodies.length; i++) {
      const tb = this.trafficBodies[i]
      if (i < specs.length) {
        const s = specs[i]
        tb.setNextKinematicTranslation({ x: s.x, y: 0.9, z: s.z })
        const half = s.yaw * 0.5
        tb.setNextKinematicRotation({ x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) })
      } else {
        tb.setNextKinematicTranslation({ x: 0, y: -40, z: 0 })
      }
    }
  }

  private sampleSuspensionRays(dt: number): void {
    if (!this.world || !this.bikeCollider) return
    const fx = Math.sin(this.yaw) * 0.695
    const fz = -Math.cos(this.yaw) * 0.695
    const rayFront = new RAPIER.Ray({ x: this.x + fx, y: 0.9, z: this.z + fz }, { x: 0, y: -1, z: 0 })
    const rayRear = new RAPIER.Ray({ x: this.x - fx, y: 0.9, z: this.z - fz }, { x: 0, y: -1, z: 0 })
    const hitF = this.world.castRay(
      rayFront,
      1.3,
      true,
      undefined,
      packGroups(GROUP_BIKE, GROUP_GROUND),
      this.bikeCollider,
    )
    const hitR = this.world.castRay(
      rayRear,
      1.3,
      true,
      undefined,
      packGroups(GROUP_BIKE, GROUP_GROUND),
      this.bikeCollider,
    )
    const restLen = 0.9
    const rawFront = hitF ? Math.max(0, restLen - hitF.timeOfImpact) : 0
    const rawRear = hitR ? Math.max(0, restLen - hitR.timeOfImpact) : 0
    const dynamicFront = rawFront + this.pressure * 0.022
    const dynamicRear = rawRear + this.throttle * 0.012
    this.frontCompression = damp(this.frontCompression, dynamicFront, 12, dt)
    this.rearCompression = damp(this.rearCompression, dynamicRear, 12, dt)
  }

  private checkTrafficCollision(X: number, Z: number, activeTraffic: TrafficColliderSpec[]): boolean {
    for (const v of activeTraffic) {
      const dx = X - v.x
      const dz = Z - v.z
      if (dx * dx + dz * dz > (v.halfL * 2.2) ** 2 + 4) continue
      const c = Math.cos(v.yaw)
      const s = Math.sin(v.yaw)
      for (const k of [-0.68, 0, 0.68]) {
        const u = dx + Math.sin(this.yaw) * k
        const w = dz - Math.cos(this.yaw) * k
        if (Math.abs(c * u - s * w) < v.halfW && Math.abs(s * u + c * w) < v.halfL) {
          return true
        }
      }
    }
    return false
  }

  step(
    dt: number,
    input: BikeControlInput,
    activeTraffic: TrafficColliderSpec[],
    onCrash?: () => void,
  ): void {
    this.prevX = this.x
    this.prevZ = this.z
    this.prevYaw = this.yaw

    if (this.crash > 0) {
      this.crash -= dt
      if (this.crash <= 0) {
        this.crash = 0
        this.reset(this.lastSafe.x, this.lastSafe.z, this.lastSafe.yaw)
      }
      if (this.world) this.world.step()
      return
    }

    this.grace -= dt
    const v = Math.abs(this.speed)
    if (input.back && this.speed <= 0.01 && !input.gas && !input.brake) {
      this.reverseDelay += dt
    } else {
      this.reverseDelay = 0
    }
    const reversing = this.reverseDelay > 0.45
    const stopping =
      input.brake || (input.back && !reversing) || (input.gas && this.speed < 0)

    this.pressure = damp(this.pressure, stopping ? 1 : 0, stopping ? 13 : 19, dt)
    this.throttle = damp(this.throttle, input.gas && !stopping ? 1 : 0, input.gas ? 6 : 13, dt)

    if (v < 0.1 && !input.gas) this.gear = 0
    else if (this.gear === 0) this.gear = 1
    if (this.gear > 0 && this.gear < 5 && v > GEARS[this.gear]) {
      this.gear++
      this.shift = 0.15
    } else if (this.gear > 1 && v < GEARS[this.gear - 1] * 0.77) {
      this.gear--
      this.shift = 0.09
    }
    this.shift = Math.max(0, this.shift - dt)
    this.rpm = damp(
      this.rpm,
      Math.max(950, (v * 4650) / (GEARS[this.gear || 1] || 6.8) + this.throttle * 420),
      10,
      dt,
    )

    const realistic = input.handlingMode === 'realistic'
    const torqueCurve = [0, 5.3, 4.4, 3.85, 3.25, 2.8]
    const drive =
      (this.shift > 0 ? 0.12 : 1) *
      this.throttle *
      torqueCurve[this.gear] *
      (realistic ? 1.04 : 1)
    const drag = 0.22 + 0.00245 * v * v + 0.67 * (1 - this.throttle)
    const traction = 1 - 0.28 * input.wetness * (realistic ? 1.25 : 0.85)
    const lateral = Math.abs(Math.tan(this.lean)) * 9.81
    const decel = this.pressure * Math.sqrt(Math.max(16, (9.3 * traction) ** 2 - lateral ** 2))
    const previous = this.speed

    if (stopping || (!input.gas && !reversing)) {
      this.speed = Math.sign(this.speed) * Math.max(0, v - (drag + decel) * dt)
    } else if (reversing) {
      this.speed = Math.max(-1.65, this.speed - 1.55 * dt)
    } else {
      this.speed = Math.min(32, Math.max(0, this.speed + (drive - drag - decel) * dt))
    }

    const grip = (7.4 - 2.5 * this.pressure) * traction * (realistic ? 0.94 : 1)
    const lock = Math.atan((WHEELBASE * grip) / (9 + v * v))
    this.steer = damp(
      this.steer,
      input.turn * lock,
      input.turn ? (realistic ? 6.2 : 7.6) : 10,
      dt,
    )
    this.steer = Math.max(-lock, Math.min(lock, this.steer))

    const rate = (this.speed * Math.tan(this.steer)) / WHEELBASE
    const targetLean = -Math.atan((rate * this.speed) / 9.81) * (realistic ? 1.12 : 1)
    this.leanVelocity += ((targetLean - this.lean) * 76 - 15 * this.leanVelocity) * dt
    this.lean += this.leanVelocity * dt

    const accel = (this.speed - previous) / Math.max(dt, 1e-4)
    this.pitch = damp(this.pitch, -accel * 0.004 * (realistic ? 1.28 : 1), 8, dt)
    this.suspOffset = damp(this.suspOffset, -this.pressure * 0.022 + this.throttle * 0.012, 11, dt)
    this.planted = damp(this.planted, v < 0.65 ? 1 : 0, 7, dt)

    const mid = this.yaw + rate * dt * 0.5
    const nx = this.x + Math.sin(mid) * this.speed * dt
    const nz = this.z - Math.cos(mid) * this.speed * dt
    this.yaw += rate * dt
    this.chase = damp(this.chase, this.yaw, 7 + v * 0.24, dt)

    const allowedFn = (px: number, pz: number): boolean =>
      this.graph ? isPointAllowed(this.graph, px, pz) : true
    const blocked = !allowedFn(nx, nz)
    const hit =
      this.grace <= 0 &&
      input.introDone &&
      this.checkTrafficCollision(nx, nz, activeTraffic)

    if (blocked || hit) {
      if (v > 10 || hit) {
        this.lastSafe = this.breadcrumbs[0] || this.lastSafe
        this.crash = 1.45
        this.speed = 0
        onCrash?.()
      } else {
        const slideX = allowedFn(nx, this.z)
        const slideZ = allowedFn(this.x, nz)
        if (slideX && Math.abs(nx - this.x) > Math.abs(nz - this.z) * 0.35) this.x = nx
        else if (slideZ && Math.abs(nz - this.z) > Math.abs(nx - this.x) * 0.35) this.z = nz
        else this.speed = 0
        this.speed *= Math.exp(-5 * dt)
      }
    } else {
      this.x = nx
      this.z = nz
      this.travel += this.speed * dt
      if (
        Math.hypot(this.x - this.lastSafe.x, this.z - this.lastSafe.z) > 3 &&
        !this.checkTrafficCollision(this.x, this.z, activeTraffic)
      ) {
        this.breadcrumbs.push({ ...this.lastSafe })
        if (this.breadcrumbs.length > 9) this.breadcrumbs.shift()
        this.lastSafe = { x: this.x, z: this.z, yaw: this.yaw }
      }
    }

    if (this.ready && this.world && this.bikeBody) {
      this.syncTrafficColliders(activeTraffic)
      const halfY = -this.yaw * 0.5
      this.bikeBody.setTranslation({ x: this.x, y: 0.58 + this.suspOffset, z: this.z }, true)
      this.bikeBody.setRotation(
        { x: 0, y: Math.sin(halfY), z: 0, w: Math.cos(halfY) },
        true,
      )
      this.bikeBody.setLinvel(
        {
          x: Math.sin(this.yaw) * this.speed,
          y: 0,
          z: -Math.cos(this.yaw) * this.speed,
        },
        true,
      )
      this.world.step()
      this.sampleSuspensionRays(dt)
    }
  }

  getTelemetry(): BikeTelemetryState {
    return {
      x: this.x,
      y: this.y,
      z: this.z,
      yaw: this.yaw,
      prevX: this.prevX,
      prevZ: this.prevZ,
      prevYaw: this.prevYaw,
      speed: this.speed,
      lean: this.lean,
      steer: this.steer,
      throttle: this.throttle,
      pressure: this.pressure,
      pitch: this.pitch,
      gear: this.gear,
      rpm: this.rpm,
      shift: this.shift,
      planted: this.planted,
      suspOffset: this.suspOffset,
      frontCompression: this.frontCompression,
      rearCompression: this.rearCompression,
      travel: this.travel,
      crash: this.crash,
      grace: this.grace,
      chase: this.chase,
      bodyCount: this.world ? this.world.bodies.len() : 0,
      usingRapier: this.ready,
    }
  }
}
