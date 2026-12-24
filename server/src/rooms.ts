import { randomUUID } from 'node:crypto'
import { redis } from './redis.js'
import type { Comment, MovieSource, RoomState } from './types.js'

const ROOM_TTL_SECONDS = 60 * 60 * 6

const roomKey = (roomId: string) => `room:${roomId}`

export async function createRoom(source: MovieSource, movieId: string): Promise<string> {
    const roomId = randomUUID()
    const key = roomKey(roomId)
    const room: RoomState = {
        movie_source: source,
        movie_id: movieId,
        status: 'paused',
        position: 0,
        updated_at: Date.now(),
        version: 0,
    }

    // MULTI runs both commands together, so a room can't be saved without a TTL
    await redis.multi().hSet(key, room).expire(key, ROOM_TTL_SECONDS).exec()

    return roomId
}

const membersKey = (roomId: string) => `room:${roomId}:members`

// Records membership and refreshes the TTL on both of the room's keys
export async function addMember(roomId: string, userId: string): Promise<void> {
    await redis
        .multi()
        .sAdd(membersKey(roomId), userId)
        .expire(membersKey(roomId), ROOM_TTL_SECONDS)
        .expire(roomKey(roomId), ROOM_TTL_SECONDS)
        .exec()
}

const commentsKey = (roomId: string) => `room:${roomId}:comments`

// Only the newest comments are kept, so a busy room can't grow without limit
const MAX_COMMENTS = 200

// A script rather than MULTI, because we must check the room exists first and
// MULTI can't branch. Without the check, a comment sent just after the room
// expired would recreate a comments list with no room.
const ADD_COMMENT_SCRIPT = `
local roomKey, membersKey, commentsKey = KEYS[1], KEYS[2], KEYS[3]
local comment, max, ttl = ARGV[1], tonumber(ARGV[2]), ARGV[3]

if redis.call('EXISTS', roomKey) == 0 then return 0 end

redis.call('RPUSH', commentsKey, comment)
redis.call('LTRIM', commentsKey, -max, -1)
redis.call('EXPIRE', commentsKey, ttl)
redis.call('EXPIRE', membersKey, ttl)
redis.call('EXPIRE', roomKey, ttl)
return 1
`

// Returns false if the room no longer exists
export async function addComment(roomId: string, comment: Comment): Promise<boolean> {
    const added = await redis.eval(ADD_COMMENT_SCRIPT, {
        keys: [roomKey(roomId), membersKey(roomId), commentsKey(roomId)],
        // A Redis list holds strings, so the comment is stored as JSON
        arguments: [JSON.stringify(comment), String(MAX_COMMENTS), String(ROOM_TTL_SECONDS)],
    })
    return added === 1
}

// Oldest first
export async function getComments(roomId: string): Promise<Comment[]> {
    const items = await redis.lRange(commentsKey(roomId), 0, -1)
    return items.map((item) => JSON.parse(item) as Comment)
}

// A position this close to where the room already is counts as "no change"
const POSITION_TOLERANCE_SECONDS = 1

// Redis runs a whole script without interruption, so two updates can't interleave
const APPLY_PLAYBACK_SCRIPT = `
local roomKey, membersKey = KEYS[1], KEYS[2]
local status, position, now = ARGV[1], tonumber(ARGV[2]), tonumber(ARGV[3])
local tolerance, ttl = tonumber(ARGV[4]), ARGV[5]

local room = redis.call('HMGET', roomKey, 'status', 'position', 'updated_at', 'version')
-- Never recreate an expired room
if not room[1] then return false end

redis.call('EXPIRE', roomKey, ttl)
redis.call('EXPIRE', membersKey, ttl)

local expected = tonumber(room[2])
if room[1] == 'playing' then
    expected = expected + (now - tonumber(room[3])) / 1000
end

if room[1] == status and math.abs(position - expected) <= tolerance then
    return { 0, tonumber(room[4]) }
end

redis.call('HSET', roomKey, 'status', status, 'position', ARGV[2], 'updated_at', ARGV[3])
return { 1, redis.call('HINCRBY', roomKey, 'version', 1) }
`

// Returns null if the room no longer exists
export async function applyPlayback(
    roomId: string,
    status: RoomState['status'],
    position: number,
): Promise<{ changed: boolean; version: number; updated_at: number } | null> {
    const now = Date.now()
    const result = (await redis.eval(APPLY_PLAYBACK_SCRIPT, {
        keys: [roomKey(roomId), membersKey(roomId)],
        arguments: [
            status,
            String(position),
            String(now),
            String(POSITION_TOLERANCE_SECONDS),
            String(ROOM_TTL_SECONDS),
        ],
    })) as [number, number] | null

    if (!result) return null

    const [changed, version] = result
    return { changed: changed === 1, version, updated_at: now }
}

// Where the movie is right now, worked out from the last playback update
export function currentPosition(room: RoomState, now: number): number {
    if (room.status === 'paused') return room.position
    return room.position + Math.max(0, now - room.updated_at) / 1000
}

export async function getRoom(roomId: string): Promise<RoomState | null> {
    const room = await redis.hGetAll(roomKey(roomId))

    // A missing key comes back as an empty object
    if (Object.keys(room).length === 0) return null

    // Redis returns strings, so convert the numbers back
    return {
        movie_source: room.movie_source as MovieSource,
        movie_id: room.movie_id!,
        status: room.status as RoomState['status'],
        position: Number(room.position),
        updated_at: Number(room.updated_at),
        version: Number(room.version),
    }
}
