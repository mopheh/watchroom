import type { Playback } from './types.ts'

// Where the movie should be right now. serverNow must be on the server's clock.
export function expectedPosition(playback: Playback, serverNow: number): number {
  if (playback.status === 'paused') return playback.position
  return playback.position + Math.max(0, serverNow - playback.updated_at) / 1000
}
