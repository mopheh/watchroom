import { useEffect, useRef, useState } from 'react'
import * as api from '../api.ts'
import { expectedPosition } from '../playback.ts'
import { useStore } from '../store.ts'
import type { Comment } from '../types.ts'

// Seconds a comment takes to cross the screen
const CROSSING = { slow: 13, normal: 9, fast: 6 }
const LANES = 5
const TICK_MS = 250
// A comment this far behind playback still counts as "now". Anything older is history
// (we joined late, or skipped past it) and stays hidden.
const WINDOW_SECONDS = 2

type Flying = { id: string; name: string; text: string; mine: boolean; lane: number; seconds: number; born: number }

// Live comments drifting across the picture, each as playback reaches its timestamp.
// Place it inside the screen; it never takes clicks.
export function Danmaku() {
  const show = useStore((s) => s.showComments)
  const [flying, setFlying] = useState<Flying[]>([])
  const seen = useRef(new Set<string>()) // comments already shown, or too old to show
  const lastPosition = useRef(0)
  const nextLane = useRef(0)

  useEffect(() => {
    const me = api.getUser()?.id

    const tick = () => {
      // Read fresh each tick, so a changed speed applies to the next comment
      const { playback, clockOffset, comments, commentSpeed } = useStore.getState()
      if (!playback) return
      const now = expectedPosition(playback, Date.now() + clockOffset)

      // Skipped backwards: comments we've already shown may play again
      if (now < lastPosition.current - 1) seen.current.clear()
      lastPosition.current = now

      const due: Comment[] = []
      for (const c of comments) {
        if (seen.current.has(c.id) || c.position > now) continue
        seen.current.add(c.id)
        if (c.position > now - WINDOW_SECONDS) due.push(c)
      }

      const born = Date.now()
      setFlying((current) => {
        const alive = current.filter((f) => born - f.born < f.seconds * 1000)
        if (due.length === 0 && alive.length === current.length) return current // nothing changed
        const added = due.map((c) => ({
          id: c.id,
          name: c.user.name,
          text: c.text,
          mine: c.user.id === me,
          lane: nextLane.current++ % LANES,
          seconds: CROSSING[commentSpeed],
          born,
        }))
        return [...alive, ...added]
      })
    }

    const timer = setInterval(tick, TICK_MS)
    return () => clearInterval(timer)
  }, [])

  if (!show) return null

  return (
    <div className="danmaku">
      {flying.map((f) => (
        <div
          key={f.id}
          className={f.mine ? 'flying flying-mine' : 'flying'}
          style={{ top: `${f.lane * 11 + 14}%`, animationDuration: `${f.seconds}s` }}
        >
          <span className="flying-name">{f.name}</span>
          {f.text}
        </div>
      ))}
      {/* The same comments for screen readers, since the visible ones move away */}
      <div className="sr-only" role="log" aria-live="polite">
        {flying.map((f) => (
          <p key={f.id}>{`${f.name}: ${f.text}`}</p>
        ))}
      </div>
    </div>
  )
}
