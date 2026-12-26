import { useEffect, useRef } from 'react'
import { CulturalCard } from './components/CulturalCard'
import { HudOverlay } from './components/HudOverlay'
import { ModalPanel } from './components/ModalPanel'
import { PerfOverlay } from './components/PerfOverlay'
import { TouchControls } from './components/TouchControls'
import { DelhiRideEngine } from './engine/DelhiRideEngine'
import { useGameStore } from './state/useGameStore'

export function App() {
  const engineRef = useRef<DelhiRideEngine | null>(null)
  const miniCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const atlasCanvasRef = useRef<HTMLCanvasElement | null>(null)

  const isIntro = useGameStore((s) => s.isIntro)
  const photoMode = useGameStore((s) => s.photoMode)

  useEffect(() => {
    const engine = new DelhiRideEngine(document.body)
    engineRef.current = engine
    engine.setMapCanvases(miniCanvasRef.current, atlasCanvasRef.current)
    return () => {
      engine.dispose()
      engineRef.current = null
    }
  }, [])

  useEffect(() => {
    engineRef.current?.setMapCanvases(miniCanvasRef.current, atlasCanvasRef.current)
  })

  useEffect(() => {
    document.body.classList[isIntro ? 'add' : 'remove']('opening')
  }, [isIntro])

  useEffect(() => {
    document.body.classList[photoMode ? 'add' : 'remove']('photo')
  }, [photoMode])

  return (
    <>
      <HudOverlay engineRef={engineRef} miniCanvasRef={miniCanvasRef} />
      <PerfOverlay />
      <CulturalCard engineRef={engineRef} />
      <TouchControls engineRef={engineRef} />
      <ModalPanel engineRef={engineRef} atlasCanvasRef={atlasCanvasRef} />
    </>
  )
}
