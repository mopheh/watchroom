export const MOVIE_SOURCES = ['youtube', 'upload'] as const

export type MovieSource = (typeof MOVIE_SOURCES)[number]

export type RoomState = {
    movie_source: MovieSource
    movie_id: string
    status: 'playing' | 'paused'
    position: number // seconds into the movie
    updated_at: number // server clock, in milliseconds
    version: number
}
