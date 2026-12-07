import { randomUUID } from 'node:crypto'
import { redis } from './redis.js'
import type { MovieSource, RoomState } from './types.js'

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
