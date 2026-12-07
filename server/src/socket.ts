import type { Server as HttpServer } from 'node:http'
import { Server } from 'socket.io'
import { verifyToken, type User } from './auth.js'
import { addMember, applyPlayback, getRoom } from './rooms.js'
import type { RoomState } from './types.js'

type JoinReply =
    | { ok: true; room: RoomState; online: User[]; serverNow: number }
    | { ok: false; error: string }

type PlaybackUpdate = Pick<RoomState, 'status' | 'position'>

type PlaybackState = Pick<RoomState, 'status' | 'position' | 'updated_at' | 'version'>

type PlaybackReply =
    | { ok: true; changed: boolean; version: number }
    | { ok: false; error: string }

type ClientToServerEvents = {
    'room:join': (roomId: string, reply: (result: JoinReply) => void) => void
    'playback:update': (update: PlaybackUpdate, reply: (result: PlaybackReply) => void) => void
}

type ServerToClientEvents = {
    'playback:state': (state: PlaybackState) => void
    'member:online': (user: User) => void
    'member:offline': (user: User) => void
}

type SocketData = {
    user: User
    roomId?: string
}

// Socket.IO channels: one for everyone in a room, one per user in that room
const roomChannel = (roomId: string) => `room:${roomId}`
const userChannel = (roomId: string, userId: string) => `room:${roomId}:user:${userId}`

export function attachSockets(httpServer: HttpServer) {
    const io = new Server<ClientToServerEvents, ServerToClientEvents, {}, SocketData>(httpServer)

    // How many tabs this user has in the room.
    // Only counts this server; revisit when adding the Redis adapter.
    const tabCount = (roomId: string, userId: string) =>
        io.sockets.adapter.rooms.get(userChannel(roomId, userId))?.size ?? 0

    // Runs once per connection, before any events
    io.use((socket, next) => {
        const { token } = socket.handshake.auth
        const user = typeof token === 'string' ? verifyToken(token) : null

        if (!user) {
            next(new Error('Missing or invalid token'))
            return
        }

        socket.data.user = user
        next()
    })

    io.on('connection', (socket) => {
        const { user } = socket.data

        socket.on('room:join', async (roomId, reply) => {
            // Clients can send anything, whatever the types say
            if (typeof reply !== 'function') return
            if (typeof roomId !== 'string') {
                reply({ ok: false, error: 'roomId must be a string' })
                return
            }

            try {
                const room = await getRoom(roomId)
                if (!room) {
                    reply({ ok: false, error: 'Room not found' })
                    return
                }

                await addMember(roomId, user.id)

                // The tab may have closed while we were waiting on Redis
                if (socket.disconnected) return

                if (socket.data.roomId && socket.data.roomId !== roomId) {
                    reply({ ok: false, error: 'This connection is already in another room' })
                    return
                }

                // No await between counting and joining, so two tabs can't both be "first"
                const isFirstTab = tabCount(roomId, user.id) === 0
                socket.data.roomId = roomId
                socket.join([roomChannel(roomId), userChannel(roomId, user.id)])

                if (isFirstTab) {
                    socket.to(roomChannel(roomId)).emit('member:online', user)
                }

                // Read again now that we're in the channel: an update made between the
                // first read and the join would otherwise never reach this socket
                const latest = await getRoom(roomId)
                if (!latest) {
                    reply({ ok: false, error: 'Room not found' })
                    return
                }

                // One entry per user, not per tab
                const sockets = await io.in(roomChannel(roomId)).fetchSockets()
                const online = new Map(sockets.map((s) => [s.data.user.id, s.data.user]))

                reply({ ok: true, room: latest, online: [...online.values()], serverNow: Date.now() })
            } catch (err) {
                console.error('room:join failed:', err)
                reply({ ok: false, error: 'Could not join the room' })
            }
        })

        socket.on('playback:update', async (update, reply) => {
            if (typeof reply !== 'function') return

            // The room comes from the server's record, never from the message
            const { roomId } = socket.data
            if (!roomId) {
                reply({ ok: false, error: 'Join a room first' })
                return
            }

            const { status, position } = update ?? {}
            if (status !== 'playing' && status !== 'paused') {
                reply({ ok: false, error: 'status must be playing or paused' })
                return
            }
            if (typeof position !== 'number' || !Number.isFinite(position) || position < 0) {
                reply({ ok: false, error: 'position must be a number, 0 or more' })
                return
            }

            try {
                const result = await applyPlayback(roomId, status, position)
                if (!result) {
                    reply({ ok: false, error: 'Room not found' })
                    return
                }

                const { changed, version, updated_at } = result
                if (changed) {
                    // Everyone except this socket, including the sender's other tabs
                    socket
                        .to(roomChannel(roomId))
                        .emit('playback:state', { status, position, updated_at, version })
                }

                reply({ ok: true, changed, version })
            } catch (err) {
                console.error('playback:update failed:', err)
                reply({ ok: false, error: 'Could not update playback' })
            }
        })

        // By now Socket.IO has removed this socket from its channels
        socket.on('disconnect', () => {
            const { roomId } = socket.data

            // Membership stays in Redis so they can reconnect; only presence changes
            if (roomId && tabCount(roomId, user.id) === 0) {
                io.to(roomChannel(roomId)).emit('member:offline', user)
            }
        })
    })

    return io
}
