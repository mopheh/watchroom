// The HTTP channel: login and create room
import type { Movie } from './types.ts'

const TOKEN_KEY = 'room.token'

// localStorage is shared by all tabs, so one browser is one user
export const getToken = () => localStorage.getItem(TOKEN_KEY)
export const clearToken = () => localStorage.removeItem(TOKEN_KEY)

async function post<T>(path: string, body: unknown, token?: string): Promise<T> {
  const res = await fetch(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: JSON.stringify(body),
  })

  if (res.status === 401) clearToken()

  const data = await res.json().catch(() => null)
  if (!res.ok) throw new Error(data?.error ?? `Request failed (${res.status})`)
  return data as T
}

export async function login(name: string): Promise<void> {
  const { token } = await post<{ token: string }>('/login', { name })
  localStorage.setItem(TOKEN_KEY, token)
}

export async function createRoom(movie: Movie): Promise<string> {
  const body = { source: movie.movie_source, id: movie.movie_id }
  const { roomId } = await post<{ roomId: string }>('/rooms', body, getToken() ?? '')
  return roomId
}
