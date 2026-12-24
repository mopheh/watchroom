import { useRef, useState } from 'react'
import { useStore } from '../store.ts'
import { useFullscreen } from '../useFullscreen.ts'
import { useMedia } from '../useMedia.ts'
import { CallPanel } from './CallPanel.tsx'
import { CommentForm } from './CommentForm.tsx'
import { FilePlayer } from './FilePlayer.tsx'
import { useLiveFeed } from '../useLiveFeed.ts'
import { Feed } from './LiveComments.tsx'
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
  const call = useStore((s) => s.call)
  const showComments = useStore((s) => s.showComments)
  const join = useStore((s) => s.join)
  const startCall = useStore((s) => s.startCall)
  const setShowComments = useStore((s) => s.setShowComments)

  // Fullscreen is for this whole container, so the call and comments come along
  const watchRef = useRef<HTMLDivElement>(null)
  const { full, toggle } = useFullscreen(watchRef)
  const compact = useMedia('(max-width: 900px)')
  const portrait = useMedia('(orientation: portrait)')

  // Stacked: picture on top, call strip and chat below. Otherwise side by side, with
  // the comments floating over the picture.
  const stack = full ? portrait : compact
  const items = useLiveFeed()

  const classes = ['watch', full && 'full', stack && 'stack', full && call !== 'on' && 'no-rail']
    .filter(Boolean)
    .join(' ')

  // Drawn over the picture
  const overlay = (
    <>
      {!stack && <Feed items={items} mode="picture" />}
      <div className="screen-tools">
        {!stack && (
          <button
            className="tool"
            onClick={() => setShowComments(!showComments)}
            aria-pressed={!showComments}
            title={showComments ? 'Hide comments on screen' : 'Show comments on screen'}
            aria-label={showComments ? 'Hide comments on screen' : 'Show comments on screen'}
          >
            <i className={showComments ? 'ph ph-chat-circle-text' : 'ph ph-chat-slash'} aria-hidden="true" />
          </button>
        )}
        {full && call !== 'on' && (
          <button
            className="tool"
            onClick={startCall}
            disabled={call === 'starting' || connection !== 'joined'}
            title="Join video chat"
            aria-label="Join video chat"
          >
            <i className="ph ph-video-camera" aria-hidden="true" />
          </button>
        )}
        <button
          className="tool"
          onClick={toggle}
          title={full ? 'Exit full screen' : 'Full screen'}
          aria-label={full ? 'Exit full screen' : 'Full screen'}
        >
          <i className={full ? 'ph ph-arrows-in-simple' : 'ph ph-arrows-out-simple'} aria-hidden="true" />
        </button>
      </div>
    </>
  )

  return (
    <div className={classes} ref={watchRef}>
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
          <YouTubePlayer videoId={movie.movie_id}>{overlay}</YouTubePlayer>
        ) : (
          <FilePlayer>{overlay}</FilePlayer>
        )}

        {movie && stack && <Feed items={items} mode="panel" />}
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
        <div className="invite">
          <InviteButton />
        </div>
      </aside>
    </div>
  )
}
