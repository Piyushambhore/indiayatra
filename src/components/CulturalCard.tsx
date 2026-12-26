import type { RefObject } from 'react'
import type { DelhiRideEngine } from '../engine/DelhiRideEngine'
import { useGameStore } from '../state/useGameStore'

export function CulturalCard({ engineRef }: { engineRef: RefObject<DelhiRideEngine | null> }) {
  const activeCard = useGameStore((s) => s.activeCard)
  const cardLang = useGameStore((s) => s.cardLang)
  const toggleCardLang = useGameStore((s) => s.toggleCardLang)

  if (!activeCard) return null

  return (
    <div id="cardBox">
      <div id="cardTag">{(activeCard.type || 'DELHI').toUpperCase()} · EXPLORE</div>
      <h2 id="cardTitle">{activeCard.title}</h2>
      <p id="cardBody">{cardLang === 'hi' ? activeCard.hi : activeCard.en}</p>
      <div id="cardActions">
        <button onClick={() => toggleCardLang()}>
          {cardLang === 'hi' ? 'English' : 'हिन्दी'}
        </button>
        <button onClick={() => engineRef.current?.completeCardAction()}>
          {activeCard.type === 'stall'
            ? 'Order & Enjoy'
            : activeCard.type === 'landmark'
              ? 'Collect Postcard'
              : 'Close'}
        </button>
      </div>
    </div>
  )
}
