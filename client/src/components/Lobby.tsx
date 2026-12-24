import { useState, type FormEvent } from 'react'
import { useStore } from '../store.ts'
import { parseYouTubeId } from '../youtube.ts'

export function Login() {
  const login = useStore((s) => s.login)
  const invited = useStore((s) => s.roomId !== null)
  const [name, setName] = useState('')

  const submit = (e: FormEvent) => {
    e.preventDefault()
    login(name)
  }

  return (
    <section className="hero">
      <span className="card-kicker">{invited ? 'Invitation' : 'Movie night'}</span>
      <h1>{invited ? "You're invited" : 'Watch together, in sync'}</h1>
      <p className="muted">
        {invited
          ? 'Pick a name so the others know who joined.'
          : 'Play, pause and skip as one, wherever everyone is.'}
      </p>
      <form className="panel" onSubmit={submit}>
        <div className="field">
          <label htmlFor="name">Your name</label>
          <div className="row">
            <input
              id="name"
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Ada"
              maxLength={40}
              autoComplete="nickname"
              required
            />
            <button className="btn btn-primary">Continue</button>
          </div>
        </div>
      </form>
    </section>
  )
}

// Takes a full invite link or just the room ID
const parseRoomId = (input: string) => {
  const text = input.trim()
  try {
    return new URL(text).searchParams.get('room')
  } catch {
    return text || null
  }
}

export function Lobby() {
  const createRoom = useStore((s) => s.createRoom)
  const openRoom = useStore((s) => s.openRoom)
  const [link, setLink] = useState('')
  const [invite, setInvite] = useState('')
  const [linkError, setLinkError] = useState(false)
  const [busy, setBusy] = useState(false)

  const create = async (movie_source: 'youtube' | 'upload', movie_id: string) => {
    setBusy(true)
    await createRoom({ movie_source, movie_id })
    setBusy(false)
  }

  const submitLink = (e: FormEvent) => {
    e.preventDefault()
    const id = parseYouTubeId(link)
    setLinkError(!id)
    if (id) create('youtube', id)
  }

  const submitInvite = (e: FormEvent) => {
    e.preventDefault()
    const roomId = parseRoomId(invite)
    if (roomId) openRoom(roomId)
  }

  return (
    <section className="hero">
      <span className="card-kicker">Movie night</span>
      <h1>What are we watching?</h1>

      <form className="panel" onSubmit={submitLink}>
        <div className="field">
          <label htmlFor="link">YouTube link</label>
          <div className="row">
            <input
              id="link"
              className="input"
              value={link}
              onChange={(e) => {
                setLink(e.target.value)
                setLinkError(false)
              }}
              placeholder="https://www.youtube.com/watch?v=…"
              aria-invalid={linkError}
              aria-describedby={linkError ? 'link-error' : undefined}
              required
            />
            <button className="btn btn-primary" disabled={busy}>
              <i className="ph ph-popcorn" aria-hidden="true" />
              Create room
            </button>
          </div>
        </div>
        {linkError && (
          <p id="link-error" className="field-error">
            That doesn't look like a YouTube video link.
          </p>
        )}
        {/* Both users pick the same local file, so the movie ID is a placeholder */}
        <button
          type="button"
          className="btn btn-ghost link-button"
          disabled={busy}
          onClick={() => create('upload', 'local-file')}
        >
          <i className="ph ph-film-strip" aria-hidden="true" />
          Or watch a file from your device
        </button>
      </form>

      <form className="panel" onSubmit={submitInvite}>
        <div className="field">
          <label htmlFor="invite">Have an invite?</label>
          <div className="row">
            <input
              id="invite"
              className="input"
              value={invite}
              onChange={(e) => setInvite(e.target.value)}
              placeholder="Paste the invite link or room ID"
              required
            />
            <button className="btn btn-secondary">Join room</button>
          </div>
        </div>
      </form>
    </section>
  )
}
