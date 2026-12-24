import { useEffect, useRef, useState } from 'react'
import * as api from './api.ts'
import { expectedPosition } from './playback.ts'
import { useStore } from './store.ts'

const TICK_MS = 250
// A comment this far behind playback still counts as "now". Anything older is history
// (we joined late, or skipped past it) and stays out of the live feed.
const WINDOW_SECONDS = 2
const KEEP = 100 // comments kept in the list

export type FeedItem = { id: string; userId: string; name: string; text: string; mine: boolean; born: number }

// Comments as playback reaches their timestamp, newest last. Kept in one place so the
// feed can move between the picture and a panel without losing what it has shown.
export function useLiveFeed(): FeedItem[] {
  const [items, setItems] = useState<FeedItem[]>([])
  const seen = useRef(new Set<string>()) // shown already, or too old to show
  const lastPosition = useRef(0)

  useEffect(() => {
    const me = api.getUser()?.id

    const tick = () => {
      const { playback, clockOffset, comments } = useStore.getState()
      if (!playback) return
      const now = expectedPosition(playback, Date.now() + clockOffset)

      // Skipped backwards: comments we've already shown may play again
      if (now < lastPosition.current - 1) seen.current.clear()
      lastPosition.current = now

      const born = Date.now()
      const due: FeedItem[] = []
      for (const c of comments) {
        if (seen.current.has(c.id) || c.position > now) continue
        seen.current.add(c.id)
        if (c.position > now - WINDOW_SECONDS) {
          due.push({ id: c.id, userId: c.user.id, name: c.user.name, text: c.text, mine: c.user.id === me, born })
        }
      }
      if (due.length === 0) return

      setItems((current) => {
        const again = new Set(due.map((d) => d.id))
        return [...current.filter((i) => !again.has(i.id)), ...due].slice(-KEEP)
      })
    }

    const timer = setInterval(tick, TICK_MS)
    return () => clearInterval(timer)
  }, [])

  return items
}
