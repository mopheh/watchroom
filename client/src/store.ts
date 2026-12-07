import { io, type Socket } from 'socket.io-client'
import { create } from 'zustand'
import * as api from './api.ts'
import type {
  ClientToServerEvents,
  Movie,
  Playback,
  PlaybackUpdate,
  ServerToClientEvents,
  User,
} from './types.ts'

type RoomSocket = Socket<ServerToClientEvents, ClientToServerEvents>

// The socket is a connection, not UI state, so it lives outside the store
let socket: RoomSocket | null = null

const roomFromUrl = () => new URLSearchParams(location.search).get('room')

type State = {
  loggedIn: boolean
  roomId: string | null
  connection: 'idle' | 'connecting' | 'joined'
  online: User[]
  movie: Movie | null
  playback: Playback | null // the room's state, as far as this tab knows
  syncId: number // bumped whenever the video must be moved to match `playback`
  clockOffset: number // server clock minus this device's clock
  error: string | null

  login: (name: string) => Promise<void>
  createRoom: (movie: Movie) => Promise<void>
  openRoom: (roomId: string) => void
  join: () => void
  leave: () => void
  sendPlayback: (update: PlaybackUpdate) => void
}

export const useStore = create<State>()((set, get) => {
  const serverNow = () => Date.now() + get().clockOffset

  const fail = (error: unknown) =>
    set({ error: error instanceof Error ? error.message : String(error) })

  const openRoom = (roomId: string) => {
    history.pushState(null, '', `?room=${encodeURIComponent(roomId)}`)
    set({ roomId, error: null })
  }

  const disconnect = () => {
    socket?.disconnect()
    socket = null
    set({ connection: 'idle', online: [], movie: null, playback: null })
  }

  return {
    loggedIn: api.getToken() !== null,
    roomId: roomFromUrl(),
    connection: 'idle',
    online: [],
    movie: null,
    playback: null,
    syncId: 0,
    clockOffset: 0,
    error: null,

    login: async (name) => {
      try {
        await api.login(name)
        set({ loggedIn: true, error: null })
      } catch (err) {
        fail(err)
      }
    },

    createRoom: async (movie) => {
      try {
        openRoom(await api.createRoom(movie))
      } catch (err) {
        set({ loggedIn: api.getToken() !== null })
        fail(err)
      }
    },

    openRoom,

    join: () => {
      const { roomId } = get()
      if (!roomId || socket) return

      set({ connection: 'connecting', error: null })
      const s: RoomSocket = io({ auth: { token: api.getToken() } })
      socket = s

      // Fires on the first connect and on every reconnect. The server forgets
      // a socket's room when it drops, so we join again each time.
      s.on('connect', () => {
        s.emit('room:join', roomId, (reply) => {
          if (socket !== s) return
          if (!reply.ok) {
            disconnect()
            fail(reply.error)
            return
          }

          const { room, online } = reply
          const { playback, syncId } = get()
          set({
            connection: 'joined',
            online,
            movie: { movie_source: room.movie_source, movie_id: room.movie_id },
            error: null,
            clockOffset: reply.serverNow - Date.now(),
          })

          // A newer broadcast may have arrived before this reply
          if (!playback || room.version >= playback.version) {
            set({ playback: room, syncId: syncId + 1 })
          }
        })
      })

      s.on('disconnect', () => {
        if (socket === s) set({ connection: 'connecting' })
      })

      s.on('connect_error', (err) => {
        if (err.message !== 'Missing or invalid token') return // it retries by itself
        api.clearToken()
        disconnect()
        set({ loggedIn: false })
        fail('Your session expired. Log in again.')
      })

      s.on('playback:state', (next) => {
        const { playback, syncId } = get()
        // Ignore anything older than what we already have
        if (playback && next.version <= playback.version) return
        set({ playback: next, syncId: syncId + 1 })
      })

      s.on('member:online', (user) => {
        set({ online: [...get().online.filter((u) => u.id !== user.id), user] })
      })
      s.on('member:offline', (user) => {
        set({ online: get().online.filter((u) => u.id !== user.id) })
      })
    },

    leave: () => {
      disconnect()
      history.pushState(null, '', location.pathname)
      set({ roomId: null, error: null })
    },

    sendPlayback: (update) => {
      const before = get().playback
      if (!socket?.connected || get().connection !== 'joined' || !before) return

      // Assume it worked, so the video events that follow compare against it
      const sent = { ...update, updated_at: serverNow() }
      set({ playback: { ...sent, version: before.version } })

      socket.emit('playback:update', update, (reply) => {
        if (!reply.ok) {
          fail(reply.error)
          return
        }
        const { playback, syncId } = get()
        if (!reply.changed || !playback || reply.version <= playback.version) return

        // If someone else's change arrived while ours was in flight, the video is
        // showing theirs. The server applied ours after it, so move back to ours.
        const overtaken = playback.version !== before.version
        set({
          playback: { ...sent, version: reply.version },
          syncId: overtaken ? syncId + 1 : syncId,
        })
      })
    },
  }
})
