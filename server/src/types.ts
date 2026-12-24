import type { User } from './auth.js'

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

export type Comment = {
    id: string
    user: User
    text: string
    position: number // seconds into the movie when it was sent
    at: number // server clock, in milliseconds
}
