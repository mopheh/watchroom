import { useState } from 'react'
import { useStore } from '../store.ts'
import { FilePlayer } from './FilePlayer.tsx'
import { YouTubePlayer } from './YouTubePlayer.tsx'

function InviteButton() {
  const [result, setResult] = useState<'idle' | 'copied' | 'failed'>('idle')

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(location.href)
      setResult('copied')
      setTimeout(() => setResult('idle'), 2000)
    } catch {
      // Clipboard access needs https or localhost
      setResult('failed')
    }
  }

  if (result === 'failed') {
    return (
      <input
        aria-label="Invite link"
        readOnly
        value={location.href}
        onFocus={(e) => e.target.select()}
      />
    )
  }

  return (
    <button className="primary" onClick={copy}>
      {result === 'copied' ? 'Link copied' : 'Copy invite link'}
    </button>
  )
}

export function Room() {
  const connection = useStore((s) => s.connection)
  const online = useStore((s) => s.online)
  const movie = useStore((s) => s.movie)
  const status = useStore((s) => s.playback?.status)
  const join = useStore((s) => s.join)
  const leave = useStore((s) => s.leave)

  return (
    <div className="room">
      <section className="stage">
        {/* A click is also what lets the browser start playback later */}
        {!movie ? (
          <div className="screen">
            <button className="primary big" onClick={join} disabled={connection !== 'idle'}>
              {connection === 'idle' ? 'Tap to join' : 'Joining…'}
            </button>
          </div>
        ) : movie.movie_source === 'youtube' ? (
          <YouTubePlayer videoId={movie.movie_id} />
        ) : (
          <FilePlayer />
        )}

        {movie && (
          <p className="status" role="status">
            <span className={`dot ${connection === 'joined' ? 'dot-on' : 'dot-wait'}`} />
            {connection !== 'joined'
              ? 'Reconnecting…'
              : status === 'playing'
                ? 'Playing in sync'
                : 'Paused for everyone'}
          </p>
        )}
      </section>

      <aside className="card side">
        <h2>Watching now {movie && <span className="muted">{online.length}</span>}</h2>
        {movie ? (
          <ul className="people">
            {online.map((user) => (
              <li key={user.id}>
                <span className="avatar" aria-hidden="true">
                  {user.name.slice(0, 1).toUpperCase()}
                </span>
                {user.name}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">Join to see who's here.</p>
        )}
        <InviteButton />
        <button onClick={leave}>Leave room</button>
      </aside>
    </div>
  )
}
