import { useEffect, useRef, type RefObject, type SyntheticEvent } from 'react'
import { expectedPosition } from './playback.ts'
import { useStore } from './store.ts'

// Keeps one <video> element and the room's playback state in step, both ways
export function usePlaybackSync(videoRef: RefObject<HTMLVideoElement | null>, ready: boolean) {
  const syncId = useStore((s) => s.syncId)
  const sendPlayback = useStore((s) => s.sendPlayback)
  // Where we last moved the video ourselves, so that seek isn't sent back
  const remoteSeek = useRef<number | null>(null)

  // Room -> video
  useEffect(() => {
    const video = videoRef.current
    const { playback, clockOffset } = useStore.getState()
    if (!video || !ready || !playback) return

    const target = Math.min(expectedPosition(playback, Date.now() + clockOffset), video.duration)
    if (Math.abs(video.currentTime - target) > 0.5) {
      remoteSeek.current = target
      video.currentTime = target
    }

    if (playback.status === 'paused') {
      video.pause()
    } else if (target < video.duration) {
      video.play().catch(() => {
        useStore.setState({ error: 'The browser blocked playback. Press play on the video.' })
      })
    }
  }, [syncId, ready, videoRef])

  // Video -> room. Calling play(), pause() or setting currentTime above fires these
  // same events later, so each one is sent only if it differs from what we applied.
  return {
    onPlay: () => {
      const video = videoRef.current
      if (video && useStore.getState().playback?.status === 'paused') {
        sendPlayback({ status: 'playing', position: video.currentTime })
      }
    },
    onPause: (e: SyntheticEvent<HTMLVideoElement>) => {
      const video = e.currentTarget
      // Reaching the end also fires pause; that isn't someone pressing pause
      if (!video.ended && useStore.getState().playback?.status === 'playing') {
        sendPlayback({ status: 'paused', position: video.currentTime })
      }
    },
    onSeeked: (e: SyntheticEvent<HTMLVideoElement>) => {
      const video = e.currentTarget
      const ours = remoteSeek.current
      remoteSeek.current = null
      if (ours !== null && Math.abs(video.currentTime - ours) < 0.5) return

      const status = video.paused ? 'paused' : 'playing'
      sendPlayback({ status, position: video.currentTime })
    },
  }
}
