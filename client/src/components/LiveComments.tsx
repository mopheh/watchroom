import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { useStore } from '../store.ts'
import type { FeedItem } from '../useLiveFeed.ts'

// On the picture a comment stays this long, fading out over the last bit
const SHOW_SECONDS = 10
const FADE_SECONDS = 0.6
const SHOW_ON_PICTURE = 6

// A steady color per person, so a conversation is easy to follow at a glance
function hue(id: string) {
  let h = 0
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 360
  return h
}

function Row({ item, now, onPicture }: { item: FeedItem; now: number; onPicture: boolean }) {
  // A row that is re-created mid-fade (the feed moved to fullscreen) picks up where it was
  const age = Math.max(0, (now - item.born) / 1000)
  const style = {
    '--hue': hue(item.userId),
    ...(onPicture && { '--out-delay': `${SHOW_SECONDS - FADE_SECONDS - age}s`, '--out-time': `${FADE_SECONDS}s` }),
  } as CSSProperties

  return (
    <li className={item.mine ? 'feed-row feed-mine' : 'feed-row'} style={style}>
      <span className="feed-avatar" aria-hidden="true">
        {item.name.slice(0, 1).toUpperCase()}
      </span>
      <span className="feed-body">
        <span className="feed-name">{item.mine ? 'You' : item.name}</span>
        <span className="feed-text">{item.text}</span>
      </span>
    </li>
  )
}

// 'picture': the latest few, floating bottom-left over the video like a live stream's
// chat, fading as they age. 'panel': a scrolling chat below the video, for small screens.
export function Feed({ items, mode }: { items: FeedItem[]; mode: 'picture' | 'panel' }) {
  const show = useStore((s) => s.showComments)
  const listRef = useRef<HTMLUListElement>(null)
  const stuck = useRef(true) // following the newest, unless they scrolled up to read

  // Rows leave the picture by fading; this clock lets the faded ones drop out of the page
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (mode !== 'picture') return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [mode])

  useLayoutEffect(() => {
    const el = listRef.current
    if (mode === 'panel' && el && stuck.current) el.scrollTop = el.scrollHeight
  }, [items, mode])

  if (mode === 'picture') {
    if (!show) return null
    const recent = items.filter((i) => now - i.born < SHOW_SECONDS * 1000).slice(-SHOW_ON_PICTURE)
    return (
      <ul className="feed feed-picture" role="log" aria-live="polite">
        {recent.map((item) => (
          <Row key={`${item.id}:${item.born}`} item={item} now={now} onPicture />
        ))}
      </ul>
    )
  }

  return (
    <ul
      className="feed feed-panel"
      role="log"
      aria-live="polite"
      aria-label="Live comments"
      ref={listRef}
      onScroll={(e) => {
        const el = e.currentTarget
        stuck.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40
      }}
    >
      {items.length === 0 && <li className="feed-empty">Comments from the room show up here.</li>}
      {items.map((item) => (
        <Row key={item.id} item={item} now={now} onPicture={false} />
      ))}
    </ul>
  )
}
