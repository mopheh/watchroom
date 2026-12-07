// Loading YouTube's IFrame Player API, and reading video IDs out of links

export const YT_STATE = { unstarted: -1, ended: 0, playing: 1, paused: 2, buffering: 3, cued: 5 }

// Only the parts of the player that this app uses
export type YouTubePlayer = {
  playVideo: () => void
  pauseVideo: () => void
  seekTo: (seconds: number, allowSeekAhead: boolean) => void
  loadVideoById: (video: { videoId: string; startSeconds: number }) => void
  cueVideoById: (video: { videoId: string; startSeconds: number }) => void
  getCurrentTime: () => number
  getPlayerState: () => number
  destroy: () => void
}

type PlayerOptions = {
  videoId: string
  width: string
  height: string
  playerVars: Record<string, number>
  events: {
    onReady: () => void
    onStateChange: (e: { data: number }) => void
    onError: (e: { data: number }) => void
  }
}

export type YouTubeApi = {
  Player: new (element: HTMLElement, options: PlayerOptions) => YouTubePlayer
}

declare global {
  interface Window {
    YT?: YouTubeApi
    onYouTubeIframeAPIReady?: () => void
  }
}

let loading: Promise<YouTubeApi> | null = null

// Adds YouTube's script once, however many times this is called
export function loadYouTubeApi(): Promise<YouTubeApi> {
  loading ??= new Promise((resolve, reject) => {
    window.onYouTubeIframeAPIReady = () => resolve(window.YT!)
    const script = document.createElement('script')
    script.src = 'https://www.youtube.com/iframe_api'
    script.onerror = () => {
      loading = null
      script.remove()
      reject(new Error('Could not load YouTube'))
    }
    document.head.append(script)
  })
  return loading
}

// Accepts the usual link shapes, or a bare 11-character ID
export function parseYouTubeId(input: string): string | null {
  const text = input.trim()
  const valid = (id: string | null | undefined) =>
    id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null

  if (valid(text)) return text

  let url: URL
  try {
    url = new URL(text.includes('://') ? text : `https://${text}`)
  } catch {
    return null
  }

  const host = url.hostname.replace(/^(www|m|music)\./, '')
  if (host === 'youtu.be') return valid(url.pathname.split('/')[1])
  if (host !== 'youtube.com') return null

  if (url.pathname === '/watch') return valid(url.searchParams.get('v'))
  const [, kind, id] = url.pathname.split('/')
  return ['shorts', 'embed', 'live'].includes(kind ?? '') ? valid(id) : null
}
