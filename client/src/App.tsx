import { useEffect } from 'react'
import { Lobby, Login } from './components/Lobby.tsx'
import { Room } from './components/Room.tsx'
import { useStore } from './store.ts'

function App() {
  const loggedIn = useStore((s) => s.loggedIn)
  const roomId = useStore((s) => s.roomId)
  const error = useStore((s) => s.error)

  // The browser's back button changes the URL, so leave the room to match it
  useEffect(() => {
    const onBack = () => location.reload()
    window.addEventListener('popstate', onBack)
    return () => window.removeEventListener('popstate', onBack)
  }, [])

  return (
    <>
      <header className="topbar">
        <span className="brand">▶ Watch together</span>
      </header>
      <main>
        {error && (
          <div className="notice notice-error" role="alert">
            <span>{error}</span>
            <button className="link" onClick={() => useStore.setState({ error: null })}>
              Dismiss
            </button>
          </div>
        )}
        {!loggedIn ? <Login /> : roomId ? <Room /> : <Lobby />}
      </main>
    </>
  )
}

export default App
