import { useEffect } from 'react'
import { Header } from './components/Header.tsx'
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

  const inRoom = loggedIn && roomId

  return (
    <>
      <Header />
      <main className={inRoom ? 'main-wide' : undefined}>
        {error && (
          <div className="notice notice-error" role="alert">
            <span>{error}</span>
            <button className="btn btn-ghost" onClick={() => useStore.setState({ error: null })}>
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
