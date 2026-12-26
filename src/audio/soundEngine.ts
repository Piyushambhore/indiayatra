export class SoundEngine {
  private ctx: AudioContext | null = null
  private engine: OscillatorNode | null = null
  private subEng: OscillatorNode | null = null
  private engFilter: BiquadFilterNode | null = null
  private volume: GainNode | null = null
  private windGain: GainNode | null = null
  private rainGain: GainNode | null = null
  private brakeGain: GainNode | null = null
  private trafficHumGain: GainNode | null = null
  private marketGain: GainNode | null = null

  public enabled = false
  public engVol = 0.8
  public envVol = 0.8
  public dlgVol = 0.8

  private nextHorn = 4
  private nextBird = 3

  private ensureContext(): void {
    if (this.ctx || typeof AudioContext === 'undefined') return
    const ctx = new AudioContext()
    const engine = ctx.createOscillator()
    engine.type = 'sawtooth'
    const subEng = ctx.createOscillator()
    subEng.type = 'triangle'
    const engFilter = ctx.createBiquadFilter()
    engFilter.type = 'lowpass'
    engFilter.frequency.value = 280
    engFilter.Q.value = 2.5
    const volume = ctx.createGain()
    volume.gain.value = 0
    engine.connect(engFilter)
    subEng.connect(engFilter)
    engFilter.connect(volume).connect(ctx.destination)
    engine.start()
    subEng.start()

    const nLen = ctx.sampleRate * 2
    const buf = ctx.createBuffer(1, nLen, ctx.sampleRate)
    const ch = buf.getChannelData(0)
    for (let i = 0; i < nLen; i++) ch[i] = Math.random() * 2 - 1

    const mkNoise = (type: BiquadFilterType, freq: number, q = 1): GainNode => {
      const src = ctx.createBufferSource()
      src.buffer = buf
      src.loop = true
      const f = ctx.createBiquadFilter()
      f.type = type
      f.frequency.value = freq
      f.Q.value = q
      const g = ctx.createGain()
      g.gain.value = 0
      src.connect(f).connect(g).connect(ctx.destination)
      src.start()
      return g
    }

    this.windGain = mkNoise('bandpass', 420, 0.7)
    this.rainGain = mkNoise('highpass', 1800, 0.5)
    this.brakeGain = mkNoise('bandpass', 1350, 2.2)
    this.trafficHumGain = mkNoise('lowpass', 165, 1.2)
    this.marketGain = mkNoise('bandpass', 760, 1.4)

    this.ctx = ctx
    this.engine = engine
    this.subEng = subEng
    this.engFilter = engFilter
    this.volume = volume
  }

  toggle(): boolean {
    this.ensureContext()
    this.ctx?.resume()
    this.enabled = !this.enabled
    return this.enabled
  }

  chirpHorn(isPlayer = false, paused = false): void {
    if (!this.ctx || !this.enabled || paused) return
    const now = this.ctx.currentTime
    const o = this.ctx.createOscillator()
    const g = this.ctx.createGain()
    const p = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null
    o.type = isPlayer ? 'triangle' : 'sawtooth'
    o.frequency.value = isPlayer ? 415 : 340 + Math.random() * 130
    const amp = (isPlayer ? 0.048 : 0.014) * this.envVol
    g.gain.setValueAtTime(0.0001, now)
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, amp), now + 0.03)
    g.gain.exponentialRampToValueAtTime(0.0001, now + (isPlayer ? 0.28 : 0.22))
    if (p) {
      p.pan.value = isPlayer ? 0 : Math.random() * 1.6 - 0.8
      o.connect(g).connect(p).connect(this.ctx.destination)
    } else {
      o.connect(g).connect(this.ctx.destination)
    }
    o.start(now)
    o.stop(now + 0.3)
  }

  chirpBird(nightAmt: number, rainAmt: number, paused: boolean): void {
    if (!this.ctx || !this.enabled || paused || nightAmt > 0.5 || rainAmt > 0.35) return
    const now = this.ctx.currentTime
    const o = this.ctx.createOscillator()
    const g = this.ctx.createGain()
    o.type = 'sine'
    const base = 1950 + Math.random() * 750
    o.frequency.setValueAtTime(base, now)
    o.frequency.exponentialRampToValueAtTime(base * 1.28, now + 0.09)
    const amp = 0.008 * this.envVol
    g.gain.setValueAtTime(0.0001, now)
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, amp), now + 0.03)
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.16)
    o.connect(g).connect(this.ctx.destination)
    o.start(now)
    o.stop(now + 0.18)
  }

  playChime(): void {
    if (!this.ctx || !this.enabled) return
    const now = this.ctx.currentTime
    const o = this.ctx.createOscillator()
    const g = this.ctx.createGain()
    o.type = 'sine'
    o.frequency.setValueAtTime(587, now)
    o.frequency.setValueAtTime(880, now + 0.08)
    g.gain.setValueAtTime(0.0001, now)
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, 0.03 * this.dlgVol), now + 0.04)
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.25)
    o.connect(g).connect(this.ctx.destination)
    o.start(now)
    o.stop(now + 0.27)
  }

  update(params: {
    dt: number
    paused: boolean
    onFoot: boolean
    rpm: number
    throttle: number
    speed: number
    pressure: number
    wetness: number
    rainAmt: number
    nightAmt: number
    activeCars: number
    minCarDist: number
    minStallDist: number
    px: number
    pz: number
  }): void {
    if (!this.ctx || !this.engine || !this.subEng || !this.engFilter || !this.volume) return
    const t = this.ctx.currentTime
    const active = this.enabled && !params.paused
    const freq = (params.rpm / 60) * 2.1
    this.engine.frequency.setTargetAtTime(freq, t, 0.06)
    this.subEng.frequency.setTargetAtTime(freq * 0.5, t, 0.06)
    this.engFilter.frequency.setTargetAtTime(
      220 + params.throttle * 480 + params.rpm * 0.09,
      t,
      0.06,
    )
    this.volume.gain.setTargetAtTime(
      active && !params.onFoot ? (0.042 + 0.055 * params.throttle) * this.engVol : 0,
      t,
      0.04,
    )
    const speedFactor = Math.min(1, Math.max(0, (Math.abs(params.speed) - 6) / 26))
    this.windGain?.gain.setTargetAtTime(
      active && !params.onFoot ? speedFactor * 0.045 * this.envVol : 0,
      t,
      0.08,
    )
    this.rainGain?.gain.setTargetAtTime(
      active ? params.rainAmt * 0.038 * this.envVol : 0,
      t,
      0.12,
    )
    this.brakeGain?.gain.setTargetAtTime(
      active && !params.onFoot && Math.abs(params.speed) > 3
        ? params.pressure * (0.02 + 0.02 * params.wetness) * this.envVol
        : 0,
      t,
      0.05,
    )
    this.trafficHumGain?.gain.setTargetAtTime(
      active && params.minCarDist < 36
        ? (1 - params.minCarDist / 36) * 0.024 * this.envVol
        : 0,
      t,
      0.12,
    )
    this.marketGain?.gain.setTargetAtTime(
      active && params.minStallDist < 28
        ? (1 - params.minStallDist / 28) * 0.016 * this.dlgVol
        : 0,
      t,
      0.15,
    )

    if (active) {
      this.nextHorn -= params.dt
      if (this.nextHorn <= 0) {
        this.nextHorn = 5 + Math.random() * 9
        if (params.activeCars > 0) this.chirpHorn(false, params.paused)
      }
      this.nextBird -= params.dt
      if (this.nextBird <= 0) {
        this.nextBird = 3 + Math.random() * 6
        if (Math.hypot(params.px, params.pz) < 450) {
          this.chirpBird(params.nightAmt, params.rainAmt, params.paused)
        }
      }
    }
  }
}
