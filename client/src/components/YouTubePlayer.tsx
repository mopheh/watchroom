import { useEffect, useRef, useState, type ReactNode } from 'react'
import { expectedPosition } from '../playback.ts'
import { useStore } from '../store.ts'
import { loadYouTubeApi, YT_STATE, type YouTubePlayer as Player } from '../youtube.ts'

const SAMPLE_MS = 500
const SETTLE_MS = 300 // let YouTube's rapid state changes finish before reading one
const SEEK_THRESHOLD = 1.5 // seconds
const IGNORE_AFTER_SYNC_MS = 1500

const roomNow = () => {
  const { playback, clockOffset } = useStore.getState()
  if (!playback) return null
  return { status: playback.status, position: expectedPosition(playback, Date.now() + clockOffset) }
}

// `children` are drawn over the picture, such as the live comments
export function YouTubePlayer({ videoId, children }: { videoId: string; children?: ReactNode }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const playerRef = useRef<Player | null>(null)
  const started = useRef(false) // has this player played at least once?
  const ignoreUntil = useRef(0)
  const settleTimer = useRef<number | undefined>(undefined)
  const [ready, setReady] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [blocked, setBlocked] = useState(false)
  const syncId = useStore((s) => s.syncId)

  // Room -> player
  const applyRoom = () => {
    const player = playerRef.current
    const room = roomNow()
    if (!player || !room) return

    // A pending local reading is now out of date
    clearTimeout(settleTimer.current)
    ignoreUntil.current = Date.now() + IGNORE_AFTER_SYNC_MS

    const state = player.getPlayerState()
    const notStarted = state === YT_STATE.unstarted || state === YT_STATE.cued
    const video = { videoId, startSeconds: room.position }

    if (notStarted) {
      // seekTo would start a video that hasn't played yet, even in a paused room
      if (room.status === 'paused') player.cueVideoById(video)
      else player.loadVideoById(video)
      return
    }

    if (Math.abs(player.getCurrentTime() - room.position) > 0.5) {
      player.seekTo(room.position, true)
    }
    if (room.status === 'playing') player.playVideo()
    else player.pauseVideo()
  }

  // Player -> room, for play and pause
  const onStateChange = (state: number) => {
    if (state === YT_STATE.playing) setBlocked(false)
    clearTimeout(settleTimer.current)

    settleTimer.current = window.setTimeout(() => {
      const player = playerRef.current
      const room = roomNow()
      if (!player || !room) return

      const settled = player.getPlayerState()
      if (settled !== YT_STATE.playing && settled !== YT_STATE.paused) return

      if (!started.current) {
        if (settled !== YT_STATE.playing) return
        started.current = true
        // A first play must never move the room's position: if the room is already
        // playing, catch up; if it's paused, start everyone from where it paused
        if (room.status === 'playing') applyRoom()
        else useStore.getState().sendPlayback({ status: 'playing', position: room.position })
        return
      }

      const status = settled === YT_STATE.playing ? 'playing' : 'paused'
      if (status !== room.status) {
        useStore.getState().sendPlayback({ status, position: player.getCurrentTime() })
      }
    }, SETTLE_MS)
  }

  // YouTube calls the handlers it was given at creation, so keep them current
  const handlers = useRef({ onStateChange })
  useEffect(() => {
    handlers.current = { onStateChange }
  })

  useEffect(() => {
    let cancelled = false
    let player: Player | null = null
    const container = containerRef.current!

    loadYouTubeApi()
      .then((YT) => {
        if (cancelled) return
        // YouTube replaces this element with its iframe, so React mustn't own it
        const target = document.createElement('div')
        container.append(target)
        player = new YT.Player(target, {
          videoId,
          width: '100%',
          height: '100%',
          // fs: 0 hides YouTube's own fullscreen button; ours takes the call and comments too
          playerVars: { playsinline: 1, rel: 0, fs: 0 },
          events: {
            onReady: () => {
              if (cancelled) return
              playerRef.current = player
              setReady(true)
            },
            onStateChange: (e) => handlers.current.onStateChange(e.data),
            onError: (e) =>
              setProblem(
                e.data === 101 || e.data === 150
                  ? "This video's owner doesn't allow it to play on other sites."
                  : 'YouTube could not play this video.',
              ),
          },
        })
      })
      .catch((err: Error) => setProblem(err.message))

    return () => {
      cancelled = true
      clearTimeout(settleTimer.current)
      player?.destroy()
      container.replaceChildren()
      playerRef.current = null
      started.current = false
      setReady(false)
    }
  }, [videoId])

  useEffect(() => {
    if (!ready) return
    applyRoom()

    // Browsers may refuse to start playback. Say so if nothing happens.
    const check = window.setTimeout(() => {
      const state = playerRef.current?.getPlayerState()
      setBlocked(
        roomNow()?.status === 'playing' &&
          state !== YT_STATE.playing &&
          state !== YT_STATE.buffering &&
          state !== YT_STATE.ended,
      )
    }, 3000)
    return () => clearTimeout(check)
    // applyRoom reads everything fresh, so only a new sync should run this
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [syncId, ready])

  // Player -> room, for seeking. YouTube has no seek event, so watch for time jumps.
  useEffect(() => {
    if (!ready) return
    let last: { time: number; at: number } | null = null

    const timer = setInterval(() => {
      const player = playerRef.current
      const room = roomNow()
      if (!player || !room) return

      // A player can reset itself after stalling. Its time then jumps without anyone
      // seeking, so treat it as new: it catches up to the room and can't move it.
      const current = player.getPlayerState()
      if (current === YT_STATE.unstarted || current === YT_STATE.cued) {
        started.current = false
        last = null
        return
      }

      const now = { time: player.getCurrentTime(), at: Date.now() }
      const before = last
      last = now
      if (!before || !started.current || now.at < ignoreUntil.current) return

      const moved = now.time - before.time
      const elapsed = (now.at - before.at) / 1000
      // Standing still is buffering or pause, not a seek
      const jumped = moved < -SEEK_THRESHOLD || moved > elapsed + SEEK_THRESHOLD
      if (!jumped || Math.abs(now.time - room.position) <= SEEK_THRESHOLD) return

      const status =
        current === YT_STATE.paused ? 'paused' : current === YT_STATE.playing ? 'playing' : room.status
      useStore.getState().sendPlayback({ status, position: now.time })
    }, SAMPLE_MS)

    return () => clearInterval(timer)
  }, [ready])

  return (
    <>
      <div className="screen">
        <div className="screen-fill" ref={containerRef} />
        {!ready && !problem && <p className="screen-note">Loading video…</p>}
        {children}
      </div>
      {problem && <p className="notice notice-error">{problem}</p>}
      {blocked && !problem && (
        <p className="notice">Press play on the video to catch up with the room.</p>
      )}
    </>
  )
}
