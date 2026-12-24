import { io, type Socket } from 'socket.io-client'
import { create } from 'zustand'
import * as api from './api.ts'
import { startCall as connectCall, type Call, type CallPeer } from './call.ts'
import type {
  ClientToServerEvents,
  Comment,
  Movie,
  Playback,
  PlaybackUpdate,
  ServerToClientEvents,
  User,
} from './types.ts'

type RoomSocket = Socket<ServerToClientEvents, ClientToServerEvents>

// The socket is a connection, not UI state, so it lives outside the store
let socket: RoomSocket | null = null
let activeCall: Call | null = null

// Keep in step with MAX_COMMENTS on the server
const MAX_COMMENTS = 200

// Adds comments we don't have yet. The same comment can arrive twice (once in the
// join reply, once as a broadcast), so ids decide, and `at` keeps the order.
const mergeComments = (have: Comment[], incoming: Comment[]): Comment[] => {
  const ids = new Set(have.map((c) => c.id))
  const fresh = incoming.filter((c) => !ids.has(c.id))
  if (fresh.length === 0) return have
  return [...have, ...fresh].sort((a, b) => a.at - b.at).slice(-MAX_COMMENTS)
}

const roomFromUrl = () => new URLSearchParams(location.search).get('room')

type State = {
  loggedIn: boolean
  roomId: string | null
  connection: 'idle' | 'connecting' | 'joined'
  online: User[]
  comments: Comment[]
  call: 'off' | 'starting' | 'on'
  localStream: MediaStream | null
  peers: CallPeer[]
  micOn: boolean
  camOn: boolean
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
  showComments: boolean
  commentSpeed: 'slow' | 'normal' | 'fast'
  setShowComments: (show: boolean) => void
  setCommentSpeed: (speed: 'slow' | 'normal' | 'fast') => void
  sendPlayback: (update: PlaybackUpdate) => void
  sendComment: (text: string) => Promise<boolean>
  seekTo: (position: number) => void
  startCall: () => Promise<void>
  stopCall: () => void
  toggleMic: () => void
  toggleCam: () => void
}

export const useStore = create<State>()((set, get) => {
  const serverNow = () => Date.now() + get().clockOffset

  const fail = (error: unknown) =>
    set({ error: error instanceof Error ? error.message : String(error) })

  const openRoom = (roomId: string) => {
    history.pushState(null, '', `?room=${encodeURIComponent(roomId)}`)
    set({ roomId, error: null })
  }

  // Ends our side of the call: camera off, connections closed
  const endCall = () => {
    activeCall?.stop()
    activeCall = null
    set({ call: 'off', localStream: null, peers: [], micOn: true, camOn: true })
  }

  const disconnect = () => {
    endCall()
    socket?.disconnect()
    socket = null
    set({ connection: 'idle', online: [], comments: [], movie: null, playback: null })
  }

  return {
    loggedIn: api.getToken() !== null,
    roomId: roomFromUrl(),
    connection: 'idle',
    online: [],
    comments: [],
    call: 'off',
    localStream: null,
    peers: [],
    micOn: true,
    camOn: true,
    movie: null,
    playback: null,
    syncId: 0,
    clockOffset: 0,
    error: null,
    showComments: true,
    commentSpeed: 'normal',
    setShowComments: (showComments) => set({ showComments }),
    setCommentSpeed: (commentSpeed) => set({ commentSpeed }),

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

          const { room, online, comments } = reply
          const { playback, syncId } = get()
          set({
            connection: 'joined',
            online,
            comments: mergeComments(get().comments, comments),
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
        if (socket !== s) return
        set({ connection: 'connecting' })
        // Our socket id is gone, so every peer connection was addressed to a dead id
        if (activeCall) {
          endCall()
          fail('The call ended because the connection dropped. Join it again.')
        }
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

      s.on('comment:new', (comment) => {
        set({ comments: mergeComments(get().comments, [comment]) })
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

    // Moves the whole room to a position, keeping it playing or paused as it was
    seekTo: (position) => {
      const playback = get().playback
      if (!playback) return
      get().sendPlayback({ status: playback.status, position })
      // sendPlayback assumes the change worked but doesn't move our own video
      set({ syncId: get().syncId + 1 })
    },

    startCall: async () => {
      const s = socket
      if (!s || get().connection !== 'joined' || get().call !== 'off') return

      set({ call: 'starting' })
      try {
        const call = await connectCall(s, (peers) => set({ peers }))
        // We may have left the room while the browser asked for camera permission
        if (socket !== s) {
          call.stop()
          return
        }
        activeCall = call
        set({ call: 'on', localStream: call.localStream, micOn: true, camOn: true })
      } catch (err) {
        set({ call: 'off' })
        fail(err)
      }
    },

    stopCall: endCall,

    toggleMic: () => {
      const micOn = !get().micOn
      activeCall?.setEnabled('audio', micOn)
      set({ micOn })
    },

    toggleCam: () => {
      const camOn = !get().camOn
      activeCall?.setEnabled('video', camOn)
      set({ camOn })
    },

    // Resolves to true if the server accepted it. The comment itself appears
    // when the server broadcasts it back, so there's nothing to add here.
    sendComment: (text) =>
      new Promise((resolve) => {
        if (!socket?.connected || get().connection !== 'joined') {
          fail('Not connected. Try again in a moment.')
          resolve(false)
          return
        }
        socket.emit('comment:send', text, (reply) => {
          if (!reply.ok) fail(reply.error)
          resolve(reply.ok)
        })
      }),
  }
})
