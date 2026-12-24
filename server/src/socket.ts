import { randomUUID } from 'node:crypto'
import type { Server as HttpServer } from 'node:http'
import { Server } from 'socket.io'
import { verifyToken, type User } from './auth.js'
import {
    addComment,
    addMember,
    applyPlayback,
    currentPosition,
    getComments,
    getRoom,
} from './rooms.js'
import type { Comment, RoomState } from './types.js'

type JoinReply =
    | { ok: true; room: RoomState; online: User[]; comments: Comment[]; serverNow: number }
    | { ok: false; error: string }

type PlaybackUpdate = Pick<RoomState, 'status' | 'position'>

type PlaybackState = Pick<RoomState, 'status' | 'position' | 'updated_at' | 'version'>

type PlaybackReply =
    | { ok: true; changed: boolean; version: number }
    | { ok: false; error: string }

type CommentReply = { ok: true } | { ok: false; error: string }

const MAX_COMMENT_LENGTH = 500

// A call is a mesh: everyone connects to everyone, so it stays small
const MAX_CALL_SIZE = 6
const MAX_SDP_LENGTH = 20_000
const MAX_CANDIDATE_LENGTH = 2_000

// What peers send each other to set up a connection: either a session description
// (an offer or an answer) or an ICE candidate (one possible network route).
type CallSignal = {
    description?: { type: 'offer' | 'answer'; sdp: string }
    candidate?: {
        candidate: string
        sdpMid?: string | null | undefined
        sdpMLineIndex?: number | null | undefined
    }
}

type CallJoinReply =
    | { ok: true; peers: { id: string; user: User }[] }
    | { ok: false; error: string }

// The server relays these without understanding them, so it checks the shape and size
// and passes on only the fields it knows. Returns null if it isn't a valid signal.
function cleanSignal(data: unknown): CallSignal | null {
    if (typeof data !== 'object' || data === null) return null
    const { description, candidate } = data as { description?: unknown; candidate?: unknown }
    const signal: CallSignal = {}

    if (description !== undefined) {
        const d = description as { type?: unknown; sdp?: unknown } | null
        if (!d || (d.type !== 'offer' && d.type !== 'answer')) return null
        if (typeof d.sdp !== 'string' || d.sdp.length > MAX_SDP_LENGTH) return null
        signal.description = { type: d.type, sdp: d.sdp }
    }

    if (candidate !== undefined) {
        const c = candidate as { candidate?: unknown; sdpMid?: unknown; sdpMLineIndex?: unknown } | null
        if (!c || typeof c.candidate !== 'string' || c.candidate.length > MAX_CANDIDATE_LENGTH) return null
        if (c.sdpMid != null && typeof c.sdpMid !== 'string') return null
        if (c.sdpMLineIndex != null && typeof c.sdpMLineIndex !== 'number') return null
        signal.candidate = { candidate: c.candidate, sdpMid: c.sdpMid, sdpMLineIndex: c.sdpMLineIndex }
    }

    return signal.description || signal.candidate ? signal : null
}

type ClientToServerEvents = {
    'room:join': (roomId: string, reply: (result: JoinReply) => void) => void
    'playback:update': (update: PlaybackUpdate, reply: (result: PlaybackReply) => void) => void
    'comment:send': (text: string, reply: (result: CommentReply) => void) => void
    'call:join': (reply: (result: CallJoinReply) => void) => void
    'call:leave': () => void
    'call:signal': (to: string, data: CallSignal) => void
}

type ServerToClientEvents = {
    'playback:state': (state: PlaybackState) => void
    'member:online': (user: User) => void
    'member:offline': (user: User) => void
    'comment:new': (comment: Comment) => void
    'call:signal': (from: string, user: User, data: CallSignal) => void
    'call:peer-left': (peerId: string) => void
}

type SocketData = {
    user: User
    roomId?: string
    inCall?: boolean
}

// Socket.IO channels: one for everyone in a room, one per user in that room
const roomChannel = (roomId: string) => `room:${roomId}`
const userChannel = (roomId: string, userId: string) => `room:${roomId}:user:${userId}`
// Everyone in the room's call. A call peer is a socket, not a user, so two tabs are two peers.
const callChannel = (roomId: string) => `room:${roomId}:call`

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
                // first read and the join would otherwise never reach this socket.
                // The same goes for comments; the client drops any it receives twice.
                const [latest, comments] = await Promise.all([getRoom(roomId), getComments(roomId)])
                if (!latest) {
                    reply({ ok: false, error: 'Room not found' })
                    return
                }

                // One entry per user, not per tab
                const sockets = await io.in(roomChannel(roomId)).fetchSockets()
                const online = new Map(sockets.map((s) => [s.data.user.id, s.data.user]))

                reply({ ok: true, room: latest, online: [...online.values()], comments, serverNow: Date.now() })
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

        socket.on('comment:send', async (text, reply) => {
            if (typeof reply !== 'function') return

            // Room and author come from the server's records, never from the message
            const { roomId } = socket.data
            if (!roomId) {
                reply({ ok: false, error: 'Join a room first' })
                return
            }

            const trimmed = typeof text === 'string' ? text.trim() : ''
            if (trimmed === '' || trimmed.length > MAX_COMMENT_LENGTH) {
                reply({ ok: false, error: `comment must be 1 to ${MAX_COMMENT_LENGTH} characters` })
                return
            }

            try {
                // The timestamp is where the room is now, on the server's clock
                const room = await getRoom(roomId)
                if (!room) {
                    reply({ ok: false, error: 'Room not found' })
                    return
                }

                const at = Date.now()
                const position = Math.floor(currentPosition(room, at) * 10) / 10
                const comment: Comment = { id: randomUUID(), user, text: trimmed, position, at }
                if (!(await addComment(roomId, comment))) {
                    reply({ ok: false, error: 'Room not found' })
                    return
                }

                // Everyone including the sender: the saved copy is the only copy shown
                io.to(roomChannel(roomId)).emit('comment:new', comment)
                reply({ ok: true })
            } catch (err) {
                console.error('comment:send failed:', err)
                reply({ ok: false, error: 'Could not send the comment' })
            }
        })

        // Call membership lives only in Socket.IO channels, not in Redis: a call ends
        // when its sockets do. These reads only see this server; revisit with the adapter.
        const leaveCall = () => {
            const { roomId, inCall } = socket.data
            if (!roomId || !inCall) return

            socket.data.inCall = false
            socket.leave(callChannel(roomId))
            socket.to(callChannel(roomId)).emit('call:peer-left', socket.id)
        }

        socket.on('call:join', (reply) => {
            if (typeof reply !== 'function') return

            const { roomId, inCall } = socket.data
            if (!roomId) {
                reply({ ok: false, error: 'Join a room first' })
                return
            }
            if (inCall) {
                reply({ ok: false, error: 'Already in the call' })
                return
            }

            // Nothing here awaits, so the size check and the join can't be interleaved
            const channel = callChannel(roomId)
            const members = [...(io.sockets.adapter.rooms.get(channel) ?? [])]
            if (members.length >= MAX_CALL_SIZE) {
                reply({ ok: false, error: 'The call is full' })
                return
            }

            const peers = members.flatMap((id) => {
                const peer = io.sockets.sockets.get(id)
                return peer ? [{ id, user: peer.data.user }] : []
            })

            socket.data.inCall = true
            socket.join(channel)
            reply({ ok: true, peers })
        })

        socket.on('call:leave', leaveCall)

        // Relay one peer's setup message to another, and only within the same call
        socket.on('call:signal', (to, data) => {
            const { roomId, inCall } = socket.data
            if (!roomId || !inCall || typeof to !== 'string' || to === socket.id) return
            if (!io.sockets.adapter.rooms.get(callChannel(roomId))?.has(to)) return

            const signal = cleanSignal(data)
            if (!signal) return

            io.to(to).emit('call:signal', socket.id, user, signal)
        })

        // By now Socket.IO has removed this socket from its channels
        socket.on('disconnect', () => {
            const { roomId } = socket.data

            if (roomId && socket.data.inCall) {
                io.to(callChannel(roomId)).emit('call:peer-left', socket.id)
            }

            // Membership stays in Redis so they can reconnect; only presence changes
            if (roomId && tabCount(roomId, user.id) === 0) {
                io.to(roomChannel(roomId)).emit('member:offline', user)
            }
        })
    })

    return io
}
