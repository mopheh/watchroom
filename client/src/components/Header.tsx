import { useEffect, useState } from 'react'
import { useStore } from '../store.ts'

function SettingsDialog({ onClose }: { onClose: () => void }) {
  const showComments = useStore((s) => s.showComments)
  const speed = useStore((s) => s.commentSpeed)
  const setShowComments = useStore((s) => s.setShowComments)
  const setSpeed = useStore((s) => s.setCommentSpeed)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="dialog-title" id="settings-title">
          Watch settings
        </div>

        <fieldset className="setting">
          <legend>Live comments on screen</legend>
          <div className="seg">
            <label className="seg-opt">
              <input type="radio" name="cm" checked={showComments} onChange={() => setShowComments(true)} />
              Show
            </label>
            <label className="seg-opt">
              <input type="radio" name="cm" checked={!showComments} onChange={() => setShowComments(false)} />
              Hide
            </label>
          </div>
        </fieldset>

        <fieldset className="setting">
          <legend>Comment speed</legend>
          <div className="seg">
            {(['slow', 'normal', 'fast'] as const).map((option) => (
              <label className="seg-opt" key={option}>
                <input type="radio" name="sp" checked={speed === option} onChange={() => setSpeed(option)} />
                {option[0]!.toUpperCase() + option.slice(1)}
              </label>
            ))}
          </div>
        </fieldset>

        <div className="dialog-actions">
          <button className="btn btn-primary" onClick={onClose} autoFocus>
            Done
          </button>
        </div>
      </div>
    </div>
  )
}

export function Header() {
  // Leaving and settings only make sense once someone is logged in and in a room
  const roomId = useStore((s) => (s.loggedIn ? s.roomId : null))
  const movie = useStore((s) => s.movie)
  const connection = useStore((s) => s.connection)
  const status = useStore((s) => s.playback?.status)
  const leave = useStore((s) => s.leave)
  const [settingsOpen, setSettingsOpen] = useState(false)

  return (
    <header className="topbar">
      <div className="brand">
        <i className="ph ph-film-reel" aria-hidden="true" />
        <span>Reel for Two</span>
      </div>

      {roomId && (
        <div className="topbar-actions">
          {movie && (
            <>
              <span className="tag tag-accent sync-tag" role="status">
                <i className={`ph-fill ph-circle ${connection === 'joined' ? '' : 'sync-wait'}`} aria-hidden="true" />
                {connection !== 'joined' ? 'Reconnecting…' : status === 'playing' ? 'In sync' : 'Paused for everyone'}
              </span>
              <button
                className="btn btn-ghost btn-icon"
                title="Settings"
                aria-label="Settings"
                onClick={() => setSettingsOpen(true)}
              >
                <i className="ph ph-gear-six" aria-hidden="true" />
              </button>
            </>
          )}
          <button className="btn btn-secondary" onClick={leave}>
            <i className="ph ph-flag-checkered" aria-hidden="true" />
            Leave
          </button>
        </div>
      )}

      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
    </header>
  )
}
