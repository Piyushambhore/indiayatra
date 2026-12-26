import type { RefObject } from 'react'
import type { DelhiRideEngine } from '../engine/DelhiRideEngine'

export function TouchControls({ engineRef }: { engineRef: RefObject<DelhiRideEngine | null> }) {
  const holdProps = (key: string) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId)
      engineRef.current?.setVirtualKey(key, true)
    },
    onLostPointerCapture: () => engineRef.current?.setVirtualKey(key, false),
  })

  return (
    <div id="touch">
      <div id="touchLeft">
        <button {...holdProps('a')}>‹</button>
        <button {...holdProps('d')}>›</button>
      </div>
      <div id="touchMid">
        <button id="tHorn" title="Horn" onClick={() => engineRef.current?.honk()}>
          📣
        </button>
        <button id="tWalk" title="Walk / Interact" onClick={() => engineRef.current?.toggleWalk()}>
          🚶
        </button>
        <button id="tCam" title="Camera" onClick={() => engineRef.current?.changeView()}>
          📷
        </button>
        <button id="tMap" title="Map" onClick={() => engineRef.current?.openPanel(true)}>
          🗺
        </button>
        <button id="tReset" title="Reset" onClick={() => engineRef.current?.resetBike()}>
          ↺
        </button>
      </div>
      <div id="touchRight">
        <button {...holdProps(' ')}>■</button>
        <button {...holdProps('s')}>↓</button>
        <button {...holdProps('w')}>↑</button>
      </div>
    </div>
  )
}
