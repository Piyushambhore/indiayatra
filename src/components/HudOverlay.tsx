import type { RefObject } from 'react'
import { useGameStore } from '../state/useGameStore'
import type { DelhiRideEngine } from '../engine/DelhiRideEngine'

interface HudProps {
  engineRef: RefObject<DelhiRideEngine | null>
  miniCanvasRef: RefObject<HTMLCanvasElement | null>
}

export function HudOverlay({ engineRef, miniCanvasRef }: HudProps) {
  const speedKmh = useGameStore((s) => s.speedKmh)
  const gearLabel = useGameStore((s) => s.gearLabel)
  const targetName = useGameStore((s) => s.targetName)
  const distanceText = useGameStore((s) => s.distanceText)
  const arrowRad = useGameStore((s) => s.arrowRad)
  const foundText = useGameStore((s) => s.foundText)
  const areaName = useGameStore((s) => s.areaName)
  const caution = useGameStore((s) => s.caution)
  const notice = useGameStore((s) => s.notice)
  const interactPrompt = useGameStore((s) => s.interactPrompt)
  const soundEnabled = useGameStore((s) => s.soundEnabled)
  const photoMode = useGameStore((s) => s.photoMode)
  const isIntro = useGameStore((s) => s.isIntro)
  const introChapter = useGameStore((s) => s.introChapter)
  const introCaption = useGameStore((s) => s.introCaption)
  const introOpacity = useGameStore((s) => s.introOpacity)

  const engine = engineRef.current

  if (isIntro) {
    return (
      <>
        <div id="cinema" style={{ opacity: introOpacity }}>
          <div id="caption">{introCaption}</div>
          <div id="chapter">{introChapter}</div>
        </div>
        <button id="skip" onClick={() => engine?.skipIntro()}>
          Skip intro　›
        </button>
        <a
          id="credit"
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noopener noreferrer"
        >
          © OpenStreetMap contributors
        </a>
      </>
    )
  }

  return (
    <>
      <a
        id="credit"
        href="https://www.openstreetmap.org/copyright"
        target="_blank"
        rel="noopener noreferrer"
      >
        © OpenStreetMap contributors
      </a>
      <div id="brand">
        <svg viewBox="0 0 42 36">
          <path
            fill="#ff631e"
            d="M0 31 15 5h8L8 31zm12 0L27 5h8L20 31zm12 0 12-21 5 8-8 13z"
          />
        </svg>
        DELHI <em>RIDE</em>
      </div>

      <div id="nav">
        <b id="arrow" style={{ transform: `rotate(${arrowRad}rad)` }}>
          ↑
        </b>
        <span id="target">{targetName}</span>
        <strong id="distance">{distanceText}</strong>
      </div>

      <div id="buttons">
        <button
          id="view"
          title="Change camera (C)"
          aria-label="Change camera"
          onClick={() => engine?.changeView()}
        >
          <svg viewBox="0 0 24 24">
            <path d="M3 6h4l2-3h6l2 3h4v14H3z" />
            <circle cx="12" cy="13" r="4" />
          </svg>
        </button>
        <button
          id="sound"
          title="Toggle spatial audio (V)"
          aria-label="Toggle sound"
          onClick={() => engine?.toggleSound()}
        >
          <svg viewBox="0 0 24 24">
            <path d="M3 9h4l5-4v14l-5-4H3z" />
            <path
              id="waves"
              d={soundEnabled ? 'M16 8q4 4 0 8M19 5q7 7 0 14' : 'm16 9 6 6m0-6-6 6'}
            />
          </svg>
        </button>
        <button
          id="mapBtn"
          title="City map (M)"
          aria-label="City map"
          onClick={() => engine?.openPanel(true)}
        >
          <svg viewBox="0 0 24 24">
            <path d="m3 5 6-2 6 3 6-2v15l-6 2-6-3-6 2zM9 3v15m6-12v15" />
          </svg>
        </button>
        <button
          id="pause"
          title="Pause (Esc)"
          aria-label="Pause"
          onClick={() => engine?.openPanel(false)}
        >
          <svg viewBox="0 0 24 24">
            <path strokeWidth="4" d="M8 5v14m8-14v14" />
          </svg>
        </button>
      </div>

      <div id="radar">
        <canvas ref={miniCanvasRef} id="mini" width={360} height={360} />
        <div id="area">{areaName}</div>
      </div>

      {interactPrompt && (
        <div id="interactPrompt" onClick={() => engine?.toggleWalk()}>
          {interactPrompt}
        </div>
      )}

      {photoMode && (
        <div id="photoHint">
          Photo Mode · Drag to orbit · Scroll to zoom · <kbd>P</kbd> or <kbd>Esc</kbd> to exit
        </div>
      )}

      <div id="help" style={{ opacity: speedKmh > 2 ? 0 : 1 }}>
        <kbd>W</kbd>
        <kbd>A</kbd>
        <kbd>S</kbd>
        <kbd>D</kbd> Ride　 <kbd>F</kbd> Walk/Interact　 <kbd>H</kbd> Horn　 <kbd>C</kbd> View　{' '}
        <kbd>P</kbd> Photo
      </div>

      <div id="dial">
        <svg viewBox="0 0 180 160">
          <path id="track" d="M24 135 A80 80 0 1 1 156 135" pathLength="100" />
          <path
            id="fill"
            d="M24 135 A80 80 0 1 1 156 135"
            pathLength="100"
            style={{ strokeDasharray: `${1 + speedKmh * 0.85} 100` }}
          />
        </svg>
        <span id="gear">{gearLabel}</span>
        <div id="speed">{String(speedKmh).padStart(3, '0')}</div>
        KM/H
        <div id="count">{foundText}</div>
      </div>

      <div id="caution" role="status">
        {caution}
      </div>
      <div id="notice">{notice}</div>
    </>
  )
}
