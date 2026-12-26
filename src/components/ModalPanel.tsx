import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { LANDMARKS } from '../data/worldData'
import type { DelhiRideEngine } from '../engine/DelhiRideEngine'
import { useGameStore } from '../state/useGameStore'
import type {
  DensityLevel,
  HandlingMode,
  QualityPreset,
  TimeOfDay,
  WeatherMode,
} from '../types/game'

interface ModalProps {
  engineRef: RefObject<DelhiRideEngine | null>
  atlasCanvasRef: RefObject<HTMLCanvasElement | null>
}

export function ModalPanel({ engineRef, atlasCanvasRef }: ModalProps) {
  const panelMode = useGameStore((s) => s.panelMode)
  const visitedIds = useGameStore((s) => s.visitedIds)
  const postcardIds = useGameStore((s) => s.postcardIds)
  const targetIndex = useGameStore((s) => s.targetIndex)
  const customDestName = useGameStore((s) => s.customDestName)
  const quality = useGameStore((s) => s.quality)
  const todMode = useGameStore((s) => s.todMode)
  const weatherMode = useGameStore((s) => s.weatherMode)
  const handlingMode = useGameStore((s) => s.handlingMode)
  const trafficDensity = useGameStore((s) => s.trafficDensity)
  const pedDensity = useGameStore((s) => s.pedDensity)
  const volEngine = useGameStore((s) => s.volEngine)
  const volEnv = useGameStore((s) => s.volEnv)
  const volDlg = useGameStore((s) => s.volDlg)
  const reflections = useGameStore((s) => s.reflections)
  const postfx = useGameStore((s) => s.postfx)
  const steadyCamera = useGameStore((s) => s.steadyCamera)
  const perfVisible = useGameStore((s) => s.perfVisible)

  const setQuality = useGameStore((s) => s.setQuality)
  const setTodMode = useGameStore((s) => s.setTodMode)
  const setWeatherMode = useGameStore((s) => s.setWeatherMode)
  const setHandlingMode = useGameStore((s) => s.setHandlingMode)
  const setTrafficDensity = useGameStore((s) => s.setTrafficDensity)
  const setPedDensity = useGameStore((s) => s.setPedDensity)
  const setVolEngine = useGameStore((s) => s.setVolEngine)
  const setVolEnv = useGameStore((s) => s.setVolEnv)
  const setVolDlg = useGameStore((s) => s.setVolDlg)
  const setReflections = useGameStore((s) => s.setReflections)
  const setPostfx = useGameStore((s) => s.setPostfx)
  const setSteadyCamera = useGameStore((s) => s.setSteadyCamera)
  const setPerfVisible = useGameStore((s) => s.setPerfVisible)

  const [query, setQuery] = useState('')
  const dialogRef = useRef<HTMLDialogElement | null>(null)
  const isMap = panelMode === 'map'

  useEffect(() => {
    const dlg = dialogRef.current
    if (!dlg) return
    if (panelMode !== 'none') {
      if (!dlg.open) dlg.showModal()
      if (isMap) {
        setQuery('')
        engineRef.current?.drawMap(true)
      }
    } else if (dlg.open) {
      dlg.close()
    }
  }, [panelMode, isMap, engineRef])

  const roadChoices = useMemo(() => {
    const graph = engineRef.current?.graph
    if (!graph) return []
    const seen = new Map<string, { label: string; x: number; z: number }>()
    for (const [, pts, , name] of graph.roads) {
      if (!name || seen.has(name) || !pts.length) continue
      const [px, pz] = pts[0]
      if (Math.abs(px) < 960 && Math.abs(pz) < 960) {
        seen.set(name, { label: name, x: px, z: pz })
      }
    }
    return Array.from(seen.values()).slice(0, 24)
  }, [panelMode, engineRef])

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase()
    const landmarkItems = LANDMARKS.map((L, i) => ({
      kind: 'landmark' as const,
      idx: i,
      label: L.name,
      x: L.x,
      z: L.z,
    }))
    if (!q) return landmarkItems
    const all = [
      ...landmarkItems,
      ...roadChoices.map((r) => ({ kind: 'road' as const, idx: -1, label: r.label, x: r.x, z: r.z })),
    ]
    return all.filter((item) => item.label.toLowerCase().includes(q)).slice(0, 12)
  }, [query, roadChoices])

  const visitedSet = useMemo(() => new Set(visitedIds), [visitedIds])
  const postcardSet = useMemo(() => new Set(postcardIds), [postcardIds])

  return (
    <dialog
      ref={dialogRef}
      id="panel"
      onCancel={(e) => {
        e.preventDefault()
        engineRef.current?.resume()
      }}
    >
      <h1 id="heading">{isMap ? 'Explore Delhi' : 'Ride paused'}</h1>

      {isMap && (
        <input
          id="mapSearch"
          type="search"
          placeholder="Search landmarks or roads…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      )}

      <canvas
        ref={atlasCanvasRef}
        id="atlas"
        width={620}
        height={620}
        style={{ display: isMap ? 'inline-block' : 'none' }}
      />

      <div id="choices">
        {isMap ? (
          filteredItems.map((item) => {
            const isFound =
              item.kind === 'landmark' &&
              (item.idx < 5 ? visitedSet.has(item.idx) : postcardSet.has(item.idx))
            const isSel =
              (item.kind === 'landmark' && item.idx === targetIndex && !customDestName) ||
              customDestName === item.label
            return (
              <button
                key={item.kind + item.label}
                className={isSel ? 'selected' : undefined}
                onClick={() => {
                  if (item.kind === 'landmark') engineRef.current?.selectLandmarkTarget(item.idx)
                  else engineRef.current?.selectCustomDestination(item.label, item.x, item.z)
                }}
              >
                {(isFound ? '✓ ' : item.kind === 'road' ? '⌖ ' : '○ ') + item.label}
              </button>
            )
          })
        ) : (
          <button
            onClick={() => {
              engineRef.current?.resetBike()
              engineRef.current?.resume()
            }}
          >
            Reset bike
          </button>
        )}
      </div>

      {isMap && (
        <button
          id="fastTravel"
          onClick={() => {
            const goal =
              LANDMARKS.find((l) => l.name === customDestName) ||
              LANDMARKS[Math.max(0, targetIndex)] ||
              LANDMARKS[0]
            engineRef.current?.fastTravelTo(goal.x, goal.z, goal.name)
          }}
        >
          Fast travel to selected
        </button>
      )}

      <p>
        WASD/Arrows ride · Space brake · F dismount/interact · H horn · R reset
        <br />
        M map · V sound · C camera (4 views) · P photo · F3 stats · T time · Y weather
      </p>

      {!isMap && (
        <div id="settings">
          <label>
            Quality
            <select
              id="preset"
              value={quality}
              onChange={(e) => {
                const v = e.target.value as QualityPreset
                setQuality(v)
                engineRef.current?.applyQualityPreset(v)
              }}
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="cinematic">Cinematic</option>
            </select>
          </label>
          <label>
            Time
            <select
              id="tod"
              value={todMode}
              onChange={(e) => {
                const v = e.target.value as TimeOfDay
                setTodMode(v)
                engineRef.current?.notify('Time: ' + v)
              }}
            >
              <option value="morning">Morning</option>
              <option value="afternoon">Afternoon</option>
              <option value="golden">Golden Hour</option>
              <option value="sunset">Sunset</option>
              <option value="night">Night</option>
            </select>
          </label>
          <label>
            Weather
            <select
              id="weather"
              value={weatherMode}
              onChange={(e) => {
                const v = e.target.value as WeatherMode
                setWeatherMode(v)
                engineRef.current?.notify('Weather: ' + v)
              }}
            >
              <option value="clear">Clear</option>
              <option value="cloudy">Cloudy</option>
              <option value="rain">Rain</option>
              <option value="haze">Delhi Haze</option>
            </select>
          </label>
          <label>
            Handling
            <select
              id="handling"
              value={handlingMode}
              onChange={(e) => setHandlingMode(e.target.value as HandlingMode)}
            >
              <option value="arcade">Arcade</option>
              <option value="realistic">Realistic</option>
            </select>
          </label>
          <label>
            Traffic
            <select
              id="trafficDensity"
              value={trafficDensity}
              onChange={(e) => setTrafficDensity(e.target.value as DensityLevel)}
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
          </label>
          <label>
            Pedestrians
            <select
              id="pedDensity"
              value={pedDensity}
              onChange={(e) => setPedDensity(e.target.value as DensityLevel)}
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
          </label>
          <label>
            Engine Vol
            <input
              type="range"
              id="volEngine"
              min={0}
              max={1}
              step={0.05}
              value={volEngine}
              onChange={(e) => setVolEngine(Number(e.target.value))}
            />
          </label>
          <label>
            Env Vol
            <input
              type="range"
              id="volEnv"
              min={0}
              max={1}
              step={0.05}
              value={volEnv}
              onChange={(e) => setVolEnv(Number(e.target.value))}
            />
          </label>
          <label>
            Dialogue Vol
            <input
              type="range"
              id="volDlg"
              min={0}
              max={1}
              step={0.05}
              value={volDlg}
              onChange={(e) => setVolDlg(Number(e.target.value))}
            />
          </label>
          <label id="reflectionRow">
            <input
              type="checkbox"
              id="reflections"
              checked={reflections}
              onChange={(e) => setReflections(e.target.checked)}
            />
            Wet reflections
          </label>
          <label id="postRow">
            <input
              type="checkbox"
              id="postfx"
              checked={postfx}
              onChange={(e) => setPostfx(e.target.checked)}
            />
            Bloom &amp; grading
          </label>
          <label id="steadyRow">
            <input
              type="checkbox"
              id="steady"
              checked={steadyCamera}
              onChange={(e) => setSteadyCamera(e.target.checked)}
            />
            Steady camera
          </label>
          <label id="perfRow">
            <input
              type="checkbox"
              id="perfToggle"
              checked={perfVisible}
              onChange={(e) => setPerfVisible(e.target.checked)}
            />
            Performance HUD
          </label>
        </div>
      )}

      {!isMap && (
        <>
          <button id="photoBtn" onClick={() => engineRef.current?.togglePhotoMode(true)}>
            Photo mode
          </button>
          <button id="replay" onClick={() => engineRef.current?.replayIntro()}>
            Replay opening
          </button>
        </>
      )}

      <button id="resume" onClick={() => engineRef.current?.resume()}>
        Resume ride
      </button>
    </dialog>
  )
}
