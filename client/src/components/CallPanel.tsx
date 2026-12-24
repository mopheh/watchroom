import { useEffect, useRef } from 'react'
import { useStore } from '../store.ts'

type TileProps = {
  stream: MediaStream | null
  name: string
  self?: boolean
  // Only our own tile has controls
  micOn?: boolean
  camOn?: boolean
  onMic?: () => void
  onCam?: () => void
}

function Tile({ stream, name, self, micOn, camOn, onMic, onCam }: TileProps) {
  const ref = useRef<HTMLVideoElement>(null)

  // srcObject can't be set from JSX, so it's set here whenever the stream changes
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream
  }, [stream])

  const showAvatar = !stream || (self && camOn === false)

  return (
    <figure className="tile">
      {/* Muted for our own tile, or we'd hear ourselves */}
      <video ref={ref} autoPlay playsInline muted={self} className={self ? 'mirror' : undefined} />
      {showAvatar && (
        <div className="tile-avatar">
          <span className="avatar">{name.slice(0, 1).toUpperCase()}</span>
        </div>
      )}
      <figcaption>
        <span className="tile-name">{self ? 'You' : name}</span>
        {self && (
          <>
            <button
              className="btn btn-ghost btn-icon tile-btn"
              onClick={onMic}
              title={micOn ? 'Mute' : 'Unmute'}
              aria-label={micOn ? 'Mute' : 'Unmute'}
              aria-pressed={!micOn}
            >
              <i className={micOn ? 'ph ph-microphone' : 'ph ph-microphone-slash'} aria-hidden="true" />
            </button>
            <button
              className="btn btn-ghost btn-icon tile-btn"
              onClick={onCam}
              title={camOn ? 'Turn camera off' : 'Turn camera on'}
              aria-label={camOn ? 'Turn camera off' : 'Turn camera on'}
              aria-pressed={!camOn}
            >
              <i className={camOn ? 'ph ph-video-camera' : 'ph ph-video-camera-slash'} aria-hidden="true" />
            </button>
          </>
        )}
      </figcaption>
    </figure>
  )
}

export function CallPanel() {
  const call = useStore((s) => s.call)
  const connection = useStore((s) => s.connection)
  const localStream = useStore((s) => s.localStream)
  const peers = useStore((s) => s.peers)
  const micOn = useStore((s) => s.micOn)
  const camOn = useStore((s) => s.camOn)
  const startCall = useStore((s) => s.startCall)
  const stopCall = useStore((s) => s.stopCall)
  const toggleMic = useStore((s) => s.toggleMic)
  const toggleCam = useStore((s) => s.toggleCam)

  if (call !== 'on') {
    return (
      <button
        className="btn btn-primary btn-block"
        onClick={startCall}
        disabled={call === 'starting' || connection !== 'joined'}
      >
        <i className={call === 'starting' ? 'ph ph-circle-notch spin' : 'ph ph-video-camera'} aria-hidden="true" />
        {call === 'starting' ? 'Starting camera…' : 'Join video chat'}
      </button>
    )
  }

  return (
    <>
      <div className="tiles">
        <Tile
          stream={localStream}
          name="You"
          self
          micOn={micOn}
          camOn={camOn}
          onMic={toggleMic}
          onCam={toggleCam}
        />
        {peers.map((p) => (
          <Tile key={p.id} stream={p.stream} name={p.user.name} />
        ))}
      </div>
      <button className="btn btn-secondary btn-block" onClick={stopCall}>
        Leave video chat
      </button>
    </>
  )
}
