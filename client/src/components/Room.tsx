import { useState } from 'react'
import { useStore } from '../store.ts'
import { CallPanel } from './CallPanel.tsx'
import { CommentForm } from './CommentForm.tsx'
import { Danmaku } from './Danmaku.tsx'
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
        className="input"
        aria-label="Invite link"
        readOnly
        value={location.href}
        onFocus={(e) => e.target.select()}
      />
    )
  }

  return (
    <button className="btn btn-secondary btn-block" onClick={copy}>
      <i className={result === 'copied' ? 'ph ph-check' : 'ph ph-copy'} aria-hidden="true" />
      {result === 'copied' ? 'Link copied' : 'Copy invite link'}
    </button>
  )
}

export function Room() {
  const connection = useStore((s) => s.connection)
  const online = useStore((s) => s.online)
  const movie = useStore((s) => s.movie)
  const join = useStore((s) => s.join)

  return (
    <div className="watch">
      <section className="stage">
        {/* A click is also what lets the browser start playback later */}
        {!movie ? (
          <div className="screen">
            <div className="join-gate">
              <i className="ph ph-popcorn" aria-hidden="true" />
              <p>Ready when you are</p>
              <button className="btn btn-primary join-button" onClick={join} disabled={connection !== 'idle'}>
                {connection === 'idle' ? 'Tap to join' : 'Joining…'}
              </button>
            </div>
          </div>
        ) : movie.movie_source === 'youtube' ? (
          <YouTubePlayer videoId={movie.movie_id}>
            <Danmaku />
          </YouTubePlayer>
        ) : (
          <FilePlayer>
            <Danmaku />
          </FilePlayer>
        )}

        {movie && <CommentForm />}
      </section>

      <aside className="side">
        <h2 className="side-title">In the room</h2>
        {movie ? (
          <>
            <CallPanel />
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
          </>
        ) : (
          <p className="muted">Join to see who's here.</p>
        )}
        <InviteButton />
      </aside>
    </div>
  )
}
