// Mirrors the server's types in server/src. Change both together.

export type User = { id: string; name: string }

export type Playback = {
  status: 'playing' | 'paused'
  position: number // seconds
  updated_at: number // server clock, in milliseconds
  version: number
}

export type Movie = {
  movie_source: 'youtube' | 'upload'
  movie_id: string
}

export type Comment = {
  id: string
  user: User
  text: string
  position: number // seconds into the movie when it was sent
  at: number // server clock, in milliseconds
}

export type RoomState = Playback & Movie

export type PlaybackUpdate = Pick<Playback, 'status' | 'position'>

export type JoinReply =
  | { ok: true; room: RoomState; online: User[]; comments: Comment[]; serverNow: number }
  | { ok: false; error: string }

export type PlaybackReply =
  | { ok: true; changed: boolean; version: number }
  | { ok: false; error: string }

export type CallSignal = { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }

export type CallJoinReply =
  | { ok: true; peers: { id: string; user: User }[] }
  | { ok: false; error: string }

export type CommentReply = { ok: true } | { ok: false; error: string }

export type ClientToServerEvents = {
  'room:join': (roomId: string, reply: (result: JoinReply) => void) => void
  'playback:update': (update: PlaybackUpdate, reply: (result: PlaybackReply) => void) => void
  'comment:send': (text: string, reply: (result: CommentReply) => void) => void
  'call:join': (reply: (result: CallJoinReply) => void) => void
  'call:leave': () => void
  'call:signal': (to: string, data: CallSignal) => void
}

export type ServerToClientEvents = {
  'playback:state': (state: Playback) => void
  'member:online': (user: User) => void
  'member:offline': (user: User) => void
  'comment:new': (comment: Comment) => void
  'call:signal': (from: string, user: User, data: CallSignal) => void
  'call:peer-left': (peerId: string) => void
}
